import { describe, expect, it, vi } from 'vitest';
import { PontCampus, estIpPublique } from '../apps/web/src/postes/bridge.ts';
import { AccesExterieur, exterieurAutorise } from '../apps/web/src/postes/relais.ts';
import {
  etatReseau,
  posteById,
  type EtatReseauPoste,
  type PosteSpec,
} from '../apps/web/src/postes/registry.ts';

/**
 * Acces exterieur hybride des postes Linux : DNS reel (DoH), ping qui
 * repond avec la vraie adresse, web reel quand CORS l autorise, le tout
 * camoufle dans le pont. Aucun reseau reel ici : fetch est simule.
 * Camille en panne reste sans exterieur, comme sans reseau du tout.
 */

const MAC_CLIENT = [0x52, 0x54, 0x00, 0x12, 0x34, 0x56];
const IP_EXEMPLE = '93.184.215.14';

function poste(id: string): PosteSpec {
  const trouve = posteById(id);
  if (trouve === undefined) throw new Error(`poste inconnu : ${id}`);
  return trouve;
}

function ipOctets(ip: string): number[] {
  return ip.split('.').map((part) => Number.parseInt(part, 10));
}

function lire16(octets: Uint8Array, debut: number): number {
  return ((octets[debut] ?? 0) << 8) | (octets[debut + 1] ?? 0);
}

function lire32(octets: Uint8Array, debut: number): number {
  return (
    ((octets[debut] ?? 0) << 24) |
    ((octets[debut + 1] ?? 0) << 16) |
    ((octets[debut + 2] ?? 0) << 8) |
    (octets[debut + 3] ?? 0)
  ) >>> 0;
}

function sommeControle(octets: Uint8Array, debut: number, longueur: number): number {
  let somme = 0;
  for (let i = 0; i + 1 < longueur; i += 2) somme += lire16(octets, debut + i);
  if (longueur % 2 === 1) somme += (octets[debut + longueur - 1] ?? 0) << 8;
  while (somme >> 16 !== 0) somme = (somme & 0xffff) + (somme >> 16);
  return ~somme & 0xffff;
}

function trameIp(ipSource: string, ipDest: string, protocole: number, charge: Uint8Array): Uint8Array {
  const paquet = new Uint8Array(20 + charge.length);
  paquet[0] = 0x45;
  paquet[2] = (paquet.length >> 8) & 0xff;
  paquet[3] = paquet.length & 0xff;
  paquet[8] = 64;
  paquet[9] = protocole;
  paquet.set(ipOctets(ipSource), 12);
  paquet.set(ipOctets(ipDest), 16);
  const somme = sommeControle(paquet, 0, 20);
  paquet[10] = (somme >> 8) & 0xff;
  paquet[11] = somme & 0xff;
  paquet.set(charge, 20);
  const resultat = new Uint8Array(14 + paquet.length);
  resultat.set([0xff, 0xff, 0xff, 0xff, 0xff, 0xff], 0);
  resultat.set(MAC_CLIENT, 6);
  resultat[12] = 0x08;
  resultat[13] = 0x00;
  resultat.set(paquet, 14);
  return resultat;
}

function requeteDns(nom: string, ipSource = '10.20.10.22'): Uint8Array {
  const etiquettes = nom.split('.');
  const longueurNom = etiquettes.reduce((total, e) => total + 1 + e.length, 1);
  const charge = new Uint8Array(12 + longueurNom + 4);
  charge[0] = 0xab;
  charge[1] = 0xcd;
  charge[2] = 0x01;
  charge[5] = 1;
  let curseur = 12;
  for (const etiquette of etiquettes) {
    charge[curseur] = etiquette.length;
    for (let i = 0; i < etiquette.length; i += 1) charge[curseur + 1 + i] = etiquette.charCodeAt(i);
    curseur += 1 + etiquette.length;
  }
  charge[curseur + 2] = 1;
  charge[curseur + 4] = 1;
  const udp = new Uint8Array(8 + charge.length);
  udp[0] = 53000 >> 8;
  udp[1] = 53000 & 0xff;
  udp[3] = 53;
  udp[4] = (udp.length >> 8) & 0xff;
  udp[5] = udp.length & 0xff;
  udp.set(charge, 8);
  return trameIp(ipSource, '10.20.20.10', 17, udp);
}

function demandePing(ipCible: string): Uint8Array {
  const icmp = new Uint8Array(16);
  icmp[0] = 8;
  icmp[4] = 0x12;
  icmp[5] = 0x34;
  icmp[7] = 1;
  icmp.set([1, 2, 3, 4, 5, 6, 7, 8], 8);
  const somme = sommeControle(icmp, 0, icmp.length);
  icmp[2] = (somme >> 8) & 0xff;
  icmp[3] = somme & 0xff;
  return trameIp('10.20.10.22', ipCible, 1, icmp);
}

