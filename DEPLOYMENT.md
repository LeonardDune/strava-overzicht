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

```
feature/* , dev , test   --push-->  GitHub Actions CI (geen deploy)
        │  (PR, groen)
        ▼
      main                --push-->  Coolify build + deploy op VPS
```

## Coolify-configuratie (eenmalig)

1. **New Resource → Application → van je GitHub-repo** (via de GitHub-App/bron in Coolify).
2. **Branch:** `main`. Zet "Auto Deploy" aan.
3. **Build Pack:** `Dockerfile` (staat in de repo-root).
4. **Port:** `3000` (de container luistert daarop; `PORT` is ook instelbaar).
5. **Domain:** je (sub)domein, bv. `https://strava.jouwdomein.nl`. Coolify regelt
   HTTPS via Let's Encrypt.
6. **Health check path:** `/healthz`.
7. **Persistent Storage (volume):** mount een volume op `/data`
   (bewaart de JSON-caches over redeploys heen).
8. **Environment variables** (zie hieronder) — als **secrets** in Coolify, niet in de repo.

### Environment variables (in Coolify)

| Variabele | Waarde | Toelichting |
|-----------|--------|-------------|
| `NODE_ENV` | `production` | Zet o.a. de secure-cookie en `trust proxy` aan |
| `STRAVA_CLIENT_ID` | *(jouw id)* | Strava API |
| `STRAVA_CLIENT_SECRET` | *(jouw secret)* | Strava API — **nooit in de repo** |
| `REDIRECT_URI` | `https://strava.jouwdomein.nl/redirect` | OAuth-callback op je domein |
| `ORS_API_KEY` | *(jouw sleutel)* | OpenRouteService (routeplanner) |
| `DATA_DIR` | `/data` | Schrijfbare map voor de caches (= het volume) |
| `PORT` | `3000` | Optioneel; Coolify kan dit ook injecteren |

### Strava API-instellingen

Zet in je Strava API-app de **Authorization Callback Domain** op je domein
(bijv. `strava.jouwdomein.nl`), zodat de OAuth-redirect werkt.

## Wat er in de repo al deploy-klaar is

- `Dockerfile` + `.dockerignore` (multi-stage build; kleine runtime-image).
- `PORT`, `REDIRECT_URI`, `DATA_DIR` en `NODE_ENV` uit environment.
- `trust proxy` + `secure` cookie in productie (achter Traefik).
- `GET /healthz` health check.
- GitHub Actions CI (`.github/workflows/ci.yml`).

## Bekende beperkingen (op de backlog, Fase 6)

- **Sessies zijn in-memory** → na een redeploy moet je opnieuw inloggen. Prima voor
  nu; een persistente sessiestore (SQLite/Redis) staat als P6.3 gepland.
- **Caches op een volume** overleven redeploys, maar niet meerdere instances.
  Voor schalen/serverless (P6.4) verhuizen ze naar een DB/KV.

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
