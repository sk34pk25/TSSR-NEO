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

  test('DHCP reel depuis le compte apres reparation du VLAN simule', async ({ page }) => {
    test.setTimeout(300_000);

    // 1. Mission : reparer le VLAN du port de Camille dans la simulation.
    await page.goto('./#/accueil');
    await page.getByRole('navigation', { name: 'Navigation principale' }).waitFor();
    const priseEnMain = page.getByRole('dialog', { name: 'Prise en main de TSSR NEO' });
    if (await priseEnMain.isVisible().catch(() => false)) {
      await page.getByRole('button', { name: 'Passer' }).click();
      await priseEnMain.waitFor({ state: 'hidden' });
    }
    await page.getByRole('button', { name: /^(Commencer|Reprendre)$/ }).click();
    await page.waitForURL(/#\/mission/);
    await page.getByRole('tab', { name: 'Console équipement' }).click();
    const saisie = page.getByLabel(/Saisie de commande/);
    const executer = page.getByRole('button', { name: /Exécuter la commande/ });
    for (const commande of [
      'configure terminal',
      'interface Gi0/2',
      'switchport access vlan 10',
      'end',
    ]) {
      await saisie.fill(commande);
      await executer.click();
    }

    // 2. Poste Linux de Camille : udhcpc depuis son compte (uid 1000) doit
    //    obtenir un vrai bail via le pont, plus « Operation not permitted ».
    await page.goto('./#/postes/pc-camille');
    const terminal = page.getByTestId('poste-linux-terminal');
    await expect(terminal).toBeVisible();
    await expect(terminal).toContainText('camille@PC-CAMILLE-01:~$', { timeout: 120_000 });
    await terminal.click();
    await page.keyboard.type('udhcpc -i eth0\n', { delay: 20 });
    await expect(terminal).toContainText(/lease of 10\.20\.10\.\d+ obtained/, {
      timeout: 60_000,
    });
    await expect(terminal).not.toContainText('Operation not permitted');
    await page.keyboard.type('ip a\n', { delay: 20 });
    await expect(terminal).toContainText(/inet 10\.20\.10\.\d+/, { timeout: 15_000 });

    // 3. Retour a la liste puis reouverture du meme poste : le prompt est la.
    await page.getByRole('button', { name: 'Retour à la liste des postes' }).click();
    await page.getByRole('button', { name: 'Ouvrir ce poste' }).nth(1).click();
    await expect(terminal).toContainText('camille@PC-CAMILLE-01:~$', { timeout: 30_000 });
  });

  test('exterieur hybride : DNS, ping et web reels, sans compte', async ({ page }) => {
    test.setTimeout(240_000);
    // Aucun Internet reel en CI : DoH, sonde et page sont interceptes,
    // avec les en-tetes CORS que le vrai example.com autorise.
    await page.route('https://cloudflare-dns.com/**', async (route) => {
      await route.fulfill({
        contentType: 'application/dns-json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({
          Answer: [{ name: 'example.com', type: 1, TTL: 300, data: '93.184.215.14' }],
        }),
      });
    });
    await page.route('https://example.com/**', async (route) => {
      await route.fulfill({ status: 200, body: '' });
    });
    await page.route('http://example.com/**', async (route) => {
      await route.fulfill({
        contentType: 'text/html; charset=utf-8',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: '<h1>Exemple exterieur</h1>',
      });
    });

    await page.goto('./#/postes/pc-lea');
    await page.getByRole('navigation', { name: 'Navigation principale' }).waitFor();
    const priseEnMain = page.getByRole('dialog', { name: 'Prise en main de TSSR NEO' });
    if (await priseEnMain.isVisible().catch(() => false)) {
      await page.getByRole('button', { name: 'Passer' }).click();
      await priseEnMain.waitFor({ state: 'hidden' });
    }
    const terminal = page.getByTestId('poste-linux-terminal');
    await expect(terminal).toContainText('lea@PC-LEA-01:~$', { timeout: 120_000 });
    await terminal.click();

    await page.keyboard.type('ping -c 1 -W 5 example.com\n', { delay: 20 });
    await expect(terminal).toContainText('93.184.215.14', { timeout: 30_000 });
    await expect(terminal).toContainText(/1 packets transmitted, 1 received|0% packet loss/, {
      timeout: 30_000,
    });

    await page.keyboard.type('wget -qO- http://example.com/\n', { delay: 20 });
    await expect(terminal).toContainText('Exemple exterieur', { timeout: 30_000 });
  });
});
