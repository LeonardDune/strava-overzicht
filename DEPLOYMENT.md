# Deployment (Coolify op je eigen VPS)

De app draait als **één Node-proces**: Express serveert de gebouwde React-client
uit `dist/` én de API. De `Dockerfile` bouwt de client en start de server.

## Overzicht

- **CD (deploy):** Coolify bouwt de `Dockerfile` en deployt bij elke **push naar `main`**.
- **CI (checks):** GitHub Actions (`.github/workflows/ci.yml`) draait typecheck + tests
  + build op alle branches **behalve `main`** en op PR's naar `main`. Houd `main`
  groen door via PR's te mergen.
- **Waarom nog een backend?** Een PWA vervangt de frontend, niet de backend: de
  Strava-OAuth (token-exchange/-refresh met `STRAVA_CLIENT_SECRET`) en de
  ORS-sleutel moeten server-side blijven.

## Branch-strategie

Per **Epic/Fase** een eigen branch; per **feature** een subbranch daarbinnen.
Lokale user-test in de feature-subbranch; voor een **integratietest** merge je de
subbranch naar de Epic/Fase-branch; pas als de hele Epic/Fase voldoende getest is,
merge je naar `main` → productie.

```
feature-subbranch  --push/PR-->  CI (GitHub Actions)
        │  (merge, groen)
        ▼
epic/fase-branch   --push/PR-->  CI (integratietest)
        │  (PR naar main, groen + Epic/Fase getest)
        ▼
      main          --push------>  Coolify build + deploy op de VPS
```

CI (`.github/workflows/ci.yml`) draait op **elke push behalve `main`** en op **elke
PR** (dus zowel feature→epic als epic→main). `main` deployt Coolify; draai daar geen
CI op.

## Coolify-configuratie (eenmalig)

1. **New Resource → Application → van je GitHub-repo** (via de GitHub-App/bron in Coolify).
2. **Branch:** `main`. Zet "Auto Deploy" aan.
3. **Build Pack:** `Dockerfile` (staat in de repo-root).
4. **Port:** `3000` (de container luistert daarop; `PORT` is ook instelbaar).
5. **Domain:** `https://strava-overview.valor-ecosystem.nl`. Coolify regelt HTTPS via Let's Encrypt.
6. **Health check path:** `/healthz`.
7. **Persistent Storage (volume):** mount een volume op `/data`
   (bewaart de JSON-caches én de sessies over redeploys heen).
8. **Environment variables** (zie hieronder) — als **secrets** in Coolify, niet in de repo.

### Environment variables (in Coolify)

> **Belangrijk — allemaal runtime-only.** Vink bij elke variabele **"Available at
> Buildtime" UIT**. De app leest ze pas als hij draait, nooit tijdens `pnpm build`.
> Zou `NODE_ENV=production` at buildtime staan, dan slaat de install de
> devDependencies (Vite/TypeScript) over en faalt de build.

| Variabele | Waarde | Toelichting |
|-----------|--------|-------------|
| `STRAVA_CLIENT_ID` | *(jouw id)* | Strava API |
| `STRAVA_CLIENT_SECRET` | *(jouw secret)* | Strava API — **nooit in de repo** |
| `REDIRECT_URI` | `https://strava-overview.valor-ecosystem.nl/redirect` | OAuth-callback op je domein |
| `ORS_API_KEY` | *(jouw sleutel)* | OpenRouteService (routeplanner) |
| `DATA_DIR` | `/data` | Schrijfbare map voor caches + sessies (= het volume) |

**`NODE_ENV` hoef je niet te zetten** — de `Dockerfile` zet die zelf op
`production` in de runtime-stage (en juist níét tijdens de build). Zet je 'm tóch,
dan runtime-only. `PORT` staat op 3000 in het image en kan Coolify injecteren.

### Strava API-instellingen

Zet in je Strava API-app de **Authorization Callback Domain** op
`strava-overview.valor-ecosystem.nl`, zodat de OAuth-redirect werkt.

## Wat er in de repo al deploy-klaar is

- `Dockerfile` + `.dockerignore` (multi-stage build; kleine runtime-image).
- `PORT`, `REDIRECT_URI`, `DATA_DIR` en `NODE_ENV` uit environment.
- `trust proxy` + `secure` cookie in productie (achter Traefik).
- `GET /healthz` health check.
- GitHub Actions CI (`.github/workflows/ci.yml`).

## Bekende beperkingen (op de backlog, Fase 6)

- **Sessies + caches op het `/data`-volume** overleven redeploys (je blijft dus
  ingelogd na een deploy), maar zijn niet gedeeld over **meerdere instances**.
  Voor schalen/serverless (P6.5) verhuizen ze naar een gedeelde DB/KV.
- De sessie-store is een JSON-bestand op het volume — prima voor één/enkele
  gebruikers; een echte DB (SQLite/Redis) is een latere upgrade.

## Lokaal testen van de productiebuild

```bash
docker build -t strava-overzicht .
docker run --rm -p 3000:3000 \
  -e NODE_ENV=production -e DATA_DIR=/data \
  -e STRAVA_CLIENT_ID=... -e STRAVA_CLIENT_SECRET=... \
  -e REDIRECT_URI=http://localhost:3000/redirect -e ORS_API_KEY=... \
  -v "$(pwd)/.data:/data" \
  strava-overzicht
```
