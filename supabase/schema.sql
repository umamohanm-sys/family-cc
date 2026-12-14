-- Functional Family: shared-project schema (Supabase project rqrncajjwzsvvguvglxq).
-- Every row in fam_items is one record (task, event, goal, journal entry, ...)
-- stored as JSON. Row-level security keeps each family's data to its members,
-- and keeps journal entries private unless the author shares them.

create table if not exists public.fam_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.fam_memberships (
  family_id uuid not null references public.fam_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  member_id text not null,
  role text not null check (role in ('parent', 'member')),
  created_at timestamptz not null default now(),
  primary key (family_id, user_id),
  unique (family_id, member_id)
);
create index if not exists fam_memberships_user_idx on public.fam_memberships(user_id);

create table if not exists public.fam_items (
  family_id uuid not null references public.fam_groups(id) on delete cascade,
  kind text not null check (kind in ('family','member','invitation','task','event','goal','habit','habit_log','journal','activity','prefs')),
  item_id text not null check (char_length(item_id) between 1 and 100),
  data jsonb not null,
  owner_user uuid default auth.uid() references auth.users(id) on delete set null,
  visibility text check (visibility in ('private','family_shared','parent_accessible')),
  updated_at timestamptz not null default now(),
  primary key (family_id, kind, item_id),
  check (kind <> 'journal' or visibility is not null),
  check (pg_column_size(data) < 64000)
);
create index if not exists fam_items_owner_idx on public.fam_items(owner_user);

alter table public.fam_groups enable row level security;
alter table public.fam_memberships enable row level security;
alter table public.fam_items enable row level security;

create or replace function public.fam_is_member(fid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.fam_memberships m
                 where m.family_id = fid and m.user_id = (select auth.uid()));
$$;

create or replace function public.fam_is_parent(fid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.fam_memberships m
                 where m.family_id = fid and m.user_id = (select auth.uid()) and m.role = 'parent');
$$;

revoke all on function public.fam_is_member(uuid) from public, anon;
revoke all on function public.fam_is_parent(uuid) from public, anon;
grant execute on function public.fam_is_member(uuid) to authenticated;
grant execute on function public.fam_is_parent(uuid) to authenticated;

drop policy if exists fam_groups_select on public.fam_groups;
create policy fam_groups_select on public.fam_groups for select to authenticated
  using (public.fam_is_member(id));

drop policy if exists fam_memberships_select on public.fam_memberships;
create policy fam_memberships_select on public.fam_memberships for select to authenticated
  using (public.fam_is_member(family_id));

-- Journal rows: author always; family_shared for any member; parent_accessible for parents.
drop policy if exists fam_items_select on public.fam_items;
create policy fam_items_select on public.fam_items for select to authenticated
  using (
    public.fam_is_member(family_id) and (
      kind <> 'journal'
      or owner_user = (select auth.uid())
      or visibility = 'family_shared'
      or (visibility = 'parent_accessible' and public.fam_is_parent(family_id))
    )
  );

-- Members write shared records; only parents edit the family, members and invitations;
-- only the author writes a journal entry.
drop policy if exists fam_items_insert on public.fam_items;
create policy fam_items_insert on public.fam_items for insert to authenticated
  with check (
    public.fam_is_member(family_id)
    and (kind not in ('family','member','invitation') or public.fam_is_parent(family_id))
    and (kind <> 'journal' or owner_user = (select auth.uid()))
  );

drop policy if exists fam_items_update on public.fam_items;
create policy fam_items_update on public.fam_items for update to authenticated
  using (
    public.fam_is_member(family_id)
    and (kind not in ('family','member','invitation') or public.fam_is_parent(family_id))
    and (kind <> 'journal' or owner_user = (select auth.uid()))
  )
  with check (
    public.fam_is_member(family_id)
    and (kind not in ('family','member','invitation') or public.fam_is_parent(family_id))
    and (kind <> 'journal' or owner_user = (select auth.uid()))
  );

drop policy if exists fam_items_delete on public.fam_items;
create policy fam_items_delete on public.fam_items for delete to authenticated
  using (
    public.fam_is_member(family_id)
    and (kind not in ('family','member','invitation') or public.fam_is_parent(family_id))
    and (kind <> 'journal' or owner_user = (select auth.uid()))
  );

