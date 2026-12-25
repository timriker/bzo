/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// sw.js - Service worker: makes bzo installable and serves its bulky assets
// from disk, without ever letting cached code outlive the server that serves it.
//
// The client/server protocol is lockstep, so code is fetched network-first and
// the cache is only an offline fallback. Textures, audio, models and Three.js
// cannot desync anything, so those are served cache-first out of a cache keyed
// to the build the server is serving: any change to it changes the key, and
// a new worker carries over only the assets whose bytes the build left alone.
//
// The build id arrives in the worker's own script URL (`/sw.js?v=abdf5ccd7c45`).
// Because the registration URL is part of the worker's identity, a change
// installs a genuinely new worker with no build step and no ES module support
// required in workers.
//
// Keyed to the build rather than to the release version, which only moves when
// a release is cut. An edited texture during development is served cache-first,
// so under a release key it would outlive the reload the build check triggers --
// the client would fetch new code and old art.

const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';
const CACHE = `bzo-v${VERSION}`;
// The maps offline play needs, and their overview pictures, which the page
// keeps here itself (`keepOfflineMap` in client.js): the last world played
// and every map kept to practice on. Not versioned and never dropped with the
// others: a map file is named for its own content hash, so no build can make
// it stale, and dropping it would leave an updated app with nothing to drive
// until it was played online again.
const OFFLINE_CACHE = 'bzo-offline';

// The shell needed to boot the game, plus every module under `/js/`, which
// the server lists (`assetList`): the page imports most of those only at
// runtime, and an offline launch needs them all. Assets discovered later
// (textures, models, audio, addons) join the cache on first use.
const PRECACHE = [
  '/',
  '/index.html',
  '/styles.css',
  '/js/client.js',
  '/js/error-report.js',
  '/js/xr-launch.js',
  '/js/webxr.js',
  '/js/install.js',
  // Fetched only once a page finds itself offline, so never on first use.
  '/js/offline-worker.mjs',
  '/js/bot-host.mjs',
  '/js/bot-driver.mjs',
  '/js/player-ids.mjs',
  '/vendor/three/three.module.js',
  '/vendor/three/three.core.js',
  // The Three.js addons `public/js` imports, and theirs.
  '/vendor/three/addons/effects/AnaglyphEffect.js',
  '/vendor/three/addons/postprocessing/Pass.js',
  '/vendor/three/addons/utils/CameraUtils.js',
  '/vendor/three/addons/loaders/OBJLoader.js',
  '/vendor/three/addons/objects/Reflector.js',
  // The UI font's Latin files, which every page shows; other scripts join
  // the cache on first use.
  '/vendor/nunito/nunito-latin-wght-normal.woff2',
  '/vendor/nunito/nunito-latin-ext-wght-normal.woff2',
  '/favicon.svg',
  '/favicon.ico',
  // What offline play draws besides the player's own tank: the models a bot
  // or a missile may wear, and the flag.
  '/obj/bzflag.obj',
  '/obj/missile.obj',
  '/obj/modern.obj',
  '/obj/simple.obj',
  '/obj/wheeled6.obj',
  '/textures/flag.png',
];

// Paths whose contents change only on release, and which cannot cause a
// protocol desync if they lag. `/maps/` is the strongest of them: express
// serves that URL space out of `cache/maps/`, where every file is named for
// its own content hash and answered `immutable`, so a cache hit there is
// exact by construction rather than merely current. Network-first would
// re-fetch a whole world on every build change to be handed back the same
// bytes. Icons are excluded: a launcher keeps whichever one it was shown at
// install time, so a stale icon is the one kind that outlives the cache it
// came from.
const ASSET_PATHS = /^\/(?:textures|obj|audio|vendor|maps)\//;

// The digest a cached response was served under: its ETag, which the server
// makes from the file's content (`setContentEtag` in server.js), with the
// brotli sidecar's `-br` taken off. Anything else -- an mtime tag from an older
// server -- matches no digest.
function etagDigest(response) {
  const match = /^"([0-9a-f]+)(?:-br)?"$/.exec(response.headers.get('ETag') || '');
  return match ? match[1] : null;
}

