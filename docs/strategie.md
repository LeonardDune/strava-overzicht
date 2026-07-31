# 🎯 Productstrategie — Strava-overzicht

> De leidende koers voor de app: waarom hij bestaat, waarin hij zich onderscheidt,
> en wat we daarom wél en níét bouwen. De uitgewerkte onderbouwing (positionering,
> gewogen features, UI/UX-analyse) staat in het strategie-artifact; dit bestand is
> het beknopte werkdocument-van-record. De concrete roadmap staat in `backlog.md`
> (Deel A → "Strategische koers & roadmap").

## De niche

De app is **geen kaart van je verleden** (zoals Squadrats/VeloViewer) en **geen
generieke routeplanner** (zoals Komoot/Strava). Hij bezet het lege vak ertussen:

> **De doelgerichte ontdekkingsplanner.** Hij sluit de lus:
> jouw historie → een doel (nieuwe tegels · max square · ongereden wegen) →
> een veilige route die op ±5% je streefafstand klopt → rijden → grid werkt bij.

## Waarom verdedigbaar

Het vereist **drie dingen tegelijk**, en die hebben we alle drie al draaien:

1. **Volledige historie** — bezochte tegels (z14/z17) én bezoekfrequentie-heatmap.
2. **Zelf-gehoste costing-engine** — Valhalla, waar we per rit voorkeuren op leggen.
3. **Orienteering/lus-planner** — die er een echte, veilige, afstand-kloppende rit van maakt.

Concurrenten hebben er hooguit twee. Wandrer.earth komt het dichtst in de buurt,
maar blijft vooral scorebord met lichte suggesties.

## Wat we wél doen

- **Signatuur:** routes met voorkeur voor **ongereden wegen** (bezoek-heatmap →
  Valhalla-edgegewichten). Dé feature die niemand compleet heeft.
- **Doelgerichte varianten:** max square laten groeien (✅), regio schoonvegen,
  grensverkenner.
- **"Ride-vibe"-presets** (Rustig · Natuur · Vlot) als *modifier op het doel*,
  niet als losse feature — via Valhalla-costing, lage inspanning.
- **Table-stakes die pijn doen als ze ontbreken:** zoekbalk/geocoding voor
  start/waypoints, en een hoogteprofiel. Daarna ondergrond/wegtype en route-slepen.
- **Exploratie-scorebord** (cherry-pick uit EPIC 6): unieke tegels/maand,
  % regio verkend, ontdekking↔herhaling, max-square-historie — het scorebord dat
  het plannen motiveert.

## Wat we bewust NIET doen

- **EPIC 7 — Segmenten/PR's.** Strava's kernbezit en sociale slotgracht. Verlies.
- **EPIC 8 — Fitness/trainingsbelasting** (CTL/ATL/TSB, FTP, zones). Compleet eigen
  product (intervals.icu, TrainingPeaks). Kost veel en **verwatert de niche** tot
  "nog een sportapp". Precies wat we willen vermijden.
- **POI-browsing / meerdaags** als hoofdzaak — Komoot-terrein. POI minimaal (als
  waypoint); meerdaags alleen ooit als *ontdekkings*-variant.

## Toetssteen

Bij elke nieuwe feature: *versterkt dit de doelgerichte-ontdekkingsniche, of is het
inhaalwerk op Komoot/Strava?* Kracht zit in scherpte, niet in volledigheid.
