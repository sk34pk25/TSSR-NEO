/**
 * Verification du rendu cinema, pour la mise au point.
 *
 * Le navigateur des machines d integration dessine en rendu logiciel
 * (SwiftShader) : le moteur y eteint la chaine cinema, trop couteuse sans
 * pilote graphique. Ce script la rallume pour la mise au point, avance dans
 * l allee et capture a 1, 4 et 8 secondes, en relevant erreurs,
 * avertissements et cadence.
 *
 * Deux modes :
 *  - force (defaut) : le parametre ?cinema=force installe la chaine sur le
 *    profil logiciel tel quel (image de petite taille interne, rapide) ;
 *  - simule : le moteur croit parler a une carte graphique modeste et applique
 *    donc son profil materiel (performance, anticrenelage actif). Le palier
 *    performance eteint la chaine par defaut et la degradation dynamique la
 *    couperait : ?cinema=force la maintient allumee pour verifier son rendu a
 *    ce palier. Les pixels restent dessines par le processeur.
 *
 * Ce n est pas une preuve de fluidite sur une vraie carte graphique :
 * seulement celle que les shaders compilent et que l image sort.
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const PORT = Number(process.env.TSSR_CINEMA_PORT ?? 4173);
const BASE = process.env.TSSR_TEST_URL ?? `http://localhost:${PORT}/`;
const OUT = process.env.OUT ?? 'reports/rendu-cinema';
const MODE = process.env.TSSR_CINEMA_MODE ?? 'force';

await mkdir(OUT, { recursive: true });

const rapport = {
  debut: new Date().toISOString(),
  mode: MODE,
  base: BASE,
  navigateur: undefined,
  contexte: undefined,
  cadence: {},
  captures: [],
  erreurs: [],
  avertissements: [],
  erreursPage: [],
  anomalies: [],
};

let serveur;
if (process.env.TSSR_TEST_URL === undefined) {
  serveur = spawn('npm', ['run', 'preview', '-w', '@tssr/web'], {
    stdio: 'ignore',
    shell: process.platform === 'win32',
  });
  const limite = Date.now() + 120000;
  let pret = false;
  while (!pret && Date.now() < limite) {
    try {
      const reponse = await fetch(BASE);
      pret = reponse.ok;
    } catch {
      pret = false;
    }
    if (!pret) await new Promise((resoudre) => setTimeout(resoudre, 1000));
  }
  if (!pret) {
    process.stdout.write('Serveur de previsualisation indisponible.\n');
    process.exit(1);
  }
}

const navigateur = await chromium.launch({
  args: ['--use-gl=angle', '--enable-unsafe-swiftshader'],
});
rapport.navigateur = navigateur.version();
const contexte = await navigateur.newContext({
  viewport: { width: 1080, height: 1920 },
  deviceScaleFactor: 1,
});

/*
 * Mode simule : le moteur croit parler a une carte graphique et choisit donc
 * son profil de machine modeste, avec le vrai chemin de rendu. Les pixels
 * restent ceux que le processeur dessine.
 */
if (MODE === 'simule') {
  await contexte.addInitScript({
    content: `
      (() => {
        const noms = {
          37445: 'Google Inc. (NVIDIA)',
          37446: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Direct3D11 vs_5_0 ps_5_0, D3D11)',
        };
        for (const Classe of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
          if (!Classe) continue;
          const origine = Classe.prototype.getParameter;
          Classe.prototype.getParameter = function (parametre) {
            if (parametre === 37446 && !window.__tssrRendererReel) {
              try {
                window.__tssrRendererReel = String(origine.call(this, parametre));
              } catch {}
            }
            if (Object.prototype.hasOwnProperty.call(noms, parametre)) return noms[parametre];
            return origine.call(this, parametre);
          };
        }
      })();
    `,
  });
}

const page = await contexte.newPage();
page.on('console', (message) => {
  const type = message.type();
  const texte = message.text();
  if (type === 'error') rapport.erreurs.push(texte);
  else if (type === 'warning') rapport.avertissements.push(texte);
});
page.on('pageerror', (erreur) => rapport.erreursPage.push(String(erreur)));

async function attendreImages(nombre, delai = 180000) {
  return page.evaluate(
    ({ n, limite }) =>
      new Promise((resoudre) => {
        let vues = 0;
        const garde = setTimeout(() => resoudre({ vues, expire: true }), limite);
        const tic = () => {
          vues += 1;
          if (vues >= n) {
            clearTimeout(garde);
            resoudre({ vues, expire: false });
          } else requestAnimationFrame(tic);
        };
        requestAnimationFrame(tic);
      }),
    { n: nombre, limite: delai },
  );
}

async function mesurerCadence(duree) {
  return page.evaluate(
    (dureeMs) =>
      new Promise((resoudre) => {
        let images = 0;
        const debut = performance.now();
        const garde = setTimeout(
          () =>
            resoudre({
              images,
              ms: dureeMs,
              fps: Number((images / (dureeMs / 1000)).toFixed(2)),
              expire: true,
            }),
          dureeMs + 60000,
        );
        const tic = (instant) => {
          images += 1;
          if (instant - debut < dureeMs) requestAnimationFrame(tic);
          else {
            clearTimeout(garde);
            const ms = instant - debut;
            resoudre({
              images,
              ms: Math.round(ms),
              fps: Number((images / (ms / 1000)).toFixed(2)),
              expire: false,
            });
          }
        };
        requestAnimationFrame(tic);
      }),
    duree,
  );
}

