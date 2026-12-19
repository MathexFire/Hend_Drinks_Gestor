// Versão do cache: aumente o número sempre que mudar arquivos listados em CORE_ASSETS
// (ex.: manifest.json, ícones ou index.html), para forçar a limpeza do cache antigo.
const CACHE_PREFIX = 'hend-drinks-pwa-';
const CACHE_NAME = CACHE_PREFIX + 'v2';
const APP_SHELL = './index.html';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './imagens/favicon.png',
  './imagens/icon-192.png',
  './imagens/icon-512.png',
  './imagens/icon-maskable-512.png'
];

// Resposta usada quando algo não está no cache e não há internet.
// Nunca retornar undefined aqui: isso causa TypeError dentro de respondWith().
function offlineResponse() {
  return new Response('Sem conexão com a internet.', {
    status: 503,
    statusText: 'Service Unavailable',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

// Só o index da aplicação é guardado como "página", para que outra página HTML
// nunca substitua o app no fallback offline.
function isShellRequest(url) {
  return url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.allSettled(
      CORE_ASSETS.map(async url => {
        try {
          const res = await fetch(url, { cache: 'no-cache' });
          if (res && res.ok) await cache.put(url, res);
        } catch (err) {
          // Um arquivo ausente não impede a instalação do restante
        }
      })
    );
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map(key => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

// Páginas HTML: rede primeiro (atualização imediata); se offline, usa o index em cache.
async function networkFirstPage(request, url) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok && isShellRequest(url)) {
      cache.put(APP_SHELL, response.clone()).catch(() => {});
    }
    return response;
  } catch (err) {
    const cachedShell = await cache.match(APP_SHELL);
    if (cachedShell) return cachedShell;
    return offlineResponse();
  }
}

// Demais arquivos locais: devolve o cache na hora e atualiza em segundo plano.
async function staleWhileRevalidate(event, request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  const networkPromise = fetch(request)
    .then(response => {
      if (response && response.ok) {
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    event.waitUntil(networkPromise);
    return cached;
  }

  const fresh = await networkPromise;
  return fresh || offlineResponse();
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isPage = request.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/');
  if (isPage) {
    event.respondWith(networkFirstPage(request, url));
    return;
  }

  event.respondWith(staleWhileRevalidate(event, request));
});
