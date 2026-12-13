/*
 * Pont reseau du campus : le "fil" entre le mini Linux d un poste (v86)
 * et le reseau simule de NEO.
 *
 * Ethernet pur, aucun DOM : on lui donne des trames, il rend des trames.
 * Il repond comme le ferait le vrai reseau du campus, a partir de l etat
 * reseau courant du poste (voir registry.ts, etatReseau) :
 * - ARP : reponse pour la passerelle et les cibles joignables.
 * - ICMP echo : reponse des cibles joignables (ping).
 * - DHCP : Offer puis ACK, seulement si le DHCP est disponible.
 * - DNS : reponses A de la zone neo.lan, seulement si le DNS est disponible.
 *
 * Si le lien est coupe ou la cible injoignable, silence total : c est ce
 * qui rend la panne de Camille reelle dans le mini Linux (pas de bail,
 * pas de ping, pas de resolution), jusqu a la reparation dans la simulation.
 *
 * La MAC qui repond est celle de la cible (registre ou joignables) ;
 * pour la passerelle, c est la MAC fixe documentee dans registry.ts.
 */
import { POSTES, macPasserelle, posteById, type EtatReseauPoste } from './registry.ts';

export type EvenementPont =
  | { type: 'dhcp-bail'; ip: string }
  | { type: 'ping-ok'; cible: string }
  | { type: 'dns-ok'; nom: string };

const ETHERTYPE_IPV4 = 0x0800;
const ETHERTYPE_ARP = 0x0806;
const PROTO_ICMP = 1;
const PROTO_UDP = 17;
const PORT_DHCP_SERVEUR = 67;
const PORT_DHCP_CLIENT = 68;
const PORT_DNS = 53;
const DUREE_BAIL_SECONDES = 86400;
const DOMAINE = 'neo.lan';

function macVersOctets(mac: string): number[] {
  return mac.split(':').map((part) => Number.parseInt(part, 16));
}

function ipVersOctets(ip: string): number[] {
  return ip.split('.').map((part) => Number.parseInt(part, 10));
}

function octetsVersIp(octets: Uint8Array, debut: number): string {
  return `${octets[debut]}.${octets[debut + 1]}.${octets[debut + 2]}.${octets[debut + 3]}`;
}

function lire16(octets: Uint8Array, debut: number): number {
  return ((octets[debut] ?? 0) << 8) | (octets[debut + 1] ?? 0);
}

function ecrire16(octets: Uint8Array, debut: number, valeur: number): void {
  octets[debut] = (valeur >> 8) & 0xff;
  octets[debut + 1] = valeur & 0xff;
}

function ecrire32(octets: Uint8Array, debut: number, valeur: number): void {
  octets[debut] = (valeur >>> 24) & 0xff;
  octets[debut + 1] = (valeur >>> 16) & 0xff;
  octets[debut + 2] = (valeur >>> 8) & 0xff;
  octets[debut + 3] = valeur & 0xff;
}

/** Somme de controle Internet (RFC 1071), sur une tranche d octets. */
function sommeControle(octets: Uint8Array, debut: number, longueur: number): number {
  let somme = 0;
  for (let i = 0; i + 1 < longueur; i += 2) {
    somme += lire16(octets, debut + i);
  }
  if (longueur % 2 === 1) {
    somme += (octets[debut + longueur - 1] ?? 0) << 8;
  }
  while (somme >> 16 !== 0) {
    somme = (somme & 0xffff) + (somme >> 16);
  }
  return ~somme & 0xffff;
}

/** Construit une trame Ethernet II complete. */
function trameEthernet(
  macDest: number[],
  macSource: number[],
  ethertype: number,
  charge: Uint8Array,
): Uint8Array {
  const trame = new Uint8Array(14 + charge.length);
  trame.set(macDest, 0);
  trame.set(macSource, 6);
  ecrire16(trame, 12, ethertype);
  trame.set(charge, 14);
  return trame;
}

/**
 * Construit un paquet IPv4 (en-tete 20 octets, sans options).
 * L identification est reprise de la demande quand il y en a une.
 */
