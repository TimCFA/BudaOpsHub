// ===== THE PAGE'S OWN FILES, KEPT ON THE DEVICE (Dec 18 2026) =====
// Render bills every byte it sends (5 GB a month on the Hobby plan). On
// Dec 17 Manage → Health counted 165 MB of scripts and styles in a day,
// about 120 files every time the hub was opened: the phones' browsers
// (above all the Home screen app) weren't keeping them, although each one
// is sent as "keep for a year" (a `?v=` stamp of its contents, app.py
// `_file_stamp`). This keeps them here instead, which a Home screen app
// does keep.
//
// Only one kind of request is answered: a GET of /static/… with a `?v=`
// stamp. It is answered from what is kept, else fetched and kept, only if
// the server marked it `immutable` (it does only when the stamp is that
// file's own, so a kept file is never stale). Everything else, the page,
// every /api/ call, an unstamped file, goes to the network as if this
// weren't here. A new stamp of a file puts out the old one.
//
// Served from /sw.js (app.py `service_worker`) so it covers every page's
// address. Off: HUB_SW=off on the server sends a worker that clears what
// it kept and steps aside; `?nosw` on a page does the same on that device.
'use strict';
const SW_CACHE = 'hub-static-1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for(const name of await caches.keys()) if(name !== SW_CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

function swStamped(req){
  if(req.method !== 'GET') return false;
  const u = new URL(req.url);
  return u.origin === self.location.origin && u.pathname.startsWith('/static/') && u.searchParams.has('v');
}

async function swAnswer(req){
  const cache = await caches.open(SW_CACHE);
  const kept = await cache.match(req);
  if(kept) return kept;
  const res = await fetch(req);
  const cc = res.headers.get('Cache-Control') || '';
  if(res.status === 200 && res.type === 'basic' && /immutable/.test(cc)){
    const copy = res.clone();
    const path = new URL(req.url).pathname;
    (async () => {
      try{
        for(const old of await cache.keys()) if(new URL(old.url).pathname === path && old.url !== req.url) await cache.delete(old);
        await cache.put(req, copy);
      }catch(err){ /* full or private: the network keeps answering */ }
    })();
  }
  return res;
}

self.addEventListener('fetch', e => {
  if(!swStamped(e.request)) return;   // not ours: the browser does as it always did
  e.respondWith(swAnswer(e.request).catch(() => fetch(e.request)));
});
