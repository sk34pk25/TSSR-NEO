import { PontCampus, type EvenementPont } from './bridge.ts';
import type { EtatReseauPoste, PosteSpec } from './registry.ts';

/**
 * Un seul mini Linux reel (v86 + Buildroot/BusyBox), partage par tous les
 * postes du campus.
 *
 * Le prototype du 2026-12-13 a prouve le principe sur le poste de Camille.
 * Ici, la meme machine reste en vie quand on change de poste : on repasse
 * par le compte technicien interne, on reconfigure nom, compte et reseau
 * selon le registre et l etat de la simulation, puis on ouvre la session de
 * la personne. Les fichiers crees sur un poste survivent donc au passage
 * sur un autre, comme sur de vraies machines d un meme parc.
 *
 * Rien n est telecharge avant la premiere ouverture d un poste : la
 * bibliotheque, le BIOS et l image Linux vivent dans `assets/linux/` et ne
 * sont recuperes qu a ce moment-la, puis mis en cache par le navigateur.
 */

export type PhasePoste = 'telechargement' | 'demarrage' | 'preparation' | 'pret' | 'erreur';

export interface EtatMachine {
  phase: PhasePoste;
  posteId: string | undefined;
  /** Duree mesuree entre l ouverture et le premier prompt utilisable. */
  bootMs: number | undefined;
  erreur: string | undefined;
}

type EcouteurSerie = (texte: string) => void;
type EcouteurEtat = (etat: EtatMachine) => void;

interface EmulateurV86 {
  add_listener(nom: string, fn: (valeur: never) => void): void;
  serial0_send(texte: string): void;
  destroy?: () => void;
  stop?: () => void;
}

declare global {
  interface Window {
    V86?: new (options: Record<string, unknown>) => EmulateurV86;
  }
}

/*
 * Mot de passe du compte technicien interne. Ce n est pas un secret de
 * production : c est l acces d administration d un laboratoire pedagogique,
 * comme le compte administrateur local d un parc de formation. Les comptes
 * des personnes, eux, n ont aucun droit d administration.
 */
const MOT_DE_PASSE_TECHNICIEN = 'neo-technicien';
/* Empreinte md5crypt du mot de passe ci-dessus, ecrite dans /etc/shadow. */
const EMPREINTE_TECHNICIEN = '$1$neo2026$72j.u3xTmiWhf8Kez50of0';

function baseAssets(): string {
  const base = typeof __TSSR_BASE_PATH__ === 'string' ? __TSSR_BASE_PATH__ : '/';
  return `${base.endsWith('/') ? base : `${base}/`}assets/linux/`;
}

let chargementBibliotheque: Promise<void> | undefined;

function chargerBibliotheque(): Promise<void> {
  if (window.V86) return Promise.resolve();
  chargementBibliotheque ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `${baseAssets()}libv86.js`;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error('La bibliotheque du mini Linux n a pas pu etre telechargee.'));
    document.head.appendChild(script);
  });
  return chargementBibliotheque;
}

/** Echappe une valeur pour un script shell entre apostrophes. */
function shellQuote(valeur: string): string {
  return `'${valeur.replaceAll("'", "'\\''")}'`;
}

/**
 * Script de preparation d un poste, execute en root dans le vrai Linux.
 *
 * Il est genere depuis le registre : ajouter un poste au registre suffit,
 * aucun cas particulier n est code ici. Les fichiers ne sont crees qu a la
 * premiere visite du compte, pour ne pas ecraser le travail de l eleve.
 */
