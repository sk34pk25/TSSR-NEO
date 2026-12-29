# Audit du depot TSSR NEO — 2026-12-29

**Depot :** `sk34pk25/TSSR-NEO` (public) — **commit audite :** `e690948` (`main`, 15 decembre 2026)
**Methode :** lecture de l'arborescence complete (683 entrees), des documents fondateurs et des
configurations ; analyse statique du code (recherches ciblees) ; historique Git ; etat GitHub
(branches, pull requests, executions CI, Pages).

> **Limite de l'audit.** L'environnement d'audit n'a ni reseau ni dependances installees :
> `npm run verify`, `npm run build` et la campagne de bout en bout n'ont **pas** ete rejoues.
> Les constats portent sur l'etat du depot, pas sur une execution locale.

---

## 1. Carte d'identite du depot

| Element | Valeur |
| ------- | ------ |
| Langue principale | TypeScript — 164 fichiers `.ts/.tsx` hors tests, 41 266 lignes |
| Tests | 34 fichiers, 453 cas declares (`it`/`test`) — 9 359 lignes |
| Fichiers versionnes | 574 fichiers (683 entrees d'arbre) pour 48,8 Mo |
| Poids | `docs/` 20 Mo (captures d'audit), `assets/` 20 Mo (3D, Linux v86), `tests/` 4,8 Mo |
| Paquets | 27 paquets npm du workspace, tous en 0.1.0 |
| Licence | MIT annoncee (README, package.json) — fichier LICENSE absent avant cet audit |
| Branche par defaut | `main` (dernier push 15 dec 2026) |
| GitHub Pages | actif, source GitHub Actions, https, en ligne |
| Fork / etoiles / issues humaines | 0 / 0 / 0 — les 10 issues ouvertes sont des PR Dependabot |

Plus gros fichiers : `core/rendering/src/campus.ts` 3 252 lignes (117 Ko), `core/rendering/src/three-renderer.ts` 2 822 (110 Ko),
`apps/web/src/components/Campus3D.tsx` 1 410 (53 Ko), `apps/web/src/postes/bridge.ts` 797, `simulation/systems/src/shell/bash.ts` 827.

---

## 2. Ce qui va bien

- **Architecture disciplinee** : couches declarees, alias centralises (`config/aliases.ts`),
  controle automatise des frontieres et des cycles (`scripts/check-architecture.mjs`), emballage 3D
  isole derriere `core/rendering`.
- **TypeScript serieux** : `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noUnusedLocals`. Aucun `@ts-ignore` / `@ts-expect-error`, environ 22 occurrences de `any`
  (surtout dans les contrats Zod) et 7 `eslint-disable`.
- **Principes tenus** : 0 TODO/FIXME, aucun `innerHTML`, `eval`, `dangerouslySetInnerHTML` ni
  `document.write` dans le code source ; `console.log` seulement dans les scripts.
- **Documentation riche** : 16 documents (architecture, ADR, accessibilite, securite, tests, deploiement)
  plus des audits passes captures a l'appui.
- **Portes de qualite** : `verify` (types, lint, architecture, tests), build, budgets de performance
  chiffres et bloque en CI, e2e + axe + fumee sur la production. La CI est deja pensee comme un
  garde-fou de publication (concurrency, permissions minimales, artefact de rapport en echec).
- **Budget et demarche** : budget JS initial 320 Ko, budget total 13 700 Ko redefini en decembre,
  service worker a cache versionnee et precache genere a la construction.
- **Traitement des assets** : licences et notices tierces fournies (`THIRD_PARTY_NOTICES.md`,
  `assets/linux/SOURCES.md`), modèles 3D sous licence verifiee.

---

## 3. Constats

### 3.1 Eleves

| # | Constat | Preuve | Effet |
| - | ------- | ------ | ----- |
| E1 | **Documentation de pilotage figee au 10 sept 2026** | `docs/project-state.md` : « Derniere mise a jour : 2026-09-10 (… V0.5) » ; or 39 commits suivants, derniers le 15 dec | Les chiffres (252 tests, budgets, limites) ne decrivent plus le depot ; le poste Linux v86, les personnages LLM et la refonte V4 n'y figurent pas |
| E2 | **CI instable** | Sur les 25 dernieres exécutions de `main` : 8 succes (32 %), 9 echecs (36 %), 8 annulees (32 %). Dernier echec #84 le 15 dec ; #85 (relance) passe en 24 min 11 s. Le message du commit e690948 cite lui-meme « e2e instable » | gate rouge ou rejouee a la main, confiance reduite dans la porte de publication |
| E3 | **10 PR Dependabot ouvertes depuis sept.–oct. 2026, jamais traitees** | #1 #2 #3 #4 #13 (actions : checkout 4→7, setup-node 4→7, upload-artifact 4→7, upload-pages-artifact 3→5, deploy-pages 4→5) ; #6 #7 #8 #9 #14 (vite/plugin-react, react 18→19, @eslint/js 9→10, @types/node 22→26, outils de dev) | retards de versions majeures, bruit permanent dans la liste des PR, risque de securite sur les dependances |
| E4 | **LICENSE annoncee, absente** | README « Licence MIT », package.json `"license": "MIT"`, THIRD_PARTY_NOTICES « publie sous licence MIT » ; aucun fichier LICENSE a la racine | licence juridiquement incertaine pour un depot public | 
| E5 | **Pas de SECURITY.md ni de CONTRIBUTING.md** | Arborescence racine | pas de canal de signalement, pas de mode d'emploi de contribution |

### 3.2 Moyens

| # | Constat | Preuve |
| - | ------- | ------ |
| M1 | **Le document securite/confidentialite ignore les telechargements du LLM** | `docs/security-privacy.md` affirme « aucun point de collecte distant n'est configure ». Or `apps/web/src/llm/moteur-local.ts` charge `@huggingface/transformers@4.3.2` depuis `cdn.jsdelivr.net` et un modele `onnx-community/Qwen3-0.6B-ONNX-OPT` (~355 Mo WebGPU, ~403 Mo WASM) depuis Hugging Face. L'inference est bien locale, mais l'affirmation est incomplete |
| M2 | **`docs/testing.md` perime** | sa section « Lacunes assumees » liste les composants React, l'accessibilite, les captures et le service worker comme non couverts alors que la phase 3 les couvre et que `tests/ui/` existe |
| M3 | **README faux sur le nombre de commandes** | il annonce « 35 commandes de type bash » ; `simulation/systems/src/shell/bash.ts` en declare 41 (les 28 cmdlets PowerShell, eux, sont exacts) |
| M4 | **Versions incoherentes** | `project-state.md` : « Version du Core : 0.5.0 » ; l'application affiche `CORE_VERSION = '0.1.0'` (session.ts) et tous les package.json sont en 0.1.0 |
| M5 | **Trois fichiers portent l'essentiel du rendu** | campus.ts 3 252 lignes, three-renderer.ts 2 822, Campus3D.tsx 1 410 : revue et tests difficiles |
| M6 | **Depot lourd pour l'usage** | 48,8 Mo versionnes, dont 20 Mo de captures (docs/audit) et 20 Mo d'assets ; chaque clone les prend |
| M7 | **CI perfectible** | pas de `format:check` (prettier configure mais non verifie en CI) ; pas de plafond `timeout-minutes` ; actions epinglees par tag majeur et non par SHA ; `setup-node cache: npm` et `npm ci --cache .npm-ci-cache` ne pointent pas sur le meme cache ; le cache de couverture n'est pas exploite (`apps/web` exclu de coverage) |
| M8 | **Branches** | outres `main` : `personnages-rocketbox`, `sauvegarde-avant-refonte-2026-12-12` et 10 branches Dependabot |
| M9 | **Pas de sujets GitHub ni de homepage** | `github_get_repo` : topics [], homepage null alors que le site est en ligne |

### 3.3 Faibles / observations

- 7 `eslint-disable` (Campus3D, CampusInteraction, Hardware3D, PosteLinux x2, cadrage, TrainerView) : vérifier que chacun reste justifie.
- Mixed style documentaire : la plupart des docs sont sans accents, les plus recentes (llm-personnages.md) accentuees.
- Les textes de l'application sont 100 % francais ; les contrats acceptent le multilingue (deja assume dans project-state).
- `docs/audit/` conserve les campagnes v0.3, v0.4 et v0.5 : historique utile mais volumineux.

---

## 4. Plan d'action priorise

1. **P0 — Redonner a la documentation sa valeur de reference** : mettre a jour `project-state.md` et
   `roadmap.md` (fait dans cette branche), dater tout ajout, et terminer la reconciliation
   (chiffres de tests, budget, version du Core).
2. **P0 — Stabiliser la CI** : rejouer et etiqueter les tests e2e intermittents, corriger la cause
   (cadence du campus en rendu logiciel, deja documentee dans playwright.config.ts), puis rouvrir la
   porte. Examiner #84 / #78 / #70 / #69 / #68 / #67 / #66 / #63 pour separer flottement et vraie regression.
3. **P1 — Traiter les PR Dependabot** : fusionner d'abord les montees d'actions (verifiees par la CI),
   puis React 19 (chantier a part, avec @types et plugin-react), puis les outils.
4. **P1 — Mettre a jour `security-privacy.md`** pour decrire les ressources chargees depuis le CDN
   et le modele local (fait ici), et plus largement replacer « aucun point de collecte » dans son contexte.
5. **P2 — Hygiene** : sujets GitHub, homepage, .gitattributes (fait ici), envisager de deplacer
   les captures d'audit hors du depot (Release/artefacts), contribuer des breakpoints de couverture.
6. **P2 — Code** : decouper progressivement campus.ts / three-renderer.ts ; verifier les
   `eslint-disable` un par un ; harmoniser les accents dans les documents.

---

## 5. Corrections livrees dans cette branche

- `LICENSE` — texte MIT standard (annonce dans le README).
- `SECURITY.md` — canal de signalement et perimetre de securite.
- `CONTRIBUTING.md` — mise en route, portes de qualite, conventions.
- `.gitattributes` — fins de ligne, binaires, fichiers tiers exclus des statistiques.
- `docs/audit-repo-2026-12-29.md` — ce rapport.
- `docs/project-state.md` — releve de mise a jour du 29-12-2026 (section dediee) et correction de la date d'en-tete.
- `docs/roadmap.md` — ajout de la phase 6 quinquies (livraisons decembre 2026).
- `docs/security-privacy.md` — section sur les ressources chargees depuis l'exterieur.
- `docs/testing.md` — section « Lacunes assumees » remise a jour.
- `README.md` — commandes bash (41) et mention du dialogue libre / postes Linux.
- `.github/dependabot.yml` — groupe unique pour les actions, limite de PR relevee.

> Toutes ces modifications sont documentaires, sauf la configuration Dependabot.
> Elles ne touchent ni le code de simulation, ni le rendu, ni les tests.
