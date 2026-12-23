# 🗂️ Backlog & Roadmap — Strava Map Insight App

> Dit document is de centrale backlog. Het bestaat uit twee delen:
> - **Deel A — Roadmap**: de fasering richting een moderne PWA, inclusief de Squadrats-routeplanner. Dit is de leidende volgorde van ontwikkeling.
> - **Deel B — Feature-backlog per epic**: de gedetailleerde epics/user stories/features met status. Dit is de "voorraadkast" waaruit fases gevuld worden.
>
> Statuslegenda: ✅ klaar · 🟡 deels · ❌ nog niet · 🔴 blokkerend/bug

---

## 1. Context

Veel sporters gebruiken Strava om hun activiteiten te loggen, maar missen een geografisch overzicht en betekenisvolle context:

- Meerdaagse routes (bv. het Pieterpad) worden als losse activiteiten weergegeven, zonder narratieve samenhang.
- Gebruikers hebben geen inzicht in waar ze al zijn geweest of welke gebieden nog onontdekt zijn.
- De standaardvisualisatie van Strava is beperkt, zonder interactie of personalisatie.
- Tegel-spellen zoals **Squadrats** (zoomniveau-14-tegels) en **VeloViewer** motiveren om nieuwe gebieden te ontdekken, maar bieden geen routeplanning naar nog niet-aangetikte tegels.

## 2. Projectidee

Een (uiteindelijk installeerbare PWA-)webapp die:

- Alle Strava-activiteiten van een gebruiker ophaalt via de API.
- Deze weergeeft op een interactieve kaart met filters, heatmap en statistieken.
- Meerdaagse routes detecteert op basis van geografische opeenvolging.
- Een tile-based overlay toont van waar en hoe vaak de gebruiker geweest is.
- **Routes plant richting nog niet-aangetikte squadrats**, binnen een afstandsbudget en per verplaatsingsmodus.

## 3. Huidige technische basis (as-is)

| Component        | Nu                                   | Doel                                  |
|------------------|--------------------------------------|---------------------------------------|
| Backend          | Node.js + Express (`server.js`)      | Idem, uitgebreid met planner-service  |
| Frontend         | Vanilla JS/HTML/CSS (`public/`)      | Vite + React + TypeScript             |
| Kaart            | Leaflet.js (CDN)                     | Leaflet (evt. deck.gl bij >5k tracks) |
| Grafieken        | Chart.js (CDN)                       | Chart.js via bundler                  |
| Auth             | Strava OAuth2 (token in URL)         | OAuth2 + refresh-flow, token niet in URL |
| Opslag           | JSON-bestanden + `node-cache`        | IndexedDB (client) / SQLite (server)  |
| Tilesysteem      | Custom slippy-map grid (dynamisch z) | Gedeelde module, z14 (squadrats)/z17  |
| Routing          | —                                    | Pluggable engine-laag: Valhalla (self-hosted) + ORS-fallback |
| PWA              | —                                    | Manifest + service worker + offline   |

---

# DEEL A — ROADMAP (twee sporen)

Fase 0–3.5 vormden een afhankelijkheidsketen (correctheid → tile-module → React-fundament → planner) en zijn **af**. Wat resteert valt uiteen in **twee parallelle sporen** die onafhankelijk van elkaar opgepakt kunnen worden — de nummering impliceert géén strikte volgorde meer:

- **🏗 Infrastructuur-spoor** — de app écht bruikbaar maken: hosten (Fase 6) en installeerbaar/offline (Fase 5). Deze horen bij elkaar: een PWA is pas volwaardig bruikbaar (installeren op je telefoon, delen naar apps) ónder HTTPS-hosting.
- **✨ Feature-spoor** — de app slimmer/rijker maken: betere routes (Fase 4), planner-reststappen (EPIC 12 C/D), opgeslagen routes (EPIC 13), delen (EPIC 14), analyse-uitbreidingen (EPIC 6–10).

De sporen zijn technisch onafhankelijk; kies op waarde.

---

## 🎯 Strategische koers & roadmap

> Volledige onderbouwing: [`strategie.md`](./strategie.md) + het strategie-artifact.

**Niche:** de **doelgerichte ontdekkingsplanner** — niet een kaart van je verleden
(Squadrats/VeloViewer) en niet een generieke planner (Komoot/Strava), maar het vak
ertussen: `historie → doel (nieuwe tegels · max square · ongereden wegen) → veilige
route op ±5% streefafstand → rijden → grid werkt bij`. Verdedigbaar omdat het volledige
historie + Valhalla-costing + lus-planner tegelijk vereist — die hebben we al alle drie.

**Roadmap (op volgorde van waarde; leun in de wig, doe net genoeg table-stakes):**

1. **⭐ Ongereden wegen (signatuur)** → EPIC 16 / stap D. Bezoek-heatmap als
   Valhalla-edgegewichten: routes die wegen kiezen die je zelden/nooit reed. *In uitvoering.*
2. **Ride-vibe-presets** (Rustig · Natuur · Vlot) → EPIC 16. Costing-modifier op elk doel.
3. **Table-stakes: zoekbalk/geocoding + hoogteprofiel** → EPIC 17. De grootste
   "voelt-pro"-sprong; nu kun je punten alléén op de kaart tikken. *In uitvoering op
   `epic/planner-ux`.*
4. **Exploratie-scorebord** (cherry-pick EPIC 6): unieke tegels/maand, % regio verkend,
   ontdekking↔herhaling, max-square-historie.
5. **Later:** regio-schoonvegen, grensverkenner, meerdaagse ontdekkingstocht, narratief/push.

**UI- en functionaliteitsvoorstel (18-12-2026)** → EPIC 19–25. De fixes uit dat voorstel
(0.1–0.6), zoekbalk/hoogteprofiel, SQLite en nauwkeurige tegels zijn af. Volgorde voor de rest:
1. EPIC 19 dialogen + opslaan met één tik, en EPIC 21 scorebord (= roadmap-stap 4).
2. EPIC 20 indeling (Verkennen/Plannen) en EPIC 22 filters/lijst.
3. EPIC 24 webhooks en presets.
4. EPIC 23 kaartlaag (MapLibre, eerst een spike) en EPIC 25 merk/techniek.

**Bewust NIET (anti-samenraapsel):** EPIC 7 (segmenten — Strava-terrein) en EPIC 8
(fitness/trainingsbelasting — intervals.icu/TrainingPeaks-terrein). Die verwateren de niche.

**Openstaande schuld:** de ±5%-**afstand-first planner** (binaire zoektocht op
loop-anchors) is gebouwd maar zit nog niet in `main` (orphan op
`feat/planner-loop-quality`); wordt geconsolideerd bij stap 1.

---

## Afgerond fundament (Fase 0–3.5)  `status: klaar`

### FASE 0 — Fundament & correctheid  `status: klaar`
Goedkoop, hoge waarde, blokkeerde al het andere. Geen framework-migratie nodig.

- ✅ **P0.1** Privacy-lek dichten: `strava_activities.json` en `frequent_points.json` (bevat thuiscoördinaten) uit git-tracking halen; adviseren over history-scrub. *Bestanden staan niet meer in git en in `.gitignore`; data staat nu per atleet onder `DATA_DIR`.*
- ✅ **P0.2** Bug in `geoDistance` (`server/utils/activityProcessing.js`): lengtegraad-term viel weg (`latlng2[1] - latlng2[1]`), nu `latlng2[1] - latlng1[1]`. Afgedekt door `test/geo.test.js`.
- ✅ **P0.3** Dubbele `DOMContentLoaded`-handler en dubbele kaartinitialisatie in `public/script.js` samenvoegen. *Vervallen: `public/script.js` is vervangen door de React-client (`client/`).*
- ✅ **P0.4** Access token uit de URL halen, zodat hij niet in history/logs/referer belandt. *Opgelost met server-side sessies en een httpOnly-cookie; de token komt niet meer in de browser.*
- ✅ **P0.5** Refresh-token flow (logde de app na ~6 uur uit). *De auth-middleware ververst de token automatisch (`refreshAccessToken` in `server/services/strava.js`).*
- ✅ **P0.6** Minimale test-harnas (Vitest) rond `aggregation.js` en `activityProcessing.js`. *Staat in `test/`, draait in CI.*

### FASE 1 — Gedeelde tile-module + bezochte-set server-side  `status: klaar`
Nodig voor de planner én ruimt de heatmap op.

- ✅ **P1.1** Tile-wiskunde naar gedeelde UMD-module `public/shared/tiles.js` (werkt in Node én browser, één bron).
- ✅ **P1.2** Server-side berekening van de bezochte tegelset uit de historie, gecached (`node-cache`, invalidatie bij nieuwe activiteiten).
- ✅ **P1.3** Endpoint `GET /api/tiles?zoom=14` (ook z17); geverifieerd: 5507 squadrats / 42618 squadratinhos uit 1382 activiteiten.
- ✅ **P1.4** Frontend heatmap gebruikt nu de gedeelde module i.p.v. eigen kopie.
- ✅ **P1.5** Bug: activiteiten-cachepad wees naar `server/` i.p.v. projectroot (andere caches staan daar wél); hersteld zodat caching en `/api/tiles` de bestaande data zien.

### FASE 2 — Modern frontend-fundament + installeerbaarheid  `status: klaar`
Naar voren gehaald omdat de planner-UI erom vraagt.

