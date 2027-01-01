// The locked line between the owner's phone and the app on their PC. The sharing service in between passes it on and can read none of it.
// This file runs on both ends, so it uses only what browsers and Node share.
//
// Each end has a lasting key pair, and makes a fresh one for every connection. The line is locked with what comes out of both together,
// so nobody can read an old recording later, even with a lasting key, and only the phone and the PC that know each other get a line.
// A new phone is linked by six digits that both ends work out from all keys. The phone fixes its part before it sees the PC's (commit),
// so somebody in between has one try in a million, and only while the owner has the page for it open.

export const MOST = 128 * 1024, VERSION = 1;
type Pair = { publicKey: CryptoKey; privateKey: CryptoKey };
/** A lasting key pair with the public half written out. */
export interface Own { pair: Pair; pub: string }
export interface Line { send(data: Uint8Array): Promise<void>; /** Opens the next message. Throws when it is not the one that was sent, or comes twice. */ open(data: Uint8Array): Promise<Uint8Array> }
export type First = { v: number; commit: string; /** What the phone is, for the owner's list. */ name: string } | { v: number; s: string; e: string };
export type Hello = { s: string; e: string; n: string };

const EC = { name: 'ECDH', namedCurve: 'P-256' }, text = new TextEncoder(), sub = () => crypto.subtle;
type Bytes = Uint8Array<ArrayBuffer>;
export const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
export const raw = (s: string): Bytes => { if (typeof s !== 'string' || s.length > 200 || !/^[\w-]+$/.test(s)) throw new Error('Not a key'); return Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)); };
export const randomText = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const sha = async (s: string): Promise<Bytes> => new Uint8Array(await sub().digest('SHA-256', text.encode(s)));
const join = (...l: Uint8Array[]): Bytes => { const out = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of l) { out.set(x, at); at += x.length; } return out; };

export async function makeKey(/** False: the private half can be used but never read, not even by the page itself. */ readable = false): Promise<Own> { const pair = await sub().generateKey(EC, readable, ['deriveBits']) as Pair; return { pair, pub: b64(new Uint8Array(await sub().exportKey('raw', pair.publicKey))) }; }
export const keepKey = async (k: Own) => JSON.stringify({ key: await sub().exportKey('jwk', k.pair.privateKey), pub: k.pub });
export async function loadKey(saved: string): Promise<Own> { const { key, pub } = JSON.parse(saved); return { pub, pair: { privateKey: await sub().importKey('jwk', key, EC, true, ['deriveBits']), publicKey: await sub().importKey('raw', raw(pub), EC, true, []) } }; }
const shared = async (mine: Own, theirs: string) => new Uint8Array(await sub().deriveBits({ name: 'ECDH', public: await sub().importKey('raw', raw(theirs), EC, false, []) }, mine.pair.privateKey, 256));

/** What the phone promises before it has seen anything of the PC. */
export const promise = async (p: Hello) => b64(await sha(`brick-foreman commit\n${p.s}\n${p.e}\n${p.n}`));
/** The six digits. The same on both ends only when nobody sits in between with keys of their own. */
export async function digits(phone: Hello, pc: Hello) { const d = await sha(`brick-foreman digits\n${phone.s}\n${phone.e}\n${phone.n}\n${pc.s}\n${pc.e}\n${pc.n}`); return String(new DataView(d.buffer).getUint32(0) % 1_000_000).padStart(6, '0'); }

/** The line itself. Both ends end up with the same two keys, one for each direction, or with a line on which nothing opens. */
export async function line(side: 'phone' | 'pc', mine: { s: Own; e: Own }, theirs: { s: string; e: string }, send: (data: Uint8Array) => void): Promise<Line> {
  const phone = side === 'phone', [ps, pe, cs, ce] = phone ? [mine.s.pub, mine.e.pub, theirs.s, theirs.e] : [theirs.s, theirs.e, mine.s.pub, mine.e.pub];
  const both = await shared(mine.e, theirs.e), phoneIs = await (phone ? shared(mine.s, theirs.e) : shared(mine.e, theirs.s)), pcIs = await (phone ? shared(mine.e, theirs.s) : shared(mine.s, theirs.e));
  const from = await sub().importKey('raw', join(both, phoneIs, pcIs), 'HKDF', false, ['deriveKey']), salt = await sha(`brick-foreman line ${VERSION}\n${ps}\n${pe}\n${cs}\n${ce}`);
  const key = (way: string, use: KeyUsage) => sub().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: text.encode(way) }, from, { name: 'AES-GCM', length: 256 }, false, [use]);
  const out = await key(phone ? 'phone to pc' : 'pc to phone', 'encrypt'), into = await key(phone ? 'pc to phone' : 'phone to pc', 'decrypt'); let sent = 0, got = 0;
  const count = (n: number) => { const iv = new Uint8Array(12); new DataView(iv.buffer).setBigUint64(4, BigInt(n)); return iv; };
  let sending: Promise<unknown> = Promise.resolve(), opening: Promise<unknown> = Promise.resolve();
  return { // one after the other, because the place in the order is part of the lock
    send(data) { const at = sending.then(async () => { send(new Uint8Array(await sub().encrypt({ name: 'AES-GCM', iv: count(sent++) }, out, data as Bytes))); }); sending = at.catch(() => {}); return at; },
    open(data) { const at = opening.then(async () => { const v = new Uint8Array(await sub().decrypt({ name: 'AES-GCM', iv: count(got) }, into, data as Bytes)); got++; return v; }); opening = at.catch(() => {}); return at; },
  };
}

// What goes through it: words as JSON, and files in pieces. The first byte says which.
const back = new TextDecoder();
export const words = (v: unknown) => join(new Uint8Array([0]), text.encode(JSON.stringify(v)));
export const piece = (id: number, last: boolean, data: Uint8Array) => { const head = new Uint8Array(6); head[0] = 1; new DataView(head.buffer).setUint32(1, id); head[5] = last ? 1 : 0; return join(head, data); };
export type Read = { kind: 'words'; value: any } | { kind: 'piece'; id: number; last: boolean; data: Bytes };
export function read(d: Uint8Array): Read { if (d[0] === 0) return { kind: 'words', value: JSON.parse(back.decode(d.subarray(1))) }; if (d[0] !== 1 || d.length < 6) throw new Error('Not understood'); return { kind: 'piece', id: new DataView(d.buffer, d.byteOffset).getUint32(1), last: d[5] === 1, data: d.slice(6) as Bytes }; }
/** Before there is a line, both ends say who they are in plain JSON, marked with {. A locked message starts with anything, so it is told apart by where the two are. */
export const plain = (v: unknown) => text.encode(JSON.stringify(v));
export const unplain = (d: Uint8Array): any => { if (d.length > 1000) throw new Error('Too long'); return JSON.parse(back.decode(d)); };
