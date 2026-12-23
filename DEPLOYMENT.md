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
| `ROUTING_ENGINE` | `auto` | `auto`/`valhalla`/`ors` — engine-keuze (zie [Routing-engine](#routing-engine-valhalla--ors)) |
| `VALHALLA_URL` | `http://valhalla:8002` | Self-hosted Valhalla (leeg = uit) |
| `ROUTE_EXCLUDE_PERIMETER_M` / `ROUTE_EXCLUDE_VERTICES` | *(niet zetten)* | Budget voor "drukste wegen vermijden" (standaard 10000 m / 100 hoekpunten, gelijk aan Valhalla's eigen limiet). Alleen verhogen als je Valhalla's limiet ook verhoogt (zie [Drukste wegen](#drukste-wegen-vermijden-optioneel-ruimer)) |
| `ORS_API_KEY` | *(jouw sleutel)* | OpenRouteService — cloud-fallback (routing, hoogteprofiel, zoeken) |
| `GEOCODER` | `auto` | `auto`/`photon`/`ors` — zoekbalk-engine (zie [Zoekbalk](#zoekbalk-geocoding-photon--ors)) |
| `PHOTON_URL` | `http://photon:2322` | Self-hosted Photon (leeg = ORS-geocoding) |
| `DATA_DIR` | `/data` | Schrijfbare map voor caches + sessies (= het volume) |
| `DETAIL_SYNC` | *(niet zetten)* | `off` zet het achtergrond-ophalen van gedetailleerde GPS-lijnen (nauwkeurige tegels) uit |
| `STRAVA_WEBHOOK` | *(niet zetten)* | `off` zet de Strava-webhook uit (zie [Strava-webhook](#strava-webhook-nieuwe-ritten-automatisch)) |
| `WIND` | *(niet zetten)* | `off` zet meewind in de planner uit. De windverwachting komt van Open-Meteo (geen sleutel nodig; de server moet `api.open-meteo.com` kunnen bereiken) |

**`NODE_ENV` hoef je niet te zetten** — de `Dockerfile` zet die zelf op
`production` in de runtime-stage (en juist níét tijdens de build). Zet je 'm tóch,
dan runtime-only. `PORT` staat op 3000 in het image en kan Coolify injecteren.

### Strava API-instellingen

Zet in je Strava API-app de **Authorization Callback Domain** op
`strava-overview.valor-ecosystem.nl`, zodat de OAuth-redirect werkt.

## Strava-webhook (nieuwe ritten automatisch)

Strava meldt nieuwe, gewijzigde en verwijderde activiteiten aan de app via
`POST /webhooks/strava`, zodat ze binnenkomen zonder dat je de app opent.

**Je hoeft niets in te stellen.** Bij het opstarten kijkt de app bij Strava of er
een webhook-abonnement voor `https://<domein van REDIRECT_URI>/webhooks/strava`
bestaat en maakt het aan als dat niet zo is. De verify-token wordt afgeleid van
`STRAVA_CLIENT_SECRET`. In de Coolify-log staat na een deploy één regel:

- `Strava webhook subscription: created 123456` of `... exists 123456` → werkt;
- `... other url` → de Strava-app heeft al een abonnement op een ander adres
  (Strava staat er één per app toe); de app laat dat staan;
- `... no public url` → `REDIRECT_URI` is geen https-adres (lokaal), dus geen webhook.

Een event is alleen een seintje: de app haalt de activiteit altijd zelf op bij
Strava met het token van de eigenaar. Een vervalst event kan dus niets toevoegen of
weggooien. Optioneel: `STRAVA_WEBHOOK_CALLBACK_URL` (ander adres) en
`STRAVA_WEBHOOK_VERIFY_TOKEN` (eigen token).

## Routing-engine (Valhalla / ORS)

De routeplanner draait op een **pluggable engine-laag** (`server/services/routing/`):
één interface, meerdere engines. Je kiest via `ROUTING_ENGINE`:

| Waarde | Gedrag |
|--------|--------|
| `auto` (default) | Valhalla als `VALHALLA_URL` gezet is, anders ORS |
| `valhalla` | Valhalla primair, ORS als fallback (indien geconfigureerd) |
| `ors` | ORS primair, Valhalla als fallback (indien geconfigureerd) |

Is de **primaire** engine onbereikbaar (netwerk/5xx), dan valt de planner
automatisch terug op de andere geconfigureerde engine. Een échte routing-uitkomst
(punt niet op een weg, geen route, te lang) wordt wél gewoon getoond — daar helpt
terugvallen niet.

**Waarom Valhalla?** De per-request *costing* stuurt elke modus naar veilige
infrastructuur: voor de (race)fiets kiest hij fietspaden boven autowegen en stuurt
hij de fiets nooit over wegen waar die niet mag komen; voor (berg)wandelen mag hij
echte bergpaden gebruiken via de SAC-schaal (`max_hiking_difficulty`). Dit lost het
praktijkprobleem op waarbij een route over autowegen ging terwijl er een fietspad
naast lag.

### Valhalla als aparte Coolify-resource

Valhalla draait als **eigen container**, los van de app. In de repo staat
[`docker-compose.valhalla.yml`](./docker-compose.valhalla.yml).

1. **New Resource → Docker Compose** in Coolify, wijs naar `docker-compose.valhalla.yml`.
2. **`tile_urls`** (environment): één of meer OSM-PBF-URL's (spatie-gescheiden) van
   [Geofabrik](https://download.geofabrik.de). Standaard Nederland; voeg voor
   bergwandelen de bergregio's toe die je echt loopt (bv. een Alpenregio-extract).
3. **Eerste boot** downloadt de extracts en bouwt de tiles (kan lang duren, kost
   schijf + RAM naar rato van het gebied). De tiles blijven in het volume
   `valhalla_tiles`; latere boots zijn snel. Extracts gewijzigd? Zet `force_rebuild`
   één keer op `True` en daarna terug.
4. **Stabiele verbinding app ↔ Valhalla** (zie hieronder). Zet `VALHALLA_URL=http://valhalla:8002`.
5. **Health check:** de Valhalla-image bevat géén `curl`/`wget`, dus een HTTP-check
   faalt met "not found" → Coolify markeert de container unhealthy terwijl hij prima
   draait. De compose gebruikt daarom een **bash-poortcheck** (`/dev/tcp`) i.p.v. een
   HTTP-client. Draai je een oudere versie van deze compose met een `wget`-check, dan
   is dát je "health check is failing"; pull de nieuwste compose en herdeploy.

#### Stabiele hostnaam (app ↔ Valhalla)

De container-naam die Coolify genereert heeft een willekeurig suffix dat **per deploy
verandert** — gebruik die nooit als adres. Stabiel is de **compose-servicenaam**
`valhalla`, die als netwerk-alias wordt geregistreerd.

`docker-compose.valhalla.yml` sluit de service zelf al aan op Coolify's gedeelde
`coolify`-netwerk met de vaste alias `valhalla`:

```yaml
    networks:
      default: {}
      coolify: { aliases: [valhalla] }
networks:
  coolify: { external: true }
```

Je hoeft dus **geen "Connect To Predefined Network"-schakelaar** te zoeken (die staat
in jouw Coolify-versie mogelijk ergens anders of heet anders) — de compose regelt de
Valhalla-kant. De **app** zit al op het `coolify`-netwerk omdat Traefik hem daar
bereikt. Zet op de app enkel `VALHALLA_URL=http://valhalla:8002`.

**Verifiëren** vanuit de **terminal van de app-container** (in Coolify):

```bash
getent hosts valhalla              # geeft een IP → naam resolvet
# de image heeft geen curl; test met bash:
bash -c 'echo -e "GET /status HTTP/1.0\r\n\r\n" >/dev/tcp/valhalla/8002; cat <&0' 2>/dev/null || \
  timeout 3 bash -c '</dev/tcp/valhalla/8002' && echo 'poort open'
```

Resolvet `valhalla` **niet** (geen IP, `EAI_AGAIN`), dan zitten app en Valhalla niet
op hetzelfde netwerk. Zet in dat geval op de Valhalla-resource een **Custom Container
Name = `valhalla`** (het "je verliest rolling updates"-nadeel is voor een tile-server
prima) en herdeploy; of, als het netwerk-gedoe blijft, draai app + Valhalla in **één**
compose-resource (dan is servicenaam-DNS gegarandeerd). Vraag me om dat combi-compose.

Werkt het, dan verdwijnen de `[routing] engine 'valhalla' failed … falling back to
'ors'`-regels bij de volgende rit en loopt routing echt via Valhalla.

Lokaal proberen:

```bash
docker compose -f docker-compose.valhalla.yml up      # eerste keer: even geduld
# app ernaartoe wijzen:
docker run --rm -p 3000:3000 --network host \
  -e VALHALLA_URL=http://127.0.0.1:8002 -e ROUTING_ENGINE=auto \
  ... (overige env zoals hieronder) strava-overzicht
```

Wil je alleen ORS blijven gebruiken: laat `VALHALLA_URL` leeg (of `ROUTING_ENGINE=ors`).

### Drukste wegen vermijden (optioneel ruimer)

Met **Ongereden wegen** aan probeert de planner ook een variant waarin je meest
gereden stukjes (z17-tegels) verboden terrein zijn (`exclude_polygons`). Valhalla
staat standaard maar 10 km omtrek en 100 hoekpunten aan zulke vlakken per aanvraag
toe; dat dekt je ~10–25 drukste stukken. Werkt prima zonder iets te doen. Wil je dat
de planner meer van je vaste wegen mijdt:

1. Coolify → Valhalla-resource → **Terminal**, en plak:
   ```bash
   sed -i 's/"max_exclude_polygons_length": *[0-9]*/"max_exclude_polygons_length": 100000/; s/"max_exclude_polygons_vertices": *[0-9]*/"max_exclude_polygons_vertices": 1000/' /custom_files/valhalla.json && grep max_exclude /custom_files/valhalla.json
   ```
   Je ziet de twee regels met 100000 en 1000.
2. Valhalla-resource → **Restart**.
3. App → **Environment Variables**: `ROUTE_EXCLUDE_PERIMETER_M=100000` en
   `ROUTE_EXCLUDE_VERTICES=1000`, daarna **Redeploy**.

Zet je stap 3 zonder stap 1, dan weigert Valhalla die variant en valt hij gewoon af.

## Zoekbalk-geocoding (Photon / ORS)

De zoekbalk in de planner (`GET /api/geocode`) volgt hetzelfde patroon als de
routing: met `GEOCODER=auto` gebruikt hij Photon als `PHOTON_URL` gezet is, anders
ORS-geocoding met de bestaande `ORS_API_KEY`. Valt Photon uit, dan neemt ORS het
over. Zonder beide geeft de zoekbalk een nette melding en werkt kaartklikken gewoon.

ORS-geocoding is gratis tot ~1000 zoekopdrachten per dag; de server cachet
zoektermen 10 minuten en de client wacht 300 ms na het typen.

### Photon als aparte Coolify-resource

1. Nieuwe resource → **Docker Compose** → plak `docker-compose.photon.yml` uit deze repo.
2. Laat `REGION=netherlands` staan. **Zonder `REGION` downloadt de image de hele
   wereld** (~60 GB gecomprimeerd); de schijfruimte-check faalt dan en de container
   stopt direct (status *Exited*). `COUNTRY_CODE` uit oudere voorbeelden doet niets meer.
3. Het volume moet op `/photon/data` staan (oudere voorbeelden: `/photon/photon_data`).
4. Zet **Connect To Predefined Network** aan, op deze resource én op de app.
5. **Deploy**. De eerste start downloadt en pakt de NL-index uit; reken op 10–30 minuten.
   Status *Running (healthy)* = klaar.
6. Zet op de app `PHOTON_URL=http://photon:2322` en redeploy de app.

**Staat hij op *Exited*?** Open de Photon-resource → tab **Logs** (bovenin, naast
*Configuration*) en kijk naar de laatste regels. Veelvoorkomend:

| In de log | Oorzaak | Oplossing |
|-----------|---------|-----------|
| iets over *space* / *disk* | geen `REGION` → wereld-index | `REGION=netherlands` en opnieuw deployen |
| `Killed` / `OutOfMemory` | te weinig RAM | `JAVA_PARAMS=-Xmx1g` toevoegen, of de VPS meer geheugen geven |
| *permission* / *not writable* | oud volume met verkeerde eigenaar | volume verwijderen (Storages) en opnieuw deployen |
| *download failed* / *checksum* | mirror tijdelijk weg | later opnieuw deployen |

Testen vanaf de VPS: `curl 'http://localhost:2322/api?q=utrecht&limit=1'`.

## PWA (installeerbaar & offline)

De client is een **installeerbare PWA** (`vite-plugin-pwa`/Workbox). De build
genereert `dist/sw.js`, `dist/manifest.webmanifest` en de iconen; Express serveert
die als statische bestanden (staan vóór de SPA-fallback, dus `/sw.js` en het
manifest worden correct geserveerd).

- **Installeerbaar** onder HTTPS: de browser toont "Installeer app" (of gebruik de
  install-knop in de app-bar). Vereist dus het domein met Let's Encrypt uit Fase 6 —
  op `http://localhost` werkt de install-prompt beperkt.
- **App-shell** wordt geprecached; **basemap-tiles** (OSM + CARTO) worden
  stale-while-revalidate gecachet (max 500 tiles / 30 dagen), zodat eerder bekeken
  gebieden offline zichtbaar blijven.
- **Data offline:** de TanStack-Query-cache (activiteiten, atleet, tegels, stats)
  wordt in **IndexedDB** bewaard. De app opent direct met de laatst gesynchroniseerde
  data; de app-bar toont "Gesynct … geleden" of "Offline". De **planner** heeft de
  routing-engine nodig en werkt alleen online.
- **Updates:** de service worker staat op `autoUpdate` — een nieuwe deploy activeert
  zichzelf en ververst open tabs. Geen actie nodig.

> Bouw je lokaal en test je de PWA, doe dat op de **productiebuild** (`pnpm build`
> + de server), niet op `vite dev`: de service worker is in dev bewust uit.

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
- **Sessies, opgeslagen routes en activiteiten staan in SQLite**: `/data/app.db`
  (met `app.db-wal` en `app.db-shm` ernaast; kopieer bij een reservekopie alle
  drie). Bij de eerste start zet de app `sessions.json` en `routes.json`
  eenmalig over, en per atleet bij het eerste gebruik
  `/data/athletes/<athlete-id>/activities.json` en `sync.json`. Die bestanden
  blijven als reserve staan en worden daarna niet meer gebruikt.
- `frequent_points.json` en `chained_journeys.json` (afgeleide caches) staan nog
  als bestand in `/data/athletes/<athlete-id>/`.
- Het oude gedeelde `strava_activities.json` wordt alleen nog gelezen voor een
  atleet zonder eigen cache. Het mag samen met `frequent_points.json` en
  `chained_journeys.json` in de root van het volume weg.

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
