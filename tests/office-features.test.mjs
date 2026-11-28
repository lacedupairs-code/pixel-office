import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeErrorSeverity, groupErrors, SEVERITY_TOKENS, SEVERITIES, computeSkyLighting, nearestDeskWorker, walkStep, loungeSeatFor, assignLounge, isDownState } from '../office3d/office-features.mjs';

test('failures, blocked work and outages are graded, each level with a colour', () => {
  assert.equal(gradeErrorSeverity({ kind: 'plan' }), 'minor');
  assert.equal(gradeErrorSeverity({ kind: 'failed' }), 'moderate');
  assert.equal(gradeErrorSeverity({ kind: 'outage' }), 'major');
  assert.equal(gradeErrorSeverity({ kind: 'outage', affected: 2 }), 'critical');
  for (const level of SEVERITIES) assert.match(SEVERITY_TOKENS[level].color, /^#[0-9a-f]{6}$/);
});

test('repeats group with a count and one severity bump, capped at critical', () => {
  const failed = { kind: 'failed', message: 'Shop: Build failed: Checkout' };
  assert.deepEqual(groupErrors([{ ...failed, key: 'a' }]).map(g => [g.count, g.severity]), [[1, 'moderate']]);
  const [group] = groupErrors([{ ...failed, key: 'a' }, { ...failed, message: 'shop:  build failed: checkout', key: 'b' }, { ...failed, key: 'a' }]);
  assert.deepEqual([group.count, group.severity, group.keys], [3, 'major', ['a', 'b']]);
  const outage = { kind: 'outage', affected: 3, message: 'down' };
  assert.equal(groupErrors([outage, outage])[0].severity, 'critical');
  assert.deepEqual(groupErrors([{ kind: 'plan', message: 'p' }, outage]).map(g => g.severity), ['critical', 'minor']);
  assert.deepEqual(groupErrors([]), []);
});

test('sky follows dawn, day, sunset and night without jumps', () => {
  const at = (h, m = 0) => computeSkyLighting(new Date(2026, 0, 15, h, m));
  assert.deepEqual([at(6).phase, at(12).phase, at(18).phase, at(23).phase, at(2).phase], ['dawn', 'day', 'sunset', 'night', 'night']);
  assert.equal(at(23).isNight, true);
  assert.equal(at(12).isNight, false);
  assert.ok(at(12).sunIntensity > at(18, 30).sunIntensity && at(18, 30).sunIntensity > at(23).sunIntensity);
  assert.ok(at(23).lampIntensity > at(12).lampIntensity);
  let last = at(0);
  for (let minute = 10; minute < 24 * 60; minute += 10) {
    const sky = at(0, minute);
    assert.ok(Math.abs(sky.sunIntensity - last.sunIntensity) < 0.3);
    assert.ok(sky.hemiIntensity >= 0.3, 'always legible');
    for (const key of ['sunColor', 'hemiSky', 'hemiGround', 'skyBg']) assert.match(sky[key], /^#[0-9a-f]{6}$/);
    assert.equal(sky.sunPos.length, 3);
    last = sky;
  }
});

test('the nearest desk is found only within range', () => {
  const workers = [{ id: 'far', desk: { x: 5, z: 0 } }, { id: 'near', desk: { x: 1, z: 1 } }];
  assert.equal(nearestDeskWorker({ x: 0, z: 0 }, workers).id, 'near');
  assert.equal(nearestDeskWorker({ x: 20, z: 20 }, workers), null);
  assert.equal(nearestDeskWorker({ x: 0, z: 0 }, []), null);
});

test('walking stops short of a wall and slides along it', () => {
  const wallEastOfCellZero = (x, z, nx) => nx < 1;
  assert.deepEqual(walkStep({ x: 0.7, z: 0.5 }, 0.2, 0.1, wallEastOfCellZero), { x: 0.7, z: 0.6 });
  assert.deepEqual(walkStep({ x: 0.5, z: 0.5 }, 0.1, 0, wallEastOfCellZero), { x: 0.6, z: 0.5 });
});

test('lounge seats never overlap and stay put while resting', () => {
  const seats = [];
  for (let i = 0; loungeSeatFor(i); i++) seats.push(loungeSeatFor(i));
  assert.ok(seats.length >= 3);
  for (const [i, a] of seats.entries()) for (const b of seats.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 0.6);
  assert.ok(seats.slice(0, 3).every(s => s.kind === 'sofa' && s.x >= 11.4 && s.x <= 12.8));
  assert.equal(loungeSeatFor(-1), null);
  const first = assignLounge(['a', 'b']);
  assert.deepEqual([...assignLounge(['c', 'b'], first)], [['b', 1], ['c', 0]]);
  assert.equal(assignLounge(Array.from({ length: 20 }, (_, i) => `w${i}`)).size, seats.length);
});

test('only down states send a service to the lounge', () => {
  for (const state of ['stopped', 'down', 'unhealthy']) assert.ok(isDownState(state));
  for (const state of ['working', 'idle', 'needs_you', undefined]) assert.ok(!isDownState(state));
});
