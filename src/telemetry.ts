/**
 * Plant telemetry core for an industrial AI dashboard.
 *
 * Design notes
 * ------------
 * - Every sensor reading is a discriminated union, so the compiler forces
 *   each consumer to handle temperature, pressure and vibration separately.
 *   A new sensor kind breaks the build at every switch that forgot it
 *   (see assertNever), instead of failing silently in production.
 * - Units are branded types. A Celsius value cannot be passed where a
 *   kilopascal value is expected, even though both are numbers at runtime.
 * - Parsing untrusted payloads returns a Result instead of throwing, so
 *   bad plant data is a value the caller must acknowledge, not an exception
 *   that can crash the dashboard loop.
 * - Alarm state uses hysteresis: the trip point and the clear point differ,
 *   which stops an alarm flapping on and off when a reading hovers at the
 *   threshold. This mirrors how real plant alarm systems are configured.
 * - No `any` anywhere. Unknown input enters as `unknown` and is narrowed
 *   field by field before it becomes a typed reading.
 */

export type Celsius = number & { readonly __unit: "Celsius" };
export type Kilopascal = number & { readonly __unit: "Kilopascal" };
export type MillimetresPerSecond = number & { readonly __unit: "MmPerSecond" };

export type SensorReading =
  | { readonly kind: "temperature"; readonly sensorId: string; readonly atMs: number; readonly value: Celsius }
  | { readonly kind: "pressure"; readonly sensorId: string; readonly atMs: number; readonly value: Kilopascal }
  | { readonly kind: "vibration"; readonly sensorId: string; readonly atMs: number; readonly value: MillimetresPerSecond };

export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export type ParseError =
  | { readonly code: "not-an-object" }
  | { readonly code: "unknown-kind"; readonly kind: string }
  | { readonly code: "bad-field"; readonly field: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Parse one untrusted payload into a typed reading. Never throws. */
export function parseReading(input: unknown): Result<SensorReading, ParseError> {
  if (!isRecord(input)) return { ok: false, error: { code: "not-an-object" } };
  const kind = input["kind"];
  const sensorId = input["sensorId"];
  const atMs = finiteNumber(input["atMs"]);
  const raw = finiteNumber(input["value"]);
  if (typeof sensorId !== "string" || sensorId.length === 0) {
    return { ok: false, error: { code: "bad-field", field: "sensorId" } };
  }
  if (atMs === null || atMs < 0) return { ok: false, error: { code: "bad-field", field: "atMs" } };
  if (raw === null) return { ok: false, error: { code: "bad-field", field: "value" } };

  switch (kind) {
    case "temperature":
      if (raw < -50 || raw > 400) return { ok: false, error: { code: "bad-field", field: "value" } };
      return { ok: true, value: { kind, sensorId, atMs, value: raw as Celsius } };
    case "pressure":
      if (raw < 0 || raw > 4000) return { ok: false, error: { code: "bad-field", field: "value" } };
      return { ok: true, value: { kind, sensorId, atMs, value: raw as Kilopascal } };
    case "vibration":
      if (raw < 0 || raw > 200) return { ok: false, error: { code: "bad-field", field: "value" } };
      return { ok: true, value: { kind, sensorId, atMs, value: raw as MillimetresPerSecond } };
    default:
      return { ok: false, error: { code: "unknown-kind", kind: String(kind) } };
  }
}

function assertNever(value: never): never {
  throw new Error(`unhandled reading kind: ${JSON.stringify(value)}`);
}

/** Human label with the correct unit, exhaustively checked. */
export function describe(reading: SensorReading): string {
  switch (reading.kind) {
    case "temperature":
      return `${reading.sensorId} ${reading.value.toFixed(1)} C`;
    case "pressure":
      return `${reading.sensorId} ${reading.value.toFixed(1)} kPa`;
    case "vibration":
      return `${reading.sensorId} ${reading.value.toFixed(2)} mm/s`;
    default:
      return assertNever(reading);
  }
}

export interface AlarmLimits {
  readonly tripAbove: number;
  readonly clearBelow: number;
}

export type AlarmState = "normal" | "tripped";

/**
 * Hysteresis alarm. Trips strictly above tripAbove, clears strictly below
 * clearBelow, and holds its previous state in between.
 */
export class HysteresisAlarm {
  private state: AlarmState = "normal";
  private trips = 0;

  constructor(private readonly limits: AlarmLimits) {
    if (!(limits.clearBelow < limits.tripAbove)) {
      throw new RangeError("clearBelow must be below tripAbove");
    }
  }

  update(value: number): AlarmState {
    if (!Number.isFinite(value)) throw new RangeError("alarm value must be finite");
    if (this.state === "normal" && value > this.limits.tripAbove) {
      this.state = "tripped";
      this.trips += 1;
    } else if (this.state === "tripped" && value < this.limits.clearBelow) {
      this.state = "normal";
    }
    return this.state;
  }

  get current(): AlarmState {
    return this.state;
  }

  get tripCount(): number {
    return this.trips;
  }
}

/** Fixed-size rolling window with O(1) push and exact mean/min/max. */
export class RollingWindow {
  private readonly buffer: number[];
  private head = 0;
  private size = 0;
  private sum = 0;

  constructor(private readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError("capacity must be a positive integer");
    }
    this.buffer = new Array<number>(capacity).fill(0);
  }

  push(value: number): void {
    if (!Number.isFinite(value)) throw new RangeError("window value must be finite");
    if (this.size === this.capacity) {
      this.sum -= this.buffer[this.head] as number;
    } else {
      this.size += 1;
    }
    this.buffer[this.head] = value;
    this.sum += value;
    this.head = (this.head + 1) % this.capacity;
  }

  get count(): number {
    return this.size;
  }

  mean(): number | null {
    return this.size === 0 ? null : this.sum / this.size;
  }

  min(): number | null {
    return this.extreme(Math.min);
  }

  max(): number | null {
    return this.extreme(Math.max);
  }

  private extreme(pick: (a: number, b: number) => number): number | null {
    if (this.size === 0) return null;
    let best = this.buffer[0] as number;
    for (let i = 1; i < this.size; i += 1) {
      best = pick(best, this.buffer[i] as number);
    }
    return best;
  }
}