function paquetIpv4(
  ipSource: string,
  ipDest: string,
  protocole: number,
  charge: Uint8Array,
  identification: number,
): Uint8Array {
  const paquet = new Uint8Array(20 + charge.length);
  paquet[0] = 0x45; // version 4, en-tete de 20 octets
  ecrire16(paquet, 2, paquet.length);
  ecrire16(paquet, 4, identification);
  paquet[8] = 64; // TTL
  paquet[9] = protocole;
  paquet.set(ipVersOctets(ipSource), 12);
  paquet.set(ipVersOctets(ipDest), 16);
  ecrire16(paquet, 10, sommeControle(paquet, 0, 20));
  paquet.set(charge, 20);
  return paquet;
}

/** Datagramme UDP avec somme de controle (pseudo-en-tete IPv4 incluse). */
function datagrammeUdp(
  ipSource: string,
  ipDest: string,
  portSource: number,
  portDest: number,
  charge: Uint8Array,
): Uint8Array {
  const datagramme = new Uint8Array(8 + charge.length);
  ecrire16(datagramme, 0, portSource);
  ecrire16(datagramme, 2, portDest);
  ecrire16(datagramme, 4, datagramme.length);
  datagramme.set(charge, 8);
  const pseudo = new Uint8Array(12 + datagramme.length);
  pseudo.set(ipVersOctets(ipSource), 0);
  pseudo.set(ipVersOctets(ipDest), 4);
  pseudo[9] = PROTO_UDP;
  ecrire16(pseudo, 10, datagramme.length);
  pseudo.set(datagramme, 12);
  const somme = sommeControle(pseudo, 0, pseudo.length);
  // Une somme calculee a 0 se transmet en 0xffff (0 signifie "pas de controle").
  ecrire16(datagramme, 6, somme === 0 ? 0xffff : somme);
  return datagramme;
}

/** Masque de sous-reseau pour un prefixe, ex 24 -> 255.255.255.0. */
function masqueDepuisPrefixe(prefixe: number): string {
  const octets = [0, 0, 0, 0];
  for (let i = 0; i < 4; i += 1) {
    const bits = Math.max(0, Math.min(8, prefixe - i * 8));
    octets[i] = bits === 0 ? 0 : (0xff << (8 - bits)) & 0xff;
  }
  return octets.join('.');
}

interface PaquetRecu {
  macSource: number[];
  ipSource: string;
  ipDest: string;
  protocole: number;
  identification: number;
  charge: Uint8Array;
}

export class PontCampus {
  private readonly getEtat: () => EtatReseauPoste;
  private readonly onEvenement: ((evenement: EvenementPont) => void) | undefined;

  constructor(getEtat: () => EtatReseauPoste, onEvenement?: (evenement: EvenementPont) => void) {
    this.getEtat = getEtat;
    this.onEvenement = onEvenement;
  }

  /**
   * Traite une trame emise par le mini Linux.
   * Rend les trames a lui reinjecter (souvent zero ou une).
   */
  traiterTrame(trame: Uint8Array): Uint8Array[] {
    if (trame.length < 14) return [];
    const etat = this.getEtat();
    // Lien coupe ou panne en cours (port en quarantaine...) : silence total.
    if (!etat.linkUp || etat.panne !== undefined) return [];

    const ethertype = lire16(trame, 12);
    if (ethertype === ETHERTYPE_ARP) return this.traiterArp(trame, etat);
    if (ethertype === ETHERTYPE_IPV4) return this.traiterIpv4(trame, etat);
    return [];
  }

  /** MAC avec laquelle une cible repond, si elle est joignable. */
  private macCible(ip: string, etat: EtatReseauPoste): number[] | undefined {
    const joignable = etat.joignables.find((cible) => cible.ip === ip);
    if (joignable !== undefined) return macVersOctets(joignable.mac);
    if (ip === etat.gateway) return macVersOctets(macPasserelle(etat.vlan));
    if (ip === etat.dns) {
      const serveur = posteById('srv-neo');
      if (serveur !== undefined) return macVersOctets(serveur.mac);
    }
    return undefined;
  }

