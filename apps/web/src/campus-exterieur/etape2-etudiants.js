// Étape 2 (suite) — Étudiants figurants dessinés procéduralement.
// Aucun fichier passants.glb n'existe : les figurants sont assemblés en
// pièces simples instanciées (manteau, tête, jambes, bras, parapluie),
// en vêtements d'hiver sombres, avec une marche à balancement opposé
// jambes/bras et des pieds qui ne glissent pas (phase liée à la vitesse).
import * as THREE from 'three';
import { rng } from './scene-commune.js';

const NB_MARCHE = 330;
const NB_ATTENTE = 46;
const NB_ASSIS = 24;
const TOTAL = NB_MARCHE + NB_ATTENTE + NB_ASSIS;

const dummy = new THREE.Object3D();
function poser(mesh, i, x, y, z, ry = 0, rx = 0, rz = 0, echelle = 1) {
  dummy.position.set(x, y, z);
  dummy.rotation.set(rx, ry, rz);
  dummy.scale.setScalar(echelle);
  dummy.updateMatrix();
  mesh.setMatrixAt(i, dummy.matrix);
}

export function construireEtudiants(C) {
  const { scene } = C;
  const rand = rng(4242);

  const matManteau = new THREE.MeshStandardMaterial({ roughness: 0.92 });
  const matTete = new THREE.MeshStandardMaterial({ roughness: 0.65 });
  const matJambe = new THREE.MeshStandardMaterial({ roughness: 0.95, color: 0x23252a });
  const matParapluie = new THREE.MeshStandardMaterial({ roughness: 0.55 });

  const geoManteau = new THREE.CapsuleGeometry(0.17, 0.78, 3, 10);
  const geoTete = new THREE.SphereGeometry(0.115, 10, 8);
  const geoJambe = new THREE.BoxGeometry(0.11, 0.82, 0.13);
  geoJambe.translate(0, -0.41, 0); // pivot à la hanche
  const geoBras = new THREE.BoxGeometry(0.07, 0.6, 0.09);
  geoBras.translate(0, -0.3, 0); // pivot à l'épaule
  const geoCanopy = new THREE.ConeGeometry(0.58, 0.17, 10);
  const geoManche = new THREE.CylinderGeometry(0.014, 0.014, 0.8, 6);

  const manteaux = new THREE.InstancedMesh(geoManteau, matManteau, TOTAL);
  const tetes = new THREE.InstancedMesh(geoTete, matTete, TOTAL);
  const jambes = new THREE.InstancedMesh(geoJambe, matJambe, TOTAL * 2);
  const bras = new THREE.InstancedMesh(geoBras, matManteau, TOTAL * 2);
  const canopies = new THREE.InstancedMesh(geoCanopy, matParapluie, TOTAL);
  const manches = new THREE.InstancedMesh(geoManche, matJambe, TOTAL);
  for (const m of [manteaux, tetes, jambes, bras, canopies, manches]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    scene.add(m);
  }

  const coulManteaux = [0x17181c, 0x23252b, 0x1b2740, 0x2c2f36, 0x3a3f47, 0x101318, 0x40222a, 0x27332a];
  const coulPeaux = [0xc9a186, 0xa97a5c, 0x8a5f43, 0xe0bda0, 0x6f4a30];
  const coulParapluies = [0x14161a, 0x1d2a44, 0x3d1520, 0x20301f, 0x2c2c30];

  const etudiants = [];
  const voies = [-4.3, -3.3, -2.1, -0.9, 0.9, 2.1, 3.3, 4.3, -5.7, 5.7];
  for (let i = 0; i < NB_MARCHE; i++) {
    const sens = rand() < 0.5 ? -1 : 1;
    etudiants.push({
      mode: 'marche',
      x: voies[Math.floor(rand() * voies.length)] + (rand() - 0.5) * 0.5,
      z: 14 - rand() * 400,
      sens,
      vitesse: 0.9 + rand() * 0.6,
      phase: rand() * Math.PI * 2,
      taille: 0.94 + rand() * 0.12,
      parapluie: rand() < 0.55,
    });
  }
  for (let i = 0; i < NB_ATTENTE; i++) {
    const cote = rand() < 0.5 ? -1 : 1;
    etudiants.push({
      mode: 'attente',
      x: cote * (12.6 + rand() * 1.2),
      z: -30 - rand() * 340,
      sens: cote > 0 ? 1 : -1, // face au bâtiment
      vitesse: 0,
      phase: rand() * Math.PI * 2,
      taille: 0.94 + rand() * 0.12,
      parapluie: rand() < 0.3,
    });
  }
  const tables = C.tablesTerrasse || [];
  for (let i = 0; i < NB_ASSIS; i++) {
    const [tx, tz] = tables[i % Math.max(1, tables.length)] || [-11, -120];
    const a = rand() * Math.PI * 2;
    etudiants.push({
      mode: 'assis',
      x: tx + Math.cos(a) * 0.78,
      z: tz + Math.sin(a) * 0.78,
      sens: 0,
      cap: -a + Math.PI, // tourné vers la table
      vitesse: 0,
      phase: rand() * Math.PI * 2,
      taille: 0.94 + rand() * 0.12,
      parapluie: false,
    });
  }
  for (let i = 0; i < TOTAL; i++) {
    manteaux.setColorAt(i, new THREE.Color(coulManteaux[Math.floor(rand() * coulManteaux.length)]));
    tetes.setColorAt(i, new THREE.Color(coulPeaux[Math.floor(rand() * coulPeaux.length)]));
    bras.setColorAt(i * 2, manteaux.instanceColor ? new THREE.Color(0xffffff) : new THREE.Color());
    canopies.setColorAt(i, new THREE.Color(coulParapluies[Math.floor(rand() * coulParapluies.length)]));
  }
  // Les bras prennent la couleur du manteau (même matière instanciée teintée).
  for (let i = 0; i < TOTAL; i++) {
    const c = new THREE.Color();
    manteaux.getColorAt(i, c);
    bras.setColorAt(i * 2, c);
    bras.setColorAt(i * 2 + 1, c);
  }
  manteaux.instanceColor.needsUpdate = true;
  tetes.instanceColor.needsUpdate = true;
  bras.instanceColor.needsUpdate = true;
  canopies.instanceColor.needsUpdate = true;

  const positions = new Float32Array(TOTAL * 3);
  C.etudiantsPositions = positions;
  C.etudiantsMeshes = { manteaux, tetes, jambes, bras, canopies, manches };

  C.surTick.push((dt, t) => {
    const zj = C.joueur.pos.z;
    for (let i = 0; i < TOTAL; i++) {
      const e = etudiants[i];
      const s = e.taille;
      if (e.mode === 'marche') {
        e.z += e.sens * e.vitesse * dt;
        // Recyclage : loin derrière → loin devant (densité autour du joueur).
        if (e.z > zj + 30) e.z -= 330;
        if (e.z < zj - 330) e.z += 330;
        if (e.z < -392) { e.z = -392; e.sens = 1; }
        if (e.z > 14) { e.z = 14; e.sens = -1; }
        e.phase += dt * e.vitesse * 3.6;
        const bal = Math.sin(e.phase);
        const bob = Math.abs(Math.cos(e.phase)) * 0.035;
        const ry = e.sens < 0 ? Math.PI : 0;
        poser(manteaux, i, e.x, 0.98 * s + bob, e.z, ry, 0.05 * bal, 0, s);
        poser(tetes, i, e.x, (1.66 + bob) * s, e.z, ry, 0, 0, s);
        poser(jambes, i * 2, e.x - 0.09 * s, 0.84 * s, e.z, ry, bal * 0.55, 0, s);
        poser(jambes, i * 2 + 1, e.x + 0.09 * s, 0.84 * s, e.z, ry, -bal * 0.55, 0, s);
        // Bras : celui du parapluie reste levé, l'autre balance.
        poser(bras, i * 2, e.x - 0.25 * s, 1.4 * s, e.z, ry, -bal * 0.4, 0.08, s);
        if (e.parapluie) {
          poser(bras, i * 2 + 1, e.x + 0.25 * s, 1.4 * s, e.z, ry, -0.55, -0.1, s);
          poser(canopies, i, e.x + 0.25 * s, 2.06 * s + bob, e.z, 0, 0.1, 0, s);
          poser(manches, i, e.x + 0.25 * s, 1.68 * s + bob, e.z, 0, 0.1, 0, s);
        } else {
          poser(bras, i * 2 + 1, e.x + 0.25 * s, 1.4 * s, e.z, ry, bal * 0.4, -0.08, s);
          poser(canopies, i, 0, -5, 0, 0, 0, 0, 0.001);
          poser(manches, i, 0, -5, 0, 0, 0, 0, 0.001);
        }
      } else if (e.mode === 'attente') {
        const sway = Math.sin(t * 0.7 + e.phase) * 0.02;
        const ry = e.sens > 0 ? -Math.PI / 2 : Math.PI / 2;
        poser(manteaux, i, e.x, 0.98 * s, e.z, ry, 0, sway, s);
        poser(tetes, i, e.x, 1.66 * s, e.z, ry, 0, sway, s);
        poser(jambes, i * 2, e.x, 0.84 * s, e.z - 0.09, ry, 0, 0, s);
        poser(jambes, i * 2 + 1, e.x, 0.84 * s, e.z + 0.09, ry, 0, 0, s);
        poser(bras, i * 2, e.x, 1.4 * s, e.z - 0.25 * s, ry, 0, 0.08, s);
        poser(bras, i * 2 + 1, e.x, 1.4 * s, e.z + 0.25 * s, ry, 0, -0.08, s);
        poser(canopies, i, 0, -5, 0, 0, 0, 0, 0.001);
        poser(manches, i, 0, -5, 0, 0, 0, 0, 0.001);
      } else {
        // Assis : siège à 45 cm, tourné vers la table.
        const ry = e.cap;
        poser(manteaux, i, e.x, 0.86 * s, e.z, ry, 0.12, 0, s);
        poser(tetes, i, e.x, 1.36 * s, e.z, ry, 0, 0, s);
        const fx = Math.sin(ry), fz = Math.cos(ry);
        poser(jambes, i * 2, e.x - 0.09 * s + fx * 0.1, 0.48, e.z + fz * 0.1, ry, -1.25, 0, s);
        poser(jambes, i * 2 + 1, e.x + 0.09 * s + fx * 0.1, 0.48, e.z + fz * 0.1, ry, -1.25, 0, s);
        poser(bras, i * 2, e.x - 0.25 * s, 1.12 * s, e.z, ry, -0.5, 0.1, s);
        poser(bras, i * 2 + 1, e.x + 0.25 * s, 1.12 * s, e.z, ry, -0.5, -0.1, s);
        poser(canopies, i, 0, -5, 0, 0, 0, 0, 0.001);
        poser(manches, i, 0, -5, 0, 0, 0, 0, 0.001);
      }
      positions[i * 3] = e.x;
      positions[i * 3 + 1] = 0;
      positions[i * 3 + 2] = e.z;
    }
    for (const m of [manteaux, tetes, jambes, bras, canopies, manches]) m.instanceMatrix.needsUpdate = true;
  });
}
