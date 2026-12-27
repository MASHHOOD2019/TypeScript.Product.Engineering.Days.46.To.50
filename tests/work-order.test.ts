import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createWorkOrder, isTerminal, transition,
  type WorkOrder, type WorkOrderEvent,
} from "../src/work-order.js";

function must(order: WorkOrder, event: WorkOrderEvent, at = "2026-12-27T09:00:00Z"): WorkOrder {
  const r = transition(order, event, at);
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.order;
}

test("happy path draft to completed with a full audit trail", () => {
  let o = createWorkOrder("WO-101", "Replace bearing BRG-6205");
  o = must(o, { type: "schedule", scheduledFor: "2026-12-28" });
  o = must(o, { type: "start", technician: "Ali" });
  o = must(o, { type: "hold", reason: "waiting for spare" });
  o = must(o, { type: "resume" });
  o = must(o, { type: "complete", resolution: "bearing replaced, vibration normal" });
  assert.equal(o.state, "completed");
  assert.equal(o.audit.length, 5);
  assert.deepEqual(o.audit.map((a) => a.to),
    ["scheduled", "in-progress", "on-hold", "in-progress", "completed"]);
  assert.ok(isTerminal(o.state));
});

test("illegal transitions are refused with the allowed set named", () => {
  const o = createWorkOrder("WO-102", "Inspect press");
  const r = transition(o, { type: "complete", resolution: "done" }, "t");
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /cannot complete.*draft.*schedule, cancel/);
  assert.equal(o.state, "draft"); // refused transition mutates nothing
});

test("terminal states accept no further events", () => {
  let o = createWorkOrder("WO-103", "Calibrate sensor");
  o = must(o, { type: "cancel", reason: "duplicate of WO-099" });
  const r = transition(o, { type: "schedule", scheduledFor: "2026-12-29" }, "t");
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /terminal state/);
});

test("required fields are validated per event", () => {
  const o = createWorkOrder("WO-104", "Motor check");
  const r = transition(o, { type: "schedule", scheduledFor: "  " }, "t");
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /scheduledFor is required/);
  assert.throws(() => createWorkOrder("", "x"), /id is required/);
});

test("transitions are immutable: the old order keeps its state and audit", () => {
  const o = createWorkOrder("WO-105", "Oven door seal");
  const next = must(o, { type: "schedule", scheduledFor: "2026-12-30" });
  assert.equal(o.state, "draft");
  assert.equal(o.audit.length, 0);
  assert.equal(next.audit.length, 1);
  assert.equal(next.audit[0]?.detail, "scheduled for 2026-12-30");
});
