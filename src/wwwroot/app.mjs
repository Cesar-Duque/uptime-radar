import { healthy, metrics, incidents, buckets } from "./stats.mjs";
const $ = (id) => document.getElementById(id);
const preview = document.querySelector("meta[name=mode]").content === "demo";
$("mode").textContent = preview
  ? "Demonstração · dados simulados"
  : "Monitor local";
$("mode").className = preview ? "demo" : "";
const clock = (t) =>
  new Date(t).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
const percent = (n) =>
  n === null ? "—" : n.toFixed(2).replace(".", ",") + "%";
const ms = (n) => (n === null ? "—" : n + " ms");
const state = {
  up: "Operacional",
  down: "Indisponível",
  unknown: "Sem dados recentes",
};
let hours = 24,
  data,
  now,
  services = [],
  loading = false;
function el(tag, content, cls = "") {
  const element = document.createElement(tag);
  if (content !== undefined) element.textContent = content;
  element.className = cls;
  return element;
}
function render() {
  if (!data) return;
  const from = now - hours * 3600000;
  services = data.services.map((s) => {
    const samples = s.samples.filter((v) => Date.parse(v.at) >= from);
    return { ...s, samples, ...metrics(samples, now, data.interval) };
  });
  const all = metrics(
    services.flatMap((s) => s.samples),
    now,
    data.interval,
  );
  const issues = services
    .flatMap((s) =>
      incidents(s.samples, data.interval, now).map((row) => ({
        ...row,
        name: s.name,
      })),
    )
    .sort((a, b) => b.start - a.start);
  const open = issues.filter((x) => x.status === "open").length;
  const stats = [
    [
      "Operacionais",
      services.filter((s) => s.state === "up").length + " / " + services.length,
    ],
    ["Disponibilidade", percent(all.uptime)],
    ["Resposta média", ms(all.latency)],
    ["Incidentes abertos", open],
  ];
  $("summary").replaceChildren(
    ...stats.map(([label, value], i) => {
      const card = el("article", undefined, i === 3 && open ? "alert" : "");
      card.append(el("p", label), el("b", value));
      return card;
    }),
  );
  $("services").replaceChildren();
  for (const s of services) {
    if ($("filter").value && $("filter").value !== s.state) continue;
    const row = el("div", undefined, "entry");
    const name = el("div", undefined, "name");
    name.append(el("b", s.name), el("p", s.url.replace("https://", "")));
    const strip = el("div", undefined, "strip");
    const bars = buckets(s.samples, from, now, 48);
    bars.forEach((c, i) => {
      const bar = el("i", undefined, c === "empty" ? "no-sample" : c);
      bar.title =
        clock(from + ((now - from) * i) / 48) +
        " · " +
        { up: "Sem falhas", down: "Falha registrada", empty: "Sem dados" }[c];
      strip.append(bar);
    });
    row.append(
      name,
      el("span", state[s.state], "badge " + s.state),
      strip,
      el("b", percent(s.uptime), "metric"),
      el("span", ms(s.latency), "metric"),
    );
    $("services").append(row);
  }
  if (!$("services").children.length)
    $("services").append(el("p", "Nenhum serviço nesse estado.", "empty"));
  $("count").textContent = issues.length;
  $("incidents").replaceChildren();
  for (const item of issues) {
    const row = el("div", undefined, "issue"),
      detail = el("div");
    detail.append(
      el("b", item.name),
      el(
        "p",
        item.reason +
          " · " +
          clock(item.start) +
          (item.end ? " – " + clock(item.end) : ""),
      ),
    );
    row.append(
      detail,
      el(
        "span",
        item.status === "open"
          ? "Em aberto"
          : item.end
            ? "Resolvido"
            : "Sem confirmação",
        item.status === "open" ? "down" : item.end ? "up" : "",
      ),
    );
    $("incidents").append(row);
  }
  if (!issues.length)
    $("incidents").append(
      el(
        "p",
        all.uptime === null
          ? "Aguardando verificações."
          : "Nenhuma falha registrada no período.",
        "empty",
      ),
    );
  const selected = $("service").value;
  $("service").replaceChildren(
    ...services.map((s) => new Option(s.name, s.name)),
  );
  if (services.some((s) => s.name === selected)) $("service").value = selected;
  chart();
}
function chart() {
  const service = services.find((s) => s.name === $("service").value);
  const samples = service?.samples.filter(healthy) || [];
  const host = $("chart");
  host.replaceChildren();
  if (!samples.length) {
    host.append(el("p", "Sem respostas bem-sucedidas no período."));
    return;
  }
  const max = Math.max(...samples.map((v) => v.ms), 1);
  const from = now - hours * 3600000;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 600 140");
  svg.setAttribute("preserveAspectRatio", "none");
  function draw(tag, attrs) {
    const node = document.createElementNS(svg.namespaceURI, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.append(node);
    return node;
  }
  for (const y of [10, 50, 90, 130])
    draw("path", {
      d: "M0 " + y + " H600",
      stroke: "#2a3a50",
      "stroke-dasharray": "4 5",
    });
  let d = "",
    last = 0;
  for (const sample of samples) {
    const t = Date.parse(sample.at),
      x = 3 + (594 * (t - from)) / (now - from),
      y = 130 - (120 * sample.ms) / max;
    const gap = t - last > data.interval * 1500;
    d += (gap ? "M" : "L") + x + " " + y + " ";
    if (gap || sample === samples.at(-1))
      draw("circle", { cx: x, cy: y, r: 3, fill: "#46e3b4" });
    last = t;
  }
  draw("path", { d, stroke: "#46e3b4", "stroke-width": 2, fill: "none" });
  const labels = el("div", undefined, "time");
  labels.append(
    el("span", clock(from)),
    el("span", "Pico de " + ms(max)),
    el("span", clock(now)),
  );
  host.append(svg, labels);
}
async function refresh() {
  if (loading) return;
  loading = true;
  $("refresh").disabled = true;
  try {
    const t = Date.now();
    if (preview) data = (await import("./demo.mjs")).demo(t);
    else {
      const response = await fetch("./api/status", {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw Error();
      data = await response.json();
    }
    now = Date.now();
    render();
    $("sync").textContent =
      "Atualizado às " +
      new Date(now).toLocaleTimeString("pt-BR") +
      " · Verificação a cada " +
      data.interval +
      " s";
  } catch {
    $("sync").textContent =
      "Falha ao atualizar. Verifique a conexão com a API.";
    data = null;
    for (const id of [
      "services",
      "summary",
      "incidents",
      "chart",
      "count",
      "service",
    ])
      $(id).replaceChildren();
  } finally {
    loading = false;
    $("refresh").disabled = false;
  }
}
for (const button of $("range").children)
  button.onclick = () => {
    hours = Number(button.dataset.hours);
    for (const b of $("range").children)
      b.setAttribute("aria-pressed", String(b === button));
    render();
  };
$("service").onchange = chart;
$("filter").onchange = render;
$("refresh").onclick = refresh;
refresh();
setInterval(() => {
  if (!document.hidden) refresh();
}, 15000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refresh();
});