  private traiterArp(trame: Uint8Array, etat: EtatReseauPoste): Uint8Array[] {
    // Charge ARP Ethernet/IPv4 : 28 octets.
    if (trame.length < 14 + 28) return [];
    const charge = trame.subarray(14, 14 + 28);
    if (lire16(charge, 0) !== 1 || lire16(charge, 2) !== ETHERTYPE_IPV4) return [];
    if (charge[4] !== 6 || charge[5] !== 4) return [];
    if (lire16(charge, 6) !== 1) return []; // seulement les demandes
    const macDemandeur = Array.from(charge.subarray(8, 14));
    const ipDemandeur = octetsVersIp(charge, 14);
    const ipCible = octetsVersIp(charge, 24);
    const macReponse = this.macCible(ipCible, etat);
    if (macReponse === undefined) return [];

    const reponse = new Uint8Array(28);
    ecrire16(reponse, 0, 1);
    ecrire16(reponse, 2, ETHERTYPE_IPV4);
    reponse[4] = 6;
    reponse[5] = 4;
    ecrire16(reponse, 6, 2); // reponse
    reponse.set(macReponse, 8);
    reponse.set(ipVersOctets(ipCible), 14);
    reponse.set(macDemandeur, 18);
    reponse.set(ipVersOctets(ipDemandeur), 24);
    return [trameEthernet(macDemandeur, macReponse, ETHERTYPE_ARP, reponse)];
  }

  private traiterIpv4(trame: Uint8Array, etat: EtatReseauPoste): Uint8Array[] {
    if (trame.length < 14 + 20) return [];
    const paquet = trame.subarray(14);
    const version = (paquet[0] ?? 0) >> 4;
    const longueurEntete = ((paquet[0] ?? 0) & 0x0f) * 4;
    if (version !== 4 || longueurEntete < 20 || paquet.length < longueurEntete) return [];
    const longueurTotale = lire16(paquet, 2);
    const fin =
      longueurTotale >= longueurEntete ? Math.min(longueurTotale, paquet.length) : paquet.length;
    const recu: PaquetRecu = {
      macSource: Array.from(trame.subarray(6, 12)),
      ipSource: octetsVersIp(paquet, 12),
      ipDest: octetsVersIp(paquet, 16),
      protocole: paquet[9] ?? 0,
      identification: lire16(paquet, 4),
      charge: paquet.subarray(longueurEntete, fin),
    };
    if (recu.protocole === PROTO_ICMP) return this.traiterIcmp(recu, etat);
    if (recu.protocole === PROTO_UDP) return this.traiterUdp(recu, etat);
    return [];
  }

  private traiterIcmp(recu: PaquetRecu, etat: EtatReseauPoste): Uint8Array[] {
    const icmp = recu.charge;
    if (icmp.length < 8) return [];
    if (icmp[0] !== 8 || icmp[1] !== 0) return []; // seulement echo request
    const macReponse = this.macCible(recu.ipDest, etat);
    if (macReponse === undefined) return [];

    const reponse = new Uint8Array(icmp.length);
    reponse.set(icmp);
    reponse[0] = 0; // echo reply, identifiant/sequence/charge repris tels quels
    ecrire16(reponse, 2, 0);
    ecrire16(reponse, 2, sommeControle(reponse, 0, reponse.length));
    const paquet = paquetIpv4(recu.ipDest, recu.ipSource, PROTO_ICMP, reponse, recu.identification);
    this.onEvenement?.({ type: 'ping-ok', cible: recu.ipDest });
    return [trameEthernet(recu.macSource, macReponse, ETHERTYPE_IPV4, paquet)];
  }

  private traiterUdp(recu: PaquetRecu, etat: EtatReseauPoste): Uint8Array[] {
    const udp = recu.charge;
    if (udp.length < 8) return [];
    const portSource = lire16(udp, 0);
    const portDest = lire16(udp, 2);
    const longueur = lire16(udp, 4);
    const fin = longueur >= 8 ? Math.min(longueur, udp.length) : udp.length;
    const charge = udp.subarray(8, fin);
    if (portDest === PORT_DHCP_SERVEUR && portSource === PORT_DHCP_CLIENT) {
      return this.traiterDhcp(recu, charge, etat);
    }
    if (portDest === PORT_DNS) {
      return this.traiterDns(recu, portSource, charge, etat);
    }
    return [];
  }

