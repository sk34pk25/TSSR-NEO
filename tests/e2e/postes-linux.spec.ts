import { expect, test } from '@playwright/test';

/**
 * Postes Linux reels du campus, de bout en bout.
 *
 * On ouvre le poste de Camille depuis le site : le vrai mini Linux demarre,
 * son compte repond, et sa panne reseau est reelle (aucune adresse, ping
 * impossible). Puis on bascule sur le poste de Lea sans redemarrer la
 * machine : autre compte, reseau sain, la passerelle repond au ping via le
 * pont campus. Rien ici ne connait l implementation, seulement ce que voit
 * et tape un utilisateur.
 */
test.describe('postes linux du campus', () => {
  test('fumee : Camille en panne, puis Lea connectee, sur le meme Linux', async ({ page }) => {
    test.setTimeout(240_000);

    await page.goto('./#/postes/pc-camille');
    await page.getByRole('navigation', { name: 'Navigation principale' }).waitFor();
    const priseEnMain = page.getByRole('dialog', { name: 'Prise en main de TSSR NEO' });
    if (await priseEnMain.isVisible().catch(() => false)) {
      await page.getByRole('button', { name: 'Passer' }).click();
      await priseEnMain.waitFor({ state: 'hidden' });
    }

    const terminal = page.getByTestId('poste-linux-terminal');
    await expect(terminal).toBeVisible();
    // Demarrage reel du Linux emule : compte de Camille, prompt a son nom.
    await expect(terminal).toContainText('camille@PC-CAMILLE-01:~$', { timeout: 120_000 });

    await terminal.click();
    await page.keyboard.type('whoami\n', { delay: 20 });
    await expect(terminal).toContainText('camille', { timeout: 15_000 });

    await page.keyboard.type('ip a\n', { delay: 20 });
    await expect(terminal).toContainText('eth0', { timeout: 15_000 });

    // Panne reelle : pas d adresse, la passerelle est injoignable.
    await page.keyboard.type('ping -c 2 -W 2 10.20.10.1\n', { delay: 20 });
    await expect(terminal).toContainText(/unreachable|100% packet loss|0 received/, {
      timeout: 30_000,
    });

    // Bascule de compte sans redemarrage : poste de Lea, a l accueil.
    await page.getByLabel('Changer de poste du campus').selectOption('pc-lea');
    // Regression : frappe des la bascule, sans clic ni attente du prompt.
    // Le premier caractere ne doit pas etre avale (« hoami »).
    await page.keyboard.type('whoami\n', { delay: 20 });
    await expect(terminal).toContainText('lea@PC-LEA-01:~$', { timeout: 60_000 });
    await expect(terminal).toContainText(/lea@PC-LEA-01:~\$ whoami\nlea\b/, {
      timeout: 15_000,
    });
    await expect(terminal).not.toContainText(/\$ hoami/);

    // Reseau sain : le pont campus repond a l ARP puis a l ICMP.
    await page.keyboard.type('ping -c 2 -W 3 10.20.10.1\n', { delay: 20 });
    await expect(terminal).toContainText(/2 packets transmitted, 2 received|0% packet loss/, {
      timeout: 30_000,
    });
  });
});
