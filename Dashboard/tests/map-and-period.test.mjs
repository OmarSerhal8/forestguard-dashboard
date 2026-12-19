import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOME_CAMERA, MIN_ZOOM, MAX_ZOOM, layout, moveCamera } from '../src/map-geometry.mjs';
import { DAY_MS, periodBucket } from '../src/period.mjs';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const screenToMap = (point, frame) => ({
  x: (point.x - frame.left) / frame.width,
  y: (point.y - frame.top) / frame.height,
});

for (const [name, viewport] of Object.entries({
  desktop: { width: 744, height: 360 },
  expanded: { width: 1100, height: 605 },
  phone: { width: 342, height: 276 },
  narrow: { width: 265, height: 379 },
})) {
  test(`${name} map keeps the correct proportions and fills the viewport`, () => {
    const frame = layout(HOME_CAMERA, viewport);
    near(frame.width / frame.height, 1480 / 790);
    assert.ok(frame.left <= 1e-8 && frame.top <= 1e-8);
    assert.ok(frame.left + frame.width >= viewport.width - 1e-8);
    assert.ok(frame.top + frame.height >= viewport.height - 1e-8);
    near(frame.left + frame.width / 2, viewport.width / 2);
    near(frame.top + frame.height / 2, viewport.height / 2);
  });

  test(`${name} map cannot be dragged beyond the terrain edges`, () => {
    for (const x of [-12, 0.5, 12]) {
      for (const y of [-12, 0.5, 12]) {
        for (const zoom of [-1, 1, 2.4, 9]) {
          const frame = layout({ x, y, zoom }, viewport);
          assert.ok(frame.left <= 1e-8 && frame.top <= 1e-8);
          assert.ok(frame.left + frame.width >= viewport.width - 1e-8);
          assert.ok(frame.top + frame.height >= viewport.height - 1e-8);
          assert.ok(frame.camera.zoom >= MIN_ZOOM && frame.camera.zoom <= MAX_ZOOM);
        }
      }
    }
  });

  test(`${name} pan and pinch keep the grabbed point under the pointer`, () => {
    const initial = { ...HOME_CAMERA, zoom: 2.2 };
    const from = { x: viewport.width * 0.42, y: viewport.height * 0.43 };
    const to = { x: from.x + 25, y: from.y + 35 };
    const before = screenToMap(from, layout(initial, viewport));
    for (const zoom of [2.2, 3.1]) {
      const next = moveCamera(initial, viewport, from, to, zoom);
      const after = screenToMap(to, layout(next, viewport));
      near(before.x, after.x);
      near(before.y, after.y);
    }
    const zoomAtCursor = moveCamera(initial, viewport, from, from, 3.1);
    const after = screenToMap(from, layout(zoomAtCursor, viewport));
    near(before.x, after.x);
    near(before.y, after.y);
  });
}

test('rolling detection chart includes each valid event in exactly one selected bucket', () => {
  const reference = Date.parse('2026-12-12T16:40:00+02:00');
  assert.equal(periodBucket(reference, reference, 7), 6);
  assert.equal(periodBucket(reference - DAY_MS + 1, reference, 7), 6);
  assert.equal(periodBucket(reference - DAY_MS, reference, 7), 5);
  assert.equal(periodBucket(reference - 7 * DAY_MS + 1, reference, 7), 0);
  assert.equal(periodBucket(reference - 7 * DAY_MS, reference, 7), null);
  assert.equal(periodBucket(reference + 1, reference, 7), null);
  assert.equal(periodBucket(NaN, reference, 7), null);
  assert.equal(periodBucket(reference - DAY_MS + 1, reference, 1), 0);
});
