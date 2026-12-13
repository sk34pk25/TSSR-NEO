/*
 * Acces exterieur des postes Linux, cote client du pont reseau.
 *
 * Camouflage : rien ne s'affiche dans le jeu. Le poste se comporte comme
 * derriere la passerelle du campus ; derriere, soit le relais Cloudflare
 * (si son adresse est configuree), soit le repli hybride navigateur
 * (DNS reel via DoH + fetch direct quand le site vise l'autorise).
 * Repli automatique : si le relais est absent ou en panne, on bascule
 * sur l'hybride sans message, et on reessaie le relais apres 60 s.
 *
 * La panne de Camille reste reelle : ce module n'est jamais consulte
 * quand le lien est coupe ou qu'une panne est en cours (voir
 * exterieurAutorise), exactement comme le reste du pont.
 */

/** Adresse du relais, a remplir apres deploiement. Vide = hybride seul. */
export const RELAIS_URL = '';

const DOH_NAVIGATEUR = 'https://cloudflare-dns.com/dns-query';
const DELAI_MS = 6000;
const REESSAI_RELAIS_MS = 60000;

export interface EtatPourExterieur {
  linkUp: boolean;
  panne: string | undefined;
  ip: string | undefined;
  gateway: string;
  dnsDisponible: boolean;
}

/**
 * Un poste n'a d'exterieur que si son reseau de campus fonctionne :
 * lien monte, pas de panne (Camille en VLAN 99 reste sans rien),
 * adresse obtenue et passerelle connue.
 */
export function exterieurAutorise(etat: EtatPourExterieur): boolean {
  return etat.linkUp && etat.panne === undefined && etat.ip !== undefined && etat.gateway !== '';
}

export interface ResultatSonde {
  ip: string;
  joignable: boolean;
  delaiMs: number;
}

export interface ResultatFetch {
  statut: number;
  typeContenu: string;
  corps: Uint8Array;
}

type FetchImpl = typeof fetch;

export class AccesExterieur {
  private readonly urlRelais: string;
  private readonly fetchImpl: FetchImpl;
  private relaisEnPanneJusqua = 0;
  private readonly cacheDns = new Map<string, { ip: string | undefined; expire: number }>();

  constructor(
    urlRelais: string = RELAIS_URL,
    // fetch lie : appele comme methode, le fetch natif du navigateur
    // leve « Illegal invocation » et tout l exterieur retombait en NXDOMAIN.
    fetchImpl: FetchImpl = (entree, init) => fetch(entree, init),
  ) {
    this.urlRelais = urlRelais.replace(/\/$/, '');
    this.fetchImpl = fetchImpl;
  }

  private relaisUtilisable(): boolean {
    return this.urlRelais !== '' && Date.now() >= this.relaisEnPanneJusqua;
  }

