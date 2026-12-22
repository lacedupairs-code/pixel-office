// Track House: a stadium-shaped pavilion. The hallway is a running track around the infield, and
// the rooms are round pavilions inside it. Everything here is data in metres: the Blender build
// (office3d/bake/track/) reads the same plan, so the model and the walking routes cannot drift apart.
// Angles are degrees on the floor: 0 points to +x (the entrance), 90 to +z (the front).
export const W = 36, D = 24;
export const LAYOUT = 'track-house-1';

// The building outline: every point within `r` of the segment from a to b.
export const STADIUM = { a: [12, 12], b: [24, 12], outer: 11.6, inner: 9.4 };
const rad = degrees => degrees * Math.PI / 180;
const at = ([x, z], r, degrees) => [x + r * Math.cos(rad(degrees)), z + r * Math.sin(rad(degrees))];
export function stadiumDistance(x, z) {
  const nearest = Math.min(STADIUM.b[0], Math.max(STADIUM.a[0], x));
  return Math.hypot(x - nearest, z - STADIUM.a[1]);
}

const circle = (id, name, c, r) => ({ id, name, c, r, x: c[0] - r, z: c[1] - r, w: r * 2, d: r * 2 });
export const ROOMS = [
  circle('war', 'Huddle', [9.3, 16.9], 2.9),
  circle('exec', 'Library', [26.4, 6.2], 2.7),
  circle('studio', 'Photo studio', [16.3, 18.2], 2.6),
  circle('server', 'Engine room', [20, 5.6], 2.5),
  circle('break', 'Coffee bar', [22.9, 17.6], 2.6),
  circle('lobby', 'Front desk', [29.6, 12.2], 2.5),
  circle('lounge', 'Courtyard', [18.6, 11.6], 3),
  circle('ops', 'Race control', [28.2, 17.3], 2.2),
  { id: 'bullpen', name: 'Workfloor', x: 3, z: 3, w: 14, d: 10 },
];

// Desk islands. Everyone at a pod faces its centre.
export const PODS = [
  { id: 'hq-a', org: 'HQ', c: [9.2, 5.6], turn: 45, seats: ['b1_8', 'b4_8', 'b7_8', 'b10_8'] },
  { id: 'hq-b', org: 'HQ', c: [14.2, 5.3], turn: 45, seats: ['b1_11', 'b4_11', 'b7_11', 'b10_11'] },
  { id: 'agents', org: 'Agents', c: [11.2, 10.4], turn: 45, seats: ['pod10', 'pod12', 'pod14', 'pod16'] },
  { id: 'bots', org: 'LacedupBot', c: [6, 10.2], turn: 90, seats: ['bot1', 'bot4', 'bot7'] },
];
export const POD = { desk: 1.3, seat: 1.62 };

// Walls are arcs { c, r, from, to }. A doorway is simply a gap between two arcs.
const doorway = (room, middle, half) => ({ id: room, middle, half });
export const DOORWAYS = [doorway('war', -29, 15), doorway('server', 78.5, 17), doorway('exec', 151, 16), doorway('ops', 147, 18)];
const roomOf = id => ROOMS.find(r => r.id === id);
export const WALLS = [
  ...DOORWAYS.map(({ id, middle, half }) => ({ id, c: roomOf(id).c, r: roomOf(id).r, from: middle + half, to: middle - half + 360 })),
  { id: 'cyclorama', c: roomOf('studio').c, r: 2.6, from: 165, to: 285 },
  { id: 'sneakers', c: [29.5, 12.4], r: 2.2, from: 125, to: 235 },
  { id: 'facade-front', c: STADIUM.b, r: STADIUM.outer, from: 5, to: 90 },
  { id: 'facade-back', c: STADIUM.b, r: STADIUM.outer, from: 270, to: 359 },
];
// Furniture you cannot walk through: discs { c, r }, and curved runs { c, r, from, to, half }.
export const OBSTACLES = [
  ...PODS.map(p => ({ id: p.id, c: p.c, r: POD.desk })),
  { id: 'huddle table', c: [9.3, 16.9], r: 1.15 },
  { id: 'tree bench', c: [18.6, 11.6], r: 1.5 },
  { id: 'racks', c: [20, 5.6], r: 2.05, from: 160, to: 375, half: .42 },
  { id: 'console', c: [20, 5.35], r: .5 },
  { id: 'shelves', c: [26.4, 6.2], r: 2.45, from: 200, to: 340, half: .3 },
  { id: 'library table', c: [26.5, 6.4], r: .5 },
  { id: 'turntable', c: [15.4, 17.3], r: .7 },
  { id: 'coffee bar', c: [22.9, 17.6], r: 2.2, from: 195, to: 315, half: .45 },
  { id: 'coffee table', c: [23.1, 18.5], r: .65 },
  { id: 'front desk', c: [29.5, 12.4], r: 1.3, from: -70, to: 70, half: .4 },
  ...[[12.7, 13.4], [23.3, 9.9], [6.3, 13.5], [17.1, 3.1], [13, 20.6], [25.6, 9.9]].map(c => ({ id: 'planter', c, r: .42 })),
  { id: 'guard desk', c: [28.4, 17.5], r: .85, from: 180, to: 270, half: .3 },
];

