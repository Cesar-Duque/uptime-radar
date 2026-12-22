export const healthy = (s) => s.code >= 200 && s.code < 400;
export function metrics(samples, now, interval) {
  const latest = samples.at(-1);
  const stale = !latest || now - Date.parse(latest.at) > interval * 2500;
  const ok = samples.filter(healthy);
  return {
    state: stale ? "unknown" : healthy(latest) ? "up" : "down",
    uptime: samples.length ? (100 * ok.length) / samples.length : null,
    latency: ok.length
      ? Math.round(ok.reduce((sum, s) => sum + s.ms, 0) / ok.length)
      : null,
  };
}
export function incidents(samples, interval, now) {
  const rows = [];
  let current;
  for (const s of samples) {
    const t = Date.parse(s.at);
    if (current && t - current.last > interval * 2500) current = undefined;
    if (!healthy(s)) {
      if (!current) {
        current = {
          start: t,
          last: t,
          failures: 0,
          reason: s.error || "HTTP " + s.code,
          status: "open",
        };
        rows.push(current);
      }
      current.failures++;
      current.last = t;
    } else if (current) {
      current.status = "resolved";
      current.end = t;
      current = undefined;
    }
  }
  for (const row of rows)
    if (row.end === undefined && now - row.last > interval * 2500)
      row.status = "unknown";
  return rows;
}
export function buckets(samples, from, to, n) {
  const values = Array.from({ length: n }, () => []);
  for (const s of samples) {
    const t = Date.parse(s.at);
    if (t >= from && t <= to)
      values[Math.min(n - 1, Math.floor(((t - from) * n) / (to - from)))].push(
        s,
      );
  }
  return values.map((group) =>
    group.length ? (group.every(healthy) ? "up" : "down") : "empty",
  );
}
export function history(services, interval, from, now) {
  return services
    .flatMap((s) =>
      incidents(s.samples, interval, now)
        .filter((r) => (r.end ?? (r.status === "open" ? now : r.last)) >= from)
        .map((r) => ({
          ...r,
          name: s.name,
          duration: (r.end ?? (r.status === "open" ? now : r.last)) - r.start,
        })),
    )
    .sort((a, b) => b.start - a.start);
}
export function duration(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return seconds + " s";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + " min";
  return Math.floor(minutes / 60) + " h " + (minutes % 60) + " min";
}
export function latencyStats(samples) {
  const sorted = samples
    .filter(healthy)
    .map((s) => s.ms)
    .sort((a, b) => a - b);
  if (!sorted.length) return null;
  const n = sorted.length;
  return {
    median: Math.round(
      (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2,
    ),
    p95: sorted[Math.ceil(0.95 * n) - 1],
    peak: sorted[n - 1],
  };
}
export function segments(samples, interval) {
  const parts = [];
  let current;
  for (const s of samples) {
    if (!healthy(s)) {
      current = null;
      continue;
    }
    if (
      !current ||
      Date.parse(s.at) - Date.parse(current.at(-1).at) > interval * 1500
    ) {
      current = [];
      parts.push(current);
    }
    current.push(s);
  }
  return parts;
}
