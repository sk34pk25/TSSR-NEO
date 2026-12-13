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
          const AVANCE: [string, number, number] = ['KeyZ', 8, 1_500];
          const RECULE: [string, number, number] = ['KeyS', 8, 1_500];
          const GAUCHE: [string, number, number] = ['KeyQ', 8, 1_500];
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
