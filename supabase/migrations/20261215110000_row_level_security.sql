-- Every user may only read and change their own rows.
--
-- The extension ships with the project's public (anon) key, so anybody can
-- send requests to these tables. Row level security is the only thing that
-- keeps one user's data from another. This turns it on for every table the
-- extension has used, and adds an own-rows policy to tables that have no
-- policy at all.
--
-- Existing policies are left alone, because they cannot be judged from here:
-- the query at the end lists them. Each one should only allow rows where
-- user_id equals auth.uid() (for `profiles` it may be id, if it has no
-- user_id column).
--
-- Safe to run more than once.

do $$
declare
  t text;
  owner_column text;
begin
  foreach t in array array['profiles', 'workspaces', 'collections', 'tabs', 'user_settings', 'tab_history']
  loop
    if to_regclass(format('public.%I', t)) is null then
      raise notice 'Table public.% does not exist, skipped', t;
      continue;
    end if;

    -- The extension writes user_id everywhere. Supabase's own template for
    -- `profiles` uses id instead, so fall back to that for this table only.
    select column_name into owner_column
    from information_schema.columns
    where table_schema = 'public' and table_name = t
      and (column_name = 'user_id' or (t = 'profiles' and column_name = 'id'))
    order by (column_name = 'user_id') desc
    limit 1;
    if owner_column is null then
      raise warning 'Table public.% has no owner column and was NOT protected, check it by hand', t;
      continue;
    end if;

    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t) then
      execute format(
        'create policy "Users manage their own rows" on public.%I for all to authenticated '
        'using ((select auth.uid()) = %I) with check ((select auth.uid()) = %I)',
        t, owner_column, owner_column
      );
    else
      raise notice 'Table public.% already has policies, please check them in the list below', t;
    end if;

    execute format('alter table public.%I enable row level security', t);
    -- Signed-out visitors get nothing.
    execute format('revoke all on public.%I from anon', t);
  end loop;
end
$$;

-- Check the result. `row_security` must be true everywhere, and every policy
-- must compare the owner column with auth.uid(), in `using` and, for insert
-- and update, in `with_check` (when that is empty, `using` applies to both).
select
  c.relname as table_name,
  c.relrowsecurity as row_security,
  p.policyname,
  p.cmd,
  p.roles,
  p.qual as using,
  p.with_check
from pg_class c
left join pg_policies p on p.schemaname = 'public' and p.tablename = c.relname
where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
order by c.relname, p.policyname;