-- Create a family with the caller as its first parent. Returns the family id.
create or replace function public.fam_create_family(p_name text, p_member jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  fid uuid;
  mid text := p_member->>'id';
  fname text := left(trim(coalesce(p_name, '')), 80);
begin
  if uid is null then raise exception 'not signed in'; end if;
  if mid is null or char_length(mid) > 100 then raise exception 'bad member'; end if;
  if fname = '' then raise exception 'family name required'; end if;
  insert into public.fam_groups(name, created_by) values (fname, uid) returning id into fid;
  insert into public.fam_memberships(family_id, user_id, member_id, role) values (fid, uid, mid, 'parent');
  insert into public.fam_items(family_id, kind, item_id, data, owner_user) values
    (fid, 'family', 'family', jsonb_build_object('id', fid, 'name', fname, 'createdBy', mid, 'createdAt', now()), uid),
    (fid, 'member', mid, p_member || jsonb_build_object('familyId', fid, 'userId', uid, 'role', 'parent'), uid);
  return fid;
end;
$$;

-- Join a family with an invite code. Returns the family id.
create or replace function public.fam_accept_invite(p_token text, p_display_name text, p_member jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  inv record;
  mid text := p_member->>'id';
  member_role text;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if mid is null or char_length(mid) > 100 then raise exception 'bad member'; end if;
  select * into inv from public.fam_items
    where kind = 'invitation' and data->>'token' = trim(p_token) and data->>'status' = 'pending'
      and coalesce((data->>'expiresAt')::timestamptz, now() + interval '1 day') > now()
    limit 1 for update;
  if not found then raise exception 'invite not found'; end if;
  if exists (select 1 from public.fam_memberships where family_id = inv.family_id and user_id = uid) then
    return inv.family_id;
  end if;
  member_role := case when inv.data->>'role' = 'parent' then 'parent' else 'member' end;
  insert into public.fam_memberships(family_id, user_id, member_id, role) values (inv.family_id, uid, mid, member_role);
  insert into public.fam_items(family_id, kind, item_id, data, owner_user) values
    (inv.family_id, 'member', mid,
     p_member || jsonb_build_object(
       'familyId', inv.family_id, 'userId', uid, 'role', member_role,
       'ageGroup', coalesce(inv.data->>'ageGroup', 'adult'),
       'displayName', coalesce(nullif(left(trim(coalesce(p_display_name, '')), 40), ''), inv.data->>'displayName')),
     uid);
  update public.fam_items set data = jsonb_set(data, '{status}', '"accepted"'), updated_at = now()
    where family_id = inv.family_id and kind = 'invitation' and item_id = inv.item_id;
  return inv.family_id;
end;
$$;

-- Parents change a member's role (keeps journal access rules in step).
create or replace function public.fam_set_role(p_family uuid, p_member_id text, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.fam_is_parent(p_family) then raise exception 'parents only'; end if;
  if p_role not in ('parent', 'member') then raise exception 'bad role'; end if;
  update public.fam_memberships set role = p_role where family_id = p_family and member_id = p_member_id;
end;
$$;

revoke all on function public.fam_create_family(text, jsonb) from public, anon;
revoke all on function public.fam_accept_invite(text, text, jsonb) from public, anon;
revoke all on function public.fam_set_role(uuid, text, text) from public, anon;
grant execute on function public.fam_create_family(text, jsonb) to authenticated;
grant execute on function public.fam_accept_invite(text, text, jsonb) to authenticated;
grant execute on function public.fam_set_role(uuid, text, text) to authenticated;

revoke all on public.fam_groups, public.fam_memberships, public.fam_items from anon;
grant select on public.fam_groups to authenticated;
grant select on public.fam_memberships to authenticated;
grant select, insert, update, delete on public.fam_items to authenticated;

-- Live updates between family members' devices.
do $$ begin
  alter publication supabase_realtime add table public.fam_items;
exception when duplicate_object then null; end $$;
alter table public.fam_items replica identity full;