async function capturer(nom) {
  const chemin = `${OUT}/${nom}.png`;
  await page.locator('canvas').first().screenshot({ path: chemin, timeout: 300000 });
  const contenu = await readFile(chemin);
  rapport.captures.push({
    nom,
    octets: contenu.length,
    empreinte: createHash('sha256').update(contenu).digest('hex').slice(0, 16),
  });
  process.stdout.write(`capture ${nom} : ${contenu.length} octets\n`);
}

const adresse = new URL(BASE);
// Les deux modes forcent la chaine : en simule, le palier performance l eteint
// par defaut et la degradation dynamique (cadence logicielle basse) la couperait.
if (MODE === 'force' || MODE === 'simule') adresse.searchParams.set('cinema', 'force');
adresse.hash = '#/campus';
await page.goto(adresse.toString(), { waitUntil: 'domcontentloaded', timeout: 120000 });

await page.getByRole('navigation', { name: 'Navigation principale' }).waitFor({ timeout: 60000 });
const dialogue = page.getByRole('dialog', { name: 'Prise en main de TSSR NEO' });
if (await dialogue.isVisible().catch(() => false)) {
  await page.getByRole('button', { name: 'Passer' }).click();
  await dialogue.waitFor({ state: 'hidden', timeout: 30000 });
}
await page.locator('.campus3d__hud').waitFor({ timeout: 240000 });
await page.waitForTimeout(3000);
// Referme l aide de prise en main pour des captures propres.
const compris = page.getByRole('button', { name: /J.ai compris/i });
if (await compris.isVisible().catch(() => false)) await compris.click();
const onglet = page.getByRole('tab', { name: 'Sur place' });
if (await onglet.isVisible().catch(() => false)) await onglet.click();

const infos = await page.evaluate(() => {
  const canevas = document.querySelector('canvas');
  return {
    coeurs: navigator.hardwareConcurrency,
    memoire: navigator.deviceMemory ?? null,
    ratioPixel: window.devicePixelRatio,
    rendererReel: window.__tssrRendererReel ?? null,
    canvas: canevas ? { largeur: canevas.width, hauteur: canevas.height } : null,
  };
});
rapport.contexte = infos;
if (MODE !== 'simule') {
  rapport.contexte.rendererReel = await page.evaluate(() => {
    const canevas = document.createElement('canvas');
    const gl = canevas.getContext('webgl2') ?? canevas.getContext('webgl');
    if (!gl) return null;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : null;
  });
}
process.stdout.write(`contexte : ${JSON.stringify(rapport.contexte)}\n`);

await attendreImages(2);
rapport.cadence.arret = await mesurerCadence(4000);
await capturer('00-depart');

// Touche G : coupe l etalonnage, capture, puis le remet.
await page.keyboard.press('KeyG');
await attendreImages(2);
await capturer('01-sans-etalonnage');
await page.keyboard.press('KeyG');
await attendreImages(2);
await capturer('02-avec-etalonnage');

await page.evaluate(() => {
  window.__images = 0;
  window.__compteurActif = true;
  const tic = () => {
    if (!window.__compteurActif) return;
    window.__images += 1;
    requestAnimationFrame(tic);
  };
  requestAnimationFrame(tic);
});
const debut = Date.now();
await page.keyboard.down('KeyW');
for (const [echeance, nom] of [
  [1000, '03-marche-1s'],
  [4000, '04-marche-4s'],
  [8000, '05-marche-8s'],
]) {
  const reste = echeance - (Date.now() - debut);
  if (reste > 0) await page.waitForTimeout(reste);
  await capturer(nom);
}
await page.keyboard.up('KeyW');
const dureeMarche = Date.now() - debut;
const imagesMarche = await page.evaluate(() => {
  window.__compteurActif = false;
  return window.__images;
});
rapport.cadence.marche = {
  images: imagesMarche,
  ms: dureeMarche,
  fps: Number((imagesMarche / (dureeMarche / 1000)).toFixed(2)),
};

const motsSensibles = /cinema|etalonnage|shader/i;
for (const texte of rapport.erreurs) rapport.anomalies.push(`erreur console : ${texte}`);
for (const texte of rapport.erreursPage) rapport.anomalies.push(`erreur de page : ${texte}`);
for (const texte of rapport.avertissements) {
  // SwiftShader signale une « GPU stall due to ReadPixels » a chaque capture :
  // c est le prix de la lecture d image, pas un defaut du rendu.
  if (/GL Driver Message/.test(texte)) continue;
  if (motsSensibles.test(texte)) rapport.anomalies.push(`avertissement : ${texte}`);
}
for (const capture of rapport.captures) {
  if (capture.octets < 20000) rapport.anomalies.push(`capture suspecte (trop petite) : ${capture.nom}`);
}
if (!rapport.cadence.arret || rapport.cadence.arret.images < 1) {
  rapport.anomalies.push('aucune image rendue au repos');
}
if (rapport.cadence.marche.images < 1) rapport.anomalies.push('aucune image rendue pendant la marche');

await contexte.close();
await navigateur.close();
if (serveur) serveur.kill();
rapport.fin = new Date().toISOString();
await writeFile(`${OUT}/rapport.json`, JSON.stringify(rapport, null, 2));
process.stdout.write(`${JSON.stringify(rapport, null, 2)}\n`);
if (rapport.anomalies.length > 0) {
  process.stdout.write(`ANOMALIES : ${rapport.anomalies.length}\n`);
  process.exit(1);
}
process.stdout.write('Rendu cinema : aucune anomalie.\n');
