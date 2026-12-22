import {
  healthy,
  metrics,
  history as incidentHistory,
  duration,
  latencyStats,
  segments,
  buckets,
} from "./stats.mjs?v=20";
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
  const issues = incidentHistory(data.services, data.interval, from, now);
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
  const shown = issues.filter(
    (r) => !$("issueFilter").value || $("issueFilter").value === r.status,
  );
  $("count").textContent = shown.length;
  $("incidents").replaceChildren();
  for (const item of shown) {
    const row = el("button", undefined, "issue"),
      detail = el("div");
    const when = (t) =>
      new Date(t).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
    detail.append(
      el("b", item.name),
      el(
        "p",
        item.reason +
          " · " +
          item.failures +
          (item.failures === 1 ? " falha" : " falhas"),
      ),
      el("p", when(item.start) + (item.end ? " – " + when(item.end) : "")),
    );
    const info = el("div", undefined, "incidentInfo");
    info.append(
      el(
        "b",
        (item.status === "unknown" ? "≥ " : "") + duration(item.duration),
      ),
    );
    row.title = "Ver latência de " + item.name;
    row.onclick = () => {
      $("service").value = item.name;
      chart();
      $("service").focus();
      $("chart").scrollIntoView({ block: "nearest" });
    };
    info.append(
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
    row.append(detail, info);
    $("incidents").append(row);
  }
  if (!shown.length)
    $("incidents").append(
      el(
        "p",
        issues.length
          ? "Nenhum incidente nesse estado."
          : all.uptime === null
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
  renderAlerts();
}
function renderAlerts() {
  const labels = {
    ready: "Configurado",
    off: "Desativado",
    invalid: "Configuração inválida",
    sent: "Último envio aceito",
    failed: "Falha no último envio",
    demo: "Simulação",
  };
  $("alertMode").textContent = preview
    ? "Demonstração com dados fictícios. Nenhuma mensagem é enviada."
    : "Configure os canais no arquivo .env do monitor local e recrie o contêiner. O estado mostra a última tentativa desde a inicialização.";
  $("delivery").replaceChildren();
  let failed = false;
  for (const channel of ["Telegram", "Discord"]) {
    const status = data?.alerts?.[channel.toLowerCase()];
    const key = preview ? "demo" : status?.state;
    const row = el("div", undefined, "channel");
    failed ||= key === "failed" || key === "invalid";
    row.append(
      el("b", channel),
      el(
        "span",
        (labels[key] ?? "Sem conexão") +
          (status?.attemptedAt ? " · " + clock(status.attemptedAt) : ""),
        ["sent", "ready"].includes(key)
          ? "up"
          : key === "failed" || key === "invalid"
            ? "down"
            : "",
      ),
    );
    $("delivery").append(row);
  }
  $("alerts").classList.toggle("problem", failed);
  $("example").replaceChildren();
  if (preview) {
    $("example").append(
      el("small", "EXEMPLO DE ALERTA"),
      el("b", "Indisponível · API de pedidos", "down"),
      el("p", "HTTP 503 · Duas falhas consecutivas"),
    );
  }
}
function chart() {
  const service = services.find((s) => s.name === $("service").value);
  const samples = service?.samples ?? [],
    stats = latencyStats(samples);
  const host = $("chart");
  host.replaceChildren();
  if (!stats) {
    host.append(el("p", "Sem respostas bem-sucedidas no período."));
    return;
  }
  const metrics = el("div", undefined, "latencyMetrics");
  for (const [label, value] of [
    ["Mediana", stats.median],
    ["P95", stats.p95],
    ["Pico", stats.peak],
  ]) {
    const stat = el("div");
    stat.append(el("p", label), el("b", ms(value)));
    if (label === "P95")
      stat.title = "95% das respostas bem-sucedidas levaram até esse tempo.";
    metrics.append(stat);
  }
  const from = now - hours * 3600000;
  const top = Math.max(4, Math.ceil(stats.peak / 4) * 4);
  const plot = el("div", undefined, "plot");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 600 160");
  svg.setAttribute("preserveAspectRatio", "none");
  function draw(tag, attrs) {
    const node = document.createElementNS(svg.namespaceURI, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.append(node);
    return node;
  }
  for (let i = 0; i <= 4; i++) {
    const tick = el("span", String((top * (4 - i)) / 4), "tick");
    tick.style.top = i * 25 + "%";
    plot.append(tick);
    draw("path", {
      d: "M0 " + i * 40 + " H600",
      stroke: "#2a3a50",
      "stroke-dasharray": "4 5",
    });
  }
  const y = (ms) => 160 - (160 * ms) / top;
  draw("path", {
    d: "M0 " + y(stats.p95) + " H600",
    stroke: "#ffcb73",
    "stroke-dasharray": "6 4",
    opacity: 0.85,
  });
  // Downsample only for drawing. Keep gaps and individual readings for inspection.
  for (const segment of segments(samples, data.interval)) {
    const step = Math.ceil(segment.length / 180);
    const points = [];
    for (let i = 0; i < segment.length; i += step) {
      const part = segment.slice(i, i + step);
      const point = part.reduce((a, b) => (a.ms > b.ms ? a : b));
      points.push([
        ((Date.parse(point.at) - from) * 600) / (now - from),
        y(point.ms),
      ]);
    }
    const d = "M" + points.map(([x, y]) => x + " " + y).join(" L");
    draw("path", {
      d: d + " L" + points.at(-1)[0] + " 160 L" + points[0][0] + " 160 Z",
      fill: "#46e3b412",
    });
    draw("path", {
      d,
      stroke: "#46e3b4",
      "stroke-width": 1.8,
      fill: "none",
      "vector-effect": "non-scaling-stroke",
      "stroke-linejoin": "round",
    });
    if (points.length === 1)
      draw("circle", {
        cx: points[0][0],
        cy: points[0][1],
        r: 3,
        fill: "#46e3b4",
      });
  }
  const marker = el("div", undefined, "marker"),
    tip = el("output");
  marker.hidden = true;
  marker.append(tip);
  plot.append(svg, marker);
  let index = samples.length - 1;
  function inspect(i) {
    index = i;
    const sample = samples[i],
      ratio = (Date.parse(sample.at) - from) / (now - from);
    marker.style.left = ratio * 100 + "%";
    marker.hidden = false;
    tip.style.transform = "translateX(-" + Math.round(ratio * 100) + "%)";
    tip.textContent =
      new Date(sample.at).toLocaleTimeString("pt-BR") +
      " · " +
      (healthy(sample) ? ms(sample.ms) : sample.error || "HTTP " + sample.code);
  }
  plot.tabIndex = 0;
  plot.setAttribute(
    "aria-label",
    "Latência em milissegundos. Use as setas para consultar medições.",
  );
  plot.onpointermove = plot.onpointerdown = (e) => {
    const rect = plot.getBoundingClientRect();
    const time = from + ((now - from) * (e.clientX - rect.left)) / rect.width;
    let best = 0;
    for (let i = 1; i < samples.length; i++)
      if (
        Math.abs(Date.parse(samples[i].at) - time) <
        Math.abs(Date.parse(samples[best].at) - time)
      )
        best = i;
    if (Math.abs(Date.parse(samples[best].at) - time) > data.interval * 1500)
      marker.hidden = true;
    else inspect(best);
  };
  plot.onblur = plot.onpointerleave = () => (marker.hidden = true);
  plot.onfocus = () => inspect(index);
  plot.onkeydown = (e) => {
    if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
    e.preventDefault();
    inspect(
      Math.max(
        0,
        Math.min(samples.length - 1, index + (e.key === "ArrowLeft" ? -1 : 1)),
      ),
    );
  };
  const labels = el("div", undefined, "time");
  for (let i = 0; i <= 4; i++)
    labels.append(el("span", clock(from + ((now - from) * i) / 4)));
  host.append(metrics, plot, labels);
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
    services = [];
    renderAlerts();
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
$("issueFilter").onchange = render;
$("alerts").onclick = () => {
  renderAlerts();
  $("channels").showModal();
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
