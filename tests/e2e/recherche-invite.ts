import type { Page } from '@playwright/test';

/**
 * Cherche des yeux un objet manipulable, comme quelqu un qui entre dans une
 * piece : avancer par segments, balayer du regard a chaque segment, jusqu a
 * ce que l invite propose ce qu on cherche.
 *
 * La recherche est une boucle fermee dans la page, bornee en images et non
 * en temps reel : a tres basse cadence (rendu logiciel d integration), une
 * image deplace le joueur d au plus un demi-metre et tourne sa tete d au
 * plus vingt degres, quelle que soit la duree reelle de l image. Compter
 * les images donne donc une distance et un angle bornes, identiques sur
 * toutes les machines, la ou un maintien calibre en millisecondes depassait
 * la fenetre d invite ou n avancait pas assez selon la cadence (runs CI
 * n°62 a 69). La touche est relachee dans la page des que l invite attendue
 * apparait, observee par MutationObserver et a chaque image, sans attendre
 * un aller-retour Playwright sur un fil principal sature.
 *
 * Le balayage apres chaque segment compte autant que l avance : un
 * personnage qui traverse l allee en sens inverse masque l invite du poste
 * derriere lui tant qu on regarde droit devant, mais le poste redevient la
 * cible des qu on tourne la tete vers lui. Avancer droit jusqu au mur, puis
 * pivoter sur place, ne le retrouvait jamais : il etait alors hors de
 * portee.
 */
export async function chercherUnObjetManipulable(
  page: Page,
  attendu: RegExp,
): Promise<void> {
  await page.evaluate(
    (motif) =>
      new Promise<void>((resolve) => {
        const attenduRe = new RegExp(motif);
        const trouve = (): boolean =>
          attenduRe.test(
            document.querySelector('.campus3d__invite')?.textContent ?? '',
          );

        /*
         * Maintient une touche jusqu a l invite attendue, ou jusqu a une
         * borne d images et de duree : les deux conditions ensemble bornent
         * le deplacement a basse cadence (les images) comme a haute cadence
         * (la duree). Renvoie vrai si l invite est la a l arret, apres
         * quelques images de freinage et de rendu de l invite.
         */
        const maintenir = (
          touche: string,
          imagesMin: number,
          dureeMinMs: number,
        ): Promise<boolean> =>
          new Promise<boolean>((finSegment) => {
            if (trouve()) {
              finSegment(true);
              return;
            }
            let termine = false;
            const relacher = (): void => {
              if (termine) return;
              termine = true;
              observateur.disconnect();
              window.dispatchEvent(
                new KeyboardEvent('keyup', { code: touche, bubbles: true }),
              );
              // Laisser le freinage s achever et l invite se rendre, puis
              // juger sur l etat stable, pas sur une image de passage.
              let restantes = 3;
              const attendre = (): void => {
                restantes -= 1;
                if (restantes <= 0) finSegment(trouve());
                else requestAnimationFrame(attendre);
              };
              requestAnimationFrame(attendre);
            };
            const observateur = new MutationObserver(() => {
              if (trouve()) relacher();
            });
            observateur.observe(document.body, {
              childList: true,
              subtree: true,
              characterData: true,
            });
            window.dispatchEvent(
              new KeyboardEvent('keydown', { code: touche, bubbles: true }),
            );
            const debut = Date.now();
            let images = 0;
            const boucle = (): void => {
              if (termine) return;
              images += 1;
              if (
                trouve() ||
                (images >= imagesMin && Date.now() - debut >= dureeMinMs)
              ) {
                relacher();
                return;
              }
              requestAnimationFrame(boucle);
            };
            requestAnimationFrame(boucle);
          });

        void (async () => {
          /*
           * Motif de recherche d un visiteur : droit devant d abord, par
           * segments entrecoupes de balayages complets (le balayage rend
           * l orientation de depart, a quelques degres pres, a toute
           * cadence), puis les cotes de la piece, puis en reculant. Les
           * segments lateraux comptent : la baie de la salle reseau, au
           * fond a gauche, perd toujours contre la console voisine tant
           * qu on avance droit, et ne devient la cible qu en se decalent
           * vers elle puis en tournant la tete.
           */
          // KeyW/KeyA : positions physiques des touches Z/Q d un clavier AZERTY.
          const AVANCE: [string, number, number] = ['KeyW', 8, 1_500];
          const RECULE: [string, number, number] = ['KeyS', 8, 1_500];
          const GAUCHE: [string, number, number] = ['KeyA', 8, 1_500];
          const DROITE: [string, number, number] = ['KeyD', 8, 1_500];
          const BALAYAGE: [string, number, number] = ['ArrowRight', 18, 2_900];
          const motif = [
            AVANCE, BALAYAGE, AVANCE, BALAYAGE,
            GAUCHE, BALAYAGE, DROITE, DROITE, BALAYAGE,
            RECULE, BALAYAGE, RECULE, BALAYAGE,
            AVANCE, BALAYAGE,
          ];
          for (const [touche, images, duree] of motif) {
            if (await maintenir(touche, images, duree)) break;
          }
          resolve();
        })();
      }),
    attendu.source,
  );
}

