/*
 * Registre declaratif des postes du campus NEO.
 *
 * Chaque poste accessible en mini Linux (v86) est decrit ici, en donnees
 * pures : identite, compte local, adressage, fichiers de depart, services
 * et cours TSSR associes. Ajouter ou adapter un poste pour un cours se
 * fait en ajoutant une entree a POSTES, sans toucher au moteur.
 *
 * Convention du depot : commentaires et textes en francais sans accents
 * (les fichiers deposes sur les postes passent par une console serie).
 *
 * Plan d adressage, coherent avec le scenario neo-training-lab :
 * - VLAN 10 (bureaux) : 10.20.10.0/24, passerelle 10.20.10.1 (r-lab),
 *   pool DHCP 10.20.10.100 a 10.20.10.150, adresses statiques sous .100.
 * - VLAN 20 (serveurs) : 10.20.20.0/24, passerelle 10.20.20.1,
 *   srv-neo en 10.20.20.10 (DNS + partages SMB).
 * - VLAN 99 (quarantaine) : ni passerelle ni DHCP ; c est la panne de
 *   Camille (port sw-lab Gi0/2 laisse en quarantaine apres les travaux).
 */

/** Zones du campus 3D, dans l ordre de visite. */
export const ZONES_CAMPUS = [
  'reception',
  'offices',
  'command-center',
  'knowledge',
  'personal-space',
  'network-room',
  'datacenter',
  'training-lab',
  'lab-builder',
] as const;

export type ZoneId = (typeof ZONES_CAMPUS)[number];

export type PosteKind = 'fixe' | 'portable' | 'serveur' | 'console';

export type DroitsPoste = 'utilisateur' | 'technicien' | 'responsable' | 'formateur' | 'admin';

export interface PersonnePoste {
  id: string;
  nom: string;
  role: string;
}

export interface FichierPoste {
  chemin: string;
  contenu: string;
}

export interface PosteSpec {
  /** Identifiant stable du poste, ex 'pc-camille'. */
  id: string;
  /** Nom d hote affiche dans le mini Linux, ex 'PC-CAMILLE-01'. */
  hostname: string;
  label: string;
  kind: PosteKind;
  zoneId: ZoneId;
  /** Personne a qui appartient le poste, si c est le poste de quelqu un. */
  personne?: PersonnePoste;
  /** Compte local unique du poste (un compte par poste). */
  compte: string;
  droits: DroitsPoste;
  /**
   * Adresse statique. Absente quand le poste depend du DHCP :
   * c est le cas de pc-camille, en panne tant que son port est en VLAN 99.
   */
  ip?: string;
  mac: string;
  vlan: number;
  gateway: string;
  dns: string;
  /** Noeud correspondant dans la simulation, quand il existe. */
  simNodeId?: string;
  /** Fichiers de depart deposes dans le mini Linux. */
  fichiers: FichierPoste[];
  /** Services ou usages du poste, en etiquettes libres. */
  services: string[];
  /** Identifiants des cours TSSR auxquels ce poste peut servir. */
  cours: string[];
  description: string;
}

const DNS_CAMPUS = '10.20.20.10';
const PASSERELLE_BUREAUX = '10.20.10.1';
const PASSERELLE_SERVEURS = '10.20.20.1';

/**
 * MAC de la passerelle r-lab pour un VLAN donne. Fixe et documentee :
 * le pont reseau repond a l ARP de la passerelle avec cette adresse.
 * Exemple : VLAN 10 -> 02:00:00:20:10:01, VLAN 20 -> 02:00:00:20:20:01.
 */
export function macPasserelle(vlan: number): string {
  return `02:00:00:20:${String(vlan).padStart(2, '0')}:01`;
}