export function scriptPreparation(poste: PosteSpec, etat: EtatReseauPoste): string {
  /*
   * Prompt dynamique : le compte technicien interne doit se reconnaitre
   * (root@...#) pour que la bascule de poste sache ou elle en est, et
   * chaque personne voit son propre compte et le nom de sa machine.
   */
  const profilShell = [
    // /usr/local/bin d abord : le wrapper udhcpc cible y vit (voir plus bas).
    'export PATH=/usr/local/bin:$PATH:/sbin:/usr/sbin',
    'if [ "$(id -u)" = "0" ]; then export PS1="root@$(hostname):~# "; ' +
      'else export PS1="$USER@$(hostname):~$ "; fi',
    'cd "$HOME" 2>/dev/null',
  ].join('\n');

  const lignes: string[] = [
    'stty -echo',
    `hostname ${shellQuote(poste.hostname)}`,
    `echo ${shellQuote(poste.hostname)} > /etc/hostname`,
    // Acces technicien interne, pour basculer d un poste a l autre.
    `sed -i ${shellQuote(`s|^root:[^:]*:|root:${EMPREINTE_TECHNICIEN}:|`)} /etc/shadow 2>/dev/null`,
    `grep -q ${shellQuote(`^${poste.compte}:`)} /etc/passwd || adduser -D -h ${shellQuote(`/home/${poste.compte}`)} -s /bin/sh ${shellQuote(poste.compte)} 2>/dev/null`,
    `mkdir -p ${shellQuote(`/home/${poste.compte}`)}`,
  ];

  for (const fichier of poste.fichiers) {
    // Le registre declare des chemins absolus ; un chemin relatif est
    // interprete depuis le domicile du compte.
    const chemin = fichier.chemin.startsWith('/')
      ? fichier.chemin
      : `/home/${poste.compte}/${fichier.chemin}`;
    const dossier = chemin.slice(0, chemin.lastIndexOf('/'));
    lignes.push(
      `mkdir -p ${shellQuote(dossier)}`,
      `[ -e ${shellQuote(chemin)} ] || printf '%s\\n' ${shellQuote(fichier.contenu)} > ${shellQuote(chemin)}`,
    );
  }

  lignes.push(
    /*
     * Le /etc/profile de l image tente des montages reserves a root et
     * ecrase le prompt : on le remplace par le profil du poste, comme le
     * prototype. Le shell de connexion le lit a chaque bascule de compte.
     */
    `printf '%s\\n' ${shellQuote(profilShell)} > /etc/profile`,
    `printf '%s\\n' ${shellQuote(profilShell)} > ${shellQuote(`/home/${poste.compte}/.profile`)}`,
    `chown -R ${shellQuote(`${poste.compte}:${poste.compte}`)} ${shellQuote(`/home/${poste.compte}`)} 2>/dev/null`,
    // Reseau : l etat vient de la simulation, pas d un decor.
    'ip addr flush dev eth0 2>/dev/null',
    'ip link set eth0 down 2>/dev/null',
    `ip link set eth0 address ${shellQuote(poste.mac)} 2>/dev/null`,
  );

  if (etat.linkUp) {
    lignes.push('ip link set eth0 up 2>/dev/null');
    if (etat.ip) {
      lignes.push(
        `ip addr add ${shellQuote(`${etat.ip}/${etat.prefixe}`)} dev eth0 2>/dev/null`,
        `ip route add default via ${shellQuote(etat.gateway)} 2>/dev/null`,
      );
    }
  }

  /*
   * DHCP depuis le compte utilisateur, sans droit general.
   *
   * `udhcpc` exige root (socket brute + configuration d interface) : depuis
   * le compte de la personne il echouait en « Operation not permitted », et
   * apres reparation du VLAN aucun bail n etait obtainable. Equivalent d un
   * sudo cible : un petit assistant root ne sait faire qu une chose,
   * lancer le vrai udhcpc sur eth0 quand le wrapper /usr/local/bin/udhcpc
   * le demande via un fichier de demande. Aucune commande arbitraire, aucun
   * setuid sur BusyBox (qui donnerait un shell root par lien symbolique).
   */
  /*
   * Echec CI du 2026-12-14 (run 78, fenetre-etroite + texte-agrandi) :
   * « pas de reponse de l assistant reseau » alors que tout passait en
   * local. Cause : course sur le fichier de demande. `echo > demande`
   * cree d abord un fichier vide ; sous charge, l assistant pouvait le
   * lire avant l ecriture du jeton, supprimer la demande, lancer udhcpc
   * puis ecrire le resultat sous un nom vide. Le wrapper attendait alors
   * son propre resultat jusqu a expiration. Parade : demande deposee de
   * facon atomique (fichier temporaire puis renommage, contenu complet
   * des l apparition), jeton vide ignore par l assistant, et reemission
   * unique de la demande si elle a ete consommee sans resultat apres
   * 20 s (demande perdue ou assistant relance entre-temps).
   */
  const assistantDhcp = [
    '#!/bin/sh',
    "trap '' HUP",
    'mkdir -p /tmp/neo-dhcp',
    'U=/sbin/udhcpc; [ -x "$U" ] || U=/usr/sbin/udhcpc; [ -x "$U" ] || U=/bin/udhcpc',
    'while true; do',
    '  if [ -f /tmp/neo-dhcp/demande ]; then',
    '    jeton=$(cat /tmp/neo-dhcp/demande 2>/dev/null)',
    '    rm -f /tmp/neo-dhcp/demande',
    '    if [ -n "$jeton" ]; then',
    '      sortie=$("$U" -i eth0 -n -q -t 5 -T 3 2>&1)',
    '      code=$?',
    '      printf "%s\nNEO_DHCP_CODE:%s\n" "$sortie" "$code" > "/tmp/neo-dhcp/resultat.$jeton.tmp"',
    '      mv "/tmp/neo-dhcp/resultat.$jeton.tmp" "/tmp/neo-dhcp/resultat.$jeton"',
    '    fi',
    '  fi',
    '  sleep 1',
    'done',
  ].join('\n');
  const wrapperUdhcpc = [
    '#!/bin/sh',
    '# udhcpc du poste : passe par l assistant reseau (droits cibles, eth0 seul).',
    'mkdir -p /tmp/neo-dhcp',
    'jeton="$$-$(date +%s)"',
    'deposer() { echo "$jeton" > "/tmp/neo-dhcp/demande.$jeton.tmp"; mv "/tmp/neo-dhcp/demande.$jeton.tmp" /tmp/neo-dhcp/demande; }',
    'deposer',
    'attente=0',
    'while [ ! -f "/tmp/neo-dhcp/resultat.$jeton" ]; do',
    '  attente=$((attente+1))',
    '  if [ "$attente" -eq 20 ] && [ ! -f /tmp/neo-dhcp/demande ]; then deposer; fi',
    '  if [ "$attente" -gt 40 ]; then echo "udhcpc: pas de reponse de l assistant reseau" >&2; exit 1; fi',
    '  sleep 1',
    'done',
    'grep -v "^NEO_DHCP_CODE:" "/tmp/neo-dhcp/resultat.$jeton"',
    'code=$(sed -n "s/^NEO_DHCP_CODE://p" "/tmp/neo-dhcp/resultat.$jeton")',
    'rm -f "/tmp/neo-dhcp/resultat.$jeton"',
    'exit "${code:-1}"',
  ].join('\n');
  lignes.push(
    'mkdir -p /usr/local/bin /usr/local/lib /tmp/neo-dhcp',
    `printf '%s\\n' ${shellQuote(assistantDhcp)} > /usr/local/lib/neo-dhcpd.sh.tmp && mv /usr/local/lib/neo-dhcpd.sh.tmp /usr/local/lib/neo-dhcpd.sh`,
    `printf '%s\\n' ${shellQuote(wrapperUdhcpc)} > /usr/local/bin/udhcpc.tmp && mv /usr/local/bin/udhcpc.tmp /usr/local/bin/udhcpc`,
    'chmod 755 /usr/local/lib/neo-dhcpd.sh /usr/local/bin/udhcpc',
    'chmod 777 /tmp/neo-dhcp',
    // Un seul assistant, relance seulement s il a disparu.
    'if [ ! -f /tmp/neo-dhcp/pid ] || ! kill -0 "$(cat /tmp/neo-dhcp/pid 2>/dev/null)" 2>/dev/null; then ' +
      '( sh /usr/local/lib/neo-dhcpd.sh >/tmp/neo-dhcp/assistant.log 2>&1 & echo $! > /tmp/neo-dhcp/pid ); fi',
  );

  lignes.push(
    `printf 'nameserver %s\\n' ${shellQuote(etat.dns)} > /etc/resolv.conf`,
    `printf '%s\\n' ${shellQuote(
      [
        '127.0.0.1 localhost',
        '10.20.20.10 srv-neo.neo.lan srv-neo partages.neo.lan',
        '10.20.10.1 r-lab.neo.lan r-lab',
        `${etat.ip ?? '127.0.1.1'} ${poste.hostname.toLowerCase()}.neo.lan ${poste.hostname.toLowerCase()}`,
      ].join('\n'),
    )} > /etc/hosts`,
    'echo NEO_POSTE_PRET',
    'stty echo',
    `exec su - ${shellQuote(poste.compte)}`,
  );

  return lignes.join('\n');
}