function segmentTcp(
  ipDest: string,
  portDest: number,
  seq: number,
  ack: number,
  drapeaux: number,
  charge = new Uint8Array(0),
): Uint8Array {
  const tcp = new Uint8Array(20 + charge.length);
  tcp[0] = 40000 >> 8;
  tcp[1] = 40000 & 0xff;
  tcp[2] = (portDest >> 8) & 0xff;
  tcp[3] = portDest & 0xff;
  tcp[4] = (seq >>> 24) & 0xff;
  tcp[5] = (seq >>> 16) & 0xff;
  tcp[6] = (seq >>> 8) & 0xff;
  tcp[7] = seq & 0xff;
  tcp[8] = (ack >>> 24) & 0xff;
  tcp[9] = (ack >>> 16) & 0xff;
  tcp[10] = (ack >>> 8) & 0xff;
  tcp[11] = ack & 0xff;
  tcp[12] = 0x50;
  tcp[13] = drapeaux;
  tcp[14] = 0x40;
  tcp.set(charge, 20);
  return trameIp('10.20.10.22', ipDest, 6, tcp);
}

function messageDhcp(type: number): Uint8Array {
  const charge = new Uint8Array(300);
  charge[0] = 1;
  charge[1] = 1;
  charge[2] = 6;
  charge.set([0xde, 0xad, 0xbe, 0xef], 4);
  charge[10] = 0x80;
  charge.set(MAC_CLIENT, 28);
  charge.set([99, 130, 83, 99], 236);
  charge.set([53, 1, type, 255], 240);
  const udp = new Uint8Array(8 + charge.length);
  udp[1] = 68;
  udp[3] = 67;
  udp[4] = (udp.length >> 8) & 0xff;
  udp[5] = udp.length & 0xff;
  udp.set(charge, 8);
  return trameIp('0.0.0.0', '255.255.255.255', 17, udp);
}

