# Verification du rendu cinema

Deux mondes, deux verites.

## 1. Rendu logiciel en integration continue (prouve, mais partiel)

La machine d integration n a pas de carte graphique : Chromium y dessine avec
SwiftShader. Le moteur y choisit le palier logiciel, qui eteint la chaine
cinema (trop de passes plein ecran sans pilote). Pour la mise au point, le
parametre d adresse `?cinema=force` la rallume sans rien changer au
comportement par defaut.

Le workflow `.github/workflows/rendu-cinema.yml` construit l application et
execute `scripts/verifier-rendu-cinema.mjs` en deux modes :

- `force` : profil logiciel tel quel, chaine installee de force. Rapide. Prouve
  que les shaders compilent, que la passe finale s execute, que la touche G
  coupe bien l etalonnage et que la console reste propre.
- `simule` : le navigateur annonce une carte graphique modeste (le nom du
  pilote est masque au moteur), qui applique donc son profil habituel, sans
  anticrenelage toutefois. Utile pour juger les couleurs, le halo, le grain.
  Plus lent.

Les captures (1080 x 1920, a 1, 4 et 8 secondes de marche) et le rapport
JSON sont attaches a l execution, dans l artefact `rendu-cinema`.

Ce que cela ne prouve pas : la fluidite sur une vraie carte graphique, ni les
differences de compilateur de shaders propres a chaque pilote.

## 2. Cartes graphiques reelles

Pour mesurer les images par seconde sur du vrai materiel, il faut un coureur
auto-heberge sur une machine a carte graphique (voir la conversation), ou
lancer localement :

    npm ci
    npm run build
    npm run preview
    node scripts/verifier-rendu-cinema.mjs

sans `TSSR_CINEMA_MODE` : sur une machine avec pilote graphique, la chaine
s active d elle-meme, et le rapport donne la cadence mesuree.
