/**
 * Reconnaissance vocale du joueur (lot D).
 *
 * Bouton micro explicite, permission demandée seulement au clic, aucun
 * serveur de notre côté. Deux voies, dans cet ordre :
 *
 * 1. Whisper local (principal) : `onnx-community/whisper-base`
 *    multilingue en q8/WASM (~77 Mo, MIT pour les poids OpenAI), chargé
 *    paresseusement au premier clic micro via la même bibliothèque
 *    Transformers.js que le LLM, puis servi par le cache navigateur.
 *    L'audio ne quitte pas la machine. Le tiny (~41 Mo) a été écarté :
 *    trop peu fiable en français.
 * 2. Web Speech API (`SpeechRecognition`, fr-FR) en repli si Whisper ou
 *    l'enregistrement échouent réellement. Attention honnête : selon le
 *    navigateur (Chrome notamment), cette API peut envoyer l'audio à un
 *    service du fournisseur du navigateur. C'est pour cela qu'elle
 *    n'est qu'un repli, signalé dans l'interface.
 */

import { URL_BIBLIOTHEQUE_LLM } from './moteur-local.ts';

export const MODELE_WHISPER = 'onnx-community/whisper-base';
export const TAILLE_WHISPER_MO = 77;
export const DUREE_MAX_ENREGISTREMENT_MS = 20_000;

export type EtatMicro =
  | 'repos'
  | 'demande-permission'
  | 'enregistrement'
  | 'transcription'
  | 'ecoute-navigateur'
  | 'erreur';

export interface RappelMicro {
  onEtat: (etat: EtatMicro, detail?: string) => void;
  onTranscription: (texte: string) => void;
}

export function nettoyerTranscription(texte: string): string {
  return texte.replace(/\s+/g, ' ').trim().slice(0, 500);
}

