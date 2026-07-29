# 🧱 Technisch ontwerp — Strava Map Insight App

Dit document beschrijft het technisch ontwerp per fase uit `docs/backlog.md` (Deel A). Het is bedoeld als leidraad voor implementatie: architectuurkeuzes, datamodellen, API-contracten en algoritmen. Details kunnen tijdens uitvoering worden bijgesteld; wijzigingen worden hier bijgehouden.

## Leidende principes

1. **Correctheid vóór features.** Geo-berekeningen en auth eerst goed, dan pas nieuwe capabilities erop stapelen.
2. **Adapters om externe afhankelijkheden.** Routing-engines en opslag achter een interface, zodat we van hosted → self-hosted kunnen wisselen zonder de rest te herschrijven.
3. **Gedeelde broncode voor gedeelde wiskunde.** Tile-berekening bestaat één keer, gebruikt door frontend én backend.
4. **De planner is online-first.** Offline-PWA-plumbing dient het bekijken van historie, niet het plannen — vandaar dat het als laatste komt.

---

## Fase 0 — Fundament & correctheid

**Doel:** goedkope, hoog-risico-verlagende fixes zonder framework-migratie. Volledig binnen de huidige vanilla/Express-opzet.

### P0.1 — Privacy-lek dichten
- `strava_activities.json` (±3,6 MB, GPS-tracks) en `frequent_points.json` (bevat thuiscoördinaten) staan gecommit, terwijl ze in `.gitignore` staan (toegevoegd vóór de ignore-regel).
- **Actie:** `git rm --cached strava_activities.json frequent_points.json` — bestanden blijven lokaal (runtime-cache), verlaten de index.
- **Restrisico:** de git-*history* bevat de data nog. Advies in commit/PR: aparte history-scrub met `git filter-repo`/BFG (destructief, herschrijft history) — bewust níét unilateraal uitgevoerd.
- **Verificatie:** `git ls-files` toont beide bestanden niet meer; `git status` toont ze niet als untracked (want gitignored).

### P0.2 — `geoDistance`-bug
- `server/utils/activityProcessing.js`: `const Δλ = (latlng2[1] - latlng2[1]) * Math.PI / 180;` → altijd 0, lengtegraad valt weg uit Haversine. Afstanden kloppen alleen bij pure noord-zuidverplaatsing.
- **Fix:** `latlng2[1] - latlng1[1]`.
- **Impact:** raakt `identifyFrequentPoints` (via afgeleide detectie), `markHomeBasedCircularActivities`, `markCommuteActivities`, `chainActivities`. Na de fix veranderen categor-labels; dat is gewenst (ze waren fout).
- **Verificatie:** unit-test met bekende afstand (bv. twee punten op ~gelijke breedtegraad, alleen lengteverschil) → verwachte meters binnen tolerantie.

### P0.3 — Dubbele `DOMContentLoaded` / dubbele kaartinit
- `public/script.js` heeft twee `DOMContentLoaded`-handlers (regels ~31 en ~111) die beide `L.map(...)` aanroepen, plus geneste `if (!map)`.
- **Fix:** samenvoegen tot één handler: map één keer initialiseren, token lezen, en bij aanwezige token activiteiten/profiel/statistieken laden + stats-controls koppelen.

### P0.4 — Token uit de URL
- Nu: server redirect naar `/?token=X`; token blijft in adresbalk, history, referer.
- **Fix (Fase 0, low-risk):** bij laden, als `token` in URL staat → in `sessionStorage` zetten en `history.replaceState` gebruiken om hem uit de URL te strippen; daarna token uit `sessionStorage` lezen. API-calls blijven token als query meesturen (server ongewijzigd).
- **Niet in Fase 0:** httpOnly-cookie + server-side sessie. Dat hoort bij P0.5/P2.4.

### P0.5 / P2.4 — Refresh-token flow  `uitgevoerd (in Fase 2)`
- Strava access tokens verlopen ~6 uur. Nu geen refresh → opnieuw inloggen.
- **Uitgevoerd:** `server/services/session.js` — in-memory sessiestore (keyed op een
  opaque `sid` in een httpOnly-cookie) met `access_token`/`refresh_token`/`expires_at`
  en een pure `isExpired(expiresAt, now, buffer)`-helper. `server/services/strava.js`
  kreeg `exchangeCodeForToken`, `refreshAccessToken` en `fetchAthlete`. In `server.js`
  verwerkt `/redirect` de code → sessie → cookie (geen token in de URL). Een
  `requireAuth`-middleware ververst het access-token bij (bijna) verlopen en zet
  `req.accessToken`; alle data-endpoints staan erachter. Nieuwe endpoints
  `GET /api/me` (auth-state + atleet) en `POST /api/logout`.
