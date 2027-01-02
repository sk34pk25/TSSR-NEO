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

- `force` : profil logiciel tel quel, chaine installee de force. Rapide
  (tampon 320 x 744, environ 5,7 images par seconde en 2027-01-02). Prouve
  que les shaders compilent, que la passe finale s execute, que la touche G
  coupe bien l etalonnage et que la console reste propre.
- `simule` : le navigateur annonce une carte graphique modeste (le nom du
  pilote est masque au moteur) ; le profil materiel `performance` s applique,
  avec anticrenelage et tampon 800 x 1862. Ce palier eteint la chaine par
  defaut et la degradation dynamique (cadence logicielle basse) la couperait :
  le script passe donc aussi `?cinema=force` pour verifier le rendu de la
  chaine a cette resolution. Les pixels restent dessines par le processeur
  (environ 1,6 a 1,8 image par seconde). Utile pour juger couleurs, halo et
  grain, pas la fluidite.

Les captures (canevas 800 x 1862, borne par la mise en page malgre une fenetre
1080 x 1920 ; a 1, 4 et 8 secondes de marche apres la touche G) et le rapport
JSON sont attaches a l execution, dans l artefact `rendu-cinema`. Sur ce
dernier point, la mesure de 2027-01-02 apres correction ne montre plus d image
brulee : exposition 0,09, courbe en S une seule fois, luminance moyenne 0,436 avec
etalonnage contre 0,457 sans.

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
s active d elle-meme si le profil automatique retenu est `balanced` ou
superieur ; sur le palier `performance` il faut `?cinema=force`, et le rapport
donne la cadence mesuree.
