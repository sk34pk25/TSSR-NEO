# Etat du projet TSSR NEO

> Ce document est la memoire du projet. Il ne contient **aucun secret**.
> Il doit toujours etre verifie contre le depot reel avant d etre cru sur parole.

**Derniere mise a jour :** 2026-12-29 (audit du depot — voir « Mise a jour du 29 decembre 2026 » en fin de document)
**Version du Core :** 0.5.0 (jalon documentaire ; la constante `CORE_VERSION` affichee dans Diagnostics reste 0.1.0)
**Version des contrats :** 1
**Version de l API Core exposee aux modules :** 1.0.0

---

## Statut general

Fondations construites et verifiees de bout en bout. L application est fonctionnelle en local :
un parcours complet de diagnostic, de reparation et de documentation a ete execute dans un navigateur reel.

**Production en ligne :** https://sk34pk25.github.io/TSSR-NEO/

Le depot public est `sk34pk25/TSSR-NEO`. Le pipeline d integration continue passe toutes ses portes
et publie automatiquement sur GitHub Pages depuis `main`.

---

## Implemente et verifie

### Contrats (`core/contracts`)

Schemas Zod versionnes pour : primitives reseau, competences, topologie, systemes, Active Directory,
virtualisation, cloud, materiel, gestion des services, assertions, missions, monde, evenements,
progression, sauvegardes, instantanes, connaissances, modules, configuration, synchronisation, export.

DSL d assertions : 28 types de verifications executables, composables par `all` / `any` / `not`.

### Simulation

