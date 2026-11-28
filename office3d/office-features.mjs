// Pure logic for Boss mode, error severity, real-time sky and the down-service lounge.

export const SEVERITIES = ['minor', 'moderate', 'major', 'critical'];
export const SEVERITY_TOKENS = {
  minor: { color: '#fbbf24', ink: '#111111' }, // amber
  moderate: { color: '#fb923c', ink: '#111111' }, // orange
  major: { color: '#ef4444', ink: '#111111' }, // red
  critical: { color: '#be123c', ink: '#ffffff' }, // crimson
};

// kind: plan | crew (waiting on review), failed (build), stopped, crew-failed, outage.
// An outage that takes down two or more services is critical.
export function gradeErrorSeverity(item) {
  switch (item?.kind) {
    case 'plan': case 'crew': return 'minor';
    case 'crew-failed': return 'major';
    case 'outage': return item.affected >= 2 ? 'critical' : 'major';
    default: return 'moderate';
  }
}

const rank = (level) => SEVERITIES.indexOf(level);

// One entry per signature (or message), worst first. `keys` names every worker affected.
export function groupErrors(items) {
  const groups = new Map();
  for (const item of items || []) {
    const signature = String(item?.signature || item?.message || '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (!signature) continue;
    const severity = gradeErrorSeverity(item);
    let group = groups.get(signature);
    if (!group) groups.set(signature, group = { signature, message: item.message || item.signature, count: 0, severity, keys: [] });
    group.count++;
    if (rank(severity) > rank(group.severity)) group.severity = severity;
    if (item.key && !group.keys.includes(item.key)) group.keys.push(item.key);
  }
  for (const group of groups.values()) if (group.count >= 2) group.severity = SEVERITIES[Math.min(SEVERITIES.length - 1, rank(group.severity) + 1)];
  return [...groups.values()].sort((a, b) => rank(b.severity) - rank(a.severity));
}

// Local-time keyframes; everything between two of them is interpolated.
// sunPos is in office floor coordinates (the floor is 26 × 24).
const NIGHT = { sunPos: [-1, 30, -10], sunColor: '#a4b5d5', sunIntensity: 0.35, hemiSky: '#8792b7', hemiGround: '#4a3d38', hemiIntensity: 0.3, lampIntensity: 1, skyBg: '#05060f' };
const DAY = { sunColor: '#fff0d3', sunIntensity: 2.65, hemiSky: '#f4e6d6', hemiGround: '#5b4636', hemiIntensity: 0.9, lampIntensity: 0, skyBg: '#887661' };
const KEYS = [
  [0, NIGHT],
  [5, NIGHT],
  [6.5, { sunPos: [-7, 10, -10], sunColor: '#ffb98a', sunIntensity: 1.4, hemiSky: '#e8c3c0', hemiGround: '#55423c', hemiIntensity: 0.6, lampIntensity: 0.5, skyBg: '#6d5660' }],
  [8.5, { ...DAY, sunPos: [-1, 24, -10] }],
  [12.5, { ...DAY, sunPos: [11, 32, -10], sunColor: '#fff6e6', sunIntensity: 2.8 }],
  [16.5, { ...DAY, sunPos: [25, 22, -10] }],
  [18.5, { sunPos: [33, 10, -10], sunColor: '#ff9a4d', sunIntensity: 1.8, hemiSky: '#f2c09a', hemiGround: '#5a3d36', hemiIntensity: 0.65, lampIntensity: 0.5, skyBg: '#7a5248' }],
  [20.5, NIGHT],
  [24, NIGHT],
];

function mix(a, b, t) {
  if (typeof a === 'number') return a + (b - a) * t;
  if (Array.isArray(a)) return a.map((v, i) => mix(v, b[i], t));
  const channel = (hex, i) => parseInt(hex.slice(i, i + 2), 16);
  return '#' + [1, 3, 5].map(i => Math.round(mix(channel(a, i), channel(b, i), t)).toString(16).padStart(2, '0')).join('');
}

export function computeSkyLighting(date) {
  const hour = date.getHours() + date.getMinutes() / 60;
  const next = KEYS.findIndex(([h]) => h > hour);
  const [from, a] = KEYS[next - 1], [to, b] = KEYS[next];
  const t = (hour - from) / (to - from);
  const phase = hour < 5.5 || hour >= 20 ? 'night' : hour < 8 ? 'dawn' : hour < 17 ? 'day' : 'sunset';
  const sky = { phase, isNight: phase === 'night' };
  for (const key of Object.keys(a)) sky[key] = mix(a[key], b[key], t);
  return sky;
}

// workers: [{ desk: { x, z }, ... }]. Returns the closest one within maxDist, or null.
export function nearestDeskWorker(bossPos, workers, maxDist = 2.6) {
  let best = null, bestDistance = maxDist;
  for (const worker of workers || []) {
    if (!worker?.desk) continue;
    const distance = Math.hypot(worker.desk.x - bossPos.x, worker.desk.z - bossPos.z);
    if (distance <= bestDistance) { best = worker; bestDistance = distance; }
  }
  return best;
}

// One axis at a time, so the walker slides along walls. `radius` keeps the body out of them.
export function walkStep(pos, dx, dz, canStep, radius = 0.22) {
  let { x, z } = pos;
  if (dx) {
    const cx = Math.floor(x), cz = Math.floor(z), edge = Math.floor(x + dx + Math.sign(dx) * radius);
    if (edge === cx || canStep(cx, cz, edge, cz)) x += dx;
  }
  if (dz) {
    const cx = Math.floor(x), cz = Math.floor(z), edge = Math.floor(z + dz + Math.sign(dz) * radius);
    if (edge === cz || canStep(cx, cz, cx, edge)) z += dz;
  }
  return { x, z };
}

// Three cushions on the lounge sofa, then standing room beside it. null when all are full.
const LOUNGE_SPOTS = [
  ...[13.8, 14.5, 15.2].map(x => ({ x, z: 10.98, kind: 'sofa' })),
  ...[16.5, 17.4, 12.6, 19.4, 20.4].map(x => ({ x, z: 11.45, kind: 'stand' })),
];
export function loungeSeatFor(index) {
  const spot = LOUNGE_SPOTS[index];
  return spot ? { ...spot, face: 'down', cell: [Math.floor(spot.x), Math.floor(spot.z)] } : null;
}

// Keeps each resting worker where it already sits; newcomers take the lowest free spot.
export function assignLounge(keys, previous = new Map()) {
  const next = new Map(keys.filter(key => previous.has(key)).map(key => [key, previous.get(key)]));
  const used = new Set(next.values());
  for (const key of keys) {
    if (next.has(key)) continue;
    let index = 0; while (used.has(index)) index++;
    if (!loungeSeatFor(index)) break;
    used.add(index); next.set(key, index);
  }
  return next;
}

export const isDownState = (value) => /^(stopped|down|unhealthy|offline|failed)$/i.test(String(value ?? ''));
