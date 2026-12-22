/// <reference lib="webworker" />
import { precacheAndRoute } from 'workbox-precaching'

// Service worker próprio (vite-plugin-pwa, strategies: injectManifest). Mantém o precache do
// app shell (Workbox) e o clique em notificação. O Web Push (app 100% fechado na PWA) foi
// removido em 22/12/2026 — o app não é hospedado na web e o cron dele enchia o banco.

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<{ url: string; revision: string | null }> }

precacheAndRoute(self.__WB_MANIFEST)

// registerType: 'autoUpdate' → assume o controle assim que a nova versão ativa.
self.skipWaiting()
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const existing = windows.find((c) => 'focus' in c) as WindowClient | undefined
      if (existing) {
        await existing.focus()
      } else {
        await self.clients.openWindow('/')
      }
    })(),
  )
})