class MachinePostes {
  private emulateur: EmulateurV86 | undefined;
  private canal: BroadcastChannel | undefined;
  private pont: PontCampus | undefined;
  private etatReseauCourant: EtatReseauPoste | undefined;
  private surEvenement: ((evenement: EvenementPont) => void) | undefined;
  private ecouteursSerie = new Set<EcouteurSerie>();
  private ecouteursEtat = new Set<EcouteurEtat>();
  private tamponSerie = '';
  /* Historique affiche du terminal, pour rouvrir le meme poste avec son prompt. */
  private historiqueSerie = '';
  /* Saisie tapee pendant une bascule : rejouee des le prompt pret. */
  private fileAttenteSaisie = '';
  private etape: 'repos' | 'attente-login' | 'attente-root' | 'preparation' | 'attente-prompt' | 'pret' =
    'repos';
  private posteEnPreparation: PosteSpec | undefined;
  private debutOuverture = 0;
  private ouvertureEnCours: Promise<void> | undefined;

  etat: EtatMachine = { phase: 'telechargement', posteId: undefined, bootMs: undefined, erreur: undefined };

  abonnerSerie(ecouteur: EcouteurSerie): () => void {
    this.ecouteursSerie.add(ecouteur);
    return () => this.ecouteursSerie.delete(ecouteur);
  }