const turn = (value, from) => ((value - from) % 360 + 360) % 360;
const onArc = (degrees, { from, to }) => turn(degrees, from) <= to - from;
const bearing = ([cx, cz], x, z) => Math.atan2(z - cz, x - cx) * 180 / Math.PI;
// Where the straight walk from one point to another meets an arc wall.
function crosses(wall, x, z, nx, nz) {
  const fx = x - wall.c[0], fz = z - wall.c[1], dx = nx - x, dz = nz - z;
  const a = dx * dx + dz * dz, b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - wall.r * wall.r;
  const root = b * b - 4 * a * c;
  if (!a || root < 0) return false;
  return [-1, 1].some(sign => {
    const t = (-b + sign * Math.sqrt(root)) / (2 * a);
    return t >= 0 && t <= 1 && onArc(bearing(wall.c, x + dx * t, z + dz * t), wall);
  });
}
export const wallCrossed = (x, z, nx, nz) => WALLS.some(wall => crosses(wall, x, z, nx, nz));

export const ENTRANCE = { x: 35, z: 12 }, OUTSIDE = { x: 40, z: 12 };
const occupied = (x, z) => stadiumDistance(x, z) > STADIUM.outer - .05 || OBSTACLES.some(o => {
  const distance = Math.hypot(x - o.c[0], z - o.c[1]);
  return o.half ? Math.abs(distance - o.r) < o.half && onArc(bearing(o.c, x, z), o) : distance < o.r;
});
export const blocked = Array.from({ length: D }, (_, z) => Array.from({ length: W }, (_, x) => occupied(x + .5, z + .5)));

const nearPod = (x, z) => PODS.some(p => Math.hypot(x - p.c[0], z - p.c[1]) < 2.75);
export const zone = Array.from({ length: D }, (_, row) => Array.from({ length: W }, (_, column) => {
  const x = column + .5, z = row + .5;
  const room = ROOMS.find(r => r.c && Math.hypot(x - r.c[0], z - r.c[1]) < r.r);
  return room?.id || (stadiumDistance(x, z) < STADIUM.inner && nearPod(x, z) ? 'bullpen' : 'hall');
}));

export function wallBetween(x, z, nx, nz) {
  if (nx < 0 || nz < 0 || nx >= W || nz >= D) return !(x === ENTRANCE.x && z === ENTRANCE.z && nx === W);
  return wallCrossed(x + .5, z + .5, nx + .5, nz + .5);
}
export const canStep = (x, z, nx, nz) => nx >= 0 && nz >= 0 && nx < W && nz < D && !blocked[nz][nx] && !wallBetween(x, z, nx, nz);

