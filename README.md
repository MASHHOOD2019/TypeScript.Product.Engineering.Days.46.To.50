# TypeScript Product Engineering, Days 46 to 50

Strictly typed TypeScript systems for AI products and industrial dashboards.
Every program in this block is built to a production quality bar: strict
compiler settings, no `any`, runtime validation at the trust boundary, and
tests that run in CI with plain Node.

## Day 48: Plant Telemetry Core

The typed core behind an industry dashboard: sensor readings arrive as
untrusted payloads and leave as values the compiler has checked.

- **Discriminated unions** for temperature, pressure and vibration readings.
  Adding a new sensor kind breaks the build at every switch that forgot it,
  via an `assertNever` exhaustiveness check.
- **Branded unit types**: a `Celsius` value cannot be passed where a
  `Kilopascal` value belongs, even though both are numbers at runtime.
- **Result-based parsing**: bad plant data returns a typed `ParseError`
  instead of throwing into the dashboard loop.
- **Hysteresis alarm**: separate trip and clear thresholds stop alarm
  flapping when a reading hovers at the limit, the same way real plant
  alarm systems are configured.
- **Rolling window** with O(1) push and exact mean/min/max for trend panels.

### Run

```bash
npm install
npm test
```

`tsconfig.json` enables `strict`, `noUncheckedIndexedAccess` and
`exactOptionalPropertyTypes`. Tests use the built-in Node test runner,
6 of 6 passing.

![Day 48 test output](docs/screenshots/day-48-output.svg)

## Direction

This block serves one goal: AI product frontends and industry dashboards
that a factory owner can trust, where a unit mix-up or a silently dropped
sensor kind is a compile error, not a production incident.

## Day 49: Work-Order State Machine

[`src/work-order.ts`](src/work-order.ts) - the maintenance product core a
client actually pays for, as a typed state machine. Illegal transitions
(closing a job that was never started, touching completed work) are refused
with a typed error naming the allowed moves, required fields are validated
per event, every accepted transition lands in an immutable audit trail, and
the discriminated event union plus `assertNever`-style exhaustiveness means
adding a state breaks the build at every switch that forgot it. Strict mode,
no `any`. Tests in `tests/work-order.test.ts`, 5 of 5 passing.

![Day 49 actual test output](docs/screenshots/day-49-output.svg)

```bash
npm install
npm test
```
