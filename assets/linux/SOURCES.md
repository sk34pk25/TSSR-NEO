# Sources correspondantes — poste Linux du navigateur

Les fichiers de ce répertoire sont redistribués avec TSSR NEO.
Les 4 binaires y sont stockés en base64 texte (`<nom>.b64`) et
sont décodés à la construction du site ; les binaires servis
sont strictement identiques aux empreintes ci-dessous.
Empreintes SHA-256 des binaires servis :

| Fichier | SHA-256 |
| --- | --- |
| `buildroot-bzimage.bin` | `e1505caf3ba0ef4d8bc3445e90a7d976b3554d8de203b6380b23ef1797c5586c` |
| `libv86.js` | `512855811e6888bc85dbd3d7a3b0b54f28232d9eb0ec7252bd9f01cc60691d04` |
| `v86.wasm` | `89743e8a7cceb91f8a702b0bd84b975711e7feacff7803f577cde3cb4087502a` |
| `seabios.bin` | `73e3f359102e3a9982c35fce98eb7cd08f18303ac7f1ba6ebfbe6cdc1c244d98` |
| `vgabios.bin` | `a4bc0d80cc3ca028c73dafa8fee396b8d054ce87ebd8abfbd31b06b437607880` |

## v86 0.5.494 — BSD-2-Clause

Émulateur x86/WebAssembly, projet copy/v86.
Licence : `LICENSE-v86.txt` (dans ce répertoire).
Sources (non requises par la BSD) : https://github.com/copy/v86
Paquet npm : https://www.npmjs.com/package/v86

## SeaBIOS / SeaVGABIOS rel-1.16.2 — LGPL-3.0

`seabios.bin` et `vgabios.bin` sont les builds non modifiés du projet
v86, compilés depuis SeaBIOS rel-1.16.2 avec `bios/seabios.config`
de copy/v86.
Sources correspondantes : archive `seabios-1.16.2.tar.gz` et
`seabios.config`, publiés en assets de la Release GitHub du dépôt
TSSR NEO qui accompagne cette version (voir ci-dessous) ;
textes : `LGPL-3.0.txt`, `GPL-3.0.txt` (dans ce répertoire).
Amont : https://www.seabios.org/downloads/seabios-1.16.2.tar.gz

## Image Linux reconstruite par TSSR NEO — GPL-2.0 et autres

Image construite par TSSR NEO avec **Buildroot 2025.02.20 LTS**,
**noyau Linux 6.12.117 LTS** (GPL-2.0), **BusyBox 1.37.0**
(GPL-2.0), **musl 1.2.6** (MIT), libgcc GCC 13.4.0
(GPL-3.0 avec exception GCC). Inventaire complet des paquets,
versions et licences : manifeste `legal-info/manifest.csv` du
paquet de sources.

Configurations de construction versionnées dans le dépôt TSSR NEO,
dossier `assets/linux/config/` (defconfig Buildroot, fragments et
configs étendues noyau/BusyBox, overlay, script `build.sh`).

Sources correspondantes complètes (archives de chaque paquet,
patches, configurations, overlay, scripts, sortie
`make legal-info`) : paquet
`tssr-neo-poste-linux-sources.tar.gz`
(SHA-256 `fb0d7dc40dbfc27ecd7551e563140087bdf35a6b72de9cf0278dcba252c2afdb`),
publié en asset de la Release GitHub du dépôt TSSR NEO qui
accompagne cette version, au même endroit que les binaires.
Textes de licence : `GPL-2.0.txt`, `GPL-3.0.txt`, `LGPL-3.0.txt`
(dans ce répertoire).

## Offre écrite (GPL-2.0 §3b / GPL-3.0 §6 / LGPL)

Pendant au moins trois ans à compter de la dernière distribution
de ces binaires, toute personne peut obtenir, gratuitement par
téléchargement depuis la Release GitHub du dépôt TSSR NEO
(sk34pk25/TSSR-NEO) ou, sur demande via les issues de ce dépôt,
une copie complète lisible par machine des sources correspondantes
des composants GPL/LGPL ci-dessus, pour au plus le coût de la
distribution physique.