export const POSTES: readonly PosteSpec[] = [
  {
    id: 'pc-lea',
    hostname: 'PC-LEA-01',
    label: 'Poste de Lea, accueil',
    kind: 'fixe',
    zoneId: 'reception',
    personne: { id: 'lea', nom: 'Lea Moreau', role: 'Chargee d accueil' },
    compte: 'lea',
    droits: 'utilisateur',
    ip: '10.20.10.21',
    mac: '02:4e:45:4f:10:21',
    vlan: 10,
    gateway: PASSERELLE_BUREAUX,
    dns: DNS_CAMPUS,
    fichiers: [
      {
        chemin: '/home/lea/notes-accueil.txt',
        contenu:
          'Notes accueil - Lea\n' +
          '- Visiteurs : noter nom, societe et personne visitee.\n' +
          '- Badges temporaires dans le tiroir du haut.\n' +
          '- En cas de panne reseau : appeler Yanis (atelier) ou ouvrir un ticket.\n',
      },
      {
        chemin: '/home/lea/annuaire-rapide.txt',
        contenu:
          'Annuaire rapide NEO\n' +
          'Accueil ......... poste 100\n' +
          'Yanis Delorme ... atelier reseau\n' +
          'Nadia Fournier .. centre de commande\n' +
          'Marc Villard .... salle de formation\n',
      },
    ],
    services: ['bureautique', 'partages-smb'],
    cours: ['support-utilisateur', 'reseau-et-securite'],
    description:
      'Poste d accueil de Lea : annuaire, badges visiteurs et acces aux partages du serveur.',
  },
  {
    id: 'pc-camille',
    hostname: 'PC-CAMILLE-01',
    label: 'Poste de Camille, en panne',
    kind: 'fixe',
    zoneId: 'offices',
    personne: {
      id: 'camille',
      nom: 'Camille Renard',
      role: 'Utilisatrice en panne (comptabilite)',
    },
    compte: 'camille',
    droits: 'utilisateur',
    // Pas d adresse statique : le poste depend du DHCP, qui ne repond pas
    // tant que le port sw-lab Gi0/2 est dans le VLAN quarantaine 99.
    mac: '02:4e:45:4f:10:20',
    vlan: 10,
    gateway: PASSERELLE_BUREAUX,
    dns: DNS_CAMPUS,
    simNodeId: 'pc-camille',
    fichiers: [
      {
        chemin: '/home/camille/a-faire.txt',
        contenu:
          'A faire - Camille\n' +
          '- Cloture comptable du mois : fichier sur le partage, dossier Compta.\n' +
          '- Depuis le deplacement du poste pendant les travaux, plus de reseau.\n' +
          '- Ticket ouvert : INC-2041. En attendant, travailler en local.\n',
      },
      {
        chemin: '/home/camille/notes-panne.txt',
        contenu:
          'Ce que je constate (pour le technicien) :\n' +
          '- Le voyant de la prise murale semble eteint.\n' +
          '- Aucun lecteur reseau, pas d acces aux partages.\n' +
          '- Les collegues du meme bureau n ont aucun probleme.\n',
      },
    ],
    services: ['bureautique', 'partages-smb'],
    cours: ['reseau-et-securite', 'infrastructures-reseaux', 'support-utilisateur'],
    description:
      'Poste de Camille, sans adresse IP : son port de commutateur est en VLAN quarantaine. ' +
      'C est le poste de la mission INC-2041.',
  },
  {
    id: 'pc-thomas',
    hostname: 'PC-THOMAS-01',
    label: 'Poste de Thomas, bureaux',
    kind: 'fixe',
    zoneId: 'offices',
    personne: { id: 'thomas', nom: 'Thomas Baillet', role: 'Collegue de bureau, temoin' },
    compte: 'thomas',
    droits: 'utilisateur',
    ip: '10.20.10.22',
    mac: '02:4e:45:4f:10:22',
    vlan: 10,
    gateway: PASSERELLE_BUREAUX,
    dns: DNS_CAMPUS,
    fichiers: [
      {
        chemin: '/home/thomas/notes-bureau.txt',
        contenu:
          'Notes - Thomas\n' +
          '- Mon poste fonctionne normalement, reseau et partages OK.\n' +
          '- Camille, a cote, n a plus rien depuis les travaux.\n' +
          '- On a ete rebranches sur d autres prises pendant les travaux.\n',
      },
    ],
    services: ['bureautique', 'partages-smb'],
    cours: ['support-utilisateur', 'reseau-et-securite'],
    description:
      'Poste sain du meme bureau que Camille : utile pour comparer ce qui marche et ce qui ne marche pas.',
  },
  {
    id: 'pc-nadia',
    hostname: 'PC-NADIA-01',
    label: 'Poste de Nadia, centre de commande',
    kind: 'fixe',
    zoneId: 'command-center',
    personne: { id: 'nadia', nom: 'Nadia Fournier', role: 'Responsable d exploitation' },
    compte: 'nadia',
    droits: 'responsable',
    ip: '10.20.10.23',
    mac: '02:4e:45:4f:10:23',
    vlan: 10,
    gateway: PASSERELLE_BUREAUX,
    dns: DNS_CAMPUS,
    fichiers: [
      {
        chemin: '/home/nadia/supervision.txt',
        contenu:
          'Supervision - Nadia\n' +
          '- srv-neo : DNS et partages surveilles en continu.\n' +
          '- INC-2041 (poste de Camille) : priorite P2, a suivre.\n' +
          '- Sauvegarde srv-neo : tous les jours, retention 7 jours.\n',
      },
      {
        chemin: '/home/nadia/revue-hebdo.txt',
        contenu:
          'Revue hebdomadaire exploitation\n' +
          '1. Incidents ouverts et delais.\n' +
          '2. Etat des sauvegardes.\n' +
          '3. Changements prevus sur le reseau.\n',
      },
    ],
    services: ['supervision', 'partages-smb'],
    cours: ['supervision', 'sauvegardes', 'reseau-et-securite'],
    description: 'Poste de la responsable d exploitation : supervision, incidents et sauvegardes.',
  },
  {
    id: 'portable-yanis',
    hostname: 'PORTABLE-YANIS-01',
    label: 'Portable de Yanis, atelier reseau',
    kind: 'portable',
    zoneId: 'network-room',
    personne: { id: 'yanis', nom: 'Yanis Delorme', role: 'Technicien reseau' },
    compte: 'yanis',
    droits: 'technicien',
    ip: '10.20.10.10',
    mac: '02:4e:45:4f:10:10',
    vlan: 10,
    gateway: PASSERELLE_BUREAUX,
    dns: DNS_CAMPUS,
    // Dans la simulation, le portable de Yanis est le noeud pc-tech.
    simNodeId: 'pc-tech',
    fichiers: [
      {
        chemin: '/home/yanis/plan-adressage.txt',
        contenu:
          'Plan d adressage NEO\n' +
          'VLAN 10 bureaux ..... 10.20.10.0/24, passerelle 10.20.10.1\n' +
          '  DHCP : 10.20.10.100 a 10.20.10.150 (r-lab)\n' +
          '  Mon portable : 10.20.10.10 en statique\n' +
          'VLAN 20 serveurs .... 10.20.20.0/24, passerelle 10.20.20.1\n' +
          '  srv-neo : 10.20.20.10 (DNS + partages)\n' +
          'VLAN 99 quarantaine . aucun service, isolement volontaire\n',
      },
      {
        chemin: '/home/yanis/pense-bete-diagnostic.txt',
        contenu:
          'Diagnostic poste sans reseau, dans l ordre :\n' +
          '1. Lien physique : voyant, cable, prise.\n' +
          '2. Adresse IP obtenue ? (DHCP ou statique)\n' +
          '3. Ping passerelle, puis ping srv-neo, puis resolution DNS.\n' +
          '4. Si le DHCP ne repond pas : verifier le VLAN du port.\n',
      },
    ],
    services: ['diagnostic-reseau', 'ssh', 'partages-smb'],
    cours: ['reseau-et-securite', 'infrastructures-reseaux', 'gnu-linux'],
    description:
      'Portable du technicien reseau, adresse statique 10.20.10.10 : le poste de diagnostic.',
  },
  {
    id: 'pc-marc',
    hostname: 'PC-MARC-01',
    label: 'Poste de Marc, salle de formation',
    kind: 'fixe',
    zoneId: 'training-lab',
    personne: { id: 'marc', nom: 'Marc Villard', role: 'Formateur' },
    compte: 'marc',
    droits: 'formateur',
    ip: '10.20.10.24',
    mac: '02:4e:45:4f:10:24',
    vlan: 10,
    gateway: PASSERELLE_BUREAUX,
    dns: DNS_CAMPUS,
    fichiers: [
      {
        chemin: '/home/marc/deroule-formation.txt',
        contenu:
          'Deroule formation TSSR (extraits)\n' +
          '- GNU/Linux : ligne de commande, droits, services.\n' +
          '- Reseau et securite : adressage, VLAN, DHCP, DNS.\n' +
          '- Mise en situation : le poste de Camille (INC-2041).\n',
      },
      {
        chemin: '/home/marc/criteres-evaluation.txt',
        contenu:
          'Criteres d evaluation, mise en situation reseau :\n' +
          '- Diagnostic methodique, du physique vers les services.\n' +
          '- Cause identifiee et prouvee, pas devinee.\n' +
          '- Verification apres correction : IP, ping, DNS, partage.\n',
      },
    ],
    services: ['bureautique', 'partages-smb'],
    cours: ['gnu-linux', 'reseau-et-securite', 'infrastructures-reseaux'],
    description: 'Poste du formateur, face aux postes stagiaires de la salle de formation.',
  },
  {
    id: 'lab-formation-01',
    hostname: 'LAB-FORMATION-01',
    label: 'Poste stagiaire, salle de formation',
    kind: 'fixe',
    zoneId: 'training-lab',
    compte: 'stagiaire',
    droits: 'utilisateur',
    ip: '10.20.10.31',
    mac: '02:4e:45:4f:10:31',
    vlan: 10,
    gateway: PASSERELLE_BUREAUX,
    dns: DNS_CAMPUS,
    fichiers: [
      {
        chemin: '/home/stagiaire/lisez-moi.txt',
        contenu:
          'Bienvenue sur le poste stagiaire.\n' +
          'Essaie : ip addr, ip route, ping 10.20.10.1, ping srv-neo.neo.lan\n' +
          'Le partage du serveur est sur partages.neo.lan.\n',
      },
    ],
    services: ['bureautique', 'partages-smb'],
    cours: ['gnu-linux', 'reseau-et-securite'],
    description: 'Poste stagiaire de la salle de formation, pour les travaux pratiques guides.',
  },
  {
    id: 'lab-libre-01',
    hostname: 'LAB-LIBRE-01',
    label: 'Poste libre, atelier de montage',
    kind: 'fixe',
    zoneId: 'lab-builder',
    compte: 'stagiaire-libre',
    droits: 'utilisateur',
    ip: '10.20.10.32',
    mac: '02:4e:45:4f:10:32',
    vlan: 10,
    gateway: PASSERELLE_BUREAUX,
    dns: DNS_CAMPUS,
    fichiers: [
      {
        chemin: '/home/stagiaire-libre/lisez-moi.txt',
        contenu:
          'Poste libre de l atelier de montage.\n' +
          'Ici on peut experimenter : ce poste ne sert a personne d autre.\n' +
          'Rappel : noter ce qu on change, pour pouvoir revenir en arriere.\n',
      },
    ],
    services: ['bureautique'],
    cours: ['gnu-linux', 'systemes-windows', 'virtualisation'],
    description: 'Poste d experimentation libre, sans utilisateur attitre.',
  },
  {
    id: 'pc-knowledge',
    hostname: 'PC-KNOWLEDGE-01',
    label: 'Poste de consultation, espace connaissances',
    kind: 'fixe',
    zoneId: 'knowledge',
    compte: 'lecteur',
    droits: 'utilisateur',
    ip: '10.20.10.25',
    mac: '02:4e:45:4f:10:25',
    vlan: 10,
    gateway: PASSERELLE_BUREAUX,
    dns: DNS_CAMPUS,
    fichiers: [
      {
        chemin: '/home/lecteur/ressources.txt',
        contenu:
          'Ressources a consulter sur ce poste :\n' +
          '- Cours TSSR et fiches de revision.\n' +
          '- Procedures internes sur le partage, dossier Procedures.\n' +
          '- Glossaire reseau : VLAN, DHCP, DNS, passerelle.\n',
      },
    ],
    services: ['consultation', 'partages-smb'],
    cours: ['gnu-linux', 'reseau-et-securite', 'support-utilisateur'],
    description: 'Poste de consultation en libre acces, compte lecteur sans droits particuliers.',
  },
  {
    id: 'pc-personnel',
    hostname: 'PC-PERSONNEL-01',
    label: 'Ton poste, espace personnel',
    kind: 'fixe',
    zoneId: 'personal-space',
    compte: 'technicien',
    droits: 'technicien',
    ip: '10.20.10.26',
    mac: '02:4e:45:4f:10:26',
    vlan: 10,
    gateway: PASSERELLE_BUREAUX,
    dns: DNS_CAMPUS,
    fichiers: [
      {
        chemin: '/home/technicien/mes-notes.txt',
        contenu:
          'Mes notes de technicien\n' +
          '- Mission en cours : INC-2041, poste de Camille sans reseau.\n' +
          '- Outils : ping, ip addr, nslookup, console du commutateur.\n' +
          '- Toujours verifier apres correction.\n',
      },
    ],
    services: ['diagnostic-reseau', 'ssh', 'partages-smb'],
    cours: ['gnu-linux', 'reseau-et-securite', 'infrastructures-reseaux'],
    description: 'Le poste du joueur, dans son espace personnel : compte technicien.',
  },
  {
    id: 'srv-neo',
    hostname: 'SRV-NEO',
    label: 'Serveur srv-neo, datacenter',
    kind: 'serveur',
    zoneId: 'datacenter',
    compte: 'admin',
    droits: 'admin',
    ip: '10.20.20.10',
    mac: '02:4e:45:4f:20:10',
    vlan: 20,
    gateway: PASSERELLE_SERVEURS,
    dns: DNS_CAMPUS,
    simNodeId: 'srv-neo',
    fichiers: [
      {
        chemin: '/etc/neo/services.txt',
        contenu:
          'Services de srv-neo (10.20.20.10, VLAN 20)\n' +
          '- DNS : zone neo.lan (srv-neo, partages, r-lab)\n' +
          '- Partages SMB : dossier Partages\n' +
          '- Supervision SNMP : agent actif\n' +
          'Le DHCP des bureaux est sur r-lab, pas ici.\n',
      },
      {
        chemin: '/srv/partages/lisez-moi.txt',
        contenu:
          'Partage de fichiers NEO\n' +
          'Dossiers : Compta, Procedures, Formation.\n' +
          'Acces reserve aux postes du reseau interne.\n',
      },
    ],
    services: ['dns', 'smb', 'snmp'],
    cours: ['reseau-et-securite', 'sauvegardes', 'supervision', 'gnu-linux'],
    description:
      'Serveur d infrastructure : DNS de la zone neo.lan et partages de fichiers, en VLAN serveurs.',
  },
  {
    id: 'console-reseau',
    hostname: 'CONSOLE-RESEAU-01',
    label: 'Console reseau, atelier',
    kind: 'console',
    zoneId: 'network-room',
    compte: 'admin-reseau',
    droits: 'admin',
    ip: '10.20.10.27',
    mac: '02:4e:45:4f:10:27',
    vlan: 10,
    gateway: PASSERELLE_BUREAUX,
    dns: DNS_CAMPUS,
    fichiers: [
      {
        chemin: '/home/admin-reseau/procedure-console.txt',
        contenu:
          'Console du commutateur sw-lab, depuis l atelier.\n' +
          'Commandes utiles : show vlan, show interfaces status,\n' +
          'show running-config interface Gi0/2\n' +
          'VLAN 10 = bureaux, VLAN 20 = serveurs, VLAN 99 = quarantaine.\n' +
          'Ne jamais modifier un port sans noter son etat avant.\n',
      },
    ],
    services: ['console-serie', 'ssh'],
    cours: ['infrastructures-reseaux', 'reseau-et-securite'],
    description:
      'Console d administration du commutateur sw-lab : c est la qu on verifie le VLAN des ports.',
  },
];

