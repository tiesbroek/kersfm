// Alleen nodig voor de melding "een DJ is live". Bewaart niets.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then(open =>
    open.length ? open[0].focus() : self.clients.openWindow('/')));
});
