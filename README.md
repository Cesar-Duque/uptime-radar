# Uptime Radar 2.0

[![Verify and publish demo](https://github.com/Cesar-Duque/uptime-radar/actions/workflows/pages.yml/badge.svg)](https://github.com/Cesar-Duque/uptime-radar/actions/workflows/pages.yml) · [MIT](LICENSE)

A self-hosted HTTPS status dashboard built with ASP.NET Core 10, PostgreSQL 16 and Docker Compose. A background worker checks configured sites while the browser displays recent availability, latency and incidents.

**[Interactive demo with simulated data](https://cesar-duque.github.io/uptime-radar/)** · [Mobile screenshot](docs/mobile.png)

![Uptime Radar demo showing five simulated services and one incident](docs/demo.png)

## Uso rápido

A demonstração pública usa dados simulados. Para acompanhar medições reais, inicie o Docker Desktop e execute os comandos abaixo. Abra [o painel local](http://127.0.0.1:5188/). As verificações continuam enquanto os contêineres estiverem em execução, mesmo com a aba fechada.

### Explore o painel

- Escolha **1 h**, **6 h** ou **24 h** e selecione o serviço em **Latência**. A mediana mostra o tempo central. A linha amarela marca o P95, tempo que 95% das respostas bem-sucedidas não ultrapassaram. Passe o ponteiro, toque ou use as setas sobre o gráfico para consultar as medições.
- **Incidentes** mostra o motivo inicial, a quantidade de falhas e a duração observada. Filtre por estado e clique em uma ocorrência para abrir a latência do serviço. Um intervalo sem medições deixa o incidente sem confirmação e o símbolo ≥ indica a duração mínima observada.
- A janela considera incidentes que começaram antes dela, respeitando as últimas 24 horas disponíveis. O gráfico preserva picos ao reduzir a quantidade de pontos desenhados e interrompe a curva em falhas ou lacunas.

## Alertas

A demonstração no Pages só exibe uma prévia. O monitor Docker pode enviar avisos para um ou ambos os canais. Sem configuração, ambos ficam desligados.

1. Crie um arquivo local `.env` ao lado de `compose.yaml` usando [.env.example](.env.example) como referência. Preserve variáveis existentes. Nunca publique tokens ou URLs de webhook.
2. Para [Telegram](https://core.telegram.org/bots/api#sendmessage), defina `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`. O bot precisa ter acesso ao destino. Em uma conversa privada, inicie o bot antes de testar.
3. Para [Discord](https://docs.discord.com/developers/resources/webhook#execute-webhook), defina `DISCORD_WEBHOOK_URL` com a URL HTTPS do webhook do canal em discord.com, sem parâmetros de consulta.
4. Execute `docker compose up -d --build` e abra **Alertas**. “Configurado” indica que os campos têm o formato esperado. A confirmação do provedor depende do envio real. O painel mostra o último resultado de cada canal desde a inicialização.

Uma falha já aparece no painel. O monitor tenta enviar uma mensagem após duas falhas consecutivas e outra na primeira recuperação após uma queda confirmada. Um intervalo maior que 2,5 ciclos interrompe a sequência. O cálculo usa as três últimas medições do PostgreSQL, inclusive após reinicializações curtas. Use uma instância do monitor por banco.

Cada aviso inclui o nome do serviço, o estado, o resultado HTTP ou falha de conexão e o horário UTC. Não use nomes sigilosos. O envio é feito uma vez por transição, sem fila ou reenvio automático. Verifique o painel se o provedor ficar indisponível. A API só expõe o estado e a hora da última tentativa dos canais.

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
5. Consecutive failures form a single incident within the selected window. A success closes it when the sampling sequence is continuous. Gaps over 2.5 intervals mark status as unknown.

## Tests

Run `node --test tests/*.test.mjs` with Node.js 24. Run `dotnet run --project tests/Alerts.csproj` with .NET 10 to exercise alert transitions and simulated providers without sending messages. GitHub Actions also starts the stack and verifies database access and sample collection before publishing the demo. A recorded failure counts as a valid sample, so an external outage does not break CI.
