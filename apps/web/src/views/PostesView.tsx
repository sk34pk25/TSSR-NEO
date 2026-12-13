import { useEffect, useState } from 'react';
import { PosteLinux } from '../components/PosteLinux.tsx';
import { POSTES, etatReseau } from '../postes/registry.ts';
import { navigate, useRoute, useSession, useSessionRevision } from '../state/hooks.ts';

/**
 * Tous les postes du campus, depuis le site.
 *
 * Le campus 3D est le lieu naturel pour ouvrir un poste, mais l acces ne
 * doit pas dependre de la navigation 3D : cette page liste tout le parc,
 * toute l equipe, avec l etat reseau reel de chaque machine, et ouvre le
 * meme bureau Linux que dans le campus.
 */
export function PostesView(): JSX.Element {
  const session = useSession();
  const route = useRoute();
  useSessionRevision();
  const [ouvertId, setOuvertId] = useState<string | undefined>(route.param);

  useEffect(() => {
    if (!session.world) session.startFreeLab();
  }, [session]);

  useEffect(() => {
    if (route.param) setOuvertId(route.param);
  }, [route.param]);

  if (ouvertId) {
    return (
      <div className="neo-stack" style={{ height: 'calc(100vh - 150px)', minHeight: 520 }}>
        <PosteLinux
          key={ouvertId}
          posteIdInitial={ouvertId}
          libelleRetour="Retour à la liste des postes"
          onFermer={() => {
            setOuvertId(undefined);
            navigate('postes');
          }}
        />
      </div>
    );
  }

  return (
    <div className="neo-stack">
      <div className="neo-card">
        <h1 style={{ marginBottom: 4 }}>Postes du campus</h1>
        <p className="neo-muted" style={{ margin: 0 }}>
          Chaque poste, portable ou fixe, ouvre un vrai mini Linux avec le compte de la personne,
          ses fichiers et le réseau du campus. Un seul Linux partagé : le premier poste télécharge
          environ 2,5 Mo, les suivants basculent de compte sans redémarrer.
        </p>
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
          gap: 'var(--neo-space-3)',
        }}
      >
        {POSTES.map((poste) => {
          const etat = etatReseau(poste, session.world?.state);
          return (
            <article key={poste.id} className="neo-card">
              <h2 style={{ marginTop: 0, fontSize: 'var(--neo-fs-md)' }}>
                {poste.hostname}
                {poste.personne ? ` — ${poste.personne.nom}` : ''}
              </h2>
              <p className="neo-muted" style={{ fontSize: 'var(--neo-fs-sm)' }}>
                {poste.label} · {poste.kind} · zone {poste.zoneId}
                <br />
                Compte <code>{poste.compte}</code> ({poste.droits}) · VLAN {etat.vlan}
                <br />
                {etat.panne ? (
                  <span style={{ color: 'var(--neo-danger)' }}>Panne : {etat.panne}</span>
                ) : (
                  <span>Connecté{etat.ip ? ` · ${etat.ip}` : ' · adresse par DHCP'}</span>
                )}
              </p>
              <p style={{ fontSize: 'var(--neo-fs-sm)' }}>{poste.description}</p>
              <button
                type="button"
                className="neo-btn neo-btn--primary neo-btn--sm"
                onClick={() => navigate('postes', poste.id)}
              >
                Ouvrir ce poste
              </button>
            </article>
          );
        })}
      </div>
    </div>
  );
}