// Seats. `face` is the turn around the vertical axis: 0 looks to +z, a quarter turn to +x.
export const SEATS = {};
const toward = ([x, z], [tx, tz]) => Math.atan2(tx - x, tz - z);
function seat(id, spot, face, kind = 'chair') {
  const cell = spot.map(Math.floor);
  SEATS[id] = { x: spot[0], z: spot[1], face, cell, kind };
  blocked[cell[1]][cell[0]] = false;
}
export const WORKSTATIONS = [];
for (const pod of PODS) pod.seats.forEach((id, i) => {
  const spot = at(pod.c, POD.seat, pod.turn + i * 360 / pod.seats.length);
  WORKSTATIONS.push([spot[0], spot[1], id]);
  seat(id, spot, toward(spot, pod.c));
});
const ring = (ids, c, r, angles, kind) => ids.map((id, i) => {
  const spot = at(c, r, angles[i]);
  seat(id, spot, toward(spot, c), kind);
  return id;
});
export const CONFERENCE = ring(['war0', 'war1', 'war2', 'war3', 'war4', 'war5'], [9.3, 16.9], 1.75, [240, 20, 185, 295, 130, 75]);
export const STOOLS = ring(['brk1', 'brk2', 'brk3', 'brk4'], [23.1, 18.5], 1.12, [180, 0, 60, 120]);
export const READING = ring(['lib1', 'lib2', 'lib3'], [26.5, 6.4], 1.55, [225, 272, 318]);
seat('ollama', [20, 6.3], Math.PI);
seat('vault', [21.45, 5.6], Math.PI / 2, 'stand');
seat('arcade', [24.5, 13.5], 0, 'stand');
seat('photo', [17.4, 19.3], toward([17.4, 19.3], [15.4, 17.3]), 'stand');
seat('coffee', [22.4, 16.5], Math.PI, 'stand');
seat('jarvis', [29.5, 12.4], Math.PI * .38, 'stand');
seat('counter', [31.6, 12.6], -Math.PI / 2, 'stand');
seat('guard', [28.4, 17.5], toward([28.4, 17.5], [27.4, 16.5]));
seat('ship', [29.4, 18.4], Math.PI * .28, 'stand');
// A service that is down rests on the bench around the courtyard tree, facing out.
export const LOUNGE_ANGLES = [70, 108, 150, 5, 190, 225, 320, 275];
LOUNGE_ANGLES.forEach((angle, i) => {
  const spot = at([18.6, 11.6], 1.38, angle);
  seat(`lounge${i}`, spot, toward([18.6, 11.6], spot), 'sofa');
});

// Standing places used by the sample day and the idle helpers.
export const SPOTS = {
  courier: { x: 18, z: 22 }, janitor: { x: 17, z: 1 }, report: { x: 26, z: 14 }, tidy: { x: 21, z: 14 },
  patrol: [{ x: 13, z: 14 }, { x: 25, z: 10 }, { x: 17, z: 8 }], boss: { x: 13, z: 8 },
};
export const PAD = { x: 33.9, z: 21.6 }; // the launch pad, on its own island in the pool

// One lap of the track, from any point on it.
export function lap(x, z, lane = 10.5) {
  const points = [], add = (c, r, degrees) => points.push(at(c, r, degrees));
  for (let a = 90; a > -90; a -= 9) add(STADIUM.b, lane, a);
  for (let a = 270; a > 90; a -= 9) add(STADIUM.a, lane, a);
  const start = points.reduce((best, p, i) => Math.hypot(p[0] - x, p[1] - z) < Math.hypot(points[best][0] - x, points[best][1] - z) ? i : best, 0);
  return [...points.slice(start), ...points.slice(0, start), points[start]];
}

// Turn a cell-by-cell route into the line a person would walk: skip every corner that is not
// needed, then round the rest. `radius` keeps shoulders clear of furniture and glass.
const free = (x, z) => x >= 0 && z >= 0 && x < W && z < D && !blocked[Math.floor(z)][Math.floor(x)];
export function clearWalk([x, z], [nx, nz], radius = .24) {
  const length = Math.hypot(nx - x, nz - z);
  if (length < 1e-6) return true;
  const sx = -(nz - z) / length * radius, sz = (nx - x) / length * radius;
  for (const side of [-1, 0, 1]) {
    const ox = sx * side, oz = sz * side;
    if (wallCrossed(x + ox, z + oz, nx + ox, nz + oz)) return false;
    for (let d = 0; d <= length; d += .15) if (!free(x + (nx - x) * d / length + ox, z + (nz - z) * d / length + oz)) return false;
  }
  return true;
}
export function smoothRoute(start, cells, walk = clearWalk) {
  if (cells.length < 2) return cells;
  const all = [start, ...cells], line = [start];
  for (let i = 0; i < all.length - 1;) {
    let next = all.length - 1;
    while (next > i + 1 && !walk(all[i], all[next])) next--;
    line.push(all[next]); i = next;
  }
  const out = [];
  for (let i = 1; i < line.length - 1; i++) {
    const [p, q, r] = [line[i - 1], line[i], line[i + 1]];
    const mix = (a, b) => { const t = Math.min(.5, .45 / Math.max(.45, Math.hypot(b[0] - a[0], b[1] - a[1]))); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
    const a = mix(q, p), b = mix(q, r);
    if (walk(a, b)) out.push(a, [(a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4], b); else out.push(q);
  }
  return [...out, line.at(-1)];
}
