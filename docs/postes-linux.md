# Postes Linux reels dans le navigateur

Chaque poste du campus (portable ou fixe) peut ouvrir un vrai mini Linux
qui tourne dans le navigateur : vrai noyau, vrai shell, vraies commandes,
vrais fichiers, vrais droits. Un compte different par poste, une
interface visuelle type bureau par-dessus, et un pont reseau simule qui
relie le Linux a l etat du campus (zone, VLAN, cable, DHCP, DNS,
passerelle). Ce document decrit la partie « fichiers et livraison » :
l emulateur, l image, leur poids, leurs licences et leurs limites.

## Comment ca marche

- **Emulateur** : v86 0.5.494 (emulateur x86 compile en WebAssembly,
  licence BSD-2-Clause), fichiers `libv86.js` et `v86.wasm`.
- **Image** : `buildroot-bzimage.bin`, image **reconstruite par
  TSSR NEO** le 2026-12-13 (Buildroot 2025.02.20 LTS, noyau Linux
  6.12.117 LTS, BusyBox 1.37.0, musl statique), remplace l image
  publique v86 (noyau 5.6, config jamais publiee) pour maitriser
  les sources correspondantes GPL. Configs versionnees dans
  `assets/linux/config/`, sources dans `assets/linux/SOURCES.md`.
- **BIOS** : `seabios.bin` et `vgabios.bin`, requis par l emulateur.
- **Licence v86** : `LICENSE-v86.txt`, livree avec les fichiers.

Les fichiers vivent dans `assets/linux/`, a la racine du depot, hors du
graphe de modules, comme les modeles 3D. Le greffon Vite
`apps/web/plugins/assets-linux.ts` (sur le modele de `assets-3d.ts`) :

- en developpement, sert `/assets/linux/*` avec les bons types MIME
  (`.wasm` en `application/wasm`, `.js` en `text/javascript`), liste
  fermee de fichiers et aucune remontee hors du repertoire ;
- a la construction, copie la liste fermee des fichiers dans
  `dist/assets/linux/`.

**Chargement strictement paresseux.** Rien n est reference par la page
d entree, donc le service worker ne precache rien de tout ca (il ne
precache que le chargement initial). Le Linux n est telecharge qu a la
premiere ouverture d un poste, puis reste en cache navigateur. Le
campus 3D et le chargement initial ne sont pas alourdis.

Le controle de budgets (`scripts/check-budgets.mjs`) mesure
`dist/assets/linux/` dans sa propre enveloppe « Linux des postes
(paresseux) », incluse dans le total servi. `libv86.js` n y est compte
ni dans le chargement initial ni dans le JavaScript paresseux de
l interface, malgre son extension `.js`.

## Poids mesure (2026-12-13)

Mesure sur les fichiers copies dans `assets/linux/`, gzip comme le
script de budgets (`gzipSync`) :

| Fichier                 | Brut      | Gzip      |
| ----------------------- | --------- | --------- |
| `buildroot-bzimage.bin` | 1920,5 Ko | 1904,3 Ko |
| `v86.wasm`              | 1947,4 Ko | 373,9 Ko  |
| `libv86.js`             | 351,8 Ko  | 92,5 Ko   |
| `seabios.bin`           | 128,0 Ko  | 65,8 Ko   |
| `vgabios.bin`           | 35,5 Ko   | 16,0 Ko   |
| `LICENSE-v86.txt`       | 1,3 Ko    | 0,7 Ko    |
| licences + `SOURCES.md` | ~64 Ko | ~25 Ko |
| **Total**               | **~4420 Ko** | **~2500 Ko** |

Enveloppe de budget retenue : **5800 Ko gzip** (mesure reelle
~2500 Ko, soit environ 2,5 Mo telecharges a la premiere ouverture d un
poste, large marge), ajoutee au total servi
qui passe de 7900 a 13700 Ko (400 initial + 500 JS paresseux +
3400 personnages + 3600 objets 3D + 5800 Linux).

