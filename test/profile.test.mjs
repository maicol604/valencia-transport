import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROFILE_KEY, loadProfile, saveProfile, toggleFavorite, isFavorite, favoritesFor, dueArrivalAlerts } from '../public/js/profile.js';

function memoryStorage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), values };
}

test('profile persists favorites locally and keeps equal stop IDs separate by provider', () => {
  const storage = memoryStorage();
  let profile = loadProfile(storage);
  profile = toggleFavorite(profile, 'metro', { id: '26', name: 'Facultats' }, 100);
  profile = toggleFavorite(profile, 'cercanias', { id: '26', name: 'Estació 26' }, 200);
  profile = saveProfile({ ...profile, onlyFavorites: true, notifications: true }, storage);
  assert.equal(storage.values.has(PROFILE_KEY), true);
  const restored = loadProfile(storage);
  assert.equal(restored.favorites.length, 2);
  assert.equal(isFavorite(restored, 'metro', '26'), true);
  assert.equal(favoritesFor(restored, 'cercanias')[0].name, 'Estació 26');
  assert.equal(restored.onlyFavorites, true);
  assert.equal(restored.notifications, true);
});

test('favorite toggles are idempotent and malformed stored data is ignored', () => {
  let profile = toggleFavorite({ favorites: [] }, 'emt', { id: '167', name: 'Centre' });
  profile = toggleFavorite(profile, 'emt', { id: '167', name: 'Centre' });
  assert.equal(profile.favorites.length, 0);
  assert.deepEqual(loadProfile({ getItem: () => '{bad json' }).favorites, []);
  const normalized = loadProfile({ getItem: () => JSON.stringify({ favorites: [{ provider: 'emt', id: '167' }, { provider: 'emt', id: '167' }, { provider: '', id: 'x' }] }) });
  assert.equal(normalized.favorites.length, 1);
});

test('arrival alerts fire only inside the one-minute window with fresh realtime ETAs', () => {
  const now = 1000000;
  const arrivals = [
    { id: 'due', arrivalAt: now + 60000, observedAt: now, programmed: false },
    { id: 'later', arrivalAt: now + 61000, observedAt: now, programmed: false },
    { id: 'passed', arrivalAt: now, observedAt: now, programmed: false },
    { id: 'stale', arrivalAt: now + 30000, observedAt: now - 91000, programmed: false },
    { id: 'scheduled', arrivalAt: now + 30000, observedAt: now, programmed: true },
  ];
  assert.deepEqual(dueArrivalAlerts(arrivals, now).map(arrival => arrival.id), ['due']);
});
