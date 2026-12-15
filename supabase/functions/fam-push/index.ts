// Sends a Web Push to family members' devices when a chat message is posted.
// Called by the fam_messages insert trigger (see supabase/push.sql) with a shared secret.
// Vault secrets used: fam_push_secret, fam_vapid_private_jwk, fam_vapid_public_key.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { b64urlEncode, buildPushRequest, type VapidKeys } from './webpush.ts';

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

// Keys live in Supabase Vault and never leave Supabase. The VAPID key pair is
// created here on first run; fam_push_config() and fam_push_store_vapid() can
// only be called with the service role.
let config: Promise<{ secret: string; vapid: VapidKeys }> | null = null;

async function readConfig() {
  const { data, error } = await supabase.rpc('fam_push_config');
  if (error) throw error;
  return data as { secret?: string; vapid_private_jwk?: string; vapid_public_key?: string };
}

function loadConfig() {
  config ??= (async () => {
    let data = await readConfig();
    if (!data.secret) throw new Error('push secret missing');
    if (!data.vapid_private_jwk || !data.vapid_public_key) {
      const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
        'sign',
        'verify',
      ])) as CryptoKeyPair;
      const { kty, crv, d, x, y } = await crypto.subtle.exportKey('jwk', pair.privateKey);
      const publicKey = b64urlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
      const { error } = await supabase.rpc('fam_push_store_vapid', {
        p_private_jwk: JSON.stringify({ kty, crv, d, x, y }),
        p_public_key: publicKey,
      });
      if (error) throw error;
      data = await readConfig(); // another instance may have stored its pair first
    }
    return {
      secret: data.secret!,
      vapid: {
        publicKey: data.vapid_public_key!,
        privateJwk: JSON.parse(data.vapid_private_jwk!),
        subject: 'https://zenstudios.io/contact',
      },
    };
  })().catch((err) => {
    config = null;
    throw err;
  });
  return config;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const { secret, vapid } = await loadConfig();
  if (!timingSafeEqual(req.headers.get('x-push-secret') || '', secret)) return json(401, { error: 'auth' });

  const { message_id, warmup } = await req.json().catch(() => ({}));
  if (warmup === true) return json(200, { ready: true, publicKey: vapid.publicKey });
  if (typeof message_id !== 'string') return json(400, { error: 'message_id' });

  const { data: msg } = await supabase
    .from('fam_messages')
    .select('id, family_id, conversation, sender_user, sender_member, body')
    .eq('id', message_id)
    .maybeSingle();
  if (!msg) return json(200, { sent: 0, reason: 'gone' });

  // Who should hear about it: everyone in the family chat, or the other person in a DM.
  let recipients = supabase
    .from('fam_memberships')
    .select('user_id, member_id')
    .eq('family_id', msg.family_id)
    .neq('user_id', msg.sender_user);
  if (msg.conversation !== 'family') {
    const pair = msg.conversation.slice(3).split('|');
    recipients = recipients.in('member_id', pair);
  }
  const { data: people } = await recipients;
  const userIds = (people || []).map((p) => p.user_id);
  if (userIds.length === 0) return json(200, { sent: 0 });

  const [{ data: subs }, { data: senderItem }, { data: family }] = await Promise.all([
    supabase
      .from('fam_push_subscriptions')
      .select('endpoint, p256dh, auth')
      .eq('family_id', msg.family_id)
      .in('user_id', userIds),
    supabase
      .from('fam_items')
      .select('data')
      .eq('family_id', msg.family_id)
      .eq('kind', 'member')
      .eq('item_id', msg.sender_member)
      .maybeSingle(),
    supabase.from('fam_groups').select('name').eq('id', msg.family_id).maybeSingle(),
  ]);
  if (!subs || subs.length === 0) return json(200, { sent: 0 });

  const senderName = (senderItem?.data as { displayName?: string } | null)?.displayName || 'Someone';
  const isFamily = msg.conversation === 'family';
  const text = msg.body.length > 180 ? `${msg.body.slice(0, 177)}…` : msg.body;
  const payload = JSON.stringify({
    title: isFamily ? `${senderName} · ${family?.name || 'Family'}` : senderName,
    body: text,
    conversation: msg.conversation,
    tag: `chat-${msg.conversation}`,
  });

  let sent = 0;
  const gone: string[] = [];
  await Promise.all(
    subs.map(async (s) => {
      try {
        const r = await buildPushRequest(s, payload, vapid, { ttl: 86400, urgency: 'high' });
        const res = await fetch(r.url, { method: 'POST', headers: r.headers, body: r.body });
        if (res.status === 404 || res.status === 410) gone.push(s.endpoint);
        else if (res.ok) sent++;
        else console.warn('push failed', res.status, new URL(s.endpoint).host, await res.text().catch(() => ''));
      } catch (err) {
        console.warn('push error', new URL(s.endpoint).host, String(err));
      }
    })
  );
  // Subscriptions the push service says no longer exist.
  if (gone.length) await supabase.from('fam_push_subscriptions').delete().in('endpoint', gone);

  return json(200, { sent, removed: gone.length, of: subs.length });
});
