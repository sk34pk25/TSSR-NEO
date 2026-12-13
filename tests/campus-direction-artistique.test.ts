import { describe, expect, it } from 'vitest';
import {
  buildCampusScene,
  CAMPUS_ZONES,
  compacter,
  interactionLaPlusProche,
  MATERIALS,
  npcs,
  zoneAt,
  zoneById,
  zoneEntryPoint,
  zoneViewpoint,
  type Ambiance,
  type MaterialSpec,
  type Scene3DNode,
  type Vec3,
} from '@tssr/rendering';

/**
 * Criteres visuels minimaux du campus.
 *
 * Ces verifications ne remplacent pas un regard humain : elles empechent
 * seulement le retour silencieux des defauts constates dans l audit V0.3, ou
 * neuf salles identiques et vides, dans une palette entierement froide,
 * passaient toutes les portes de qualite existantes.
 */

const scene = buildCampusScene({});

/** Chaleur d une couleur : positive quand le rouge domine le bleu. */
function chaleur(couleur: Vec3): number {
  return couleur[0] - couleur[2];
}

function luminance(couleur: Vec3): number {
  return 0.2126 * couleur[0] + 0.7152 * couleur[1] + 0.0722 * couleur[2];
}

/** Emprise au sol d une piece, pour savoir ce qui s y trouve. */
function dansLaZone(node: Scene3DNode, zoneId: string): boolean {
  const zone = zoneById(zoneId);
  if (!zone) return false;
  const positions: Vec3[] = node.instances
    ? Array.from({ length: node.instances.length / 16 }, (_, index) => {
        const base = index * 16;
        return [
          node.instances?.[base + 12] ?? 0,
          node.instances?.[base + 13] ?? 0,
          node.instances?.[base + 14] ?? 0,
        ] as Vec3;
      })
    : [node.position];
  return positions.some(
    (position) =>
      Math.abs(position[0] - zone.center[0]) <= zone.size[0] / 2 &&
      Math.abs(position[2] - zone.center[2]) <= zone.size[1] / 2 &&
      position[1] > 0.05 &&
      position[1] < 2.6,
  );
}

/** Toutes les positions occupees par un materiau donne, instances comprises. */
function positionsDuMateriau(material: MaterialSpec): Vec3[] {
  const cle = JSON.stringify(material);
  const positions: Vec3[] = [];
  for (const node of scene.nodes) {
    if (JSON.stringify(node.material) !== cle) continue;
    const matrices = node.instances;
    if (!matrices) {
      positions.push(node.position);
      continue;
    }
    for (let index = 0; index < matrices.length; index += 16) {
      positions.push([
        matrices[index + 12] ?? 0,
        matrices[index + 13] ?? 0,
        matrices[index + 14] ?? 0,
      ]);
    }
  }
  return positions;
}

describe('palette du campus', () => {
  it('comporte de vraies valeurs claires, pas seulement de l anthracite', () => {
    const luminances = Object.values(MATERIALS as Record<string, MaterialSpec>).map((material) =>
      luminance(material.color),
    );
    // L ancienne palette plafonnait a 0,15 : aucun contraste n etait possible.
    expect(Math.max(...luminances)).toBeGreaterThan(0.7);
    expect(luminances.filter((valeur) => valeur > 0.5).length).toBeGreaterThanOrEqual(6);
  });

  it('comporte des tons chauds, et pas uniquement des tons bleutes', () => {
    const materiaux = Object.values(MATERIALS as Record<string, MaterialSpec>);
    const chauds = materiaux.filter((material) => chaleur(material.color) > 0.05);
    // Les six materiaux precedents avaient tous le bleu superieur au rouge.
    expect(chauds.length).toBeGreaterThanOrEqual(8);
  });

  it('eclaire le batiment avec au moins une source chaude', () => {
    const chaudes = scene.lights.filter((light) => chaleur(light.color) > 0.05);
    expect(chaudes.length).toBeGreaterThanOrEqual(3);
  });

  it('renvoie de la lumiere vers les surfaces tournees vers le bas', () => {
    const hemispherique = scene.lights.find((light) => light.kind === 'hemisphere');
    expect(hemispherique?.groundColor).toBeDefined();
    // Un rebond quasi noir rendait chaque plafond noir, quelle que soit sa peinture.
    expect(luminance(hemispherique?.groundColor ?? [0, 0, 0])).toBeGreaterThan(0.25);
  });

  it('donne un ciel, pas un vide noir', () => {
    expect(luminance(scene.background)).toBeGreaterThan(0.4);
  });
});

