/**
 * Registre des modeles tridimensionnels.
 *
 * Chaque entree declare **ce que l objet est**, pas comment il a ete modelise :
 * sa hauteur reelle en metres, la facon dont il se pose, et d ou il vient. Le
 * chargeur s en sert pour normaliser des modeles issus de sources differentes,
 * qui n ont ni la meme echelle ni la meme convention d origine.
 *
 * Aucun asset n entre ici sans licence explicite. La liste alimente aussi
 * `THIRD_PARTY_NOTICES.md` et la verification automatique des fichiers.
 */

export type AssetCategory = 'furniture' | 'props' | 'characters' | 'hardware' | 'environment';

/** Comment l objet se pose une fois charge. */
export type AssetAnchor =
  /** Pose au sol : la base du modele touche le plan de reference. */
  | 'sol'
  /** Suspendu : le sommet du modele touche le plan de reference. */
  | 'plafond'
  /** Centre : ni haut ni bas ne sont privilegies. */
  | 'centre';

export interface AssetLicense {
  /** Identifiant SPDX quand il existe, ou nom explicite. */
  id: string;
  auteur: string;
  source: string;
  /** Modification apportee au fichier d origine, le cas echeant. */
  modification?: string;
}

export interface AssetSpec {
  id: string;
  category: AssetCategory;
  /** Chemin relatif a `assets/3d/`. */
  fichier: string;
  /**
   * Hauteur reelle voulue, en metres.
   *
   * C est elle qui donne l echelle, jamais celle du fichier : deux
   * bibliotheques differentes n ont aucune raison d employer la meme unite.
   */
  hauteur: number;
  ancrage: AssetAnchor;
  /**
   * Hauteur du modele dans ses propres unites, quand la mesure automatique se
   * trompe. C est le cas des personnages : leur pose de repos ecarte les bras,
   * ce qui gonfle la boite englobante et rapetisse tout le corps.
   */
  hauteurSource?: number;
  licence: AssetLicense;
  /** Noms d animation attendus, pour les modeles animes. */
  animations?: readonly string[];
  /** Correction d orientation propre au fichier (sens de face du modele). */
  yaw?: number;
}

const KENNEY_MOBILIER: AssetLicense = {
  id: 'CC0-1.0',
  auteur: 'Kenney',
  source: 'https://kenney.nl/assets/furniture-kit',
};

/*
 * Objets realistes recuperes le 2026-12-13 (audit 3D) : Poly Haven en CC0
 * (PBR, accueil/couloir/exterieur) et Poly Pizza en CC-BY 3.0 ou CC0 (tech :
 * bureaux, datacenter, commandement). Chaque entree nomme son auteur et sa
 * page source ; les credits CC-BY sont aussi dans THIRD_PARTY_NOTICES.md et
 * dans le champ copyright de chaque GLB. Echelles corrigees vers les
 * dimensions reelles avant integration, textures reduites (512 ou 256 px)
 * pour le web.
 */
function polyHaven(auteur: string, page: string): AssetLicense {
  return {
    id: 'CC0-1.0',
    auteur,
    source: `https://polyhaven.com/a/${page}`,
    modification: 'Echelle corrigee en metres reels, textures reduites pour le web',
  };
}

function polyPizza(auteur: string, page: string, cc0 = false): AssetLicense {
  return {
    id: cc0 ? 'CC0-1.0' : 'CC-BY-3.0',
    auteur,
    source: `https://poly.pizza/m/${page}`,
    modification: 'Echelle corrigee en metres reels, textures reduites pour le web',
  };
}

/*
 * Personnages Microsoft Rocketbox, © 2020 Microsoft, licence MIT.
 * Chaque personnage est un modele distinct de la collection (aucun doublon) ;
 * le modele d origine de chacun est nomme dans son entree ci-dessous.
 */
const ROCKETBOX_PERSONNAGES: AssetLicense = {
  id: 'MIT',
  auteur: 'Microsoft',
  source: 'https://github.com/microsoft/Microsoft-Rocketbox',
  modification:
    'Retargeting des animations Rocketbox, expressions faciales reduites a 31 morphs, ' +
    'clip assis tenu extrait de la sequence s asseoir/se lever et recentre sur la chaise, ' +
    'textures reduites a 512 px et optimisation du poids pour le web',
};

const ANIMATIONS_PERSONNAGE = ['idle', 'walk', 'sit', 'emote-yes', 'talk'] as const;

