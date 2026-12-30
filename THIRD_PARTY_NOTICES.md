# Dependances tierces

TSSR NEO est publie sous licence MIT. Aucune dependance payante n est requise.

## Modèle local des personnages

| Composant | Licence / conditions | Source | Usage |
| --- | --- | --- | --- |
| Qwen3-0.6B-ONNX-OPT (q4f16 ~355 Mo, q4 ~403 Mo) | Apache-2.0 | https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX-OPT (Qwen / Alibaba Cloud) | moteur local des personnages, worker isolé, réflexion désactivée |

## Dependances d execution

| Paquet           | Licence | Usage                              |
| ---------------- | ------- | ---------------------------------- |
| react, react-dom | MIT     | interface utilisateur              |
| zod              | MIT     | validation des contrats de donnees |

## Dependances de developpement

| Paquet                                                        | Licence    | Usage                                    |
| ------------------------------------------------------------- | ---------- | ---------------------------------------- |
| typescript                                                    | Apache-2.0 | verification de types                    |
| vite, @vitejs/plugin-react                                    | MIT        | construction et serveur de developpement |
| vitest, @vitest/coverage-v8                                   | MIT        | tests                                    |
| eslint, typescript-eslint, eslint-plugin-react-hooks, globals | MIT        | analyse statique                         |
| prettier                                                      | MIT        | formatage                                |

## Outils de developpement charges a la demande

Le banc d essai `scripts/bench-3d` charge Three.js (MIT) et Babylon.js (Apache-2.0) depuis un CDN
public **uniquement lors d une mesure manuelle**. Ces bibliotheques ne sont pas incluses dans
l application publiee et ne sont pas des dependances du projet.

## Ressources graphiques

Toutes les ressources visuelles de TSSR NEO (logo, symbole, favicon, iconographie, palette) sont
originales et produites pour ce projet. Aucun asset payant n est requis. Aucun logo de marque tierce
n est utilise.

## Marques et affiliation

Les technologies, protocoles et commandes reels sont cites lorsqu ils sont pedagogiquement pertinents.
Les interfaces de TSSR NEO sont originales : elles ne reproduisent au pixel pres aucun produit existant.

TSSR NEO n est affilie, associe, autorise ni approuve par aucun des editeurs, constructeurs ou
organismes dont les technologies sont citees.

## Modeles tridimensionnels

Les modeles vivent dans `assets/3d/`. Chaque entree du registre
(`core/rendering/src/asset-registry.ts`) declare sa licence, son auteur et sa
source ; `tests/assets-3d.test.ts` verifie que le fichier existe, qu il reste
dans les limites de poids, et qu aucun asset n est utilise sans licence.

| Collection                | Licence                    | Auteur    | Source                                       | Contenu                                         |
| ------------------------- | -------------------------- | --------- | -------------------------------------------- | ----------------------------------------------- |
| Furniture Kit             | CC0 1.0 (domaine public)   | Kenney    | https://kenney.nl/assets/furniture-kit       | mobilier de bureau, sieges, rangements, plantes |
| Microsoft Rocketbox       | MIT                        | Microsoft | https://github.com/microsoft/Microsoft-Rocketbox | six personnages animes distincts et leurs textures |

Personnages Microsoft Rocketbox, © 2020 Microsoft, licence MIT. Les six
personnages du campus sont six modeles differents de la collection :
Business_Female_01, Business_Female_02, Business_Male_07, Business_Male_06,
Business_Female_04 et Business_Male_04.

**Modifications apportees :** le mobilier est repris tel quel ; seules
l echelle et l orientation sont ajustees a l execution, d apres la hauteur
reelle declaree dans le registre. Les personnages Rocketbox sont adaptes :
animations de la collection retargetees sur chaque modele (repos, coucou,
discussion, marche), expressions faciales reduites a 31 morphs, clip assis
tenu extrait de la sequence s asseoir/se lever et recentre sur la chaise,
textures reduites a 512 px et optimisation du poids pour le web. Le credit
figure aussi dans chaque fichier GLB (`asset.copyright`).

La licence CC0 n exige aucune attribution. Elle figure ici parce que citer ses
sources est la regle du depot, et parce que la tracabilite d un asset doit
rester verifiable.

### Objets realistes du campus (2026-12-13)

Objets recuperes et adaptes, comme les personnages : echelle corrigee en
metres reels, textures reduites pour le web (512 px, 256 px pour les gros
modeles). Le registre declare auteur, page et licence pour chacun.

