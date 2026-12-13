import { useEffect, useState } from 'react';
import type { GraphicsQuality } from '@tssr/contracts';
import { useSession } from '../state/hooks.ts';

/** Reglages : rendu, accessibilite, confidentialite, donnees. */
export function SettingsView(): JSX.Element {
  const session = useSession();
  const prefs = session.progress.preferences;
  const [report, setReport] = useState<
    { totalBytes: number; reclaimableBytes: number } | undefined
  >(undefined);
  const [message, setMessage] = useState<string | undefined>(undefined);

  useEffect(() => {
    void session.storageReport().then(setReport);
  }, [session, session.lastSavedAt]);

  function update(patch: Parameters<typeof session.updatePreferences>[0]): void {
    void session.updatePreferences(patch);
  }

  function updateAccessibility(patch: Partial<typeof prefs.accessibility>): void {
    update({ accessibility: { ...prefs.accessibility, ...patch } });
  }

  return (
    <div className="neo-stack" style={{ maxWidth: 880 }}>
      <h1>Réglages</h1>

      <section className="neo-card">
        <h2 style={{ fontSize: 'var(--neo-fs-lg)' }}>Rendu et performance</h2>
        <div className="neo-field" style={{ maxWidth: 320 }}>
          <label htmlFor="quality">Qualité graphique</label>
          <select
            id="quality"
            className="neo-select"
            value={prefs.graphicsQuality}
            onChange={(event) => update({ graphicsQuality: event.target.value as GraphicsQuality })}
          >
            <option value="auto">Automatique (détection des capacités)</option>
            <option value="performance">Performance</option>
            <option value="balanced">Équilibré</option>
            <option value="quality">Qualité</option>
            <option value="ultra">Ultra</option>
          </select>
        </div>
        <p className="neo-dim" style={{ fontSize: 'var(--neo-fs-xs)', marginTop: 8 }}>
          Profil actif : {session.profile.quality}, résolution ×{session.profile.pixelRatio},
          cible {session.profile.targetFps} images/s. La détection se base sur les capacités
          réelles du navigateur, jamais sur son identifiant.
        </p>
      </section>

      <section className="neo-card">
        <h2 style={{ fontSize: 'var(--neo-fs-lg)' }}>Accessibilité</h2>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 'var(--neo-space-4)',
          }}
        >
          <div className="neo-field">
            <label htmlFor="text-size">Taille du texte</label>
            <select
              id="text-size"
              className="neo-select"
              value={prefs.accessibility.textSize}
              onChange={(event) =>
                updateAccessibility({ textSize: event.target.value as 's' | 'm' | 'l' | 'xl' })
              }
            >
              <option value="s">Compacte</option>
              <option value="m">Normale</option>
              <option value="l">Grande</option>
              <option value="xl">Très grande</option>
            </select>
          </div>
          <div className="neo-field">
            <label htmlFor="ui-scale">Échelle de l’interface</label>
            <input
              id="ui-scale"
              className="neo-input"
              type="range"
              min={0.85}
              max={1.4}
              step={0.05}
              value={prefs.accessibility.uiScale}
              onChange={(event) => updateAccessibility({ uiScale: Number(event.target.value) })}
            />
          </div>
          <div className="neo-field">
            <label htmlFor="contrast">Contraste</label>
            <select
              id="contrast"
              className="neo-select"
              value={prefs.accessibility.contrast}
              onChange={(event) =>
                updateAccessibility({ contrast: event.target.value as 'normal' | 'high' })
              }
            >
              <option value="normal">Standard</option>
              <option value="high">Renforcé</option>
            </select>
          </div>
          <div className="neo-field">
            <label htmlFor="colorblind">Vision des couleurs</label>
            <select
              id="colorblind"
              className="neo-select"
              value={prefs.accessibility.colorBlindMode}
              onChange={(event) =>
                updateAccessibility({
                  colorBlindMode: event.target.value as
                    'none' | 'protanopia' | 'deuteranopia' | 'tritanopia',
                })
              }
            >
              <option value="none">Aucun ajustement</option>
              <option value="protanopia">Protanopie</option>
              <option value="deuteranopia">Deutéranopie</option>
              <option value="tritanopia">Tritanopie</option>
            </select>
          </div>
        </div>
        <div className="neo-row" style={{ marginTop: 'var(--neo-space-3)' }}>
          <label className="neo-row" style={{ gap: 8 }}>
            <input
              type="checkbox"
              checked={prefs.accessibility.reduceMotion}
              onChange={(event) => updateAccessibility({ reduceMotion: event.target.checked })}
            />
            Réduire les animations
          </label>
          <label className="neo-row" style={{ gap: 8 }}>
            <input
              type="checkbox"
              checked={prefs.accessibility.reduceVisualComplexity}
              onChange={(event) =>
                updateAccessibility({ reduceVisualComplexity: event.target.checked })
              }
            />
            Réduire la complexité visuelle
          </label>
        </div>
      </section>

      <section className="neo-card">
        <h2 style={{ fontSize: 'var(--neo-fs-lg)' }}>Accompagnement</h2>
        <div className="neo-row">
          <div className="neo-field" style={{ maxWidth: 260 }}>
            <label htmlFor="difficulty">Difficulté</label>
            <select
              id="difficulty"
              className="neo-select"
              value={prefs.difficulty}
              onChange={(event) =>
                update({ difficulty: event.target.value as typeof prefs.difficulty })
              }
            >
              <option value="adaptive">Adaptative</option>
              <option value="guided">Guidée</option>
              <option value="standard">Standard</option>
              <option value="advanced">Avancée</option>
              <option value="expert">Expert</option>
            </select>
          </div>
          <div className="neo-field" style={{ maxWidth: 260 }}>
            <label htmlFor="nova">Présence de NOVA</label>
            <select
              id="nova"
              className="neo-select"
              value={prefs.novaVerbosity}
              onChange={(event) =>
                update({ novaVerbosity: event.target.value as typeof prefs.novaVerbosity })
              }
            >
              <option value="minimal">Discrète</option>
              <option value="normal">Normale</option>
              <option value="detailed">Détaillée</option>
            </select>
          </div>
        </div>
        <p className="neo-dim" style={{ fontSize: 'var(--neo-fs-xs)', marginTop: 8 }}>
          La difficulté s’applique à la prochaine mission démarrée, pas à celle en cours.
        </p>
      </section>

      <section className="neo-card">
        <h2 style={{ fontSize: 'var(--neo-fs-lg)' }}>Son</h2>
        <p className="neo-muted" style={{ fontSize: 'var(--neo-fs-sm)' }}>
          Le son doit être activé par un geste de votre part : les navigateurs l’exigent. État
          actuel : <strong>{session.audioStatus}</strong>. Le son n’est jamais le seul porteur
          d’une information.
        </p>
        <div className="neo-row">
          <label className="neo-row" style={{ gap: 8 }}>
            <input
              type="checkbox"
              checked={prefs.audioActive}
              onChange={(event) => {
                update({ audioActive: event.target.checked });
                if (event.target.checked) {
                  void session.enableAudio().then((status) => setMessage(`Audio : ${status}`));
                } else {
                  session.audio.setMuted(true);
                  setMessage('Son désactivé.');
                }
              }}
            />
            Son actif
          </label>
          <button
            type="button"
            className="neo-btn neo-btn--sm"
            disabled={!prefs.audioActive}
            onClick={() => {
              session.audio.setMuted(false);
              void session.enableAudio().then((status) => setMessage(`Audio : ${status}`));
            }}
          >
            Relancer le son
          </button>
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 'var(--neo-space-3)',
            marginTop: 'var(--neo-space-3)',
          }}
        >
          {(
            [
              ['master', 'Volume général'],
              ['ambience', 'Ambiance'],
              ['sfx', 'Effets'],
              ['music', 'Musique'],
            ] as const
          ).map(([bus, libelle]) => (
            <div className="neo-field" key={bus}>
              <label htmlFor={`audio-${bus}`}>{libelle}</label>
              <input
                id={`audio-${bus}`}
                className="neo-input"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={prefs.audio[bus]}
                onChange={(event) =>
                  update({ audio: { ...prefs.audio, [bus]: Number(event.target.value) } })
                }
              />
            </div>
          ))}
        </div>
      </section>

      <section className="neo-card">
        <h2 style={{ fontSize: 'var(--neo-fs-lg)' }}>Mode développeur</h2>
        <p className="neo-muted" style={{ fontSize: 'var(--neo-fs-sm)' }}>
          Affiche les mesures techniques par-dessus les vues 3D : images par seconde, appels de
          rendu, nombre de triangles. Utile pour régler la qualité graphique sur une machine
          donnée, sans intérêt pour l’apprentissage.
        </p>
        <label className="neo-row" style={{ gap: 8 }}>
          <input
            type="checkbox"
            checked={prefs.developerMode}
            onChange={(event) => update({ developerMode: event.target.checked })}
          />
          Afficher les mesures techniques de rendu
        </label>
      </section>

      <section className="neo-card">
        <h2 style={{ fontSize: 'var(--neo-fs-lg)' }}>Prise en main</h2>
        <p className="neo-muted" style={{ fontSize: 'var(--neo-fs-sm)' }}>
          Les écrans de bienvenue présentés au premier passage : qui vous êtes chez NEO Systems,
          ce que fait réellement la simulation, où se trouvent les choses, et comment demander de
          l’aide à NOVA.
        </p>
        <button
          type="button"
          className="neo-btn neo-btn--sm"
          onClick={() => update({ onboardingSeen: false })}
        >
          Revoir la prise en main
        </button>
      </section>

      <section className="neo-card">
        <h2 style={{ fontSize: 'var(--neo-fs-lg)' }}>Confidentialité et données</h2>
        <p className="neo-muted" style={{ fontSize: 'var(--neo-fs-sm)' }}>
          Aucune publicité, aucun traqueur, aucune donnée personnelle collectée. La télémétrie
          technique (images par seconde, erreurs de chargement) reste locale sauf accord
          explicite.
        </p>
        <label className="neo-row" style={{ gap: 8 }}>
          <input
            type="checkbox"
            checked={prefs.telemetryConsent}
            onChange={(event) => update({ telemetryConsent: event.target.checked })}
          />
          Autoriser l’envoi de la télémétrie technique (aucun point de collecte configuré à ce jour)
        </label>

        <div className="neo-row" style={{ marginTop: 'var(--neo-space-4)' }}>
          <button
            type="button"
            className="neo-btn neo-btn--sm"
            onClick={() => {
              void session.exportProfile().then((json) => {
                const blob = new Blob([json], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const anchor = document.createElement('a');
                anchor.href = url;
                anchor.download = 'tssr-neo-progression.json';
                anchor.click();
                URL.revokeObjectURL(url);
              });
            }}
          >
            Exporter ma progression
          </button>
          <label className="neo-btn neo-btn--sm neo-btn--ghost" style={{ cursor: 'pointer' }}>
            Importer un fichier
            <input
              type="file"
              accept="application/json"
              aria-label="Importer un fichier de progression"
              className="neo-visually-hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                if (
                  !window.confirm(
                    'Importer ce fichier remplacera votre progression actuelle et fermera le monde et la mission en cours. Continuer ?',
                  )
                ) {
                  return;
                }
                void file
                  .text()
                  .then((raw) =>
                    session.importProfile(raw).then((result) => setMessage(result.message)),
                  );
              }}
            />
          </label>
        </div>
        {message !== undefined ? (
          <p className="neo-tag neo-tag--accent" style={{ marginTop: 'var(--neo-space-3)' }}>
            {message}
          </p>
        ) : null}

        {report ? (
          <dl className="kv" style={{ marginTop: 'var(--neo-space-4)' }}>
            <dt>Stockage utilisé</dt>
            <dd>{Math.round(report.totalBytes / 1024)} Ko</dd>
            <dt>Libérable sans perte</dt>
            <dd>{Math.round(report.reclaimableBytes / 1024)} Ko</dd>
            <dt>Support</dt>
            <dd>{session.storageMode === 'indexeddb' ? 'IndexedDB' : 'mémoire volatile'}</dd>
          </dl>
        ) : null}
      </section>
    </div>
  );
}
