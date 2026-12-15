-- Functional Family push notifications. Run after chat.sql.
-- Each row is one device that asked for notifications. When a chat message is
-- inserted, a trigger calls the fam-push Edge Function, which sends the push.
-- Secrets live in Supabase Vault, never in this file:
--   fam_push_secret        shared by this trigger and the function; generated below
--   fam_vapid_private_jwk  VAPID private key (JWK JSON), created by the function on first run
--   fam_vapid_public_key   VAPID public key (base64url), read by the app via fam_push_public_key()

create extension if not exists pg_net;

create table if not exists public.fam_push_subscriptions (
  endpoint text primary key check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  family_id uuid not null references public.fam_groups(id) on delete cascade,
  p256dh text not null check (char_length(p256dh) between 80 and 100),
  auth text not null check (char_length(auth) between 16 and 30),
  user_agent text check (char_length(user_agent) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists fam_push_subscriptions_user_idx on public.fam_push_subscriptions(user_id);
create index if not exists fam_push_subscriptions_family_idx on public.fam_push_subscriptions(family_id);

alter table public.fam_push_subscriptions enable row level security;

drop policy if exists fam_push_select on public.fam_push_subscriptions;
create policy fam_push_select on public.fam_push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists fam_push_delete on public.fam_push_subscriptions;
create policy fam_push_delete on public.fam_push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.fam_push_subscriptions from anon;
revoke insert, update on public.fam_push_subscriptions from authenticated;

-- Save this device for the caller. An endpoint belongs to one browser profile,
-- so if someone else signed in on it before, it moves to the caller.
create or replace function public.fam_save_push_subscription(
  p_family uuid, p_endpoint text, p_p256dh text, p_auth text, p_user_agent text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.fam_is_member(p_family) then raise exception 'not a member'; end if;
  insert into public.fam_push_subscriptions(endpoint, user_id, family_id, p256dh, auth, user_agent)
  values (p_endpoint, auth.uid(), p_family, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, family_id = excluded.family_id, p256dh = excluded.p256dh,
        auth = excluded.auth, user_agent = excluded.user_agent, updated_at = now();
end;
$$;
revoke all on function public.fam_save_push_subscription(uuid, text, text, text, text) from public, anon;
grant execute on function public.fam_save_push_subscription(uuid, text, text, text, text) to authenticated;

create or replace function public.fam_notify_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  secret text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'fam_push_secret';
  if secret is null then return new; end if;
  perform net.http_post(
    url := 'https://rqrncajjwzsvvguvglxq.supabase.co/functions/v1/fam-push',
    body := jsonb_build_object('message_id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
    timeout_milliseconds := 8000
  );
  return new;
end;
$$;
revoke all on function public.fam_notify_message() from public, anon, authenticated;

drop trigger if exists fam_messages_push on public.fam_messages;
create trigger fam_messages_push after insert on public.fam_messages
  for each row execute function public.fam_notify_message();

-- Read by the fam-push function with the service role only.
create or replace function public.fam_push_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'secret', (select decrypted_secret from vault.decrypted_secrets where name = 'fam_push_secret'),
    'vapid_private_jwk', (select decrypted_secret from vault.decrypted_secrets where name = 'fam_vapid_private_jwk'),
    'vapid_public_key', (select decrypted_secret from vault.decrypted_secrets where name = 'fam_vapid_public_key')
  );
$$;
revoke all on function public.fam_push_config() from public, anon, authenticated;
grant execute on function public.fam_push_config() to service_role;

create extension if not exists pgcrypto with schema extensions;

-- Generate the trigger secret inside the database; its value is never shown.
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'fam_push_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'fam_push_secret', 'Functional Family push trigger secret');
  end if;
end $$;

-- The fam-push function creates its VAPID key pair on first run and stores it here.
create or replace function public.fam_push_store_vapid(p_private_jwk text, p_public_key text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from vault.secrets where name = 'fam_vapid_private_jwk') then return; end if;
  perform vault.create_secret(p_private_jwk, 'fam_vapid_private_jwk', 'Functional Family VAPID private key');
  perform vault.create_secret(p_public_key, 'fam_vapid_public_key', 'Functional Family VAPID public key');
end;
$$;
revoke all on function public.fam_push_store_vapid(text, text) from public, anon, authenticated;
grant execute on function public.fam_push_store_vapid(text, text) to service_role;

-- The public key browsers need to subscribe. Public by design.
create or replace function public.fam_push_public_key() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'fam_vapid_public_key';
$$;
revoke all on function public.fam_push_public_key() from public, anon;
grant execute on function public.fam_push_public_key() to authenticated;
