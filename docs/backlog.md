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
- ✅ F1.1.3 – Ophalen van atleetprofiel en tonen in UI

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

- ✅ F3.1.1 – Herkenning van geografische chaining (afstand A.end ≈ B.start ≤ 500m)
- ✅ F3.1.2 – Tijdsperiode negeren (mag maanden/jaren tussen zitten)
- ✅ F3.1.3 – Visuele groepering (kleur/label) van gegroepeerde etappes
- ✅ F3.1.4 – Uitsluiten van "vanuit huis" routes via clustering rond thuisadres
- ✅ F3.1.5 – Unieke ID’s genereren voor gegroepeerde trajecten (bv. “Pieterpad”)

---

### 🟦 EPIC 4 – Tile-overlay & heatmap

#### US-4.1 – Tilesysteem met bezoekfrequentie
*Als gebruiker wil ik een heatmap zien van bezochte gebieden zodat ik mijn exploratie kan volgen.*

**Features:**

- ✅ F4.1.1 – Gridgeneratie op basis van zoomniveau (quadkey/H3/custom)
- ✅ F4.1.2 – Berekening van activiteitspresentie per tile
- ✅ F4.1.3 – Kleurenschaal van tile (donkerder = vaker)
- ✅ F4.1.4 – Interactieve hover: aantal bezoeken tonen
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
- ✅ EPIC 3: Basis meerdaagse routeherkenning (exclusief labeling)

---

## 6. Uitbreidingen

# 🧭 Product Requirements Document (PRD)
## Analyse- en Dashboardfunctionaliteit — Strava Map App

### Doel
Deze uitbreiding biedt de gebruiker diepgaande inzichten in hun sportieve gedrag, patronen en voortgang, als alternatief voor betaalde Strava-functies.

---

## 📊 EPIC 1 — Statistische Tijdlijnen

### 1.1 User Story
**Als gebruiker wil ik mijn afstand over tijd zien, zodat ik mijn voortgang kan volgen.**

- ✅ **1.1.1 Grafiek van afstand per week:** Geïmplementeerd als staafdiagram.
- ✅ **1.1.2 Grafiek van afstand per maand:** Geïmplementeerd als staafdiagram.
- ✅ **1.1.3 Grafiek van afstand per jaar:** Geïmplementeerd als staafdiagram.
- ✅ **1.1.4 Rolling average lijn over 4 weken:** Geïmplementeerd als lijn over de staven, alleen beschikbaar in week-weergave.
- ✅ **1.1.5 Vergelijking met voorgaand jaar (overlay):** Geïmplementeerd. Alleen beschikbaar wanneer een specifiek jaar is geselecteerd in de hoofdfilters. Toont data van het voorgaande jaar als een tweede staaf voor directe vergelijking.
- ✅ **Bonus:** De filters voor jaartal en activiteitstype worden nu ook toegepast op de grafiek, waardoor de data consistent is met de kaart.
- ✅ **Bonus:** Caching-probleem opgelost, waardoor de API-calls naar Strava drastisch zijn verminderd en de applicatie sneller laadt.

### 1.2 User Story
**Als gebruiker wil ik weten hoeveel tijd ik besteed aan mijn activiteiten.**

- 1.2.1 Tijd per sessie (gemiddeld, max, min)  
- 1.2.2 Totale tijd per week, maand, jaar  
- 1.2.3 Verdeling actieve vs inactieve dagen per week

---

## 🧠 EPIC 2 — Persoonlijke Patronen

### 2.1 User Story
**Als gebruiker wil ik zien op welke dagen van de week ik het actiefst ben.**

- 2.1.1 Heatmap per weekdag  
- 2.1.2 Aantal sessies per weekdag  
- 2.1.3 Gemiddelde starttijd per dag

### 2.2 User Story
**Als gebruiker wil ik mijn seizoensgebonden gedrag analyseren.**

- 2.2.1 Grafiek per seizoen  
- 2.2.2 Tile-kleur per seizoen  
- 2.2.3 Correlatie met temperatuur (optioneel)

---

## 🗺 EPIC 3 — Ruimtelijke Analyse & Exploratie

### 3.1 User Story
**Als gebruiker wil ik zien hoe ver ik me vanaf huis begeef.**

- 3.1.1 Radiussen van 10km, 50km, 100km om thuislocatie  
- 3.1.2 Gemiddelde afstand vanaf thuis per activiteit  
- 3.1.3 Meest verre punt ooit bereikt

### 3.2 User Story
**Als gebruiker wil ik mijn bezochte gebieden zien.**

