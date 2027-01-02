import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AmbienceName, PlayOptions } from '@tssr/audio';
import { CampusInteraction } from './CampusInteraction.tsx';
import { PanneauCommandes } from './PanneauCommandes.tsx';
import { nomDeTouche, type Bindings, type Disposition } from '../state/controls.ts';
import { useSession } from '../state/hooks.ts';
import { VoixPersonnages } from '../state/voix-personnages.ts';
import {
  lireManette,
  manetteConnectee,
  type LectureManette,
} from '../state/manette.ts';
import {
  CAMPUS_SPAWN,
  CAMPUS_SPAWN_YAW,
  CAMPUS_ZONES,
  CampusCameraController,
  buildCampusScene,
  inputFromKeys,
  interactionLaPlusProche,
  npcById,
  NpcRuntime,
  avancerPortes,
  etatsPortesInitiaux,
  segmentBloque,
  zoneAt,
  zoneById,
  zoneEntryPoint,
  zoneViewpoint,
  type CameraMode,
  type InteractiveSpec,
  type PickHit,
  type QualityProfile,
  type RenderStats,
  type Renderer3D,
  type Scene3D,
} from '@tssr/rendering';

interface Campus3DProps {
  profile: QualityProfile;
  reduceMotion: boolean;
  /** Les mesures de rendu ne s affichent qu en mode developpeur. */
  developerMode?: boolean;
  /** Touches configurees par l utilisateur. */
  commandes: Bindings;
  /** Disposition du clavier, pour nommer les touches comme elles sont gravees. */
  disposition?: Disposition;
  /** Presence sauvegardee a restaurer (position, orientation, mode). */
  presenceInitiale?: {
    area: string;
    position: readonly [number, number, number];
    rotationY: number;
    cameraMode: string;
  };
  /** Rapporte la presence reelle pour la sauvegarde (B9). */
  onPresence?: (presence: {
    area: string;
    position: [number, number, number];
    rotationY: number;
    cameraMode: 'first-person' | 'third-person' | 'equipment' | 'tactical' | 'network';
  }) => void;
  /** L aide n est montree qu au premier passage dans les locaux. */
  montrerAide?: boolean;
  onAideVue?: () => void;
  /** Appele quand le visiteur change de piece, pour adapter le lit sonore. */
  onAmbiance?: (ambience: AmbienceName) => void;
  /** Distance relative a la source d ambiance, entre 0 et 1. */
  onProximite?: (proximite: number) => void;
  /** Retour sonore ponctuel : un pas, une porte, un panneau. */
  onSon?: (
    cue:
      | 'pas-moquette'
      | 'pas-dur'
      | 'porte-ouverte'
      | 'baie-ouverte'
      | 'panneau-ouvert'
      | 'panneau-ferme',
    options?: PlayOptions,
  ) => void;
  /** Une parole est en cours : la musique doit s effacer. */
  onParole?: (parole: boolean) => void;
  highlightZoneIds?: readonly string[];
  onEnterZone: (zoneId: string) => void;
}

/*
 * Deux choix, pas quatre.
 *
 * « Troisieme personne » et « Inspection » restent des modes du controleur,
 * declenches par une interaction (cliquer un equipement cadre l element), mais
 * ils ne sont pas des options a peser : proposer quatre cadrages a quelqu un qui
 * cherche seulement a entrer dans une salle est une charge inutile.
 */
const MODES: { mode: CameraMode; label: string; hint: string }[] = [
  { mode: 'first-person', label: 'Sur place', hint: 'à hauteur des yeux, déplacement libre' },
  { mode: 'tactical', label: 'Plan du site', hint: 'vue d’ensemble, plafonds escamotés' },
];

/**
 * Ce qu on entend selon l endroit ou l on se trouve.
 *
 * Le moteur audio existait et fonctionnait, mais le campus ne l appelait pas :
 * on traversait un batiment entierement muet. La correspondance vit ici, dans
 * l application, parce qu elle relie deux domaines qui n ont pas a se connaitre.
 */
const AMBIANCE_SONORE: Record<string, AmbienceName> = {
  accueil: 'hall',
  bureau: 'bureau',
  etude: 'calme',
  detente: 'detente',
  technique: 'technique',
  atelier: 'atelier',
};

/**
 * Ou l on se trouvait la derniere fois.
 *
 * Quitter la 3D pour un ecran puis y revenir renvoyait au hall, quel que soit
 * l endroit ou l on travaillait. Cette memoire vit hors du composant parce
 * qu elle doit survivre a son demontage, et hors de la sauvegarde parce
 * qu elle ne concerne que la session courante.
 */
let dernierePresence:
  | { position: readonly [number, number, number]; yaw: number; pitch: number; mode: CameraMode }
  | undefined;

interface Etiquette {
  id: string;
  label: string;
  x: number;
  y: number;
  targetId?: string;
}

/** Distance au-dela de laquelle une etiquette n aide plus, elle encombre. */
const PORTEE_ETIQUETTE = 18;
/** Ecart minimal entre deux etiquettes, en pixels. */
const ECART_MINIMAL = 34;

/**
 * Etiquettes reellement lisibles.
 *
 * Toutes les ancres du campus etaient projetees a chaque image : au bout du
 * couloir, sept etiquettes se superposaient au centre exact du champ de vision
 * en un amas illisible. On ne garde desormais que les zones proches, et on
 * ecarte celles qui se chevauchent, la plus proche gagnant.
 */
