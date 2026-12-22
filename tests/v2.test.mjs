import test from "node:test";
import assert from "node:assert/strict";
import {
  duration,
  history,
  latencyStats,
  segments,
} from "../src/wwwroot/stats.mjs";
import { demo } from "../src/wwwroot/demo.mjs";
const sample = (t, code = 200, ms = 100) => ({
  at: new Date(t * 60000).toISOString(),
  code,
  ms,
});
test("nearest-rank p95 and median ignore failures", () => {
  const items = Array.from({ length: 20 }, (_, i) => sample(i, 200, i + 1));
  assert.deepEqual(latencyStats([...items, sample(20, 503, 1000)]), {
    median: 11,
    p95: 19,
    peak: 20,
  });
  assert.equal(latencyStats([sample(0, 0)]), null);
});
test("missing samples and failures split lines", () =>
  assert.deepEqual(
    segments(
      [sample(0), sample(1), sample(2, 503), sample(3), sample(7)],
      60,
    ).map((s) => s.length),
    [2, 1, 1],
  ));
test("window preserves start, duration and failure count across boundary", () => {
  const samples = [sample(0, 500), sample(1, 500), sample(2), sample(3, 500)];
  const rows = history([{ name: "demo", samples }], 60, 60000, 210000);
  assert.equal(rows[0].duration, 30000);
  assert.equal(rows[1].duration, 120000);
  assert.equal(rows[1].failures, 2);
  assert.equal(rows[1].start, 0);
  assert.equal(history([{ samples }], 60, 150000, 210000).length, 1);
});
test("unknown incident ends at last confirmed failure", () => {
  const [row] = history(
    [{ samples: [sample(2, 500), sample(3, 500), sample(15)] }],
    60,
    0,
    900000,
  );
  assert.equal(row.status, "unknown");
  assert.equal(row.duration, 60000);
});
test("duration labels", () =>
  assert.deepEqual([42000, 120000, 3780000].map(duration), [
    "42 s",
    "2 min",
    "1 h 3 min",
  ]));
test("demo includes one active outage and three recoveries", () => {
  const now = Date.UTC(2026, 1, 1);
  const rows = history(demo(now).services, 60, now - 86400000, now);
  assert.deepEqual(
    rows.map((r) => r.status),
    ["open", "resolved", "resolved", "resolved"],
  );
});
