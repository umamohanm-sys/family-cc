-- Learning-app habits. The Zen Studios learning apps (Learn Tamil, Hindi, Telugu,
-- Kannada, Zen Code, Zen Test) report active minutes here once a minute. When a
-- person reaches 5 minutes in an app on a day, every Functional Family habit of
-- theirs that is linked to that app (fam_items.data->>'linkedApp') is checked off
-- for that day. The check runs in the database, so the habit updates even when
-- Functional Family isn't open.

create table if not exists public.zen_app_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  app text not null check (app in ('learntamil','learnhindi','learntelugu','learnkannada','learncoding','testme')),
  day date not null,
  seconds int not null default 0 check (seconds between 0 and 86400),
  logged_habits text[] not null default '{}', -- habits already auto-checked for this day
  updated_at timestamptz not null default now(),
  primary key (user_id, app, day)
);
alter table public.zen_app_usage enable row level security;
drop policy if exists zen_app_usage_select on public.zen_app_usage;
create policy zen_app_usage_select on public.zen_app_usage for select to authenticated
  using (user_id = (select auth.uid()));
revoke insert, update, delete on public.zen_app_usage from anon, authenticated;
-- AI assistants (OAuth clients) can't read it; see oauth.sql.
drop policy if exists no_oauth_clients on public.zen_app_usage;
create policy no_oauth_clients on public.zen_app_usage as restrictive for all to authenticated
  using (coalesce((select auth.jwt()->>'client_id'), '') = '')
  with check (coalesce((select auth.jwt()->>'client_id'), '') = '');

-- Check off linked habits for one person, app and day, once each.
create or replace function public.fam_auto_log_learning(p_user uuid, p_app text, p_day date)
returns int language plpgsql security definer set search_path = '' as $$
declare
  done text[];
  h record;
  n int := 0;
begin
  select logged_habits into done from public.zen_app_usage
    where user_id = p_user and app = p_app and day = p_day and seconds >= 300;
  if not found then return 0; end if;

  for h in
    select i.family_id, i.item_id, i.data->>'ownerId' as owner_id
    from public.fam_items i
    join public.fam_memberships m on m.family_id = i.family_id and m.user_id = p_user
    where i.kind = 'habit' and i.data->>'linkedApp' = p_app and i.data->>'ownerId' = m.member_id
      and not (i.item_id = any(done))
  loop
    -- Skip if the day is already ticked (by hand or on another device).
    if not exists (
      select 1 from public.fam_items l
      where l.family_id = h.family_id and l.kind = 'habit_log'
        and l.data->>'habitId' = h.item_id and l.data->>'loggedDate' = p_day::text
    ) then
      insert into public.fam_items (family_id, kind, item_id, data, owner_user)
      values (h.family_id, 'habit_log', left('hl-auto-' || h.item_id || '-' || p_day::text, 100),
        jsonb_build_object('id', left('hl-auto-' || h.item_id || '-' || p_day::text, 100), 'habitId', h.item_id,
          'familyId', h.family_id, 'ownerId', h.owner_id, 'loggedDate', p_day::text,
          'completed', true, 'count', 1, 'source', p_app),
        p_user)
      on conflict (family_id, kind, item_id) do nothing;
      n := n + 1;
    end if;
    update public.zen_app_usage set logged_habits = array_append(logged_habits, h.item_id)
      where user_id = p_user and app = p_app and day = p_day;
  end loop;
  return n;
end;
$$;
revoke all on function public.fam_auto_log_learning(uuid, text, date) from public, anon, authenticated;

-- Called by the learning apps about once a minute while someone is actively using them.
-- Credits at most the time since the last report (plus a little slack), so extra
-- calls or several open tabs can't inflate the total. Returns today's seconds.
create or replace function public.zen_track_usage(p_app text, p_day date, p_seconds int)
returns int language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  last_at timestamptz;
  elapsed int;
  credit int;
  total int;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if coalesce(auth.jwt()->>'client_id', '') <> '' then raise exception 'not available to connected apps'; end if;
  if p_app not in ('learntamil','learnhindi','learntelugu','learnkannada','learncoding','testme') then
    raise exception 'unknown app';
  end if;
  -- The app sends its local date; allow for time zones either side of UTC.
  if p_day not between (now() at time zone 'utc')::date - 1 and (now() at time zone 'utc')::date + 1 then
    raise exception 'bad day';
  end if;

  -- A new day starts as if the last report was a minute ago (two tabs can race here).
  insert into public.zen_app_usage (user_id, app, day, seconds, updated_at)
    values (uid, p_app, p_day, 0, now() - interval '70 seconds')
    on conflict (user_id, app, day) do nothing;
  select updated_at into last_at from public.zen_app_usage
    where user_id = uid and app = p_app and day = p_day for update;
  elapsed := greatest(0, floor(extract(epoch from now() - last_at))::int);
  -- 10 s of slack for timer jitter, but only once most of a minute has really passed.
  credit := least(greatest(coalesce(p_seconds, 0), 0), 60,
                  elapsed + case when elapsed >= 45 then 10 else 0 end);
  update public.zen_app_usage set seconds = least(seconds + credit, 86400), updated_at = now()
    where user_id = uid and app = p_app and day = p_day returning seconds into total;

  if total >= 300 then
    perform public.fam_auto_log_learning(uid, p_app, p_day);
  end if;
  return total;
end;
$$;
revoke all on function public.zen_track_usage(text, date, int) from public, anon;
grant execute on function public.zen_track_usage(text, date, int) to authenticated;

-- Functional Family calls this when it opens, so a habit linked after the 5 minutes
-- were reached still gets checked off. Returns today's minutes per app for the caller.
create or replace function public.fam_sync_learning_habits(p_day date)
returns table (app text, seconds int) language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  r record;
begin
  if uid is null then raise exception 'not signed in'; end if;
  for r in select u.app as a from public.zen_app_usage u
           where u.user_id = uid and u.day = p_day and u.seconds >= 300 loop
    perform public.fam_auto_log_learning(uid, r.a, p_day);
  end loop;
  return query select u.app, u.seconds from public.zen_app_usage u where u.user_id = uid and u.day = p_day;
end;
$$;
revoke all on function public.fam_sync_learning_habits(date) from public, anon;
grant execute on function public.fam_sync_learning_habits(date) to authenticated;
