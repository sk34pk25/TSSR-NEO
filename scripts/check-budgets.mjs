#!/usr/bin/env node
/**
 * Controle des budgets de performance sur la construction de production.
 *
 * On distingue le **chargement initial** (ce que toute visite telecharge) des
 * **blocs paresseux** (moteur graphique, campus), qui ne sont recuperes que
 * lorsque l utilisateur ouvre l ecran concerne. Confondre les deux masquerait
 * une regression sur le chemin critique.
 *
 * Un depassement fait echouer la publication.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = join(root, 'apps/web/dist');

/**
 * Budgets en kilo-octets compresses (gzip).
 *
 * Arithmetique coherente (audit 2026-12-13 : 400 + 200 + 3500 depassait le
 * total de 4000 avant meme le mobilier) : le total servi est la somme des
 * enveloppes, chacune mesuree sur le build reel.
 * - initial : ce que toute visite telecharge (html, css, js initial) ;
 * - js paresseux : tous les blocs JS charges a la demande (campus, moteur
 *   3D, vue materielle), pas seulement le chunk nomme moteur-3d ;
 * - personnages : six Rocketbox en .glb, charges a l ouverture du campus ;
 * - objets 3D : mobilier realiste et accessoires, charges par distance
 *   zone par zone (jamais tous d un coup), jamais precaches ;
 * - linux des postes : emulateur v86, BIOS et image Buildroot/BusyBox
 *   (assets/linux/, servis sous dist/assets/linux/), telecharges
 *   uniquement a la premiere ouverture d un poste, jamais precaches.
 *   Mesure reelle au 2026-12-13 : environ 2476 Ko gzip (image 1904,3 ;
 *   v86.wasm 373,9 ; libv86.js 92,5 ; seabios 65,8 ; vgabios 16,0 ;
 *   licences ~25), soit environ 2,5 Mo telecharges a la premiere ouverture
 *   d un poste. Enveloppe conservee a 5800 Ko (marge pour l image).
 *
 * Total = 400 + 500 + 3400 + 3600 + 5800 = 13700 Ko.
 */
const BUDGETS = {
  initialJsKb: 320,
  initialCssKb: 60,
  initialTotalKb: 400,
  lazyJsKb: 500,
  lazyCharactersKb: 3400,
  lazyObjectsKb: 3600,
  lazyLinuxKb: 5800,
  shippedTotalKb: 13700,
};

function gzipKb(file) {
  return gzipSync(readFileSync(file)).length / 1024;
}

function collect(dir) {
  const files = [];
  const walk = (current) => {
    for (const entry of readdirSync(current)) {
      const full = join(current, entry);
      if (statSync(full).isDirectory()) walk(full);
      else files.push(full);
    }
  };
  walk(dir);
  return files;
}

let files;
try {
  files = collect(distDir);
} catch {
  console.error(`Aucune construction trouvee dans ${distDir}. Lancez "npm run build" d abord.`);
  process.exit(1);
}

// Les fichiers de source map ne sont jamais telecharges par les utilisateurs.
const shipped = files.filter((file) => !file.endsWith('.map'));

// Le chargement initial est defini par ce que la page d entree reference.
const referenced = new Set();
try {
  const html = readFileSync(join(distDir, 'index.html'), 'utf8');
  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (match[1])
      referenced.add(
        match[1]
          .replace(/^\.?\//, '')
          .split('/')
          .pop(),
      );
  }
} catch {
  console.error('index.html introuvable : impossible de distinguer le chargement initial.');
  process.exit(1);
}

const rel = (file) => relative(distDir, file).split(sep).join('/');
// Le Linux des postes a sa propre enveloppe paresseuse : ses fichiers
// (libv86.js compris, malgre son extension .js) ne comptent ni dans le
// chargement initial, ni dans le JavaScript paresseux de l interface.
const isLinux = (file) => rel(file).startsWith('assets/linux/');
// Classement par chemin relatif complet, pas par nom de fichier seul
// (une collision de basename faussait le classement).
const isInitial = (file) => {
  if (isLinux(file)) return false;
  const chemin = rel(file);
  return chemin === 'index.html' || referenced.has(chemin) || referenced.has(chemin.split('/').pop());
};

const initialJs = shipped.filter((f) => isInitial(f) && f.endsWith('.js'));
const initialCss = shipped.filter((f) => isInitial(f) && f.endsWith('.css'));
const initial = shipped.filter(isInitial);
const lazyJs = shipped.filter((f) => !isInitial(f) && !isLinux(f) && f.endsWith('.js'));
const lazyLinux = shipped.filter(isLinux);
const lazyCharacters = shipped.filter((f) => rel(f).includes('assets/3d/characters/'));
const lazyObjects = shipped.filter(
  (f) => rel(f).includes('assets/3d/') && !rel(f).includes('assets/3d/characters/'),
);

const sum = (list) => list.reduce((total, file) => total + gzipKb(file), 0);

const rows = [
  { label: 'JavaScript initial', value: sum(initialJs), budget: BUDGETS.initialJsKb },
  { label: 'CSS initial', value: sum(initialCss), budget: BUDGETS.initialCssKb },
  { label: 'Chargement initial, total', value: sum(initial), budget: BUDGETS.initialTotalKb },
  { label: 'JavaScript paresseux (3D)', value: sum(lazyJs), budget: BUDGETS.lazyJsKb },
  {
    label: 'Personnages 3D (paresseux)',
    value: sum(lazyCharacters),
    budget: BUDGETS.lazyCharactersKb,
  },
  {
    label: 'Objets 3D (paresseux, par zone)',
    value: sum(lazyObjects),
    budget: BUDGETS.lazyObjectsKb,
  },
  {
    label: 'Linux des postes (paresseux)',
    value: sum(lazyLinux),
    budget: BUDGETS.lazyLinuxKb,
  },
  { label: 'Tout le contenu servi', value: sum(shipped), budget: BUDGETS.shippedTotalKb },
];

let failed = false;
console.log('\nBudgets de performance (gzip)\n');
for (const row of rows) {
  const ratio = (row.value / row.budget) * 100;
  const status = row.value > row.budget ? 'DEPASSE' : 'ok';
  if (row.value > row.budget) failed = true;
  console.log(
    `  ${row.label.padEnd(30)} ${row.value.toFixed(1).padStart(8)} Ko / ${String(row.budget).padStart(5)} Ko  (${ratio.toFixed(0)} %)  ${status}`,
  );
}

console.log(
  `\n  Blocs paresseux : ${
    shipped
      .filter((f) => !isInitial(f))
      .map(rel)
      .join(', ') || 'aucun'
  }\n`,
);

if (failed) {
  console.error('Budget de performance depasse : la publication est bloquee.');
  process.exit(1);
}
