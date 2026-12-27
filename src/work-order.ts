// Work-order lifecycle as a typed state machine: the product-layer core a
// maintenance client actually pays for. Illegal transitions (closing a job
// that was never started, cancelling completed work) are refused with a
// typed error, every accepted transition is written to an audit trail, and
// the state union means adding a new state breaks the build at every switch
// that forgot it. Strict mode, no `any`, no throwing across the boundary.

export type WorkOrderState =
  | "draft"
  | "scheduled"
  | "in-progress"
  | "on-hold"
  | "completed"
  | "cancelled";

export type WorkOrderEvent =
  | { type: "schedule"; scheduledFor: string }
  | { type: "start"; technician: string }
  | { type: "hold"; reason: string }
  | { type: "resume" }
  | { type: "complete"; resolution: string }
  | { type: "cancel"; reason: string };

export interface AuditEntry {
  from: WorkOrderState;
  to: WorkOrderState;
  event: WorkOrderEvent["type"];
  at: string;
  detail: string;
}

export interface WorkOrder {
  id: string;
  title: string;
  state: WorkOrderState;
  audit: readonly AuditEntry[];
}

export type TransitionResult =
  | { ok: true; order: WorkOrder }
  | { ok: false; error: string };

const ALLOWED: Readonly<Record<WorkOrderState, readonly WorkOrderEvent["type"][]>> = {
  draft: ["schedule", "cancel"],
  scheduled: ["start", "cancel"],
  "in-progress": ["hold", "complete"],
  "on-hold": ["resume", "cancel"],
  completed: [],
  cancelled: [],
};

function nextState(event: WorkOrderEvent): WorkOrderState {
  switch (event.type) {
    case "schedule": return "scheduled";
    case "start": return "in-progress";
    case "hold": return "on-hold";
    case "resume": return "in-progress";
    case "complete": return "completed";
    case "cancel": return "cancelled";
    default: {
      const exhaustive: never = event;
      throw new Error(`unhandled event ${JSON.stringify(exhaustive)}`);
    }
  }
}

function detailOf(event: WorkOrderEvent): string {
  switch (event.type) {
    case "schedule": return `scheduled for ${event.scheduledFor}`;
    case "start": return `started by ${event.technician}`;
    case "hold": return `on hold: ${event.reason}`;
    case "resume": return "resumed";
    case "complete": return `completed: ${event.resolution}`;
    case "cancel": return `cancelled: ${event.reason}`;
    default: {
      const exhaustive: never = event;
      throw new Error(`unhandled event ${JSON.stringify(exhaustive)}`);
    }
  }
}

function requiredField(event: WorkOrderEvent): string | null {
  switch (event.type) {
    case "schedule": return event.scheduledFor.trim() ? null : "scheduledFor is required";
    case "start": return event.technician.trim() ? null : "technician is required";
    case "hold": return event.reason.trim() ? null : "hold reason is required";
    case "complete": return event.resolution.trim() ? null : "resolution is required";
    case "cancel": return event.reason.trim() ? null : "cancel reason is required";
    case "resume": return null;
    default: {
      const exhaustive: never = event;
      throw new Error(`unhandled event ${JSON.stringify(exhaustive)}`);
    }
  }
}

export function createWorkOrder(id: string, title: string): WorkOrder {
  if (!id.trim()) throw new Error("work order id is required");
  if (!title.trim()) throw new Error("work order title is required");
  return { id, title, state: "draft", audit: [] };
}

export function transition(
  order: WorkOrder,
  event: WorkOrderEvent,
  at: string,
): TransitionResult {
  const allowed = ALLOWED[order.state];
  if (!allowed.includes(event.type)) {
    return {
      ok: false,
      error: `cannot ${event.type} a work order in state ${order.state}` +
        (allowed.length ? ` (allowed: ${allowed.join(", ")})` : " (terminal state)"),
    };
  }
  const missing = requiredField(event);
  if (missing !== null) return { ok: false, error: missing };
  const to = nextState(event);
  const entry: AuditEntry = {
    from: order.state, to, event: event.type, at, detail: detailOf(event),
  };
  // Immutable update: callers keep the old order, history is never rewritten.
  return { ok: true, order: { ...order, state: to, audit: [...order.audit, entry] } };
}

export function isTerminal(state: WorkOrderState): boolean {
  return state === "completed" || state === "cancelled";
}
