// Notifications on the owner's phone (Web Push). The PC locks each one for that phone alone (RFC 8291) and hands it to the service of the phone's maker,
// which brings it to the phone and can read none of it. The sharing service has no part in this.
import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from 'node:crypto';

/** Where the notifications of one phone go. */
export interface Sub { endpoint: string; /** The phone's public key and its secret, in base64url. */ p256dh: string; auth: string }
/** What a notification says. go: the page it opens. */
export interface Say { title: string; body: string; tag: string; go: string }

// The address comes from the phone, so only the real services are ever called: Apple, Google, Mozilla and Microsoft.
const SERVICES = /^(?:[a-z0-9-]+\.)*push\.apple\.com$|^fcm\.googleapis\.com$|^jmt17\.google\.com$|^(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com$|^(?:[a-z0-9-]+\.)*notify\.windows\.com$/;
const raw = (v: unknown, bytes: number) => { const b = typeof v === 'string' && /^[\w-]+=*$/.test(v) ? Buffer.from(v, 'base64url') : null; if (b?.length !== bytes) throw new Error('This phone did not give a usable address for notifications.'); return b; };
export function subOf(v: any): Sub {
  let u: URL | null = null; try { u = typeof v?.endpoint === 'string' && v.endpoint.length < 2000 ? new URL(v.endpoint) : null; } catch { /* not one */ }
  if (!u || u.protocol !== 'https:' || u.port || u.username || u.password || !SERVICES.test(u.hostname)) throw new Error('Notifications from this browser are not supported.');
  return { endpoint: u.href, p256dh: raw(v.p256dh, 65).toString('base64url'), auth: raw(v.auth, 16).toString('base64url') };
}

/** Locks it for one phone. made: only for the test with the example of the standard. */
export function lock(text: string, sub: Sub, made?: { key: string; salt: string }): Buffer {
  const phone = raw(sub.p256dh, 65), me = createECDH('prime256v1'), pub = made ? (me.setPrivateKey(Buffer.from(made.key, 'base64url')), me.getPublicKey()) : me.generateKeys(), salt = made ? Buffer.from(made.salt, 'base64url') : randomBytes(16);
  const hkdf = (key: Uint8Array, s: Uint8Array, info: Uint8Array | string, n: number) => Buffer.from(hkdfSync('sha256', key, s, info, n));
  const ikm = hkdf(me.computeSecret(phone), raw(sub.auth, 16), Buffer.concat([Buffer.from('WebPush: info\0'), phone, pub]), 32), c = createCipheriv('aes-128-gcm', hkdf(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), hkdf(ikm, salt, 'Content-Encoding: nonce\0', 12));
  return Buffer.concat([salt, Buffer.from([0, 0, 16, 0, 65]), pub, c.update(text), c.update(Buffer.from([2])), c.final(), c.getAuthTag()]);
}

/** The key that shows the services that it is always the same sender. */
export const makeSender = (): JsonWebKey => generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
/** Its public half, as a phone wants it. */
export const senderOf = (k: JsonWebKey) => Buffer.concat([Buffer.from([4]), Buffer.from(k.x!, 'base64url'), Buffer.from(k.y!, 'base64url')]).toString('base64url');

const WAIT = 12 * 3600; // how long the service keeps it while the phone is off, in seconds
/** False: the phone does not take any more from here, so its address can go. Throws when the service could not be reached. */
export async function push(k: JsonWebKey, sub: Sub, say: Say, get: typeof fetch = fetch, pause = 5000): Promise<boolean> {
  const part = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url'), to = subOf(sub);
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(to.endpoint).origin, exp: Math.floor(Date.now() / 1000) + WAIT, sub: 'https://github.com/16austin16/Brick-Foreman' })}`;
  const proof = sign('sha256', Buffer.from(head), { key: createPrivateKey({ key: k, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url');
  for (let n = 1; ; n++) {
    const r = await get(to.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { Authorization: `vapid t=${head}.${proof}, k=${senderOf(k)}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(WAIT), Urgency: 'high' }, body: new Uint8Array(lock(JSON.stringify(say), to)) }).catch(() => null);
    if (r?.ok) return true; if (r && [400, 401, 403, 404, 410].includes(r.status)) return false; if (n === 3) throw new Error(r ? `The notification service answered ${r.status}.` : 'The notification service could not be reached.');
    await new Promise((ok) => setTimeout(ok, pause * n));
  }
}
