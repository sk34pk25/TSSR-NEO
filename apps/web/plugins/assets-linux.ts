import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const ici = dirname(fileURLToPath(import.meta.url));
const RACINE_ASSETS = resolve(ici, '../../../assets/linux');

/*
 * Liste fermee des fichiers du poste Linux : emulateur v86, BIOS et image
 * Buildroot/BusyBox. Rien d autre ne part dans le site publie, meme si un
 * fichier de travail traine un jour dans assets/linux/.
 */
const FICHIERS = [
  'libv86.js',
  'v86.wasm',
  'seabios.bin',
  'vgabios.bin',
  'buildroot-bzimage.bin',
  'LICENSE-v86.txt',
  'GPL-2.0.txt',
  'GPL-3.0.txt',
  'LGPL-3.0.txt',
  'SOURCES.md',
] as const;

/*
 * Les 4 binaires (image, wasm, BIOS) vivent dans le depot en base64
 * texte (<nom>.b64), comme les modeles 3D en glTF texte : le canal de
 * publication ne transporte que du texte. Ils sont decodes ici, au
 * service en developpement comme a la construction ; les empreintes
 * SHA-256 des binaires decodes sont dans assets/linux/SOURCES.md.
 * Un binaire present tel quel (travail local) reste prioritaire.
 */
async function lireAsset(nom: string): Promise<Buffer> {
  const chemin = join(RACINE_ASSETS, nom);
  try {
    await access(chemin);
    return await readFile(chemin);
  } catch {
    const texte = await readFile(`${chemin}.b64`, 'utf8');
    return Buffer.from(texte.replace(/\s+/g, ''), 'base64');
  }
}

const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

/**
 * Mise a disposition du mini Linux des postes (v86 + Buildroot/BusyBox).
 *
 * Meme principe que les modeles 3D : les fichiers vivent a la racine du
 * depot, hors du graphe de modules. Ce greffon les sert en developpement
 * sous /assets/linux/* et les copie tels quels dans dist/assets/linux/
 * a la construction.
 *
 * Chargement strictement paresseux : rien n est reference par la page
 * d entree, donc rien n est precache par le service worker (qui ne
 * precache que le chargement initial). Les quelque 5,5 Mio compresses
 * ne sont telecharges qu a la premiere ouverture d un poste, puis
 * restent en cache navigateur. Voir docs/postes-linux.md.
 */
export function assetsLinux(): Plugin {
  return {
    name: 'tssr-assets-linux',
    configureServer(server) {
      server.middlewares.use(async (requete, reponse, suivant) => {
        const url = requete.url ?? '';
        const marqueur = '/assets/linux/';
        const position = url.indexOf(marqueur);
        if (position === -1) {
          suivant();
          return;
        }
        const relatif = decodeURIComponent(
          url.slice(position + marqueur.length).split('?')[0] ?? '',
        );
        // Aucune remontee hors du repertoire d assets, et liste fermee.
        const chemin = resolve(RACINE_ASSETS, relatif);
        if (
          !chemin.startsWith(RACINE_ASSETS) ||
          !(FICHIERS as readonly string[]).includes(relatif)
        ) {
          reponse.statusCode = 403;
          reponse.end();
          return;
        }
        try {
          const contenu = await lireAsset(relatif);
          const extension = relatif.slice(relatif.lastIndexOf('.'));
          reponse.setHeader('Content-Type', TYPES[extension] ?? 'application/octet-stream');
          reponse.setHeader('Content-Length', String(contenu.length));
          reponse.end(contenu);
        } catch {
          suivant();
        }
      });
    },
    async closeBundle() {
      const destination = resolve(ici, '../dist/assets/linux');
      await mkdir(destination, { recursive: true });
      let octets = 0;
      for (const nom of FICHIERS) {
        const contenu = await lireAsset(nom);
        await writeFile(join(destination, nom), contenu);
        octets += contenu.length;
      }
      this.info?.(
        `poste Linux copie : ${FICHIERS.length} fichiers, ${Math.round(octets / 1024)} Ko (paresseux, jamais precache)`,
      );
    },
  };
}
