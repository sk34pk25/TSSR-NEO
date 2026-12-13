import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EvenementPont } from '../postes/bridge.ts';
import { POSTES, etatReseau, posteById, type PosteSpec } from '../postes/registry.ts';
import { machinePostes, type EtatMachine } from '../postes/vm.ts';
import { useSession, useSessionRevision } from '../state/hooks.ts';

/**
 * Bureau visuel d un poste du campus, par-dessus le vrai mini Linux.
 *
 * La coquille (barre du haut, icones, panneaux) montre l etat reel derive
 * de la simulation ; le terminal, lui, est le port serie du Linux emule :
 * chaque commande tapee ici s execute vraiment, avec le compte de la
 * personne, ses fichiers et ses droits.
 */

type Panneau = 'fichiers' | 'navigateur' | 'messagerie' | 'parametres' | 'tickets' | undefined;

interface PosteLinuxProps {
  posteIdInitial: string;
  onFermer?: () => void;
  /** Libelle honnete du bouton de retour, selon l ecran d origine. */
  libelleRetour?: string;
}

export function PosteLinux({
  posteIdInitial,
  onFermer,
  libelleRetour = 'Retour au campus',
}: PosteLinuxProps): JSX.Element {
  const session = useSession();
  const revision = useSessionRevision();
  const [posteId, setPosteId] = useState(posteIdInitial);
  const [machine, setMachine] = useState<EtatMachine>(machinePostes.etat);
  const [panneau, setPanneau] = useState<Panneau>(undefined);
  const [texteTerminal, setTexteTerminal] = useState(() => machinePostes.historiqueTerminal());
  const [dernierEvenement, setDernierEvenement] = useState<string | undefined>(undefined);
  const terminalRef = useRef<HTMLDivElement>(null);
  const etatAnsiRef = useRef<{ mode: number }>({ mode: 0 });

  const poste: PosteSpec = posteById(posteId) ?? (POSTES[0] as PosteSpec);

  /*
   * L etat reseau est relu a chaque notification de session : si la mission
   * repare le VLAN de Camille pendant que son poste est ouvert, le pont
   * repondra au prochain DHCP ou ping sans redemarrer la machine.
   */
  const etat = useMemo(
    () => etatReseau(poste, session.world?.state),
    // La revision est le signal de mutation du monde simule.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [poste, revision, session],
  );
  const etatRef = useRef(etat);
  etatRef.current = etat;

  const surEvenement = useCallback(
    (evenement: EvenementPont) => {
      if (evenement.type === 'dhcp-bail') {
        setDernierEvenement(`Bail DHCP obtenu : ${evenement.ip}`);
        /*
         * Le bail obtenu dans le vrai Linux se voit dans le jeu : le noeud
         * simule recoit l adresse, la mission se reevalue.
         */
        const world = session.world;
        const node = world?.state.network.nodes.find((n) => n.id === poste.simNodeId);
        const iface = node?.interfaces[0];
        if (world && node && iface && iface.addresses.length === 0) {
          iface.addresses = [{ address: evenement.ip, prefix: 24, source: 'dhcp' }];
          session.tick();
        }
      } else if (evenement.type === 'ping-ok') {
        setDernierEvenement(`Ping réussi vers ${evenement.cible}`);
        session.tick();
      } else {
        setDernierEvenement(`Résolution DNS réussie : ${evenement.nom}`);
      }
    },
    [poste.simNodeId, session],
  );
  const surEvenementRef = useRef(surEvenement);
  surEvenementRef.current = surEvenement;

  useEffect(() => machinePostes.abonnerEtat(setMachine), []);

  useEffect(() => {
    const desabonner = machinePostes.abonnerSerie((texte) => {
      setTexteTerminal((precedent) => {
        let resultat = precedent;
        for (const caractere of texte) {
          const ansi = etatAnsiRef.current;
          if (ansi.mode === 1) {
            ansi.mode = caractere === '[' ? 2 : 0;
            continue;
          }
          if (ansi.mode === 2) {
            if (/[A-Za-z]/.test(caractere)) {
              if (caractere === 'J') resultat = '';
              ansi.mode = 0;
            }
            continue;
          }
          if (caractere === '\x1b') ansi.mode = 1;
          else if (caractere === '\b' || caractere === '\x7f') resultat = resultat.slice(0, -1);
          else if (caractere !== '\r') resultat += caractere;
        }
        const lignes = resultat.split('\n');
        return lignes.length > 240 ? lignes.slice(-240).join('\n') : resultat;
      });
    });
    return desabonner;
  }, []);

  useEffect(() => {
    const element = terminalRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [texteTerminal]);

  useEffect(() => {
    machinePostes.majEtatReseau(etat);
  }, [etat]);

  useEffect(() => {
    /*
     * Texte d accueil seulement a la premiere ouverture : le repeter a
     * chaque bascule effacait l historique du terminal. Ensuite, un simple
     * separateur, et l historique deja affiche est conserve.
     */
    setTexteTerminal((precedent) => {
      if (precedent.trim() !== '') {
        return `${precedent}\n— Poste ${poste.hostname}${poste.personne ? ` (${poste.personne.nom})` : ''} —\n`;
      }
      return (
        `Ouverture du poste ${poste.hostname}…\n` +
        'Un seul mini Linux réel, partagé par tout le campus. ' +
        'Le premier poste télécharge environ 2,5 Mo, ensuite tout est en cache.\n' +
        `Bienvenue sur ${poste.hostname}` +
        `${poste.personne ? `, poste de ${poste.personne.nom}` : ''}. ` +
        'Vrai Linux (Buildroot/BusyBox) relié au réseau du campus.\n'
      );
    });
    setPanneau(undefined);
    setDernierEvenement(undefined);
    // Le focus quitte le select des la bascule : les frappes pendant la
    // preparation vont au terminal, qui les met en file (voir vm.ts).
    terminalRef.current?.focus();
    void machinePostes
      .ouvrir(poste, etatRef.current, (evenement) => surEvenementRef.current(evenement))
      // Pas de texte ajoute apres coup : il s intercalerait dans la
      // sortie du terminal si une commande tapee en file repond deja.
      .then(() => terminalRef.current?.focus())
      .catch(() => undefined);
    // L ouverture ne depend que du poste choisi ; l etat reseau suit via le pont.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posteId]);

  const pret = machine.phase === 'pret' && machine.posteId === poste.id;
  const phaseLibelle =
    machine.phase === 'telechargement'
      ? 'Téléchargement du mini Linux…'
      : machine.phase === 'demarrage'
        ? 'Démarrage du Linux…'
        : machine.phase === 'preparation'
          ? `Préparation du compte ${poste.compte}…`
          : machine.phase === 'erreur'
            ? 'Le poste n’a pas démarré'
            : machine.bootMs !== undefined
              ? `Linux réel prêt en ${(machine.bootMs / 1000).toFixed(1).replace('.', ',')} s`
              : 'Linux réel prêt';

  const envoyerCommande = (commande: string): void => {
    if (!pret) return;
    machinePostes.envoyer(`${commande}\n`);
    terminalRef.current?.focus();
  };

  const commandesExemples = [
    'whoami',
    'ls',
    'ip a',
    `ping -c 3 ${etat.gateway}`,
    'ping -c 3 srv-neo.neo.lan',
    ...(etat.ip ? [] : ['udhcpc -i eth0']),
  ];

  return (
    <div className="poste-linux" data-testid="poste-linux">
      <div className="poste-linux__barre">
        <span>
          <strong>NEO OS</strong> · {poste.label} · {poste.hostname}
          {poste.personne ? ` · ${poste.personne.nom}` : ''}
        </span>
        <span className={etat.panne ? 'poste-linux__reseau--panne' : 'poste-linux__reseau--ok'}>
          {etat.panne
            ? `Réseau : ${etat.panne}`
            : `Réseau connecté · VLAN ${etat.vlan}${etat.ip ? ` · ${etat.ip}` : ' · DHCP'}`}
        </span>
      </div>

      <div className="poste-linux__corps">
        <nav className="poste-linux__icones" aria-label="Applications du poste">
          {(
            [
              ['fichiers', 'Mes fichiers'],
              ['navigateur', 'Navigateur'],
              ['messagerie', 'Messagerie'],
              ['parametres', 'Paramètres'],
              ['tickets', 'Tickets'],
            ] as const
          ).map(([nom, libelle]) => (
            <button
              key={nom}
              type="button"
              className="poste-linux__icone"
              onClick={() => setPanneau(panneau === nom ? undefined : nom)}
            >
              {libelle}
            </button>
          ))}
          <label className="poste-linux__changer">
            <span>Changer de poste</span>
            <select
              className="neo-select"
              value={poste.id}
              aria-label="Changer de poste du campus"
              onChange={(event) => setPosteId(event.target.value)}
            >
              {POSTES.map((candidat) => (
                <option key={candidat.id} value={candidat.id}>
                  {candidat.hostname}
                  {candidat.personne ? ` — ${candidat.personne.nom}` : ` — ${candidat.label}`}
                </option>
              ))}
            </select>
          </label>
        </nav>

        <section className="poste-linux__fenetre" aria-label={`Terminal Linux de ${poste.hostname}`}>
          <div className="poste-linux__fenetre-barre">
            <span>
              Terminal — {poste.compte}@{poste.hostname} ({phaseLibelle})
            </span>
            {onFermer ? (
              <button type="button" className="neo-btn neo-btn--sm" onClick={onFermer}>
                {libelleRetour}
              </button>
            ) : null}
          </div>

          {panneau ? (
            <div className="poste-linux__panneau" role="dialog" aria-label={panneau}>
              <button
                type="button"
                className="poste-linux__panneau-fermer"
                aria-label="Fermer le panneau"
                onClick={() => setPanneau(undefined)}
              >
                ×
              </button>
              {panneau === 'fichiers' ? (
                <>
                  <h3>Mes fichiers — /home/{poste.compte}</h3>
                  <ul>
                    {poste.fichiers.map((fichier) => (
                      <li key={fichier.chemin}>
                        <code>{fichier.chemin}</code>
                      </li>
                    ))}
                  </ul>
                  <p>Ce sont les vrais fichiers du compte : tapez <code>ls</code> dans le terminal.</p>
                </>
              ) : panneau === 'navigateur' ? (
                <>
                  <h3>Navigateur</h3>
                  <p>
                    {etat.panne
                      ? 'Page inaccessible : ce poste n’a pas de connexion au réseau du campus. Diagnostic depuis le terminal : ip a, puis ping de la passerelle.'
                      : 'Intranet NEO Systems joignable. Essayez ping srv-neo.neo.lan dans le terminal.'}
                  </p>
                </>
              ) : panneau === 'messagerie' ? (
                <>
                  <h3>Messagerie</h3>
                  <p>
                    Boîte de {poste.personne?.nom ?? poste.compte} —{' '}
                    {etat.panne ? 'hors ligne tant que le réseau est en panne.' : 'connectée au serveur du campus.'}
                  </p>
                </>
              ) : panneau === 'parametres' ? (
                <>
                  <h3>Paramètres — Réseau</h3>
                  <ul>
                    <li>Nom du poste : <code>{poste.hostname}</code></li>
                    <li>Compte : <code>{poste.compte}</code> ({poste.droits})</li>
                    <li>Zone : {poste.zoneId} · VLAN {etat.vlan}</li>
                    <li>Adresse IP : {etat.ip ?? 'aucune (DHCP sans réponse)'}</li>
                    <li>Passerelle : <code>{etat.gateway}</code></li>
                    <li>DNS : <code>{etat.dns}</code></li>
                    <li>Adresse MAC : <code>{poste.mac}</code></li>
                    {etat.panne ? <li>Panne : {etat.panne}</li> : null}
                  </ul>
                </>
              ) : (
                <>
                  <h3>Tickets</h3>
                  <p>
                    {poste.id === 'pc-camille'
                      ? 'Ticket en cours : plus de réseau au poste de Camille Renard. Diagnostiquez depuis ce poste, trouvez la cause, rétablissez la connexion.'
                      : 'Aucun ticket ouvert sur ce poste. Les demandes arrivent par l’accueil et la file des tickets du site.'}
                  </p>
                </>
              )}
            </div>
          ) : null}

          <div
            ref={terminalRef}
            className="poste-linux__terminal"
            tabIndex={0}
            role="textbox"
            aria-label={`Terminal. Cliquez puis tapez vos commandes sur ${poste.hostname}.`}
            aria-multiline="true"
            data-testid="poste-linux-terminal"
            onClick={() => terminalRef.current?.focus()}
            onKeyDown={(event) => {
              // Avant pret, la saisie est mise en file par la machine et
              // rejouee au prompt ; seul Echap garde son role de fermeture.
              if (!pret && event.key === 'Escape') return;
              // Echap appartient au terminal (vi, etc.), pas au panneau campus.
              event.stopPropagation();
              if (event.key === 'Enter') machinePostes.envoyer('\n');
              else if (event.key === 'Backspace') machinePostes.envoyer('\x7f');
              else if (event.key === 'Tab') machinePostes.envoyer('\t');
              else if (event.key === 'Escape') machinePostes.envoyer('\x1b');
              else if (event.ctrlKey && event.key.toLowerCase() === 'c') machinePostes.envoyer('\x03');
              else if (event.ctrlKey && event.key.toLowerCase() === 'l') machinePostes.envoyer('\x0c');
              else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey)
                machinePostes.envoyer(event.key);
              else return;
              event.preventDefault();
            }}
          >
            {texteTerminal}
            <span className="poste-linux__curseur"> </span>
          </div>

          <div className="poste-linux__aide">
            <span>Essayez :</span>
            {commandesExemples.map((commande) => (
              <button
                key={commande}
                type="button"
                disabled={!pret}
                onClick={() => envoyerCommande(commande)}
              >
                {commande}
              </button>
            ))}
            {dernierEvenement ? (
              <span className="poste-linux__evenement" role="status">
                {dernierEvenement}
              </span>
            ) : null}
            {machine.phase === 'erreur' ? (
              <span className="poste-linux__erreur" role="alert">
                {machine.erreur}{' '}
                <button
                  type="button"
                  onClick={() => {
                    machinePostes.detruire();
                    setPosteId(poste.id);
                    void machinePostes.ouvrir(poste, etatRef.current, (evenement) =>
                      surEvenementRef.current(evenement),
                    );
                  }}
                >
                  Réessayer
                </button>
              </span>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
