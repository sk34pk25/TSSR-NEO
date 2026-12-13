import { describe, expect, it } from 'vitest';
import type { SimulationWorld } from '@tssr/sim-world';
import {
  POSTES,
  ZONES_CAMPUS,
  etatReseau,
  macPasserelle,
  posteById,
  postesDeLaZone,
  type EtatReseauPoste,
  type MondeSimule,
  type PosteSpec,
} from '../apps/web/src/postes/registry.ts';
import { PontCampus, type EvenementPont } from '../apps/web/src/postes/bridge.ts';

/*
 * Le monde reel de la simulation doit pouvoir etre passe tel quel a
 * etatReseau, sous ses deux formes : world.state direct (MondeSimule)
 * ou le SimulationWorld entier. Ces lignes ne compilent que si c est vrai.
 */
const etatReelCompatible = (monde: SimulationWorld['state']): MondeSimule => monde;
const mondeReelCompatible = (
  monde: SimulationWorld,
): MondeSimule | { readonly state: MondeSimule } => monde;

function poste(id: string): PosteSpec {
  const trouve = posteById(id);
  if (trouve === undefined) throw new Error(`poste inconnu dans le registre : ${id}`);
  return trouve;
}

describe('registre des postes', () => {
  it('couvre les 9 zones du campus', () => {
    expect(ZONES_CAMPUS).toHaveLength(9);
    for (const zone of ZONES_CAMPUS) {
      expect(postesDeLaZone(zone).length, `zone ${zone}`).toBeGreaterThan(0);
    }
    expect(new Set(POSTES.map((p) => p.zoneId))).toEqual(new Set(ZONES_CAMPUS));
  });

  it('couvre toute l equipe, chacun dans sa zone', () => {
    const attendus: Record<string, { nom: string; zone: string }> = {
      'pc-lea': { nom: 'Lea Moreau', zone: 'reception' },
      'pc-camille': { nom: 'Camille Renard', zone: 'offices' },
      'pc-thomas': { nom: 'Thomas Baillet', zone: 'offices' },
      'portable-yanis': { nom: 'Yanis Delorme', zone: 'network-room' },
      'pc-nadia': { nom: 'Nadia Fournier', zone: 'command-center' },
      'pc-marc': { nom: 'Marc Villard', zone: 'training-lab' },
    };
    for (const [id, attendu] of Object.entries(attendus)) {
      const spec = poste(id);
      expect(spec.personne?.nom).toBe(attendu.nom);
      expect(spec.zoneId).toBe(attendu.zone);
    }
    const personnes = POSTES.flatMap((p) => (p.personne === undefined ? [] : [p.personne.id]));
    expect(new Set(personnes).size).toBe(6);
  });

  it('contient les postes generiques, le serveur et la console', () => {
    expect(poste('lab-formation-01').compte).toBe('stagiaire');
    expect(poste('lab-libre-01').zoneId).toBe('lab-builder');
    expect(poste('pc-knowledge').compte).toBe('lecteur');
    expect(poste('pc-personnel').compte).toBe('technicien');
    const serveur = poste('srv-neo');
    expect(serveur.kind).toBe('serveur');
    expect(serveur.zoneId).toBe('datacenter');
    expect(serveur.compte).toBe('admin');
    expect(serveur.ip).toBe('10.20.20.10');
    expect(serveur.simNodeId).toBe('srv-neo');
    expect(poste('console-reseau').kind).toBe('console');
    expect(poste('console-reseau').zoneId).toBe('network-room');
  });

  it('ids, comptes, adresses IP et MAC sont uniques', () => {
    const uniques = (valeurs: string[]): void => {
      expect(new Set(valeurs).size).toBe(valeurs.length);
    };
    uniques(POSTES.map((p) => p.id));
    uniques(POSTES.map((p) => p.hostname));
    uniques(POSTES.map((p) => p.compte));
    uniques(POSTES.map((p) => p.mac));
    uniques(POSTES.flatMap((p) => (p.ip === undefined ? [] : [p.ip])));
  });

  it('adressage coherent avec le scenario simule', () => {
    const camille = poste('pc-camille');
    // Pas d adresse statique : elle depend du DHCP, en panne en VLAN 99.
    expect(camille.ip).toBeUndefined();
    expect(camille.simNodeId).toBe('pc-camille');
    expect(camille.vlan).toBe(10);

    const yanis = poste('portable-yanis');
    expect(yanis.kind).toBe('portable');
    expect(yanis.ip).toBe('10.20.10.10');
    expect(yanis.simNodeId).toBe('pc-tech');

    for (const spec of POSTES) {
      expect(spec.dns).toBe('10.20.20.10');
      if (spec.vlan === 10) {
        expect(spec.gateway).toBe('10.20.10.1');
        if (spec.ip !== undefined) expect(spec.ip.startsWith('10.20.10.')).toBe(true);
      }
      if (spec.vlan === 20) {
        expect(spec.gateway).toBe('10.20.20.1');
        expect(spec.ip?.startsWith('10.20.20.')).toBe(true);
      }
      expect(spec.fichiers.length).toBeGreaterThan(0);
      expect(spec.cours.length).toBeGreaterThan(0);
      for (const fichier of spec.fichiers) {
        expect(fichier.chemin.startsWith('/')).toBe(true);
        expect(fichier.contenu.length).toBeGreaterThan(0);
      }
    }
  });

  it('textes sans accents, pour la console serie du mini Linux', () => {
    const toutAscii = [...JSON.stringify(POSTES)].every((lettre) => lettre.charCodeAt(0) < 128);
    expect(toutAscii).toBe(true);
  });

  it('posteById et postesDeLaZone', () => {
    expect(posteById('inexistant')).toBeUndefined();
    expect(postesDeLaZone('offices').map((p) => p.id)).toEqual(['pc-camille', 'pc-thomas']);
    expect(mondeReelCompatible).toBeTypeOf('function');
    expect(etatReelCompatible).toBeTypeOf('function');
  });
});