- **Frontend:** `useMe()` gate't de UI (login-scherm bij 401), API-calls sturen geen
  token meer mee (cookie via same-origin fetch), en logout flipt de state
  deterministisch via `setQueryData(['me'], {authenticated:false})`.
- **Aandachtspunt:** cookie staat op `secure:false` voor http-dev; zet `secure:true`
  achter HTTPS. Sessiestore is in-memory (reset bij herstart → re-login); vervang
  door SQLite/Redis bij behoefte aan duurzaamheid of meerdere instances.

### P0.6 — Test-harnas
- **Vitest** toevoegen; eerste tests voor `aggregation.js` (week/maand/jaar-grouping, rolling average) en `activityProcessing.js` (`geoDistance`, `roundCoords`).
- `package.json`: `"test": "vitest run"`.

---

## Fase 1 — Gedeelde tile-module + bezochte-set server-side

**Doel:** tile-wiskunde ontdubbelen en de bezochte-tegelset server-side beschikbaar maken (basis voor de planner).

### Datamodel
- Tegel-key: `"z/x/y"` (of `"x,y"` bij vaste zoom). Squadrats = **z14**, squadratinhos = **z17**.
- Bezochte set: `Set<string>` van tegel-keys, afgeleid uit alle activity-polylines.

> **Implementatienoot (uitgevoerd):** de gedeelde module staat als UMD-bestand op
> `public/shared/tiles.js` i.p.v. `server/utils/tiles.js`, zodat één bron zonder
> bundler zowel door de browser (`window.TileUtils`) als door Node (`require`) wordt
> gebruikt. Bij de Vite-migratie (Fase 2) verhuist dit naar `src/shared/`.
> Daarnaast bleek het activiteiten-cachepad in `services/strava.js` naar `server/`
> te wijzen i.p.v. de projectroot (waar de andere caches staan); hersteld.

### Module `public/shared/tiles.js` (was: `server/utils/tiles.js`)
```
lngLatToTile(lat, lng, z) -> {x, y}
tileToBounds(x, y, z)     -> {north, south, east, west}
tileCenter(x, y, z)       -> {lat, lng}
polylineToTiles(latlngs, z) -> Set<string>     // dedup per activiteit
visitedTiles(activities, z) -> Set<string>     // union over alle activiteiten
```
Herbruikbaar in de frontend (bundelen in Fase 2; tot die tijd desnoods gedupliceerd of via een klein `/public/shared/tiles.js`).

### API
`GET /api/tiles?zoom=14`
```json
{ "zoom": 14, "tiles": ["8402,5379", "8402,5380", "..."] }
```
- Gecached met `node-cache`; invalidatie bij nieuwe activiteiten (zelfde trigger als `/activities`).

### Frontend
- Heatmap (`renderHeatmap`) blijft dynamische zoom gebruiken voor de warmte-weergave, maar de **planner** gebruikt vaste z14 via `/api/tiles`.

---

## Fase 2 — Modern frontend-fundament + installeerbaarheid

**Doel:** het fundament dat de planner-UI nodig heeft.

> **Implementatienoot (uitgevoerd):** de client staat onder `client/` (Vite root),
> bouwt naar `dist/` en wordt door Express statisch geserveerd met een SPA-fallback
> (`app.get('*')`). Dev: `pnpm dev` (Vite, proxyt API-routes naar Express op :3000)
> naast `pnpm dev:server`. De gedeelde UMD tile-module wordt door Rollup gebundeld
> via `build.commonjsOptions.include`. De map-lagen (`MapLayers.tsx`) blijven
> imperatief (Leaflet layerGroups + `L.control.layers`) binnen een react-leaflet
> `MapContainer`, om performant te blijven bij duizenden polylines. Chart.js via
> `react-chartjs-2` met expliciete component-registratie. Refresh-token flow (P2.4)
> is nog niet gedaan.

### Stack
- **Vite + React + TypeScript.** `public/script.js` opsplitsen in componenten:
  - `MapView` (Leaflet-wrapper), `HeatmapLayer`, `TileLayer` (bezochte/niet-bezochte), `Filters`, `StatsDashboard`, `Planner`, `ActivityPopup`.
- **State/data:** TanStack Query voor server-state (`/activities`, `/api/stats/*`, `/api/tiles`, `/api/plan`); lokale UI-state in React.
- **Types:** `Activity`, `TileKey`, `StatsResponse`, `PlanRequest`, `PlanResponse` in `src/types/`.

