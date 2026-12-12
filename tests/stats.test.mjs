import test from "node:test";
import assert from "node:assert/strict";
import { healthy, metrics, incidents, buckets } from "../src/wwwroot/stats.mjs";
const s = (minute, code = 200, ms = 85) => ({
  at: new Date(minute * 60000).toISOString(),
  code,
  ms,
});
test("200–399 only", () =>
  assert.deepEqual(
    [0, 199, 200, 301, 399, 400, 503].map((code) => healthy({ code })),
    [false, false, true, true, true, false, false],
  ));
test("empty history", () =>
  assert.deepEqual(metrics([], 0, 60), {
    state: "unknown",
    latency: null,
    uptime: null,
  }));
test("stale data", () =>
  assert.equal(metrics([s(0)], 180000, 60).state, "unknown"));
test("latency excludes failures", () =>
  assert.deepEqual(metrics([s(0), s(1, 500, 800)], 60000, 60), {
    state: "down",
    latency: 85,
    uptime: 50,
  }));
test("consecutive failures form one incident", () =>
  assert.deepEqual(
    incidents([s(0, 500), s(1, 503), s(2)], 60, 120000).map((x) => x.status),
    ["resolved"],
  ));
test("missing samples interrupt outages", () =>
  assert.deepEqual(
    incidents([s(0, 500), s(10, 500)], 60, 600000).map((x) => x.status),
    ["unknown", "open"],
  ));
test("empty buckets never show uptime", () =>
  assert.deepEqual(buckets([s(0), s(3, 500)], 0, 180000, 3), [
    "up",
    "empty",
    "down",
  ]));
test("one failure marks the whole bucket", () =>
  assert.deepEqual(buckets([s(0), s(1, 500)], 0, 120000, 1), ["down"]));