function mobilier(
  id: string,
  fichier: string,
  hauteur: number,
  ancrage: AssetAnchor = 'sol',
): AssetSpec {
  return { id, category: 'furniture', fichier: `furniture/${fichier}`, hauteur, ancrage, licence: KENNEY_MOBILIER };
}

/** Objet realiste recupere : licence et source propres a chaque modele. */
function realiste(
  id: string,
  fichier: string,
  hauteur: number,
  licence: AssetLicense,
  category: AssetCategory = 'furniture',
  ancrage: AssetAnchor = 'sol',
): AssetSpec {
  return { id, category, fichier: `furniture/${fichier}`, hauteur, ancrage, licence };
}

/*
 * Hauteurs mesurees sur les fichiers livres (boite englobante en pose de
 * repos, verifiee par le chargeur) : chaque personnage garde sa taille
 * reelle plutot qu une taille unique, les femmes autour de 1,73 m et les
 * hommes autour de 1,80 m. hauteurSource vaut la meme mesure, donc
 * l echelle appliquee au chargement reste a 1.
 */
function personnage(
  id: string,
  fichier: string,
  hauteur: number,
  hauteurSource: number,
  modele: string,
): AssetSpec {
  return {
    id,
    category: 'characters',
    fichier: `characters/${fichier}`,
    hauteur,
    ancrage: 'sol',
    hauteurSource,
    licence: { ...ROCKETBOX_PERSONNAGES, modification: `${modele} ; ${ROCKETBOX_PERSONNAGES.modification}` },
    animations: ANIMATIONS_PERSONNAGE,
  };
}

