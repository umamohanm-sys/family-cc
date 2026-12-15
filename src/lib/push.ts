import { supabase } from './supabase';

/**
 * on / off: this device can get notifications, and they are (or aren't) turned on.
 * denied: the person blocked notifications for this site in the browser or phone settings.
 * needs-install: iPhone or iPad in Safari; push only works once the app is on the Home Screen.
 * unsupported: this browser has no Web Push.
 */
export type PushState = 'on' | 'off' | 'denied' | 'needs-install' | 'unsupported';

const WANTED_KEY = 'zenfamily_push_wanted_v1';

function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function hasPushApi() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export function base64UrlToBytes(text: string): Uint8Array<ArrayBuffer> {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array) {
  if (!a || a.byteLength !== b.length) return false;
  const x = new Uint8Array(a);
  return x.every((v, i) => v === b[i]);
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing) return existing;
  // First visit: wait briefly for the app's service worker to install.
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
  ]);
}

export async function getPushState(): Promise<PushState> {
  if (!hasPushApi()) return isIOS() && !isStandalone() ? 'needs-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? 'on' : 'off';
}

async function publicKey(): Promise<Uint8Array<ArrayBuffer>> {
  const { data, error } = await supabase.rpc('fam_push_public_key');
  if (error || typeof data !== 'string' || !data) throw new Error('Notifications aren’t set up on the server yet.');
  return base64UrlToBytes(data);
}

async function save(familyId: string, sub: PushSubscription) {
  const { error } = await supabase.rpc('fam_save_push_subscription', {
    p_family: familyId,
    p_endpoint: sub.endpoint,
    p_p256dh: bytesToBase64Url(sub.getKey('p256dh')),
    p_auth: bytesToBase64Url(sub.getKey('auth')),
    p_user_agent: navigator.userAgent.slice(0, 300),
  });
  if (error) throw error;
}

async function subscribe(familyId: string): Promise<void> {
  const reg = await registration();
  if (!reg) throw new Error('The app is still installing. Try again in a moment.');
  const key = await publicKey();
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await save(familyId, sub);
}

/** Ask permission (must run from a tap) and register this device. Returns an error message or null. */
export async function enablePush(familyId: string): Promise<string | null> {
  const state = await getPushState();
  if (state === 'needs-install') return 'Add the app to your Home Screen first, then turn on notifications from there.';
  if (state === 'unsupported') return 'This browser can’t show notifications.';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return permission === 'denied'
      ? 'Notifications are blocked. Allow them for this site in your settings, then try again.'
      : 'Notifications weren’t turned on.';
  }
  try {
    await subscribe(familyId);
    localStorage.setItem(WANTED_KEY, '1');
    return null;
  } catch (err) {
    return (err as Error)?.message || 'Couldn’t turn on notifications.';
  }
}

export async function disablePush(): Promise<void> {
  localStorage.removeItem(WANTED_KEY);
  const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await supabase.from('fam_push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe();
}

/**
 * On app start: keep this device's subscription current on the server (the push
 * service can rotate it, or another family member may have used this browser).
 * Never prompts.
 */
export async function refreshPush(familyId: string): Promise<void> {
  if (!hasPushApi() || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub || localStorage.getItem(WANTED_KEY)) await subscribe(familyId);
}