function etiquettesVisibles(
  renderer: Renderer3D,
  scene: Scene3D,
  camera: { position: readonly [number, number, number] },
  canvas: HTMLCanvasElement | null,
  mode: CameraMode,
): Etiquette[] {
  const cadre = canvas?.getBoundingClientRect();
  const largeur = cadre?.width ?? 0;
  const hauteur = cadre?.height ?? 0;
  // Le plan d ensemble sert justement a tout nommer : la portee y est levee.
  const portee = mode === 'tactical' ? Number.POSITIVE_INFINITY : PORTEE_ETIQUETTE;

  const candidats = scene.anchors
    .map((anchor) => {
      const dx = anchor.position[0] - camera.position[0];
      const dz = anchor.position[2] - camera.position[2];
      return {
        anchor,
        point: renderer.project(anchor.position),
        distance: Math.hypot(dx, dz),
      };
    })
    .filter(
      (entree) =>
        entree.point.visible &&
        entree.distance <= portee &&
        /*
         * Occlusion : une etiquette ne se lit pas a travers un mur. Sans ce
         * test, « Datacenter » s affichait plaque sur le mur de l accueil
         * (audit 2026-12-13, G3). En vue plan, tout est nomme.
         */
        (mode === 'tactical' ||
          !segmentBloque(camera.position, entree.anchor.position, scene.colliders, 0.3)) &&
        entree.point.x > (mode === 'tactical' ? 36 : 70) &&
        entree.point.x < largeur - (mode === 'tactical' ? 36 : 70) &&
        entree.point.y > 10 &&
        entree.point.y < hauteur - 10,
    )
    .sort((a, b) => a.distance - b.distance);

  const retenues: Etiquette[] = [];
  for (const candidat of candidats) {
    const x = Math.round(candidat.point.x);
    const y = Math.round(candidat.point.y);
    const chevauche = retenues.some(
      (autre) =>
        Math.abs(autre.x - x) < (mode === 'tactical' ? 92 : 150) &&
        Math.abs(autre.y - y) < ECART_MINIMAL,
    );
    if (chevauche) continue;
    retenues.push({
      id: candidat.anchor.id,
      label: candidat.anchor.label,
      x,
      y,
      ...(candidat.anchor.targetId === undefined ? {} : { targetId: candidat.anchor.targetId }),
    });
  }
  return retenues;
}

/**
 * Campus NEO Systems en trois dimensions.
 *
 * Le moteur graphique est charge paresseusement et n entre jamais dans le
 * paquet initial. En cas d indisponibilite, la liste des zones reste
 * pleinement utilisable : c est l equivalent accessible, pas un lot de consolation.
 */