export const ASSETS: readonly AssetSpec[] = [
  // ------------------------------------------- postes de travail (tech)
  realiste('bureau', 'bureau-metal.gltf', 0.788, polyHaven('Ulan Cabanilla', 'metal_office_desk')),
  realiste('siege-bureau', 'chaise-bureau.gltf', 1.15, polyPizza('CMHT Oculus', 'dCEsSsJJ1Md')),
  realiste('ecran', 'ecran.gltf', 0.416, polyPizza('Zsky', 'Qyw8JFtZF0'), 'props'),
  realiste('clavier', 'clavier.gltf', 0.017, polyPizza('Poly by Google', '3oFfQCSsUmQ'), 'props'),
  realiste('souris', 'souris.gltf', 0.038, polyPizza('Poly by Google', '6ikB7PIRVyd'), 'props'),
  realiste('portable', 'laptop-moderne.gltf', 0.2, polyPizza('Poly by Google', 'fEYeMIiRNHM'), 'props'),
  realiste('lampe-bureau', 'lampe-bureau.gltf', 0.893, polyHaven('Yann Kervran, Kuutti Siitonen', 'desk_lamp_arm_01'), 'props'),
  realiste('tour-pc', 'tour-pc.gltf', 0.335, polyPizza('CreativeTrio', '7KNoiQlSxi', true), 'hardware'),

  // ------------------------------------------------- accueil et detente
  // Valide par l utilisateur le 30 decembre 2026 : le comptoir low-poly Quaternius
  // (Counter Straight, 464 triangles, aplat de bois brun) cede sa place a un
  // comptoir arrondi blanc mat a facade bois, avec banque surelevee. Geometrie
  // simplifiee par meshoptimizer avec UV et normales conserves pour tenir dans
  // l enveloppe d objets 3D sans nouvelle hausse.
  realiste('comptoir-accueil', 'comptoir-accueil-blanc-bois.glb', 0.904, {
    id: 'CC0-1.0',
    auteur: 'Mint Modeler (Mint)',
    source: 'https://mint.gg/free-3d-models/reception-desk',
    modification:
      'Geometrie simplifiee par meshoptimizer de 19 574 a 8 000 triangles (erreur 0,000646) en conservant UV et normales, quantification KHR_mesh_quantization et textures 512 px en JPEG',
  }),
  // Remplacements valides un par un par l utilisateur (decembre 2026) :
  // canape contemporain gris clair Amazon Berkeley Objects (CC BY 4.0),
  // fauteuil lounge et table ronde en marbre Poly Haven (CC0 1.0).
  realiste('canape', 'canape-contemporain-gris.glb', 0.871, {
    id: 'CC-BY-4.0',
    auteur: 'Amazon.com (Amazon Brand - Rivet Alvin)',
    source: 'https://amazon-berkeley-objects.s3.amazonaws.com/index.html#B07J2Z2L2W',
    modification:
      'Geometrie quantifiee (KHR_mesh_quantization), textures 512 px en JPEG et poids optimise pour le web',
  }),
  realiste('fauteuil', 'fauteuil-lounge-mid-century.glb', 1.169, polyHaven('Kuutti Siitonen', 'mid_century_lounge_chair')),
  realiste('table-basse', 'table-ronde-marbre.glb', 0.491, polyHaven('Ulan Cabanilla', 'coffee_table_round_01')),
  realiste('televiseur', 'tv-plate.gltf', 0.824, polyPizza('Alex Safayan', 'cQ6pt8VHR7G'), 'props'),
  realiste('plante-pot', 'plante-pot.gltf', 0.84, polyHaven('Rico Cilliers', 'potted_plant_02')),
  // Validee par l utilisateur le 30 decembre 2026 pour six emplacements :
  // accueil, espace personnel et deux extremites du couloir. Les huit autres
  // pots conservent Potted Plant 02. Feuillage simplifie par meshoptimizer
  // avec conservation des UV et normales ; petits graviers internes omis.
  realiste('plante-pot-01', 'plante-haute-terracotta.glb', 1.336, {
    id: 'CC0-1.0',
    auteur: 'Rico Cilliers',
    source: 'https://polyhaven.com/a/potted_plant_01',
    modification:
      'Geometrie quantifiee KHR_mesh_quantization, textures 256 px, graviers du dessus de terre omis et feuillage simplifie par meshoptimizer de 106 900 a 10 451 triangles (erreur 0,0062) en conservant UV et normales',
  }),

  // ------------------------------------------------------- rangements
  realiste('etagere-large', 'etagere-metal.gltf', 2.14, polyHaven('James Ray Cock', 'steel_frame_shelves_01')),
  realiste('armoire-tiroirs', 'armoire-tiroirs.gltf', 1.881, polyHaven('Ulan Cabanilla', 'drawer_cabinet')),
  // Validee par l utilisateur le 29 decembre 2026 pour la salle reseau.
  realiste('etagere-acier-noir', 'etagere-acier-noir.glb', 2.142, polyHaven('James Ray Cock', 'steel_frame_shelves_02')),
  realiste('classeur', 'classeur.gltf', 1.3, polyPizza('J-Toastie', '9732ObD3OY')),
  realiste('imprimante', 'imprimante-copieur.gltf', 1.1, polyPizza('Bruno Oliveira', 'bgNnmejxBa-')),

  // ---------------------------------------------- salle reseau, datacenter
  realiste('baie-serveur', 'baie-serveur.gltf', 2.0, polyPizza('Jeremy Eyring', '6ijQclm8jxw'), 'hardware'),
  realiste('cables-reseau', 'cables-reseau.gltf', 0.108, polyPizza('Jeremy Eyring', '9vCAxZ5BSLO'), 'props'),
  realiste('routeur', 'routeur.gltf', 0.174, polyPizza('J-Toastie', '6UHtXKKQJy'), 'hardware'),

  // ------------------------------------------------------------ labos
  // Remplacee sur ses trois emplacements (NEO Knowledge, salle reseau, Lab Builder)
  // apres validation individuelle du 29 decembre 2026 : Dining Chair 02, cuir brun
  // et bois fonce, Poly Haven CC0. L ancien SchoolChair_01 n est plus servi.
  realiste('chaise', 'chaise-cuir-brun.glb', 0.973, polyHaven('James Ray Cock', 'dining_chair_02')),
  // Validee par l utilisateur le 30 decembre 2026 pour les deux tables de lecture
  // de NEO Knowledge : bureau en noyer et acier noir, Mint Modeler, CC0 1.0.
  // L ancien SchoolDesk_01 n est plus servi.
  realiste('table-labo', 'bureau-noyer-mint.glb', 0.896, {
    id: 'CC0-1.0',
    auteur: 'Mint Modeler (Mint)',
    source: 'https://mint.gg/free-3d-models/wooden-office-desk',
    modification:
      'Geometrie quantifiee (KHR_mesh_quantization), textures 512 px en JPEG et poids optimise pour le web',
  }),
  realiste('tableau-blanc', 'tableau-blanc.gltf', 0.87, polyPizza('Poly by Google', '3H2QAoXoHnC'), 'props'),

  // ------------------------------------------------------------ couloir
  realiste('fontaine-eau', 'fontaine-eau.gltf', 1.0, polyPizza('J-Toastie', 'zWi9p5FSxD')),
  realiste('extincteur', 'extincteur.gltf', 0.658, polyHaven('UM JOORIN', 'korean_fire_extinguisher_01'), 'props'),
  realiste('horloge', 'horloge-murale.gltf', 0.32, polyHaven('PierreB3D', 'wall_clock'), 'props'),
  // Valide le 30 decembre 2026 pour les trois emplacements muraux : une oeuvre
  // reelle remplace le visuel de maquette gris Ray Homes.
  realiste('cadre-aquarelle', 'cadre-aquarelle-bois-blanc.glb', 0.5, {
    id: 'CC0-1.0',
    auteur: 'James Ray Cock',
    source: 'https://polyhaven.com/a/hanging_picture_frame_02',
    modification:
      'Geometrie quantifiee KHR_mesh_quantization et textures 512 px en JPEG ; cadre, aquarelle et vitrage d origine',
  }, 'props'),

  // ---------------------------------------------------------- exterieur
  realiste('banc-exterieur', 'banc-exterieur.gltf', 0.889, polyHaven('Kirill Sannikov', 'painted_wooden_bench'), 'environment'),
  realiste('lampadaire', 'lampadaire.gltf', 3.871, polyHaven('Josh Dean', 'street_lamp_01'), 'environment'),
  realiste('arbre-pin', 'arbre-pin.gltf', 5.0, polyPizza('Quaternius', '79gmlLnweB', true), 'environment'),
  realiste('velo', 'velo.gltf', 1.023, polyPizza('Poly by Google', '19VoUuA2pcN'), 'environment'),
  realiste('arceau-velo', 'arceau-velo.gltf', 0.833, polyPizza('J-Toastie', 'DzsJ2LPVKZ'), 'environment'),

  // ------------------------- petits accessoires sans equivalent realiste
  // Cartons, livres, corbeille, petites plantes, cafe, radio, enceinte
  // et portemanteau restent Kenney CC0 : aucun
  // equivalent libre credible n a ete trouve, et ce sont de petits objets.
  mobilier('portemanteau', 'coatRackStanding.glb', 1.75),
  mobilier('plante-petite-a', 'plantSmall1.glb', 0.34),
  mobilier('plante-petite-b', 'plantSmall2.glb', 0.3),
  mobilier('carton-ouvert', 'cardboardBoxOpen.glb', 0.34),
  mobilier('carton-ferme', 'cardboardBoxClosed.glb', 0.32),
  mobilier('livres', 'books.glb', 0.2),
  mobilier('corbeille', 'trashcan.glb', 0.4),
  mobilier('machine-cafe', 'kitchenCoffeeMachine.glb', 0.34),
  mobilier('enceinte', 'speakerSmall.glb', 0.26),
  mobilier('radio', 'radio.glb', 0.18),

  // ------------------------------------------------------------ personnages
  // L ordre suit les NPC de npc.ts : accueil, utilisatrice, utilisateur,
  // technicien, responsable, formateur. Six modeles differents.
  // Fichiers .gltf texte (base64 embarque) : le canal de publication ne
  // transporte que du texte, comme pour les objets realistes ci-dessus.
  personnage('personne-a', 'character-a.gltf', 1.74, 1.74, 'Business_Female_01 (Lea, accueil)'),
  personnage('personne-b', 'character-b.gltf', 1.73, 1.728, 'Business_Female_02 (Camille, utilisatrice)'),
  personnage('personne-c', 'character-c.gltf', 1.8, 1.796, 'Business_Male_07 (Thomas, utilisateur)'),
  personnage('personne-d', 'character-d.gltf', 1.81, 1.81, 'Business_Male_06 (Yanis, technicien)'),
  personnage('personne-e', 'character-e.gltf', 1.73, 1.733, 'Business_Female_04 (Nadia, responsable)'),
  personnage('personne-f', 'character-f.gltf', 1.8, 1.801, 'Business_Male_04 (Marc, formateur)'),
];

const PAR_ID = new Map(ASSETS.map((asset) => [asset.id, asset]));

export function assetById(id: string): AssetSpec | undefined {
  return PAR_ID.get(id);
}

/** Licences distinctes utilisees, pour la page d attribution. */
export function licences(): { licence: AssetLicense; assets: string[] }[] {
  const groupes = new Map<string, { licence: AssetLicense; assets: string[] }>();
  for (const asset of ASSETS) {
    const cle = `${asset.licence.id}|${asset.licence.source}`;
    const groupe = groupes.get(cle) ?? { licence: asset.licence, assets: [] };
    groupe.assets.push(asset.id);
    groupes.set(cle, groupe);
  }
  return [...groupes.values()];
}
