const CACHE_NAME = 'openschem-app-shell-v1';
const SHELL_PATH = '/__openschem-shell';

function shellKey(userId) {
  const url = new URL(SHELL_PATH, self.location.origin);
  url.searchParams.set('user', userId);
  return url.href;
}

async function cacheAppShell(response) {
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html') ||
      new URL(response.url).pathname !== '/') return false;
  const html = await response.clone().text();
  const marker = 'window.OS_SERVER=';
  const start = html.indexOf(marker);
  const end = html.indexOf(';', start);
  if (start < 0 || end < 0) return false;
  const config = JSON.parse(html.slice(start + marker.length, end));
  const userId = config && config.user && config.user.id;
  if (!userId) return false;
  const cache = await caches.open(CACHE_NAME);
  await cache.put(shellKey(userId), response.clone());
  return true;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const response = await fetch('/', { credentials: 'include', cache: 'no-store' });
    if (!await cacheAppShell(response)) throw new Error('Authenticated app shell could not be cached.');
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || request.mode !== 'navigate' || url.origin !== self.location.origin || url.pathname !== '/') return;
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      await cacheAppShell(response);
      return response;
    } catch (error) {
      const userId = url.searchParams.get('u');
      if (userId) {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(shellKey(userId));
        if (cached) return cached;
      }
      return new Response('OpenSchem is unavailable offline until this account has loaded a project online.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  })());
});