describe('amenagement du campus', () => {
  it('meuble reellement chaque zone', () => {
    for (const zone of CAMPUS_ZONES) {
      const meubles = scene.nodes.filter(
        (node) =>
          dansLaZone(node, zone.id) &&
          !node.id.includes('floor') &&
          !node.id.includes('ceiling') &&
          !node.id.includes('wall'),
      );
      expect(meubles.length, `mobilier dans ${zone.id}`).toBeGreaterThan(0);
    }
  });

  it('distingue les pieces par leur sol, pas par une etiquette', () => {
    const sols = new Set(
      CAMPUS_ZONES.map((zone) => {
        const sol = scene.nodes.find((node) => node.id === `${zone.id}-floor`);
        return JSON.stringify(sol?.material.color);
      }),
    );
    expect(sols.size).toBeGreaterThanOrEqual(5);
  });

  it('ouvre chaque piece sur l exterieur', () => {
    /*
     * Les baies sont regroupees avec les autres surfaces de meme materiau : on
     * les retrouve par leur materiau et leur position, pas par un identifiant.
     */
    const baies = positionsDuMateriau(MATERIALS.vitrageExterieur);
    expect(baies.length).toBeGreaterThanOrEqual(CAMPUS_ZONES.length * 2);
    for (const zone of CAMPUS_ZONES) {
      const versCouloir = zone.doorSide === 'south' ? 1 : -1;
      const zFond = zone.center[2] - versCouloir * (zone.size[1] / 2);
      const surCeMur = baies.filter(
        (position) =>
          Math.abs(position[2] - zFond) < 0.5 &&
          Math.abs(position[0] - zone.center[0]) <= zone.size[0] / 2,
      );
      expect(surCeMur.length, `baies vitrees dans ${zone.id}`).toBeGreaterThanOrEqual(2);
    }
  });

  it('pose un monde au-dela des murs', () => {
    const dehors = scene.nodes.filter((node) => node.id.startsWith('exterieur-'));
    expect(dehors.length).toBeGreaterThan(0);
  });

  it('cadre chaque piece depuis son seuil, et non depuis le mur d en face', () => {
    for (const zone of CAMPUS_ZONES) {
      const vue = zoneViewpoint(zone);
      const distanceAuCentre = Math.abs(vue.position[2] - zone.center[2]);
      // Le point de vue reste dans l emprise de la piece augmentee du seuil.
      expect(distanceAuCentre, zone.id).toBeLessThanOrEqual(zone.size[1] / 2 + 0.5);
    }
  });
});

