// Point d'entrée de la scène « campus extérieur » (chantier TSSR-NEO).
// Les étapes se cumulent dans l'ordre des prompts adaptés :
// 1 géométrie, 2 matière, 3 reflets, 4 nuit, 5 pluie volumétrique, 6 étalonnage.
import { creerContexte, demarrerBoucle } from './scene-commune.js';
import { construireGeometrie } from './etape1-geometrie.js';
import { construireMobilier } from './etape1-mobilier.js';
import { appliquerMatiere, chargerJoueur } from './etape2-matiere.js';
import { construireEtudiants } from './etape2-etudiants.js';
import { appliquerReflets } from './etape3-reflets.js';
import { appliquerNuit } from './etape4-nuit.js';
import { appliquerPluie } from './etape5-pluie.js';
import { appliquerEtalonnage } from './etape6-etalonnage.js';

const C = creerContexte();
construireGeometrie(C);
construireMobilier(C);
appliquerMatiere(C);
chargerJoueur(C);
construireEtudiants(C);
const reflets = appliquerReflets(C);
const nuit = appliquerNuit(C, reflets);
const pluie = appliquerPluie(C, nuit);
const etalonnage = appliquerEtalonnage(C, { reflets, nuit, pluie });

demarrerBoucle(C, (dt, t) => {
  reflets.rendre(dt, t);
  nuit.rendre(dt, t);
  pluie.rendre(dt, t);
  etalonnage.rendre(dt, t);
});

window.__pret = true;
