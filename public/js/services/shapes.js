import { measurePath, projectStop, distance, pointAt, positionOnApproach } from '../geo.js';

export const normalizeName = text => String(text).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function shapeModel(features, stops, { circular = false, direction, allowEstimate = true, serviceToday = null } = {}) {
  const paths = [];
  const stopIds = new Set(stops.map(s => s.id));
  for (const feature of features) {
    const geometry = feature.geometry;
    if (!geometry || !['LineString', 'MultiLineString'].includes(geometry.type)) continue;
    for (const coords of geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates) {
      if (coords.length < 2) continue;
      const path = measurePath(coords);
      path.circular = circular && distance(coords[0], coords.at(-1)) < 30;
      path.anchors = new Map(); path.direction = direction;
      for (const stop of stops) {
        const projected = projectStop(path, stop.coords);
        if (projected.gap < 120) path.anchors.set(stop.id, [projected.offset]);
      }
      paths.push(path);
    }
  }
  return { paths, features, stopIds, allowEstimate, serviceToday };
}

export function directedApproach(models, stop, arrival, networkStops) {
  const destination = normalizeName(arrival.destination);
  const termini = networkStops.filter(s => normalizeName(s.name) === destination);
  const choices = [];
  for (const model of models) {
    if (!model.allowEstimate) continue;
    for (const path of model.paths) {
      const offset = path.anchors.get(stop.id)?.[0];
      if (offset === undefined) continue;
      for (const terminal of termini) {
        const target = path.anchors.get(terminal.id)?.[0];
        if (target === undefined) continue;
        // A closed tram loop has no "behind" terminal: its published point order is
        // the service direction and wrapping reaches the destination after one lap.
        // Reversing it would invent a service that runs in the opposite direction.
        if (path.circular) {
          choices.push({ path, offset });
        } else if (target > offset) {
          choices.push({ path, offset });
        } else if (target < offset) {
          const reversed = measurePath([...path.coords].reverse());
          reversed.circular = false;
          choices.push({ path: reversed, offset: path.length - offset });
        }
      }
    }
  }
  if (!choices.length) return null;
  const first = choices[0];
  const sample = choice => positionOnApproach(choice, 200) || pointAt(choice.path, choice.offset);
  const p = sample(first);
  if (!p || choices.some(choice => {
    const other = sample(choice);
    return !other || distance(p, other) > 100;
  })) return null;
  return first;
}
