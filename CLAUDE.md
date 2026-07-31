# Werkafspraken voor deze repo

## Branch-strategie (hard, altijd volgen)

Deze repo werkt met een vaste branch-hiërarchie. Volg die **altijd**; wijk er
nooit stilzwijgend van af.

- **Elke Epic/Fase** krijgt een eigen branch, afgetakt van `main`
  (bv. `epic/planner-herindeling`).
- **Features** binnen een Epic gaan op een subbranch daarvan
  (bv. `feat/planner-sfeer-chips`), niet rechtstreeks op de Epic-branch.
- **Fixes en chores** krijgen óók hun eigen branch (bv. `fix/...`, `chore/...`),
  nooit gemengd in een feature-branch.
- **Nooit rechtstreeks op `main` committen.** `main` is productie: een push
  naar `main` triggert Coolify om te bouwen en te deployen.

### PR-stroom

```
feature-subbranch  --PR-->  epic/fase-branch   (integratietest)
epic/fase-branch   --PR-->  main               (pas als de Epic getest is)
main               --push-->  Coolify bouwt + deployt
```

CI (`.github/workflows/ci.yml`) draait op elke push behalve `main` en op elke
PR. Zie `DEPLOYMENT.md` voor de volledige deploy-opzet.

### Als een opgelegde branchnaam botst met deze strategie

Krijg je (bv. via sessie-config) een vaste branchnaam opgelegd die niet in deze
hiërarchie past, of die naar een verouderde staat wijst? **Meld dat expliciet
aan de gebruiker vóór je verder bouwt** — volg de opgelegde naam niet zwijgend.

## Backlog bijhouden (verplicht bij elke wijziging)

`docs/backlog.md` is de **centrale administratie** (Roadmap + feature-backlog per
epic, statuslegenda ✅/🟡/❌/🔴). Werk die **altijd** bij als onderdeel van het werk,
niet achteraf:

- Nieuw werk → leg het vast als feature onder de juiste epic (of maak een nieuwe
  epic) met een status.
- Werk af of onderweg → zet de status om (✅/🟡) en verwijs naar de PR.
- Houd kruisverwijzingen tussen samenhangende epics kloppend.

De backlog-bijwerking die een feature administreert hoort **in de PR van die
feature** (dat is deel van de feature, geen losse chore).

## Checks vóór elke PR

- `npm run typecheck` — schoon
- `npm run build` — slaagt
- `npm test` — alles groen