describe('cout de rendu', () => {
  it('regroupe les boites de meme materiau au lieu de les multiplier', () => {
    /*
     * Le nombre de noeuds est le nombre d appels de rendu. Le plafond a ete
     * releve lorsque le materiel actif a recu sa vraie geometrie : une facade
     * de vingt-quatre ports, ses temoins et sa ventilation ne peuvent pas etre
     * fusionnes avec le reste du decor. La mesure sur machine reelle reste a
     * soixante images par seconde, y compris dans le couloir ou tout est visible.
     */
    // Releve 2026-12-13 : objets realistes par zone (117 noeuds modeles,
    // charges par distance) et contenus d ecrans/affiches. Le plafond reste
    // un garde-fou contre une explosion de noeuds, pas une mesure de fluidite :
    // celle-ci se mesure en appels de rendu sur les captures.
    // Portes coulissantes mobiles (8 pieces par porte, non compactables)
    // et decalques separes des pleins : le garde-fou suit, sans explosion.
    expect(scene.nodes.length).toBeLessThan(520);
  });

  it('preserve ce qui doit rester designable', () => {
    // Chaque zone garde son sol, sa porte et sa signaletique designables,
    // auxquels s ajoutent les objets manipulables poses sur le mobilier.
    for (const zone of CAMPUS_ZONES) {
      for (const suffixe of ['floor', 'door-g', 'door-d', 'sign']) {
        expect(
          scene.nodes.some((node) => node.id === `${zone.id}-${suffixe}`),
          `${zone.id}-${suffixe}`,
        ).toBe(true);
      }
    }
    // Les plafonds sont escamotes par la vue d ensemble, donc jamais fusionnes.
    for (const zone of CAMPUS_ZONES) {
      expect(scene.nodes.some((node) => node.id === `${zone.id}-ceiling`)).toBe(true);
    }
  });

  it('ne regroupe jamais un noeud interactif', () => {
    const nodes: Scene3DNode[] = [
      {
        id: 'porte',
        kind: 'box',
        position: [0, 1, 0],
        size: [1, 2, 0.1],
        material: MATERIALS.murClair,
        static: true,
        interactive: { kind: 'door', targetId: 'z', label: 'Porte' },
      },
      {
        id: 'mur-a',
        kind: 'box',
        position: [2, 1, 0],
        size: [1, 2, 0.1],
        material: MATERIALS.murClair,
        static: true,
      },
      {
        id: 'mur-b',
        kind: 'box',
        position: [4, 1, 0],
        size: [1, 2, 0.1],
        material: MATERIALS.murClair,
        static: true,
      },
    ];
    const compacts = compacter(nodes);
    expect(compacts.some((node) => node.id === 'porte')).toBe(true);
    expect(compacts.filter((node) => node.instances).length).toBe(1);
  });

  it('conserve la position et l echelle de chaque boite regroupee', () => {
    const nodes: Scene3DNode[] = [
      { id: 'a', kind: 'box', position: [1, 2, 3], size: [4, 5, 6], material: MATERIALS.murClair, static: true },
      { id: 'b', kind: 'box', position: [-7, 8, 9], size: [1, 1, 1], material: MATERIALS.murClair, static: true },
    ];
    const compact = compacter(nodes).find((node) => node.instances);
    expect(compact).toBeDefined();
    const matrices = compact?.instances as Float32Array;
    // Colonne majeure : la translation occupe les indices 12 a 14.
    expect([matrices[12], matrices[13], matrices[14]]).toEqual([1, 2, 3]);
    expect([matrices[0], matrices[5], matrices[10]]).toEqual([4, 5, 6]);
    expect([matrices[28], matrices[29], matrices[30]]).toEqual([-7, 8, 9]);
  });
});


