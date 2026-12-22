import test from 'node:test';
import assert from 'node:assert/strict';
import * as track from '../office3d/track-layout.mjs';
import * as campus from '../office3d/campus-layout.mjs';
const { W, D, SEATS, blocked, canStep, ENTRANCE, ROOMS, zone, WALLS, lap, smoothRoute, clearWalk, stadiumDistance, STADIUM, SPOTS, OBSTACLES } = track;

function reach(sx, sz) {
  const from = new Map([[sz * W + sx, null]]), queue = [[sx, sz]];
  for (const [x, z] of queue) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const key = (z + dz) * W + x + dx;
    if (!from.has(key) && canStep(x, z, x + dx, z + dz)) { from.set(key, z * W + x); queue.push([x + dx, z + dz]); }
  }
  return from;
}

test('every campus seat exists here, so the live feed routes the same people', () => {
  for (const [id, { kind }] of Object.entries(campus.SEATS)) {
    assert.ok(SEATS[id], id);
    if (id !== 'ship' && !id.startsWith('lounge')) assert.equal(SEATS[id].kind, kind, id);
  }
  assert.equal(track.WORKSTATIONS.length, 15);
  for (const room of campus.ROOMS) assert.ok(ROOMS.some(r => r.id === room.id), room.id);
});

test('everyone can walk from the entrance to every seat and standing place', () => {
  const seen = reach(ENTRANCE.x, ENTRANCE.z);
  for (const [id, { cell: [x, z], face }] of Object.entries(SEATS)) {
    assert.ok(Number.isFinite(face), id);
    assert.equal(blocked[z][x], false, id);
    if (id !== 'jarvis') assert.ok(seen.has(z * W + x), `${id} is cut off`);
  }
  const { patrol, ...places } = SPOTS;
  for (const { x, z } of [...patrol, ...Object.values(places)]) assert.ok(seen.has(z * W + x), `${x},${z}`);
  const cells = Object.values(SEATS).map(s => s.cell.join());
  assert.equal(new Set(cells).size, cells.length, 'two seats share a cell');
});

test('glass rooms are entered only through their doorways', () => {
  for (const id of ['war', 'server', 'exec', 'ops']) {
    let ways = 0;
    for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) if (zone[z][x] === id) {
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (zone[z + dz]?.[x + dx] !== id && canStep(x, z, x + dx, z + dz)) ways++;
    }
    assert.ok(ways >= 1 && ways <= 2, `${id} has ${ways} ways out`);
  }
  for (const { from, to } of WALLS) assert.ok(to > from && to - from < 360);
});

test('rooms and furniture stay on the infield, off the track', () => {
  for (const { id, c, r } of ROOMS.filter(room => room.c)) assert.ok(stadiumDistance(...c) + r <= STADIUM.inner, id);
  for (const { id, c, r, half } of OBSTACLES) if (!half) assert.ok(stadiumDistance(...c) + r < STADIUM.inner, id);
  const rooms = ROOMS.filter(room => room.c);
  for (const a of rooms) for (const b of rooms) if (a !== b) assert.ok(Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1]) > a.r + b.r, `${a.id} meets ${b.id}`);
  const laps = lap(18.5, 22.5);
  assert.deepEqual(laps[0], laps.at(-1));
  for (const [x, z] of laps) assert.ok(stadiumDistance(x, z) > STADIUM.inner && stadiumDistance(x, z) < STADIUM.outer && !blocked[Math.floor(z)][Math.floor(x)]);
});

test('smoothed routes are shorter, end at the seat and never cut through glass', () => {
  const seen = reach(ENTRANCE.x, ENTRANCE.z);
  for (const { cell: [x, z] } of ['pod10', 'war0', 'lib2', 'ollama', 'guard', 'bot7'].map(id => SEATS[id])) {
    const cells = [];
    for (let k = z * W + x; k !== null; k = seen.get(k)) cells.unshift([k % W + .5, Math.floor(k / W) + .5]);
    const start = cells.shift(), route = smoothRoute(start, cells);
    assert.deepEqual(route.at(-1), cells.at(-1));
    const length = points => points.reduce((sum, p, i) => i ? sum + Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0, 0);
    assert.ok(length([start, ...route]) <= length([start, ...cells]) + 1e-6);
    const line = [start, ...route];
    for (let i = 1; i < line.length; i++) assert.ok(!track.wallCrossed(...line[i - 1], ...line[i]), 'through a wall');
  }
  assert.equal(clearWalk([20.5, 5.5], [20.5, 1.5]), false);
});