export function posteById(id: string): PosteSpec | undefined {
  return POSTES.find((poste) => poste.id === id);
}

export function postesDeLaZone(zoneId: ZoneId): PosteSpec[] {
  return POSTES.filter((poste) => poste.zoneId === zoneId);
}

/*
 * Forme minimale du monde simule dont etatReseau a besoin.
 * Elle est compatible avec SimulationWorld.state (un WorldState, dont
 * network.nodes et network.links portent exactement ces champs), et
 * etatReseau accepte aussi le SimulationWorld entier, dont il lit .state.
 * Definir la forme ici evite d importer tout le moteur dans le registre,
 * et les tests peuvent fournir un monde factice leger.
 */
export interface InterfaceSimulee {
  id: string;
  name?: string | undefined;
  enabled?: boolean | undefined;
  addresses: readonly { address: string; prefix: number }[];
  mode?: string | undefined;
  accessVlan?: number | undefined;
}

export interface NoeudSimule {
  id: string;
  powered?: boolean | undefined;
  interfaces: readonly InterfaceSimulee[];
  services?: readonly { kind: string; status: string }[] | undefined;
}

export interface LienSimule {
  a: { nodeId: string; interfaceId: string };
  b: { nodeId: string; interfaceId: string };
  connected?: boolean | undefined;
}

