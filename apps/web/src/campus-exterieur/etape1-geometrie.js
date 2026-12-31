// Étape 1 — Géométrie du campus en InstancedMesh, couleurs unies, temps gris.
// Chaque pièce répétée est fusionnée puis instanciée. Aucune texture PBR ici :
// la matière arrive à l'étape 2, la nuit à l'étape 4.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MONDE, instancier, matriceInstance, rng, textureEnseigne } from './scene-commune.js';

const M = (couleur, opts = {}) =>
  new THREE.MeshStandardMaterial({ color: couleur, roughness: 0.95, metalness: 0.0, ...opts });

function boiteGeo(l, h, p) {
  return new THREE.BoxGeometry(l, h, p);
}
function translate(geo, x, y, z) {
  geo.translate(x, y, z);
  return geo;
}


export function construireGeometrie(C) {
  const { scene } = C;
  const rand = rng(20261231);
  const mats = {
    pierre: M(0xcfc8bb),
    pierreClair: M(0xdcd6c8),
    pierreSombre: M(0xb9b2a2),
    verre: M(0x9fb6c2, { roughness: 0.35 }),
    verreFonce: M(0x5d707c, { roughness: 0.3 }),
    zinc: M(0x87939e),
    fonte: M(0x2e4038),
    bois: M(0x7a5c40),
    solAlee: M(0x767676),
    solTrottoir: M(0x9b9b97),
    pelouse: M(0x66744f),
    blanc: M(0xe8e6e0),
    noir: M(0x1c1e20),
    rouge: M(0x8e2f28),
    or: M(0xc9a227, { roughness: 0.5, metalness: 0.4 }),
    feuille: M(0xa8642f, { side: THREE.DoubleSide }),
    tronc: M(0x6b5a49),
    sapin: M(0x39543a),
    navette: M(0xd8d5cc, { roughness: 0.5 }),
  };
  C.mats = mats;

  // ---------------- Sols ----------------
  const sol = (nom, geo, mat, x, y, z, type) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.userData.typeSol = type;
    scene.add(m);
    C.sols.push(m);
    return m;
  };
  const longueur = MONDE.alleeDebut - MONDE.alleeFin + 60;
  const zCentre = (MONDE.alleeDebut + MONDE.alleeFin) / 2 - 10;
  sol('allee', new THREE.PlaneGeometry(MONDE.alleeLargeur, longueur), mats.solAlee, 0, 0, zCentre, 'allee').rotation.x = -Math.PI / 2;
  for (const s of [-1, 1]) {
    sol('trottoir', new THREE.PlaneGeometry(MONDE.trottoir, longueur), mats.solTrottoir, s * (5 + MONDE.trottoir / 2), 0.01, zCentre, 'trottoir').rotation.x = -Math.PI / 2;
    sol('pelouse', new THREE.PlaneGeometry(60, longueur), mats.pelouse, s * (8 + 30), -0.01, zCentre, 'pelouse').rotation.x = -Math.PI / 2;
  }
  // Parvis rond du bâtiment principal.
  sol('parvis', new THREE.CircleGeometry(34, 48), mats.solTrottoir, 0, 0.012, MONDE.alleeFin, 'parvis').rotation.x = -Math.PI / 2;
  // Parking au départ (est).
  sol('parking', new THREE.PlaneGeometry(30, 46), mats.solAlee, 26, 0.005, 6, 'parking').rotation.x = -Math.PI / 2;
  // Voirie de la navette (est, devant les façades).
  sol('voirie', new THREE.PlaneGeometry(5.4, longueur), mats.solAlee, 11.6, 0.004, zCentre, 'voirie').rotation.x = -Math.PI / 2;

  // ---------------- Bâtiments de formation ----------------
  const LIEUX = [
    [-1, -60, 'Accueil'], [1, -60, 'Salles de Cours'], [-1, -120, 'Cafétéria'],
    [1, -120, 'Médiathèque'], [-1, -200, 'Atelier Réseaux'], [1, -200, 'Atelier Systèmes'],
    [-1, -260, "Foyer Étudiants"], [1, -260, 'Administration'], [-1, -320, 'Infirmerie'],
    [1, -320, 'Gymnase'], [-1, -360, 'Local Vélos'], [1, -360, 'Salles de Cours'],
  ];
  const lieuParClef = new Map(LIEUX.map(([s, z, n]) => [`${s}:${z}`, n]));

  const panneaux = [], vitres = [], portes = [], bandeaux = [], acroteres = [],
    auvents = [], briseSoleil = [], corps = [], postes = [];
  C.vitresPos = [];

  const panneauGeo = boiteGeo(2.9, 3.1, 0.24);
  const vitreGeo = new THREE.PlaneGeometry(1.7, 1.5);
  const porteGeo = boiteGeo(1.8, 2.5, 0.1);
  const bandeauGeo = boiteGeo(2.95, 0.28, 0.3);
  const acrotereGeo = boiteGeo(2.95, 0.45, 0.34);
  const auventGeo = boiteGeo(2.6, 0.09, 1.1);
  const briseGeo = boiteGeo(0.09, 2.6, 0.5);
  const posteGeo = mergeGeometries([
    translate(boiteGeo(1.5, 0.05, 0.7), 0, 0.74, 0),
    translate(boiteGeo(0.06, 0.74, 0.6), -0.65, 0.37, 0),
    translate(boiteGeo(0.06, 0.74, 0.6), 0.65, 0.37, 0),
    translate(boiteGeo(0.55, 0.36, 0.03), 0, 1.12, -0.28),
  ]);

  for (const cote of [-1, 1]) {
    for (let zb = -28; zb >= -388; zb -= 30) {
      const travees = 8 + Math.floor(rand() * 4); // 8 à 11 travées de 3 m
      const etages = 3;
      const hauteurVar = (rand() - 0.5) * 1.0;
      const xFacade = cote * MONDE.batimentX;
      const xCorps = cote * (MONDE.batimentX + MONDE.batimentProfondeur / 2);
      const zDebut = zb;
      const zFin = zb - travees * 3;
      const zMilieu = (zDebut + zFin) / 2;
      // Corps plein derrière les pièces de façade.
      corps.push({ x: xCorps, y: (etages * 3.2 + 3.6) / 2 + hauteurVar / 2, z: zMilieu, l: MONDE.batimentProfondeur, h: etages * 3.2 + 3.6 + hauteurVar, p: travees * 3 });
      const nomLieu = lieuParClef.get(`${cote}:${zb - 32}`) || lieuParClef.get(`${cote}:${zb - 2}`) || null;
      for (let e = 0; e <= etages; e++) {
        const yBase = e === 0 ? 0 : 3.6 + (e - 1) * 3.2;
        const hEtage = e === 0 ? 3.6 : 3.2;
        for (let t = 0; t < travees; t++) {
          const z = zDebut - t * 3 - 1.5;
          matriceInstance(panneaux, xFacade, yBase + hEtage / 2 + hauteurVar * (e / etages), z, 0, 1);
          if (e === 0) {
            // RDC : porte vitrée ou vitrine, en retrait de 20 cm.
            matriceInstance(portes, xFacade - cote * 0.18, 1.25, z, cote > 0 ? -Math.PI / 2 : Math.PI / 2, 1);
            if (nomLieu && t >= 2 && t <= 5) {
              // Postes visibles derrière la vitrine.
              for (let r = 0; r < 2; r++)
                matriceInstance(postes, xFacade + cote * (2.2 + r * 2.4), 0, z + (r ? 0.7 : -0.7), cote > 0 ? Math.PI / 2 : -Math.PI / 2, 1);
            }
          } else {
            matriceInstance(vitres, xFacade - cote * 0.2, yBase + 1.75 + hauteurVar * (e / etages), z, cote > 0 ? -Math.PI / 2 : Math.PI / 2, 1);
            C.vitresPos.push([xFacade - cote * 0.21, yBase + 1.75, z, cote]);
            if (e < etages) matriceInstance(bandeaux, xFacade, yBase + hEtage + 0.14, z, 0, 1);
            if (cote === 1 && rand() < 0.4) // brise-soleil sur façade est
              for (let b = -1; b <= 1; b++) matriceInstance(briseSoleil, xFacade - cote * 0.45, yBase + 1.7, z + b * 0.8, 0, 1);
          }
          if (e === 0 && t % 3 === 0) matriceInstance(auvents, xFacade - cote * 0.65, 2.85, z, 0, 1);
        }
        if (e === etages)
          for (let t = 0; t < travees; t++)
            matriceInstance(acroteres, xFacade, 3.6 + etages * 3.2 + 0.2 + hauteurVar, zDebut - t * 3 - 1.5, 0, 1);
      }
      // Enseigne du lieu, au-dessus des vitrines du RDC.
      if (nomLieu) {
        const tex = textureEnseigne(nomLieu, '#23272e', '#e8e4da');
        const enseigne = new THREE.Mesh(
          new THREE.PlaneGeometry(7.5, 1.1),
          new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }),
        );
        enseigne.position.set(xFacade - cote * 0.16, 3.15, zMilieu);
        enseigne.rotation.y = cote > 0 ? -Math.PI / 2 : Math.PI / 2;
        scene.add(enseigne);
        C.enseignes.push({ mesh: enseigne, nom: nomLieu });
      }
    }
  }
  for (const c of corps) {
    const m = new THREE.Mesh(boiteGeo(c.l, c.h, c.p), mats.pierre);
    m.position.set(c.x, c.y, c.z);
    scene.add(m);
  }
  instancier(scene, panneauGeo, mats.pierreClair, panneaux);
  C.vitres = instancier(scene, vitreGeo, mats.verre, vitres);
  instancier(scene, porteGeo, mats.verreFonce, portes);
  instancier(scene, bandeauGeo, mats.pierreSombre, bandeaux);
  instancier(scene, acrotereGeo, mats.pierreSombre, acroteres);
  instancier(scene, auventGeo, mats.fonte, auvents);
  instancier(scene, briseGeo, mats.fonte, briseSoleil);
  instancier(scene, posteGeo, mats.blanc, postes);

  // Angles vitrés arrondis aux croisements (tous les ~80 m).
  const rotondeGeo = new THREE.CylinderGeometry(3, 3, 13.2, 20, 1, false, 0, Math.PI * 2);
  const casquetteGeo = new THREE.CylinderGeometry(3.5, 3.5, 0.3, 20);
  const rotondes = [], casquettes = [];
  for (const cote of [-1, 1])
    for (let z = -104; z >= -344; z -= 80) {
      matriceInstance(rotondes, cote * MONDE.batimentX, 6.6, z, 0, 1);
      matriceInstance(casquettes, cote * MONDE.batimentX, 13.35, z, 0, 1);
    }
  instancier(scene, rotondeGeo, mats.verre, rotondes);
  instancier(scene, casquetteGeo, mats.zinc, casquettes);

  // ---------------- Bâtiment principal ----------------
  const principal = new THREE.Group();
  const corpsP = new THREE.Mesh(boiteGeo(60, 18, 14), mats.pierre);
  corpsP.position.set(0, 9, MONDE.alleeFin - 9);
  principal.add(corpsP);
  const atrium = new THREE.Mesh(boiteGeo(22, 13, 1.2), mats.verre);
  atrium.position.set(0, 6.5, MONDE.alleeFin - 1.6);
  principal.add(atrium);
  C.atrium = atrium;
  for (let i = 0; i < 6; i++) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 7, 12), mats.pierreClair);
    col.position.set(-12.5 + i * 5, 3.5, MONDE.alleeFin + 1.8);
    principal.add(col);
  }
  const entablement = new THREE.Mesh(boiteGeo(30, 1, 3.4), mats.pierreClair);
  entablement.position.set(0, 7.4, MONDE.alleeFin + 1.8);
  principal.add(entablement);
  for (let s = 0; s < 3; s++) {
    const marche = new THREE.Mesh(boiteGeo(26 - s * 2, 0.18, 1.2), mats.pierreSombre);
    marche.position.set(0, 0.09 + s * 0.18, MONDE.alleeFin + 4.6 - s * 0.9);
    principal.add(marche);
  }
  const beffroi = new THREE.Mesh(boiteGeo(6, 26, 6), mats.pierre);
  beffroi.position.set(0, 13, MONDE.alleeFin - 9);
  principal.add(beffroi);
  const toitBeffroi = new THREE.Mesh(new THREE.ConeGeometry(4.6, 3.4, 4), mats.zinc);
  toitBeffroi.position.set(0, 27.7, MONDE.alleeFin - 9);
  toitBeffroi.rotation.y = Math.PI / 4;
  principal.add(toitBeffroi);
  // Horloge du beffroi (texture canvas, lue de face depuis l'allée).
  const cvH = document.createElement('canvas');
  cvH.width = cvH.height = 256;
  const gh = cvH.getContext('2d');
  gh.fillStyle = '#e9e4d4'; gh.beginPath(); gh.arc(128, 128, 124, 0, 7); gh.fill();
  gh.strokeStyle = '#22252a'; gh.lineWidth = 10; gh.beginPath(); gh.arc(128, 128, 116, 0, 7); gh.stroke();
  gh.lineWidth = 12; gh.beginPath(); gh.moveTo(128, 128); gh.lineTo(128, 48); gh.stroke();
  gh.beginPath(); gh.moveTo(128, 128); gh.lineTo(188, 150); gh.stroke();
  const texH = new THREE.CanvasTexture(cvH);
  texH.colorSpace = THREE.SRGBColorSpace;
  const horloge = new THREE.Mesh(
    new THREE.CircleGeometry(2.1, 32),
    new THREE.MeshStandardMaterial({ map: texH, roughness: 0.6 }),
  );
  horloge.position.set(0, 21.5, MONDE.alleeFin - 5.9);
  principal.add(horloge);
  C.horloge = horloge;
  const texE = textureEnseigne('TSSR-NEO', '#1d2126', '#f0ead8', 1024, 160);
  const enseigneP = new THREE.Mesh(
    new THREE.PlaneGeometry(13, 2),
    new THREE.MeshStandardMaterial({ map: texE, roughness: 0.7 }),
  );
  enseigneP.position.set(0, 15.6, MONDE.alleeFin - 1.85);
  principal.add(enseigneP);
  C.enseignes.push({ mesh: enseigneP, nom: 'TSSR-NEO' });
  scene.add(principal);

  // ---------------- Amphithéâtre (éventail, ouest) ----------------
  const amphi = new THREE.Mesh(
    new THREE.CylinderGeometry(15, 15, 9, 24, 1, false, Math.PI * 0.72, Math.PI * 0.56),
    mats.pierreSombre,
  );
  amphi.position.set(-42, 4.5, -260);
  scene.add(amphi);
  const texA = textureEnseigne('Amphithéâtre', '#23272e', '#e8e4da');
  const ensA = new THREE.Mesh(new THREE.PlaneGeometry(8, 1.2), new THREE.MeshStandardMaterial({ map: texA, roughness: 0.8 }));
  ensA.position.set(-27.5, 6.4, -260);
  ensA.rotation.y = Math.PI / 2;
  scene.add(ensA);
  C.enseignes.push({ mesh: ensA, nom: 'Amphithéâtre' });

  // ---------------- Passerelle vitrée (z = -180) ----------------
  const passerelle = new THREE.Group();
  const tablier = new THREE.Mesh(boiteGeo(34, 0.5, 3.4), mats.fonte);
  tablier.position.set(0, 5.6, -180);
  passerelle.add(tablier);
  const vitrage = new THREE.Mesh(boiteGeo(34, 2.4, 3), mats.verre);
  vitrage.position.set(0, 7, -180);
  passerelle.add(vitrage);
  C.passerelleVitrage = vitrage;
  const toitP = new THREE.Mesh(boiteGeo(34.6, 0.25, 3.8), mats.zinc);
  toitP.position.set(0, 8.35, -180);
  passerelle.add(toitP);
  for (const px of [-5.5, 5.5]) {
    const pilier = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 5.6, 10), mats.fonte);
    pilier.position.set(px, 2.8, -180);
    passerelle.add(pilier);
  }
  scene.add(passerelle);
}
