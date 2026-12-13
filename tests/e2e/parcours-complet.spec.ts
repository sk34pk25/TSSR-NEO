import { expect, test, type Page } from '@playwright/test';

/**
 * Parcours complet d un nouvel utilisateur.
 *
 * Un seul test, deliberement long : il suit la sequence entiere d une premiere
 * visite, du tout premier clic au retour dans le campus. Le decouper en dix
 * petits tests masquerait justement ce que l on cherche a verifier, c est-a-dire
 * qu on peut enchainer sans jamais se perdre ni rien casser.
 */

async function chercherUnObjet(
  page: Page,
  invite: ReturnType<Page['locator']>,
  attendu: RegExp = /./,
): Promise<void> {
  void invite;
  /*
   * Recherche en maintenant la touche, comme un utilisateur qui avance en
   * gardant l oeil sur l invite et s arrete des qu elle propose ce qu il
   * cherche. L ancienne recherche par appuis discrets calibres en temps
   * reel ratait la fenetre d invite a tres basse cadence : le pas reel
   * dependait de l image qui lisait l appui (delta plafonne), et chaque
   * lecture Playwright attendait des secondes sur le fil principal sature
   * par le rendu logiciel (run CI n°68, variante fenetre-etroite en
   * timeout alors que les trois autres passaient). Ici un seul aller-
   * retour : l evenement clavier passe par le meme chemin produit, et la
   * touche est relachee dans la page des que l invite attendue apparait,
   * sans depasser la cible pendant l attente d un aller-retour.
   */
  const chercherEnMaintenant = async (
    touche: string,
    dureeMaxMs: number,
  ): Promise<boolean> =>
    page.evaluate(
      ({ touche, motif, dureeMaxMs }) =>
        new Promise<boolean>((resolve) => {
          const attenduRe = new RegExp(motif);
          const trouve = (): boolean =>
            attenduRe.test(
              document.querySelector('.campus3d__invite')?.textContent ?? '',
            );
          if (trouve()) {
            resolve(true);
            return;
          }
          window.dispatchEvent(
            new KeyboardEvent('keydown', { code: touche, bubbles: true }),
          );
          const debut = Date.now();
          const minuteur = setInterval(() => {
            if (trouve() || Date.now() - debut > dureeMaxMs) {
              clearInterval(minuteur);
              window.dispatchEvent(
                new KeyboardEvent('keyup', { code: touche, bubbles: true }),
              );
              resolve(trouve());
            }
          }, 50);
        }),
      { touche, motif: attendu.source, dureeMaxMs },
    );

  // Droit devant d abord : on arrive face a ce que la piece sert a faire.
  if (await chercherEnMaintenant('KeyZ', 20_000)) return;
  // Repli : un tour d horizon complet, en pivotant sur place.
  if (await chercherEnMaintenant('ArrowRight', 20_000)) return;
  // Puis avancer par etapes en balayant du regard a chaque etape.
  for (let etape = 0; etape < 4; etape += 1) {
    if (await chercherEnMaintenant('KeyZ', 6_000)) return;
    if (await chercherEnMaintenant('ArrowRight', 12_000)) return;
  }

}

