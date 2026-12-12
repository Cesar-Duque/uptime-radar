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
          reason: s.error || "HTTP " + s.code,
          status: "open",
        };
        rows.push(current);
      }
      current.last = t;
    } else if (current) {
      current.status = "resolved";
      current.end = t;
      current = undefined;
    }
  }
  for (const row of rows)
    if (!row.end && now - row.last > interval * 2500) row.status = "unknown";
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
