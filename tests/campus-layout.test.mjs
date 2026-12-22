import test from 'node:test';
import assert from 'node:assert/strict';
import { LAYOUT, SEATS, WORKSTATIONS, DOORS, ENTRANCE, blocked, canStep } from '../office3d/campus-layout.mjs';

test('campus-8 seats and collision cells are registered without rendering furniture', () => {
  assert.equal(LAYOUT, 'campus-8');
  assert.equal(Object.keys(SEATS).length, 45);
  assert.equal(WORKSTATIONS.length, 15);
  assert.deepEqual(SEATS.pod10.cell, [14, 8]);
  assert.deepEqual(SEATS.bot4.cell, [22, 5]);
  assert.equal(SEATS.lounge0.kind, 'sofa');
  assert.equal(SEATS.lounge7.kind, 'stand');
  assert.equal(SEATS.jarvis.face, 'down');
  for (const [id, { cell: [x, z] }] of Object.entries(SEATS)) assert.equal(blocked[z][x], false, id);
  for (const [x, z, id] of WORKSTATIONS) {
    assert.ok(blocked[z][x]);
    assert.equal(SEATS[id].x, x + .5);
    assert.ok(Math.abs(SEATS[id].z - (z + 1.34)) < 1e-8);
    assert.equal(SEATS[id].face, 'up');
  }
  for (const [x, z] of [[7, 4], [1, 11], [14, 11], [15, 15], [23, 14], [3, 21], [21, 20]]) {
    assert.ok(blocked[z][x], `occupied ${x},${z}`);
  }
  assert.ok(!blocked[ENTRANCE.z][ENTRANCE.x]);
  assert.equal(DOORS.length, 14);
  for (const [x, z, nx, nz] of DOORS) {
    assert.ok(canStep(x, z, nx, nz));
    assert.ok(canStep(nx, nz, x, z));
  }
  assert.ok(!canStep(20, 12, 21, 12));
  assert.ok(!canStep(9, 4, 10, 4));
});
