// Turning notifications on and off on this phone. They come from the PC itself, locked for this phone (server/push.ts).
import type { connect } from './line.ts';
type Ask = ReturnType<typeof connect>['ask'];

/** home: an iPhone only allows it for a page on the home screen. */
export type Can = 'yes' | 'home' | 'blocked' | 'no';
const KEPT = 'notifications', apple = /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const can = (): Can => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window ? Notification.permission === 'denied' ? 'blocked' : 'yes' : apple && !matchMedia('(display-mode: standalone)').matches ? 'home' : 'no';
export const isOn = () => localStorage.getItem(KEPT) === 'on' && can() === 'yes' && Notification.permission === 'granted';

const types = (window as any).trustedTypes?.createPolicy('worker', { createScriptURL: (u: string) => { if (u !== 'sw.js') throw new Error('Not the worker'); return u; } });
const worker = async () => { await navigator.serviceWorker.register(types ? types.createScriptURL('sw.js') : 'sw.js'); return navigator.serviceWorker.ready; };
const b64 = (b: ArrayBuffer | null) => btoa(String.fromCharCode(...new Uint8Array(b ?? new ArrayBuffer(0)))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

async function give(ask: Ask, test: boolean) {
  const { key } = await ask<{ key: string }>('push').catch((e) => { throw /only possible on your PC/.test(e.message) ? new Error('The app on your PC is an older version. Press Update now there first.') : e; });
  const s = await address(key).catch(() => { throw new Error('This browser did not allow it. Try again, or open the page in another browser.'); });
  await ask('push', { sub: { endpoint: s.endpoint, p256dh: b64(s.getKey('p256dh')), auth: b64(s.getKey('auth')) }, test });
}
async function address(key: string) {
  const w = await worker(); let s = await w.pushManager.getSubscription();
  if (s && b64(s.options.applicationServerKey) !== key) { await s.unsubscribe(); s = null; } // made for another PC
  return s ?? await w.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)) });
}
/** Has to run right from a press, or the phone does not ask. */
export async function turnOn(ask: Ask) {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Your phone does not allow notifications from this page. You can change that in the settings of your phone.');
  await give(ask, true); localStorage.setItem(KEPT, 'on');
}
export async function turnOff(ask?: Ask) {
  localStorage.removeItem(KEPT); const s = await navigator.serviceWorker?.getRegistration().then((w) => w?.pushManager?.getSubscription()); await s?.unsubscribe(); await ask?.('push', { off: true });
}
/** The phone can change its address by itself, so the PC gets it again each time. */
export const renew = (ask: Ask) => isOn() ? give(ask, false).catch(() => {}) : Promise.resolve();
