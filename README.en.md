<div align="center">

# Próximo Busão

**A Node.js and TypeScript API on top of SPTrans' Olho Vivo: live São Paulo buses, arrival times, alerts and headway history.**

![Node.js](https://img.shields.io/badge/Node.js-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Fastify](https://img.shields.io/badge/Fastify-000000?style=flat-square&logo=fastify&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-FF4438?style=flat-square&logo=redis&logoColor=white)
[![CI](https://github.com/betobelch/proximo-busao/actions/workflows/ci.yml/badge.svg)](https://github.com/betobelch/proximo-busao/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

[🇧🇷 Português](README.md) · 🇺🇸 English

</div>

![Searching for line 875A-10, buses moving on the map, arrivals at a stop and the hourly headway chart](docs/demonstracao.gif)

> Recorded in demo mode, with movement sped up ten times. Lines and stops are real; buses and times are simulated.

**[Open the demo](https://any.bittracos.workers.dev/demos/proximo-busao/)**: the interface with 226 São Paulo lines and the simulator running in the browser, no server.

## The problem

SPTrans publishes the position of every bus in São Paulo, but the official API is hard to use. Fields are named `cl`, `py`, `lt0`. The session relies on a cookie that expires without notice. There is no line lookup by code, no stop search by location, no live updates and no history.

## The solution

An API with readable names, consistent errors and OpenAPI docs, which adds what the original lacks:

| Olho Vivo                                      | Próximo Busão                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------------- |
| `{"p":"11433","a":true,"py":-23.5,"px":-46.6}` | `{"prefixo":"11433","acessivel":true,"latitude":-23.5,"longitude":-46.6}` |
| Login and cookie are the caller's problem      | One session for the whole application, renewed on its own                 |
| Poll again to see what changed                 | Server-Sent Events, one upstream call per line for any number of clients  |
| Only the present moment                        | Average headway and regularity by hour, from recorded history             |
| —                                              | Alerts through Telegram and signed webhooks                               |

<img src="docs/celular.webp" alt="The same screen on a phone: map on top, line sign and list of stops" width="300">

## Technologies

- **Node.js 24**, strict **TypeScript** and **Fastify 5**. **Zod** validates configuration, input and SPTrans responses, and generates the OpenAPI document.
- **PostgreSQL** with **Drizzle** and versioned migrations. **Redis** for cache, session, rate limiting and queues (**BullMQ**).
- **Pino** for JSON logs with a request ID.
- **Leaflet** and plain JavaScript in the interface, with no build step.
- **Vitest**, **MSW** and **Testcontainers**. **Docker Compose**.

### Architecture

```mermaid
flowchart LR
  C[Browser or HTTP client] -->|REST and SSE| A[API<br/>Fastify]
  A --> R[(Redis<br/>cache, session, queues)]
  A --> P[(PostgreSQL<br/>catalog, history, alerts)]
  H[History worker] --> R
  H --> P
  L[Alert worker] --> R
  L --> P
  L -->|notifications| D[Telegram and webhooks]
  A & H & L --> K[Olho Vivo client<br/>session, retries, circuit breaker]
  K -->|MODO_DEMO=false| S[SPTrans API]
  K -->|MODO_DEMO=true| F[Simulator and fixtures]
```

The API and both workers are separate processes that share the same client. The simulator replaces the network, below validation and conversion, so demo mode runs the same code as real mode.

## Getting started

### Demo mode, no token

```bash
docker compose up --build
```

Open <http://localhost:3400>. Interactive docs are at <http://localhost:3400/docs>, and the specification is also in [docs/openapi.json](docs/openapi.json).

### With real data

1. Sign up at the [SPTrans developer area](https://www.sptrans.com.br/desenvolvedores/) and create a token.
2. Copy `.env.example` to `.env` and fill in:

   ```ini
   MODO_DEMO=false
   SPTRANS_TOKEN=your-token
   INTERVALO_MINIMO_S=30
   ```

3. Run `docker compose up --build`.

For Telegram, create a bot with [@BotFather](https://t.me/BotFather) and set `TELEGRAM_BOT_TOKEN`.

### Development

```bash
npm ci
cp .env.example .env
docker compose up -d postgres redis   # without Docker: npm run infra:local
npm run db:migrar
npm run dev                           # API
npm run dev:historico                 # in another terminal
npm run dev:alertas                   # in another terminal
```

| Command                                 | What it does                                                         |
| --------------------------------------- | -------------------------------------------------------------------- |
| `npm run test:unit`                     | Unit tests, no infrastructure needed                                 |
| `npm run test:integracao`               | Tests against real PostgreSQL and Redis, in containers¹              |
| `npm run test:cobertura`                | All tests, with an 80% coverage floor                                |
| `npm run lint` and `npm run typecheck`  | ESLint, Prettier and types                                           |
| `npm run paradas:importar -- stops.txt` | Loads every stop in the city from the SPTrans GTFS feed              |
| `npm run fixtures:gravar -- 875A-10`    | Replaces the demo line and stops with real responses (needs a token) |
| `npm run fixtures:osm`                  | Rebuilds the demo lines from OpenStreetMap                           |
| `npm run exportar:demo`                 | Builds the serverless interface, with the simulator in the browser   |

¹ Without Docker, set `TESTE_DATABASE_URL` and `TESTE_REDIS_URL`. The tests erase whatever is in those databases.

## Examples

```bash
curl 'localhost:3400/linhas?busca=875A'
curl 'localhost:3400/linhas/90001/veiculos'
curl 'localhost:3400/paradas/proximas?lat=-23.5614&lng=-46.6559&raio=600'
curl 'localhost:3400/paradas/370010319/previsao'
curl 'localhost:3400/linhas/90001/intervalos?tipoDia=util'
curl -N 'localhost:3400/linhas/90001/ao-vivo'
```

```json
{
  "dados": {
    "horarioConsulta": "23:26",
    "veiculos": [
      {
        "prefixo": "9000139",
        "acessivel": true,
        "latitude": -23.537356,
        "longitude": -46.668093,
        "atualizadoEm": "2026-12-26T02:26:24.376Z"
      }
    ]
  },
  "meta": { "atualizadoEm": "2026-12-26T02:26:24.376Z", "desatualizado": false, "simulado": true }
}
```

Creating an alert, "tell me when the line is 10 minutes away from the stop":

```bash
curl localhost:3400/alertas -H 'content-type: application/json' -d '{
  "linhaId": 90001, "paradaId": 370010319, "minutos": 10,
  "dias": [1,2,3,4,5], "horaInicio": "07:00", "horaFim": "09:00",
  "canal": { "tipo": "webhook", "url": "https://exemplo.com.br/busao" }
}'
```

The response carries the `chave`, which reads and deletes the alert, and the `segredo`, which verifies the webhook signature. Both are shown only once. The full collection is in [docs/requisicoes.http](docs/requisicoes.http).

## Technical decisions

- **Fastify:** each route's schema validates, serializes and documents at once, so the OpenAPI document cannot drift from the code.
- **SSE over WebSocket:** data only flows from server to client, and browsers already reconnect on their own with `EventSource`.
- **Drizzle over Prisma:** the history queries are aggregate SQL, which it expresses without a generated client or a binary.
- **The cache enforces the minimum interval:** every read goes through a Redis lock. When a value expires, a single process calls SPTrans and the others reuse the result. Positions and arrivals last `INTERVALO_MINIMO_S`; lines and stops last a day.
- **A stale value beats an error:** if SPTrans goes down, the API returns the last known value with `desatualizado: true`. Alerts ignore stale values, so they don't fire at the wrong time.
- **Session in Redis:** the API and the workers share one cookie, and a lock prevents two logins at once. Redis must not be exposed.
- **Catalog in PostgreSQL:** keeps every line and stop ever seen, because Olho Vivo can't look up a line by code or a stop by position.
- **Headways measured by passage:** a bus "passed" a stop when the segment between two positions comes within 80 m of it, even with no position recorded right there. Headways spanning a gap in collection are discarded.
- **Regularity by coefficient of variation** (deviation ÷ mean), the measure used in the _Transit Capacity and Quality of Service Manual_.
- **One notification per window, guaranteed by the database:** a unique constraint reserves the notification before it is sent, and anything left pending goes back to the queue.
- **Telegram linked by the recipient:** whoever creates the alert never provides the chat. It is linked only when the person opens the link and starts the bot, so nobody can sign up someone else.
- **Webhooks can't reach the internal network:** `https` only, no redirects, with the IP checked at connection time.

## Results

- **117 tests** (87 unit and 30 integration), with **92% statement coverage**. One of them expires the session mid-use and checks that the next request works.
- **50 simultaneous requests** for the same line produce 1 SPTrans call and 1 login, checked in a test.
- **200 live clients** on the same line received every event in a 15-second run.
- Cached positions: **6 ms median** (62 ms p97.5) at about 1,150 requests per second, with 20 connections and no errors.

The test count is from 29 December 2026. The rest was measured on 2026-12-25 in demo mode, with client, API, PostgreSQL and Redis on the same laptop (Core i5-11400H, Windows 11). Treat them as a reference, not a promise.

## Limitations

- **Not yet tested against the real SPTrans API**, for lack of a token. The client follows the official documentation and was tested against a fake server. The first thing to check is how direction maps to origin and destination, in `src/clients/conversao.ts`.
- **The Docker image and Compose have only run in CI**, in demo mode: on every push, it runs the tests with Testcontainers, builds the image, starts everything and checks `/saude`. The development machine has no virtualization; there, integration tests use native PostgreSQL and Redis.
- Fixtures come from OpenStreetMap, in Olho Vivo's format, rather than from recorded responses. There are 226 lines, not every line in the city: only those well mapped in both directions. Their codes (from 90001) are fictitious. Details in [fixtures/README.md](fixtures/README.md).
- `/paradas/proximas` only knows stops that were already queried, those on monitored lines and those imported from GTFS.
- Public holidays count as weekdays in the headway figures.
- Live buses move in a straight line between two positions, because Olho Vivo doesn't provide the route shape.

## Data usage

This is an independent project, **not affiliated with SPTrans**.

- **SPTrans:** positions, arrivals, lines and stops come from the [Olho Vivo API](https://www.sptrans.com.br/desenvolvedores/api-do-olho-vivo-guia-de-referencia/documentacao-api/). The "Condições de Acesso" (access terms) in the [sign-up form](https://www.sptrans.com.br/desenvolvedores/cadastro-desenvolvedores/registro-desenvolvedores-pf/) say, in short, that the data is free and public, that it may not be rented, sublicensed or sold, and that SPTrans does not guarantee it is complete, correct or always available. Read the original before using it: it prevails over this summary, written in December 2026.
- **Interval between calls:** we found no published limit. To be careful, the default is one call per line every 30 seconds, and real mode refuses anything below 15.
- **OpenStreetMap:** the map, route shapes and demo stops are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the ODbL. The public tile server has a [usage policy](https://operations.osmfoundation.org/policies/tiles/): for heavy traffic, use another provider.

## Structure

```
src/
  config/     environment validation
  clients/    Olho Vivo client, session, circuit breaker and simulator
  modules/    lines, stops, history, alerts and health
  realtime/   SSE distribution
  workers/    history and alerts
  http/       Fastify application, schemas and RFC 7807 errors
  db/         schema and migrations
  shared/     cache, logs, errors, time and geography
tests/        unit and integration
web/          demo interface
fixtures/     demo data
docker/       Dockerfile
```

## License

[MIT](LICENSE). Data in `fixtures/` is under the ODbL, and the fonts in `web/fontes/` under the SIL Open Font License.

---

Made by **Roberto Belchior** · [Bit & Traço](https://any.bittracos.workers.dev)