  /** Texte deja affiche par le terminal (reouverture du meme poste). */
  historiqueTerminal(): string {
    return this.historiqueSerie;
  }

  abonnerEtat(ecouteur: EcouteurEtat): () => void {
    this.ecouteursEtat.add(ecouteur);
    ecouteur(this.etat);
    return () => this.ecouteursEtat.delete(ecouteur);
  }

  private publier(patch: Partial<EtatMachine>): void {
    this.etat = { ...this.etat, ...patch };
    for (const ecouteur of this.ecouteursEtat) ecouteur(this.etat);
  }

  /** Met a jour l etat reseau lu par le pont, sans redemarrer la machine. */
  majEtatReseau(etat: EtatReseauPoste): void {
    this.etatReseauCourant = etat;
  }

  envoyer(texte: string): void {
    if (this.etape === 'pret') this.emulateur?.serial0_send(texte);
    else if (this.fileAttenteSaisie.length < 512) this.fileAttenteSaisie += texte;
  }

  /**
   * Ouvre un poste : demarre la machine si besoin, bascule de compte sinon.
   * Les ouvertures concurrentes sont serialisees, un double clic ne lance
   * jamais deux preparations sur le meme port serie.
   */
  ouvrir(
    poste: PosteSpec,
    etat: EtatReseauPoste,
    surEvenement: (evenement: EvenementPont) => void,
  ): Promise<void> {
    this.surEvenement = surEvenement;
    this.etatReseauCourant = etat;
    const precedente = this.ouvertureEnCours ?? Promise.resolve();
    this.ouvertureEnCours = precedente
      .catch(() => undefined)
      .then(() => this.ouvrirInterne(poste, etat));
    return this.ouvertureEnCours;
  }

  private async ouvrirInterne(poste: PosteSpec, etat: EtatReseauPoste): Promise<void> {
    if (this.emulateur && this.etat.posteId === poste.id && this.etape === 'pret') {
      this.publier({ phase: 'pret', erreur: undefined });
      return;
    }
    this.debutOuverture = performance.now();
    this.posteEnPreparation = poste;
    this.fileAttenteSaisie = '';
    try {
      if (!this.emulateur) await this.demarrer(poste, etat);
      else await this.basculer(poste, etat);
    } catch (erreur) {
      this.publier({
        phase: 'erreur',
        erreur: erreur instanceof Error ? erreur.message : 'Le poste Linux n a pas demarre.',
      });
      throw erreur;
    }
  }