  private async appelerRelais<T>(route: string, corps: unknown): Promise<T | undefined> {
    if (!this.relaisUtilisable()) return undefined;
    try {
      const reponse = await this.fetchImpl(`${this.urlRelais}${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corps),
        signal: AbortSignal.timeout(DELAI_MS),
      });
      if (!reponse.ok) throw new Error(`relais ${reponse.status}`);
      return (await reponse.json()) as T;
    } catch {
      // Panne silencieuse : repli hybride, nouvel essai dans 60 s.
      this.relaisEnPanneJusqua = Date.now() + REESSAI_RELAIS_MS;
      return undefined;
    }
  }

  /** Resolution DNS reelle d'un nom public (jamais neo.lan : gere par le pont). */
  async resoudre(nom: string): Promise<string | undefined> {
    const propre = nom.toLowerCase().replace(/\.$/, '');
    const enCache = this.cacheDns.get(propre);
    if (enCache !== undefined && enCache.expire > Date.now()) return enCache.ip;

    let ip: string | undefined;
    let ttl = 60;
    const viaRelais = await this.appelerRelais<{ ip: string | null; ttl?: number }>(
      '/v1/resolve',
      { nom: propre },
    );
    if (viaRelais !== undefined) {
      ip = viaRelais.ip ?? undefined;
      ttl = viaRelais.ttl ?? 300;
    } else {
      // Repli hybride : DoH reel depuis le navigateur (CORS autorise).
      try {
        const reponse = await this.fetchImpl(
          `${DOH_NAVIGATEUR}?name=${encodeURIComponent(propre)}&type=A`,
          { headers: { Accept: 'application/dns-json' }, signal: AbortSignal.timeout(DELAI_MS) },
        );
        if (reponse.ok) {
          const donnees = (await reponse.json()) as {
            Answer?: { type: number; TTL?: number; data: string }[];
          };
          const a = donnees.Answer?.find((r) => r.type === 1);
          ip = a?.data;
          ttl = a?.TTL ?? 300;
        }
      } catch {
        ip = undefined;
      }
    }
    this.cacheDns.set(propre, { ip, expire: Date.now() + Math.min(ttl, 3600) * 1000 });
    return ip;
  }

  /**
   * "Ping" exterieur : adresse reelle + delai reel mesure.
   * Ce n'est pas de l'ICMP (interdit au navigateur comme au Worker) ;
   * le pont fabrique la reponse echo avec ce delai, comme la passerelle
   * le ferait apres NAT.
   */
  async sonder(cible: string, nomConnu?: string): Promise<ResultatSonde | undefined> {
    const viaRelais = await this.appelerRelais<{
      ip: string | null;
      joignable: boolean;
      delaiMs: number;
    }>('/v1/probe', { cible });
    if (viaRelais !== undefined) {
      if (viaRelais.ip === null) return undefined;
      return { ip: viaRelais.ip, joignable: viaRelais.joignable, delaiMs: viaRelais.delaiMs };
    }
    // Repli hybride : resolution reelle, puis chronometre un fetch reel.
    const debut = Date.now();
    const ip = /^\d{1,3}(\.\d{1,3}){3}$/.test(cible) ? cible : await this.resoudre(cible);
    if (ip === undefined) return undefined;
    /*
     * La sonde vise un nom, pas une adresse nue : un fetch vers
     * https://<ip>/ echoue sur le certificat meme si la machine repond.
     * Le pont transmet le nom qu il vient de resoudre pour cette adresse ;
     * deux resolveurs publics connus sont sondes par leur nom de service.
     */
    const nomSonde =
      nomConnu ??
      (cible === '8.8.8.8' || cible === '8.8.4.4'
        ? 'dns.google'
        : cible === '1.1.1.1' || cible === '1.0.0.1'
          ? 'one.one.one.one'
          : cible);
    let joignable = false;
    try {
      await this.fetchImpl(`https://${nomSonde}/`, {
        method: 'HEAD',
        mode: 'no-cors',
        signal: AbortSignal.timeout(DELAI_MS),
      });
      joignable = true;
    } catch {
      joignable = false;
    }
    return { ip, joignable, delaiMs: Math.max(1, Date.now() - debut) };
  }

  /** Recuperation web reelle (wget/curl du poste), relais puis direct. */
  async recuperer(url: string): Promise<ResultatFetch | undefined> {
    const viaRelais = await this.appelerRelais<{
      statut: number;
      typeContenu: string;
      corpsBase64: string;
    }>('/v1/fetch', { url });
    if (viaRelais !== undefined) {
      const binaire = atob(viaRelais.corpsBase64);
      const corps = new Uint8Array(binaire.length);
      for (let i = 0; i < binaire.length; i += 1) corps[i] = binaire.charCodeAt(i);
      return { statut: viaRelais.statut, typeContenu: viaRelais.typeContenu, corps };
    }
    // Repli hybride : fetch direct, seulement si le site autorise CORS.
    try {
      const reponse = await this.fetchImpl(url, { signal: AbortSignal.timeout(DELAI_MS) });
      return {
        statut: reponse.status,
        typeContenu: reponse.headers.get('content-type') ?? 'application/octet-stream',
        corps: new Uint8Array(await reponse.arrayBuffer()),
      };
    } catch {
      return undefined;
    }
  }
}
