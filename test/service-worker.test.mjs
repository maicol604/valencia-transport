import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');

function tileURL(longitude, latitude, zoom = 13) {
  const count = 2 ** zoom;
  const x = Math.floor((longitude + 180) / 360 * count);
  const y = Math.floor((1 - Math.asinh(Math.tan(latitude * Math.PI / 180)) / Math.PI) / 2 * count);
  return `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
}

async function serviceWorker(fetchImpl = async () => new Response('tile', { headers: { 'Cache-Control': 'public, max-age=86400' } })) {
  const listeners = new Map(), stores = new Map();
  const clients = { matchAll: async () => [], openWindow: async () => {} };
  const self = {
    location: new URL('https://vlctransport.maic.space/'), clients,
    addEventListener(type, listener) { listeners.set(type, listener); },
    skipWaiting: async () => {}, claim: async () => {},
  };
  const caches = {
    async open(name) {
      if (!stores.has(name)) {
        const entries = new Map();
        stores.set(name, {
          async match(request) { return entries.get(request.url)?.clone(); },
          async put(request, response) { entries.set(request.url, response.clone()); },
          async delete(request) { return entries.delete(request.url); },
          async keys() { return [...entries.keys()].map(url => new Request(url)); },
        });
      }
      return stores.get(name);
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
  };
  const context = vm.createContext({ self, caches, clients, location: self.location, fetch: fetchImpl, Request, Response, URL, Date, Promise, console });
  vm.runInContext(source, context);
  return {
    context, listeners, caches, clients,
    evaluate(expression) { return vm.runInContext(expression, context); },
  };
}

test('tile coverage includes Valencia and commuter rail but rejects unrelated regions', async () => {
  const worker = await serviceWorker();
  const covered = url => worker.evaluate(`isValenciaTile(new URL(${JSON.stringify(url)}))`);
  assert.equal(covered(tileURL(-.37, 39.47)), true);
  assert.equal(covered(tileURL(-.75, 38.95)), true, 'Moixent and the southern commuter area are covered');
  assert.equal(covered(tileURL(-.05, 39.99)), true, 'the C6 northern terminus is covered');
  assert.equal(covered(tileURL(2.17, 41.39)), false);
  assert.equal(covered(tileURL(-.37, 39.47, 9)), false);
});

test('fresh map tiles are served from persistent cache without another request', async () => {
  let requests = 0;
  const worker = await serviceWorker(async () => {
    requests++;
    return new Response('cached tile', { headers: { 'Cache-Control': 'public, max-age=86400' } });
  });
  const request = new Request(tileURL(-.38, 39.47));
  const first = await worker.evaluate('tileResponse')(request);
  const second = await worker.evaluate('tileResponse')(request);
  assert.equal(await first.text(), 'cached tile');
  assert.equal(await second.text(), 'cached tile');
  assert.equal(requests, 1);
  const meta = await worker.caches.open('enruta-tile-meta-v1');
  assert.ok(Number(await (await meta.match(worker.evaluate('tileMetaKey')(request))).text()) > Date.now());
});

test('an expired cached tile remains available when the network fails', async () => {
  let online = true;
  const worker = await serviceWorker(async () => {
    if (!online) throw new Error('offline');
    return new Response('last known tile', { headers: { 'Cache-Control': 'public, max-age=86400' } });
  });
  const request = new Request(tileURL(-.38, 39.47));
  await worker.evaluate('tileResponse')(request);
  const meta = await worker.caches.open('enruta-tile-meta-v1');
  await meta.put(worker.evaluate('tileMetaKey')(request), new Response(String(Date.now() - 1)));
  online = false;
  const response = await worker.evaluate('tileResponse')(request);
  assert.equal(await response.text(), 'last known tile');
});

test('clicking an arrival notification focuses and navigates an existing app window', async () => {
  const worker = await serviceWorker();
  let closed = false, navigated = '', focused = false, completion;
  const client = {
    url: 'https://vlctransport.maic.space/',
    async navigate(url) { navigated = url; },
    async focus() { focused = true; },
  };
  worker.clients.matchAll = async () => [client];
  worker.listeners.get('notificationclick')({
    notification: { data: { url: 'https://vlctransport.maic.space/?provider=emt&stop=167' }, close() { closed = true; } },
    waitUntil(promise) { completion = promise; },
  });
  await completion;
  assert.equal(closed, true);
  assert.equal(navigated, 'https://vlctransport.maic.space/?provider=emt&stop=167');
  assert.equal(focused, true);
});