describe('interaction contextuelle', () => {
  const manipulables = scene.nodes.filter(
    (node) => node.interactive?.kind === 'workstation' || node.interactive?.kind === 'rack',
  );

  it('pose des objets manipulables dans les pieces ou cela a un sens', () => {
    expect(manipulables.length).toBeGreaterThanOrEqual(6);
    // Chaque objet manipulable annonce le verbe qui sera propose au joueur.
    for (const node of manipulables) {
      expect(node.interactive?.verbe, node.id).toBeTruthy();
    }
    // Les baies visent leur zone ; les postes visent le poste Linux precis
    // de la personne (compte, fichiers et reseau propres).
    for (const zoneId of ['network-room', 'datacenter', 'training-lab']) {
      expect(
        manipulables.some((node) => node.interactive?.targetId === zoneId),
        zoneId,
      ).toBe(true);
    }
    const cibles = manipulables.map((node) => node.interactive?.targetId);
    expect(cibles).toContain('pc-camille');
    expect(cibles).toContain('pc-thomas');
  });

  it('ne propose que ce qui est proche et regarde', () => {
    // Sans personnages : un PNJ assis a son poste est legitimement
    // l interaction la plus proche, ce n est pas ce que ce test mesure.
    const sceneSansPersonnages = buildCampusScene({ avecPersonnages: false });
    const cible = sceneSansPersonnages.nodes.filter(
      (node) => node.interactive?.kind === 'workstation' || node.interactive?.kind === 'rack',
    )[0];
    expect(cible).toBeDefined();
    const position = cible?.position as Vec3;
    const oeil: Vec3 = [position[0], 1.65, position[2] + 1.4];
    // De face et a portee : propose.
    expect(interactionLaPlusProche(sceneSansPersonnages.nodes, oeil, [0, 0, -1])?.id).toBe(cible?.id);
    // Dos tourne : rien, meme au meme endroit.
    expect(interactionLaPlusProche(sceneSansPersonnages.nodes, oeil, [0, 0, 1])).toBeUndefined();
    // Trop loin : rien, meme en le regardant.
    const recule: Vec3 = [position[0], 1.65, position[2] + 6];
    expect(interactionLaPlusProche(sceneSansPersonnages.nodes, recule, [0, 0, -1])).toBeUndefined();
  });

  it('ne propose jamais une porte ni un panneau', () => {
    const portes = scene.nodes.filter((node) => node.interactive?.kind === 'door');
    const porte = portes[0];
    expect(porte).toBeDefined();
    const position = porte?.position as Vec3;
    const devant: Vec3 = [position[0], 1.65, position[2] + 1];
    // Une porte s ouvre au clic ; la proposer aussi a la touche brouillerait le geste.
    const propose = interactionLaPlusProche(scene.nodes, devant, [0, 0, -1]);
    expect(propose?.interactive?.kind).not.toBe('door');
    expect(propose?.interactive?.kind).not.toBe('sign');
  });

  it('depose le visiteur dans la piece, tourne vers son fond', () => {
    for (const zone of CAMPUS_ZONES) {
      const entree = zoneEntryPoint(zone);
      const versCouloir = zone.doorSide === 'south' ? 1 : -1;
      // Le point d entree est a l interieur de l emprise de la piece.
      expect(Math.abs(entree.position[2] - zone.center[2]), zone.id).toBeLessThan(zone.size[1] / 2);
      // Un lacet nul regarde vers les Z croissants : on doit viser le fond.
      const regardZ = Math.cos(entree.yaw);
      expect(Math.sign(regardZ), zone.id).toBe(-versCouloir);
    }
  });
});

describe('reperage sonore et spatial', () => {
  it('sait dans quelle piece se trouve un point donne', () => {
    for (const zone of CAMPUS_ZONES) {
      expect(zoneAt(zone.center)?.id, zone.id).toBe(zone.id);
    }
    // Le couloir n appartient a aucune piece : on n y entend rien de particulier.
    expect(zoneAt([0, 1.65, 0])).toBeUndefined();
  });

  it('associe une ambiance a chaque piece', () => {
    const connues: Ambiance[] = ['accueil', 'bureau', 'technique', 'atelier', 'detente', 'etude'];
    for (const zone of CAMPUS_ZONES) {
      expect(connues, zone.id).toContain(zone.ambiance);
    }
    // Plusieurs ambiances differentes, sinon tout le batiment sonnerait pareil.
    expect(new Set(CAMPUS_ZONES.map((zone) => zone.ambiance)).size).toBeGreaterThanOrEqual(4);
  });
});

