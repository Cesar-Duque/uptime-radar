# Uptime Radar

[![Verify and publish demo](https://github.com/Cesar-Duque/uptime-radar/actions/workflows/pages.yml/badge.svg)](https://github.com/Cesar-Duque/uptime-radar/actions/workflows/pages.yml) · [MIT](LICENSE)

A self-hosted HTTPS status dashboard built with ASP.NET Core 10, PostgreSQL 16 and Docker Compose. A background worker checks configured sites while the browser displays recent availability, latency and incidents.

**[Interactive demo with simulated data](https://cesar-duque.github.io/uptime-radar/)** · [Mobile screenshot](docs/mobile.png)

![Uptime Radar demo showing five simulated services and one incident](docs/demo.png)

## Uso rápido

A demonstração pública usa dados simulados. Para acompanhar medições reais, inicie o Docker Desktop e execute os comandos abaixo. Abra [o painel local](http://127.0.0.1:5188/). As verificações continuam enquanto os contêineres estiverem em execução, mesmo com a aba fechada.

## Run locally

Install Docker with Compose. No host .NET SDK is needed.

```sh
git clone https://github.com/Cesar-Duque/uptime-radar.git
cd uptime-radar
docker compose up -d --build
```

Open http://127.0.0.1:5188/ and allow a few seconds for the first samples. Use **1 h**, **6 h** or **24 h** to change the analysis window. The status filter affects the service list. The chart selector changes the latency graph independently.

Stop with `docker compose stop` and resume with `docker compose start`. A named PostgreSQL volume keeps recent samples across restarts. Gaps while stopped count as missing observations.

## Configuration

Edit `Sites` in [appsettings.json](src/appsettings.json) to monitor HTTPS endpoints you own or have permission to monitor. Rebuild after edits. The default targets are GitPulse and DevTools Hub. Keep credentials and sensitive URLs out of the configuration. The dashboard displays target URLs.

| Setting | Default | Purpose |
| --- | --- | --- |
| IntervalSeconds | 60 | Worker cadence in seconds, clamped to 30–3600 |
| RADAR_PORT | 5188 | Loopback port for the dashboard and API |
| RADAR_DB_PASSWORD | radar-local-dev | Development password. Override before initializing a new volume |

The database has no published port. The read-only API binds to loopback through Compose and has no built-in authentication. Keep it local or add access controls and TLS before providing network access. The public demo is a separate static build with synthetic data. It never reads the local database.

## How it works

1. A .NET BackgroundService checks up to four configured sites concurrently. Requests time out after eight seconds. HTTP 200–399 counts as available. Redirects are recorded without following them.
2. Npgsql writes timestamp, response code, time to headers and any transport error. Samples older than 24 hours are pruned each cycle.
3. The dashboard reads `GET /api/status` every 15 seconds while visible. `GET /health` tests database connectivity. Only configuration can change the targets.
4. Availability is the proportion of successful observations. Average latency includes successful checks only. Each of the 48 bars represents a slice of the window. Red indicates a failed sample and gray means no observations.
5. Consecutive failures form a single incident within the selected window. A success closes it. Gaps over 2.5 intervals mark status as unknown.

## Tests

Run `node --test tests/stats.test.mjs` with Node.js 24. GitHub Actions also starts the stack and verifies database access and sample collection before publishing the demo. A recorded failure counts as a valid sample, so an external outage does not break CI.
