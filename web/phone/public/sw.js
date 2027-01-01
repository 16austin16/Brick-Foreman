// Shows the notifications that the PC sends, also while the page is closed. It keeps nothing and looks at no requests.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
const text = (v, other) => typeof v === 'string' && v ? v : other;
self.addEventListener('push', (e) => {
  let m = {}; try { m = e.data.json() ?? {}; } catch { /* shown without words */ }
  e.waitUntil(self.registration.showNotification(text(m.title, 'Brick Foreman'), { body: text(m.body, 'Something waits for you.'), tag: text(m.tag, 'waits'), icon: 'icon.png', data: { go: text(m.go, 'waiting') } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close(); const at = text(e.notification.data?.go, ''), go = /^[a-z0-9/]{1,80}$/.test(at) ? at : 'waiting';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (all) => { const c = all[0]; if (!c) return self.clients.openWindow(`./#${go}`); c.postMessage({ go }); await c.focus().catch(() => {}); }));
});