- ✅ **P2.1** Vite + React + TypeScript; `script.js` opgesplitst in componenten (`MapView`/`MapLayers`, `Filters`, `StatsDashboard`, `Header`, `Planner`-placeholder). Backend blijft Express; build naar `dist/`, door Express geserveerd met SPA-fallback.
- ✅ **P2.2** Data-laag met TanStack Query; typed API-client (`api/client.ts`, `hooks.ts`, `types.ts`).
- ✅ **P2.3** Web App Manifest + icoon + themekleur `#FC4C02` → installeerbaar. (SVG-icoon; multi-res PNG's zijn nog een polish-item.)
- ✅ **P2.4** Refresh-token flow (P0.5): httpOnly-cookie-sessie op de backend, auto-refresh van het Strava-access-token bij verlopen, token volledig weg uit URL én query. Endpoints (`/activities`, `/athlete`, `/api/stats`, `/api/tiles`) achter `requireAuth`; nieuwe `GET /api/me` en `POST /api/logout`. Frontend gate't op `/api/me` met login/logout.
- ✅ **P2.5** Map-first app shell (glassmorphism): full-screen kaart, zwevende glass top-bar, zijpaneel op desktop / bottom-sheet op mobiel met tabs (Filters/Statistieken/Planner). Laag-toggles verhuisd naar het paneel (custom, i.p.v. Leaflet's default control), lucide-iconen, chips, thema-toggle (licht/donker, onthouden) + system-default, PWA-install-knop (`beforeinstallprompt`), safe-area insets.

**Geverifieerd (Fase 2):** build + typecheck schoon; volledige stack geserveerd door Express (SPA, manifest, icon, `/api/tiles`=5507); ingelogde view in Chromium gerenderd met gemockte API — kaart, layer control, route-polylines, heatmap, chart en profiel renderen zonder app-errors.

### FASE 3 — Squadrats-routeplanner (MVP)  `status: klaar`  → zie EPIC 11
De kernnieuwe capability. Zie Deel B, EPIC 11 voor detail.

- ✅ **P3.1** Niet-aangetikte-tegels-overlay (complement van bezochte set op z14, in de viewport, vanaf zoom 11).
- ✅ **P3.2** Routing-adapter met OpenRouteService (`getIsochrone`/`getMatrix`/`getRoute`), modusprofielen; nette 503 als `ORS_API_KEY` ontbreekt.
- ✅ **P3.3** Greedy orienteering-heuristiek binnen afstandsbudget (rondrit & enkele reis), pure & unit-getest.
- ✅ **P3.4** Planner-UI: startpunt via kaartklik, modus, afstand-slider, rondrit/enkel; route + statistiek + waarschuwingen tonen.
- ✅ **P3.5** GPX-export van de geplande route.

**Geverifieerd (Fase 3):** pure planner-logica unit-getest (greedy, tegel-enumeratie, point-in-polygon); handler-guards (validatie + 503 zonder ORS) getest; planner-UI in Chromium met gemockte API (startpunt, plannen, route tekenen, stats, GPX-knop, 503-melding) zonder pageerrors. De echte ORS-calls vereisen jouw `ORS_API_KEY` en zijn lokaal te testen.

### FASE 3.5 — Komoot-achtige waypoint-planner  `status: A+B klaar · C/D → Feature-spoor`  → zie EPIC 12
Interactieve planner: punten plaatsen, herordenen, route ertussen, met squadrats als optioneel doel.

- ✅ **P3.5a (Stap A)** Waypoint-UI: begin/eind/tussenpunten plaatsen (kaartklik), sleepbare markers, herordenen/verwijderen; route door de punten; rondrit- en squadrats-doel-toggle; GPX.
- ✅ **P3.5b (Stap B)** Squadrats-aware: niet-aangetikte tegels in een corridor (≤700 m) langs de route invlechten tot een streefafstand; werkelijk aangedane nieuwe tegels geteld uit de route-geometrie.
- ❌ **P3.5c (Stap C)** Rondrit met gevarieerde terugweg *(→ Feature-spoor / Fase 4)*.
- ❌ **P3.5d (Stap D)** "Langs nieuwe wegen" o.b.v. bezoekfrequentie; vereist zelf-gehoste routing-engine *(→ Feature-spoor / Fase 4)*.

---

## 🏗 Infrastructuur-spoor
De app van localhost af en installeerbaar maken. Fase 6 en 5 horen bij elkaar: een PWA is pas volwaardig bruikbaar onder HTTPS-hosting.

### FASE 6 — Deployment & hosting (van localhost af)  `status: in uitvoering`  → zie EPIC 15
Doelplatform: **VPS met Coolify**; CI via GitHub Actions; deploy op push naar `main`. Zie `DEPLOYMENT.md`. Een PWA vervangt de frontend, niet de backend: OAuth (met `STRAVA_CLIENT_SECRET`) en de ORS-sleutel blijven server-side.

- 🚧 **P6.1** Backend deploy-klaar: multi-stage `Dockerfile` + `.dockerignore`; `PORT`/`REDIRECT_URI`/`DATA_DIR`/`NODE_ENV` uit environment; `GET /healthz`. **Resteert (gebruiker):** Coolify-app koppelen (repo, branch `main`, volume op `/data`, env).
- 🚧 **P6.2** HTTPS-gereed: `trust proxy` + `secure` cookie in productie (code klaar). **Resteert (gebruiker):** domein + `REDIRECT_URI` en Strava callback-domein instellen.
- 🚧 **P6.3** CI/CD: GitHub Actions (`.github/workflows/ci.yml`) draait typecheck+test+build op branches/PR's; Coolify deployt op push naar `main`. **Resteert (gebruiker):** Coolify auto-deploy activeren.
- ✅ **P6.4** Persistente sessies: bestand-gebaseerde store (`sessions.json`) op het `/data`-volume met atomische flush — je blijft ingelogd na een redeploy. Caches liggen ook op het volume.
- ✅ **P6.6** Activiteitendata per atleet: de activiteitencache, de afgeleide caches (tegels, max square, stats) en `frequent_points`/`chained_journeys` stonden in één gedeeld bestand resp. op vaste cache-sleutels, waardoor een tweede gebruiker de historie van de eerste zag of ermee vermengde. Nu staat alles onder `DATA_DIR/athletes/<athlete-id>/`, en `requireAuth` levert `req.athleteId`. Het oude gedeelde bestand wordt eenmalig per atleet gemigreerd (alleen activiteiten met het eigen `athlete.id`); gelijktijdige requests bij die migratie schrijven elk naar een eigen tempbestand, en ook een atleet zonder activiteiten krijgt een eigen (leeg) bestand. *(fix/activity-data, PR #59)*
- 🟡 **P6.5** Gedeelde store (SQLite/Redis/KV) voor meerdere instances / echt serverless (Express-routes → functions). Grotere refactor. *SQLite (`/data/app.db`, `better-sqlite3`, WAL) in `epic/opslag-sqlite`: sessies en opgeslagen routes (feat/sqlite-sessies-routes), activiteiten en sync-stand (feat/sqlite-activiteiten). Nog open: meerdere instances/serverless. Fix fix/docker-build-sqlite: build-stage installeert python3/make/g++ voor de native module (deploys faalden sinds PR 72); CI bouwt nu ook de Docker-image.*

### FASE 5 — Installeerbaar & offline (PWA-laag)  `status: kern gereed`
Dient vooral het bekijken van kaart/historie; de planner blijft online.

- ✅ **P5.1** Service worker via `vite-plugin-pwa`/Workbox: app-shell geprecached, basemap-tiles (OSM + CARTO) stale-while-revalidate met cap (500 tiles / 30 dagen). Manifest + PNG/maskable-iconen → installeerbaar.
- ✅ **P5.2** Query-cache (activiteiten, atleet, tegels, stats) persistent in IndexedDB; "laatst gesynct"-/offline-indicator in de app-bar; kaart en historie offline bruikbaar.
- ✅ **P5.6** *Fix:* nieuwe versies kwamen niet aan. De nieuwe service worker bleef in "wachten" hangen zolang er een tabblad van de app openstond (geen `skipWaiting`/`clientsClaim`), dus de oude, gecachete bundel bleef draaien na elke deploy (o.a. PR #73 leek daardoor niet live). Nu neemt een nieuwe versie direct over en herlaadt de pagina zichzelf; bij terugkeer naar de app wordt op updates gecontroleerd. *(fix/pwa-update, PR #84)*
- ✅ **P5.7** *Fix:* na snel opeenvolgende deploys stond de app zonder opmaak (kaarttegels los over een witte pagina). Een oude `index.html` vroeg een stylesheet met een oude hash op; de server gaf daarvoor `index.html` terug in plaats van een 404, waardoor de browser geen CSS had. Nu: ontbrekende `/assets/*` geeft 404, `index.html` en `sw.js` krijgen `Cache-Control: no-cache`, gehashte assets worden lang gecachet. *(fix/ontbrekende-assets)*
- ❌ **P5.3** Background Sync voor nieuwe activiteiten.
- ✅ **P5.4** Web Share API (deel route via `navigator.share` met GPX → EPIC 14).
- ❌ **P5.5** Push-notificaties (sluit aan op EPIC 6: "X jaar geleden", jubilea).

---

## ✨ Feature-spoor
De app slimmer en rijker maken. Technisch onafhankelijk van het infra-spoor.

### FASE 4 — Planner v2 (kwaliteit & schaal)  `status: gepland`  → zie EPIC 11/12
- 🟡 **P4.1 — NIEUW PLANNER-HART (heading-lus), heuristiek-stapel geschrapt.** Na de praktijk-GPX (110 km → **135 km**, ~8 spurs) en de A/B-probe (heading verlaagt de scherpe ommekeren aantoonbaar) is het hele hart herschreven rond één begrijpelijke methode; alle oude heuristieken zijn **verwijderd** (zie doorgehaalde sub-items hieronder).
  - **Kern:** de lus wordt gevormd door een paar controlepunten, en elk **tussenpunt** krijgt zijn reisrichting mee (`heading` = peiling naar het volgende punt) + `type:through`, zodat de router er niet kan omkeren — dáár zit de anti-spur-garantie (zoals GraphHopper `round_trip`), in de router i.p.v. in nabewerking.
  - **Rondrit vanaf één plek** (begin ≈ eind): een **cirkel**-lus, verschoven zodat het startpunt eróp ligt (geen spaken), georiënteerd naar de meest ongereden **én berijdbare** richting (bearing-scan mét `locate`, zodat 'ie de zee/onbereikbaar gebied mijdt).
  - **Rondrit/enkele reis door meerdere punten:** de route gaat door **alle** door de gebruiker geplaatste punten; te kort → elke leg krijgt een gladde halve-sinus-**boog** aan één reis-relatieve kant (bij een rondrit buigen heen- en terugleg zo naar tegenoverliggende kanten → echte lus), kant gekozen op ongereden + berijdbaar.
  - **Afstand:** één monotone 1-D sweep (cirkelstraal resp. boog-grootte) met bisectie tot ±5%. Geen warrige multi-branch meer → geen 135/169 km-missers.
  - **Verwijderd uit de code:** `dropBacktrackAnchors`, `loopAnchors`, `bowPoints`, `ringLoopPoints`-arc-fallback-gebruik, `resamplePolyline`, `polylineOverlapFraction`, out-and-back + `exclude_locations`, en de ongebruikte oude helpers (`greedyTour`/`tilesInBounds`/…). Utils bevat nu alleen nog de lus-geometrie. Nieuwe pure helpers `bearingBetween`/`headingsAlong` (+ unit-tests). Integratietest bewaakt afstand (±5%), lus-sluiting, dát de geplaatste punten bezocht worden, zee-mijding en de gekozen tak. *(feat/planner-heading-loop)*
  - ⏳ **Nog te bevestigen:** echte Valhalla is vanuit CI onbereikbaar, dus dit is tegen een mock geverifieerd; een praktijk-GPX na deploy moet bevestigen dat de spurs nu écht weg zijn.
  - ✅ **Eerste geslaagde praktijkrit:** 110 km → **104,9 km** (binnen ±5%), sluit netjes, gladde lus zonder kam — een enorme sprong t.o.v. de 135 km-spur-rit. Restpunt: op een lánge leg stonden maar 3 boogpunten (~6 km uit elkaar) → af en toe een knik waar de router ertussen zelf een weg tekent (bv. Delft–De Lier). **Fix:** aantal boogpunten schaalt nu met de leglengte (~1 per 4 km, max 6), zodat lange legs een fijnmazige, gladde boog krijgen. *(fix/planner-smoother-bows)*
  - ✅ **Gladste kandidaat kiezen i.p.v. alleen de dichtste-bij-afstand:** tweede praktijkrit (109,3 km, blokkige knik weg) had nog een lasso (Oostgaag) en een uitstap richting Stormpolder (Krimpen a/d IJssel) — een boogpunt dat in de rivierdelta belandde en de router over een brug heen-en-weer stuurde. De afstand-sweep koos tot nu toe puur op afstand. Nu meet 'ie van elke kandidaat óók de spikigheid (`countSharpReversals`) en kiest, onder alle die binnen ±5% vallen, de **gladste** — zonder extra routing-calls (die kandidaten worden toch al gereden). *(fix/planner-smoothest-candidate)*
  - ✅ **Meerdere tussenpunten (het echte zwakke geval):** praktijkrit met begin+eind+3 tussenpunten in de Betuwe gaf **141 km** (streef 110) met spurs bij elk punt. Twee fouten: (1) de lus door de punten werd **zonder heading** gereden → bij elk tussenpunt mocht de router omkeren = uitstulping; (2) was die (gespurde, dus lange) basisroute al > streefafstand, dan werd 'ie **rauw teruggegeven** i.p.v. eerst de spurs eruit te halen. Nu wordt élke kandidaat (ook de krapste lus door je punten) via `routeVia` **mét heading + through op de tussenpunten** gereden — de route gáát door elk punt in de lusrichting en kan er niet heen-en-weer. De afstand-sweep werkt vanaf die krappe lus omhoog; is de krapste lus door je punten al langer dan de streefafstand, dan komt 'ie mét een duidelijke uitleg terug (kan niet korter dan je eigen punten). Regressietest: rondrit door 3 tussenpunten bezoekt ze allemaal, sluit, en haalt de streefafstand. *(fix/planner-through-waypoints)*
  - ✅ **Kale lus door je punten als kandidaat (de bogen wáren de kam-bron):** praktijkrit door 3 tussenpunten in de Betuwe gaf 123,6 km met ~20 out-and-back-uitstulpingen, en meldde die 124 km onterecht als "kortste lus". Kernfout: de sweep zette **altijd** bogen in de lus (elke ~4 km), en in een fijnmazig poldergrid tekent de router daar een kam tússen — die bogen wáren de spur-bron. En de kale lus (alleen jóuw punten, ver uit elkaar, `through` = geen omkeren) werd **nooit** geëvalueerd, terwijl die juist glad is (zoals de losse-start-cirkel). Nu wordt de kale lus altijd als kandidaat meegenomen (seed `bulge=0`); de gladheids-selectie kiest 'm zodra 'ie binnen ±5% valt. Alleen als de kale lus écht langer is dan de streefafstand komt de "kan niet korter"-melding — dan klopt 'ie ook. *(fix/planner-bare-loop-candidate)*
  - ✅ **Boogpunten naar de weg snappen (442-fout + kam opgelost) — dankzij de GPX-diagnose:** de `<desc>` van een verse rit toonde het eindelijk zwart-op-wit: `baseKm: 90.9` (de kale lus door de punten is 91 km, ver ónder de 110 — de gebruiker had gelijk dat de punten géén 123 km forceren), en `lastRouteErr: code 442 "No path could be found"`. Oorzaak: ik plaatste boogpunten puur geometrisch, zónder te checken of ze op een weg liggen; in dit waterrijke gebied vielen ze in het water → Valhalla weigerde de aanvraag (442) → alleen een te-korte en een te-lange variant bleven over, en de bogen die wél lukten maakten de kam. Fix: elk boogpunt wordt nu eerst naar de dichtstbijzijnde echte weg **gesnapt** (`locate`, net als de cirkel-aanpak); punten die nergens snappen (water) worden weggegooid. Plus **minder maar beter geplaatste** boogpunten (~1 per 6 km, max 4) zodat de router er natuurlijke wegen tussen vindt i.p.v. een kam. En de misleidende "kortste lus is 123 km"-melding is gefixt: die baseert nu op de **kale** lus-afstand. *(fix/planner-snap-bow-points)*
  - 🟡 **Afstandsregeling in waterrijk gebied (bulge-plafond adaptief):** ná het snappen waren de 442-fouten weg en de spurs gehalveerd (16→7), maar een rit bleef op **124 km** hangen (streef 110, kale lus 88) mét een nieuwe fout **154 "Path distance exceeds 500000 m"**: mijn bulge-plafond stond op `target/2` (55 km opzij), waardoor diepe bogen naar verre wegen snapten en absurde routes (>500 km) probeerden → die vielen weg, en tussen de kale 88 km en de eerste geldige boog-variant zat een gat rond 110. Fix: fijner laag-uiteinde (`bMin` 400 m) en een **plafond dat meeschaalt met wat er bíj moet** (`1,3 × (streef − kale lus)`, geklemd 4–35 km) i.p.v. met de streefafstand — geen 154-blowups meer en een kandidaat dicht bij 110. Boog-dichtheid weer wat hoger (nu de punten gesnapt zijn maakt dat geen kam). *(fix/planner-distance-granularity)*
  - 🟡 **Vorm laten meewegen in de keuze (combs telden niet mee):** de gebruiker wees combs aan (rechthoek-lussen bij De Steendert/Ommeren, een naald bij de N835) terwijl ik "alleen nog de afstand" claimde. Twee fouten: (1) mijn ruwheidsmaat telde alléén scherpe ommekeren (>120°), dus **rechthoekige combs met 90°-hoeken werden niet gezien**; (2) als geen enkele variant binnen ±5% viel, koos ik botweg de dichtst-bij-afstand — dus een comby 123 km i.p.v. de gladde kale 88 km-lus. Fix: nieuwe maat **`detourCount`** die "uitstulping-blobs" telt (de route komt na een korte omweg weer dicht bij zichzelf — vangt zowel naalden als rechthoek-combs), en de sweep kiest nu op een **gecombineerde score van afstand én vorm** (elke blob ≈ 2% afstand-straf). Een gladde lus wint zo van een comby lus die toevallig dichter bij de streef ligt; zijn de bogen écht glad, dan winnen ze alsnog (zelf-regulerend). `detourCount` staat ook in de GPX-diagnose. *(fix/planner-shape-aware-selection)*
  - 🔍 **Diagnostiek in de GPX:** de planner stuurt nu (opt-in) een `debug`-blok mee (welke tak, streef vs. behaald, reversals, laatste routing-fout), en de client bakt dat in de gedownloade GPX (`<desc>`). Zo draagt elke praktijk-GPX voortaan zijn eigen diagnose — geen blind tunen meer. *(fix/planner-bare-loop-candidate)*
  - 🩹 **Robuustheid (na eerste praktijktest → generieke 502):** een rondrit met een kust-eindpunt gaf "Routeplanning mislukt". Oorzaak: `routeVia` gooide een niet-`point-not-found` engine-fout dóór → 502. Nu vangt `routeVia` **elke** fout op (retry zonder heading → anders skip), zodat de sweep verder gaat en de aanvraag nooit crasht; lukt geen enkele lus, dan komt de **basisroute door je punten + een duidelijke waarschuwing** terug (geen 502). De probe reproduceert nu ook de echte planner-lus (`&lat2=..&lng2=..`) en geeft de **ruwe Valhalla-fout** terug, zodat de exacte oorzaak zichtbaar is i.p.v. een opake 502. *(fix/planner-route-robustness)*
  - 🟡 **Diagnose-tak (blind tunen stoppen):** `heading`/`heading_tolerance`/`type:through` in de Valhalla-adapter, een **A/B-probe** `GET /api/plan/probe` en een opt-in `debug`-blok in `/api/plan` (welke tak liep, streef vs. behaald, overshoot%, reversals). *(chore/routing-heading-probe)*
- 🗑️ **P4.1 (oude heuristiek-stapel — VERVANGEN door het heading-hart hierboven).** *Historie:* squadrats-omwegen per leg aan één kant (gladde boog i.p.v. zig-zag-"kam"). De onderstaande sub-fixes waren allemaal pogingen om spurs met nabewerking te bestrijden; ze zijn nu **overbodig** en uit de code verwijderd.
  - ✅ *Fix (spurs/"uitstulpingen") — anchors:* omweg-anchors die de route een zijstraat in en meteen weer terug stuurden worden weggefilterd (`dropBacktrackAnchors`: laat per leg alleen bochten < ~100° staan), en de zijwaartse snap-sprong is verkleind (500 m → 300 m). *(fix/planner-detour-spurs)*
  - ✅ *Fix (spurs) — op de gereden route:* de anchor-filter ziet alleen de anchor-lijn, niet de spurs die de router zelf tekent. Nu wordt van élke kandidaat-lus de **spikigheid** op de werkelijke geometrie gemeten (`countSharpReversals`: scherpe ommekeer > ~120° op ~120 m-schaal); onder de kandidaten die de streefafstand halen kiest de planner de gladste. *(fix/planner-loop-spurs)*
  - ✅ *Fix (spurs) — kernoorzaak, snap-verstrooiing:* de omweg-punten werden bij het snappen tot ~300 m opzij naar losse ongereden zijstraatjes getrokken → een kam van uitstulpingen. Nu wordt het dichtstbijzijnde wegpunt op de gladde omweg-lijn gekozen; een ongereden tegel wint alleen binnen 150 m ("op de route"). *(fix/planner-smooth-loop)*
  - ✅ **Optie 1 — RING-LUS voor rondritten (structureel):** bewezen (via een echte GPX: 63 km, ~12 ommekeren van 170–180°) dat het aan de méthode ligt — de route door veel omweg-punten dwingen. Nieuwe aanpak voor **rondritten**: een paar punten op een boog rond het zwaartepunt van je punten, gericht op het meest ongereden gebied (`bestArcBearing`), gereden als een lus. Weinig punten, ver uit elkaar, op doorgaande wegen → elke leg is een natuurlijke route, geen kam *by construction*. Integratietests bewaken nu afstand (±5%), ongereden (avgVisitFreq<2), verse tegels én **gladheid** (`countSharpReversals ≤ 3`). *(feat/planner-ring-loop)*
  - ✅ **Spurs kernoplossing — OUT-AND-BACK met een andere terugweg (primair voor rondritten):** de resterende ring-spurs kwamen doordat er nóg meerdere via-punten in de lus zaten; een kortste pad dat exact door elk via-punt moet, keert om zodra een punt "achter" ligt. De definitieve aanpak heeft daarom **geen tussenliggende via-punten**: rijd van start naar één ver keerpunt en terug langs een **andere** weg. De heenweg wordt als weg-om-te-mijden meegegeven (`exclude_locations` in Valhalla), zodat de terugweg een echte lus vormt i.p.v. een retrace. Geen via-punt → geen enkele leg kan omkeren, *spurvrij by construction*. Het keerpunt wordt op de meest ongereden richting gemikt (`bestArcBearing`) en de afstand wordt gesweept + met bisectie verfijnd op het keerpunt. Een degeneratie-check (`polylineOverlapFraction`) verwerpt een terugweg die tóch de heenweg overlapt; de ring-lus blijft als **fallback** wanneer een ver geplaatst punt de streefafstand out-and-back onhaalbaar maakt (bv. doodlopend schiereiland). Nieuwe helpers `resamplePolyline`/`polylineOverlapFraction`; `getRoute` ondersteunt nu `excludeLocations`. Geverifieerd tegen een mock die `exclude_locations` simuleert (echte Valhalla is vanuit CI niet bereikbaar) — praktijk-GPX na deploy nog te bevestigen. *(feat/planner-out-and-back)*
  - ✅ **Enkele reis: gladde BOOG** (was nog de oude kam). Per leg een paar punten op een halve-sinus-boog naar de meest ongereden kant (`bowPoints`), gesnapt op de dichtstbijzijnde weg, gesweept op de bulge voor de afstand. Weinig punten → geen kam. Integratietest bewaakt afstand + gladheid. *(feat/planner-oneway-bow)*
  - ✅ **Ring-snap verbeterd:** ring-punten snappen nu naar de weg **dichtst bij het ideale punt** (i.p.v. de eerste die snapt), zodat ze op de gladde boog blijven en niet ~400 m opzij springen (een bron van de resterende ring-spurs uit de praktijk-GPX). *(feat/planner-oneway-bow)*
- ✅ **P4.2** Zelf-gehoste routing (**Valhalla**, ORS als fallback) achter een pluggable engine-laag (`server/services/routing/`). Veiligheids-costing: fiets kiest fietspaden boven autowegen; (berg)wandelen mag echte bergpaden (SAC-schaal). Nog te doen: basis voor "langs nieuwe wegen" (Stap D) met heatmap-gewichten.
- ✅ **P4.3** Gevarieerde rondrit-terugweg (Stap C): heen- en terugleg krijgen tegels aan tegenoverliggende kanten, dus de terugweg volgt niet meer dezelfde weg maar sluit de lus.
- 🗑️ **P4.4** Onbereikbaar-detectie — **grotendeels vervallen**: de planner routet niet meer naar losse tegel-punten (anchors + snap i.p.v. tegel-waypoints), dus water-/wegloze tegels vormen geen routeprobleem meer. Alleen de overlay toont ze nog als "te pakken" — kleine polish, niet urgent.
- ✅ **P4.5** "Max square" als doelfunctie: server berekent je grootste aaneengesloten KxK-vierkant + de tegels om naar (K+1) te groeien (`/api/maxsquare`); planner toont het (omkadering + amber tegels) en plant met één knop een rondrit via die tegels. Clustergroei blijft een variant.
  - ✅ *Fix (spurs bij "vergroten"):* de benodigde tegels werden in pure nearest-neighbour-volgorde als waypoints aangereden → zig-zag/heen-en-weer = uitstulpingen. Nu geordend met NN **+ 2-opt** (`client/src/lib/tour.ts`), wat de kruisingen en out-and-backs eruit haalt. *(fix/grow-square-tour-order)*
  - ✅ *Verbetering (je punten meenemen):* "vergroten" gooide je geplaatste punten weg. Nu blijven ze het skelet — met ≥2 punten blijven begin/eind staan en worden de tegels ertússen geweven (cheapest-insertion, `weaveTiles`); met 1 punt is dat je start. *(fix/grow-square-honor-points)*
  - ✅ *UX (geïntegreerd):* de aparte "Plan route om te vergroten"-knop onder Verfijn is weg; **Max square** is nu een Doel-chip naast Rondrit/Ongereden/Squadrats. Staat 'ie aan, dan doet de gewone "Plan route"-knop de vergroting. *(feat/grow-square-chip)*
- ❌ **P4.6** Zware berekeningen (frequent points, chaining, tegels) naar een Web Worker.

**Verdere features** (detail in Deel B): opgeslagen routes (EPIC 13), delen/export (EPIC 14), en analyse/segmenten/fitness (EPIC 6–10).

---

# DEEL B — FEATURE-BACKLOG PER EPIC

Dit is de gedetailleerde voorraad. Fases in Deel A trekken hieruit. Bestaande epics behouden hun status.

### 🔱 EPIC 1 — Authenticatie & API-koppeling
**US-1.1 — Inloggen via Strava**
- ✅ F1.1.1 — OAuth2 flow met Strava
- ✅ F1.1.2 — Opslaan van access/refresh tokens + auto-refresh bij verlopen (→ P2.4)
- ✅ F1.1.3 — Ophalen van atleetprofiel en tonen in UI
- ✅ F1.1.4 — Token niet langer via URL/query; httpOnly-cookie-sessie (→ P0.4/P2.4)
- ✅ F1.1.5 — Uitloggen (`POST /api/logout`)

### 🗺 EPIC 2 — Activiteiten op kaart
**US-2.1 — Basiskaart met activiteiten**
- ✅ F2.1.1 — Ophalen activiteiten via `/athlete/activities` (paginatie + caching)
- ✅ F2.1.2 — Converteren naar Leaflet-formaat
- ✅ F2.1.3 — Visualisatie op Leaflet-kaart (incl. pop-ups)
  - ✅ *Fix (pop-ups):* de activiteitnaam ging ongefilterd de popup-HTML in (escaping toegevoegd), de iconen kwamen van een Font Awesome-CDN (de enige externe CSS, offline weg) en de labels waren half Engels. Nu Nederlandse labels zonder icon-font, tijden boven 24 uur kloppen (meerdaagse tochten), en een link "Bekijk op Strava". *(fix/activity-popup)*
- ✅ F2.1.4 — Kleurcodering per type activiteit
- ✅ F2.1.5 — Wijzigingen en verwijderingen op Strava komen door: naast de incrementele sync (alleen nieuwer dan de nieuwste activiteit) draait dagelijks, of op verzoek via `/activities?full=1`, een volledige hersync die de cache vervangt. De stats-cache wordt nu ook geleegd bij nieuwe data, en bij een Strava-storing of rate-limit serveert de app de laatste cache. *(fix/activity-data)*
- ✅ F2.1.6 — **Leesbare kaart**: de ondergrond was onder de overlays nauwelijks te zien (heatmap standaard aan met 50% dekking in schermvullende blokken, elke rit dubbel getekend door laag "Routes (per type)" plus de categorielagen, lijnen volledig dekkend). Nu: heatmap en "Routes (per type)" standaard uit (de categorielagen tonen samen al elke rit), routelijnen 60% dekkend, max-square-doeltegels 30%. *(fix/kaart-leesbaarheid, PR #73)*

### 🧩 EPIC 3 — Meerdaagse routes
**US-3.1 — Groepering van meerdaagse etappes**
- ✅ F3.1.1 — Geografische chaining (A.end ≈ B.start ≤ 500 m)
- ✅ F3.1.2 — Tijdsperiode negeren
- ✅ F3.1.3 — Visuele groepering (kleur/label)
- ✅ F3.1.4 — Uitsluiten van "vanuit huis"-routes via clustering
- ✅ F3.1.5 — Unieke ID's per traject
- ✅ F3.1.6 — Afhankelijk van correcte `geoDistance` (→ P0.2, opgelost)
- ✅ F3.1.7 — **Woon-werkritdetectie hersteld.** Het tijdvenster (werkdag, 05–10 of 16–20 uur) las `start_date` in de tijdzone van de server (UTC in de container), waardoor ritten in Nederland een tot twee uur verschoven en ritten rond de randen verkeerd vielen. Nu telt de lokale starttijd (`start_date_local`, anders `start_date` + `utc_offset`). Daarnaast: een rit die op Strava als woon-werk is gemarkeerd (`commute`) telt altijd mee; begin en eind moeten bij twee verschillende vaste punten liggen; en `identifyFrequentPoints` voegt rastercellen binnen de straal samen, zodat een plek waarvan de starts over een rasterlijn verspreid liggen niet meer onder de drempel valt. *(fix/commute-detection)*

### 🟦 EPIC 4 — Tile-overlay & heatmap
**US-4.1 — Tilesysteem met bezoekfrequentie**
- ✅ F4.1.1 — Gridgeneratie op basis van zoomniveau
- ✅ F4.1.2 — Berekening activiteitspresentie per tile
- ✅ F4.1.3 — Kleurenschaal (donkerder = vaker)
- ✅ F4.1.4 — Interactieve hover: aantal bezoeken
- ✅ F4.1.5 — Automatische tile-resolutie o.b.v. zoom
- 🟡 F4.1.9 — **Gebiedsheatmap, leesbaar** (*Doordruk*, gekozen door Renzo): dichtheid in vaste geografische eenheden (ritten per z16-tegel, ~380 m, ook tussen trackpunten; Gaussisch uitgesmeerd, bilineair geïnterpoleerd). Kleurschaal logaritmisch t.o.v. de drukste plek over **al** je ritten, dus kleuren veranderen niet bij pannen of zoomen. Lage waarden volledig doorzichtig; laag gemengd met `multiply`, zodat namen en wegen leesbaar blijven. Stijlen Zacht en Grijze kaart (PR #94) zijn weer weg. *(PR #94, #95, feat/heatmap-doordruk-globaal)*
- 🟡 F4.1.9 — **Gebiedsheatmap, leesbaar**: vloeiende dichtheid over het gebied (ritten per pixel geteld, gebundeld in cellen van 4 px, vervaagd over ±18 px). Lage waarden zijn volledig doorzichtig, met een zachte overgang. Drie stijlen, te kiezen onder de Heatmap-schakelaar en per apparaat onthouden: *Zacht* (normaal, max 60%), *Doordruk* (multiply: kleur mengt met de kaart, labels blijven leesbaar) en *Grijze kaart* (ondergrond grijs + multiply; standaard). Na Renzo's keuze kan de stijlkeuze eventueel weg. *(feat/heatmap-gebied, PR #94)*
- ✅ F4.1.6 — Tile-logica naar gedeelde module + server-side bezochte set (→ P1.1–P1.5)
- ✅ F4.1.7 — **Nauwkeurige tegels**: tegels tellen nu uit `summary_polyline`, een vereenvoudigde lijn, waardoor squadrats en vooral squadratinhos (z17) te laag uitvallen. Gedetailleerde polyline/streams per activiteit ophalen en geleidelijk aanvullen binnen de Strava-read-limiet (100 per 15 min, 1000 per dag), met 429-afhandeling. Hoort bij de opslag-upgrade (SQLite, P6.5) en Strava-webhooks. *Server-deel klaar (feat/tegels-streams-ophalen): Strava-streams per activiteit, nieuwste eerst, max 80 per kwartier en 900 per dag, 429 wacht tot het volgende venster; tegels, max square en planner tellen de volledige lijn waar die er is. De app-balk toont de voortgang ("tegels 28%", tooltip met aantallen) en haalt tegels en max square opnieuw op zodra er lijnen bij zijn (feat/tegels-voortgang).*

### 🔎 EPIC 5 — Filtering & interactie
**US-5.1 — Filteren op type en tijd**
- ✅ F5.1.1 — Filter op sporttype
- ✅ F5.1.2 — Filter op periode (jaar)
- 🟡 F5.1.3 — Tekstfilter op titel of regio *(titel klaar via F22.2; regio nog open)*

### 📊 EPIC 6 — Analyse & dashboard (uitbreiding)
Zie ook `docs/PRD/US-1_1.md`.
**US-6.1 — Statistische tijdlijnen** (afstand over tijd)
- ✅ 1.1.1–1.1.5 — Afstand per week/maand/jaar, rolling average, vergelijking vorig jaar
**US-6.2 — Tijdsbesteding**
- ❌ 1.2.1 Tijd per sessie (gem/max/min) · ❌ 1.2.2 Totale tijd per periode · ❌ 1.2.3 Actief vs inactief
**US-6.3 — Persoonlijke patronen**
- ❌ 2.1 Heatmap/sessies/starttijd per weekdag · ❌ 2.2 Seizoensgebonden gedrag
**US-6.4 — Ruimtelijke analyse**  `★ on-niche — cherry-pick dit`
- ❌ 3.1 Radiussen 10/50/100 km vanaf huis, gem. afstand, verste punt · ❌ 3.2 Unieke tiles per maand, top-10, ratio herhaling vs ontdekking · ❌ 3.3 % van regio verkend · ❌ 3.4 Max-square-historie *(dit is het exploratie-scorebord dat het plannen motiveert — roadmap-stap 4)*
**US-6.5 — Consistentie & doelen**
- ❌ 4.1 Streaks/kalender · ❌ 4.2 Instelbare jaardoelen + voortgang
**US-6.6 — Vergelijkingen & trends** · **US-6.7 — Narratief & reflectie** ("X jaar geleden", jubilea → P5.5)
**US-6.8 — Suggesties** · **US-6.9 — Beleving** (animaties)

### 🏁 EPIC 7 — Segmentanalyse & PR-targeting  `🚫 bewust NIET (buiten niche)`
Strava's kernbezit en sociale slotgracht; hier concurreren is verlies en voegt niets toe aan de ontdekkingsniche.
- 🚫 9.1 PR-overzicht · 🚫 9.2 Targetbare PR's · 🚫 9.3 Segmentprogressie

### 🧬 EPIC 8 — Fitnessanalyse & trainingsbelasting  `🚫 bewust NIET (buiten niche)`
Compleet eigen product (intervals.icu/TrainingPeaks/Strava); bouwen kost enorm veel en verwatert de niche tot "nog een sportapp".
- 🚫 10.1 Volume · 🚫 10.2 Hartslag/zones/TRIMP · 🚫 10.3 Vermogen/FTP · 🚫 10.4 CTL/ATL/TSB · 🚫 10.5 Efficiëntie · 🚫 10.6 Lange-termijn-trends · 🚫 10.7 Creatieve inzichten

### 🧭 EPIC 11 — Squadrats-routeplanner  `NIEUW`
**Doel:** plan een route die zoveel mogelijk nog niet-aangetikte squadrats (z14-tegels) aandoet, binnen een afstandsbudget vanaf een startpunt, per verplaatsingsmodus. Zie technisch ontwerp `docs/technical-design.md` §Fase 3–4.

**US-11.1 — Nog niet-aangetikte tegels tonen**
- ✅ F11.1.1 — Bezochte z14-set bepalen uit historie (→ Fase 1)
- ✅ F11.1.2 — Squadrats-stijl visualisatie: aangetikte tegels gevuld (territorium), lege cellen = niet-aangetikt, met raster. z14 indigo, vanaf zoom 11.
- ✅ F11.1.3 — Squadratinhos (z17) als fijnere laag (teal), vanaf zoom 14 — naar voren gehaald uit Fase 4.
- ✅ F11.1.5 — **Raster ook in Verkennen > Kaart** (fix): sinds de indeling Verkennen/Plannen (EPIC 20) staat de schakelaar "Squadrats-raster" onder Verkennen > Kaart, maar het raster werd alleen in Plannen > Route getekend en opgehaald. Nu tekent het in beide weergaven. *(fix/squadrats-raster)*
- ✅ F11.1.4 — Focus-modus: in de Planner worden heatmap verborgen en routelijnen sterk vervaagd, zodat de squadrats + geplande route de show stelen.

**US-11.2 — Route plannen op afstandsbudget**
*Als gebruiker wil ik een startpunt, max. km en modus opgeven en een route krijgen die zoveel mogelijk nieuwe squadrats pakt.*
- ✅ F11.2.1 — Invoer: startpunt (klik op kaart), afstand-slider, modus, rondrit of enkele reis
- ✅ F11.2.2 — Bereik bepalen via isochroon (met bounding-box-fallback; budget, resp. budget/2 bij rondrit)
- ✅ F11.2.3 — Kandidaattegels = niet-aangetikt ∩ bereikbaar per modus (gecapt op 48 dichtstbijzijnde)
- ✅ F11.2.4 — Orienteering-optimalisatie: greedy, maximaliseer nieuwe tegels binnen budget (OR-Tools = Fase 4)
- ✅ F11.2.5 — Route snappen op wegennet en tekenen; statistiek tonen (km, #nieuwe tegels, #onbereikbaar)
- ✅ F11.2.6 — GPX-export

**US-11.3 — Haalbaarheid & modus**
- ✅ F11.3.1 — Modusprofielen (voet/fiets) op routing-engine
- ✅ F11.3.2 — Zwemmen uitgesloten (geen routeerbaar netwerk); onbereikbare tegels geteld/gemeld
- ✅ F11.3.3 — Waarschuwing wanneer budget te klein is of geen tegels binnen bereik

**US-11.4 — Doelvarianten (Fase 4)**
- ❌ F11.4.1 — Doelfunctie "max square"/clustergroei i.p.v. losse tegels
- ❌ F11.4.2 — Voorkeur voor aaneengesloten tegels (minder versnippering)

### 🧭 EPIC 12 — Komoot-achtige waypoint-planner  `NIEUW`
**Doel:** interactieve routeplanning zoals Komoot: punten plaatsen, herordenen, en de route ertussen kiezen — met squadrats als optioneel doel. Vervangt het "druk-op-de-knop"-model van EPIC 11.

**US-12.1 — Waypoints (Stap A)**
*Als gebruiker wil ik begin, eind en tussenpunten plaatsen en de route ertussen krijgen.*
- ✅ F12.1.1 — Punten plaatsen door op de kaart te klikken (eerste = start, laatste = eind, rest = tussenpunt)
- ✅ F12.1.2 — Sleepbare markers om een punt te verplaatsen
- ✅ F12.1.3 — Punten herordenen (omhoog/omlaag) en verwijderen in het paneel
- ✅ F12.1.4 — Route door de punten in volgorde (ORS)
- ✅ F12.1.5 — Rondrit-optie (terug naar start; gevarieerde terugweg = Stap C)
- ✅ F12.1.6 — Squadrats-doel aan/uit
- ✅ F12.1.7 — GPX-export van de route
- ✅ F12.1.8 — Thuislocatie (instelbaar, localStorage per device) + huidige GPS-locatie als snelknop-startpunt; kaart opent gecentreerd op GPS (fallback thuis) op zoom 11; "naar mijn locatie"-knop. *(Server-side thuis-sync over apparaten = latere optie.)*

**US-12.2 — Squadrats-aware (Stap B)**
- ✅ F12.2.1 — Niet-aangetikte tegels in een corridor langs de route detecteren
- ✅ F12.2.2 — Tegels als extra via-punten invlechten in routevolgorde, binnen een detour-budget
- ✅ F12.2.3 — Werkelijk aangedane nieuwe squadrats tellen uit de definitieve route-geometrie

**US-12.3 — Gevarieerde rondrit (Stap C)**
- ❌ F12.3.1 — Terugweg die de heenweg zo min mogelijk overlapt (avoid-areas of lus-algoritme)

**US-12.4 — Nieuw terrein (Stap D)**
- ❌ F12.4.1 — Routeren met voorkeur voor wegen met lage bezoekfrequentie. Vereist zelf-gehoste routing-engine (BRouter/Valhalla) met heatmap-gewichten. *Bewust uitgesteld.*

### 💾 EPIC 13 — Opgeslagen routes  `klaar`
**Doel:** geplande routes bewaren, terugvinden en opnieuw openen.
- ✅ F13.1 — Route opslaan met naam, afstand, modus, datum, waypoints en geometrie
- ✅ F13.2 — Lijst met opgeslagen routes; openen (terug op de kaart, fit-bounds), hernoemen, verwijderen
- ✅ F13.3 — Opslag: **server-side per atleet** (file-backed store op `DATA_DIR`, `/api/routes`, gescoped op Strava-atleet-id). IndexedDB-offline-variant blijft optioneel.
- ✅ F13.4 — Opnieuw plannen vanaf een opgeslagen route: waypoints worden hersteld op de kaart, en sport, streefafstand, rondrit en squadrats komen terug in de controls. Nieuwe opslagen bewaren ook sfeer en ongereden wegen; bij oudere routes blijft die keuze staan. *(feat/route-keuzes-herstellen)*

### 📤 EPIC 14 — Delen & export  `kern klaar`
**Doel:** een geplande route uit de app krijgen naar Komoot/Strava/Garmin/horloge.
*Realiteit: de meeste platforms bieden geen open API om een route aan te maken. GPX + share-sheet is de universele weg.*
- ✅ F14.1 — GPX-export hergebruikt als deelbron
- ✅ F14.2 — Web Share API (`navigator.share` met GPX-bestand): op mobiel delen naar élke app die GPX accepteert (Komoot, Garmin Connect, …); valt op desktop terug op download
  - ✅ *Fix (Deel-knop ontbrak):* de capability-check toetste met een **leeg** bestand, waarvoor iOS `canShare=false` teruggeeft → de knop verdween. Nu wordt met een echt (niet-leeg) `.gpx` getoetst, en delen wordt tóch geprobeerd als `canShare` ontbreekt (met download-fallback). *(fix/share-gpx-availability)*
  - 🗑️ *Web Share (Deel-knop) verwijderd.* Onderzocht (MDN/W3C + iOS-bronnen): WebKit's Web Share ondersteunt maar een beperkte set bestandstypen; GPX zit daar niet in, dus een webpagina kan op iOS Safari geen GPX naar route-apps (Komoot/Strava) sturen — in tegenstelling tot native apps, die de onbeperkte `UIActivityViewController` gebruiken. Op verzoek van de gebruiker de hele deel-functie (knoppen + `shareGpx`/`canShareGpx`) verwijderd; delen gaat via **GPX-download → open het bestand → "Kopieer naar …"**. De hint bij de knop wijst dat aan. *(chore/remove-share)*
- ❌ F14.3 — Strava: **geen** API om routes aan te maken (Routes-API is alleen-lezen) → alleen handmatige GPX-import; in UI zo communiceren
- ❌ F14.4 — Komoot: geen openbare create-tour API → alleen GPX-import
- 🗑️ F14.5 — Garmin Courses-API-push: **vervallen** (te grote integratie, developer-programma + OAuth vereist). GPX-delen + web-import volstaat.
- ❌ F14.6 — Deel-links/afbeelding van een route (optioneel)

### ☁️ EPIC 15 — Deployment & hosting  `NIEUW`  → zie Fase 6
**Doel:** van localhost af, onder HTTPS, met blijvende opslag. Zie Fase 6 (P6.1–P6.4) voor de stappen en afwegingen (eigen server hosten vs. echt serverless).

### 🧭 EPIC 16 — Ontdekkingsplanner (de niche)  `NIEUW · kern`
**Doel:** doelgerichte varianten die jouw historie + Valhalla-costing verzilveren. Dit is waar de app zich onderscheidt.
- 🟡 F16.1 — **Ongereden wegen** (signatuur, stap D): bezoekfrequentie-heatmap → routekeuze biast naar zelden/nooit-gereden tegels. *In uitvoering (roadmap-stap 1).* Vereist de ±5%-afstand-planner als basis.
- 🟡 F16.2 — **Ride-vibe-presets** als costing-modifier op elk doel (roadmap-stap 2). *Geleverd via de sfeer-chiprail (EPIC 18 **F18.B**): Standaard · Natuur & rustig · Vlak · Klimmen · Vlot. Resteert eventueel: fijnere tuning van de costing-waarden op basis van praktijkritten.*
- ✅ F16.3 — **Max square laten groeien** (= P4.5).
- ❌ F16.4 — **Regio schoonvegen**: selecteer een gebied → efficiënte rit(ten) die de resterende tegels daar pakken.
- ❌ F16.5 — **Grensverkenner**: routes langs de rand van je verkende gebied (frontier naar buiten duwen).
- ❌ F16.6 — **Clustergroei** als doelfunctie (grootste samenhangende component laten groeien) — variant op max square.

### 🧭 EPIC 17 — Planner-UX (table-stakes)  `NIEUW`
**Doel:** de planner op één lijn met Komoot laten voelen. Onderscheidt niet, maar de afwezigheid voelt amateuristisch.
**Branch:** `epic/planner-ux` (features op `feat/planner-*`, PR's naar de epic).
- 🟡 F17.1 — **Zoekbalk/geocoding** voor start/waypoints (roadmap-stap 3). Gekozen (18-12-2026): geocoder-laag zoals de routing, zelf-gehoste Photon (`PHOTON_URL`, `docker-compose.photon.yml`, NL-index) met ORS-geocoding als fallback. `GET /api/geocode` (10 min cache, bias naar kaartmidden); zoekveld in de planner voegt de plek toe als volgend punt, toont de naam in de puntenlijst en zoomt de kaart erheen. Open: Photon-resource in Coolify neerzetten; zoeken om een bestaand punt te vervangen. PR #65 naar `epic/planner-ux`.
- 🟡 F17.2 — **Hoogteprofiel** van de route (roadmap-stap 3). `POST /api/plan/elevation` haalt hoogtes via Valhalla `/height` (fallback ORS `/elevation/line`), downsamplet naar ≤500 punten en telt stijgen/dalen met 3 m hysterese. Planner toont grafiek + ↑/↓ m voor geplande én geopende routes; hover markeert de plek op de kaart. Open: hoogtes in de GPX-export. PR #64 naar `epic/planner-ux`. Fix: de laatste tik op de afstandsas toonde de ruwe afstand ("43.553057802976525 km"); nu afgerond. *(fix/hoogteprofiel-km-as)*
- ❌ F17.3 — **Ondergrond & wegtype** op de routelijn (verhard/onverhard, fietspad vs weg) uit Valhalla-edge-attributen.
- ❌ F17.4 — **Route slepen** om te herschikken (Komoot-stijl).
- ❌ F17.5 — **Afslag-lijst / cue sheet** + hoogtemeters-samenvatting.
- ❌ F17.6 — Kaart-polish: schaalbalk, "jij bent hier"-marker, betere lege-toestanden/onboarding.

### 🧭 EPIC 18 — Planner-herindeling (informatiearchitectuur & sfeer)  `AFGEROND`
**Doel:** het plannerpaneel opruimen zodat de kaart de hoofdrol houdt. De "sfeer" van de rit wordt het ordenende idee: losse besturing bundelt tot chips, en niet-per-rit-gereedschap vouwt weg. Stap A is puur layout (geen routing-logica); stap B bedraadt de sferen aan Valhalla-costing (overlapt met EPIC 16 F16.2); stap C brengt sheet-standen op mobiel.

- ✅ **F18.A (Stap A — herindeling, puur layout)** — "Modus" → "Sport"; de optie-vinkjes (rondrit, ongereden wegen, squadrats) worden toggle-chips onder "Sfeer"; nieuwe, standaard gesloten "Verfijn"-inklap slokt het squadrats-raster + de Max square-sectie op; "Opgeslagen routes" → "Bewaard". Geen plan-parameters of callbacks gewijzigd; typecheck/build/70 tests groen. *(PR #25)*
- ✅ **F18.B (Stap B — sfeer-presets bedraden)** — sfeer-chiprail (Standaard · Natuur & rustig · Vlak · Klimmen · Vlot) die per keuze Valhalla-costing bijstelt (`use_roads`/`use_hills`/`use_tracks`/`use_living_streets`), gated per costing-type (bicycle/pedestrian). "Vlot" is een benadering (Valhalla kent geen stoplichten → stuurt op doorgaande wegen). `vibe` stroomt client → `/api/plan` → `costingFor(mode, vibe)`; onbekende/`standaard` = geen override (oude clients blijven werken). Levert tegelijk EPIC 16 **F16.2**. *(feat/planner-sfeer-costing)*
- ✅ **F18.C (Stap C — sheet-standen)** — de bottom-sheet heeft nu drie standen (**kijk / half / vol**) i.p.v. open/dicht, zodat de kaart zichtbaar blijft terwijl je werkt: kijk = alleen greep + tabs, half = onderste ~helft, vol = uitgeklapt voor langere formulieren. Vegen stapt één stand (op = dieper, neer = ondieper), tik op de greep cyclet kijk→half→vol→kijk; een tab kiezen opent tot minstens half. De **"Plan route"-knop staat vast onderaan** de sheet (sticky), dus altijd bereikbaar in elke stand zonder te scrollen; het planresultaat schuift erboven. Snap-logica is puur + unit-getest (`client/src/lib/sheet.ts`, `test/sheet.test.ts`). Op muis-desktops blijft het een inklapbare zijbalk (alleen kijk/vol). *(feat/planner-sheet-stands)*
- ✅ **F18.D** — "Bewaard" is nu een eigen top-tab (Filters/Stats/Planner/**Bewaard**) i.p.v. een sectie onder de planner; nieuwe `SavedRoutes`-component. *(feat/planner-layout-cleanup)*
  - ✅ *Coherentie:* de **Bewaar**-actie verhuisde van de planner naar de Bewaard-tab ("Bewaar huidige route" bovenaan); de planner houdt alleen plannen + GPX. (Deel was al weg.) Zo hoort opslaan bij het Bewaard-tabblad i.p.v. verspreid. *(chore/save-into-bewaard-tab)*
- ✅ **F18.E — "Verfijn" opgeheven** — de inklap was een vergaarbak geworden. Het squadrats-raster verhuisde naar **Lagen** (Filters); "Max square op kaart" zit nu als link bij de Max square-chip. De planner houdt zo alleen nog de ritkeuzes (Punten · Sport · Sfeer · Doel · Plan route + resultaat). *(feat/planner-layout-cleanup)*
- ✅ **Fix (paneel op touch-tablets)** — de desktop-zijbalk verscheen op iPad (≥768px) en zat rechtsboven; nu is die layout beperkt tot muis-desktops (`(pointer: fine)`), zodat iPad — net als iPhone — de **bottom-sheet** krijgt (van onderen, dicht tot je 'm optrekt). De zijbalk zelf blijft inklapbaar op desktop (greep als toggle). *(fix/ipad-panel-collapse → fix/ipad-bottom-sheet)*
- ✅ **Fix (planner-keuzes bleven niet staan)** — sport, sfeer, doelen en streefafstand stonden in de state van de Planner-component, die bij elke tabwissel verdwijnt; terug in de Planner stond alles weer op de standaard. Ze leven nu in App (`usePlannerOptions`) en worden per apparaat onthouden in localStorage. Het Max square-doel blijft staan bij een tabwissel, maar wordt niet bewaard, en telt alleen zolang er tegels te pakken zijn (een verouderde "aan" liet de planknop anders vastlopen). *(fix/planner-state)*
- ✅ **Fix (zoomknoppen achter locate-knop)** — de locate-knop stond op een vaste `top: 150px` zonder safe-area-inset, terwijl de Leaflet-zoomcontrol wél de inset volgt; in de geïnstalleerde PWA schoof de zoom daardoor over de "−" heen. Locate-knop volgt nu dezelfde inset (`calc(inset + 150px)`), zodat 'ie consistent ónder de zoom blijft. *(fix/ipad-bottom-sheet)*

### 💬 EPIC 19 — Dialogen & opslaan  `NIEUW`
**Doel:** geen browser-pop-ups meer, en een geplande route bewaren zonder van tab te wisselen.
- ✅ F19.1 — `window.prompt`/`confirm`/`alert` vervangen: hernoemen direct in de lijst (Enter/Escape), verwijderen met een melding "Ongedaan maken" (6 s; bij het sluiten van de pagina gaat het verwijderen door), meldingen in de app zelf (`components/Toast.tsx`). *(feat/dialogen-opslaan)*
- ✅ F19.2 — **Opslaan met één tik**: knop *Bewaar* naast GPX in het planresultaat, automatische naam ("Racefiets 42,5 km rondrit · 18 dec", `lib/routeName.ts`), melding met *Hernoem*. Dezelfde planning wordt niet twee keer bewaard. *(feat/dialogen-opslaan)*
- ❌ F19.3 — Streefafstand: snelkeuzes (25/50/75/100 km) en een getalveld naast de slider.
- ❌ F19.4 — Voortgang tonen en annuleren tijdens het plannen (de planner doet tientallen routing-calls).
- ❌ F19.5 — Punten tonen als adres in plaats van coördinaten; herordenen door te slepen.

### 🧭 EPIC 20 — Indeling & navigatie  `NIEUW`
**Doel:** terugkijken en plannen scheiden.
- ✅ F20.1 — Twee modi: **Verkennen** (Kaart: filters en lagen · Scorebord) en **Plannen** (Route · Bewaard) in plaats van vier tabs; elke modus onthoudt de laatst gebruikte weergave; in de dichtgeklapte sheet staan alleen de twee modi. *(feat/indeling-twee-modi, PR 83)*
- ✅ F20.2 — Weergave, filters (type, jaar) en geopende route in de URL (`?modus=plannen&weergave=bewaard&type=Ride&jaar=2025&route=<id>`): een link opent de app op dezelfde plek, een routelink opent die route. Op de telefoon sluit de terugknop het paneel in plaats van de app te verlaten. *(feat/indeling-twee-modi, PR 83)*

### 🏆 EPIC 21 — Exploratie-scorebord & stats  `NIEUW`  → roadmap-stap 4, US-6.4
**Doel:** een dashboard dat bij de niche past in plaats van alleen afstand.
- 🟡 F21.1 — KPI-tegels: totaal squadrats, nieuw deze maand, max square, squadratinhos ✅ (PR 79). % van de regio nog open (hangt aan F24 regio).
- ✅ F21.2 — Ontdekking tegenover herhaling (aandeel nieuw, laatste drie maanden); kalender-heatmap met ontdekkingsdagen (PR 79).
- 🟡 F21.3 — Eerste bezoek per tegel wordt live berekend uit de activiteiten (`GET /api/stats/exploration`), met max square per maandeinde (PR 79). Opslaan als `first_visited` in SQLite pas nodig als het traag wordt.
- ✅ F21.4 — Bestaande stats: Nederlandse labels, kleuren die het donkere thema volgen (PR 79).

### 🔎 EPIC 22 — Filters & activiteitenlijst  `NIEUW`  → EPIC 5
- ✅ F22.1 — Tijdlijn met histogram (km per maand) en sleepbaar bereik in plaats van jaarchips, snelknoppen Alle tijd / Dit jaar / Vorig jaar / 12 maanden, en Afspelen: de periode groeit maand voor maand en de kaart loopt vol (US-6.9). Bereik in de URL (`jaar=` of `van=`/`tot=`). *(feat/filters-tijdlijn)*
- ✅ F22.2 — Tekstzoeken op naam, zonder hoofdletters of accenten, alle woorden moeten voorkomen; ook in de URL (`zoek=`). *(feat/filters-tijdlijn)*
- ✅ F22.3 — Weergave **Lijst** onder Verkennen: gevirtualiseerde lijst (alleen zichtbare rijen), sorteren op nieuwste of langste; hover licht de route op, klik zoomt erheen en opent de pop-up. *(feat/filters-tijdlijn)*

### 🗺 EPIC 23 — Kaartlaag & design system  `NIEUW`
- ✅ F23.1 — **MapLibre GL** met vectortegels, reliëf en WebGL. Bron: OpenFreeMap (gratis, extern; stijl liberty/dark), reliëf uit de openbare terrarium-hoogtetegels. *Proef via schakelaar (PR #96, #98). Nu de standaardkaart (feat/maplibre-lagen): alle lagen overgezet — ritten per categorie en "Routes (per type)", markering en zoom vanuit de lijst, heatmap Doordruk (zelfde berekening als F4.1.8/PR #99, als canvas boven de kaart), squadrats-raster z14/z17, max square, en de planner (punten klikken en slepen, route met pijlen, hoogteprofiel-punt). Kaart draait niet (geen rotatie), zodat raster en heatmap recht blijven. De oude Leaflet-kaart blijft als terugval via de schakelaar "Kaart met reliëf" (per apparaat onthouden).*
- 🟡 F23.2 — `styles.css` per component opdelen op de bestaande tokens (tokens en vijf onderdelen: EPIC 26); toegankelijke bouwstenen (React Aria/Radix, vaul voor de sheet); `prefers-reduced-motion`. *`prefers-reduced-motion` klaar (feat/eerste-sync-voortgang); opdelen en bouwstenen nog open.*
- ✅ F23.3 — Voortgangsbalk bij de eerste sync: de server meldt per pagina hoeveel activiteiten binnen zijn (`GET /api/sync-progress`) met een schatting van het totaal uit Strava's totalen; de app toont "600 van ongeveer 1.450 activiteiten opgehaald" met een balk. Loginscherm laat zien wat de app doet (verkennen, squadrats, plannen) en welke rechten hij vraagt. *(feat/eerste-sync-voortgang)*

### 🔔 EPIC 24 — Na de rit & gemak  `NIEUW`
- 🟡 F24.1 — **Strava-webhooks** + een kaart na de rit ("+7 squadrats, max square 18→19"), te combineren met push (P5.5). Branch `epic/strava-webhooks`.
  - 🟡 F24.1a — Server ontvangt Strava-events (`/webhooks/strava`): nieuwe, gewijzigde en verwijderde activiteiten gaan direct in de cache, het GPS-spoor wordt meteen opgehaald, tegelcaches vervallen. Een event is alleen een seintje: de activiteit wordt altijd bij Strava opgehaald met het token van de eigenaar, verwijderen pas als Strava 404 geeft. Intrekken van toegang bij Strava wist de sessies. De app meldt zich bij het opstarten zelf aan bij Strava (geen instellingen nodig). `GET /api/activity-updates` voor de app. *(feat/webhook-ontvangst)*
  - 🟡 F24.1b — App haalt nieuwe ritten op terwijl hij open staat (vraagt elke minuut en bij terugkomen `GET /api/activity-updates`) en toont een kaart na de rit: "Nieuwe rit: Ochtendrit, 42,3 km. +7 squadrats, +31 squadratinhos, max square 18 → 19." met knop Bekijk. De server haalt eerst het volledige GPS-spoor van de nieuwe rit op en telt dan met en zonder die rit. Eén keer per apparaat, alleen voor ritten van de laatste 12 uur. *(feat/webhook-na-de-rit)*
- ✅ F24.2 — Planner-presets, bv. "Zaterdagrondje: racefiets, vlot, 80 km, rondrit vanaf thuis": sectie Voorkeuren in de planner, bewaren met naam en optioneel "start vanaf thuis", toepassen met één tik, verwijderen met ongedaan maken. Per atleet op de server (`/api/settings/presets`). *(feat/thuis-en-presets)*
- ✅ F24.3 — Thuislocatie per atleet op de server (`athlete_settings`, migratie 4; `PUT /api/settings/home`). Een thuis die alleen op dit apparaat stond gaat eenmalig naar de server; localStorage blijft een kopie voor offline. *(feat/thuis-en-presets)*
- ✅ F24.5 — **Presets vernieuwen** in het systeem van EPIC 26: elke voorkeur als tegel met naam en wat erin zit ("Racefiets · Vlot · 80 km rondrit vanaf thuis"); de tegel die gelijk is aan je huidige keuzes krijgt een vinkje. Via ⋯: bijwerken met huidige keuzes (met ongedaan maken), hernoemen, verwijderen. Bewaren met een aan/uit-tegel "Start vanaf thuis" en een regel die laat zien wat er bewaard wordt. Server: `PUT /api/settings/presets/:id`. Branch `epic/presets-vernieuwen`. *(feat/presets-tegels, PR 121)*
- ❌ F24.4 — Regio schoonvegen en grensverkenner (F16.4/16.5) met lasso-selectie.

### 🧰 EPIC 25 — Merk & techniek  `NIEUW`
- ✅ F25.1 — Naam en kleur los van Strava (de merkrichtlijnen staan "Strava" in een appnaam niet toe) en een "Connect with Strava"-knop; nodig voor publieke hosting. Renzo koos (20-12-2026) de naam **Zwerfkaart** en petrol (`#0f7b83`, donker `#22a7b0`) als accentkleur. Nieuw icoon (gevouwen kaart met zwervende lijn) voor app-balk, inlogscherm en PWA. Inloggen via Strava's eigen oranje "Connect with Strava"-knop (48 px) plus het "Powered by Strava"-logo (officiële SVG's in `client/public/strava/`); de link in de popup heet "View on Strava" in Strava-oranje. Ritkleuren op de kaart blijven zoals ze zijn. Appnaam in de Strava-API-instellingen gewijzigd door Renzo (23-12-2026). *(PR 123, 124; live)*
- ❌ F25.2 — Upgrades: React 19, react-leaflet 5, Vite 6/7, Vitest 3, Express 5; axios → `fetch`.
- ❌ F25.3 — Server naar TypeScript met gedeelde types en zod-validatie; `App.tsx` en `server/routes/planner.js` opsplitsen.
- ❌ F25.4 — ESLint + Prettier in CI; Playwright-smoketests op een gemockte API.

### 🎨 EPIC 26 — UI-herontwerp: één systeem  `NIEUW`  → EPIC 23 (F23.2)
**Doel:** één visueel systeem voor de hele app in plaats van losse stijlen per paneel. Ontwerp gekozen door Renzo: variant B (filters op de kaart), mockup in het Design-canvas "Verkenpaneel herontwerp". Branch `epic/ui-herontwerp`.
- ✅ F26.1 — Systeem en onderdelen: wit paneel in plaats van glas, vijf bedieningselementen (segmenten, sporttegels, aan/uit-tegels, tabs met streep, één gevulde knop), hoogte 36/44, hoeken 10/16, geen ovale chips meer. Modus als segmenten, weergaven als tabs met streep. *(PR 105)*
- ✅ F26.2 — Eén sportkiezer (`SportTiles`, `lib/sports.ts`) met dezelfde Nederlandse namen en iconen in Verkennen (meerdere tegelijk, met aantallen) en de planner (één). Het typefilter kan nu meerdere sporten bevatten (`type=Ride,EBikeRide`); het scorebord krijgt alleen een type bij precies één keuze. *(PR 105)*
- ✅ F26.3 — Kaartlagen en planner-doelen als aan/uit-tegels in plaats van schakelaars; ondergrond als segmenten "Met reliëf / Klassiek"; squadrats-raster als tegel. Sfeer en periode als segmenten. *(PR 105)*
- ✅ F26.4 — Verkennen > Kaart volgens variant B: zoeken, Sport en Lagen als knoppen bovenop de kaart met samenvatting (`MapFilterBar`), tijdlijn zwevend onderaan; op desktop als uitklapper, op de telefoon als onderblad met "Klaar". Het paneel toont in deze weergave alleen modus en weergaven. Op de telefoon staat de samenvatting in de kop van de tijdlijn. *(PR 105)*
- ✅ F26.5 — Periode als knop in de filterbalk (**Periode: Alles ▾**) in plaats van een vaste kaart onderaan; histogram en keuzes in uitklapper (desktop) of onderblad (telefoon). Tijdens afspelen alleen een smalle balk met pauze. Op de telefoon staan aantal en Wissen in een label boven het paneel, Lagen als icoon naast het zoekveld. *(PR 107, 108; live)*
- 🟡 F26.6 — **Geen lange uitlegteksten** (wens Renzo 23-12): uitleg staat achter een info-icoon met pop-up (`InfoTip`), niet als tekst in beeld. Omgezet: sfeer, streefafstand, max square, GPX, voorkeuren. *(`chore/uitleg-info-icoon`)*

### 🧭 EPIC 27 — Slimmere routes: ongereden wegen en squadrats  `NIEUW`  → EPIC 16
**Doel:** de doelen Ongereden wegen en Squadrats echt laten meetellen in de routekeuze, niet alleen in de richting van de lus. Analyse en rangschikking: Claude Doc "Routeplanner: verbeteringen voor ongereden wegen en squadrats" (19-12-2026). Renzo koos pakket A en B (voorstel 1 t/m 5). Branch `epic/planner-ontdekking`.
- ✅ F27.1 — **Tegels tellen langs de hele lijn**: `polylineToTiles` telt elke tegel die de lijn doorsnijdt (grid traversal), niet alleen tegels met een knooppunt; stukken langer dan 3 km gelden als gat (GPS-pauze, trein). Nieuwe squadrats van een geplande route tellen pas als de lijn ≥ 30 m in de tegel komt (`polylineToTilesInset`). *(feat/tegels-langs-lijn, PR 113, 117; live)*
- ✅ F27.2 — **Doelen meewegen bij de keuze**: elke gerouteerde kandidaat krijgt naast afstand en vorm een bonus voor nieuwe squadrats (1% per tegel, max 10%) en voor ongereden lengte (aandeel z17-tegels die je nooit reed, max 15%), alléén binnen de ±5%-band, zodat doelen nooit een lus van de afstand trekken. Rondrit vanaf één plek: twee richtingen (≥ 60° uit elkaar) gesweept, gekozen op de hele cirkel i.p.v. één punt per peiling, met straf voor richtingen waar wegsnappen faalt. Lus door punten: beide kanten gesweept als ze berijdbaar zijn. Routing parallel (max 4 tegelijk), budget 28 calls; bisectie stopt zodra 'ie dicht genoeg zit. Debug toont aantal calls/kandidaten en de nieuwe tegels/ongereden % van de gekozen lus. Ongereden wegen mikt nu op z17 i.p.v. z14. *(feat/planner-doelen-score, PR 114, 117; live)*
- ✅ F27.3 — **Drukste wegen hard vermijden**: met Ongereden wegen aan één extra sweep waarin je meest gereden z17-tegels (≥ 5 ritten én ≥ 90e percentiel in het gebied) als `exclude_polygons` (Valhalla) / `avoid_polygons` (ORS) meegaan. Hete tegels worden tot rechthoeken samengevoegd en gekozen op ritten per meter omtrek, binnen Valhalla's limiet (standaard 10 km omtrek, 100 hoekpunten; ruimer via `ROUTE_EXCLUDE_*`, zie DEPLOYMENT.md). Nooit binnen 400 m van je eigen punten. De variant doet mee in de gewone keuze en verliest als hij slechter is. *(feat/planner-drukke-wegen-mijden, PR 115, 117; live)*
- ✅ F27.4 — **Squadrats gericht aantikken**: met Squadrats aan zoekt de planner onbezochte tegels binnen 900 m van de beste lus(sen), kiest per tegel de weg ≥ 30 m ín de tegel die het dichtst bij de lus ligt (3×3 monsters, `locate`) en routeert een variant door zoveel instappunten als de afstandsruimte toelaat; die variant doet mee in de gewone keuze (een uitstulping kost meer dan één tegel oplevert). **Max square vergroten**: tegels gaan als doel (`tile`) mee in plaats van als middelpunt; de server verplaatst elk naar het goedkoopste instappunt tussen de buren en slaat tegels zonder weg over (melding); de markers schuiven mee. Het groeivenster wordt gekozen op rijkosten vanaf je thuis, onder vensters met hooguit 2 tegels meer dan het minimum. *(feat/planner-tegels-aantikken, PR 116, 117; live)*
- 🟡 F27.5 — **Fix: rondrit met begin en eind vlak bij elkaar** (eerste praktijk-GPX, 50 km): begin en eind lagen ~200 m uit elkaar, dus de planner koos de boog-tak rond een lus van 0,4 km; bogen aan weerszijden van zo'n mini-leg geven een acht door de start met heen-en-weer-stukken (10 uitstulpingen). Nu: liggen alle punten binnen 3% van de streefafstand (min. 500 m) van de start, dan is het één plek en wordt het een cirkel. Tegels-aantikken probeert nu ook lussen die iets te kort zijn (80–98%), want de beste lus had geen afstandsruimte over. Debug: `avoidVariantFailures`, `mergedNearStart`. Een rondrit vraagt geen eindpunt meer: alleen een startpunt plus streefafstand (de afstandsschuif staat bij een rondrit altijd zichtbaar). *(fix/planner-rondrit-dichtbij)*
- ✅ F27.6 — **Meerdere routeopties kiezen (zoals Komoot)**: na het plannen 2–3 duidelijk verschillende opties tonen in plaats van één route. Per optie de scores op je voorkeuren: afstand t.o.v. streef, nieuwe squadrats, % ongereden weg, hoogtemeters, uitstulpingen. Alle opties tegelijk op de kaart (eigen kleur, gekozen optie vooraan), keuze met een tik in een lijst of op de lijn. *(gevraagd door Renzo, 19-12-2026; branch `epic/planner-routeopties`, PR 126, 128, 129; live 23-12-2026)*
  - ✅ Server: `options` in het antwoord van `POST /api/plan`. Uit alle gerouteerde kandidaten de beste plus maximaal twee die elk hooguit 60% overlappen met een al gekozen optie (gemeten op z17-tegels, `utils/routeOptions.js`) en qua afstand in de band blijven (dubbele band als de gekozen route erin valt). Per optie: km, afwijking van streef, nieuwe squadrats, % ongereden, uitstulpingen, hoogtemeters (parallel opgehaald, max 8 s) en kompasrichting. `route`/`stats` blijven de gekozen route, voor oudere clients. *(feat/planner-routeopties-server, PR 126 in epic)*
  - ✅ App: vergelijkingstabel (kolom per optie, rij per voorkeur, beste waarde vet, labels als 'Meeste squadrats'), gekozen door Renzo 23-12 boven kaartjes. Per optie een detailscherm (alle scores, hoogteprofiel in de kleur van de optie, Bewaar/GPX). Niet-gekozen opties dunner op de kaart en tikbaar; opslaan/GPX/hoogteprofiel volgen de gekozen optie; op de telefoon gaat het paneel naar halve hoogte en past de kaart erboven. Screenshots in ontwerp-ui/routeopties/. *(feat/planner-routeopties-ui, PR 128 in epic)*

### 🌬 EPIC 28 — Routes met meewind  `NIEUW`  → EPIC 27
**Doel:** de planner houdt rekening met de windverwachting op het moment van rijden: tegenwind in het begin, meewind naar huis, en zo min mogelijk kilometers recht tegen de wind in. Onderzoek: Claude Doc "Routes plannen met meewind: wat is er nodig" (19-12-2026). Valhalla kent geen wind in de costing; wind wordt een extra term in de kandidaatkeuze van EPIC 27 (F27.2). Bouwen ná EPIC 27, op een eigen `epic/planner-wind`, om conflicten in `server/routes/planner.js` te vermijden. Kanttekening: op een gesloten lus is netto meewind onmogelijk; de winst zit in volgorde en lusvorm.
- 🟡 F28.1 — **Winddata** (server klaar, `feat/planner-wind-server` → `epic/planner-wind`): `server/services/weather/openmeteo.js` haalt per planning de uurlijkse verwachting op (windsnelheid, -richting, windstoten op 10 m) bij Open-Meteo, zonder sleutel, gratis voor niet-commercieel gebruik (10.000 calls/dag). Cache per uur en per ~10 km-vak. Bronvermelding verplicht (CC BY 4.0). Tests met nagemaakte winddata.
- 🟡 F28.2 — **Windscore per route** (`server/utils/wind.js` `windOnRoute`; inspanning via `k + (v + h)²` met vermoeidheidsweging 0,8→1,2 zodat tegenwind eerst wint): pure functie die de geometrie in stukjes van ~200 m afloopt (`headingsAlong`), per stukje het tijdstip schat (vertrektijd + afstand / modus-snelheid) en de windcomponent langs de rijrichting bepaalt; kosten via `(v + w)²`. Levert extra moeite t.o.v. windstil plus km tegen-, mee- en zijwind. Unit-tests.
- 🟡 F28.3 — **Wind in de routekeuze** (`windWeight` 0,3 × windfactor Bft; beste 2 rondritten ook omgekeerd gerouteerd): windscore als term naast afstand, vorm en doelen (F27.2), met een gewicht dat meeschaalt met de windkracht (Bft 1–2 telt nauwelijks, Bft 5+ zwaar). Ongereden blijft het hoofddoel; wind beslist tussen kandidaten die daarin ongeveer gelijk scoren. Rijrichting omdraaien (met of tegen de klok) als extra kandidaat bij rondritten en lussen door punten.
- 🟡 F28.4 — **UI** (`feat/planner-wind-ui` → `epic/planner-wind`: tegel Meewind, vertrek Nu/Later, rijen Tegenwind/Meewind in de optietabel; labels in de tabel vervangen door icoontjes met legenda achter info-icoon (`feat/planner-optie-iconen`), `WindSummary`, windbadge bij de start op MapLibre en Leaflet, Meewind in presets): tegel "Meewind" bij de planner-doelen, vertrektijd kiezen (standaard nu), windpijl met kracht bij het startpunt, windsamenvatting in het resultaat ("62 km zijwind, 24 km meewind, 18 km tegenwind, Bft 4 uit ZW"), eventueel als strook onder het hoogteprofiel. Regel "Winddata: Open-Meteo".
- ❌ F28.5 — **Later, na praktijkritten**: platte lus dwars op de wind in plaats van een cirkel, en "beste vertrektijd vandaag" (dezelfde route doorrekenen voor een paar vertrektijden, zonder extra routing-calls).

---

## 4. MVP-historie (reeds gerealiseerd)
- ✅ EPIC 1 (OAuth + profiel) · ✅ EPIC 2 (kaart) · ✅ EPIC 3 (meerdaagse routes) · ✅ EPIC 4 (heatmap) · ✅ EPIC 5 (filters, m.u.v. tekstfilter) · ✅ EPIC 6 US-6.1 (afstand-tijdlijnen)

## 5. Toekomstige uitbreidingsopties
- Integratie met weerdata en gevoelstemperatuur (wind in de planner: EPIC 28)
- Export als PDF of afbeelding · Upload naar Mastodon / social media
- AI-commentaar op voortgang
- Integratie/afstemming met officiële Squadrats-data (indien API beschikbaar)