**Poly Haven, CC0 1.0 (domaine public)** — https://polyhaven.com/models :
metal_office_desk (Ulan Cabanilla), desk_lamp_arm_01 (Yann Kervran,
Kuutti Siitonen), potted_plant_02
(Rico Cilliers), steel_frame_shelves_01
(James Ray Cock), drawer_cabinet (Ulan Cabanilla), SchoolDesk_01 (Ethan Place), korean_fire_extinguisher_01 (UM JOORIN),
wall_clock (PierreB3D), 
painted_wooden_bench (Kirill Sannikov), street_lamp_01 (Josh Dean).

**Poly Pizza, CC0 1.0** — https://poly.pizza : Pine Tree (Quaternius), PC Tower
(CreativeTrio).

**Poly Pizza, CC-BY 3.0** (https://creativecommons.org/licenses/by/3.0/),
attribution obligatoire, modifications indiquees ci-dessus :
- "Office Chair" by CMHT Oculus [CC-BY] via Poly Pizza
- "File Cabinet", "Modern Router", "Water Cooler" et "Bike Rack" by
  J-Toastie [CC-BY] via Poly Pizza
- "Keyboard", "Computer mouse", "Laptop", "Bicycle" et "Whiteboard" by
  Poly by Google [CC-BY] via Poly Pizza
- "Monitor" by Zsky [CC-BY] via Poly Pizza
- "Office Printer" by Bruno Oliveira [CC-BY] via Poly Pizza
- "Flat Screen TV" by Alex Safayan [CC-BY] via Poly Pizza
- "Server Rack" et "Cable 2" by Jeremy Eyring [CC-BY] via Poly Pizza

**Amazon Berkeley Objects, CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/),
attribution obligatoire, modifications indiquees dans le registre et le fichier :
- "Contemporary sofa (light grey)", Amazon Brand - Rivet Alvin, © Amazon.com,
  source https://amazon-berkeley-objects.s3.amazonaws.com/index.html#B07J2Z2L2W
  (geometrie quantifiee, textures 512 px en JPEG) — canape de l accueil.

Remplacements valides un par un (decembre 2026), Poly Haven CC0 1.0 :
mid_century_lounge_chair (Kuutti Siitonen) pour le fauteuil lounge de l accueil ;
coffee_table_round_01 (Ulan Cabanilla) pour la table ronde ; steel_frame_shelves_02
(James Ray Cock) pour le rangement de la salle reseau, a la place de l instance
armoire-tiroirs qui y etait posee (drawer_cabinet reste servi dans les autres salles) ;
dining_chair_02 (James Ray Cock) pour la chaise de NEO Knowledge, de la salle reseau
et de NEO Lab Builder.
Les anciens sofa_03, modern_arm_chair_01, modern_coffee_table_01 et SchoolChair_01
ne sont plus servis.

Bureau de NEO Knowledge, valide le 30 decembre 2026 : Wooden Office Desk,
Mint Modeler (Mint), CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/),
source https://mint.gg/free-3d-models/wooden-office-desk ; genere par Mint Modeler,
attribution non requise, credit conserve. Geometrie quantifiee et textures 512 px.
L ancien SchoolDesk_01 (Ethan Place, Poly Haven) n est plus servi. Shelf_01
(Gabriel Radic) est retire du registre : il n etait place dans aucune salle.

Comptoir d accueil, valide le 30 decembre 2026 : Reception Desk, Mint Modeler
(Mint), CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), source
https://mint.gg/free-3d-models/reception-desk ; genere par Mint Modeler,
attribution non requise, credit conserve. Geometrie simplifiee par meshoptimizer
de 19 574 a 8 000 triangles (erreur 0,000646) avec UV et normales conserves,
quantification KHR_mesh_quantization et textures 512 px en JPEG. L ancien Counter
Straight (Quaternius, Poly Pizza) n est plus servi.

Plantes et decoration, validees separement le 30 decembre 2026, Poly Haven CC0 1.0 :
potted_plant_01 (Rico Cilliers) pour six pots hauts (accueil, espace personnel,
extremites du couloir), geometrie quantifiee, graviers du dessus omis et feuillage
simplifie par meshoptimizer avec UV et normales conserves ; hanging_picture_frame_02
(James Ray Cock) pour les trois cadres muraux de NEO Knowledge et du couloir, oeuvre
et cadre d origine conserves, geometrie quantifiee et textures 512 px. L ancien
hanging_picture_frame_01 (visuel de maquette Ray Homes) n est plus servi ; potted_plant_02
reste servi sur les huit autres pots.