/**
 * Pilotage en boucle fermee jusqu a un point d approche exact, pour le
 * parcours des Bureaux.
 *
 * La recherche par balayage ci-dessus restait aleatoire en integration
 * (run n°70 : 1 echec, 2 instables, malgre 12/12 en local) : a tres basse
 * cadence, chaque image deplace le joueur jusqu a un demi-metre, et la
 * fenetre ou l invite propose « Utiliser » le long de l allee est plus
 * etroite que ce pas. Ici on ne cherche plus : on pilote, comme un
 * utilisateur qui voit ou il est. La sonde de position du campus donne la
 * position et le cap reels ; chaque impulsion de touche est relachee dans
 * la page des que le deplacement mesure atteint la consigne, puis on
 * laisse freiner et on remesure. Le point d approche est devant le poste
 * de Camille, decale dans l allee : l ecran y est a ~1,5 m droit devant,
 * Camille assise derriere son bureau perd le score d interaction avec une
 * marge superieure au bonus d hysteresis, et Thomas est hors de portee.
 * Meme parcours, meme exigence finale : invite « Utiliser », ouverture
 * reelle du poste Linux par la touche E.
 */
export async function allerDevantLePosteDeCamille(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        interface Sonde {
          position: readonly [number, number, number];
          yaw: number;
        }
        const sonde = (
          window as unknown as Record<string, (() => Sonde) | undefined>
        ).__tssrPositionJoueur;
        if (!sonde) {
          reject(new Error('sonde de position du joueur absente'));
          return;
        }
        const touche = (code: string, enfoncee: boolean): void => {
          window.dispatchEvent(
            new KeyboardEvent(enfoncee ? 'keydown' : 'keyup', { code, bubbles: true }),
          );
        };
        const images = (nombre: number): Promise<void> =>
          new Promise((fin) => {
            let restantes = nombre;
            const boucle = (): void => {
              restantes -= 1;
              if (restantes <= 0) fin();
              else requestAnimationFrame(boucle);
            };
            requestAnimationFrame(boucle);
          });
        const ecartCap = (voulu: number, actuel: number): number => {
          let ecart = voulu - actuel;
          while (ecart > Math.PI) ecart -= 2 * Math.PI;
          while (ecart < -Math.PI) ecart += 2 * Math.PI;
          return ecart;
        };

        /*
         * Une impulsion : touche enfoncee jusqu a ce que la mesure ait
         * bouge de la consigne, relachee immediatement dans la page, puis
         * freinage laisse s achever avant de juger. Bornee en images pour
         * ne jamais rester coince si le joueur bute sur un obstacle.
         */
        const impulsion = async (
          code: string,
          mesure: () => number,
          consigne: number,
        ): Promise<void> => {
          const depart = mesure();
          touche(code, true);
          for (let image = 0; image < 120; image += 1) {
            await images(1);
            if (Math.abs(mesure() - depart) >= consigne) break;
          }
          touche(code, false);
          await images(4);
        };

        const pivoterVers = async (cap: number): Promise<void> => {
          for (let essai = 0; essai < 40; essai += 1) {
            const ecart = ecartCap(cap, sonde().yaw);
            if (Math.abs(ecart) < 0.1) return;
            await impulsion(
              ecart > 0 ? 'ArrowRight' : 'ArrowLeft',
              () => sonde().yaw,
              Math.min(Math.abs(ecart) - 0.05, 0.3),
            );
          }
        };

        const avancerVers = async (x: number, z: number): Promise<void> => {
          for (let essai = 0; essai < 60; essai += 1) {
            const [px, , pz] = sonde().position;
            const dx = x - px;
            const dz = z - pz;
            const distance = Math.hypot(dx, dz);
            if (distance < 0.3) return;
            await pivoterVers(Math.atan2(dx, dz));
            const avant = sonde().position;
            await impulsion(
              'KeyW',
              () => {
                const [cx, , cz] = sonde().position;
                return Math.hypot(cx - avant[0], cz - avant[2]);
              },
              // Le freinage ajoute jusqu a ~0,3 m : on vise court, la
              // boucle remesure et corrige, au lieu de depasser la cible.
              Math.max(0.08, Math.min(distance - 0.35, 0.5)),
            );
          }
        };

        void (async () => {
          try {
            // Allee d entree des Bureaux, puis decalage vers le poste de
            // Camille (ecran a (-10,3 ; -6,1)), loin de Thomas.
            await avancerVers(-7, -5.6);
            await avancerVers(-8.85, -5.65);
            const [px, , pz] = sonde().position;
            await pivoterVers(Math.atan2(-10.3 - px, -6.1 - pz));
            await images(6);
            resolve();
          } catch (erreur) {
            reject(erreur instanceof Error ? erreur : new Error(String(erreur)));
          }
        })();
      }),
  );
}