test('un nouvel arrivant traverse toute la plateforme sans une erreur', async ({ page }, info) => {
  /*
   * Une seule configuration suffit : ce parcours verifie un enchainement, pas
   * une mise en page. Le rejouer a cinq tailles d ecran couterait dix minutes
   * pour la meme information.
   */
  test.skip(info.project.name !== 'bureau', 'parcours joue une seule fois');
  // Il traverse reellement le batiment a pied : il lui faut du temps, surtout
  // sur une machine d integration sans pilote graphique.
  test.setTimeout(300_000);
  const erreurs: string[] = [];
  page.on('pageerror', (erreur) => erreurs.push(String(erreur).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error') erreurs.push(message.text().slice(0, 200));
  });

  // 1. Premiere visite : la prise en main accueille.
  await page.goto('./#/accueil');
  await page.getByRole('navigation', { name: 'Navigation principale' }).waitFor();
  const priseEnMain = page.getByRole('dialog', { name: 'Prise en main de TSSR NEO' });
  await expect(priseEnMain).toBeVisible();
  // Ce premier clic est aussi le geste qui autorise le son.
  await page.getByRole('button', { name: 'Passer' }).click();
  await expect(priseEnMain).toBeHidden();

  // 2. Le son est actif par defaut.
  await page.goto('./#/reglages');
  await page.getByRole('navigation', { name: 'Navigation principale' }).waitFor();
  await expect(page.getByLabel('Son actif')).toBeChecked();

  // 3. L accueil propose une seule suite.
  await page.getByRole('link', { name: 'Accueil', exact: true }).click();
  await expect(page.locator('.ui-primary')).toBeVisible();

  // 4. Entrer dans les locaux, et y trouver l aide aux commandes.
  await page.getByRole('link', { name: 'NEO Systems', exact: true }).click();
  await page.locator('.campus3d__hud').waitFor({ timeout: 40_000 });
  const aide = page.locator('.campus3d__tutoriel');
  await expect(aide).toBeVisible();
  await expect(aide).toContainText('Z');
  await aide.getByRole('button', { name: 'J ai compris' }).click();

  // 5. Se rendre a l accueil du batiment, marcher, et parler a quelqu un.
  await page.getByRole('button', { name: /S y rendre dans la zone Accueil$/ }).click();
  await page.waitForTimeout(1800);
  const invite = page.locator('.campus3d__invite');
  await chercherUnObjet(page, invite, /Parler a/);
  await expect(invite).toContainText(/Parler a/);
  await page.keyboard.press('KeyE');
  const echange = page.getByRole('dialog').first();
  await expect(echange).toBeVisible();
  await page.keyboard.press('Escape');

  // 6. Aller aux bureaux et utiliser un poste : depuis les postes Linux,
  // l ecran ouvre le vrai mini Linux du compte de la personne, plus
  // l ancien panneau de saisie simulee.
  await page.getByRole('button', { name: /S y rendre dans la zone Bureaux$/ }).click();
  await page.waitForTimeout(1800);
  await chercherUnObjet(page, invite, /Utiliser|Ouvrir/);
  await expect(invite).toContainText(/Utiliser|Ouvrir/);
  await page.keyboard.press('KeyE');
  const outil = page.getByRole('dialog', { name: /Poste|Baie|Console/ });
  await expect(outil).toBeVisible();
  const terminal = outil.getByTestId('poste-linux-terminal');
  await expect(terminal).toBeVisible();
  await expect
    .poll(async () => (await terminal.textContent()) ?? '', { timeout: 120_000 })
    .toMatch(/@[A-Z0-9-]+:~\$/);
  await terminal.click();
  await page.keyboard.type('ip a\n', { delay: 20 });
  await expect
    .poll(async () => (await terminal.textContent()) ?? '', { timeout: 30_000 })
    .toContain('eth0');
  await outil.getByRole('button', { name: 'Retour au campus' }).click();
  await expect(outil).toBeHidden();

  // 7. Aller en salle reseau et inspecter une baie.
  await page.getByRole('button', { name: /S y rendre dans la zone Salle reseau$/ }).click();
  await page.waitForTimeout(1800);
  await chercherUnObjet(page, invite, /Ouvrir/);
  await expect(invite).toContainText(/Ouvrir/);
  await page.keyboard.press('KeyE');
  await expect(page.getByRole('dialog').first()).toBeVisible();
  await page.keyboard.press('Escape');

  // 8. Ouvrir les commandes et remapper une touche.
  await page.getByRole('button', { name: '? Commandes' }).click();
  const commandes = page.getByRole('dialog', { name: 'Commandes' });
  await expect(commandes).toBeVisible();
  await commandes.getByRole('button', { name: 'Changer la touche de Avancer' }).click();
  await page.keyboard.press('KeyT');
  await expect(commandes.getByRole('button', { name: 'Changer la touche de Avancer' })).toHaveText(
    'T',
  );
  await commandes.getByRole('button', { name: 'Reinitialiser les commandes' }).click();
  await commandes.getByRole('button', { name: 'Fermer' }).click();

  // 9. Revenir au campus : on n a jamais quitte la route.
  expect(page.url()).toContain('#/campus');
  expect(erreurs, 'erreurs de console pendant le parcours').toEqual([]);
});
