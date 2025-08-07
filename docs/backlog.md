# 🗂️ Project Requirements Document – Strava Map Insight App

---

## 1. Context

Veel sporters gebruiken Strava om hun activiteiten te loggen, maar missen een geografisch overzicht en betekenisvolle context. Met name:

- Meerdaagse routes zoals het Pieterpad worden als losse activiteiten weergegeven, zonder narratieve samenhang.
- Gebruikers hebben geen inzicht in waar ze al zijn geweest of welke gebieden nog onontdekt zijn.
- De standaard visualisatie van Strava is beperkt tot individuele activiteiten of algemene heatmaps, zonder interactie of personalisatie.

---

## 2. Projectidee

Een webapp die:

- Alle Strava-activiteiten van een gebruiker ophaalt via de API.
- Deze weergeeft op een interactieve kaart.
- Meerdaagse routes detecteert op basis van geografische opeenvolging.
- Een tile-based overlay toont van waar en hoe vaak de gebruiker geweest is.
- Uitbreidbaar is met filters, tijdslijnen, gamification en persoonlijke inzichten.

---

## 3. Technische basis

| Component            | Technologie                 |
|---------------------|-----------------------------|
| Frontend            | React (Vite of Next.js)     |
| Kaart               | Leaflet.js of deck.gl       |
| Tilesysteem         | Custom grid, S2 of H3       |
| Dataopslag (optie)  | IndexedDB / Serverless      |
| Authenticatie       | Strava OAuth2               |
| Development stack   | VS Code + Cline + Vibe      |

---

## 4. Backlog – Epics, User Stories en Features

---

### 🔱 EPIC 1 – Authenticatie & API-koppeling

#### US-1.1 – Inloggen via Strava
*Als gebruiker wil ik kunnen inloggen met mijn Strava-account zodat mijn activiteiten opgehaald kunnen worden.*

**Features:**

- ✅ F1.1.1 – Implementatie van OAuth2 flow met Strava
- 🟡 F1.1.2 – Opslaan van access en refresh tokens (access token wordt gebruikt, refresh token nog niet geïmplementeerd)
- ❌ F1.1.3 – Ophalen van atleetprofiel en tonen in UI

---

### 🗺 EPIC 2 – Activiteiten op kaart

#### US-2.1 – Basiskaart met activiteiten
*Als gebruiker wil ik mijn activiteiten op een kaart zien zodat ik overzicht heb waar ik ben geweest.*

**Features:**

- ✅ F2.1.1 – Ophalen van activiteiten via `/athlete/activities` (inclusief paginatie en caching)
- ✅ F2.1.2 – Converteren naar GeoJSON (data wordt direct naar Leaflet-formaat geconverteerd)
- ✅ F2.1.3 – Visualisatie op Leaflet-kaart (inclusief pop-ups met details)
- ✅ F2.1.4 – Kleurcodering per type activiteit (lopen, fietsen, etc.)

---

### 🧩 EPIC 3 – Meerdaagse routes

#### US-3.1 – Groepering van meerdaagse etappes
*Als gebruiker wil ik dat etappes die elkaar geografisch opvolgen gegroepeerd en herkenbaar worden weergegeven.*

**Features:**

- ❌ F3.1.1 – Herkenning van geografische chaining (afstand A.end ≈ B.start ≤ 500m)
- ❌ F3.1.2 – Tijdsperiode negeren (mag maanden/jaren tussen zitten)
- ❌ F3.1.3 – Visuele groepering (kleur/label) van gegroepeerde etappes
- ❌ F3.1.4 – Uitsluiten van "vanuit huis" routes via clustering rond thuisadres
- ❌ F3.1.5 – Unieke ID’s genereren voor gegroepeerde trajecten (bv. “Pieterpad”)

---

### 🟦 EPIC 4 – Tile-overlay & heatmap

#### US-4.1 – Tilesysteem met bezoekfrequentie
*Als gebruiker wil ik een heatmap zien van bezochte gebieden zodat ik mijn exploratie kan volgen.*

**Features:**

- ✅ F4.1.1 – Gridgeneratie op basis van zoomniveau (quadkey/H3/custom)
- ✅ F4.1.2 – Berekening van activiteitspresentie per tile
- ✅ F4.1.3 – Kleurenschaal van tile (donkerder = vaker)
- 🟡 F4.1.4 – Interactieve hover: aantal bezoeken tonen (nog niet geïmplementeerd)
- ✅ F4.1.5 – Automatische tile-resolutie afhankelijk van zoom

---

### 🔎 EPIC 5 – Filtering & interactie

#### US-5.1 – Filteren op type en tijd
*Als gebruiker wil ik kunnen filteren op sporttype en periode zodat ik gericht kan kijken.*

**Features:**

- ✅ F5.1.1 – Filter op sporttype (run, ride, hike, etc.)
- ✅ F5.1.2 – Filter op periode (jaar, maand, handmatig)
- ❌ F5.1.3 – Tekstfilter op activiteitstitel of regio

---

## 5. MVP-scope

De eerste release bevat:

- ✅ EPIC 1: OAuth2-authenticatie + profiel ophalen
- ✅ EPIC 2: Activiteiten op kaart tonen
- ✅ EPIC 4: Tile-overlay met basiskleurfrequentie
- ❌ EPIC 3: Basis meerdaagse routeherkenning (exclusief labeling)

---

## 6. Uitbreidingen

### 🔄 Uitbreiding A – Gamification & hunting

- F6.A.1 – “Nog niet bezocht” tiles markeren
- F6.A.2 – Score per sessie of regio
- F6.A.3 – Leaderboard voor tile-jagers

### 🌍 Uitbreiding B – Tijdslijn & levensloop

- F6.B.1 – Tijdslider met playback van activiteiten
- F6.B.2 – Jaarlijkse highlight routes
- F6.B.3 – Kaartverloop van sportieve ontwikkeling

### 🔗 Uitbreiding C – Route tagging

- F6.C.1 – Manuele tagging van etappes als onderdeel van een traject
- F6.C.2 – Auto-suggest van routeclusters (bv. via OpenStreetMap matching)
- F6.C.3 – Export van gegroepeerde routes als GPX

---

## 7. Open vragen

- Wil je dit als PWA bouwen of in een serverless cloud?
- Wil je lokale opslag van activiteiten of een persistente backend?
- Moet de kaart offline beschikbaar zijn?
- Hoe privacygevoelig zijn thuiscoördinaten en moeten die geblurd?

---

## 8. Bijlagen

- 📄 [Strava API documentatie](https://developers.strava.com/docs/reference/)
- 🌐 [Leaflet.js](https://leafletjs.com/)
- 📐 [H3 geospatial indexing](https://h3geo.org/)
- 🧠 [OAuth2 uitleg](https://oauth.net/2/)