  private async demarrer(poste: PosteSpec, etat: EtatReseauPoste): Promise<void> {
    this.publier({ phase: 'telechargement', posteId: poste.id, erreur: undefined, bootMs: undefined });
    await chargerBibliotheque();
    const V86 = window.V86;
    if (!V86) throw new Error('Le mini Linux est indisponible dans ce navigateur.');

    /*
     * Pont reseau campus : l adaptateur « inbrowser » de v86 publie les
     * trames Ethernet de la carte emulee sur un BroadcastChannel. Notre
     * second canal recoit ces trames et y repond selon l etat simule :
     * ARP, ICMP, DHCP et DNS reels, ou silence reel quand le poste est
     * isole dans le mauvais VLAN.
     */
    this.canal = new BroadcastChannel('v86-inbrowser-0');
    this.pont = new PontCampus(
      () => this.etatReseauCourant ?? etat,
      (evenement) => this.surEvenement?.(evenement),
      undefined,
      // Reponses differees de l exterieur (DNS public, ping, web) :
      // reinjectees dans la carte emulee comme les reponses immediates.
      (trames) => {
        for (const trame of trames) this.canal?.postMessage(trame);
      },
    );
    this.canal.addEventListener('message', (message: MessageEvent<unknown>) => {
      const donnees = message.data;
      const trame =
        donnees instanceof Uint8Array
          ? donnees
          : donnees instanceof ArrayBuffer
            ? new Uint8Array(donnees)
            : undefined;
      if (!trame || !this.pont) return;
      for (const reponse of this.pont.traiterTrame(trame)) {
        this.canal?.postMessage(reponse);
      }
    });

    this.publier({ phase: 'demarrage' });
    this.etape = 'attente-login';
    this.tamponSerie = '';
    const assets = baseAssets();
    this.emulateur = new V86({
      wasm_path: `${assets}v86.wasm`,
      memory_size: 128 * 1024 * 1024,
      vga_memory_size: 8 * 1024 * 1024,
      bios: { url: `${assets}seabios.bin` },
      vga_bios: { url: `${assets}vgabios.bin` },
      bzimage: { url: `${assets}buildroot-bzimage.bin` },
      cmdline: 'console=ttyS0 loglevel=4',
      autostart: true,
      disable_keyboard: true,
      disable_mouse: true,
      disable_speaker: true,
      net_device: { type: 'ne2k', relay_url: 'inbrowser' },
    });
    this.emulateur.add_listener('serial0-output-byte', (byte: number) => {
      this.recevoirSerie(String.fromCharCode(byte));
    });
    this.emulateur.add_listener('download-progress', () => {
      if (this.etat.phase === 'demarrage') this.publier({ phase: 'telechargement' });
    });

    await this.attendrePret(poste);
  }