L image est deja compressee en interne, d ou un gzip presque egal au
brut : c est elle qui fait l essentiel du telechargement, une seule
fois, a la premiere ouverture d un poste.

## Demarrage mesure

Integration mesuree le 2026-12-13, en Chromium headless sur machine
partagee : **8 a 10 s** jusqu au prompt du premier poste (Camille),
telechargement local inclus. Ensuite, basculer vers un autre poste sur
le meme Linux prend **1 a 2 s** (changement de compte, pas de
redemarrage) : Lea, Yanis et le laboratoire libre mesures dans cette
fourchette. A remesurer sur un poste reel, probablement plus rapide.

## DHCP depuis le compte de la personne

`udhcpc` exige root (socket brute, configuration d interface) : depuis le
compte utilisateur (uid 1000) il echouait en `Operation not permitted`, et
apres reparation du VLAN aucun bail n etait obtainable depuis le poste.

Le script de preparation installe donc un equivalent de sudo cible :

- `/usr/local/bin/udhcpc` (dans le `PATH` avant `/sbin`) ne sait que
  demander un bail sur `eth0` ;
- un assistant root (`/usr/local/lib/neo-dhcpd.sh`) recoit la demande via
  `/tmp/neo-dhcp/` et lance le vrai `/sbin/udhcpc -i eth0 -n -q` : les
  trames DHCP reelles partent sur le pont campus, qui repond selon l etat
  simule (silence dans le mauvais VLAN, bail une fois le VLAN repare) ;
- aucun droit general n est accorde : pas de setuid sur BusyBox (un lien
  symbolique suffirait a obtenir un shell root), pas de commande arbitraire.

## Licences

Detail complet dans `THIRD_PARTY_NOTICES.md`, section « Poste Linux
dans le navigateur ». En resume :

- v86 : BSD-2-Clause, texte livre dans `assets/linux/LICENSE-v86.txt`
  et reproduit dans les notices ;
- noyau Linux 6.12.117 et BusyBox 1.37.0 : GPL-2.0 ; musl : MIT ;
  Buildroot 2025.02.20 : GPL-2.0-or-later ;
- SeaBIOS et SeaVGABIOS rel-1.16.2 : LGPL-3.0 ;
- image reconstruite par TSSR NEO, configs dans
  `assets/linux/config/`.

**Sources correspondantes** : `assets/linux/SOURCES.md`, servi a
cote des binaires, donne les empreintes, les versions et l offre
ecrite de 3 ans. Le paquet complet (`make legal-info`, archives,
patches, configs, scripts) et les sources SeaBIOS sont publies en
assets de la Release GitHub du depot qui accompagne la version.

## Limites connues

- Image minimale volontaire : BusyBox seul paquet utilisateur,
  pas d IPv6, pas de disque, console serie uniquement.
- Pas de persistance entre rechargements pour l instant (RAM seule) ;
  la persistance (fichiers 9p et/ou instantane `save_state` en cache)
  reste a trancher.
- Le compte du poste et le pont reseau campus relevent de l interface
  et de la simulation, pas de ces fichiers : voir le plan
  d integration des postes Linux.

## Retour arriere

Le dispositif est isole, le retour arriere est mecanique :

1. retirer `assetsLinux()` (et son import) de
   `apps/web/vite.config.ts` ;
2. supprimer `apps/web/plugins/assets-linux.ts` et `assets/linux/` ;
3. dans `scripts/check-budgets.mjs`, retirer l enveloppe
   `lazyLinuxKb` et ramener `shippedTotalKb` de 13700 a 7900 ;
4. retirer la section Linux de `THIRD_PARTY_NOTICES.md` et ce
   document ;
5. cote interface, retirer l ouverture des postes Linux (le reste du
   campus ne depend pas de ces fichiers).

Aucun autre fichier du depot ne depend de `assets/linux/` : sans le
greffon, rien n est servi ni copie, et le site retrouve son poids
d avant.