| Paquet               | Etat                                                                                                                                                                                                      |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sim-network`        | complet et teste : IPv4, VLAN, ARP, routage, pare-feu, NAT, DNS, DHCP avec relais, arbre recouvrant, routage dynamique, fondation IPv6 avec decouverte de voisins, ping, traceroute, console d equipement |
| `sim-systems`        | complet et teste : systeme de fichiers, droits POSIX et ACL, comptes, services, terminal bash et PowerShell                                                                                               |
| `sim-itsm`           | complet : matrice de priorite, delais, incidents majeurs, changements avec regles d approbation                                                                                                           |
| `sim-monitoring`     | complet : sondes contre l etat reel, alertes, correlation                                                                                                                                                 |
| `sim-hardware`       | complet : brassage creant de vrais liens, LED derivees, pannes de composants                                                                                                                              |
| `sim-backup`         | complet : copie reelle, integrite, chaines incrementales, restauration et test de restauration                                                                                                            |
| `sim-virtualization` | fonctionnel : capacite, contention, instantanes, clones, panne d hote                                                                                                                                     |
| `sim-cloud`          | fonctionnel : hierarchie, provisionnement, couts simules, audit d exposition                                                                                                                              |
| `sim-deployment`     | fonctionnel : deploiement de masse, echecs controles, retour arriere                                                                                                                                      |
| `sim-remote`         | fonctionnel : sessions dependant du DNS, du routage, du pare-feu et des droits                                                                                                                            |
| `sim-world`          | facade unique composant tous les moteurs                                                                                                                                                                  |

### Core

| Paquet           | Etat                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| `events`         | generateur deterministe, empreintes, bus d evenements avec journal, horloge simulee                                |
| `evaluation`     | evaluateur d assertions, score multidimensionnel                                                                   |
| `mission-engine` | variantes parametriques, registre de scenarios, deroulement de mission, indices, evenements dynamiques, debrief    |
| `storage`        | adaptateurs memoire et IndexedDB, sauvegardes scellees, instantanes, reprise apres incident, export/import verifie |
| `progression`    | experience, niveaux, rangs, badges, maitrise, repetition espacee, difficulte adaptative, prerequis                 |
| `rendering`      | detection de capacites, profils de qualite, vue reseau, scene 3D et campus                                         |
| `permissions`    | politique serialisable, refus prioritaire, portee par proprietaire et par groupe, prise de controle a usage unique |
| `sync`           | file persistante, idempotence, tentatives espacees, fusion de conflit sans perte, fournisseur HTTP reel            |
| `audio`          | quatre bus sur Web Audio, sons synthetises, six lits d ambiance transitables, degradation propre                   |
| `classroom`      | cohorte locale, analyses de competences et de missions, points faibles classes                                     |
| `rendering`      | abstraction Scene3D, implementation Three.js chargee paresseusement, campus, materiel, controleur de camera        |
| `rendering` (V2) | bibliotheque de materiaux, kit modulaire instancie, compaction des boites de meme materiau                        |
| `rendering` (V4) | registre d assets glTF, chargeur avec repli, variation deterministe, materiel actif, personnages et dialogues     |
| `rendering` (V5) | espace marchable partage, chemins en A*, vie des personnages, aretes adoucies                                    |
| `audio` (V5)     | musique generative originale, treize sons courts, ambiance a distance, attenuation pendant la parole             |

### Savoir

`knowledge` : index BM25 local, tolerance aux fautes par distance de Damerau-Levenshtein,
graphe de connaissances, detection de cycles, recommandations, generation de sessions de revision.

`nova` : mentor deterministe hors ligne, regles socratiques par type d assertion, reponses issues des
fiches du module, presence decroissante avec l experience, observations proactives.

### Application

Navigation ramenee a **trois lieux** : Accueil, Parcours, NEO Systems. Une quatrieme entree
apparait le temps d une intervention, parce qu elle a alors un contenu reel. Le Parcours
presente notions, interventions et revisions dans une progression ordonnee ; les fiches
s ouvrent dans un tiroir, sans changer d ecran. Les anciennes adresses dupliquees ramenent
vers la destination unique.

Prise en main en quatre etapes au premier passage, rejouable depuis les reglages. Accueil qui
propose une seule suite, deduite de l etat reel du profil et du deroulement en cours. Ecrans de
supervision, tickets, cockpit formateur, reglages, diagnostics et « A propos » atteignables sans
occuper la barre. Centre de commande `Ctrl+K`. Mode developpeur pour les mesures de rendu.
PWA installable avec service worker a cache versionne. Frontiere d erreur : aucun ecran blanc.

### Module de demonstration

`neo-training-lab` : site complet (commutateur, routeur inter-VLAN, serveur d infrastructure, deux postes),
mission a solutions multiples, deux variantes parametriques, quatre competences, six fiches de connaissances.

---

## Tests

**252 tests unitaires et d interface**, plus les verifications de bout en bout
sur cinq configurations, tous au vert.

| Fichier                              | Portee                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| `tests/network-engine.test.ts`       | segmentation VLAN, routage, filtrage, DNS, DHCP, determinisme                   |
| `tests/network-advanced.test.ts`     | relais DHCP, arbre recouvrant, routage dynamique, IPv6 et decouverte de voisins |
| `tests/terminal.test.ts`             | droits, tubes, redirections, elevation, coherence avec le reseau                |
| `tests/mission-training-lab.test.ts` | contrats, variantes, deroulement, solutions alternatives, echec, score          |
| `tests/core-services.test.ts`        | sauvegarde, reprise, progression, connaissances, NOVA                           |
| `tests/hardware-3d.test.ts`          | campus, collisions, materiel derive de la simulation, brassage                  |
| `tests/campus-direction-artistique.test.ts` | criteres visuels, silhouettes, presence humaine, materiel actif        |
| `tests/camera-campus.test.ts`        | inertie, rotation au clavier, modes, releve et restitution de position          |
| `tests/assets-3d.test.ts`            | presence, poids, licences et echelle des modeles importes                       |
| `tests/e2e/agent-joueur.spec.ts`     | parcours simules : debutant et intervention complete                            |
| `tests/navigation-campus.test.ts`    | espace marchable, trajets entre zones, placement et vie des personnages         |
| `tests/camera-campus.test.ts`        | inertie, rotation au clavier, modes, releve et restitution de position          |
| `tests/e2e/appareil.spec.ts`         | blocage tactile et absence de telechargement lourd                              |
| `tests/e2e/parcours-complet.spec.ts` | premiere visite entiere, du premier clic au retour dans le campus               |
| `tests/subsystems.test.ts`           | permissions, synchronisation, audio, cockpit formateur                          |
| `tests/ui/components.test.tsx`       | panneaux React et accessibilite en environnement DOM                            |
| `tests/e2e/parcours.spec.ts`         | fumee, parcours complet, accessibilite, captures visuelles                      |

Voir `docs/testing-e2e.md` pour la campagne de bout en bout et le statut des
captures visuelles.

### Verification manuelle en navigateur

Effectuee sur le serveur de developpement, dans un navigateur reel :

- parcours complet de la mission de demonstration, du diagnostic a la documentation du ticket,
  avec six objectifs sur six valides et un debrief multidimensionnel ;
- le terminal refuse bien une commande non implementee et affiche l adressage reel ;
- la console d equipement revele l ecart de VLAN et le corrige sur la topologie ;
- les douze ecrans se rendent sans erreur, y compris les replis honnetes lorsqu aucune
  infrastructure n est chargee ;
- aucun debordement horizontal en disposition etroite, la mise en page passe en une colonne.

**Non verifiable dans cet environnement :** l enregistrement du service worker echoue dans le
navigateur integre de l outil de developpement, qui bloque la recuperation du script. Le fichier est
pourtant servi correctement en `text/javascript`. Le fonctionnement hors ligne doit donc etre
confirme sur un navigateur classique ou apres publication.

---

## Performance

Construction de production, tailles compressees :

| Element                        | Mesure   | Budget  | Marge |
| ------------------------------ | -------- | ------- | ----- |
| JavaScript initial             | 158,1 Ko | 320 Ko  | 51 %  |
| CSS initial                    | 3,8 Ko   | 60 Ko   | 94 %  |
| Chargement initial, total      | 163,5 Ko | 400 Ko  | 59 %  |
| Moteur 3D, charge a la demande | 119,4 Ko | 200 Ko  | 40 %  |
| Tout le contenu servi          | 291,8 Ko | 1200 Ko | 76 %  |

Le moteur graphique forme un bloc separe : il n est telecharge qu a l ouverture
du campus ou de la vue materielle, et n est pas precache lors de la premiere
visite. Le budget distingue explicitement le chemin critique des blocs
paresseux, sans quoi une regression sur le chargement initial passerait inapercue.

## Securite et confidentialite

- Aucun secret dans le depot, aucune variable d environnement sensible requise.
- Aucun traqueur, aucune publicite, aucune donnee personnelle collectee.
- La telemetrie technique reste locale ; aucun point de collecte distant n est configure.
- La simulation n accede jamais a la machine reelle ni au reseau local de l utilisateur.
- Supabase n est pas active : la plateforme fonctionne integralement en local-first.

---

## Etat du deploiement

| Element              | Etat                                                                     |
| -------------------- | ------------------------------------------------------------------------ |
| Depot GitHub         | `sk34pk25/TSSR-NEO`, public (Pages exige un depot public en offre libre) |
| Branche principale   | `main`, historique complet pousse, tag `core-0.1.0-baseline`             |
| Integration continue | verte des la premiere execution, toutes portes passees                   |
| GitHub Pages         | actif, source « GitHub Actions »                                         |
| URL de production    | https://sk34pk25.github.io/TSSR-NEO/                                     |
| Sous-chemin          | verifie : routes, ressources, manifeste et service worker                |

### Verification sur l URL de production

- les douze routes se rendent sans erreur sous le sous-chemin `/TSSR-NEO/` ;
- le service worker s enregistre et s active, portee `/TSSR-NEO/` ;
- les douze ressources livrees sont precachees des le **premier** chargement ;
- toutes les ressources referencees par la coquille sont servables depuis le cache seul :
  un lancement hors ligne aboutit ;
- la version de cache est derivee du contenu et invalide automatiquement l ancienne.

**Anomalie trouvee et corrigee sur production :** les ressources n etaient mises en cache qu au
second chargement, ce qui aurait fait echouer un tout premier lancement hors ligne. Un greffon de
construction injecte desormais la liste reelle des fichiers livres dans le service worker.

## Limitations reelles connues

1. **Le banc d essai 3D n a tourne que sur une machine** (Apple M2). La
   degradation sur materiel modeste et sur mobile reste a mesurer.
2. **Le routage IPv6 entre prefixes n est pas simule.** Adressage, lien-local,
   auto-configuration et decouverte de voisins le sont ; le message d erreur
   annonce lui-meme cette limite.
3. **L arbre recouvrant est une abstraction** : racine elue, ports bloques,
   boucle neutralisee. L echange de trames de configuration n est pas reproduit.
4. **Le routage dynamique est une abstraction a vecteur de distance** : pas de
   temporisateurs ni de format de message propre a un protocole existant.
5. **Aucun service de synchronisation n est configure.** Le fournisseur HTTP est
   du code reel et fonctionnel, mais sans point de service il se declare
   indisponible et la file attend sans perte.
6. **Le cockpit formateur ne connait que cet appareil.** Les profils de
   demonstration sont signales comme tels et ne peuvent pas etre confondus avec
   des apprenants reels.
7. **Les captures visuelles ne sont pas une porte de publication** : un rendu
   Linux et un rendu macOS different toujours. Elles sont versionnees par
   plateforme et comparees a la demande.
8. **Pas de multijoueur ni de mode classe en direct.**
9. **Internationalisation partielle** : les contrats acceptent des textes
   multilingues, l interface est uniquement en francais.
10. **Aucun vrai cours pedagogique.** Le NEO Training Lab reste le seul module
    visible ; il valide le Core, il ne l enseigne pas.
11. **La plateforme est reservee a l ordinateur.** Sur un ecran tactile, elle
    affiche une explication et ne telecharge rien : le campus se parcourt au
    clavier et le materiel s inspecte au pointeur. L architecture permet de
    retablir ces plateformes plus tard.
12. **Les personnages restent stylises et anguleux.** Aucune source librement
    telechargeable ne fournit a la fois un humain aux proportions credibles et
    le jeu complet d animations necessaire, sous licence non ambigue.
13. **Les materiaux restent des couleurs unies**, sans texture ni carte de
    rugosite, et l eclairage n utilise pas d environnement image.
14. **Les personnages ne s evitent pas entre eux** : deux itineraires qui se
    croisent peuvent se traverser.
15. **Les tickets et la supervision restent des destinations autonomes.** Elles
    ne sont pas encore rattachees a un ecran, a une piece ou a un moment.
16. **Une intervention commence toujours par un ecran de travail**, jamais par
    un ticket recu dans les locaux.
17. **NOVA n existe que dans l ecran d intervention.** Elle n est pas le fil
    rouge de l experience.
18. **Une baie se consulte mais ne se manipule pas** : ouvrir, zoomer, brancher
    et debrancher restent a faire.
19. **Le systeme de composants n est pas generalise** : une partie de
    l application pose encore ses reglages de style dans le balisage.

## Etat des documents prives

Aucun document source prive n a ete fourni, utilise ou publie.

---

## Prochaine action recommandee

Poursuivre la phase 6 bis, dans cet ordre :

1. **textures et eclairage** : materiaux avec relief, environnement image,
   ce qui reste le principal ecart avec un simulateur moderne ;
2. **personnages** : reprendre la question des modeles des qu une source
   librement telechargeable offre proportions credibles et animations completes ;
3. **rendre une baie manipulable** : ouvrir la porte, brancher et debrancher un
   cordon, avec effet reel sur l etat simule ;
4. **rattacher tickets et supervision a des objets** du monde.

Le premier vrai cours pedagogique reste attendu via le
`TSSR NEO Course Builder Master Prompt`. Le Core est pret a le recevoir.

Deux chantiers restent ouverts sans dependance :

1. mesurer le banc d essai 3D sur du materiel modeste et sur mobile, afin de
   completer l ADR 0002 sur la degradation ;
2. brancher un service de synchronisation reel, la file et la fusion de conflit
   etant deja testees.


---

## Mise a jour du 29 decembre 2026

> Section ajoutee lors de l'audit du depot (voir `docs/audit-repo-2026-12-29.md`).
> Les sections precedentes, figees au 2026-09-10 (V0.5), n'ont pas ete reecrites.

**Ce qui a change depuis le 2026-09-10** (39 commits, jusqu'au 15 decembre 2026) :

| Domaine | Livraison | Repere |
| ------- | --------- | ------ |
| Campus 3D | refonte V3 puis V4 : portes automatiques, exterieur hybride, AZERTY et manettes, objets instancies, textures harmonisees, objets aux murs | commits 28dd652, 7cf94ee |
| Postes | un vrai mini Linux par poste (emulateur v86, noyau Buildroot, 41 commandes bash), relie au campus | commits ef1c2ab, c73edcb, d5aaa24 |
| Personnages | dialogue libre ecrit ; bibliotheque locale du cours ; Qwen3-0.6B local (ONNX, WebGPU q4f16 ~355 Mo ou WASM q4 ~403 Mo) ; micro et modele distant retires | commits 0b18c76, 54e436d, a2f7c2c |
| Correctifs | DHCP atomique sous charge, pilotage du campus, AZERTY, ticket/revision/XP | commits 7254bcb, 3432af3 |

**Chiffres releves le 2026-12-29 (analyse statique du depot, pas une execution) :**

- 34 fichiers de test, 453 cas declares (`it`/`test`), 9 359 lignes de test ;
- 164 fichiers TypeScript hors tests, 41 266 lignes ; 574 fichiers versionnes, 48,8 Mo ;
- 41 commandes bash (le README en annoncait 35) et 28 cmdlets PowerShell ;
- budgets de performance : total servi porte a 13 700 Ko (commentaire de `scripts/check-budgets.mjs`).

**Points ouverts mis au jour par l'audit** : integration continue instable (8 succes, 9 echecs,
8 annulations sur les 25 dernieres executions de `main`), 10 PR Dependabot non traitees,
documentation de securite a completer sur les telechargements du modele local, fichier LICENSE
absent (ajoute). Le detail et le plan d'action sont dans `docs/audit-repo-2026-12-29.md`.

---

## Mise a jour du 29 decembre 2026 (soir) — immersion 3D et son

Branche `feat/immersion-3d-son`. Aucun contrat de donnees ni de simulation n'a change.

| Sujet | Changement | Repere |
| ----- | ---------- | ------ |
| Ciel | le fond de scene n'est plus un aplat : degrade calcule depuis la couleur de fond (zenith) et le brouillard (horizon), dans `core/rendering/src/sky.ts` | `three-renderer.ts` |
| Sons de pas | hauteur variable sur quatre valeurs : deux pas consecutifs ne sonnent plus identiques (`PlayOptions.pitch`) | `core/audio/src/index.ts`, `Campus3D.tsx` |
| Lit sonore | la proximite retenue n'est plus perdue quand on change de piece | `core/audio/src/index.ts` |
| Baies | un clic sur une baie joue desormais le son mecanique `baie-ouverte` au lieu du son de panneau | `Campus3D.tsx` |

Tests ajoutes : `tests/sky-gradient.test.ts` (5 cas), `tests/audio-immersion.test.ts` (5 cas).
Executes localement avec un harnais Node faute de `node_modules` ; la verification complete
reste celle de la CI de la branche.

---

## Mise a jour du 29 decembre 2026 (nuit) — ambiances sonores par zone

| Sujet | Changement | Repere |
| ----- | ---------- | ------ |
| Espace personnel | profil sonore propre (`detente`), plus feutre qu'un plateau de bureaux | `core/audio/src/index.ts`, `Campus3D.tsx` |
| Bourdon des lieux | hall, atelier et salle technique recoivent un bourdon continu discret (55, 120 et 100 Hz), branche sur le gain du lit pour suivre proximite et changement de piece | `core/audio/src/index.ts` |
| Pas sur parquet | la salle d'etude (parquet) ne sonne plus comme un bureau moquette | `Campus3D.tsx` |

Tests : `tests/audio-immersion.test.ts` etendu de 3 cas (bourdon en salle technique, absence de bourdon en piece silencieuse, profil dedie a l'espace personnel).


---

## Mise a jour du 29 decembre 2026 — matiere 3D, enseignes et second oeuvre

Branche `feat/matiere-3d`. Aucun contrat de simulation ne change ; le contrat de rendu gagne
deux possibilites optionnelles (`MaterialSpec.text`, motif `beton`).

| Sujet | Changement | Repere |
| ----- | ---------- | ------ |
| Motifs | contraste des dalles, plafonds, parquet (huit lames de 15 cm), bois, moquette (dalles de 50 cm), tissu, metal, pelouse, bitume et grain : joints et trames lisibles a distance ; largeur des joints calibree par matiere | `core/rendering/src/three-renderer.ts` |
| Beton | nouveau motif `beton` (banches de 1,2 m, trous d ancrage, grain mineral) applique aux parois techniques | `three-renderer.ts`, `materials.ts`, `scene3d.ts` |
| Relief | normalScale des motifs principaux releve ; le grain reste a 0,4 | `three-renderer.ts` |
| Enseignes | le nom de chaque salle est imprime sur son panneau de porte (carte de texte dessinee par le moteur) ; les deux barres abstraites qui imitaient du texte sont retirees | `three-renderer.ts`, `campus.ts` |
| Second oeuvre | chaque piece recoit deux grilles de soufflage, un detecteur de fumee, un interrupteur a la porte et deux prises murales | `campus.ts` (`secondOeuvre`) |

Tests ajoutes : `tests/campus-matiere-et-signaletique.test.ts` (8 cas). Execute localement avec le
harnais Node : 8/8, ainsi que art direction (37), refonte v4 lot A (22) et instanciation (19).
La verification complete reste celle de la CI de la branche.

---

## Mise a jour du 29 decembre 2026 (soir) — vivacite des personnages

Branche `feat/vivacite-personnages`. Aucun contrat de simulation ne change ; les personnages
3D du campus gagnent une couche de vie qui s ajoute aux clips Rocketbox.

| Sujet | Changement | Repere |
| ----- | ---------- | ------ |
| Regard | au repos, une derive lente et irreguliere ; quand le joueur approche et parle, la nuque et la tete se posent sur lui en douceur (angles plafonnes, lissage dependant du temps ecoule) | `core/rendering/src/vivacite.ts`, `three-renderer.ts` |
| Yeux | clignements reels par cibles morphologiques (`AK_09`/`AK_10`), toutes les 3 a 5 secondes, avec double clignement occasionnel ; rythme propre a chaque personnage | `vivacite.ts`, `tests/vivacite-personnages.test.ts` |
| Visage | bouche animee pendant les phases de parole (machoire + visemes de voyelles), leger sourire d accueil permanent, plissement des yeux associe | `three-renderer.ts` |
| Posture | respiration lente de la poitrine (3 a 4 s par cycle), desynchronisee d une personne a l autre | `vivacite.ts` |
| Rythme | chaque personnage demarre son clip a un instant different et le joue a un tempo legerement different (94 a 106 %) : plus de clones synchronises | `three-renderer.ts` |

Tests ajoutes : `tests/vivacite-personnages.test.ts` (10 cas). Executes localement avec le
harnais Node ; la verification complete reste celle de la CI de la branche.


---

## Mise a jour du 29 decembre 2026 (soir) — peau et vetements naturels des personnages

Branche `fix/peau-naturelle-personnages`. Les personnages Rocketbox ne brillent plus comme du vernis.

| Sujet | Changement | Repere |
| ----- | ---------- | ------ |
| Cause | les cartes metal/rugosite glTF d origine ont un canal G (rugosite) quasi noir (moyenne 0,05 sur les visages) : la rugosite finale, produit du facteur par la carte, tombait a quelques centiemes et refletait la lumiere et l environnement | `core/rendering/src/apparence-personnages.ts` |
| Peau | la carte defaillante est remplacee par une rugosite mate de 0,72 a 0,90 avec un fin relief de pores genere proceduralement (trois echelles de bruit, texture tuilable), applique en roughnessMap et bumpMap ; environnement a 0,16 et specularite abaissee | `apparence-personnages.ts`, `three-renderer.ts` |
| Vetements | rugosite de tissu de 0,78 a 0,94 avec une trame croisee discrete en micro-relief, environnement a 0,20, metal a zero | `apparence-personnages.ts` |
| Cheveux et cils | carte retiree, rugosite 0,72, environnement a 0,22 | `apparence-personnages.ts` |
| Lunettes | reflet conserve : matiere verre non modifiee | `apparence-personnages.ts` |
| Application | uniquement aux assets de categorie `characters`, apres harmonisation et avant conversion Lambert ; reglage idempotent, les clones partagent le meme materiau | `three-renderer.ts` |

Tests ajoutes : `tests/apparence-personnages.test.ts` (14 cas : classement des matieres, determinisme et bornes des micro-textures, application peau/tissu/cheveux/lunettes, idempotence, materiaux physiques et Lambert). La verification complete reste celle de la CI de la branche.

---

## Mise a jour du 29 decembre 2026 (soir) — meubles de l accueil validés un par un

Branche `feat/meubles-accueil-valides`. Aucun contrat de simulation ne change. Les trois
remplaçants ont été montrés à l utilisateur (image, salle, raison) et acceptés individuellement
avant toute intégration ; le journal de revue est conservé en base.

| Sujet | Changement | Repere |
| ----- | ---------- | ------ |
| Canape | sofa_03 (marron capitonné) retiré au profit du canapé contemporain gris clair, Amazon Brand - Rivet Alvin, Amazon Berkeley Objects (CC BY 4.0) ; 2,06 × 0,98 × 0,87 m, 23 106 triangles | `assets/3d/furniture/canape-contemporain-gris.glb` |
| Fauteuil | modern_arm_chair_01 (vert) remplacé par le fauteuil lounge Mid Century, Kuutti Siitonen, Poly Haven (CC0) ; 1,01 × 1,19 × 1,17 m, 6 148 triangles | `fauteuil-lounge-mid-century.glb` |
| Table basse | modern_coffee_table_01 remplacée par la table ronde en marbre Coffee Table Round 01, Ulan Cabanilla, Poly Haven (CC0) ; 1,30 m de diamètre, 0,49 m de haut, 4 044 triangles | `table-ronde-marbre.glb` |
| Optimisation | GLB à buffer binaire (sans base64), géométrie quantifiée KHR_mesh_quantization, normales et UV normalisées, textures 512 px en JPEG ; 423, 211 et 159 Ko, sous le plafond de 480 Ko par meuble et dans le budget Objets 3D | `core/rendering/src/asset-registry.ts`, budget CI |
| Campus | nouveau canapé 2,06 × 0,871 × 0,98 m, table ronde 1,3 × 0,491 × 1,3 m, fauteuil 1,01 × 1,169 × 1,19 m ; colliders et hauteurs déclarées alignés sur les fichiers réels | `core/rendering/src/campus.ts`, `asset-registry.ts` |
| Licences | canapé : attribution CC BY 4.0 dans `THIRD_PARTY_NOTICES.md` et `asset.copyright` ; fauteuil et table : CC0 1.0 Poly Haven ; auteurs vérifiés sur l API Poly Haven | `THIRD_PARTY_NOTICES.md`, registre |

Les anciens fichiers restent dans le dépôt comme archives non servies ; le greffon de
publication ne copie que les modèles déclarés au registre. La qualité visuelle en scène et le
budget final restent attestés par la CI de la branche.

---

## Mise a jour du 29 decembre 2026 (nuit) — rangement de la salle reseau validé

Branche `feat/etagere-acier-validee`. L utilisateur a validé le remplacement apres
avoir vu l image, le nom et la raison. Aucun contrat de simulation ne change.

| Sujet | Changement | Repere |
| ----- | ---------- | ------ |
| Verification prealable | l apercu de la salle reseau montrait une armoire a tiroirs (drawer_cabinet, aspects bois et cadre sombres sous l eclairage chaud) et non etagere-large : seul le noeud `network-room-armoire` est remplace, l armoire reste servie dans ses autres salles | `core/rendering/src/campus.ts` |
| Rangement | Steel Frame Shelves 02, James Ray Cock, Poly Haven, CC0 1.0 : structure acier noire fine, cinq tablettes bois clair, 59,3 x 50,2 x 214,2 cm, 4 348 triangles | `assets/3d/furniture/etagere-acier-noir.glb` |
| Optimisation | GLB binaire quantifie KHR_mesh_quantization, normales et UV normalisees, trois textures 512 px JPEG ; 182 792 octets, sous le plafond de 480 Ko par meuble | `asset-registry.ts`, tests CI |
| Campus | noeud `etagere-acier-noir` dans la salle reseau, volume 0,593 x 2,142 x 0,502 m ; collider aligne sur le fichier | `campus.ts` |
| Licence | CC0 1.0, auteur et page verifies sur l API Poly Haven ; credit dans `asset.copyright` et `THIRD_PARTY_NOTICES.md` | registre, notices |

Aucun autre objet du campus n est modifie. La verification complete du budget et du rendu
reste celle de la CI de la branche.

---

## Mise a jour du 30 decembre 2026 (nuit) — chaise de travail en cuir brun validée

Branche `feat/chaise-cuir-validee`. L utilisateur a validé Dining Chair 02 apres image,
quantites, dimensions et raison. Aucun contrat de simulation ne change.

| Sujet | Changement | Repere |
| ----- | ---------- | ------ |
| Modele | Dining Chair 02, James Ray Cock, Poly Haven, CC0 1.0 : cuir brun matelasse, dossier haut, pietement bois fonce, 43,4 x 57,6 x 97,3 cm, 22 013 triangles | `assets/3d/furniture/chaise-cuir-brun.glb` |
| Optimisation | GLB binaire quantifie KHR_mesh_quantization, normales et UV normalisees, trois textures 512 px JPEG ; 439 964 octets, sous le plafond de 480 Kio par meuble | registre, tests CI |
| Campus | l identifiant `chaise` pointe vers le nouveau GLB ; volumes passés a 0,434 x 0,973 x 0,576 m dans NEO Knowledge (3 poses), la salle reseau (1 pose a l etabli) et NEO Lab Builder (2 poses), soit 6 poses | `core/rendering/src/campus.ts`, `asset-registry.ts` |
| Ancien modele | SchoolChair_01 bleu, Ethan Place, Poly Haven, n est plus servi ; le fichier reste archive dans le depot | `asset-registry.ts` |
| Licence | CC0 1.0, auteur, dimensions et nombre de triangles verifies sur l API Poly Haven ; credit dans `asset.copyright` et `THIRD_PARTY_NOTICES.md` | registre, notices |

La verification complete du budget et du rendu reste celle de la CI de la branche.

---

## Mise a jour du 30 decembre 2026 (nuit) — bureau en noyer validé et budget objets 3D ajusté

Branche `feat/chaise-cuir-validee`, qui porte aussi le bureau approuve separement.

| Sujet | Changement | Repere |
| ----- | ---------- | ------ |
| Modele | Wooden Office Desk, Mint Modeler (Mint), CC0 1.0 : plateau noyer, pietement acier noir, caisson trois tiroirs, 191 x 95,3 x 89,6 cm, 19 078 triangles ; genere par Mint Modeler et publie sous CC0, credit conserve | `assets/3d/furniture/bureau-noyer-mint.glb` |
| Optimisation | GLB binaire quantifie KHR_mesh_quantization, textures 512 px JPEG extraites du GLB source puis reduites ; 386 752 octets, sous le plafond de 480 Kio par meuble | registre, tests CI |
| Campus | l identifiant `table-labo` pointe vers le bureau ; les deux tables de lecture de NEO Knowledge gardent le meme identifiant et passent au format 1,91 x 0,896 x 0,953 m ; SchoolDesk_01 n est plus servi | `asset-registry.ts`, `campus.ts` |
| Nettoyage | `etagere-ouverte` (bibliotheque.gltf, Shelf_01) etait declare mais place dans aucune salle : declaration retiree, fichier conserve en archive, gain mesure 128,8 Ko gzip ; aucun objet visible n est retire | `asset-registry.ts` |
| Budget | le cumul des deux ajouts valides depasse le plafond precedent de 130 Ko gzip malgre le nettoyage ; enveloppe Objets 3D portee de 3 600 a 3 800 Ko gzip et total servi de 13 700 a 13 900 Ko, autres enveloppes inchangees ; mesure CI attendue sous 3 800 et total reel autour de 10,3 Mo, tres sous l enveloppe | `scripts/check-budgets.mjs`, `docs/postes-linux.md` |

Le detail des mesures finales et la publication restent attestes par la CI de la branche puis de main.

## Mise a jour du 30 decembre 2026 (nuit) — plantes hautes et tableaux encadrés validés

Branche dediee `feat/plantes-deco-validees`, apres la fusion de la chaise et du bureau, et validation individuelle par l utilisateur.

| Sujet | Changement | Repere |
| ----- | ---------- | ------ |
| Plante haute | Potted Plant 01, Rico Cilliers, Poly Haven CC0 : 1,336 m, tiges dressees, feuilles festonnees, pot terre cuite a piedestal ; six poses validees : accueil 2, espace personnel 2, extremites du couloir 2 ; les huit autres pots restent Potted Plant 02 | registre `plante-pot-01`, campus helper et couloir |
| Optimisation plante | Graviers du dessus de terre omis (57 k triangles invisibles a l echelle de la piece), pot et tige conserves, feuillage simplifie par meshoptimizer avec UV et normales conserves de 106 900 a 10 451 triangles (erreur 0,0062) ; total 22 899 triangles, 15 901 sommets ; GLB 457 896 octets, gzip 300,9 Ko, textures 256 px (62 239 octets de JPEG) pour rester sous le plafond par fichier de 480 Kio | `plante-haute-terracotta.glb` |
| Tableau | Hanging Picture Frame 02, James Ray Cock, Poly Haven CC0 : cadre bois blanc vieilli avec aquarelle reelle, 0,752 x 0,500 x 0,033 m ; remplace les trois cadres au visuel gris de maquette Ray Homes : NEO Knowledge 1 et couloir 2 | registre `cadre-aquarelle`, trois noeuds campus |
| Optimisation tableau | Trois primitives d origine (aquarelle, cadre, vitrage) conservees, geometrie quantifiee KHR_mesh_quantization, textures 512 px JPEG ; 3 678 triangles, 213 156 octets, gzip 167,3 Ko | `cadre-aquarelle-bois-blanc.glb` |
| Budget | Les deux ajouts valides pesent 375,0 Ko gzip nets du cadre retire (plante 300,9 + cadre 167,3 - ancien cadre 93,2). L enveloppe Objets 3D passe de 3 800 a 4 200 Ko gzip et le total servi de 13 900 a 14 300 Ko, autres enveloppes inchangees ; mesure attendue 4 036 Ko d objets, marge 164 Ko. Le plafond de l enveloppe brute des modeles dans `tests/assets-3d.test.ts` passe de 14 000 a 14 500 Kio (mesure 14 039 Kio) | `scripts/check-budgets.mjs`, `docs/postes-linux.md`, `tests/assets-3d.test.ts` |

Les mesures finales sont attestees par la CI.


## Mise a jour du 30 decembre 2026 — comptoir d accueil arrondi validé

Branche dediee `feat/comptoir-accueil-valide`, apres la publication des plantes et tableaux, et validation individuelle par l utilisateur (« Oui, remplace-le »).

| Sujet | Changement | Repere |
| ----- | ---------- | ------ |
| Comptoir d accueil | Reception Desk, Mint Modeler (Mint), CC0 1.0 : comptoir arrondi blanc mat a facade bois et banque surelevee, 1,899 x 0,904 x 0,631 m ; remplace Counter Straight (Quaternius, Poly Pizza), 464 triangles et aplat brun | registre `comptoir-accueil`, `comptoir-accueil-blanc-bois.glb`, crédit dans `THIRD_PARTY_NOTICES.md` |
| Optimisation comptoir | geometrie simplifiee par meshoptimizer de 19 574 a 8 000 triangles (erreur 0,000646) avec UV et normales conserves, 7 570 sommets, quantification KHR_mesh_quantization et textures 512 px JPEG ; GLB 220 420 octets, gzip 161,3 Ko | budget reel CI mesure a 4 308,0 Ko d objets (l audit hors accessoires Kenney sous-estimait de 128 Ko) ; enveloppe Objets 3D portee de 4 200 a 4 400 Ko gzip et total servi de 14 300 a 14 500 Ko, marge 92 Ko, autres enveloppes inchangees ; ancien comptoir 17,1 Ko gzip |
| Pose et poste | modele pose a `fond + 0,28 m` pour degager le mur, collider ajuste a 1,90 x 0,904 x 0,64 m ; ecran et clavier reduits a 0,8 dans la cuvette basse gauche a 0,629 m, entierement hors du rebord a 0,904 m ; repere interactif du poste de Lea aligne sur l ecran, Lea recentree devant ce poste | `campus.ts`, `npc.ts` |
| Validation | retrait de l ancien comptoir et ajout du nouveau approuves separement, journal `revue_objets` | deux lignes datees du 30 decembre 2026 |

Les mesures finales, la verification, l e2e, la publication Pages et la fumee de production sont attestes par la CI de la branche puis de main.