### PWA-installeerbaarheid (goedkoop, hier meenemen)
- `manifest.webmanifest`: `name`, `short_name`, icons 192/512 + maskable, `display: standalone`, `theme_color: #FC4C02`, `background_color`.
- Nog géén service worker (dat is Fase 5) — enkel installeerbaarheid + metadata.

### Auth
- Refresh-token flow afronden (P0.5/P2.4): httpOnly-cookie-sessie; token nooit meer in URL of query.

### UX
- Mobile-first: filters/stats in een bottom-sheet, kaart full-screen. Dark mode via `prefers-color-scheme` + donkere kaart-tiles (bv. CARTO dark).

---

## Fase 3 — Squadrats-routeplanner (MVP)

**Doel:** binnen een afstandsbudget vanaf een startpunt een route plannen die zoveel mogelijk niet-aangetikte z14-tegels pakt, per modus.

### Probleemdefinitie
Dit is het **Orienteering Problem** (prize-collecting TSP met afstandsbudget): maximaliseer verzamelde beloningen (= niet-aangetikte tegels) onder een reisafstandslimiet. NP-hard → heuristiek. Drie deelproblemen strikt gescheiden:
1. **Welke tegels tellen** — complement van bezochte set.
2. **Wat is bereikbaar per modus** — echt wegennetwerk nodig (niet hemelsbreed).
3. **Volgorde** — de optimalisatie zelf.

### Routing-adapter `server/services/routing/`
Pluggable engine-laag: één engine-onafhankelijke facade (`index.js`) plus per-engine
adapters (`ors.js`, `valhalla.js`). Interface:
```
getIsochrone({lat, lng}, rangeMeters, mode) -> [lng,lat][] (ring)
getMatrix(points[], mode)                   -> number[][] (afstanden in m, null = onbereikbaar)
getRoute(orderedPoints[], mode, opts)       -> { distanceMeters, geometry(GeoJSON), engine }
```
- **Engine-keuze** via `ROUTING_ENGINE` (`auto`/`valhalla`/`ors`). `auto` kiest
  Valhalla als `VALHALLA_URL` gezet is, anders ORS. De niet-primaire, geconfigureerde
  engine is automatische **fallback** bij transport-/serverfouten; echte routing-antwoorden
  (punt-niet-gevonden e.d.) worden getoond, niet gemaskeerd.
- **Valhalla (primair, self-hosted):** per-request *costing* voor veiligheid — fiets
  (`use_roads` laag → fietspaden boven autowegen, `bicycle_type` Road/Hybrid/Mountain,
  `avoid_bad_surfaces`) en (berg)wandelen (`max_hiking_difficulty` = SAC-schaal). Native
  `/route`, `/sources_to_targets`, `/isochrone`; geometrie als polyline6.
- **ORS (fallback, hosted):** gratis API-key. Modes → profielen `foot-walking`,
  `foot-hiking`, `cycling-regular`/`cycling-road`/`cycling-mountain`.
- **Config:** `.env` (`ROUTING_ENGINE`, `VALHALLA_URL`, `ORS_API_KEY`). Nieuwe engine
  inpluggen = nieuw adapter-module met dezelfde vorm toevoegen aan `ENGINES` in `index.js`.
- Elke modus behalve zwemmen wordt ondersteund; zwemmen heeft geen routeerbaar netwerk.

### Algoritme (MVP — greedy)
1. **Bereik afbakenen:** isochroon vanaf start met `range = maxKm` (enkele reis) of `maxKm/2` (round-trip). Alternatief/fallback: bounding-box straal.
2. **Kandidaattegels:** niet-aangetikte z14-tegels waarvan het centrum binnen de isochroon ligt.
3. **Routeerpunt per tegel:** tegelcentrum, gesnapt op dichtstbijzijnde routeerbare node (via engine). Tegels zonder node → onbereikbaar, uitsluiten (Fase 4 verfijnt).
4. **Matrix:** paarsgewijze afstanden (start + kandidaten) via `getMatrix`.
5. **Greedy selectie:** begin bij start; kies telkens de dichtstbijzijnde nog-niet-bezochte kandidaat waarvoor geldt: `afgelegd + naar_kandidaat + (round-trip? terug_naar_start : 0) ≤ maxKm`. Herhaal tot niets meer past.
6. **Snappen:** gekozen bezoekvolgorde door `getRoute` → definitieve on-road polyline + exacte afstand.
7. **Respons** met route, statistiek en niet-gehaalde/onbereikbare tegels.