export interface ReseauSimule {
  readonly nodes: readonly NoeudSimule[];
  readonly links: readonly LienSimule[];
}

/** Compatible avec SimulationWorld.state (WorldState) : on ne lit que .network. */
export interface MondeSimule {
  readonly network: ReseauSimule;
}

export interface CibleJoignable {
  ip: string;
  mac: string;
  nom: string;
}

/** Etat reseau effectif d un poste, a un instant donne. */
export interface EtatReseauPoste {
  linkUp: boolean;
  /** Adresse du poste, si elle est connue. Undefined = pas encore de bail. */
  ip: string | undefined;
  prefixe: number;
  gateway: string;
  dns: string;
  /** VLAN effectif du port, qui peut differer du VLAN prevu en cas de panne. */
  vlan: number;
  dhcpDisponible: boolean;
  dnsDisponible: boolean;
  /** Explication de la panne en cours, si il y en a une. */
  panne: string | undefined;
  /** Cibles que le pont reseau fera repondre (ARP, ping). */
  joignables: CibleJoignable[];
}

/** Cibles joignables depuis un poste sain : passerelle, serveur, autres postes. */
function joignablesNominales(poste: PosteSpec): CibleJoignable[] {
  const cibles: CibleJoignable[] = [
    { ip: poste.gateway, mac: macPasserelle(poste.vlan), nom: 'r-lab' },
  ];
  for (const autre of POSTES) {
    if (autre.id === poste.id || autre.ip === undefined) continue;
    if (cibles.some((cible) => cible.ip === autre.ip)) continue;
    cibles.push({ ip: autre.ip, mac: autre.mac, nom: autre.hostname.toLowerCase() });
  }
  return cibles;
}

