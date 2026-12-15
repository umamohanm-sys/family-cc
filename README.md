# Functional Family

Shared tasks, one family calendar, goals and habits, and a private journal for every member of the family. Part of [Zen Studios](https://zenstudios.io).

Live at **https://functionalfamily.zenstudios.io** (once deployed).

## How it works

- **Sign-in** goes through Zen Auth (`auth.zenstudios.io`). The session cookie is shared by every `*.zenstudios.io` app, so one Zen Studios account works everywhere.
- **Families.** The first person to sign in starts a family and becomes a parent. Parents invite others from the Family tab; each invite has a 6-character code and a link (`/?invite=CODE`) that works for 14 days.
- **Data** lives in the shared Supabase project (`rqrncajjwzsvvguvglxq`), in three tables defined in [`supabase/schema.sql`](supabase/schema.sql):
  - `fam_groups` — one row per family
  - `fam_memberships` — which account belongs to which family, and its role
  - `fam_items` — every task, event, goal, habit, journal entry, etc., one JSON row each
- **Privacy is enforced by the database**, not just the app: row-level security limits each family's rows to its members, and a journal entry is readable only by its author unless it is shared with parents or the whole family. Only parents can change members, invitations or the family name.
- **Sync.** The app keeps a local copy (works offline), sends only the records that changed, and receives other members' changes live through Supabase Realtime.
- **Chat.** A family group chat plus one-to-one chats between any two members, in `fam_messages` (and `fam_chat_reads` for unread counts), defined in [`supabase/chat.sql`](supabase/chat.sql). One-to-one chats are visible only to the two people in them, parents included. Messages arrive live through Supabase Realtime; people can delete (unsend) their own messages but not edit them. A message sent offline shows "Not sent" and is resent when the connection returns.
- **Push notifications** for new chat messages, turned on per device in Settings (or from the prompt in Chat). Defined in [`supabase/push.sql`](supabase/push.sql): devices are stored in `fam_push_subscriptions`, and an insert trigger on `fam_messages` calls the `fam-push` Edge Function ([`supabase/functions/fam-push`](supabase/functions/fam-push)), which sends standard Web Push (RFC 8291/8292, WebCrypto only) to the people who should hear about it. The VAPID key pair and the trigger secret live in Supabase Vault and never leave Supabase; the function creates the key pair on first run. The service worker handlers are in [`public/push-sw.js`](public/push-sw.js). On iPhone and iPad, push works only after the app is added to the Home Screen (iOS 16.4+).
- **Demo.** "Try the demo" loads a sample family that stays in the browser and is never uploaded.

## Development

```bash
npm ci
npm run dev      # local dev server
npm test         # sync logic checks
npm run lint
npm run build    # type-check + production build into dist/
```

## Deploying

Cloudflare Worker **`functional-family`** (static assets, see `wrangler.jsonc`) on the custom domain `functionalfamily.zenstudios.io`. Workers Builds deploys on every push to `main`.

## Design

Uses the Zen Studios "warm cards" design system shared with zenstudios.io and the Learn apps — tokens are in `src/index.css`.
