-- AI assistants connect to Functional Family through Supabase Auth's OAuth 2.1
-- server. Their access tokens carry a client_id claim; ordinary app sign-ins don't.
-- This project is shared by every Zen Studios app, so tokens issued to an
-- assistant are refused on every table that isn't Functional Family's.
-- Restrictive policies are ANDed with each table's existing policies.
-- When a new app adds tables to this project, run the block again.
do $$
declare t record;
begin
  for t in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relname not like 'fam\_%'
  loop
    execute format('drop policy if exists no_oauth_clients on public.%I', t.relname);
    execute format(
      'create policy no_oauth_clients on public.%I as restrictive for all to authenticated
         using (coalesce((select auth.jwt()->>''client_id''), '''') = '''')
         with check (coalesce((select auth.jwt()->>''client_id''), '''') = '''')',
      t.relname);
  end loop;
end $$;