- 3.2.1 Tile-overlay van bezochte gebieden  
- 3.2.2 Aantal unieke tiles per maand  
- 3.2.3 Top 10 meest bezochte tiles  
- 3.2.4 Ratio herhaling vs ontdekking

---

## 📌 EPIC 4 — Consistentie & Doelgerichtheid

### 4.1 User Story
**Als gebruiker wil ik weten of ik consistent bezig ben.**

- 4.1.1 Aantal actieve weken op rij  
- 4.1.2 Langste streak  
- 4.1.3 Kalenderweergave met actieve dagen

### 4.2 User Story
**Als gebruiker wil ik mijn doelen en progressie volgen.**

- 4.2.1 Instelbare jaardoelen (afstand/tijd)  
- 4.2.2 Voortgangsbalken per doel  
- 4.2.3 “Op schema / achter / voor” melding

---

## 🔁 EPIC 5 — Vergelijkingen en Trends

### 5.1 User Story
**Als gebruiker wil ik verschillende jaren kunnen vergelijken.**

- 5.1.1 Vergelijking km per maand over jaren  
- 5.1.2 Verschillen in gemiddeld tempo  
- 5.1.3 Tempo-over-tijd grafieken

### 5.2 User Story
**Als gebruiker wil ik inzicht in mijn activiteitentypes.**

- 5.2.1 Verdeling lopen / fietsen / wandelen  
- 5.2.2 Tijd en afstand per type  
- 5.2.3 Frequente wissels tussen types markeren

---

## ✨ EPIC 6 — Narratief en Reflectie

### 6.1 User Story
**Als gebruiker wil ik mijn sportieve hoogtepunten zien.**

- 6.1.1 Langste afstand ooit  
- 6.1.2 Grootste hoogtemeters  
- 6.1.3 Langste sessie per type

### 6.2 User Story
**Als gebruiker wil ik persoonlijke herinneringen krijgen.**

- 6.2.1 “Vandaag X jaar geleden”-notificaties  
- 6.2.2 Herinnering aan start van bekende routes  
- 6.2.3 Jubilea (100e activiteit, 1000e km, etc.)

---

## 🧭 EPIC 7 — Suggesties & Slimme Analyse

### 7.1 User Story
**Als gebruiker wil ik slimme suggesties krijgen voor nieuwe routes.**

- 7.1.1 Detectie van frequent gebruikte routes  
- 7.1.2 Suggestie voor onontdekte tiles  
- 7.1.3 “Probeer deze uitbreiding van je standaardrondje”

### 7.2 User Story
**Als gebruiker wil ik voorspellingen en tips krijgen.**

- 7.2.1 Voorspelling afstand deze maand o.b.v. vorige  
- 7.2.2 Suggestie voor opbouw na rustperiode  
- 7.2.3 Detectie van blessuregevoelige periodes

---

## 🎥 EPIC 8 — Visualisatie & Beleving

### 8.1 User Story
**Als gebruiker wil ik mijn geschiedenis visueel beleven.**

- 8.1.1 Animatie van tile-overlay per jaar  
- 8.1.2 Route-animatie (stippende lijn over tijd)  
- 8.1.3 Muzikale weergave: toonhoogte per km/week

---

# 📋 Backlog — Segmentanalyse & Fitnessanalyse (Strava Map App)

---

## 🏁 EPIC 9 — Segmentanalyse & PR-targeting

### 9.1 User Story – PR-overzicht
**Als gebruiker wil ik een overzicht van mijn segment-PR’s met details, zodat ik strategisch mijn prestaties kan verbeteren.**

- 9.1.1 Toon lijst met alle segmenten waarop ik een PR heb
- 9.1.2 Toon datum waarop PR is behaald
- 9.1.3 Toon aantal pogingen per segment
- 9.1.4 Toon mijn positie in de KOM-ranking per segment
- 9.1.5 Toon tijdsverschil tot de KOM of volgende positie
- 9.1.6 Voeg sorteeropties toe:
  - op aantal pogingen (aflopend)
  - op PR-datum (oudste eerst)
  - op frequentie van bezoek aan het segment

### 9.2 User Story – Targetbare PR’s
**Als gebruiker wil ik snel zien welke oude PR's ik opnieuw zou kunnen aanvallen.**

- 9.2.1 Detecteer PR’s ouder dan X maanden
- 9.2.2 Detecteer of ik recent vaak over het segment ben gegaan
- 9.2.3 Markeer segmenten die voldoen aan beide condities als “targetable”
- 9.2.4 Toon lijst van “targetable PR’s”
- 9.2.5 Koppeling naar bijbehorende activiteiten
- 9.2.6 Mogelijkheid om segmenten te "markeren als doel"