/** Monde factice minimal : pc-camille branche sur sw-lab Gi0/2. */
function mondeCamille(options: {
  vlanPort: number;
  ip?: string;
  lienCoupe?: boolean;
}): MondeSimule {
  return {
    network: {
      nodes: [
        {
          id: 'pc-camille',
          powered: true,
          interfaces: [
            {
              id: 'if-pc-camille-eth0',
              name: 'eth0',
              enabled: true,
              addresses: options.ip === undefined ? [] : [{ address: options.ip, prefix: 24 }],
            },
          ],
        },
        {
          id: 'sw-lab',
          powered: true,
          interfaces: [
            {
              id: 'if-sw-lab-gi02',
              name: 'Gi0/2',
              enabled: true,
              addresses: [],
              mode: 'access',
              accessVlan: options.vlanPort,
            },
          ],
        },
      ],
      links: [
        {
          a: { nodeId: 'pc-camille', interfaceId: 'if-pc-camille-eth0' },
          b: { nodeId: 'sw-lab', interfaceId: 'if-sw-lab-gi02' },
          connected: options.lienCoupe !== true,
        },
      ],
    },
  };
}

describe('etatReseau', () => {
  it('sans monde : etat nominal du registre', () => {
    const etat = etatReseau(poste('pc-thomas'));
    expect(etat.linkUp).toBe(true);
    expect(etat.ip).toBe('10.20.10.22');
    expect(etat.gateway).toBe('10.20.10.1');
    expect(etat.dhcpDisponible).toBe(true);
    expect(etat.dnsDisponible).toBe(true);
    expect(etat.panne).toBeUndefined();
    const ips = etat.joignables.map((cible) => cible.ip);
    expect(ips).toContain('10.20.10.1');
    expect(ips).toContain('10.20.20.10');
    expect(ips).toContain('10.20.10.10');
    expect(ips).not.toContain('10.20.10.22');
    const passerelle = etat.joignables.find((cible) => cible.ip === '10.20.10.1');
    expect(passerelle?.mac).toBe(macPasserelle(10));
  });

  it('Camille en panne : port en VLAN 99, pas d IP, rien de joignable', () => {
    const monde = mondeCamille({ vlanPort: 99 });
    const avant = JSON.stringify(monde);
    const etat = etatReseau(poste('pc-camille'), monde);
    expect(etat.linkUp).toBe(true);
    expect(etat.ip).toBeUndefined();
    expect(etat.vlan).toBe(99);
    expect(etat.dhcpDisponible).toBe(false);
    expect(etat.dnsDisponible).toBe(false);
    expect(etat.panne).toContain('99');
    expect(etat.panne).toContain('Gi0/2');
    expect(etat.joignables).toEqual([]);
    // Lecture seule : le monde n a pas bouge.
    expect(JSON.stringify(monde)).toBe(avant);
  });

  it('Camille reparee : port revenu en VLAN 10, le DHCP repond', () => {
    const etat = etatReseau(poste('pc-camille'), mondeCamille({ vlanPort: 10 }));
    expect(etat.vlan).toBe(10);
    expect(etat.dhcpDisponible).toBe(true);
    expect(etat.dnsDisponible).toBe(true);
    expect(etat.panne).toBeUndefined();
    expect(etat.joignables.length).toBeGreaterThan(0);
  });

  it('Camille reparee : adresse deja obtenue dans la simulation', () => {
    const etat = etatReseau(
      poste('pc-camille'),
      mondeCamille({ vlanPort: 10, ip: '10.20.10.101' }),
    );
    expect(etat.ip).toBe('10.20.10.101');
    expect(etat.dhcpDisponible).toBe(true);
    expect(etat.panne).toBeUndefined();
  });

  it('cable debranche : lien tombe, panne expliquee', () => {
    const etat = etatReseau(poste('pc-camille'), mondeCamille({ vlanPort: 10, lienCoupe: true }));
    expect(etat.linkUp).toBe(false);
    expect(etat.dhcpDisponible).toBe(false);
    expect(etat.panne).toBeDefined();
    expect(etat.joignables).toEqual([]);
  });

  it('accepte aussi le monde entier, enveloppe dans state', () => {
    const etat = etatReseau(poste('pc-camille'), { state: mondeCamille({ vlanPort: 99 }) });
    expect(etat.vlan).toBe(99);
    expect(etat.dhcpDisponible).toBe(false);
  });

  it('poste sans noeud simule : le monde ne change rien', () => {
    const etat = etatReseau(poste('pc-lea'), mondeCamille({ vlanPort: 99 }));
    expect(etat.ip).toBe('10.20.10.21');
    expect(etat.panne).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ */
/* Construction de trames, comme le ferait le mini Linux.              */
/* ------------------------------------------------------------------ */

const MAC_CLIENT = [0x52, 0x54, 0x00, 0x12, 0x34, 0x56];
const MAC_DIFFUSION = [0xff, 0xff, 0xff, 0xff, 0xff, 0xff];

function macOctets(mac: string): number[] {
  return mac.split(':').map((part) => Number.parseInt(part, 16));
}

function ipOctets(ip: string): number[] {
  return ip.split('.').map((part) => Number.parseInt(part, 10));
}

function lire16(octets: Uint8Array, debut: number): number {
  return ((octets[debut] ?? 0) << 8) | (octets[debut + 1] ?? 0);
}

function ipLue(octets: Uint8Array, debut: number): string {
  return `${octets[debut]}.${octets[debut + 1]}.${octets[debut + 2]}.${octets[debut + 3]}`;
}

function sommeControle(octets: Uint8Array, debut: number, longueur: number): number {
  let somme = 0;
  for (let i = 0; i + 1 < longueur; i += 2) somme += lire16(octets, debut + i);
  if (longueur % 2 === 1) somme += (octets[debut + longueur - 1] ?? 0) << 8;
  while (somme >> 16 !== 0) somme = (somme & 0xffff) + (somme >> 16);
  return ~somme & 0xffff;
}

function trame(macDest: number[], ethertype: number, charge: Uint8Array): Uint8Array {
  const resultat = new Uint8Array(14 + charge.length);
  resultat.set(macDest, 0);
  resultat.set(MAC_CLIENT, 6);
  resultat[12] = (ethertype >> 8) & 0xff;
  resultat[13] = ethertype & 0xff;
  resultat.set(charge, 14);
  return resultat;
}

function paquetIp(
  ipSource: string,
  ipDest: string,
  protocole: number,
  charge: Uint8Array,
): Uint8Array {
  const paquet = new Uint8Array(20 + charge.length);
  paquet[0] = 0x45;
  paquet[2] = (paquet.length >> 8) & 0xff;
  paquet[3] = paquet.length & 0xff;
  paquet[5] = 7; // identification
  paquet[8] = 64;
  paquet[9] = protocole;
  paquet.set(ipOctets(ipSource), 12);
  paquet.set(ipOctets(ipDest), 16);
  const somme = sommeControle(paquet, 0, 20);
  paquet[10] = (somme >> 8) & 0xff;
  paquet[11] = somme & 0xff;
  paquet.set(charge, 20);
  return paquet;
}

function datagramme(portSource: number, portDest: number, charge: Uint8Array): Uint8Array {
  const resultat = new Uint8Array(8 + charge.length);
  resultat[0] = (portSource >> 8) & 0xff;
  resultat[1] = portSource & 0xff;
  resultat[2] = (portDest >> 8) & 0xff;
  resultat[3] = portDest & 0xff;
  resultat[4] = (resultat.length >> 8) & 0xff;
  resultat[5] = resultat.length & 0xff;
  resultat.set(charge, 8);
  return resultat;
}

function demandeArp(ipCible: string, ipSource = '10.20.10.22'): Uint8Array {
  const charge = new Uint8Array(28);
  charge[1] = 1;
  charge[2] = 0x08;
  charge[4] = 6;
  charge[5] = 4;
  charge[7] = 1;
  charge.set(MAC_CLIENT, 8);
  charge.set(ipOctets(ipSource), 14);
  charge.set(ipOctets(ipCible), 24);
  return trame(MAC_DIFFUSION, 0x0806, charge);
}

function demandePing(ipCible: string, ipSource = '10.20.10.22'): Uint8Array {
  const icmp = new Uint8Array(16);
  icmp[0] = 8;
  icmp[4] = 0x12;
  icmp[5] = 0x34;
  icmp[7] = 1;
  icmp.set([1, 2, 3, 4, 5, 6, 7, 8], 8);
  const somme = sommeControle(icmp, 0, icmp.length);
  icmp[2] = (somme >> 8) & 0xff;
  icmp[3] = somme & 0xff;
  return trame(MAC_DIFFUSION, 0x0800, paquetIp(ipSource, ipCible, 1, icmp));
}

function messageDhcp(type: number): Uint8Array {
  const charge = new Uint8Array(300);
  charge[0] = 1;
  charge[1] = 1;
  charge[2] = 6;
  charge.set([0xde, 0xad, 0xbe, 0xef], 4); // xid
  charge[10] = 0x80; // drapeau diffusion
  charge.set(MAC_CLIENT, 28);
  charge.set([99, 130, 83, 99], 236);
  charge.set([53, 1, type, 255], 240);
  const udp = datagramme(68, 67, charge);
  return trame(MAC_DIFFUSION, 0x0800, paquetIp('0.0.0.0', '255.255.255.255', 17, udp));
}

function requeteDns(nom: string, typeQuestion = 1): Uint8Array {
  const etiquettes = nom.split('.');
  const longueurNom = etiquettes.reduce((total, e) => total + 1 + e.length, 1);
  const charge = new Uint8Array(12 + longueurNom + 4);
  charge[0] = 0xab;
  charge[1] = 0xcd;
  charge[2] = 0x01; // recursion demandee
  charge[5] = 1; // une question
  let curseur = 12;
  for (const etiquette of etiquettes) {
    charge[curseur] = etiquette.length;
    for (let i = 0; i < etiquette.length; i += 1) {
      charge[curseur + 1 + i] = etiquette.charCodeAt(i);
    }
    curseur += 1 + etiquette.length;
  }
  charge[curseur] = 0;
  charge[curseur + 1] = (typeQuestion >> 8) & 0xff;
  charge[curseur + 2] = typeQuestion & 0xff;
  charge[curseur + 4] = 1; // classe IN
  const udp = datagramme(53000, 53, charge);
  return trame(MAC_DIFFUSION, 0x0800, paquetIp('10.20.10.22', '10.20.20.10', 17, udp));
}

/** Options DHCP d une reponse, par code. */
function optionsDhcp(reponse: Uint8Array): Map<number, Uint8Array> {
  const charge = reponse.subarray(14 + 20 + 8);
  const options = new Map<number, Uint8Array>();
  for (let i = 240; i < charge.length;) {
    const code = charge[i] ?? 255;
    if (code === 255) break;
    if (code === 0) {
      i += 1;
      continue;
    }
    const longueur = charge[i + 1] ?? 0;
    options.set(code, charge.subarray(i + 2, i + 2 + longueur));
    i += 2 + longueur;
  }
  return options;
}

function pontPour(etat: EtatReseauPoste): { pont: PontCampus; evenements: EvenementPont[] } {
  const evenements: EvenementPont[] = [];
  const pont = new PontCampus(
    () => etat,
    (evenement) => evenements.push(evenement),
  );
  return { pont, evenements };
}

describe('pont reseau, poste sain', () => {
  const etatThomas = etatReseau(poste('pc-thomas'));

  it('ARP : repond pour la passerelle et pour srv-neo', () => {
    const { pont } = pontPour(etatThomas);
    const [reponse] = pont.traiterTrame(demandeArp('10.20.10.1'));
    expect(reponse).toBeDefined();
    if (reponse === undefined) return;
    expect(Array.from(reponse.subarray(0, 6))).toEqual(MAC_CLIENT);
    expect(Array.from(reponse.subarray(6, 12))).toEqual(macOctets(macPasserelle(10)));
    expect(lire16(reponse, 12)).toBe(0x0806);
    expect(lire16(reponse, 14 + 6)).toBe(2); // reponse ARP
    expect(ipLue(reponse, 14 + 14)).toBe('10.20.10.1');
    expect(ipLue(reponse, 14 + 24)).toBe('10.20.10.22');

    const [reponseSrv] = pont.traiterTrame(demandeArp('10.20.20.10'));
    expect(reponseSrv).toBeDefined();
    if (reponseSrv === undefined) return;
    expect(Array.from(reponseSrv.subarray(6, 12))).toEqual(macOctets(poste('srv-neo').mac));
    expect(ipLue(reponseSrv, 14 + 14)).toBe('10.20.20.10');
  });

  it('ARP : silence pour une adresse inconnue', () => {
    const { pont } = pontPour(etatThomas);
    expect(pont.traiterTrame(demandeArp('10.20.10.200'))).toEqual([]);
  });

  it('ICMP : ping de srv-neo, sommes de controle correctes', () => {
    const { pont, evenements } = pontPour(etatThomas);
    const [reponse] = pont.traiterTrame(demandePing('10.20.20.10'));
    expect(reponse).toBeDefined();
    if (reponse === undefined) return;
    expect(Array.from(reponse.subarray(6, 12))).toEqual(macOctets(poste('srv-neo').mac));
    const paquet = reponse.subarray(14);
    expect(ipLue(paquet, 12)).toBe('10.20.20.10');
    expect(ipLue(paquet, 16)).toBe('10.20.10.22');
    expect(sommeControle(paquet, 0, 20)).toBe(0);
    const icmp = paquet.subarray(20);
    expect(icmp[0]).toBe(0); // echo reply
    expect(lire16(icmp, 4)).toBe(0x1234);
    expect(Array.from(icmp.subarray(8))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(sommeControle(icmp, 0, icmp.length)).toBe(0);
    expect(evenements).toEqual([{ type: 'ping-ok', cible: '10.20.20.10' }]);
  });

  it('ICMP : silence pour une cible injoignable', () => {
    const { pont, evenements } = pontPour(etatThomas);
    expect(pont.traiterTrame(demandePing('10.20.10.200'))).toEqual([]);
    expect(evenements).toEqual([]);
  });

  it('DHCP : Offer puis ACK avec l adresse du poste', () => {
    const { pont, evenements } = pontPour(etatThomas);
    const [offer] = pont.traiterTrame(messageDhcp(1));
    expect(offer).toBeDefined();
    if (offer === undefined) return;
    const chargeOffer = offer.subarray(14 + 20 + 8);
    expect(chargeOffer[0]).toBe(2); // BOOTREPLY
    expect(Array.from(chargeOffer.subarray(4, 8))).toEqual([0xde, 0xad, 0xbe, 0xef]);
    expect(ipLue(chargeOffer, 16)).toBe('10.20.10.22'); // yiaddr
    const options = optionsDhcp(offer);
    expect(options.get(53)?.[0]).toBe(2); // Offer
    expect(ipLue(options.get(1) ?? new Uint8Array(4), 0)).toBe('255.255.255.0');
    expect(ipLue(options.get(3) ?? new Uint8Array(4), 0)).toBe('10.20.10.1');
    expect(ipLue(options.get(6) ?? new Uint8Array(4), 0)).toBe('10.20.20.10');
    expect(evenements).toEqual([]);

    const [ack] = pont.traiterTrame(messageDhcp(3));
    expect(ack).toBeDefined();
    if (ack === undefined) return;
    expect(optionsDhcp(ack).get(53)?.[0]).toBe(5); // ACK
    expect(evenements).toEqual([{ type: 'dhcp-bail', ip: '10.20.10.22' }]);
  });

  it('DHCP : bail du pool pour un poste sans adresse connue', () => {
    const etatCamilleReparee = etatReseau(poste('pc-camille'), mondeCamille({ vlanPort: 10 }));
    expect(etatCamilleReparee.ip).toBeUndefined();
    const { pont, evenements } = pontPour(etatCamilleReparee);
    const [offer] = pont.traiterTrame(messageDhcp(1));
    expect(offer).toBeDefined();
    if (offer === undefined) return;
    const bail = ipLue(offer.subarray(14 + 20 + 8), 16);
    const dernierOctet = Number(bail.split('.')[3]);
    expect(bail.startsWith('10.20.10.')).toBe(true);
    expect(dernierOctet).toBeGreaterThanOrEqual(100);
    expect(dernierOctet).toBeLessThanOrEqual(150);
    // Meme MAC cliente, meme bail : le Request recoit la meme adresse.
    const [ack] = pont.traiterTrame(messageDhcp(3));
    expect(ack).toBeDefined();
    if (ack === undefined) return;
    expect(ipLue(ack.subarray(14 + 20 + 8), 16)).toBe(bail);
    expect(evenements).toEqual([{ type: 'dhcp-bail', ip: bail }]);
  });

  it('DNS : reponses A de la zone neo.lan et des noms d hote', () => {
    const { pont, evenements } = pontPour(etatThomas);
    const cas: [string, string][] = [
      ['srv-neo.neo.lan', '10.20.20.10'],
      ['partages.neo.lan', '10.20.20.10'],
      ['r-lab.neo.lan', '10.20.10.1'],
      ['pc-thomas.neo.lan', '10.20.10.22'],
      ['PORTABLE-YANIS-01.neo.lan', '10.20.10.10'],
    ];
    for (const [nom, adresse] of cas) {
      const [reponse] = pont.traiterTrame(requeteDns(nom));
      expect(reponse, nom).toBeDefined();
      if (reponse === undefined) continue;
      const charge = reponse.subarray(14 + 20 + 8);
      expect(lire16(charge, 0)).toBe(0xabcd);
      expect(lire16(charge, 2) & 0x8000).toBe(0x8000); // QR
      expect(lire16(charge, 2) & 0x000f).toBe(0); // pas d erreur
      expect(lire16(charge, 6)).toBe(1); // une reponse
      // Derniers 4 octets : l adresse A.
      expect(ipLue(charge, charge.length - 4)).toBe(adresse);
    }
    expect(evenements.filter((e) => e.type === 'dns-ok')).toHaveLength(cas.length);
  });

  it('DNS : NXDOMAIN pour un nom inconnu, reponse vide en AAAA', () => {
    const { pont, evenements } = pontPour(etatThomas);
    const [nx] = pont.traiterTrame(requeteDns('inconnu.neo.lan'));
    expect(nx).toBeDefined();
    if (nx !== undefined) {
      const charge = nx.subarray(14 + 20 + 8);
      expect(lire16(charge, 2) & 0x000f).toBe(3); // NXDOMAIN
      expect(lire16(charge, 6)).toBe(0);
    }
    const [aaaa] = pont.traiterTrame(requeteDns('srv-neo.neo.lan', 28));
    expect(aaaa).toBeDefined();
    if (aaaa !== undefined) {
      const charge = aaaa.subarray(14 + 20 + 8);
      expect(lire16(charge, 2) & 0x000f).toBe(0);
      expect(lire16(charge, 6)).toBe(0);
    }
    expect(evenements).toEqual([]);
  });
});

describe('pont reseau, panne reelle', () => {
  it('Camille en VLAN 99 : silence total, aucun evenement', () => {
    const etat = etatReseau(poste('pc-camille'), mondeCamille({ vlanPort: 99 }));
    const { pont, evenements } = pontPour(etat);
    expect(pont.traiterTrame(messageDhcp(1))).toEqual([]);
    expect(pont.traiterTrame(messageDhcp(3))).toEqual([]);
    expect(pont.traiterTrame(demandeArp('10.20.10.1', '0.0.0.0'))).toEqual([]);
    expect(pont.traiterTrame(demandePing('10.20.20.10', '169.254.1.2'))).toEqual([]);
    expect(pont.traiterTrame(requeteDns('srv-neo.neo.lan'))).toEqual([]);
    expect(evenements).toEqual([]);
  });

  it('lien coupe : silence meme pour la passerelle', () => {
    const etat = etatReseau(poste('pc-camille'), mondeCamille({ vlanPort: 10, lienCoupe: true }));
    const { pont } = pontPour(etat);
    expect(pont.traiterTrame(demandeArp('10.20.10.1'))).toEqual([]);
    expect(pont.traiterTrame(messageDhcp(1))).toEqual([]);
  });

  it('trames invalides ou inconnues : ignorees sans erreur', () => {
    const { pont } = pontPour(etatReseau(poste('pc-thomas')));
    expect(pont.traiterTrame(new Uint8Array(0))).toEqual([]);
    expect(pont.traiterTrame(new Uint8Array(10))).toEqual([]);
    // IPv6 : pas encore pris en charge, ignore proprement.
    expect(pont.traiterTrame(trame(MAC_DIFFUSION, 0x86dd, new Uint8Array(40)))).toEqual([]);
  });

  it('l etat est relu a chaque trame : la reparation prend effet aussitot', () => {
    let etat = etatReseau(poste('pc-camille'), mondeCamille({ vlanPort: 99 }));
    const pont = new PontCampus(() => etat);
    expect(pont.traiterTrame(messageDhcp(1))).toEqual([]);
    etat = etatReseau(poste('pc-camille'), mondeCamille({ vlanPort: 10 }));
    expect(pont.traiterTrame(messageDhcp(1))).toHaveLength(1);
  });
});
