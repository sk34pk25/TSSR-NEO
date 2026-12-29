# Securite et confidentialite

## Confidentialite

- Aucune publicite, aucun traqueur, aucune analyse comportementale.
- Le mode invite ne demande aucune identite.
- La progression reste sur l appareil, dans IndexedDB, tant que l utilisateur ne demande rien d autre.
- La telemetrie technique (cadence, erreurs de chargement) reste locale. Aucun point de collecte
  distant n est configure, et le reglage correspondant l indique explicitement.
- L export et l import de progression sont a la main de l utilisateur, dans un format lisible et verifie.

## Limites strictes de la simulation

La plateforme **ne scanne jamais** la machine reelle du joueur et **n accede jamais** a son reseau local.
Tout l inventaire, toutes les adresses et tous les equipements affiches proviennent du monde simule.

## Orientation defensive

Le contenu de securite est exclusivement defensif : durcissement, segmentation, gestion des
privileges, journaux, detection d anomalie, reponse a incident, remediation, sauvegarde et
restauration, investigation. Aucune technique offensive n est enseignee ni outillee.

## Secrets

Aucun secret n est present dans le depot. Lorsque Supabase sera active :

- seules l URL du projet et la cle publique anonyme pourront figurer cote client ;
- aucune cle de service ne doit jamais apparaitre dans le code de l application ;
- la securite au niveau des lignes est obligatoire et testee ;
- le frontal n est jamais considere comme une source d autorite pour les permissions.

## Integrite des donnees

Les sauvegardes et les exports sont scelles par une empreinte verifiee au chargement. Un fichier
altere est refuse avec une raison lisible plutot que charge silencieusement.

Les ecritures de stockage sont transactionnelles : une transaction interrompue ne laisse jamais un
etat partiel visible.

## Reprise apres incident

Un marqueur de session ouverte permet de detecter un arret anormal. Au redemarrage, la plateforme
propose l etat coherent le plus recent, et se rabat sur le dernier point de controle sain si la
sauvegarde automatique est corrompue.


---

## Ressources chargees depuis l'exterieur (mise a jour du 2026-12-29)

Le coeur de l'application ne fait aucun appel reseau : il est servi statiquement et le service
worker ne repond qu'avec le cache du site. Une exception existe depuis decembre 2026 :

- **Dialogue libre des personnages** (`apps/web/src/llm/moteur-local.ts`) : au premier usage, le
  navigateur telecharge la bibliotheque `@huggingface/transformers@4.3.2` depuis
  `cdn.jsdelivr.net`, puis le modele libre `onnx-community/Qwen3-0.6B-ONNX-OPT` depuis Hugging
  Face (environ 355 Mo en WebGPU, 403 Mo en repli WASM, mis en cache par le navigateur).
- **L'inference a lieu entierement dans le navigateur** (worker isole) : les questions saisies,
  la memoire des personnages (`localStorage`, par personnage) et les reponses ne sont envoyees
  a aucun service distant. Seuls les telechargements techniques ci-dessus sortent de l'appareil.
- Aucune autre ressource externe n'est referencee par l'application : images, modeles 3D et
  mini Linux v86 sont servis par le site.

Cette section precise, sans les contredire, les affirmations « aucun point de collecte distant »
et « aucune donnee personnelle collectee » ci-dessus.