  /**
   * Bascule vers un autre poste sans redemarrer : Ctrl-C, retour au compte
   * technicien, reconfiguration, session de la nouvelle personne.
   */
  private async basculer(poste: PosteSpec, etat: EtatReseauPoste): Promise<void> {
    const emulateur = this.emulateur;
    if (!emulateur) return this.demarrer(poste, etat);
    this.publier({ phase: 'preparation', posteId: poste.id, erreur: undefined });
    this.etape = 'preparation';
    this.tamponSerie = '';
    // Interrompt la commande en cours, puis demande le compte technicien.
    emulateur.serial0_send('\x03\nsu - root\n');
    await this.attendreTexte(/Password:\s*$/, 15000);
    this.tamponSerie = '';
    emulateur.serial0_send(`${MOT_DE_PASSE_TECHNICIEN}\n`);
    await this.attendreTexte(/(root@[^\s]*#|~%)\s*$/, 15000);
    await this.preparer(poste, etat);
  }

  private async preparer(poste: PosteSpec, etat: EtatReseauPoste): Promise<void> {
    const emulateur = this.emulateur;
    if (!emulateur) throw new Error('Machine Linux absente.');
    this.publier({ phase: 'preparation', posteId: poste.id });
    this.etape = 'preparation';
    this.tamponSerie = '';
    /*
     * Le script part en base64 : aucun caractere special ne peut casser le
     * port serie, et l echo est coupe pendant la preparation.
     */
    const script = scriptPreparation(poste, etat);
    const encode = btoa(unescape(encodeURIComponent(script)));
    const morceaux: string[] = [];
    for (let i = 0; i < encode.length; i += 900) morceaux.push(encode.slice(i, i + 900));
    emulateur.serial0_send('stty -echo\n');
    for (const morceau of morceaux) {
      emulateur.serial0_send(`printf '%s' '${morceau}' >> /tmp/neo-poste.b64\n`);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    // L echo de la preparation reste masque : l interface ne recoit le
    // serie qu a partir du marqueur de fin du script.
    emulateur.serial0_send(
      'base64 -d /tmp/neo-poste.b64 > /tmp/neo-poste.sh && rm -f /tmp/neo-poste.b64 && sh /tmp/neo-poste.sh\n',
    );
    await this.attendrePret(poste);
  }

  private attendreTexte(motif: RegExp, delaiMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const debut = Date.now();
      const verifier = (): void => {
        if (motif.test(this.tamponSerie)) resolve();
        else if (Date.now() - debut > delaiMs)
          reject(new Error('Le poste Linux ne repond plus sur son terminal.'));
        else setTimeout(verifier, 120);
      };
      verifier();
    });
  }

  private attendrePret(poste: PosteSpec): Promise<void> {
    return new Promise((resolve, reject) => {
      const debut = Date.now();
      const verifier = (): void => {
        if (this.etape === 'pret' && this.etat.posteId === poste.id) resolve();
        else if (Date.now() - debut > 120000)
          reject(new Error('Le demarrage du poste Linux a depasse deux minutes.'));
        else setTimeout(verifier, 150);
      };
      verifier();
    });
  }

  private recevoirSerie(caractere: string): void {
    this.tamponSerie = (this.tamponSerie + caractere).slice(-8000);
    const poste = this.posteEnPreparation;

    if (this.etape === 'attente-login' && /login:\s*$/.test(this.tamponSerie)) {
      this.etape = 'attente-root';
      this.tamponSerie = '';
      this.emulateur?.serial0_send('root\n');
      return;
    }
    /*
     * L image Buildroot ouvre directement un shell root (« ~% »), sans
     * ecran de login : on accepte donc le prompt root des l attente du
     * login, comme le prototype l avait constate.
     */
    if (
      (this.etape === 'attente-root' || this.etape === 'attente-login') &&
      poste &&
      /(root@[^\s]*#|~%)\s*$/.test(this.tamponSerie)
    ) {
      const etat = this.etatReseauCourant;
      if (etat) void this.preparer(poste, etat).catch(() => undefined);
      return;
    }
    if (this.etape === 'preparation' && this.tamponSerie.includes('NEO_POSTE_PRET')) {
      this.etape = 'attente-prompt';
      this.tamponSerie = '';
      return;
    }
    if (
      this.etape === 'attente-prompt' &&
      poste &&
      this.tamponSerie.includes(`${poste.compte}@${poste.hostname}:~$`)
    ) {
      this.etape = 'pret';
      const saisieEnAttente = this.fileAttenteSaisie;
      this.fileAttenteSaisie = '';
      if (saisieEnAttente) this.emulateur?.serial0_send(saisieEnAttente);
      this.publier({
        phase: 'pret',
        posteId: poste.id,
        bootMs: Math.round(performance.now() - this.debutOuverture),
        erreur: undefined,
      });
    }

    if (this.etape === 'pret' || this.etape === 'attente-prompt') {
      this.historiqueSerie = (this.historiqueSerie + caractere).slice(-24000);
      for (const ecouteur of this.ecouteursSerie) ecouteur(caractere);
    }
  }

  /** Arrete la machine et libere le canal reseau. Retour arriere propre. */
  detruire(): void {
    this.canal?.close();
    this.canal = undefined;
    this.emulateur?.destroy?.();
    this.emulateur = undefined;
    this.pont = undefined;
    this.historiqueSerie = '';
    this.etape = 'repos';
    this.fileAttenteSaisie = '';
    this.publier({ phase: 'telechargement', posteId: undefined, bootMs: undefined });
  }
}

/** La machine partagee de toute l application. */
export const machinePostes = new MachinePostes();
