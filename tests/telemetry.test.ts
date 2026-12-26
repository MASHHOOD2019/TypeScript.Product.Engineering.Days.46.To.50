import { test } from "node:test";
import assert from "node:assert/strict";
import { HysteresisAlarm, RollingWindow, describe, parseReading } from "../src/telemetry.js";

test("parses a valid temperature reading with its unit", () => {
  const r = parseReading({ kind: "temperature", sensorId: "T-101", atMs: 1000, value: 87.5 });
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(describe(r.value), "T-101 87.5 C");
});

test("rejects unknown kinds and out-of-range values without throwing", () => {
  assert.deepEqual(parseReading({ kind: "flow", sensorId: "F-1", atMs: 0, value: 1 }), {
    ok: false,
    error: { code: "unknown-kind", kind: "flow" },
  });
  assert.equal(parseReading({ kind: "pressure", sensorId: "P-1", atMs: 0, value: -5 }).ok, false);
  assert.equal(parseReading(null).ok, false);
  assert.equal(parseReading({ kind: "vibration", sensorId: "", atMs: 0, value: 1 }).ok, false);
});

test("hysteresis alarm does not flap inside the dead band", () => {
  const alarm = new HysteresisAlarm({ tripAbove: 100, clearBelow: 95 });
  assert.equal(alarm.update(99), "normal");
  assert.equal(alarm.update(101), "tripped");
  assert.equal(alarm.update(97), "tripped"); // inside dead band: holds
  assert.equal(alarm.update(99.9), "tripped");
  assert.equal(alarm.update(94), "normal");
  assert.equal(alarm.tripCount, 1);
});

test("alarm rejects inverted limits", () => {
  assert.throws(() => new HysteresisAlarm({ tripAbove: 95, clearBelow: 100 }), RangeError);
});

test("rolling window evicts oldest and keeps exact stats", () => {
  const w = new RollingWindow(3);
  assert.equal(w.mean(), null);
  w.push(10);
  w.push(20);
  w.push(30);
  assert.equal(w.mean(), 20);
  w.push(40); // evicts 10
  assert.equal(w.count, 3);
  assert.equal(w.mean(), 30);
  assert.equal(w.min(), 20);
  assert.equal(w.max(), 40);
});

test("rolling window rejects bad capacity and non-finite values", () => {
  assert.throws(() => new RollingWindow(0), RangeError);
  const w = new RollingWindow(2);
  assert.throws(() => w.push(Number.NaN), RangeError);
});
