🧱 Oplossing: herken en isoleer “thuisrondjes”
✳️ Observatie:
Bij activiteiten vanaf thuis geldt vaak:

De start- en eindlocatie liggen dicht bij elkaar (vaak binnen 50 meter)

Er is geen duidelijke progressie van A naar B over meerdere dagen

Het is meestal een lusvormige route (ronde of trainingsrit)

🧠 Strategie voor uitsluiting van thuisactiviteiten in ketenvorming
1. Herken “herkomstclusters” zoals je huis
Stap:
Tel hoe vaak een specifieke locatie voorkomt als startpunt

Als een coördinaat (binnen bv. 100 m radius) > X keer voorkomt, markeer die locatie als “herkomstcluster”

Bijvoorbeeld: [[52.005, 4.612], count: 112] → home

2. Markeer activiteiten waarvan:
startpunt of eindpunt in herkomstcluster valt
én

de route eindigt op (bijna) dezelfde plek als hij begon (cirkelvormig)

Dan zeg je: “Deze activiteit telt niet mee voor ketenvorming van meerdaagse routes.”

🧪 Alternatief of aanvullend:
Bereken de afstand tussen start- en eindpunt: als deze < 250 meter → waarschijnlijk lus

Controleer of het startpunt identiek is aan meerdere andere routes, maar de eindpunten verspreid liggen → waarschijnlijk vanuit huis

⚙️ Concrete filter in je algoritme
js
Copy
Edit
function isLikelyHomeBased(act, homeLocations, radius = 100) {
  return homeLocations.some(home => 
    geoDistance(act.start_latlng, home) < radius
  );
}

function isCircularRoute(act, threshold = 250) {
  return geoDistance(act.start_latlng, act.end_latlng) < threshold;
}
En dan:

js
Copy
Edit
if (isLikelyHomeBased(act, knownHomePoints) && isCircularRoute(act)) {
  // Sla over bij ketenvorming
}
🔧 Hoe bepaal je knownHomePoints?
Optie 1: Automatisch

const homeMap = new Map();
activities.forEach(act => {
  const key = roundCoords(act.start_latlng);
  homeMap.set(key, (homeMap.get(key) || 0) + 1);
});
const knownHomePoints = [...homeMap.entries()]
  .filter(([_, count]) => count > 10) // of 5, of 20, etc.
  .map(([coords]) => parseCoords(coords));

  Optie 2: Laat gebruiker “mijn thuislocatie” opslaan

  🧭 Alternatief: Gebruik progressieve verplaatsing
Een ander filterprincipe is lineaire vooruitgang:

Een meerdaagse route beweegt zich geografisch voort: de eindpunten van elke opeenvolgende activiteit liggen steeds verder uit elkaar

Een vaste lus (zoals woon-werkverkeer of trainingsrondje) blijft terugkomen naar start

Je kunt dan ketenvorming afbreken als:

geoDistance(act_n.start, act_n.end) < 500 // lus

👁️ Visualisatie van uitsluitingen
Laat uitgesloten activiteiten grijs zien op de kaart, of met een stip in plaats van een lijn. Zo blijft het transparant voor de gebruiker waarom iets niet als etappe wordt herkend.

✅ Samenvattend
Probleem	Oplossing
Woonactiviteiten verkeerd gegroepeerd	Herken veelvoorkomende startlocaties
Lusvormige routes verkeerd geïnterpreteerd als lineair	Filter op afstand tussen start en eind
Trainingsritjes ten onrechte gegroepeerd	Combineer locatie-analyse en routevorm
Gebruiker snapt niet waarom iets niet telt	Visualiseer wat je uitsluit