  /*
   * DHCP : Discover -> Offer, Request -> ACK.
   * L adresse proposee est celle du poste si elle est connue (statique ou
   * deja attribuee par la simulation), sinon un bail du pool des bureaux
   * (10.20.10.100 a .150), stable pour une meme MAC cliente.
   */
  private traiterDhcp(recu: PaquetRecu, charge: Uint8Array, etat: EtatReseauPoste): Uint8Array[] {
    if (!etat.dhcpDisponible) return [];
    // BOOTP : 236 octets + cookie magique + options.
    if (charge.length < 240) return [];
    if (charge[0] !== 1) return []; // seulement les demandes du client
    if (charge[236] !== 99 || charge[237] !== 130 || charge[238] !== 83 || charge[239] !== 99) {
      return [];
    }
    let typeMessage: number | undefined;
    for (let i = 240; i < charge.length;) {
      const code = charge[i] ?? 255;
      if (code === 255) break;
      if (code === 0) {
        i += 1;
        continue;
      }
      const longueurOption = charge[i + 1] ?? 0;
      if (code === 53 && longueurOption >= 1) typeMessage = charge[i + 2];
      i += 2 + longueurOption;
    }
    if (typeMessage !== 1 && typeMessage !== 3) return []; // Discover ou Request

    const macClient = Array.from(charge.subarray(28, 34));
    const bail = etat.ip ?? this.bailDuPool(macClient);
    const diffusion = (lire16(charge, 10) & 0x8000) !== 0 || octetsVersIp(charge, 12) === '0.0.0.0';

    const reponse = new Uint8Array(300);
    reponse[0] = 2; // BOOTREPLY
    reponse[1] = 1; // Ethernet
    reponse[2] = 6;
    reponse.set(charge.subarray(4, 8), 4); // xid repris
    ecrire16(reponse, 10, lire16(charge, 10)); // drapeaux repris (diffusion)
    reponse.set(ipVersOctets(bail), 16); // yiaddr : l adresse attribuee
    reponse.set(ipVersOctets(etat.gateway), 20); // siaddr : r-lab, serveur DHCP
    reponse.set(macClient, 28); // chaddr
    reponse.set([99, 130, 83, 99], 236);

    let curseur = 240;
    const option = (code: number, valeur: number[]): void => {
      reponse[curseur] = code;
      reponse[curseur + 1] = valeur.length;
      reponse.set(valeur, curseur + 2);
      curseur += 2 + valeur.length;
    };
    option(53, [typeMessage === 1 ? 2 : 5]); // Offer ou ACK
    option(54, ipVersOctets(etat.gateway)); // identifiant du serveur
    const bailOctets = new Uint8Array(4);
    ecrire32(bailOctets, 0, DUREE_BAIL_SECONDES);
    option(51, Array.from(bailOctets)); // duree du bail
    option(1, ipVersOctets(masqueDepuisPrefixe(etat.prefixe)));
    option(3, ipVersOctets(etat.gateway)); // passerelle
    option(6, ipVersOctets(etat.dns)); // serveur DNS
    option(
      15,
      Array.from(DOMAINE, (lettre) => lettre.charCodeAt(0)),
    );
    reponse[curseur] = 255;
    curseur += 1;

    const ipDest = diffusion ? '255.255.255.255' : bail;
    const macDest = diffusion ? [0xff, 0xff, 0xff, 0xff, 0xff, 0xff] : macClient;
    const datagramme = datagrammeUdp(
      etat.gateway,
      ipDest,
      PORT_DHCP_SERVEUR,
      PORT_DHCP_CLIENT,
      reponse.subarray(0, Math.max(curseur, 300)),
    );
    const paquet = paquetIpv4(etat.gateway, ipDest, PROTO_UDP, datagramme, recu.identification);
    if (typeMessage === 3) this.onEvenement?.({ type: 'dhcp-bail', ip: bail });
    return [
      trameEthernet(macDest, macVersOctets(macPasserelle(etat.vlan)), ETHERTYPE_IPV4, paquet),
    ];
  }

  /** Bail deterministe dans le pool des bureaux, derive de la MAC cliente. */
  private bailDuPool(macClient: number[]): string {
    let empreinte = 0;
    for (const octet of macClient) empreinte = (empreinte * 31 + octet) % 51;
    return `10.20.10.${100 + empreinte}`;
  }

