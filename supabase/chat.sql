-- Functional Family chat. Run after schema.sql.
-- conversation is 'family' (everyone in the family) or 'dm:<memberA>|<memberB>'
-- with the two member ids in sorted order. Direct messages are visible only
-- to the two people in them.

create table if not exists public.fam_messages (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.fam_groups(id) on delete cascade,
  conversation text not null check (conversation = 'family' or conversation ~ '^dm:[^|]{1,100}\|[^|]{1,100}$'),
  sender_user uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sender_member text not null,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists fam_messages_conv_idx on public.fam_messages(family_id, conversation, created_at desc);
create index if not exists fam_messages_family_idx on public.fam_messages(family_id, created_at desc);
create index if not exists fam_messages_sender_idx on public.fam_messages(sender_user);

-- When each person last read each conversation, so unread counts follow them across devices.
create table if not exists public.fam_chat_reads (
  family_id uuid not null references public.fam_groups(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  conversation text not null,
  last_read_at timestamptz not null default now(),
  primary key (family_id, user_id, conversation)
);

alter table public.fam_messages enable row level security;
alter table public.fam_chat_reads enable row level security;

create or replace function public.fam_my_member(fid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.member_id from public.fam_memberships m
  where m.family_id = fid and m.user_id = (select auth.uid());
$$;
revoke all on function public.fam_my_member(uuid) from public, anon;
grant execute on function public.fam_my_member(uuid) to authenticated;

-- True when the caller may see a conversation: the family chat, or a DM they are in.
create or replace function public.fam_in_conversation(fid uuid, conv text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.fam_is_member(fid) and (
    conv = 'family'
    or (conv like 'dm:%' and public.fam_my_member(fid) = any (string_to_array(substr(conv, 4), '|')))
  );
$$;
revoke all on function public.fam_in_conversation(uuid, text) from public, anon;
grant execute on function public.fam_in_conversation(uuid, text) to authenticated;

drop policy if exists fam_messages_select on public.fam_messages;
create policy fam_messages_select on public.fam_messages for select to authenticated
  using (public.fam_in_conversation(family_id, conversation));

drop policy if exists fam_messages_insert on public.fam_messages;
create policy fam_messages_insert on public.fam_messages for insert to authenticated
  with check (
    sender_user = (select auth.uid())
    and sender_member = public.fam_my_member(family_id)
    and public.fam_in_conversation(family_id, conversation)
  );

-- People can delete (unsend) their own messages. Messages are never edited.
drop policy if exists fam_messages_delete on public.fam_messages;
create policy fam_messages_delete on public.fam_messages for delete to authenticated
  using (sender_user = (select auth.uid()));

drop policy if exists fam_chat_reads_all on public.fam_chat_reads;
create policy fam_chat_reads_all on public.fam_chat_reads for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.fam_in_conversation(family_id, conversation));

revoke all on public.fam_messages from anon;
revoke all on public.fam_chat_reads from anon;
revoke update on public.fam_messages from authenticated;

alter table public.fam_messages replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.fam_messages;
exception when duplicate_object then null; end $$;