### 9.3 User Story – Segmentprogressie
**Als gebruiker wil ik zien hoe mijn prestaties op segmenten zich ontwikkelen.**

- 9.3.1 Genereer tijdreeks van pogingen per segment
- 9.3.2 Grafiek met PR-tijd versus datum
- 9.3.3 Toon optioneel metadata: gebruikte fiets/schoenen, gevoel, notities

---

## 🧬 EPIC 10 — Fitnessanalyse & Trainingsbelasting

### 10.1 User Story – Basisdata over tijd
**Als gebruiker wil ik mijn trainingsvolume kunnen volgen over weken, maanden en jaren.**

- 10.1.1 Toon km per week/maand/jaar
- 10.1.2 Toon duur per week/maand/jaar
- 10.1.3 Toon aantal activiteiten per type (lopen/fietsen/etc.)

### 10.2 User Story – Hartslaganalyse (indien beschikbaar)
**Als gebruiker wil ik zien hoe mijn hartslag zich ontwikkelt om mijn cardiovasculaire belasting te volgen.**

- 10.2.1 Gemiddelde/max hartslag per activiteit
- 10.2.2 Tijd in hartslagzones (indien zones ingesteld)
- 10.2.3 TRIMP-achtige trainingsbelasting score
- 10.2.4 Detectie van hartslagdrift (efficiëntieverlies bij duurlopen)
- 10.2.5 Grafiek hartslagbelasting per week

### 10.3 User Story – Vermogensanalyse (indien powermeter)
**Als fietser wil ik mijn vermogen kunnen analyseren zodat ik mijn output kan optimaliseren.**

- 10.3.1 Toon power duration curve (5s – 60min)
- 10.3.2 Schat FTP op basis van max 20-min vermogen
- 10.3.3 Genereer vermogen-gewichtsverhouding over tijd
- 10.3.4 Efficiëntie-index: vermogen t.o.v. hartslag

### 10.4 User Story – Trainingsbelasting en herstel
**Als gebruiker wil ik zien hoe zwaar mijn trainingen zijn en of ik voldoende herstel neem.**

- 10.4.1 TRIMP- of TSS-benadering via afstand en intensiteit
- 10.4.2 Sessie-RPE optie (manueel)
- 10.4.3 Grafiek met CTL / ATL / TSB (fitness, fatigue, form)
- 10.4.4 Kalenderweergave van zware weken

### 10.5 User Story – Efficiëntie & tempo-indicatoren
**Als loper of fietser wil ik weten hoe efficiënt ik beweeg bij verschillende omstandigheden.**

- 10.5.1 Gemiddeld tempo per hartslagzone
- 10.5.2 Analyse stijgingspercentage vs tempo
- 10.5.3 Cadans-analyse (lopen)
- 10.5.4 Berekening energieverbruik (geschat)

### 10.6 User Story – Lange termijn trends
**Als gebruiker wil ik trends over jaren zien om progressie of plateaus te herkennen.**

- 10.6.1 Jaarlijkse progressie in PR’s, max vermogen, max HR, etc.
- 10.6.2 Detectie van stagnatie (geen vooruitgang over 3-6 maanden)
- 10.6.3 Highlight maanden met uitzonderlijke prestaties

### 10.7 User Story – Creatieve inzichten
**Als gebruiker wil ik nieuwe inzichten uit mijn data halen die ik anders over het hoofd zie.**

- 10.7.1 Polarisatie-analyse (rustig vs intensief %)
- 10.7.2 “Zwaarste trainingen ooit” op basis van gecombineerde metrics
- 10.7.3 Trainingen clusteren op patroon
- 10.7.4 Heatmaps van intensiteit over routes (bv. hartslagkleur op segment)



## ✅ MVP Feature Suggestie

**Selectie voor eerste release:**

- 1.1.1 Grafiek van afstand per week  
- 1.2.2 Totale tijd per maand  
- 2.1.1 Heatmap per weekdag  
- 3.2.1 Tile-overlay met kleur op intensiteit  
- 4.2.1 Instelbare jaardoelen  
- 5.2.1 Verdeling activiteitentypes  
- 6.1.1 Langste rit ooit

---

## Toekomstige uitbreidingsopties
- Integratie met weerdata en gevoelstemperatuur
- Export als PDF of afbeelding
- Upload naar Mastodon / social media
- AI-commentaar op voortgang