/** Etat nominal du registre, sans tenir compte de la simulation. */
function etatNominal(poste: PosteSpec): EtatReseauPoste {
  return {
    linkUp: true,
    ip: poste.ip,
    prefixe: 24,
    gateway: poste.gateway,
    dns: poste.dns,
    vlan: poste.vlan,
    // Le pool DHCP de r-lab ne dessert que le VLAN bureaux.
    dhcpDisponible: poste.vlan === 10,
    dnsDisponible: true,
    panne: undefined,
    joignables: joignablesNominales(poste),
  };
}

/** Un service simule est-il present mais arrete ? Absent = on suppose qu il tourne. */
function serviceArrete(reseau: ReseauSimule, nodeId: string, kind: string): boolean {
  const noeud = reseau.nodes.find((n) => n.id === nodeId);
  const service = noeud?.services?.find((s) => s.kind === kind);
  return service !== undefined && service.status !== 'running';
}

/**
 * Derive l etat reseau d un poste.
 *
 * Sans monde, ou si le poste n a pas de noeud simule, c est l etat nominal
 * du registre. Avec un monde et un simNodeId, l etat vient de la simulation :
 * lien coupe, port de commutateur dans le mauvais VLAN (panne de Camille),
 * adresse deja obtenue, services DHCP/DNS arretes. Le monde n est jamais
 * modifie : lecture seule.
 */
