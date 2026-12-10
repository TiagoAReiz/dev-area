// Service worker do Jarvis: só notificações push (sem cache offline). Servido sem cookie (PWA_PUBLICOS no server.mjs).
// O payload chega mínimo: { titulo, corpo, url, tag }.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { corpo: e.data ? e.data.text() : '' }; }
  const url = typeof d.url === 'string' && d.url.startsWith('/') ? d.url : '/jarvis';
  // o iOS exige que todo push mostre uma notificação (senão cancela a inscrição)
  e.waitUntil(self.registration.showNotification(d.titulo || 'Jarvis', {
    body: d.corpo || '',
    tag: d.tag || undefined,
    icon: '/jarvis-192.png',
    badge: '/jarvis-192.png',
    data: { url },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/jarvis', self.location.origin).href;
  e.waitUntil((async () => {
    const abertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const mesma = abertas.find((c) => c.url === url) || abertas[0];
    if (mesma) {
      if (mesma.url !== url && 'navigate' in mesma) { try { await mesma.navigate(url); } catch { /* outra origem */ } }
      return mesma.focus();
    }
    return self.clients.openWindow(url);
  })());
});
