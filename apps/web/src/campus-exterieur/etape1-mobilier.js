// Étape 1 (suite) — mobilier, arbres, décorations de saison, parking, navette,
// ville lointaine et personnage joueur provisoire. Tout est instancié.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MONDE, instancier, matriceInstance, rng, textureEnseigne } from './scene-commune.js';

function tr(geo, x, y, z, rx = 0, ry = 0, rz = 0) {
  if (rx) geo.rotateX(rx);
  if (ry) geo.rotateY(ry);
  if (rz) geo.rotateZ(rz);
  geo.translate(x, y, z);
  return geo;
}

export function construireMobilier(C) {
  const { scene, mats } = C;
  const rand = rng(777);

  // ---------------- Lampadaires (procéduraux, fusionnés, instanciés) ----------------
  const lampGeo = mergeGeometries([
    tr(new THREE.CylinderGeometry(0.16, 0.22, 0.5, 10), 0, 0.25, 0),
    tr(new THREE.CylinderGeometry(0.05, 0.08, 4.6, 8), 0, 2.8, 0),
    tr(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 6), 0, 5.15, 0.4, Math.PI / 2.3),
    tr(new THREE.BoxGeometry(0.34, 0.5, 0.34), 0, 5.5, 0.78),
  ]);
  const lampMat = [], lampPos = [];
  for (let z = -6; z >= MONDE.alleeFin + 6; z -= MONDE.lampadairePas) {
    for (const s of [-1, 1]) {
      matriceInstance(lampMat, s * MONDE.lampadaireX, 0, z, s > 0 ? Math.PI : 0, 1);
      lampPos.push({ x: s * (MONDE.lampadaireX - 0.78), z, cote: s });
    }
  }
  instancier(scene, lampGeo, mats.fonte, lampMat);
  C.lampadaires = lampPos;

  // ---------------- Bancs, corbeilles, potelets, signalétique ----------------
  const bancGeo = mergeGeometries([
    tr(new THREE.BoxGeometry(1.9, 0.08, 0.5), 0, 0.46, 0),
    tr(new THREE.BoxGeometry(1.9, 0.5, 0.07), 0, 0.78, -0.24, -0.25),
    tr(new THREE.BoxGeometry(0.08, 0.46, 0.44), -0.8, 0.23, 0),
    tr(new THREE.BoxGeometry(0.08, 0.46, 0.44), 0.8, 0.23, 0),
  ]);
  const bancs = [];
  for (let z = -30; z >= -380; z -= 44)
    for (const s of [-1, 1]) matriceInstance(bancs, s * 6.9, 0, z + (rand() - 0.5) * 6, s > 0 ? -Math.PI / 2 : Math.PI / 2, 1);
  instancier(scene, bancGeo, mats.bois, bancs);

  const corbeilles = [];
  for (let z = -18; z >= -390; z -= 36)
    for (const s of [-1, 1]) matriceInstance(corbeilles, s * 5.6, 0.4, z, 0, 1);
  instancier(scene, new THREE.CylinderGeometry(0.26, 0.22, 0.8, 10), mats.fonte, corbeilles);

  const potelets = [];
  for (let z = -78; z >= -390; z -= 80)
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) matriceInstance(potelets, s * 5.3, 0.45, z - i * 1.4, 0, 1);
  instancier(scene, new THREE.CylinderGeometry(0.06, 0.06, 0.9, 8), mats.noir, potelets);

  // Panneaux de signalétique aux croisements.
  for (let z = -80; z >= -320; z -= 80) {
    const tex = textureEnseigne('Plan du campus', '#26303a', '#dfe6ea', 512, 256);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.75), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, side: THREE.DoubleSide }));
    p.position.set(5.9, 1.5, z);
    p.rotation.y = -Math.PI / 2 - 0.4;
    scene.add(p);
    const pied = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.6, 8), mats.fonte);
    pied.position.set(5.9, 0.8, z);
    scene.add(pied);
  }

  // ---------------- Platanes ----------------
  // Tronc + 6 niveaux de branches : cylindres fusionnés, puis instanciés.
  const branches = [tr(new THREE.CylinderGeometry(0.2, 0.24, 4.6, 8), 0, 2.3, 0)];
  const rArbre = rng(42);
  for (let n = 0; n < 6; n++) {
    const a = (n / 6) * Math.PI * 2 + rArbre() * 0.5;
    const incl = 0.55 + rArbre() * 0.3;
    branches.push(
      tr(new THREE.CylinderGeometry(0.05, 0.11, 3.6, 6), Math.sin(a) * 1.15, 5.6, Math.cos(a) * 1.15,
        Math.cos(a) * incl, 0, -Math.sin(a) * incl),
    );
    branches.push(
      tr(new THREE.CylinderGeometry(0.02, 0.05, 2.6, 5), Math.sin(a) * 2.2, 7.3, Math.cos(a) * 2.2,
        Math.cos(a) * (incl + 0.35), 0, -Math.sin(a) * (incl + 0.35)),
    );
  }
  const arbreGeo = mergeGeometries(branches);
  const arbresMat = [], feuillesMat = [], feuillesCoul = [];
  const feuilleCoul = [new THREE.Color(0xa8642f), new THREE.Color(0x8f5a26), new THREE.Color(0xbf8438), new THREE.Color(0x77572c)];
  const arbrePos = [];
  for (let z = -34; z >= -382; z -= 48)
    for (const s of [-1, 1]) arbrePos.push([s * 7.1, z + (rand() - 0.5) * 5]);
  for (let i = 0; i < 10; i++) arbrePos.push([(rand() - 0.5) * 46, -392 - rand() * 10]); // parvis
  for (let i = 0; i < 8; i++) arbrePos.push([(rand() < 0.5 ? -1 : 1) * (20 + rand() * 22), -40 - rand() * 320]); // pelouses
  for (const [x, z] of arbrePos) {
    const ech = 0.9 + rand() * 0.25;
    const rot = rand() * Math.PI * 2;
    matriceInstance(arbresMat, x, 0, z, rot, ech);
    const nbFeuilles = Math.abs(z) < 460 ? 700 : 300;
    const pointsGuirlande = [];
    for (let k = 0; k <= 90; k++) {
      const a = k * 0.55, y = (k / 90) * 4.4;
      pointsGuirlande.push(x + Math.cos(a) * 0.26 * ech, y * ech, z + Math.sin(a) * 0.26 * ech);
    }
    for (let n = 0; n < 6; n++) {
      const a = (n / 6) * Math.PI * 2;
      for (let k = 1; k <= 16; k++) {
        const d = (k / 16) * 2.6;
        pointsGuirlande.push(x + Math.sin(a) * d * ech, (4.4 + d * 0.75) * ech, z + Math.cos(a) * d * ech);
      }
    }
    C.arbres.push({ x, z, echelle: ech, pointsGuirlande: new Float32Array(pointsGuirlande) });
    for (let f = 0; f < nbFeuilles; f++) {
      const a = rand() * Math.PI * 2, b = Math.acos(2 * rand() - 1), r = 3.9 * Math.cbrt(rand());
      const fx = x + r * Math.sin(b) * Math.cos(a) * ech;
      const fy = 8.6 * ech + r * Math.cos(b) * 0.55 * ech;
      const fz = z + r * Math.sin(b) * Math.sin(a) * ech;
      matriceInstance(feuillesMat, fx, fy, fz, rand() * Math.PI, [0.8 + rand() * 0.7, 0.8 + rand() * 0.7, 1], rand() * 1.2 - 0.6, rand() * 1.2 - 0.6);
      feuillesCoul.push(feuilleCoul[Math.floor(rand() * feuilleCoul.length)]);
    }
  }
  instancier(scene, arbreGeo, mats.tronc, arbresMat);
  C.feuilles = instancier(scene, new THREE.PlaneGeometry(0.15, 0.15), mats.feuille, feuillesMat, feuillesCoul);

  // ---------------- Sapins de Noël sur les trottoirs ----------------
  const sapinGeo = mergeGeometries([
    tr(new THREE.CylinderGeometry(0.09, 0.12, 0.7, 7), 0, 0.35, 0),
    tr(new THREE.ConeGeometry(1.25, 1.9, 10), 0, 1.6, 0),
    tr(new THREE.ConeGeometry(0.95, 1.6, 10), 0, 2.7, 0),
    tr(new THREE.ConeGeometry(0.6, 1.3, 10), 0, 3.75, 0),
  ]);
  const sapins = [], boules = [], boulesCoul = [], etoilesSapin = [];
  const bacGeo = new THREE.BoxGeometry(1.1, 0.55, 1.1);
  const bacs = [];
  for (let z = -22; z >= -386; z -= 48) {
    for (const s of [-1, 1]) {
      const x = s * 6.6, zz = z - 12;
      matriceInstance(sapins, x, 0.55, zz, rand() * 3, 1);
      matriceInstance(bacs, x, 0.27, zz, 0, 1);
      matriceInstance(etoilesSapin, x, 4.95, zz, 0, 1);
      for (let b = 0; b < 26; b++) {
        const a = rand() * Math.PI * 2, y = 1 + rand() * 3.2, r = Math.max(0.15, 1.25 - (y - 0.8) * 0.3);
        matriceInstance(boules, x + Math.cos(a) * r, y, zz + Math.sin(a) * r, 0, 1);
        boulesCoul.push(rand() < 0.5 ? new THREE.Color(0xa02318) : new THREE.Color(0xc9a227));
      }
      C.arbres.push({ x, z: zz, echelle: 1, pointsGuirlande: new Float32Array(0), sapin: true });
    }
  }
  instancier(scene, sapinGeo, mats.sapin, sapins);
  instancier(scene, bacGeo, mats.bois, bacs);
  instancier(scene, new THREE.SphereGeometry(0.05, 8, 6), mats.blanc, boules, boulesCoul);
  instancier(scene, new THREE.OctahedronGeometry(0.14), mats.or, etoilesSapin);

  // ---------------- Guirlandes et flocons au-dessus de l'allée ----------------
  const ampoulesMat = [], ampoulesCoul = [];
  const ampoule = (x, y, z, type, phase) => {
    matriceInstance(ampoulesMat, x, y, z, 0, 1);
    ampoulesCoul.push(new THREE.Color(0xd8d2c2));
    C.ampoulesMeta.push({ type, phase });
  };
  const filMat = mats.noir;
  let motif = 0;
  for (let z = -24; z >= -384; z -= 48, motif++) {
    if (motif % 2 === 1) {
      // --- Flocon (centre à 10 m, 4,5 m de large) ---
      const cx = 0, cy = 10, rMax = 2.25;
      for (let b = 0; b < 6; b++) {
        const a = (b / 6) * Math.PI * 2;
        const dx = Math.cos(a), dy = Math.sin(a);
        for (let d = 0.15; d <= rMax; d += 0.11) ampoule(cx + dx * d, cy + dy * d, z, 'flocon', d * 2 + b);
        for (let p = 0; p < 3; p++) {
          const base = 0.7 + p * 0.55, lb = 0.62 - p * 0.16;
          for (const sgn of [-1, 1]) {
            const a2 = a + sgn * 0.72;
            for (let d = 0.08; d <= lb; d += 0.09)
              ampoule(cx + dx * base + Math.cos(a2) * d, cy + dy * base + Math.sin(a2) * d, z, 'flocon', d * 3 + b + p);
          }
        }
      }
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2;
        ampoule(cx + Math.cos(a) * 0.28, cy + Math.sin(a) * 0.28, z, 'flocon', k);
      }
      for (const sx of [-3.6, 3.6]) // petites étoiles dorées
        for (let k = 0; k <= 20; k++) {
          const a = (k / 20) * Math.PI * 2, rr = 0.35 * (k % 2 === 0 ? 1 : 0.45);
          ampoule(cx + sx + Math.cos(a) * rr, cy + Math.sin(a) * rr, z, 'etoile', k * 0.4);
        }
      const fil = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 3.4, 4), filMat);
      fil.position.set(cx, cy + rMax + 1.6, z);
      scene.add(fil);
    } else {
      // --- Guirlande d'étoiles : courbe en deux vagues, point bas à 7 m ---
      const points = [];
      for (let x = -7.6; x <= 7.6; x += 0.12) {
        const y = 8.6 - Math.cos((x / 7.6) * Math.PI) * 1.1 - Math.cos((x / 7.6) * Math.PI * 3) * 0.35;
        points.push(new THREE.Vector3(x, y, z));
        ampoule(x, y, z, 'guirlande', x * 0.7);
        if (Math.round((x + 7.6) / 0.45) !== Math.round((x + 7.6 - 0.12) / 0.45)) {
          const nb = 3 + Math.floor(rand() * 7);
          for (let s = 1; s <= nb; s++) ampoule(x, y - s * 0.11, z, 'guirlande', x + s);
        }
      }
      const courbe = new THREE.CatmullRomCurve3(points);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(courbe, 40, 0.012, 4), filMat);
      scene.add(tube);
      // Trois étoiles : 2,2 m au centre, 1,3 m sur les côtés (contour d'ampoules).
      for (const [ex, taille] of [[0, 1.1], [-4.4, 0.65], [4.4, 0.65]]) {
        const ey = 8.6 - Math.cos((ex / 7.6) * Math.PI) * 1.1;
        const sommets = [];
        for (let k = 0; k < 10; k++) {
          const a = -Math.PI / 2 + (k / 10) * Math.PI * 2;
          const rr = k % 2 === 0 ? taille : taille * 0.45;
          sommets.push([ex + Math.cos(a) * rr, ey - 1.2 + Math.sin(a) * rr]);
        }
        for (let k = 0; k < 10; k++) {
          const [x1, y1] = sommets[k], [x2, y2] = sommets[(k + 1) % 10];
          const n = 7;
          for (let s = 0; s < n; s++) ampoule(x1 + ((x2 - x1) * s) / n, y1 + ((y2 - y1) * s) / n, z, 'etoile', k + s * 0.3);
        }
      }
    }
  }
  C.ampoules = instancier(scene, new THREE.SphereGeometry(0.032, 8, 6),
    new THREE.MeshStandardMaterial({ color: 0xd8d2c2, roughness: 0.4 }), ampoulesMat, ampoulesCoul);

  // ---------------- Terrasse de la cafétéria (ouest, z ≈ -120) ----------------
  const tableGeo = mergeGeometries([
    tr(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 14), 0, 0.72, 0),
    tr(new THREE.CylinderGeometry(0.04, 0.04, 0.72, 8), 0, 0.36, 0),
    tr(new THREE.CylinderGeometry(0.26, 0.3, 0.04, 12), 0, 0.02, 0),
  ]);
  const tables = [], chaises = [], parasols = [];
  const chaiseGeo = mergeGeometries([
    tr(new THREE.BoxGeometry(0.42, 0.05, 0.42), 0, 0.45, 0),
    tr(new THREE.BoxGeometry(0.42, 0.5, 0.05), 0, 0.72, -0.2),
    tr(new THREE.BoxGeometry(0.04, 0.45, 0.04), -0.18, 0.22, -0.18),
    tr(new THREE.BoxGeometry(0.04, 0.45, 0.04), 0.18, 0.22, -0.18),
    tr(new THREE.BoxGeometry(0.04, 0.45, 0.04), -0.18, 0.22, 0.18),
    tr(new THREE.BoxGeometry(0.04, 0.45, 0.04), 0.18, 0.22, 0.18),
  ]);
  C.tablesTerrasse = [];
  for (let r = 0; r < 2; r++)
    for (let i = 0; i < 5; i++) {
      const x = -11.5 + r * 2.6, z = -128 + i * 3.4;
      matriceInstance(tables, x, 0, z, 0, 1);
      C.tablesTerrasse.push([x, z]);
      for (let c = 0; c < 3; c++) {
        const a = (c / 3) * Math.PI * 2 + rand();
        matriceInstance(chaises, x + Math.cos(a) * 0.75, 0, z + Math.sin(a) * 0.75, -a + Math.PI / 2, 1);
      }
      if (i % 2 === 0) matriceInstance(parasols, x, 0, z, 0, 1);
    }
  instancier(scene, tableGeo, mats.blanc, tables);
  instancier(scene, chaiseGeo, mats.fonte, chaises);
  const parasolGeo = mergeGeometries([
    tr(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 6), 0, 1.15, 0),
    tr(new THREE.ConeGeometry(1.25, 0.4, 10), 0, 2.25, 0),
  ]);
  instancier(scene, parasolGeo, mats.rouge, parasols);

  // Étal de fleurs devant la cafétéria + bacs de buis.
  const buis = [];
  for (let i = 0; i < 6; i++) matriceInstance(buis, -13.4, 0.35, -130 + i * 3.2, 0, 1);
  instancier(scene, new THREE.BoxGeometry(0.7, 0.7, 0.7), mats.sapin, buis);

  // ---------------- Parking : voitures instanciées ----------------
  const voitureGeo = mergeGeometries([
    tr(new THREE.BoxGeometry(1.76, 0.55, 4.3), 0, 0.55, 0),
    tr(new THREE.BoxGeometry(1.6, 0.5, 2.2), 0, 1.05, -0.2),
    tr(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 12), -0.82, 0.33, 1.35, 0, 0, Math.PI / 2),
    tr(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 12), 0.82, 0.33, 1.35, 0, 0, Math.PI / 2),
    tr(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 12), -0.82, 0.33, -1.35, 0, 0, Math.PI / 2),
    tr(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 12), 0.82, 0.33, -1.35, 0, 0, Math.PI / 2),
  ]);
  const voituresMat = [], voituresCoul = [];
  const coulVoitures = [0x22262b, 0x3a3f46, 0x1d2a44, 0xd9d9d6, 0x4a4f55, 0x22262b];
  for (let i = 0; i < 14; i++) {
    const x = 16 + (i % 2) * 7, z = -12 + Math.floor(i / 2) * 7.5;
    matriceInstance(voituresMat, x, 0, z, Math.PI / 2, 0.95 + rand() * 0.15);
    voituresCoul.push(new THREE.Color(i === 7 ? 0x8e2320 : coulVoitures[i % coulVoitures.length]));
  }
  C.voituresParking = instancier(scene, voitureGeo,
    new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.2 }), voituresMat, voituresCoul);

  // ---------------- Navette du campus (animée) ----------------
  const navette = new THREE.Group();
  const caisse = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.2, 8), mats.navette);
  caisse.position.y = 1.55;
  navette.add(caisse);
  const vitresN = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.95, 7.4), mats.verreFonce);
  vitresN.position.y = 1.95;
  navette.add(vitresN);
  C.navetteVitres = vitresN;
  const rouesN = [];
  for (const [rx, rz] of [[-1.15, 2.6], [1.15, 2.6], [-1.15, -2.6], [1.15, -2.6]]) {
    const roue = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 14), mats.noir);
    roue.rotation.z = Math.PI / 2;
    roue.position.set(rx, 0.42, rz);
    navette.add(roue);
    rouesN.push(roue);
  }
  navette.position.set(10.4, 0, 20);
  scene.add(navette);
  C.navette = navette;
  C.surTick.push((dt) => {
    // Circuit : descente x = 10,4 (vers -Z), retour x = 12,8, demi-tours aux extrémités.
    const n = navette;
    if (n.userData.sens === undefined) { n.userData.sens = -1; n.userData.phase = 'route'; n.userData.attente = 0; }
    const v = 6.5;
    if (n.userData.phase === 'route') {
      n.position.z += n.userData.sens * v * dt;
      n.rotation.y = n.userData.sens < 0 ? Math.PI : 0;
      for (const r of rouesN) r.rotation.x += (v * dt) / 0.42 * n.userData.sens;
      if (n.position.z < -384 || n.position.z > 26) { n.userData.phase = 'demi-tour'; n.userData.attente = 0; }
    } else {
      n.userData.attente += dt;
      const xCible = n.userData.sens < 0 ? 12.8 : 10.4;
      n.position.x += (xCible - n.position.x) * Math.min(1, dt * 1.6);
      n.rotation.y += dt * 1.4 * (n.userData.sens < 0 ? 1 : -1);
      if (n.userData.attente > 2.4) {
        n.userData.sens *= -1;
        n.rotation.y = n.userData.sens < 0 ? Math.PI : 0;
        n.userData.phase = 'route';
      }
    }
  });

  // ---------------- Ville lointaine et annexes ----------------
  const villeMat = [], toitsMat = [];
  for (let i = 0; i < 800; i++) {
    const a = rand() * Math.PI * 2, d = 190 + rand() * 1100;
    const x = Math.cos(a) * d, z = Math.sin(a) * d - 200;
    if (Math.abs(x) < 60 && z < 60 && z > -520) continue; // pas dans le campus
    const h = 10 + rand() * 26, l = 14 + rand() * 22;
    matriceInstance(villeMat, x, h / 2, z, rand() * Math.PI, [l, h, l]);
    matriceInstance(toitsMat, x, h + 0.4, z, 0, [l * 1.02, 0.8, l * 1.02]);
  }
  instancier(scene, new THREE.BoxGeometry(1, 1, 1), mats.pierreSombre, villeMat);
  instancier(scene, new THREE.BoxGeometry(1, 1, 1), mats.zinc, toitsMat);
  const annexes = [];
  for (let i = 0; i < 26; i++) {
    const s = i % 2 === 0 ? -1 : 1;
    matriceInstance(annexes, s * (44 + rand() * 30), 5 + rand() * 4, -30 - rand() * 340, rand() * 0.6 - 0.3, [16 + rand() * 14, 10 + rand() * 8, 14 + rand() * 10]);
  }
  instancier(scene, new THREE.BoxGeometry(1, 1, 1), mats.pierre, annexes);

  // ---------------- Personnage joueur provisoire (remplacé à l'étape 2) ----------------
  const joueur = new THREE.Group();
  const corpsJ = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.85, 4, 10), mats.rouge);
  corpsJ.position.y = 1.02;
  joueur.add(corpsJ);
  const teteJ = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), mats.blanc);
  teteJ.position.y = 1.78;
  joueur.add(teteJ);
  joueur.position.copy(C.joueur.pos);
  scene.add(joueur);
  C.joueur.mesh = joueur;
}
