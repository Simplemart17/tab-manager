-- Deleted markers for SimpleTab Plus sync.
--
-- When a collection is deleted on one device, its rows are removed from
-- `collections` and `tabs`. Other devices cannot tell "deleted on purpose"
-- from "the server returned a short list", so they keep their copy. A row in
-- this table is the explicit record that the user deleted it: a device that
-- sees one removes its own copy (unless it has changes it has not uploaded).
--
-- The extension works without this table; deletes then stay on the device
-- that made them. Safe to run more than once.

create table if not exists public.deleted_items (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item_id text not null,
  item_type text not null default 'collection',
  deleted_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

alter table public.deleted_items enable row level security;

drop policy if exists "Users manage their own deleted items" on public.deleted_items;
create policy "Users manage their own deleted items"
  on public.deleted_items for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Signed-in users only; signed-out visitors get nothing.
revoke all on public.deleted_items from anon;
grant select, insert, update, delete on public.deleted_items to authenticated;