export function Campus3D({
  profile,
  reduceMotion,
  developerMode = false,
  commandes,
  disposition = 'azerty',
  presenceInitiale,
  onPresence = () => undefined,
  montrerAide = false,
  onAideVue = () => undefined,
  onAmbiance = () => undefined,
  onProximite = () => undefined,
  onSon = () => undefined,
  onParole = () => undefined,
  highlightZoneIds,
  onEnterZone,
}: Campus3DProps): JSX.Element {
  const session = useSession();
  const preferences = session.progress.preferences;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<Renderer3D | undefined>(undefined);
  const controllerRef = useRef<CampusCameraController>(
    (() => {
      const controleur = new CampusCameraController(CAMPUS_SPAWN, CAMPUS_SPAWN_YAW);
      if (dernierePresence) {
        controleur.restore(dernierePresence);
      } else if (
        presenceInitiale &&
        (presenceInitiale.position[0] !== 0 || presenceInitiale.position[2] !== 0)
      ) {
        /* Reprise apres interruption : on revient ou l on etait (B9). */
        controleur.restore({
          position: presenceInitiale.position,
          yaw: presenceInitiale.rotationY,
          pitch: -0.05,
          mode: presenceInitiale.cameraMode === 'tactical' ? 'tactical' : 'first-person',
        });
      }
      return controleur;
    })(),
  );
  const onPresenceRef = useRef(onPresence);
  onPresenceRef.current = onPresence;
  const rapporterPresence = useCallback((controleur: CampusCameraController): void => {
    const etat = controleur.snapshot();
    onPresenceRef.current({
      area: zoneAt(etat.position)?.id ?? 'lobby',
      position: [etat.position[0], etat.position[1], etat.position[2]],
      rotationY: etat.yaw,
      cameraMode:
        etat.mode === 'tactical'
          ? 'tactical'
          : etat.mode === 'inspection'
            ? 'equipment'
            : 'first-person',
    });
  }, []);
  const pressedRef = useRef<Set<string>>(new Set());
  /*
   * Touches memorisees entre deux images : a tres basse cadence (rendu
   * logiciel), un appui court peut commencer et finir entre deux images ;
   * sans memoire, la boucle ne le voyait jamais et le joueur restait sur
   * place (run CI n°67). Une touche relachee avant d avoir ete lue reste
   * donc active jusqu a la prochaine image, puis est relachee.
   */
  const touchesVuesRef = useRef<Set<string>>(new Set());
  /** Touche G : etalonnage cinema actif par defaut. */
  const etalonnageRef = useRef(true);
  const aRelacherRef = useRef<Set<string>>(new Set());
  const rafRef = useRef<number | undefined>(undefined);
  const draggingRef = useRef(false);
  const pointerDownRef = useRef<{ x: number; y: number } | undefined>(undefined);
  const dernierPickRef = useRef(0);

  const [status, setStatus] = useState<'chargement' | 'pret' | 'indisponible'>('chargement');
  // Le premier contact doit etre un lieu, pas un plan.
  const [mode, setMode] = useState<CameraMode>(
    () => dernierePresence?.mode ?? 'first-person',
  );
  const [focused, setFocused] = useState<PickHit | undefined>(undefined);
  const modeRef = useRef<CameraMode>(dernierePresence?.mode ?? 'first-person');
  /** Objet a portee et dans l axe du regard : c est lui que « E » declenche. */
  const [aPortee, setAPortee] = useState<InteractiveSpec | undefined>(undefined);
  const aPorteeRef = useRef<InteractiveSpec | undefined>(undefined);
  const [ouvert, setOuvert] = useState<InteractiveSpec | undefined>(undefined);
  /*
   * Interpellation d approche : la personne vers laquelle on vient de
   * marcher se retourne et lance une phrase, avant tout dialogue. Distincte
   * de l invite de touche, elle ne demande rien et s efface toute seule.
   */
  const [bulleApproche, setBulleApproche] = useState<
    { id: string; nom: string; question: string } | undefined
  >(undefined);
  const bulleApprocheRef = useRef<string | undefined>(undefined);
  const zoneOccupeeRef = useRef<string | undefined>(undefined);
  /*
   * La boucle de rendu ne doit jamais redemarrer parce qu un rappel a change
   * d identite : elle detruirait et recreerait l animation a chaque rendu.
   */
  const onAmbianceRef = useRef(onAmbiance);
  onAmbianceRef.current = onAmbiance;
  const onProximiteRef = useRef(onProximite);
  onProximiteRef.current = onProximite;
  const onSonRef = useRef(onSon);
  onSonRef.current = onSon;
  const onParoleRef = useRef(onParole);
  onParoleRef.current = onParole;
  /** Distance parcourue depuis le dernier pas entendu. */
  const marcheRef = useRef({ distance: 0, position: CAMPUS_SPAWN as readonly number[] });
  /**
   * Compteur de pas : la hauteur tourne sur quatre valeurs pour que deux
   * pas consecutifs ne sonnent jamais identiques.
   */
  const pasCompteurRef = useRef(0);
  /* La vie du campus est simulee ici : positions, etats et animations. */
  const vieRef = useRef<NpcRuntime | undefined>(undefined);
  const commandesRef = useRef(commandes);
  commandesRef.current = commandes;
  const [panneauOuvert, setPanneauOuvert] = useState(false);
  const panneauOuvertRef = useRef(false);
  panneauOuvertRef.current = panneauOuvert;
  /** Manette connectee (Xbox/PlayStation) : invites adaptees quand presente. */
  const [manette, setManette] = useState<LectureManette | undefined>(undefined);
  const manetteFamilleRef = useRef<string | undefined>(undefined);
  const boutonsManetteRef = useRef({ interagir: false, retour: false, carte: false, aide: false });
  const etatsPortesRef = useRef(etatsPortesInitiaux());
  const portesBloqueesRef = useRef<string>('');
  const [aideVisible, setAideVisible] = useState(montrerAide);
  const [zoneOccupee, setZoneOccupee] = useState<string | undefined>(undefined);
  const ouvertRef = useRef(false);
  const ouvertCibleRef = useRef<InteractiveSpec | undefined>(undefined);
  /*
   * Voix audible des personnages (synthese vocale du navigateur).
   * Une seule instance pour le campus monte ; elle ne parle qu apres
   * le premier geste, respecte les reglages son et le bouton couper.
   * La musique reste effacee tant qu un dialogue est ouvert, meme
   * entre deux repliques : seul la fermeture la relache.
   */
  const [voix] = useState(
    () =>
      new VoixPersonnages({
        onParole: (parole) => {
          if (!parole && ouvertRef.current) return;
          onParoleRef.current(parole);
        },
      }),
  );
  const [voixCoupees, setVoixCoupees] = useState(false);
  /** Interpellation affichee mais pas encore prononcee (geste absent, voix coupees...). */
  const interpellationEnAttenteRef = useRef<
    { cle: string; id: string; question: string; distance: number } | undefined
  >(undefined);
  /** Distance joueur-personnage, pour le volume de la voix. */
  const distanceNpc = useCallback((npcId: string): number => {
    const presence = vieRef.current?.presences().find((entree) => entree.id === npcId);
    if (!presence) return 1.8;
    const joueur = controllerRef.current.snapshot().position;
    return Math.hypot(
      presence.position[0] - joueur[0],
      presence.position[2] - joueur[2],
    );
  }, []);
  /** Prononce l interpellation en attente si tout l autorise maintenant. */
  const parlerInterpellationEnAttente = useCallback((): void => {
    const attente = interpellationEnAttenteRef.current;
    // Un dialogue ouvert prime : pas d interpellation par-dessus.
    if (!attente || ouvertRef.current) return;
    const npc = npcById(attente.id);
    if (!npc) {
      interpellationEnAttenteRef.current = undefined;
      return;
    }
    const partie = voix.parler({
      npcId: npc.id,
      voix: npc.voix,
      texte: attente.question,
      distance: attente.distance,
      spontanee: true,
    });
    if (partie) interpellationEnAttenteRef.current = undefined;
  }, [voix]);
  /*
   * Reponse du dialogue libre (lot D) prononcee par le moteur voix du
   * lot C : meme instance que l ouverture, les questions classiques et
   * les interpellations, donc reglages son globaux, bouton couper les
   * voix, volume selon la distance et une seule parole a la fois. La
   * voix de reference est celle de la fiche personnage (npc.voix),
   * pas une seconde synthese propre au dialogue libre.
   */
  const parlerReponseLibre = useCallback(
    (npcId: string, texte: string): void => {
      const npc = npcById(npcId);
      if (!npc) return;
      voix.debloquer();
      voix.parler({
        npcId: npc.id,
        voix: npc.voix,
        texte,
        distance: distanceNpc(npc.id),
      });
    },
    [voix, distanceNpc],
  );
  const fermerOuvert = useCallback(() => {
    // Fermeture du dialogue ou de l outil : la voix se tait tout de suite.
    voix.taire();
    if (ouvertCibleRef.current?.kind === 'npc') {
      vieRef.current?.engager(ouvertCibleRef.current.targetId, false);
    }
    ouvertCibleRef.current = undefined;
    ouvertRef.current = false;
    setOuvert(undefined);
  }, [voix]);
  /** Ouvre l objet a portee : meme geste au clavier (E) et a la manette. */
  const ouvrirAPortee = useCallback((): boolean => {
    if (!aPorteeRef.current || ouvertRef.current) return false;
    voix.debloquer();
    ouvertRef.current = true;
    ouvertCibleRef.current = aPorteeRef.current;
    if (aPorteeRef.current.kind === 'npc') {
      vieRef.current?.engager(aPorteeRef.current.targetId, true);
    }
    setOuvert(aPorteeRef.current);
    onSonRef.current('panneau-ouvert');
    if (aPorteeRef.current.kind === 'npc') onParoleRef.current(true);
    pressedRef.current.clear();
    touchesVuesRef.current.clear();
    aRelacherRef.current.clear();
    return true;
  }, [voix]);
  /*
   * Reglages existants : son actif, volumes general et voix, mouvement
   * reduit. Couper le son dans les reglages fait taire aussitot.
   */
  useEffect(() => {
    voix.configurer({
      audioActive: preferences.audioActive,
      volumeBase: preferences.audio.master * preferences.audio.voice,
      reduireMouvement: reduceMotion,
    });
  }, [
    voix,
    preferences.audioActive,
    preferences.audio.master,
    preferences.audio.voice,
    reduceMotion,
  ]);

  /*
   * Aucun demarrage sans interaction : la voix se debloque au premier
   * clic ou a la premiere touche, et une interpellation deja affichee
   * se prononce alors, si le joueur est toujours la.
   */
  useEffect(() => {
    const geste = (): void => {
      voix.debloquer();
      parlerInterpellationEnAttente();
    };
    window.addEventListener('pointerdown', geste);
    window.addEventListener('keydown', geste);
    return () => {
      window.removeEventListener('pointerdown', geste);
      window.removeEventListener('keydown', geste);
    };
  }, [voix, parlerInterpellationEnAttente]);

  /*
   * Dialogue parle : la replique d ouverture se prononce a l ouverture.
   * Le nettoyage annule la voix a la fermeture et au changement de
   * dialogue ou de personnage ; les reponses aux questions sont
   * prononcees au clic sur la question (voir la scene ci-dessous).
   */
  useEffect(() => {
    if (!ouvert || ouvert.kind !== 'npc') return undefined;
    const npc = npcById(ouvert.targetId);
    if (!npc) return undefined;
    // Le dialogue remplace l interpellation, prononcee ou en attente.
    interpellationEnAttenteRef.current = undefined;
    voix.parler({
      npcId: npc.id,
      voix: npc.voix,
      texte: npc.dialogue.ouverture,
      distance: distanceNpc(npc.id),
    });
    return () => voix.taire();
  }, [ouvert, voix, distanceNpc]);

  // Quitter le campus fait taire et relache la musique.
  useEffect(
    () => () => {
      voix.taire();
      onParoleRef.current(false);
    },
    [voix],
  );

  const [stats, setStats] = useState<RenderStats>({
    fps: 0,
    frameMs: 0,
    drawCalls: 0,
    triangles: 0,
  });
  const [labels, setLabels] = useState<Etiquette[]>([]);

  /*
   * Comparaison par contenu, pas par identite : un nouveau tableau aux memes
   * valeurs ne doit pas reconstruire toute la scene.
   */
  const cleHighlight = highlightZoneIds?.join(',') ?? '';
  const scene: Scene3D = useMemo(
    () =>
      buildCampusScene(
        cleHighlight === '' ? {} : { highlightZoneIds: cleHighlight.split(',') },
      ),
    [cleHighlight],
  );

  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    // Capture locale : la reference peut pointer ailleurs au nettoyage.
    const controleur = controllerRef.current;
    // Plan d ensemble centre sur le batiment entier.
    controleur.setPlan([0.25, 0, 0.5], 41);
    let rendererCree: Renderer3D | undefined;

    void (async () => {
      try {
        // Import dynamique : le moteur reste hors du paquet initial.
        const { ThreeRenderer } = await import('@tssr/rendering/three');
        if (cancelled) return;
        const renderer = new ThreeRenderer(profile, __TSSR_BASE_PATH__);
        rendererCree = renderer;
        await renderer.mount(canvas);
        // Demontage pendant le montage : on libere au lieu de laisser un
        // renderer orphelin avec sa boucle et son contexte WebGL.
        if (cancelled) {
          renderer.dispose();
          return;
        }
        vieRef.current = new NpcRuntime();
        renderer.setCamera(controllerRef.current.current());
        renderer.start();
        rendererRef.current = renderer;
        // Sonde de mesure, utilisee par les verifications d echelle.
        (window as unknown as Record<string, unknown>).__tssrMesurer = (id: string) =>
          renderer.mesurer?.(id);
        /*
         * Sonde de position du joueur, utilisee par les parcours de bout en
         * bout pour piloter en boucle fermee jusqu a un point d approche
         * exact : a tres basse cadence, avancer « a l aveugle » par appuis
         * calibres ratait la fenetre d invite selon le timing de la machine
         * (runs CI n°62 a 70). Lecture seule, aucun effet sur le jeu.
         */
        (window as unknown as Record<string, unknown>).__tssrPositionJoueur = () =>
          controleur.snapshot();
        // La scene est posee par l effet dedie ci-dessous, une seule fois.
        setStatus('pret');
      } catch (error) {
        console.warn('Rendu 3D indisponible :', error);
        if (!cancelled) setStatus('indisponible');
      }
    })();

    return () => {
      cancelled = true;
      dernierePresence = controleur.snapshot();
      rapporterPresence(controleur);
      delete (window as unknown as Record<string, unknown>).__tssrMesurer;
      delete (window as unknown as Record<string, unknown>).__tssrPositionJoueur;
      rendererCree?.dispose();
      if (rendererRef.current === rendererCree) rendererRef.current = undefined;
    };
    // La scene est remplacee par un effet dedie ; le montage n a lieu qu une fois.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || status !== 'pret') return;
    renderer.setScene(scene);
    controllerRef.current.setColliders(scene.colliders);
  }, [scene, status]);

  /* Presence rapportee toutes les 5 s : l autosave la retrouvera (B9). */
  useEffect(() => {
    const minuteur = setInterval(() => rapporterPresence(controllerRef.current), 5000);
    return () => clearInterval(minuteur);
  }, [rapporterPresence]);

  useEffect(() => {
    rendererRef.current?.setQuality(profile);
  }, [profile]);

  // Un outil ouvert (poste Linux surtout) prend le processeur : le campus
  // derriere lui cesse de dessiner jusqu a la fermeture.
  useEffect(() => {
    rendererRef.current?.setPause?.(ouvert !== undefined);
  }, [ouvert, status]);

  // Boucle d entree : deplacement, projection des etiquettes, statistiques.
  useEffect(() => {
    if (status !== 'pret') return undefined;
    let last = performance.now();
    // Etiquettes et statistiques a cadence reduite : les mettre a jour a
    // chaque image force un rendu React par image et sature le fil principal.
    let dernieresEtiquettes = 0;
    let dernieresStats = 0;
    const loop = (now: number): void => {
      const renderer = rendererRef.current;
      /*
       * Manette Xbox/PlayStation (mapping standard) : sticks et boutons
       * fusionnes avec le clavier, actions sur front montant seulement.
       * Le retour ferme aussi un outil ouvert, comme Echap.
       */
      const brute = manetteConnectee();
      const lecture = brute === undefined ? undefined : lireManette(brute);
      if ((lecture?.famille ?? undefined) !== manetteFamilleRef.current) {
        manetteFamilleRef.current = lecture?.famille;
        setManette(lecture);
      }
      if (lecture !== undefined) {
        const avant = boutonsManetteRef.current;
        if (
          (lecture.interagir && !avant.interagir) ||
          (lecture.retour && !avant.retour) ||
          (lecture.carte && !avant.carte) ||
          (lecture.aide && !avant.aide)
        ) {
          voix.debloquer();
          parlerInterpellationEnAttente();
        }
        const front = (cle: keyof typeof avant): boolean =>
          lecture[cle] && !avant[cle];
        if (front('retour')) {
          if (ouvertRef.current) {
            fermerOuvert();
            onSonRef.current('panneau-ferme');
            onParoleRef.current(false);
          } else if (panneauOuvertRef.current) {
            setPanneauOuvert(false);
          } else if (modeRef.current === 'tactical') {
            controllerRef.current.setMode('first-person');
            modeRef.current = 'first-person';
            setMode('first-person');
          }
        }
        if (!ouvertRef.current && front('interagir')) ouvrirAPortee();
        if (!ouvertRef.current && front('carte')) {
          const suivant = modeRef.current === 'tactical' ? 'first-person' : 'tactical';
          controllerRef.current.setMode(suivant);
          modeRef.current = suivant;
          setMode(suivant);
        }
        if (!ouvertRef.current && front('aide')) {
          setPanneauOuvert((ouvert) => !ouvert);
        }
        boutonsManetteRef.current = {
          interagir: lecture.interagir,
          retour: lecture.retour,
          carte: lecture.carte,
          aide: lecture.aide,
        };
      }
      if (renderer && !ouvertRef.current) {
        const clavier = inputFromKeys(pressedRef.current, commandesRef.current);
        const borner = (valeur: number): number => Math.max(-1, Math.min(1, valeur));
        const input =
          lecture === undefined
            ? clavier
            : {
                forward: borner(clavier.forward + lecture.input.forward),
                strafe: borner(clavier.strafe + lecture.input.strafe),
                turn: borner(clavier.turn + lecture.input.turn),
                look: borner(clavier.look + lecture.input.look),
                yaw: clavier.yaw,
                pitch: clavier.pitch,
                run: clavier.run || lecture.input.run,
                jump: Boolean(clavier.jump || lecture.input.jump),
                crouch: Boolean(clavier.crouch || lecture.input.crouch),
              };
        for (const code of pressedRef.current) touchesVuesRef.current.add(code);
        for (const code of aRelacherRef.current) {
          pressedRef.current.delete(code);
          touchesVuesRef.current.delete(code);
        }
        aRelacherRef.current.clear();
        const camera = controllerRef.current.update(input, now - last);
        renderer.setCamera(reduceMotion ? { ...camera, transitionMs: 0 } : camera);

        if (now - dernieresEtiquettes >= 100) {
          dernieresEtiquettes = now;
          setLabels(
            etiquettesVisibles(renderer, scene, camera, canvasRef.current, modeRef.current),
          );
        }

        /*
         * Les personnages avancent sur leur trajet. Leur position est calculee
         * ici puis transmise au moteur : la scene decrit ou ils sont, elle ne
         * decide pas de leurs pas.
         */
        const vie = vieRef.current;
        const positionsCourantes = new Map<string, readonly [number, number, number]>();
        if (vie) {
          /*
           * La position du joueur n est transmise qu en vue sur place : en
           * plan d ensemble, personne ne doit se retourner vers une camera
           * qui survole le batiment.
           */
          vie.avancer(
            (now - last) / 1000,
            modeRef.current === 'first-person' ? camera.position : undefined,
          );
          let bulle: { id: string; nom: string; question: string } | undefined;
          let bulleDistance = 0;
          for (const presence of vie.presences()) {
            positionsCourantes.set(presence.id, presence.position);
            renderer.deplacerModele?.(
              presence.id,
              presence.position,
              presence.orientation,
              presence.animation,
              presence.tache,
            );
            if (presence.siege !== undefined) {
              // Le siege pivote/recule avec la personne ; la primitive de
              // repli suit aussi, au cas ou le modele n est pas charge.
              renderer.deplacerModele?.(
                presence.siege.id,
                presence.siege.position,
                presence.siege.orientation,
              );
              renderer.applyPatches([
                { id: presence.siege.id, position: presence.siege.position },
              ]);
            }
            if (presence.questionApproche !== undefined) {
              bulle = {
                id: presence.id,
                nom: presence.nom,
                question: presence.questionApproche,
              };
              bulleDistance = Math.hypot(
                presence.position[0] - camera.position[0],
                presence.position[2] - camera.position[2],
              );
            }
          }
          const cleBulle = bulle === undefined ? undefined : `${bulle.id}:${bulle.question}`;
          if (cleBulle !== bulleApprocheRef.current) {
            bulleApprocheRef.current = cleBulle;
            setBulleApproche(bulle);
            if (bulle === undefined) {
              // Le joueur s est eloigne : l interpellation se tait.
              interpellationEnAttenteRef.current = undefined;
              if (voix.enCours?.spontanee === true) voix.taire();
            } else {
              interpellationEnAttenteRef.current = {
                cle: cleBulle as string,
                id: bulle.id,
                question: bulle.question,
                distance: bulleDistance,
              };
              parlerInterpellationEnAttente();
            }
          } else if (interpellationEnAttenteRef.current !== undefined) {
            // Pas encore prononcee (premier geste absent...) : la
            // distance suit le joueur pour le volume a venir.
            interpellationEnAttenteRef.current.distance = bulleDistance;
          }
        }

        /*
         * Portes automatiques : capteur pour le joueur (vue sur place) et
         * pour chaque personnage. L embrasure reste bloquante tant que
         * l ouverture est insuffisante.
         */
        {
          const acteurs: [number, number, number][] = [...positionsCourantes.values()].map(
            (position) => [...position] as [number, number, number],
          );
          if (modeRef.current === 'first-person') acteurs.push([...camera.position]);
          const portes = avancerPortes(etatsPortesRef.current, acteurs, (now - last) / 1000);
          if (portes.patches.length > 0) renderer.applyPatches(portes.patches);
          const cleBloquees = portes.bloquees.map((porte) => porte.zoneId).join(',');
          if (cleBloquees !== portesBloqueesRef.current) {
            portesBloqueesRef.current = cleBloquees;
            controllerRef.current.setColliders([
              ...scene.colliders,
              ...portes.bloquees.map((porte) => porte.collider),
            ]);
          }
        }

        /*
         * Approche : on ne propose un objet que si le joueur est pres et le
         * regarde, a sa position courante et sans mur entre les deux.
         */
        const cible =
          modeRef.current === 'first-person'
            ? interactionLaPlusProche(
                scene.nodes,
                camera.position,
                [
                  camera.target[0] - camera.position[0],
                  0,
                  camera.target[2] - camera.position[2],
                ],
                2.6,
                { positionsCourantes, colliders: scene.colliders, cibleActuelle: aPorteeRef.current },
              )
            : undefined;
        if (cible?.interactive?.targetId !== aPorteeRef.current?.targetId ||
            cible?.interactive?.kind !== aPorteeRef.current?.kind) {
          aPorteeRef.current = cible?.interactive;
          setAPortee(cible?.interactive);
        }

        /*
         * Les pas suivent le deplacement reel, pas une cadence fixe : on
         * declenche un son tous les soixante-dix centimetres parcourus, ce qui
         * accelere naturellement quand on court.
         */
        const marche = marcheRef.current;
        const pas = Math.hypot(
          camera.position[0] - (marche.position[0] ?? 0),
          camera.position[2] - (marche.position[2] ?? 0),
        );
        marche.position = camera.position;
        if (pas < 0.5) marche.distance += pas;
        if (marche.distance > 0.7) {
          marche.distance = 0;
          const zonePas = zoneAt(camera.position);
          // Sols durs : carrelage du hall, dalle technique, sol d atelier et
          // parquet de la salle d etude. La moquette et la dalle textile des
          // bureaux gardent le pas sourd.
          const dur =
            zonePas?.ambiance === 'technique' ||
            zonePas?.ambiance === 'atelier' ||
            zonePas?.ambiance === 'accueil' ||
            zonePas?.ambiance === 'etude';
          pasCompteurRef.current = (pasCompteurRef.current + 1) % 4;
          onSonRef.current(dur ? 'pas-dur' : 'pas-moquette', {
            pitch: 0.94 + pasCompteurRef.current * 0.04,
          });
        }

        /*
         * Proximite de la source d ambiance. Le bruit des ventilateurs ne
         * s entendait pas differemment a un metre d une baie et a quinze
         * metres de la salle machine.
         */
        const technique = CAMPUS_ZONES.filter(
          (zone) => zone.ambiance === 'technique',
        );
        const distanceMin = Math.min(
          ...technique.map((zone) =>
            Math.hypot(
              camera.position[0] - zone.center[0],
              camera.position[2] - zone.center[2],
            ),
          ),
        );
        onProximiteRef.current(
          zoneAt(camera.position)?.ambiance === 'technique'
            ? 1
            : Math.max(0, 1 - distanceMin / 18),
        );

        // Le lieu ou l on se trouve decide de ce qu on entend.
        const zoneCourante = zoneAt(camera.position);
        if (zoneCourante?.id !== zoneOccupeeRef.current) {
          zoneOccupeeRef.current = zoneCourante?.id;
          setZoneOccupee(zoneCourante?.name);
          onAmbianceRef.current(
            zoneCourante === undefined
              ? 'neutre'
              : (AMBIANCE_SONORE[zoneCourante.ambiance] ?? 'neutre'),
          );
        }
        if (now - dernieresStats >= 500) {
          dernieresStats = now;
          setStats(renderer.stats());
        }
      }
      last = now;
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current !== undefined) cancelAnimationFrame(rafRef.current);
    };
  }, [
    status,
    scene,
    reduceMotion,
    fermerOuvert,
    ouvrirAPortee,
    voix,
    parlerInterpellationEnAttente,
  ]);

  useEffect(() => {
    const onDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      const dansUnChamp =
        target !== null && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

      /*
       * Echap ferme toujours l outil ouvert, meme si le curseur se trouve dans
       * le terminal. Sans cette exception, quiconque avait tape une commande
       * restait enferme dans le panneau : la touche etait avalee par le champ,
       * et plus aucune commande du campus ne repondait.
       */
      if (ouvertRef.current) {
        if (event.key === 'Escape') {
          fermerOuvert();
          onSonRef.current('panneau-ferme');
          onParoleRef.current(false);
        }
        return;
      }
      if (dansUnChamp) return;
      if (event.code === commandesRef.current.commandes) {
        event.preventDefault();
        setPanneauOuvert((ouvert) => !ouvert);
        return;
      }
      if (event.code === commandesRef.current.carte && !event.repeat) {
        event.preventDefault();
        const suivant = modeRef.current === 'tactical' ? 'first-person' : 'tactical';
        controllerRef.current.setMode(suivant);
        modeRef.current = suivant;
        setMode(suivant);
        return;
      }
      if (event.code === commandesRef.current.interagir && aPorteeRef.current) {
        event.preventDefault();
        ouvrirAPortee();
        return;
      }
      if (event.code === 'KeyG' && !event.repeat) {
        const actif = !etalonnageRef.current;
        etalonnageRef.current = actif;
        rendererRef.current?.setEtalonnage?.(actif);
        return;
      }
      aRelacherRef.current.delete(event.code);
      if (!event.repeat) touchesVuesRef.current.delete(event.code);
      pressedRef.current.add(event.code);
      // Toute touche liee a une action est avalee : Espace ne fait pas
      // defiler la page, les fleches non plus, quelle que soit la touche
      // choisie par remappage.
      if (Object.values(commandesRef.current).includes(event.code)) {
        event.preventDefault();
      }
    };
    const onUp = (event: KeyboardEvent): void => {
      if (touchesVuesRef.current.has(event.code)) {
        pressedRef.current.delete(event.code);
        touchesVuesRef.current.delete(event.code);
      } else if (pressedRef.current.has(event.code)) {
        // Pas encore lue par une image : elle le sera a la prochaine.
        aRelacherRef.current.add(event.code);
      }
    };
    const onBlur = (): void => pressedRef.current.clear(); touchesVuesRef.current.clear(); aRelacherRef.current.clear();
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [fermerOuvert, ouvrirAPortee]);

  useEffect(() => {
    const onResize = (): void => rendererRef.current?.resize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const changeMode = useCallback((next: CameraMode) => {
    controllerRef.current.setMode(next);
    modeRef.current = next;
    setMode(next);
  }, []);

  /*
   * En vue tactique, les plafonds sont escamotes : sans cela le plan d ensemble
   * ne montrerait que des toitures. C est une consequence du mode de camera,
   * pas un artifice visuel.
   */
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || status !== 'pret') return;
    const ceilings = scene.nodes
      .filter((node) => node.id.endsWith('-ceiling') || node.planMasque === true)
      .map((node) => ({ id: node.id, visible: mode !== 'tactical' }));
    renderer.applyPatches(ceilings);
  }, [mode, scene, status]);

  const enterZone = useCallback(
    (zoneId: string) => {
      const zone = zoneById(zoneId);
      if (!zone) return;
      onEnterZone(zoneId);
    },
    [onEnterZone],
  );

  /*
   * Se rendre sur place, plutot que d ouvrir l ecran correspondant.
   * Les deux restent proposes : l immersion ne doit pas couter l acces rapide.
   */
  const seRendreDans = useCallback(
    (zoneId: string) => {
      const zone = zoneById(zoneId);
      if (!zone) return;
      const entree = zoneEntryPoint(zone);
      controllerRef.current.teleport(entree.position, entree.yaw);
      controllerRef.current.setMode('first-person');
      modeRef.current = 'first-person';
      setMode('first-person');
    },
    [],
  );

  return (
    <div className="campus3d">
      <div
        className="campus3d__stage"
        onClickCapture={(event) => {
          /*
           * Reponse parlee : le dialogue garde ses questions posees,
           * on capte ici le clic sur une question et on prononce la
           * reponse correspondante, lue dans la meme fiche personnage.
           */
          if (!ouvert || ouvert.kind !== 'npc') return;
          const bouton = (event.target as HTMLElement).closest('button');
          const npc = npcById(ouvert.targetId);
          const echange = npc?.dialogue.questions.find(
            (entree) => entree.question === bouton?.textContent?.trim(),
          );
          if (!npc || !echange) return;
          voix.debloquer();
          voix.parler({
            npcId: npc.id,
            voix: npc.voix,
            texte: echange.reponse,
            distance: distanceNpc(npc.id),
          });
        }}
      >
        <canvas
          ref={canvasRef}
          className="campus3d__canvas"
          aria-label="Campus NEO Systems en trois dimensions. La liste des zones ci-dessous offre le meme acces au clavier."
          role="img"
          tabIndex={-1}
          onPointerDown={(event) => {
            draggingRef.current = true;
            pointerDownRef.current = { x: event.clientX, y: event.clientY };
            try { (event.target as HTMLCanvasElement).setPointerCapture(event.pointerId); } catch { /* pointeur deja relache */ }
          }}
          onPointerUp={(event) => {
            draggingRef.current = false;
            try { (event.target as HTMLCanvasElement).releasePointerCapture(event.pointerId); } catch { /* pointeur deja relache */ }
          }}
          onPointerMove={(event) => {
            const renderer = rendererRef.current;
            if (!renderer) return;
            if (draggingRef.current) {
              controllerRef.current.update(
                {
                  forward: 0,
                  strafe: 0,
                  turn: 0,
                  look: 0,
                  yaw: -event.movementX * 0.0035,
                  pitch: -event.movementY * 0.0025,
                  run: false,
                },
                16,
              );
              return;
            }
            // Pick limite a ~20/s et sans re-rendu si la cible ne change pas.
            const maintenant = performance.now();
            if (maintenant - dernierPickRef.current < 50) return;
            dernierPickRef.current = maintenant;
            const hit = renderer.pick(event.clientX, event.clientY);
            setFocused((precedent) =>
              precedent?.nodeId === hit?.nodeId ? precedent : hit,
            );
          }}
          onClick={(event) => {
            // Un drag de camera suivi d un relachement n est pas un clic.
            const depart = pointerDownRef.current;
            if (
              depart &&
              Math.hypot(event.clientX - depart.x, event.clientY - depart.y) > 6
            ) {
              return;
            }
            const hit = rendererRef.current?.pick(event.clientX, event.clientY);
            if (!hit?.interactive) return;
            const { kind, targetId } = hit.interactive;
            if (kind === 'door') {
              onSonRef.current('porte-ouverte');
              enterZone(targetId);
              return;
            }
            /*
             * Cliquer un ecran, une baie ou une personne ouvre directement
             * l outil sur place, comme la touche d interaction a portee :
             * le poste de Camille s ouvre sur le compte de Camille.
             */
            if (kind === 'workstation' || kind === 'rack' || kind === 'npc') {
              // Une baie a sa propre voix : un cliquetis mecanique, pas un panneau.
              voix.debloquer();
              ouvertRef.current = true;
              ouvertCibleRef.current = hit.interactive;
              if (kind === 'npc') vieRef.current?.engager(targetId, true);
              setOuvert(hit.interactive);
              onSonRef.current(kind === 'rack' ? 'baie-ouverte' : 'panneau-ouvert');
              if (kind === 'npc') onParoleRef.current(true);
              pressedRef.current.clear(); touchesVuesRef.current.clear(); aRelacherRef.current.clear();
              return;
            }
            const zone = zoneById(targetId);
            if (zone) {
              controllerRef.current.inspect(zoneViewpoint(zone));
              modeRef.current = 'inspection';
              setMode('inspection');
            }
          }}
        />

        {status === 'chargement' ? (
          <div className="campus3d__veil" role="status">
            Chargement du moteur de rendu...
          </div>
        ) : null}
        {status === 'indisponible' ? (
          <div className="campus3d__veil" role="status">
            Le rendu 3D n est pas disponible sur cet appareil. Utilisez la liste des zones
            ci-dessous : elle donne acces exactement aux memes ecrans.
          </div>
        ) : null}

        {status === 'pret' ? (
          <>
            <div className="campus3d__labels" aria-hidden="true">
              {labels.map((label) => (
                <span
                  key={label.id}
                  className="campus3d__label"
                  style={{ transform: `translate(${label.x}px, ${label.y}px)` }}
                >
                  {label.label}
                </span>
              ))}
            </div>

            {bulleApproche && !ouvert ? (
              <div
                className="campus3d__focus"
                role="status"
                style={{
                  bottom: 126,
                  borderRadius: 16,
                  maxWidth: 'min(540px, 92%)',
                  textAlign: 'left',
                  lineHeight: 1.45,
                }}
              >
                <strong>{bulleApproche.nom}</strong>
                <span> — {bulleApproche.question}</span>
              </div>
            ) : null}

            {aPortee && !ouvert ? (
              <div className="campus3d__invite" role="status">
                <kbd>
                  {manette === undefined
                    ? nomDeTouche(commandes.interagir, disposition)
                    : manette.libelles.interagir}
                </kbd>
                <span>
                  {aPortee.verbe ?? 'Utiliser'} — {aPortee.label}
                </span>
              </div>
            ) : focused?.interactive ? (
              <div className="campus3d__focus" role="status">
                <strong>{focused.interactive.label}</strong>
                {focused.interactive.description !== undefined ? (
                  <span className="neo-muted"> — {focused.interactive.description}</span>
                ) : null}
              </div>
            ) : null}

            {ouvert ? (
              <CampusInteraction
                interaction={ouvert}
                onReponseLibre={parlerReponseLibre}
                onFermer={() => {
                  fermerOuvert();
                  onSonRef.current('panneau-ferme');
                  onParoleRef.current(false);
                }}
              />
            ) : null}

            <div className="campus3d__hud">
              <div className="tabs" role="tablist" aria-label="Mode de camera">
                {MODES.map((entry) => (
                  <button
                    key={entry.mode}
                    type="button"
                    role="tab"
                    aria-selected={mode === entry.mode}
                    title={entry.hint}
                    onClick={() => changeMode(entry.mode)}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>
              {/*
                * Ou l on se trouve, en toutes lettres. C est le repere qui
                * manquait : le campus ne se lisait qu a travers des etiquettes
                * flottantes qui se chevauchaient au loin.
                */}
              <span className="campus3d__lieu">
                {zoneOccupee ?? 'Couloir de distribution'}
              </span>
              <button
                type="button"
                className="neo-btn neo-btn--sm"
                aria-pressed={voixCoupees}
                disabled={!voix.disponible}
                title={
                  voix.disponible
                    ? 'Couper uniquement les voix des personnages'
                    : 'Voix des personnages non disponible sur ce navigateur'
                }
                onClick={() => {
                  voix.debloquer();
                  const coupe = !voixCoupees;
                  setVoixCoupees(coupe);
                  voix.couper(coupe);
                  if (!coupe) parlerInterpellationEnAttente();
                }}
              >
                {voixCoupees ? 'Réactiver les voix' : 'Couper les voix'}
              </button>
              {developerMode ? (
                <span className="neo-dim campus3d__stats">
                  {stats.fps} img/s · {stats.drawCalls} appels ·{' '}
                  {Math.round(stats.triangles / 1000)}k triangles
                </span>
              ) : null}
            </div>

            {/* Le rappel des commandes s efface des qu un outil occupe la place. */}
            {/* Le bouton s efface des qu un outil occupe la place : il flottait
                par-dessus et interceptait les clics destines au terminal. */}
            {ouvert ? null : (
              <button
                type="button"
                className="campus3d__commandes"
                onClick={() => setPanneauOuvert(true)}
                title="Voir et modifier les commandes"
              >
                ? Commandes
              </button>
            )}

            {/* L aide s efface quand un outil est ouvert : elle flottait
                par-dessus le poste et interceptait les clics destines au
                terminal (run CI n°69, fenetre etroite). */}
            {aideVisible && !ouvert ? (
              <div className="campus3d__tutoriel" role="status">
                <strong>Vous êtes dans les locaux</strong>
                <dl>
                  <div>
                    <dt>
                      {nomDeTouche(commandes.avancer, disposition)}{' '}
                      {nomDeTouche(commandes.gauche, disposition)}{' '}
                      {nomDeTouche(commandes.reculer, disposition)}{' '}
                      {nomDeTouche(commandes.droite, disposition)}
                    </dt>
                    <dd>se déplacer</dd>
                  </div>
                  <div>
                    <dt>Flèches ou souris</dt>
                    <dd>regarder autour</dd>
                  </div>
                  <div>
                    <dt>{nomDeTouche(commandes.interagir, disposition)}</dt>
                    <dd>utiliser ce qu’on a devant soi</dd>
                  </div>
                  <div>
                    <dt>{nomDeTouche(commandes.courir, disposition)}</dt>
                    <dd>marcher plus vite</dd>
                  </div>
                  <div>
                    <dt>
                      {nomDeTouche(commandes.sauter, disposition)} /{' '}
                      {nomDeTouche(commandes.accroupi, disposition)}
                    </dt>
                    <dd>sauter / s’accroupir</dd>
                  </div>
                  <div>
                    <dt>
                      {nomDeTouche(commandes.carte, disposition)} /{' '}
                      {nomDeTouche(commandes.commandes, disposition)}
                    </dt>
                    <dd>plan du site / aide</dd>
                  </div>
                  {manette === undefined ? null : (
                    <div>
                      <dt>
                        {manette.libelles.interagir} / {manette.libelles.retour} /{' '}
                        {manette.libelles.carte}
                      </dt>
                      <dd>manette : utiliser / retour / plan</dd>
                    </div>
                  )}
                  <div>
                    <dt>Échap</dt>
                    <dd>fermer</dd>
                  </div>
                </dl>
                <button
                  type="button"
                  className="neo-btn neo-btn--sm"
                  onClick={() => {
                    setAideVisible(false);
                    onAideVue();
                  }}
                >
                  J’ai compris
                </button>
              </div>
            ) : null}

            {ouvert || aideVisible ? null : (
              <p className="campus3d__help neo-dim">
                {nomDeTouche(commandes.avancer, disposition)}{' '}
                {nomDeTouche(commandes.gauche, disposition)}{' '}
                {nomDeTouche(commandes.reculer, disposition)}{' '}
                {nomDeTouche(commandes.droite, disposition)} pour se déplacer, flèches ou souris
                pour regarder, {nomDeTouche(commandes.courir, disposition)} pour marcher plus
                vite, {nomDeTouche(commandes.interagir, disposition)} pour utiliser ce qu’on a
                devant soi, {nomDeTouche(commandes.carte, disposition)} pour le plan,{' '}
                {nomDeTouche(commandes.commandes, disposition)} pour l’aide.
                {manette === undefined
                  ? ' Manette Xbox/PlayStation acceptée.'
                  : ` Manette connectée : ${manette.libelles.interagir} utiliser, ${manette.libelles.retour} retour.`}
              </p>
            )}
          </>
        ) : null}
      </div>

      {/*
       * Panneau d orientation. C est a la fois le reperage du visiteur et
       * l equivalent accessible de la vue : toujours dans le document, toujours
       * atteignable au clavier, jamais reduit a un lot de consolation.
       */}
      <nav className="campus3d__wayfinding" aria-label="Zones du campus">
        <h2 className="campus3d__wayfinding-titre">Où aller</h2>
        <p className="campus3d__wayfinding-aide neo-dim">
          Choisir une zone ouvre son écran. « S’y rendre » vous dépose sur place, dans le campus.
        </p>
        <ul className="campus3d__zones">
          {CAMPUS_ZONES.map((zone) => (
            <li key={zone.id} className="campus3d__zone-entree">
              <button
                type="button"
                className="campus3d__zone"
                onClick={() => enterZone(zone.id)}
                onFocus={() => {
                  controllerRef.current.inspect(zoneViewpoint(zone));
                  modeRef.current = 'inspection';
                  setMode('inspection');
                }}
              >
                <span
                  className="campus3d__chip"
                  style={{
                    background: `rgb(${zone.accent.map((c) => Math.round(c * 255)).join(',')})`,
                  }}
                  aria-hidden="true"
                />
                <span className="campus3d__zone-texte">
                  <strong>{zone.name}</strong>
                  <span className="neo-muted">{zone.purpose}</span>
                </span>
              </button>
              <button
                type="button"
                className="campus3d__aller"
                onClick={() => seRendreDans(zone.id)}
              >
                S’y rendre
                <span className="neo-visually-hidden"> dans la zone {zone.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {panneauOuvert ? <PanneauCommandes onFermer={() => setPanneauOuvert(false)} /> : null}
    </div>
  );
}
