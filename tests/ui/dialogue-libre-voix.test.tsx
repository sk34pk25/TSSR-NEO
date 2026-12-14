import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/**
 * Integration finale v4 : la reponse du dialogue libre (lot D) est
 * prononcee par le moteur voix du lot C, branche par Campus3D via
 * CampusInteraction (`onReponseLibre` -> `onReponse`). Le dialogue
 * libre ne doit alors ni parler avec sa voix propre, ni couper la
 * synthese globale a son demontage (double autorite vocale), et le
 * dialogue classique reste affiche et utilisable a cote.
 */

const parlerPersonnage = vi.fn(() => true);
const arreterVoix = vi.fn();
const precharger = vi.fn(() => Promise.resolve(true));

vi.mock('../../apps/web/src/llm/voix.ts', () => ({
  parlerPersonnage: (...args: unknown[]) => parlerPersonnage(...(args as [])),
  arreterVoix: () => arreterVoix(),
}));

vi.mock('../../apps/web/src/llm/moteur.ts', () => ({
  moteurPartage: {
    etat: { etat: 'pret', tentative: { libelle: 'Qwen2.5 0,5B · WebGPU', tailleMo: 483 } },
    abonner: () => () => undefined,
    precharger: () => precharger(),
  },
}));

vi.mock('../../apps/web/src/llm/service.ts', () => ({
  memoireDuPersonnage: () => [],
  effacerMemoirePersonnage: () => undefined,
  profilPour: (personnage: { id: string; nom: string }) => ({
    id: personnage.id,
    nom: personnage.nom,
  }),
  repondrePersonnage: (
    personnage: { id: string; nom: string },
    question: string,
  ) =>
    Promise.resolve({
      texte: `Reponse libre a : ${question}`,
      source: 'llm',
      profil: { id: personnage.id, nom: personnage.nom },
      memoire: [{ ts: 1, question, reponse: `Reponse libre a : ${question}` }],
    }),
}));

vi.mock('../../apps/web/src/llm/reconnaissance.ts', () => ({
  TAILLE_WHISPER_MO: 40,
  MicroPersonnage: class {
    abandonner(): void {}
    basculer(): Promise<void> {
      return Promise.resolve();
    }
  },
}));

import { CampusInteraction } from '../../apps/web/src/components/CampusInteraction.tsx';
import { npcById } from '@tssr/rendering';

describe('dialogue libre branche sur la voix du campus (lot C)', () => {
  it('reponse libre prononcee par onReponseLibre, sans voix propre ni coupure globale', async () => {
    const npc = npcById('npc-camille');
    if (!npc) throw new Error('Camille absente');
    const onReponseLibre = vi.fn();
    const utilisateur = userEvent.setup();
    const { unmount } = render(
      <CampusInteraction
        interaction={{
          kind: 'npc',
          targetId: npc.id,
          label: npc.nom,
        }}
        onFermer={() => undefined}
        onReponseLibre={onReponseLibre}
      />,
    );

    // Dialogue classique present a cote du dialogue libre.
    expect(screen.getByText(npc.dialogue.ouverture)).toBeInTheDocument();
    const premiereQuestion = npc.dialogue.questions[0];
    if (!premiereQuestion) throw new Error('aucune question classique');
    await utilisateur.click(screen.getByRole('button', { name: premiereQuestion.question }));
    expect(screen.getByText(premiereQuestion.reponse)).toBeInTheDocument();

    // Ouvrir le dialogue (classique) ne charge ni CDN ni modele.
    expect(precharger).not.toHaveBeenCalled();

    // Pas de bouton voix propre : le bouton couper du campus gouverne.
    expect(screen.queryByRole('button', { name: /^Voix / })).not.toBeInTheDocument();

    // Focus et saisie ne chargent rien non plus (retour Patrik
    // 2026-12-14 : le gros chargement au clic gelait le site).
    await utilisateur.click(screen.getByLabelText(`Votre question à ${npc.nom}`));
    await utilisateur.type(
      screen.getByLabelText(`Votre question à ${npc.nom}`),
      'Depuis quand ?',
    );
    expect(precharger).not.toHaveBeenCalled();
    await utilisateur.click(screen.getByRole('button', { name: 'Demander' }));
    expect(precharger).toHaveBeenCalledTimes(1);

    await waitFor(() =>
      expect(onReponseLibre).toHaveBeenCalledWith(
        'npc-camille',
        'Reponse libre a : Depuis quand ?',
      ),
    );
    expect(parlerPersonnage).not.toHaveBeenCalled();

    unmount();
    // La fermeture est geree par Campus3D (voix.taire) : le dialogue
    // libre ne coupe pas la synthese globale de son cote.
    expect(arreterVoix).not.toHaveBeenCalled();
  });
});