describe('silhouettes et irregularite', () => {
  const scene2 = buildCampusScene({});

  it('les objets principaux ne sont plus de simples primitives', () => {
    const modelises = scene2.nodes.filter((node) => node.model !== undefined);
    expect(modelises.length).toBeGreaterThanOrEqual(30);
    const assets = new Set(modelises.map((node) => node.model?.assetId));
    // Un decor credible demande de la variete, pas un modele repete partout.
    expect(assets.size).toBeGreaterThanOrEqual(15);
  });

  it('chaque modele conserve une primitive de repli', () => {
    for (const node of scene2.nodes.filter((n) => n.model !== undefined)) {
      // Sans repli, un fichier absent laisserait un trou dans le decor.
      expect(['box', 'cylinder', 'sphere'], node.id).toContain(node.kind);
    }
  });

  it('rompt l alignement parfait sur le mobilier pose', () => {
    /*
     * La mesure ne porte que sur les objets poses, pas sur le detail interne
     * d un objet manufacture : les trous de fixation d une baie ou les ports
     * d un commutateur sont alignes dans la realite, et les compter noierait
     * le signal. Ce qui doit vivre, c est ce qu on pose dans une piece.
     */
    let horsGrille = 0;
    let total = 0;
    for (const node of scene2.nodes) {
      const matrices = node.instances;
      if (!matrices || node.model === undefined) continue;
      for (let index = 0; index < matrices.length; index += 16) {
        total += 1;
        const yaw = Math.atan2(matrices[index + 8] ?? 0, matrices[index] ?? 1);
        const reste = Math.abs(((yaw % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2));
        if (reste > 0.02 && Math.abs(reste - Math.PI / 2) > 0.02) horsGrille += 1;
      }
    }
    expect(total).toBeGreaterThan(40);
    expect(horsGrille / total).toBeGreaterThan(0.4);
  });

  it('produit exactement le meme decor a chaque construction', () => {
    // L irregularite est seedee : sans cela aucune capture ne serait comparable.
    const a = buildCampusScene({});
    const b = buildCampusScene({});
    const empreinte = (scene: typeof a): string =>
      scene.nodes
        .filter((node) => node.instances)
        .map((node) => `${node.id}:${Array.from(node.instances ?? []).join(',')}`)
        .join('|');
    expect(empreinte(a)).toBe(empreinte(b));
  });
});

describe('presence humaine', () => {
  const scene3 = buildCampusScene({});

  it('place des personnes identifiables dans le batiment', () => {
    const gens = scene3.nodes.filter((node) => node.interactive?.kind === 'npc');
    expect(gens.length).toBeGreaterThanOrEqual(5);
    for (const personne of gens) {
      expect(personne.model?.assetId, personne.id).toMatch(/^personne-/);
      expect(personne.interactive?.label, personne.id).toMatch(/\S/);
    }
  });

  it('donne a chacun une activite visible', () => {
    const animations = new Set(
      scene3.nodes
        .filter((node) => node.interactive?.kind === 'npc')
        .map((node) => node.model?.animation),
    );
    // Tout le monde ne fait pas la meme chose : assis, debout, en deplacement.
    expect(animations.size).toBeGreaterThanOrEqual(3);
  });

  it('permet de decrire le batiment sans personne, pour les comparaisons', () => {
    const vide = buildCampusScene({ avecPersonnages: false });
    expect(vide.nodes.some((node) => node.interactive?.kind === 'npc')).toBe(false);
  });

  it('n en fait pas des obstacles : on doit pouvoir s en approcher', () => {
    const gens = scene3.nodes.filter((node) => node.interactive?.kind === 'npc');
    for (const personne of gens) {
      expect(
        scene3.colliders.some((collider) => collider.id.startsWith(personne.id)),
        personne.id,
      ).toBe(false);
    }
  });
});

describe('dialogues', () => {
  it('chaque personne sait ouvrir et repondre', () => {
    for (const personne of npcs()) {
      expect(personne.dialogue.ouverture.length, personne.id).toBeGreaterThan(30);
      expect(personne.dialogue.questions.length, personne.id).toBeGreaterThanOrEqual(1);
      for (const echange of personne.dialogue.questions) {
        expect(echange.question, personne.id).toMatch(/\?$/);
        expect(echange.reponse.length, personne.id).toBeGreaterThan(20);
      }
    }
  });

  it('ne livre jamais la cause de la panne dans un dialogue', () => {
    /*
     * Un utilisateur decrit ce qu il constate, pas ce qu il ignore. Laisser
     * echapper « VLAN » ou « le port est mal configure » supprimerait tout
     * l interet du diagnostic.
     */
    const interdits = /vlan|quarantaine|port .*(mal|mauvais)|adresse ip|dhcp/i;
    for (const personne of npcs()) {
      const tout = [
        personne.dialogue.ouverture,
        ...personne.dialogue.questions.flatMap((q) => [q.question, q.reponse]),
      ].join(' ');
      expect(interdits.test(tout), `${personne.id} revele la solution`).toBe(false);
    }
  });
});

describe('materiel actif credible', () => {
  const scene4 = buildCampusScene({});

  it('montre autant de ports qu un equipement en possede reellement', () => {
    // Une baie representee par une boite grise n enseigne rien : on ne peut ni
    // compter les ports, ni reperer une prise, ni voir qu un temoin est eteint.
    const facades = scene4.nodes.filter((node) => /-facade-\d+-ports$/.test(node.id));
    expect(facades.length).toBeGreaterThan(10);
    const totalPorts = facades.reduce(
      (somme, node) => somme + (node.instances?.length ?? 0) / 16,
      0,
    );
    expect(totalPorts).toBeGreaterThan(200);
  });

  it('distingue visuellement un port actif d un port en defaut', () => {
    const temoins = scene4.nodes.filter((node) => /-temoin-(vert|orange|rouge)$/.test(node.id));
    expect(temoins.length).toBeGreaterThan(0);
    for (const node of temoins) {
      // Un temoin doit emettre : sinon il ne se lit pas dans une baie sombre.
      expect(node.material.emissive, node.id).toBeDefined();
    }
    // Un port en defaut existe quelque part : c est ce qu on vient chercher.
    expect(scene4.nodes.some((node) => node.id.endsWith('-temoin-rouge'))).toBe(true);
  });

  it('construit des baies reconnaissables, avec montants et fixations', () => {
    const fixations = scene4.nodes.filter((node) => node.id.endsWith('-fixations'));
    expect(fixations.length).toBeGreaterThanOrEqual(10);
    for (const node of fixations) {
      // Un trou par unite et par montant (84) : trois par unite moiraient de loin.
      expect((node.instances?.length ?? 0) / 16, node.id).toBe(84);
    }
  });

  it('trace des cables qui pendent au lieu d aller au cordeau', () => {
    const cables = scene4.nodes.filter((node) => node.kind === 'tube');
    expect(cables.length).toBeGreaterThan(0);
    for (const cable of cables) {
      const trace = cable.path ?? [];
      expect(trace.length, cable.id).toBeGreaterThan(4);
      const premier = trace[0] as readonly [number, number, number];
      const dernier = trace[trace.length - 1] as readonly [number, number, number];
      const milieu = trace[Math.floor(trace.length / 2)] as readonly [number, number, number];
      const hauteurDroite = (premier[1] + dernier[1]) / 2;
      // Le milieu retombe sous la corde : un cable n est jamais tendu droit.
      expect(milieu[1], cable.id).toBeLessThan(hauteurDroite);
    }
  });

  it('donne au trace d un cable des coordonnees absolues coherentes', () => {
    /*
     * Le trace d un tube est deja exprime dans le repere du monde. Lui donner
     * en plus une position ajoutait le point de depart une seconde fois, et le
     * cable partait a l autre bout du batiment.
     */
    for (const cable of scene4.nodes.filter((node) => node.kind === 'tube')) {
      expect(cable.position, cable.id).toEqual([0, 0, 0]);
      const trace = cable.path ?? [];
      const premier = trace[0] as readonly [number, number, number];
      const dernier = trace[trace.length - 1] as readonly [number, number, number];
      const portee = Math.hypot(dernier[0] - premier[0], dernier[2] - premier[2]);
      // Un cordon de brassage reste un cordon : pas une ligne a haute tension.
      expect(portee, cable.id).toBeLessThan(6);
    }
  });
});


describe('coque du batiment', () => {
  it('aligne les facades exterieures par aile', () => {
    for (const cote of ['south', 'north'] as const) {
      const profondeurs = new Set(
        CAMPUS_ZONES.filter((zone) => zone.doorSide === cote).map((zone) => zone.size[1]),
      );
      expect(profondeurs.size, cote).toBe(1);
    }
  });

  it('bouche les vides entre pieces le long du couloir', () => {
    const gaines = scene.colliders.filter((c) => c.id.startsWith('batiment-gaine-col-'));
    expect(gaines.length).toBeGreaterThan(0);
    expect(scene.nodes.some((node) => node.id === 'batiment-toit-ceiling')).toBe(true);
  });
});