/** Fetch simule : DoH, sonde HEAD et page web avec CORS. */
function fetchSimule(appels: string[] = []): typeof fetch {
  return (async (entree: string | URL | Request, init?: RequestInit) => {
    const url = String(entree);
    appels.push(`${init?.method ?? 'GET'} ${url}`);
    if (url.startsWith('https://cloudflare-dns.com/')) {
      const nom = new URL(url).searchParams.get('name');
      const reponse =
        nom === 'example.com'
          ? { Answer: [{ type: 1, TTL: 300, data: IP_EXEMPLE }] }
          : { Answer: [] };
      return new Response(JSON.stringify(reponse), {
        headers: { 'Content-Type': 'application/dns-json' },
      });
    }
    if (url === 'http://example.com/') {
      return new Response('<h1>Exemple</h1>', {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }
    if (url.startsWith('https://')) return new Response(null, { status: 200 });
    throw new Error(`fetch simule : ${url}`);
  }) as typeof fetch;
}

function pontExterieur(etat: EtatReseauPoste, appels: string[] = []) {
  const injectees: Uint8Array[] = [];
  const pont = new PontCampus(
    () => etat,
    undefined,
    new AccesExterieur('', fetchSimule(appels)),
    (trames) => injectees.push(...trames),
  );
  return { pont, injectees };
}

async function attendre(condition: () => boolean): Promise<void> {
  await vi.waitFor(() => expect(condition()).toBe(true), { timeout: 2000, interval: 5 });
}

describe('acces exterieur, regles', () => {
  it('autorise seulement un poste sain avec adresse et passerelle', () => {
    const sain = { linkUp: true, panne: undefined, ip: '10.20.10.22', gateway: '10.20.10.1', dnsDisponible: true };
    expect(exterieurAutorise(sain)).toBe(true);
    expect(exterieurAutorise({ ...sain, panne: 'VLAN 99' })).toBe(false);
    expect(exterieurAutorise({ ...sain, linkUp: false })).toBe(false);
    expect(exterieurAutorise({ ...sain, ip: undefined })).toBe(false);
    expect(exterieurAutorise({ ...sain, gateway: '' })).toBe(false);
  });

  it('distingue les adresses publiques des privees', () => {
    expect(estIpPublique('8.8.8.8')).toBe(true);
    expect(estIpPublique(IP_EXEMPLE)).toBe(true);
    for (const privee of ['10.20.10.22', '192.168.1.1', '172.16.0.1', '127.0.0.1', '169.254.1.1', '100.64.0.1', '224.0.0.1']) {
      expect(estIpPublique(privee), privee).toBe(false);
    }
  });

  it('sonde 8.8.8.8 via son nom public, pas son adresse nue', async () => {
    const appels: string[] = [];
    const acces = new AccesExterieur('', fetchSimule(appels));
    const resultat = await acces.sonder('8.8.8.8');
    expect(resultat?.joignable).toBe(true);
    expect(appels.some((appel) => appel.includes('dns.google'))).toBe(true);
  });

  it('relais en panne : repli hybride silencieux', async () => {
    const appels: string[] = [];
    const fetchRelaisPanne = (async (entree: string | URL | Request, init?: RequestInit) => {
      const url = String(entree);
      if (url.startsWith('https://relais.example')) throw new Error('relais absent');
      return fetchSimule(appels)(entree as never, init);
    }) as typeof fetch;
    const acces = new AccesExterieur('https://relais.example', fetchRelaisPanne);
    expect(await acces.resoudre('example.com')).toBe(IP_EXEMPLE);
  });
});

describe('pont, exterieur camoufle', () => {
  const etatThomas = etatReseau(poste('pc-thomas'));

  it('DNS public : reponse differee avec la vraie adresse', async () => {
    const { pont, injectees } = pontExterieur(etatThomas);
    expect(pont.traiterTrame(requeteDns('example.com'))).toEqual([]);
    await attendre(() => injectees.length === 1);
    const charge = (injectees[0] as Uint8Array).subarray(14 + 20 + 8);
    expect(lire16(charge, 6)).toBe(1);
    const adresse = charge.subarray(charge.length - 4);
    expect(Array.from(adresse)).toEqual(ipOctets(IP_EXEMPLE));
  });

  it('DNS public inconnu : NXDOMAIN differe', async () => {
    const { pont, injectees } = pontExterieur(etatThomas);
    pont.traiterTrame(requeteDns('inconnu.example'));
    await attendre(() => injectees.length === 1);
    const charge = (injectees[0] as Uint8Array).subarray(14 + 20 + 8);
    expect(lire16(charge, 2) & 0x000f).toBe(3);
  });

  it('ping exterieur : echo reply injecte, id et charge conserves', async () => {
    const { pont, injectees } = pontExterieur(etatThomas);
    pont.traiterTrame(requeteDns('example.com'));
    await attendre(() => injectees.length === 1);
    injectees.length = 0;
    expect(pont.traiterTrame(demandePing(IP_EXEMPLE))).toEqual([]);
    await attendre(() => injectees.length === 1);
    const reponse = injectees[0] as Uint8Array;
    const icmp = reponse.subarray(14 + 20);
    expect(icmp[0]).toBe(0);
    expect(lire16(icmp, 4)).toBe(0x1234);
    expect(Array.from(icmp.subarray(8))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(sommeControle(icmp, 0, icmp.length)).toBe(0);
  });

  it('TCP 80 : wget recoit la page reelle, segmentee puis FIN', async () => {
    const { pont, injectees } = pontExterieur(etatThomas);
    const [synAck] = pont.traiterTrame(segmentTcp(IP_EXEMPLE, 80, 1000, 0, 0x02));
    expect(synAck).toBeDefined();
    if (synAck === undefined) return;
    const tcpSynAck = synAck.subarray(14 + 20);
    expect(tcpSynAck[13]).toBe(0x12); // SYN+ACK
    const seqServeur = lire32(tcpSynAck, 4);
    const requete = new TextEncoder().encode('GET / HTTP/1.1\r\nHost: example.com\r\n\r\n');
    pont.traiterTrame(segmentTcp(IP_EXEMPLE, 80, 1001, seqServeur + 1, 0x18, requete));
    await attendre(() => injectees.length >= 2);
    const texte = injectees
      .map((trame) => new TextDecoder().decode(trame.subarray(14 + 20 + 20)))
      .join('');
    expect(texte).toContain('HTTP/1.1 200');
    expect(texte).toContain('<h1>Exemple</h1>');
    const dernier = injectees[injectees.length - 1] as Uint8Array;
    expect((dernier[14 + 20 + 13] ?? 0) & 0x01).toBe(0x01); // FIN
  });

  it('TCP 443 : RST propre, pas de faux TLS', () => {
    const { pont } = pontExterieur(etatThomas);
    const [rst] = pont.traiterTrame(segmentTcp(IP_EXEMPLE, 443, 1000, 0, 0x02));
    expect(rst).toBeDefined();
    if (rst === undefined) return;
    expect((rst[14 + 20 + 13] ?? 0) & 0x04).toBe(0x04);
  });

  it('Camille en panne : aucun exterieur, fetch jamais consulte', async () => {
    const appels: string[] = [];
    const etatPanne: EtatReseauPoste = {
      ...etatThomas,
      ip: undefined,
      panne: 'Port en VLAN 99',
      dnsDisponible: false,
      dhcpDisponible: false,
      joignables: [],
    };
    const { pont, injectees } = pontExterieur(etatPanne, appels);
    expect(pont.traiterTrame(requeteDns('example.com'))).toEqual([]);
    expect(pont.traiterTrame(demandePing(IP_EXEMPLE))).toEqual([]);
    expect(pont.traiterTrame(segmentTcp(IP_EXEMPLE, 80, 1000, 0, 0x02))).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(injectees).toEqual([]);
    expect(appels).toEqual([]);
  });

  it('Camille reparee : le bail DHCP du pont ouvre l exterieur', async () => {
    const etatSansIp: EtatReseauPoste = { ...etatThomas, ip: undefined };
    const { pont, injectees } = pontExterieur(etatSansIp);
    pont.traiterTrame(messageDhcp(1));
    pont.traiterTrame(messageDhcp(3));
    pont.traiterTrame(requeteDns('example.com', '10.20.10.100'));
    await attendre(() => injectees.length === 1);
    const charge = (injectees[0] as Uint8Array).subarray(14 + 20 + 8);
    expect(Array.from(charge.subarray(charge.length - 4))).toEqual(ipOctets(IP_EXEMPLE));
  });
});