interface ReconnaissanceNavigateur {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((evenement: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((evenement: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type ConstructeurReconnaissance = new () => ReconnaissanceNavigateur;

function constructeurWebSpeech(): ConstructeurReconnaissance | undefined {
  const fenetre = globalThis as {
    SpeechRecognition?: ConstructeurReconnaissance;
    webkitSpeechRecognition?: ConstructeurReconnaissance;
  };
  return fenetre.SpeechRecognition ?? fenetre.webkitSpeechRecognition;
}

export function supporteWebSpeech(): boolean {
  return constructeurWebSpeech() !== undefined;
}

export function supporteEnregistrement(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    typeof MediaRecorder !== 'undefined'
  );
}

type Transcripteur = (echantillons: Float32Array) => Promise<string>;

let transcripteurWhisper: Promise<Transcripteur> | undefined;

function chargerWhisper(): Promise<Transcripteur> {
  transcripteurWhisper ??= (async () => {
    const module = (await import(/* @vite-ignore */ URL_BIBLIOTHEQUE_LLM)) as {
      pipeline: (
        tache: string,
        modele: string,
        options: Record<string, unknown>,
      ) => Promise<
        (audio: Float32Array, options: Record<string, unknown>) => Promise<{ text?: unknown }>
      >;
      env?: { useBrowserCache?: boolean; allowLocalModels?: boolean };
    };
    if (module.env) {
      module.env.useBrowserCache = true;
      module.env.allowLocalModels = false;
    }
    const pipeline = await module.pipeline('automatic-speech-recognition', MODELE_WHISPER, {
      device: 'wasm',
      dtype: 'q8',
    });
    return async (echantillons) => {
      const sortie = await pipeline(echantillons, {
        language: 'french',
        task: 'transcribe',
        chunk_length_s: 30,
      });
      return typeof sortie.text === 'string' ? sortie.text : '';
    };
  })();
  // Un échec de chargement ne doit pas condamner les clics suivants.
  transcripteurWhisper.catch(() => {
    transcripteurWhisper = undefined;
  });
  return transcripteurWhisper;
}

async function decoderAudio16k(blob: Blob): Promise<Float32Array> {
  const contexte = new AudioContext({ sampleRate: 16_000 });
  try {
    const tampon = await contexte.decodeAudioData(await blob.arrayBuffer());
    return tampon.getChannelData(0);
  } finally {
    await contexte.close().catch(() => undefined);
  }
}

/**
 * Session micro d'un dialogue : un clic démarre (permission + Whisper en
 * arrière-plan pendant qu'on parle), un second clic arrête et transcrit.
 * Arrêt automatique après 20 s.
 */
export class MicroPersonnage {
  private enregistreur: MediaRecorder | undefined;
  private flux: MediaStream | undefined;
  private morceaux: Blob[] = [];
  private minuteur: ReturnType<typeof setTimeout> | undefined;
  private rappel: RappelMicro | undefined;
  /** Après un échec réel de Whisper, le clic suivant passe par le navigateur. */
  private prefererNavigateur = false;

  get enregistre(): boolean {
    return this.enregistreur?.state === 'recording';
  }

  async basculer(rappel: RappelMicro): Promise<void> {
    this.rappel = rappel;
    if (this.enregistre) {
      this.arreterEnregistrement();
      return;
    }
    if (this.prefererNavigateur || !supporteEnregistrement()) {
      this.ecouterNavigateur(rappel);
      return;
    }
    rappel.onEtat('demande-permission');
    try {
      // Permission micro : demandée ici, au clic, jamais avant.
      this.flux = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      rappel.onEtat('erreur', 'Micro refusé ou indisponible.');
      return;
    }
    // Whisper se charge pendant l'enregistrement (premier clic seulement,
    // ensuite le cache navigateur le sert).
    void chargerWhisper().catch(() => undefined);
    this.morceaux = [];
    this.enregistreur = new MediaRecorder(this.flux);
    this.enregistreur.ondataavailable = (evenement) => {
      if (evenement.data.size > 0) this.morceaux.push(evenement.data);
    };
    this.enregistreur.onstop = () => {
      void this.transcrireEnregistrement();
    };
    this.enregistreur.start();
    rappel.onEtat('enregistrement');
    this.minuteur = setTimeout(() => this.arreterEnregistrement(), DUREE_MAX_ENREGISTREMENT_MS);
  }

  private arreterEnregistrement(): void {
    if (this.minuteur) clearTimeout(this.minuteur);
    this.minuteur = undefined;
    if (this.enregistreur?.state === 'recording') this.enregistreur.stop();
  }

  private async transcrireEnregistrement(): Promise<void> {
    const rappel = this.rappel;
    this.flux?.getTracks().forEach((piste) => piste.stop());
    this.flux = undefined;
    this.enregistreur = undefined;
    if (!rappel) return;
    rappel.onEtat('transcription', `Whisper local (~${TAILLE_WHISPER_MO} Mo au premier usage)…`);
    try {
      const blob = new Blob(this.morceaux, { type: this.morceaux[0]?.type || 'audio/webm' });
      this.morceaux = [];
      if (blob.size === 0) throw new Error('Enregistrement vide');
      const [transcripteur, echantillons] = await Promise.all([
        chargerWhisper(),
        decoderAudio16k(blob),
      ]);
      const texte = nettoyerTranscription(await transcripteur(echantillons));
      if (!texte) throw new Error('Rien compris');
      rappel.onEtat('repos');
      rappel.onTranscription(texte);
    } catch {
      // Échec réel de la voie locale : le prochain clic utilisera la
      // reconnaissance du navigateur, en le signalant.
      this.prefererNavigateur = supporteWebSpeech();
      rappel.onEtat(
        'erreur',
        this.prefererNavigateur
          ? 'Whisper local indisponible. Recliquez : reconnaissance du navigateur (peut passer par un service du navigateur).'
          : 'Transcription locale impossible sur ce navigateur. Écrivez votre question.',
      );
    }
  }

  private ecouterNavigateur(rappel: RappelMicro): void {
    const Constructeur = constructeurWebSpeech();
    if (!Constructeur) {
      rappel.onEtat(
        'erreur',
        'Micro non pris en charge par ce navigateur. Écrivez votre question.',
      );
      return;
    }
    const reconnaissance = new Constructeur();
    reconnaissance.lang = 'fr-FR';
    reconnaissance.interimResults = false;
    reconnaissance.maxAlternatives = 1;
    let abouti = false;
    reconnaissance.onresult = (evenement) => {
      const texte = nettoyerTranscription(evenement.results[0]?.[0]?.transcript ?? '');
      if (texte) {
        abouti = true;
        rappel.onEtat('repos');
        rappel.onTranscription(texte);
      }
    };
    reconnaissance.onerror = (evenement) => {
      rappel.onEtat(
        'erreur',
        evenement.error === 'not-allowed'
          ? 'Micro refusé ou indisponible.'
          : 'Reconnaissance du navigateur interrompue. Réessayez ou écrivez.',
      );
    };
    reconnaissance.onend = () => {
      if (!abouti) rappel.onEtat('repos');
    };
    rappel.onEtat('ecoute-navigateur');
    try {
      reconnaissance.start();
    } catch {
      rappel.onEtat('erreur', 'Reconnaissance du navigateur impossible à démarrer.');
    }
  }

  /** Coupe tout (fermeture du dialogue) sans transcrire. */
  abandonner(): void {
    if (this.minuteur) clearTimeout(this.minuteur);
    this.minuteur = undefined;
    if (this.enregistreur) {
      this.enregistreur.onstop = null;
      if (this.enregistreur.state === 'recording') this.enregistreur.stop();
      this.enregistreur = undefined;
    }
    this.flux?.getTracks().forEach((piste) => piste.stop());
    this.flux = undefined;
    this.rappel = undefined;
  }
}