// The server's list of this build's asset digests and `/js/` modules, or
// null if it cannot be had.
async function assetList() {
  try {
    const response = await fetch('/api/asset-digests', { cache: 'no-store' });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

// What the older caches hold that this build serves byte for byte, copied
// into this one, so an unchanged asset costs no request after an update
// (#180). A `/maps/` file is named for its own content, so it always is; any
// other asset only when its digest is the one the server now lists. Nothing
// is carried if the list cannot be had: every asset revalidates on first use.
async function carryUnchangedAssets(oldNames, digests) {
  if (oldNames.length === 0 || !digests) return;
  const cache = await caches.open(CACHE);
  for (const name of oldNames) {
    const old = await caches.open(name);
    for (const request of await old.keys()) {
      const { pathname } = new URL(request.url);
      if (!ASSET_PATHS.test(pathname)) continue;
      const response = await old.match(request);
      if (!response) continue;
      if (pathname.startsWith('/maps/') || etagDigest(response) === digests[pathname]) {
        await cache.put(request, response);
      }
    }
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // Drop every other version's cache here as well as in activate, once what
    // is still good in them has been carried over. Without skipWaiting a new
    // worker can wait indefinitely behind a page that never closes -- an
    // installed app on a phone may not close for days -- and until it
    // activates those older caches are still reachable.
    const names = await caches.keys();
    const oldNames = names.filter((n) => n !== CACHE && n !== OFFLINE_CACHE);
    const list = await assetList();
    await carryUnchangedAssets(oldNames, list?.digests).catch(() => {});
    await Promise.all(oldNames.map((n) => caches.delete(n)));
    // Individually, so one missing asset does not fail the whole install, and
    // not what the carry-over already brought from an older cache.
    const cache = await caches.open(CACHE);
    const urls = new Set([...PRECACHE, ...(list?.scripts || [])]);
    await Promise.all([...urls].map(async (url) => {
      if (await cache.match(url)) return;
      await cache.add(url).catch(() => {});
    }));
  })());
});

self.addEventListener('activate', (event) => {
  // Drop every other version's cache, then take over already-open pages.
  // Note there is no skipWaiting: a new worker waits for the next launch rather
  // than swapping the game's code out from under a running match.
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n !== CACHE && n !== OFFLINE_CACHE).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

// Always this version's cache, never the global `caches.match()`, which searches
// every cache present -- including one left by another version of the worker. A
// leftover generation answering a lookup defeats the whole point of keying the
// cache to the version, and does it silently: the served file is stale but the
// server, the headers and a hand-run fetch all look correct.
async function matchThisVersion(request) {
  const cache = await caches.open(CACHE);
  return cache.match(request);
}

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE);
      cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    const cached = await matchThisVersion(request);
    if (cached) return cached;
    // A page with a query (`/?practice=normal&map=...`) is the one page; its
    // script reads the query, so offline any of them is the cached shell.
    if (request.mode === 'navigate') {
      const shell = await (await caches.open(CACHE)).match('/');
      if (shell) return shell;
    }
    // An overview picture the page kept with a map to practice on offline.
    const kept = await (await caches.open(OFFLINE_CACHE)).match(request);
    if (kept) return kept;
    throw err;
  }
}

// A miss revalidates rather than trusting the HTTP cache. Assets are served
// with a seven day max-age, so a plain fetch on a miss would be answered from
// the HTTP cache without a request reaching the server -- and an edited texture
// would survive the new build, the new worker and the reload, all of which
// exist to get rid of it. Revalidating costs one conditional request, and an
// unchanged asset the install did not carry over answers 304 with no body.
async function cacheFirst(request) {
  const cached = await matchThisVersion(request);
  if (cached) return cached;
  let response;
  try {
    response = await fetch(request, { cache: 'no-cache' });
  } catch (err) {
    const kept = await (await caches.open(OFFLINE_CACHE)).match(request);
    if (kept) return kept;
    throw err;
  }
  if (response.ok) {
    const cache = await caches.open(CACHE);
    cache.put(request, response.clone());
  }
  return response;
}

async function networkThenKept(request) {
  try {
    return await fetch(request);
  } catch (err) {
    const kept = await (await caches.open(OFFLINE_CACHE)).match(request.url);
    if (kept) return kept;
    throw err;
  }
}

// Live server state: never cached, never intercepted. Plugin pages are the
// server's own pages, built per visitor and of no use offline.
function isCached(pathname) {
  return !pathname.startsWith('/api/') && !pathname.startsWith('/plugins/')
    && pathname !== '/manifest.webmanifest';
}

// The page's list of what it fetched before this worker controlled it
// (`cache-loaded` in client.js). Kept as a fetch through the worker would have
// kept it: only what the fetch handler caches, and nothing already held.
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'cache-loaded' || !Array.isArray(event.data.urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(event.data.urls.map(async (href) => {
      const url = new URL(href);
      if (url.origin !== self.location.origin || !isCached(url.pathname)) return;
      if (await cache.match(url.href)) return;
      await cache.add(url.href).catch(() => {});
    }));
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Another host's picture (a map's texture on images.bzflag.org) goes to the
  // network as ever; with none, the copy the page kept with a practice map.
  if (url.origin !== self.location.origin) {
    if (request.destination === 'image') event.respondWith(networkThenKept(request));
    return;
  }
  if (!isCached(url.pathname)) return;

  if (ASSET_PATHS.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // Navigations, HTML and JavaScript. `no-cache` on these responses means the
  // common case is a cheap 304 revalidation rather than a re-download, so this
  // stays fast while guaranteeing the running code matches the server.
  event.respondWith(networkFirst(request));
});