Petits accessoires sans equivalent libre credible (cartons, livres, machine
a cafe, radio, enceinte, corbeille, portemanteau, petites plantes) : Kenney Furniture Kit, CC0, conserve.

Les baies reseau et datacenter pedagogiques restent construites dans le code
(ports et temoins comptables) ; la baie realiste ne sert qu en complement.

### Licence MIT (Microsoft Rocketbox)

```
MIT License

Copyright (c) 2020 Microsoft

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
## Poste Linux dans le navigateur (v86 et image Buildroot)

Les postes du campus embarquent un vrai mini Linux qui tourne dans le
navigateur. Les fichiers vivent dans `assets/linux/` et sont servis sous
`dist/assets/linux/` en **chargement paresseux uniquement** : ils ne sont
ni references par la page d entree, ni precaches par le service worker,
et ne sont telecharges qu a la premiere ouverture d un poste.

| Fichier                  | Composant                              | Licence      |
| ------------------------ | -------------------------------------- | ------------ |
| `libv86.js`, `v86.wasm`  | v86 0.5.494, emulateur x86 WebAssembly | BSD-2-Clause |
| `buildroot-bzimage.bin`  | image reconstruite par TSSR NEO (Buildroot 2025.02.20, noyau 6.12.117, BusyBox 1.37.0) | voir ci-dessous |
| `seabios.bin`            | SeaBIOS rel-1.16.2                     | LGPL-3.0     |
| `vgabios.bin`            | SeaVGABIOS rel-1.16.2                  | LGPL-3.0     |
| `LICENSE-v86.txt`        | texte de licence de v86, livre tel quel | BSD-2-Clause |

v86 vient de https://github.com/copy/v86 (version 0.5.494). Son texte de
licence complet est livre avec l application dans
`assets/linux/LICENSE-v86.txt` (copie dans `dist/assets/linux/`) et
reproduit a la fin de cette section.

L image `buildroot-bzimage.bin` est **reconstruite par TSSR NEO**
(2026-12-13) avec Buildroot 2025.02.20 LTS. Elle contient :

- le noyau Linux 6.12.117 LTS, sous licence **GPL-2.0** ;
- BusyBox 1.37.0, sous licence **GPL-2.0** ;
- musl 1.2.6, sous licence **MIT** ;
- libgcc (GCC 13.4.0), **GPL-3.0 avec exception GCC** ;
- Buildroot lui-meme sous **GPL-2.0-or-later** (les composants de
  l image gardent chacun leur licence propre).

SeaBIOS/SeaVGABIOS rel-1.16.2 : **LGPL-3.0**, builds non modifies
du projet v86.

**Sources correspondantes** : voir `assets/linux/SOURCES.md`,
servi a cote des binaires (empreintes SHA-256, versions, offre
ecrite de 3 ans). Le paquet complet produit par
`make legal-info` (archives de chaque paquet, patches,
configurations Buildroot/noyau/BusyBox, overlay, scripts de
construction) et les sources SeaBIOS sont publies en assets de la
Release GitHub du depot qui accompagne cette version.
Configurations versionnees dans `assets/linux/config/`.
Textes de licence servis a cote des binaires : `LICENSE-v86.txt`,
`GPL-2.0.txt`, `GPL-3.0.txt`, `LGPL-3.0.txt`.

### Licence BSD-2-Clause (v86)

```
Copyright (c) 2012, The v86 contributors
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## Runtime du modèle de langage des personnages (lot D)

Chargés paresseusement depuis un CDN public **uniquement dès
l'intention d'écrire** dans un dialogue, puis servis par le cache
du navigateur. Aucun serveur, aucun compte, aucune clé, aucun
modèle distant, aucun micro. Voir `docs/llm-personnages.md`.

| Élément | Licence | Source | Usage |
| ------- | ------- | ------ | ----- |
| Transformers.js (`@huggingface/transformers@4.3.2`) | Apache-2.0 | https://github.com/huggingface/transformers.js (via jsDelivr) | exécution ONNX WebGPU/WASM dans le navigateur |

ONNX Runtime Web, dépendance de Transformers.js, est sous licence MIT
(Microsoft) ; ses binaires WASM sont servis par le CDN de la
bibliothèque. La synthèse vocale est celle du navigateur de
l'utilisateur.
