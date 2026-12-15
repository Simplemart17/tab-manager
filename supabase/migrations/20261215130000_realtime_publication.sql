-- Live updates between devices.
--
-- While a manager page is open, the extension listens for changes to the
-- signed-in user's rows (Supabase Realtime, "postgres_changes") and syncs
-- within a second or two instead of waiting for the five-minute sync.
-- Realtime only broadcasts tables that are in the `supabase_realtime`
-- publication; this adds the ones the extension listens to.
--
-- Optional: without it nothing arrives live and the extension keeps syncing
-- on its usual schedule (when a new tab opens and every five minutes).
--
-- Safe to run more than once. Row level security still decides who receives
-- a change: each user only gets their own rows.

do $$
declare
  t text;
begin
  foreach t in array array['workspaces', 'collections', 'tabs', 'user_settings', 'deleted_items']
  loop
    if to_regclass(format('public.%I', t)) is null then
      raise notice 'Table public.% does not exist, skipped', t;
    elsif exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      raise notice 'Table public.% is already published', t;
    else
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end
$$;
