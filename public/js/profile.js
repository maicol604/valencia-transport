export const PROFILE_KEY = 'enruta-profile-v1';

export const favoriteKey = (provider, stopId) => `${provider}:${stopId}`;
export const emptyProfile = () => ({ version: 1, favorites: [], onlyFavorites: false, notifications: false });

export function normalizeProfile(value) {
  const profile = emptyProfile();
  if (!value || typeof value !== 'object') return profile;
  profile.onlyFavorites = value.onlyFavorites === true;
  profile.notifications = value.notifications === true;
  const seen = new Set();
  for (const favorite of Array.isArray(value.favorites) ? value.favorites : []) {
    if (!favorite || typeof favorite.provider !== 'string' || typeof favorite.id !== 'string') continue;
    const provider = favorite.provider.trim(), id = favorite.id.trim();
    if (!provider || !id) continue;
    const key = favoriteKey(provider, id);
    if (seen.has(key)) continue;
    seen.add(key);
    profile.favorites.push({
      provider, id,
      name: typeof favorite.name === 'string' && favorite.name.trim() ? favorite.name.trim() : id,
      savedAt: Number.isFinite(favorite.savedAt) ? favorite.savedAt : 0,
    });
    if (profile.favorites.length === 200) break;
  }
  return profile;
}

export function loadProfile(storage) {
  try { return normalizeProfile(JSON.parse(storage?.getItem(PROFILE_KEY) || '{}')); }
  catch { return emptyProfile(); }
}

export function saveProfile(profile, storage) {
  const normalized = normalizeProfile(profile);
  try { storage?.setItem(PROFILE_KEY, JSON.stringify(normalized)); } catch { /* The in-memory profile still works. */ }
  return normalized;
}

export const isFavorite = (profile, provider, stopId) => profile.favorites.some(favorite => favorite.provider === provider && favorite.id === String(stopId));
export const favoritesFor = (profile, provider) => profile.favorites.filter(favorite => favorite.provider === provider);

export function toggleFavorite(profile, provider, stop, now = Date.now()) {
  const next = normalizeProfile(profile);
  const id = String(stop.id);
  if (isFavorite(next, provider, id)) next.favorites = next.favorites.filter(favorite => favoriteKey(favorite.provider, favorite.id) !== favoriteKey(provider, id));
  else next.favorites.push({ provider, id, name: stop.name || id, savedAt: now });
  return next;
}

export function dueArrivalAlerts(arrivals, now = Date.now()) {
  return (Array.isArray(arrivals) ? arrivals : []).filter(arrival => !arrival.programmed
    && Number.isFinite(arrival.arrivalAt) && Number.isFinite(arrival.observedAt)
    && now - arrival.observedAt <= 90000
    && arrival.arrivalAt > now && arrival.arrivalAt - now <= 60000);
}