### API-contract
`POST /api/plan`
```json
{
  "start": { "lat": 52.09, "lng": 5.12 },
  "maxKm": 40,
  "mode": "cycling-regular",
  "tripType": "round"          // "round" | "one-way"
  // optioneel voor point-to-point: "end": { "lat": ..., "lng": ... }
}
```
Response:
```json
{
  "route": { "geometry": { "type": "LineString", "coordinates": [[lng,lat], ...] }, "distanceMeters": 39120 },
  "newTiles": ["8402,5379", "..."],
  "stats": { "distanceKm": 39.1, "newTileCount": 11, "unreachableTileCount": 2 },
  "warnings": ["2 tegels onbereikbaar per fiets", "budget te klein voor tegel X"]
}
```

### tripType-semantiek
- `round`: start = eind, gesloten tour, budget = `maxKm`.
- `one-way`: open pad vanaf start; ofwel naar opgegeven `end` (point-to-point), ofwel "eindig waar dan ook, maximaliseer tegels" (bruikbaar bij terugkomst per OV).

### Frontend (`Planner`-component)
- Startpunt via klik op kaart; velden modus, max km, round-trip/enkel (+ optioneel eindpunt).
- Niet-aangetikte tegels als overlay (hergebruik tile-rendering, geïnverteerd, z14).
- Geplande route tekenen + statistiekpaneel ("39,1 km · 11 nieuwe squadrats · 2 onbereikbaar").
- **GPX-export** van `route.geometry` (essentieel: plannen in app, rijden op Garmin/Wahoo).

### Modus-validatie
- `foot-*` en `cycling-*` ondersteund. **Zwemmen: niet ondersteund** — geen routeerbaar waternetwerk; UI blokkeert de keuze met uitleg.

---

## Fase 4 — Planner v2 (kwaliteit & schaal)

- **P4.1 Echte optimalisatie:** Google OR-Tools als kleine **Python-microservice** (`planner-svc/`) — routing solver met afstands-*dimension* als harde limiet en knoop-*disjunctions* met drop-penalty ⇒ "pak zoveel mogelijk knopen binnen budget". Alternatief zuiver in JS: GRASP of genetische heuristiek. Node roept de service aan achter dezelfde `/api/plan`.
- **P4.2 Zelf-gehoste routing:** BRouter (superieure fietsprofielen) / OSRM / Valhalla achter de bestaande adapter; geen rate-limits, offline inzetbaar.
- **P4.3 Squadratinhos (z17):** optioneel fijnmaziger doel; zelfde algoritme, andere zoom + veel meer tegels (performance-aandacht).
- **P4.4 Onbereikbaar-detectie:** tegels zonder routeerbare node of volledig water expliciet markeren; modus-validatie hard maken.
- **P4.5 Doelfunctie "max square":** i.p.v. som van losse tegels de groei van het grootste aaneengesloten blok maximaliseren (Squadrats-"max square"); vergt aangepaste beloningsfunctie (aaneengesloten tegels wegen zwaarder).
- **P4.6 Web Worker:** zware clientberekeningen (frequent points, chaining, tegel-diff) offloaden zodat de UI niet blokkeert bij 4000+ activiteiten.

---

## Fase 5 — Volledige PWA offline-laag

- **P5.1 Service worker (Workbox):** app-shell cache-first; kaart-tiles stale-while-revalidate met cap (bv. max 500 tiles); `/activities`- en `/api/tiles`-respons cachen.
- **P5.2 IndexedDB:** activiteiten lokaal (via `idb`); "laatst gesynct"-indicator; kaart/historie volledig offline bruikbaar. De planner blijft online (routing-API).
- **P5.3 Background Sync:** nieuwe activiteiten ophalen zodra weer online.
- **P5.4 Web Share API:** deel kaart/statistiek/geplande route.
- **P5.5 Push-notificaties:** "Vandaag X jaar geleden", jubilea (1000e km, 100e activiteit) — sluit aan op EPIC 6.

---

## Aannames & open punten

- **Squadrats-zoomniveaus** (z14 squadrats, z17 squadratinhos) en de slippy-map-tile-indeling zijn gebaseerd op algemene kennis van de game; te verifiëren tegen squadrats.com wanneer bereikbaar.
- **Bezochte tegels** worden gereconstrueerd uit Strava-historie; kan afwijken van de officiële Squadrats-telling voor activiteiten die niet op Strava staan.
- **Routing-provider** voor de MVP is OpenRouteService o.b.v. gratis tier; bij intensief gebruik of offline-eisen migreren naar self-hosted (Fase 4).
- **Point-to-point vs. "eindig waar dan ook"** bij one-way: beide gewenst? Te bevestigen tijdens Fase 3.