export function etatReseau(
  poste: PosteSpec,
  monde?: MondeSimule | { readonly state: MondeSimule },
): EtatReseauPoste {
  const nominal = etatNominal(poste);
  if (monde === undefined || poste.simNodeId === undefined) return nominal;

  // Accepte le WorldState direct (world.state) ou le SimulationWorld entier.
  const reseau = 'network' in monde ? monde.network : monde.state.network;
  const { nodes, links } = reseau;
  const noeud = nodes.find((n) => n.id === poste.simNodeId);
  if (noeud === undefined) return nominal;

  const iface = noeud.interfaces[0];
  const adresse = iface?.addresses[0];
  const lien = links.find((l) => l.a.nodeId === noeud.id || l.b.nodeId === noeud.id);
  const autreBout = lien === undefined ? undefined : lien.a.nodeId === noeud.id ? lien.b : lien.a;
  const noeudDistant =
    autreBout === undefined ? undefined : nodes.find((n) => n.id === autreBout.nodeId);
  const portDistant = noeudDistant?.interfaces.find((i) => i.id === autreBout?.interfaceId);
  const vlanEffectif = portDistant?.accessVlan ?? poste.vlan;

  const linkUp =
    noeud.powered !== false &&
    iface?.enabled !== false &&
    lien !== undefined &&
    lien.connected !== false;

  if (!linkUp) {
    return {
      ...nominal,
      linkUp: false,
      ip: adresse?.address ?? poste.ip,
      prefixe: adresse?.prefix ?? 24,
      vlan: vlanEffectif,
      dhcpDisponible: false,
      dnsDisponible: false,
      panne:
        noeud.powered === false
          ? 'Le poste est eteint dans la simulation.'
          : 'Lien physique coupe : cable debranche ou port desactive.',
      joignables: [],
    };
  }

  /*
   * Panne de Camille : port en VLAN quarantaine et aucune adresse.
   * Des que le port revient dans le VLAN prevu, ou que le noeud a obtenu
   * une adresse, le poste est considere repare et le DHCP repond a nouveau.
   */
  if (vlanEffectif !== poste.vlan && adresse === undefined) {
    return {
      ...nominal,
      ip: undefined,
      vlan: vlanEffectif,
      dhcpDisponible: false,
      dnsDisponible: false,
      panne:
        `Le port ${portDistant?.name ?? ''} du commutateur est dans le VLAN ${vlanEffectif} ` +
        `(quarantaine) au lieu du VLAN ${poste.vlan} : ni DHCP, ni passerelle, ni DNS.`,
      joignables: [],
    };
  }

  return {
    ...nominal,
    ip: adresse?.address ?? poste.ip,
    prefixe: adresse?.prefix ?? 24,
    vlan: vlanEffectif,
    dhcpDisponible: nominal.dhcpDisponible && !serviceArrete(reseau, 'r-lab', 'dhcp'),
    dnsDisponible: !serviceArrete(reseau, 'srv-neo', 'dns'),
  };
}
