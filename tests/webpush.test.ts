import assert from 'node:assert/strict';
import {
  b64urlDecode,
  b64urlEncode,
  buildPushRequest,
  concat,
  deriveKeys,
  type VapidKeys,
} from '../supabase/functions/fam-push/webpush.ts';

// RFC 8291 appendix A test vector for the key schedule
{
  const { cek, nonce } = await deriveKeys(
    b64urlDecode('kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs'),
    b64urlDecode('BTBZMqHH6r4Tts7J_aSIgg'),
    b64urlDecode('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'),
    b64urlDecode('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'),
    b64urlDecode('DGv6ra1nlYgDCS1FRnbzlw')
  );
  assert.equal(b64urlEncode(cek), 'oIhVW04MRdy2XN9CiKLxTg', 'RFC 8291 CEK');
  assert.equal(b64urlEncode(nonce), '4h_95klXJ5E_qnoN', 'RFC 8291 nonce');
}

// Round trip: what we send, a browser (the receiver) can decrypt
const ua = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
const uaPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey));
const authSecret = crypto.getRandomValues(new Uint8Array(16));
const vapidPair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
const vapid: VapidKeys = {
  publicKey: b64urlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', vapidPair.publicKey))),
  privateJwk: await crypto.subtle.exportKey('jwk', vapidPair.privateKey),
  subject: 'https://zenstudios.io/contact',
};
const payload = JSON.stringify({ title: 'Maya', body: 'Can someone pick me up? 🚗' });
const req = await buildPushRequest(
  { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', p256dh: b64urlEncode(uaPublic), auth: b64urlEncode(authSecret) },
  payload,
  vapid
);

// Receiver side (RFC 8188 + 8291)
const body = req.body;
const salt = body.slice(0, 16);
const rs = new DataView(body.buffer, body.byteOffset + 16, 4).getUint32(0);
assert.equal(rs, 4096);
const idlen = body[20];
const asPublic = body.slice(21, 21 + idlen);
const cipher = body.slice(21 + idlen);
const asKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256));
const { cek, nonce } = await deriveKeys(ecdh, authSecret, uaPublic, asPublic, salt);
const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, cipher));
assert.equal(plain[plain.length - 1], 2, 'last-record delimiter');
assert.equal(new TextDecoder().decode(plain.slice(0, -1)), payload);

// Headers and a VAPID JWT the push service can verify
assert.equal(req.headers['Content-Encoding'], 'aes128gcm');
assert.equal(req.headers.TTL, '86400');
const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(req.headers.Authorization);
assert.ok(m, 'vapid header shape');
const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(m[2])));
assert.equal(claims.aud, 'https://fcm.googleapis.com');
assert.equal(claims.sub, 'https://zenstudios.io/contact');
assert.ok(claims.exp > Date.now() / 1000 && claims.exp <= Date.now() / 1000 + 86400);
assert.equal(m[4], vapid.publicKey);
const ok = await crypto.subtle.verify(
  { name: 'ECDSA', hash: 'SHA-256' },
  vapidPair.publicKey,
  b64urlDecode(m[3]),
  new TextEncoder().encode(`${m[1]}.${m[2]}`)
);
assert.ok(ok, 'VAPID signature verifies');
assert.equal(concat(new Uint8Array([1]), new Uint8Array([2])).join(), '1,2');

console.log('webpush tests passed');