  /** Resolution d un nom de la zone neo.lan, ou undefined si inconnu. */
  private resoudreNom(nom: string, etat: EtatReseauPoste): string | undefined {
    const propre = nom.toLowerCase().replace(/\.$/, '');
    const court = propre.endsWith(`.${DOMAINE}`) ? propre.slice(0, -DOMAINE.length - 1) : propre;
    if (court === 'srv-neo' || court === 'partages') return posteById('srv-neo')?.ip;
    if (court === 'r-lab') return etat.gateway;
    for (const poste of POSTES) {
      if (poste.ip === undefined) continue;
      if (court === poste.id || court === poste.hostname.toLowerCase()) return poste.ip;
    }
    return undefined;
  }

  private traiterDns(
    recu: PaquetRecu,
    portClient: number,
    charge: Uint8Array,
    etat: EtatReseauPoste,
  ): Uint8Array[] {
    if (!etat.dnsDisponible) return [];
    if (charge.length < 12) return [];
    const drapeaux = lire16(charge, 2);
    if ((drapeaux & 0x8000) !== 0) return []; // c est deja une reponse
    if (lire16(charge, 4) !== 1) return []; // une seule question, comme les clients reels

    // Nom demande : etiquettes longueur + texte, terminees par un zero.
    const etiquettes: string[] = [];
    let curseur = 12;
    while (curseur < charge.length) {
      const longueurEtiquette = charge[curseur] ?? 0;
      if (longueurEtiquette === 0) {
        curseur += 1;
        break;
      }
      if (longueurEtiquette > 63 || curseur + 1 + longueurEtiquette > charge.length) return [];
      etiquettes.push(
        String.fromCharCode(...charge.subarray(curseur + 1, curseur + 1 + longueurEtiquette)),
      );
      curseur += 1 + longueurEtiquette;
    }
    if (curseur + 4 > charge.length) return [];
    const nom = etiquettes.join('.');
    const typeQuestion = lire16(charge, curseur);
    const classeQuestion = lire16(charge, curseur + 2);
    const finQuestion = curseur + 4;

    const adresse = typeQuestion === 1 ? this.resoudreNom(nom, etat) : undefined;
    // A inconnu : NXDOMAIN. Autre type (AAAA...) : reponse vide, le client
    // retombera sur IPv4. Dans les deux cas le serveur repond, comme un vrai.
    const codeRetour = typeQuestion === 1 && adresse === undefined ? 3 : 0;

    const reponse = new Uint8Array(finQuestion + (adresse === undefined ? 0 : 16));
    reponse.set(charge.subarray(0, finQuestion));
    // QR + recursion disponible, RD repris de la question, code retour.
    ecrire16(reponse, 2, 0x8080 | (drapeaux & 0x0100) | codeRetour);
    ecrire16(reponse, 6, adresse === undefined ? 0 : 1); // reponses
    ecrire16(reponse, 8, 0);
    ecrire16(reponse, 10, 0);
    if (adresse !== undefined) {
      let position = finQuestion;
      ecrire16(reponse, position, 0xc00c); // pointeur vers le nom de la question
      position += 2;
      ecrire16(reponse, position, 1); // type A
      ecrire16(reponse, position + 2, classeQuestion === 0 ? 1 : classeQuestion);
      ecrire32(reponse, position + 4, 3600); // TTL, comme la zone simulee
      ecrire16(reponse, position + 8, 4);
      reponse.set(ipVersOctets(adresse), position + 10);
    }

    const macReponse = this.macCible(recu.ipDest, etat) ?? macVersOctets(macPasserelle(etat.vlan));
    const datagramme = datagrammeUdp(recu.ipDest, recu.ipSource, PORT_DNS, portClient, reponse);
    const paquet = paquetIpv4(
      recu.ipDest,
      recu.ipSource,
      PROTO_UDP,
      datagramme,
      recu.identification,
    );
    if (adresse !== undefined) this.onEvenement?.({ type: 'dns-ok', nom });
    return [trameEthernet(recu.macSource, macReponse, ETHERTYPE_IPV4, paquet)];
  }
}
