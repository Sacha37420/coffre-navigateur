# Feuille de route — coffre-navigateur

Extension de navigateur (Chrome, Edge, Firefox) qui garde les mots de passe de l'utilisateur,
**chiffrés dans le navigateur**, et les dépose dans son espace personnel de `storage` du lab. La
clé de chiffrement vit dans un fichier que l'utilisateur garde sur une clé USB ; elle ne passe
jamais par Internet. Format des fichiers : `docs/FORMAT.md` (fait foi).

Décisions du propriétaire (2026-11-18) :
- aucun nouveau service : seule l'extension est construite ; `storage` est utilisé tel quel ;
- l'extension s'ouvre à tout compte rattaché au lab (membre d'au moins un groupe) ;
- la clé est chargée à la main par l'utilisateur, à partir de sa clé USB, avec un mode d'emploi
  détaillé ; il est très fortement déconseillé de l'envoyer par Internet ;
- deux réglages côté serveur acceptés : un client Keycloak pour l'extension et son ajout à
  `KEYCLOAK_TRUSTED_CLIENTS` de `storage`.

## Commande de test
npm test

## Lot 1 — Socle : format, chiffrement, générateur, squelette d'extension   ·   statut : livré
**Objectif :** contrat de format écrit et versionné ; bibliothèque de chiffrement et générateur
testés ; une extension qui se charge dans les trois navigateurs avec le générateur dans la popup.
**Tâches :**
- [x] `docs/FORMAT.md` v1 : fichier de clé, enveloppe d'entrée, descripteur public, limites
- [x] `src/lib/crypto.js` : PBKDF2-SHA256 600 000 itérations → AES-256-GCM, clé non extractible,
  données associées liant format, version, clé et id ; erreurs à code fixe
- [x] `src/lib/generator.js` : tirage uniforme par rejet, une famille de chaque, mélange
- [x] Manifeste MV3 commun, `scripts/build.mjs` → `dist/chrome` (Chrome et Edge), `dist/firefox`
- [x] Popup : générateur, copie, presse-papiers vidé au bout de 30 s
**Tests à passer avant de clore le lot :**
- [x] `npm test` : 21 tests (chiffrement aller-retour, mauvaise phrase, fichier altéré, itérations
  abaissées, enveloppe d'un autre coffre ou sous un autre id, clé non extractible, générateur)
- [x] `npm run build && node scripts/essai-chromium.cjs` : extension chargée dans Chromium, popup sans erreur
**Vérifié le :** 2026-11-18 — `npm test` 21/21 ; essai Chromium (Playwright, Chromium du conteneur)
sans erreur de console. Firefox et Edge non essayés (pas de navigateur ici).

## Lot 2 — Créer, importer, déverrouiller le coffre (local)   ·   statut : livré
**Objectif :** l'utilisateur crée son coffre, enregistre son fichier de clé sur USB, l'importe
dans un autre navigateur, déverrouille et verrouille — sans serveur.
**Tâches :**
- [x] Page de gestion (`pages/coffre.html`, page d'options) : « Créer mon coffre » / « J'ai déjà un fichier de clé »
- [x] Création en trois étapes : phrase de passe (deux fois, indicateur de solidité, phrase faible
  refusée) ; enregistrement (« Enregistrer sur la clé USB… » par sélecteur de fichier sous
  Chrome/Edge, téléchargement sinon, consignes pour sortir le fichier de « Téléchargements ») ;
  vérification obligatoire d'une copie relue depuis la clé USB + deux cases à cocher. Rien n'est
  installé avant « Terminer »
- [x] Import : choix du fichier, phrase de passe, contrôle du format ; mauvaise phrase ⇒ rien d'installé
- [x] Fichier de clé (chiffré) en `storage.local` ; clé déverrouillée en `storage.session` seulement
  (docs/FORMAT.md §5) ; verrouillage après inactivité (1 min à 4 h, 15 min par défaut), échéance
  repoussée à chaque usage, alarme qui efface la clé même popup fermée
- [x] Changer de phrase de passe (nouveau fichier téléchargé), refaire une copie, retirer le coffre du navigateur
- [x] Popup : état du coffre (configurer / déverrouiller / verrouiller) au-dessus du générateur
- [x] Guide intégré (`pages/guide.html`) : principe, création, clé USB pas à pas, autre
  navigateur, quotidien, changement de phrase, pertes, interdits
- [x] Permissions ajoutées : `storage` (fichier de clé, réglages, session), `alarms` (verrouillage
  automatique même popup fermée). Processus de fond : seulement le verrouillage
**Tests à passer avant de clore le lot :**
- [x] `npm test` : 35 tests (dont 14 sur l'état du coffre : installation, mauvaise phrase,
  expiration glissante, alarme, autre coffre, changement de phrase, retrait ; solidité de la phrase)
- [x] `npm run essai` : 25 contrôles dans Chromium — création complète avec téléchargement réel et
  vérification de copie, contenu exact de `storage.local`/`storage.session`, phrase écrite nulle
  part, alarme planifiée, popup verrouiller/déverrouiller, mauvaise phrase, verrouillage à
  échéance, import dans un second profil, retrait ; aucune erreur de console
**Vérifié le :** 2026-11-18 — `npm test` 35/35 ; `npm run essai` 25/25 (Chromium du conteneur,
Playwright). Non essayés : Firefox et Edge, et le bouton « Enregistrer sur la clé USB… » (sélecteur
natif, non pilotable en essai automatique) — à vérifier à la main au lot 6.

## Lot 3 — Connexion au lab et synchronisation par `storage`   ·   statut : en cours
**Objectif :** les entrées chiffrées sont déposées dans `coffre/v1/` de l'espace personnel et
récupérées sur un autre navigateur.
**Décision du propriétaire (2026-11-18) :** installation en mode développeur ; identifiant
Chrome/Edge fixé par la clé publique du manifeste (`kainmmlggnfinglcapceocelpngjhnol`), Firefox par
son id (`coffre-navigateur@lab.local`). Les identifiants des boutiques s'ajouteront au client plus tard.
**Réglages serveur faits le 2026-11-21** (rapport du propriétaire) : client `coffre-navigateur`
public, PKCE S256, deux URI de retour, mapper `groups`, flow `require-coffre-navigateur` conforme au
Verrou 1, rôle attribué aux 8 groupes (aucun écart avec `oauth-hub`) ; `coffre-navigateur` ajouté à
`KEYCLOAK_TRUSTED_CLIENTS` de `storage` ; images identiques avant/après redémarrage. Constats :
`storage` répond 403 (pas 401) sans jeton ; le script a posé les origines des extensions en
`webOrigins` (sans effet pour l'extension, qui n'utilise pas CORS).
**Reste :** l'essai réel de l'extension contre le lab, par le propriétaire (Chrome ou Edge, puis Firefox
pour confirmer son adresse de retour).
**Tâches :**
- [x] Adresse du lab saisie par l'utilisateur (https seulement ; http admis pour la seule boucle
  locale, pour les essais) ; accès à cette seule origine demandé à ce moment
  (`optional_host_permissions`), jamais `<all_urls>` d'office
- [x] Connexion Keycloak par le processus de fond : `identity.launchWebAuthFlow`, code + PKCE S256,
  `state` vérifié ; jetons en `storage.session` seulement ; rafraîchissement, puis reconnexion
  silencieuse (`prompt=none`), puis demande à l'utilisateur ; déconnexion avec révocation
- [x] Client `storage` : `/api/me/` (nom de l'espace), liste, dépôt, lecture, suppression ; Bearer seulement ;
  erreurs à message fixe
- [x] Descripteur `coffre.json` : créé par le premier navigateur, refus de synchroniser avec une autre clé
- [x] Synchronisation : fusion par entrée (`updated` le plus récent), pierres tombales, cache local
  d'enveloppes ; une entrée disparue du serveur sans pierre tombale est **redéposée** (protection
  contre une suppression par une autre app) ; une enveloppe illisible est ignorée, jamais supprimée ;
  une enveloppe d'un autre coffre restée en cache n'est jamais envoyée ; un seul passage à la fois
  (`navigator.locks`)
- [x] Synchronisation au déverrouillage, à la demande et toutes les 10 min ; elle ne repousse
  **pas** le verrouillage automatique (`peekKey`)
- [x] Carte « Connexion au lab » dans la page de gestion ; adresse de retour affichée pour l'administrateur
- [x] Permissions ajoutées : `identity` (connexion Keycloak), `optional_host_permissions` (origine du
  lab, demandée au moment où l'utilisateur l'enregistre). CSP : `connect-src 'self' https:` + boucle
  locale (sans quoi aucun appel au lab ne part — constaté par l'essai)
- [x] Processus de fond : ne répond qu'aux pages de l'extension (`sender.id` et `sender.url` vérifiés)
- [x] Réglages serveur à appliquer par le propriétaire (commandes exactes dans le README) — faits le 2026-11-21
- [x] Jeton refusé par `storage` (403 comme 401) : renouvellement puis une seule nouvelle tentative
- [x] Adresse du lab préremplie depuis `config.local.json` (non versionné), intégrée à `dist/` par la construction
**Tests à passer avant de clore le lot :**
- [x] Tests unitaires : PKCE, URL d'autorisation, retour (`state`, erreur), adresse du lab, client
  `storage` (faux `fetch`), jetons (cache, rafraîchissement, silencieux), fusion (conflits, pierres
  tombales, entrée disparue, autre clé, enveloppe altérée ou déplacée, retour arrière, panne en cours d'envoi)
- [x] Essai Chromium contre un faux Keycloak + faux `storage` local (`scripts/faux-lab.cjs`) :
  connexion réelle par `launchWebAuthFlow`, deux profils, une entrée déposée par l'un apparaît chez
  l'autre, et l'inverse
- [ ] Essai réel contre le lab (par le propriétaire, après les réglages serveur)
**Vérifié le :** 2026-11-21 — `npm test` 63/63 ; `npm run essai` : création 25/25, synchronisation
17/17 (Chromium du conteneur, faux lab qui répond 403 comme le vrai, dont jeton révoqué en cours de
route) ; construction avec `config.local.json` : champ prérempli. Non essayés : Firefox, Edge, le vrai lab.

## Lot 3 bis — Paquets téléchargeables et publication automatique   ·   statut : en cours
**Objectif :** l'utilisateur télécharge l'extension depuis un lien du README, pour pouvoir faire
l'essai du lot 3 sans outil de développement.
**Décisions du propriétaire (2026-11-21) :** diffusion directe, sans boutique (Chrome et Edge en
mode développeur, Firefox signé par Mozilla en « non listé ») ; adresse du lab préremplie dans les
paquets publics (variable de dépôt GitHub `LAB_URL`, jamais dans le code) ; ce lot passe avant le
lot 4, par exception à « un seul lot en cours », parce que l'essai du lot 3 en a besoin.
**Constat :** Chrome pour Android n'accepte aucune extension (ni fichier, ni boutique) ; Edge pour
Android et Firefox pour Android ne les prennent que de leur boutique (Firefox Nightly/Bêta : fichier
signé). Le téléphone fera l'objet d'un lot à part.
**Tâches :**
- [x] `scripts/package.mjs` : `paquets/coffre-chrome-edge.zip` (Chrome et Edge, Linux et Windows, même
  fichier) et `paquets/coffre-firefox-non-signe.zip`
- [x] `LAB_URL` (environnement) prioritaire sur `config.local.json`, même contrôle
- [x] Manifeste Firefox : `data_collection_permissions` (exigé par Mozilla pour signer une nouvelle extension)
- [x] `.github/workflows/publication.yml` : sur une étiquette `v*`, tests, construction avec `LAB_URL`,
  signature Firefox si les secrets `AMO_JWT_ISSUER`/`AMO_JWT_SECRET` existent, publication des
  paquets sous des noms fixes (lien `releases/latest/download/…`)
- [x] README : section « Télécharger » avec les liens et l'installation pas à pas par navigateur
**Tests à passer avant de clore le lot :**
- [x] `npm run paquets` : les zip contiennent le manifeste attendu, l'identifiant Chrome inchangé, aucun
  fichier d'essai (`dist/essai`, faux lab) ni `config.local.json`
- [x] Paquet Chrome décompressé chargé dans Chromium (`npm run essai` sur le contenu du zip)
- [x] `web-ext lint` sans erreur sur le paquet Firefox (joué par le workflow le 2026-11-22)
- [x] Première publication réelle : v0.4.0 le 2026-11-22 (déclenchement manuel, accord du propriétaire ; le proxy de la session refuse de pousser une étiquette), lien Chrome/Edge du README vérifié (zip téléchargé : version 0.4.0, identifiant inchangé)
- [ ] Lien Firefox du README : attend les secrets Mozilla (`AMO_JWT_ISSUER`/`AMO_JWT_SECRET`) ; adresse préremplie : attend la variable `LAB_URL` (v0.4.0 publiée sans)
**Vérifié le :** 2026-11-21 — `npm test` 64/64 ; `npm run essai` 25/25 et 17/17 ; `npm run paquets`
avec `LAB_URL` : zip Chrome décompressé chargé dans Chromium (`EXT_DIR=…`, 25/25), identifiant
`kainmmlggnfinglcapceocelpngjhnol` conservé, adresse préremplie, aucun fichier d'essai dans les
paquets ; étape « version » du workflow simulée (v0.3.1 acceptée, v1.2 et latest refusées). Restent :
`web-ext lint` et la première publication réelle.

## Lot 4 — Gérer les entrées   ·   statut : livré
**Objectif :** ajouter, modifier, supprimer, rechercher, afficher et copier un mot de passe.
**Décision du propriétaire (2026-11-21) :** lot 4 lancé alors que les lots 3 et 3 bis attendent son
essai et la première publication (exception à « un seul lot en cours »), puis l'application Android.
**Tâches :**
- [x] Page « Mes mots de passe » (`pages/entrees.html`) : liste triée, recherche (nom, sites, identifiant ;
  sans tenir compte des accents ni de la casse), fiche d'entrée (nom, sites un par ligne, identifiant,
  mot de passe, notes), générateur intégré, enregistrement, suppression confirmée (pierre tombale)
- [x] Lien « Mes mots de passe » dans la page de gestion ; section du mode d'emploi
- [x] Popup déverrouillée : recherche, liste courte, copier l'identifiant / le mot de passe, ajouter, tout gérer
- [x] Afficher un mot de passe : redemande de la phrase de passe si le déverrouillage (ou la dernière
  confirmation) date de plus de 5 min ; masqué de nouveau après 30 s
- [x] Copier : presse-papiers vidé au bout de 30 s, si son contenu n'a pas changé entre-temps et tant
  que la page est ouverte (limite connue : la popup se ferme ; un document hors écran viendra plus tard)
- [x] Chaque modification part à la synchronisation (si le lab est connecté)
- [x] Affichage par `textContent` seulement (jamais `innerHTML` d'un contenu d'entrée)
**Tests à passer avant de clore le lot :**
- [x] Tests unitaires : recherche, tri, pierres tombales masquées ; confirmation de la phrase et délai de 5 min
- [x] Essai Chromium du parcours complet : ajouter, rechercher, modifier, afficher (avec et sans
  redemande), copier, supprimer ; l'entrée créée par l'interface arrive dans un second profil par le faux lab
**Vérifié le :** 2026-11-21 — `npm test` 66/66 ; `npm run essai` : création 25/25, synchronisation
17/17, entrées 23/23 (ajout avec générateur, tri, recherche sans accent et par site, origines
normalisées, affichage direct puis redemande après 5 min, mauvaise phrase refusée, copie, modification,
contenu hostile affiché comme texte, suppression, popup, rien de clair sur le faux lab, réception par un
second profil, page vidée au verrouillage). Non essayés : Firefox, Edge, le vrai lab.

## Lot 5 — Préremplissage et enregistrement sur les sites   ·   statut : livré
**Objectif :** proposer d'enregistrer un mot de passe dès qu'il est saisi sur un site, proposer
systématiquement les comptes connus, et offrir un bouton « nouveau mot de passe » sur les formulaires.
**Décisions du propriétaire (2026-11-22) :** les mots de passe s'enregistrent quand on les saisit, après
validation dans le navigateur ; le préremplissage est proposé systématiquement quand l'hôte est connu ;
des boutons permettent de remplir un formulaire avec un nouveau mot de passe généré. Lot repris avant
la fin des essais des lots 8 et 9 (exception à « un seul lot en cours »).
**Ce qui reste interdit (sécurité) :** remplir sans geste de l'utilisateur. La liste s'ouvre d'elle-même,
le remplissage se fait au clic : sinon une page piégée (formulaire invisible) récolte les mots de passe.
**Tâches :**
- [x] Activation par l'utilisateur (« Préremplissage sur les sites ») : autorisation `https://*/*` demandée
  à ce moment, script de contenu enregistré dynamiquement (`scripting`) ; désactivation = retrait des deux
- [x] Script de contenu (cadre principal seulement, https) : repère les champs de connexion et de création
  de compte, ajoute un bouton dans les champs ; il ne reçoit **jamais** la liste des comptes ni une clé
- [x] Liste des comptes dans un **cadre de l'extension** (illisible par la page) : comptes de l'origine
  exacte de l'onglet, établie par le processus de fond d'après l'onglet lui-même, jamais d'après la page ;
  ouverte d'elle-même au focus si l'hôte est connu ; « Générer un nouveau mot de passe » toujours proposé
- [x] Remplissage : au clic dans le cadre de l'extension seulement ; le processus de fond revérifie que
  l'entrée appartient à l'origine de l'onglet, le script de contenu revérifie son origine avant de remplir
- [x] Enregistrement : à la soumission d'un formulaire, proposition dans un cadre de l'extension
  (« Enregistrer » / « Mettre à jour » / « Pas maintenant » / « Jamais pour ce site ») ; proposition gardée
  3 min en mémoire de session (survit au changement de page) ; coffre verrouillé : reprise dans la popup
- [x] Index local des sites connus = empreintes SHA-256 (clé du coffre + origine), pour savoir sans
  déverrouiller si un site est connu ; sites refusés (« Jamais ») gardés aussi en empreintes
- [x] CSP : `frame-ancestors 'self' https:` (au lieu de 'none') pour que les sites puissent afficher les deux seuls cadres accessibles (menu, barre) ; aucune autre page de l'extension n'est accessible aux sites
- [x] Un cadre de l'extension placé dans un site ne vise que son propre onglet ; seule une page de l'extension de premier niveau (popup) peut en nommer un
- [x] Permissions ajoutées : `scripting` (enregistrer le script de contenu après accord) ;
  `https://*/*` reste facultative et demandée à l'activation
**Tests à passer avant de clore le lot :**
- [x] Essai Chromium sur des pages de test locales : enregistrement après soumission (nouveau, mise à jour,
  sans doublon), liste proposée au focus sur l'hôte connu, remplissage au clic, rien de proposé pour une
  autre origine (autre port), génération sur une création de compte (deux champs identiques) puis
  enregistrement, « Jamais pour ce site », coffre verrouillé, la page ne peut pas lire le cadre de l'extension,
  cadre d'une autre origine jamais rempli
**Vérifié le :** 2026-11-22 — `npm test` 70/70 ; `npm run essai` : création 25/25, synchronisation 17/17, entrées 23/23,
préremplissage 33/33 (trois origines locales : enregistrement après soumission, mise à jour sans doublon, rien si
inchangé, liste ouverte au focus sur site connu, rien rempli avant le clic, remplissage au clic avec événements de
saisie, création de compte avec mot de passe généré dans les deux champs, autre port jamais proposé, cadre d'une
autre origine sans script, « Jamais pour ce site », coffre verrouillé puis reprise, cadre ne visant pas un autre
onglet, racine d'ombre fermée, index en empreintes seulement). Non essayés : Firefox, Edge, de vrais sites.

## Lot 6 — Empaquetage et mode d'emploi   ·   statut : à faire
**Objectif :** une extension installable dans les trois navigateurs et un guide utilisateur complet.
**Tâches :**
- [ ] Paquets Chrome/Edge (zip) et Firefox (xpi signé par Mozilla, non listé)
- [ ] `docs/GUIDE.md` : installation par navigateur, création, clé USB, nouvel appareil, perte, sauvegarde
**Tests à passer avant de clore le lot :**
- [ ] Installation réelle dans Firefox, Chrome et Edge, parcours du guide suivi à la lettre

## Lot 13 — Extension : parité avec l'application, copie de clé partageable, synchronisation durable   ·   statut : livré
**Objectif :** l'extension Chromium/Edge offre tout ce que fait l'application Android (hors empreinte), se
synchronise aussi proprement, et sait exporter une copie partageable du fichier de clé.
**Décisions du propriétaire (2026-12-17) :** « copie de clé, autre phrase » (un fichier de clé protégé par une phrase
différente, qu'on peut transmettre sans révéler la sienne) ; pas de déverrouillage biométrique dans l'extension.
**Tâches :**
- [x] Session au lab gardée **chiffrée par la clé du coffre** dans `storage.local` (comme l'application) : après un
  redémarrage du navigateur, le déverrouillage suffit à resynchroniser, sans reconnexion ; illisible coffre
  verrouillé ; effacée à la déconnexion, au changement d'adresse et au retrait du coffre
- [x] Connexion en un clic : « Se connecter » demande l'accès au site, enregistre l'adresse et ouvre la connexion
  (l'adresse préremplie reste modifiable)
- [x] Mise en route guidée (comme l'écran « Saisie automatique » de l'application) : état ✓/✗ et bouton pour
  1. connexion au lab, 2. préremplissage sur les sites, 3. gestionnaire intégré du navigateur à désactiver ;
  proposée après la création ou l'import
- [x] Popup : état de la synchronisation (dernier passage, erreur), « Synchroniser », numéro de version
- [x] Copie partageable du fichier de clé : phrase actuelle + nouvelle phrase (deux fois, solidité) ⇒ un fichier
  `…-partage.coffre-cle` qui ouvre le même coffre avec l'autre phrase ; le fichier du navigateur ne change pas ;
  avertissements (qui a le fichier et cette phrase lit tout ; la phrase par un autre moyen que le fichier)
- [x] Numéro de version sur les pages de l'extension
**Tests à passer avant de clore le lot :**
- [x] Tests unitaires : jetons scellés (redémarrage simulé, autre coffre, coffre verrouillé, déconnexion), copie
  partageable (même clé, autre phrase, l'ancienne phrase ne l'ouvre pas, le fichier local inchangé)
- [x] Essais Chromium : connexion en un clic, redémarrage simulé puis synchronisation sans reconnexion, mise en
  route (états), copie partageable importée dans un second profil avec l'autre phrase, popup (état, version)
**Vérifié le :** 2026-12-17 — `npm test` 73/73 ; `npm run essai` : création 25/25, synchronisation 18/18 (dont le
faux Keycloak qui refuse une origine non déclarée, comme le vrai), entrées 23/23, préremplissage 33/33, parité 19/19
(mise en route : états ✓/✗ et boutons, carte retirée une fois tout fait ; connexion en un clic ; session scellée,
aucun jeton lisible ; « redémarrage » simulé puis déverrouillage : entrée d'un autre navigateur reçue sans
reconnexion ; popup : état, « Synchroniser », version ; copie partageable : même phrase refusée, phrase actuelle
fausse refusée, même `key_id`, autre emballage, fichier local inchangé, votre phrase ne l'ouvre pas, l'autre
phrase l'ouvre et reçoit les entrées du lab). Défaut de test corrigé : `waitForFunction` avec une fonction async
n'attendait rien. Non essayés : Edge réel, le vrai lab (en attente de l'origine de l'extension dans Keycloak).

## Lot 14 — Rotation de la clé du coffre (format v2, extension)   ·   statut : livré
**Objectif :** renouveler la clé du coffre. Rotation **douce** : les appareils en retard récupèrent la nouvelle clé
pendant une période de transition, sans qu'elle soit jamais lisible par le serveur. Rotation **forcée** (fuite) :
aucun passage par le serveur, chaque appareil réimporte le nouveau fichier de clé depuis une clé USB.
**Décisions du propriétaire (2026-12-31) :** solution « clé suivante chiffrée par la précédente » pour la rotation
douce, et rotation forcée sans passage par le serveur ; **une seule clé par utilisateur** : un appareil incohérent
avec le serveur ne crée ni ne dépose jamais rien, il prévient que l'appareil n'est plus à jour, puis récupère la
nouvelle clé s'il est dans la période de transition, sinon refuse la synchronisation et explique qu'il faut
réimporter le fichier de clé depuis un appareil à jour. **Rythme : une rotation par mois, une semaine de
transition** (automatique au premier déverrouillage d'un appareil connecté, 30 jours après la précédente).
**Tâches :**
- [x] `docs/FORMAT.md` : descripteur v2 (génération, mode, clé précédente chiffrée par la nouvelle, sceau),
  fichier de passage `coffre/v1/passage.json` (nouvelle clé chiffrée par l'ancienne, échéance), état local
  (`lignee`, `descripteur`, `rotation_en_cours`, `rotation_recue`) ; le fichier de clé et les enveloppes restent v1
- [x] Chiffrement : création d'une rotation, sceau du descripteur, ouverture du passage et de la clé précédente
- [x] Synchronisation : descripteur scellé vérifié ; génération jamais en recul (ancienne version servie refusée) ;
  entrées restées sous la clé précédente relues puis rechiffrées et renvoyées ; passage supprimé à échéance ;
  passage inattendu (rotation forcée, ou vers une autre clé) supprimé et signalé ; appareil en retard : aucune écriture
- [x] Rotation depuis la page du coffre : synchronisation complète d'abord, phrase confirmée ; douce (même phrase,
  période de 7 jours) ou forcée (nouvelle phrase obligatoire, liste des gestes après une fuite : fermer les
  sessions du lab, changer les mots de passe des sites) ; reprise automatique si elle est interrompue ;
  enregistrement du nouveau fichier de clé imposé ; rotation douce mensuelle automatique au déverrouillage
- [x] Appareil en retard : avertissement clair ; dans la période, nouvelle clé récupérée avec la phrase (au
  déverrouillage ou par un bouton), modifications locales rechiffrées ; hors période ou rotation forcée,
  synchronisation refusée et import du nouveau fichier depuis un appareil à jour, modifications locales gardées
- [x] Jetons du lab rescellés sous la nouvelle clé ; index des sites refait
- [x] Vecteurs croisés v2 (`tests/vecteurs/v2.json`) lus par l'extension et par Android
**Tests à passer avant de clore le lot :**
- [x] Tests unitaires : rotation douce A→B, B en retard récupère la clé dans la période, après échéance refuse ;
  rotation forcée : B refuse, n'écrit rien, import du nouveau fichier ⇒ modifications locales gardées ; rotation
  interrompue reprise ; descripteur altéré, ancien descripteur servi, passage vers une autre clé ⇒ refus ou alerte ;
  entrées restées sous l'ancienne clé rechiffrées ; jamais deux clés sur le serveur
- [x] Essai Chromium : deux profils, rotation douce puis forcée contre le faux lab
**Vérifié le :** 2026-12-31 — `npm test` 84/84 (dont 11 de rotation : douce, appareil en retard qui récupère la
clé et n'écrit rien, période échue ⇒ réimport, forcée ⇒ nouvelle phrase exigée et aucun passage, faux passage supprimé et
signalé, descripteur altéré ou ancien descripteur servi ⇒ refus sans écriture, rotation interrompue reprise, jamais deux
clés, deux rotations de suite, rythme mensuel et transition de 7 jours, vecteur v2 vérifié et altérations refusées) ;
`npm run essai` : création 25/25, synchronisation 18/18, entrées 23/23, préremplissage 33/33, parité 19/19, rotation 29/29
(deux profils : rotation douce depuis la page, B en retard averti puis nouvelle clé récupérée au déverrouillage,
modification hors ligne de B gardée ; rotation forcée : même phrase refusée, aucun passage, B refuse et réimporte le
fichier de A avec la nouvelle phrase ; troisième profil : renouvellement mensuel automatique au déverrouillage).
Non essayés : vrai lab, Edge réel.

## Lot 16 — Âge des mots de passe (extension et Android)   ·   statut : livré
**Objectif :** montrer, pour chaque mot de passe, depuis quand il n'a pas changé, face au risque d'une ancienne copie
du coffre volée puis cassée (docs/FORMAT.md §8.6) : la rotation de la clé ne protège pas ce qui a déjà été lu.
**Décision du propriétaire (2026-12-31) :** vert à moins d'un mois, orange à moins d'un an, rouge au-delà ; la rotation
douce garde la même phrase (il faudrait revoler une copie à jour : protection jugée suffisante).
**Tâches :**
- [x] `docs/FORMAT.md` §3 : champ facultatif `password_changed` (date du dernier changement du mot de passe lui-même) ;
  absent (entrée d'une version antérieure) ⇒ date de création, l'estimation la plus prudente
- [x] Extension : pastille et durée dans la liste (« récent », « à surveiller », « à changer »), date dans la fiche,
  nombre de mots de passe à changer en tête de liste, explication honnête (ce risque-là seulement, pas une fuite du site)
- [x] Android : mêmes règles dans `android/core`, pastille dans la liste et la fiche
**Tests à passer avant de clore le lot :**
- [x] Tests unitaires (Node et JVM) : seuils, changement du seul mot de passe, autre champ modifié sans effet, entrée
  ancienne sans le champ, pierre tombale sans âge
- [x] Essai Chromium et tests d'écrans : pastilles et compte en tête de liste
**Vérifié le :** 2026-12-31 — `npm test` 89/89 (dont `tests/age.test.mjs` 5/5 : seuils à 30 et 365 jours, seul un
changement du mot de passe compte, même mot de passe retapé sans effet, entrée sans le champ ⇒ date de création, pas
d'âge sans mot de passe ni pour une pierre tombale) ; `npm run essai` : création 25/25, synchronisation 18/18, entrées
28/28 (pastilles « récent » ; entrée de 2 ans sans le champ et entrée de 3 mois ⇒ bandeau « 1 à changer, 1 à surveiller »,
pastilles et durées, « date de création à défaut » dans la fiche, nouveau mot de passe ⇒ « récent »), préremplissage
33/33, parité 19/19, rotation 29/29 ; Android : `:core:test` 66/66 (dont `AgeTest` 5/5), `:app:testDebugUnitTest` 23/23
(dont l'âge : bandeau, pastilles, fiche), `assembleDebug`, `lintDebug` 0 erreur. Corrigés au passage : un test de rotation
dépendait de l'heure du jour (coffre créé à l'heure réelle, horloge du test fixée), et un test de connexion Android
cherchait « A1 » dans un texte en base64 (échec au hasard).
**Complément du 2026-12-31 (0.10.1), demande du propriétaire :** un mot de passe enregistré avant la 0.10.0 (sans
`password_changed`) n'emprunte plus la date de création : il est « date inconnue · à remplacer », compté en tête des mots
de passe à remplacer en priorité. Vérifié : `npm test` 89/89, essai des entrées 28/28, `:core:test` 66/66,
`:app:testDebugUnitTest` 23/23, `lintDebug` 0 erreur.

## Lot 18 — Solidité des mots de passe (extension et Android)   ·   statut : livré
**Objectif :** caractériser la solidité de chaque mot de passe et repérer ceux qui sont courants, proches d'un mot de
passe courant ou réutilisés, **sur l'appareil seulement** : aucun mot de passe ni rien qui en soit dérivé ne part.
**Décisions du propriétaire (2026-12-31) :** ne rien envoyer (pas de service en ligne, même par début d'empreinte) ;
récupérer seulement une liste. Liste intégrée à l'extension et à l'application (choix par défaut, faute de réponse :
hors ligne, rien à régler sur le lab).
**Tâches :**
- [x] `src/data/mots-de-passe-courants.txt` : 100 000 mots de passe courants (SecLists, licence MIT) + liste française ;
  origine et empreinte dans `src/data/LISEZMOI.md`
- [x] Règle commune (JS et Kotlin, vecteurs croisés `tests/vecteurs/solidite.json`) : très faible (courant, proche d'un
  courant après minuscules, substitutions 0→o, @→a…, chiffres et symboles ajoutés, une lettre de trop ; suite ou
  répétition ; moins de 8 caractères ; chiffres seuls), faible, correct, fort (estimation de la diversité)
- [x] Mots de passe réutilisés (identiques ou de même base) entre entrées
- [x] Extension : pastille de solidité dans la liste, raisons dans la fiche, bandeau des priorités
- [x] Android : mêmes règles et affichage
**Tests à passer avant de clore le lot :**
- [x] Tests unitaires (Node et JVM) : chaque raison, mots de passe du générateur « fort », réutilisation, vecteurs croisés
- [x] Essai Chromium et tests d'écrans : pastilles, raisons, bandeau ; aucune requête réseau pendant l'évaluation
**Vérifié le :** 2026-12-31 — `npm test` 95/95 (dont `tests/solidite.test.mjs` 6/6 : liste intégrée, chaque raison,
200 mots de passe du générateur tous « forts », réutilisation identique et presque identique, pierre tombale ignorée,
vecteurs croisés, un seul `fetch` dans le module, pour lire la liste du paquet) ; essai des entrées 33/33 (dont la
solidité : bandeau, pastilles « très faible », « très faible · réutilisé », « fort », raison et autre compte nommé dans la
fiche, **aucune requête hors de l'extension pendant l'évaluation**) ; Android : `:core:test` 69/69 (dont `SoliditeTest`
3/3 : vecteurs de l'extension, mêmes niveaux, raisons, diversité et réutilisation), `:app:testDebugUnitTest` 24/24 (liste
lue depuis le paquet, pastilles, bandeau, fiche), `assembleDebug`, `lintDebug` 0 erreur.

## Lot 17 — Assistant de changement de mot de passe (extension)   ·   statut : livré
**Objectif :** changer le mot de passe d'un site depuis l'extension, sur la page de changement du site, ouverte dans un
onglet, lancé par un clic, sans jamais pouvoir perdre ni le nouveau ni l'ancien mot de passe.
**Décisions du propriétaire (2026-12-31) :** réglages par site (page de changement, listes de XPath : ancien mot de passe,
nouveau mot de passe, déclencheurs, éléments de validation) ; priorité absolue : aucun changement « foireux ».
**Tâches :**
- [x] `docs/FORMAT.md` §3 : champs facultatifs `change` (réglages), `pending_*` (changement en cours ou à vérifier),
  `previous_passwords` (anciens mots de passe gardés)
- [x] Déroulement : nouveau mot de passe enregistré « en cours » avant toute action ; origine exacte ; chaque XPath
  désigne un seul élément visible du bon type ; relecture des champs (mot de passe tronqué ⇒ arrêt) ; un seul
  déclenchement ; réussite ⇒ nouveau courant, ancien gardé ; erreur ⇒ ancien gardé ; doute ⇒ « à vérifier », les deux
  gardés, choix de l'utilisateur
- [x] Mode « apprendre » : cliquer les champs et boutons sur la page du site pour enregistrer les XPath
- [x] Contraintes du site pour le générateur (longueur maximale, symboles)
- [x] Android : affiche un changement « à vérifier » (le changement lui-même reste dans l'extension)
**Tests à passer avant de clore le lot :**
- [x] Tests unitaires : états du changement, conservation des mots de passe, contraintes du générateur
- [x] Essai Chromium contre de fausses pages : réussite, refus, mot de passe tronqué, page modifiée, aucune réponse,
  autre site ; jamais de mot de passe perdu
**Vérifié le :** 2026-12-31 — `npm test` 101/101 (dont `tests/changement.test.mjs` 6/6 : réglages sur origine exacte
seulement (sous-domaine et domaine piégé refusés), chemins requis, longueur bornée ; mot de passe généré dans les
contraintes ; réussite (nouveau courant, ancien dans l'historique, âge à « récent ») ; erreur et abandon (ancien gardé) ;
doute (les deux gardés, l'utilisateur tranche) ; historique borné à 5 ; pierre tombale qui efface tout) ; `npm run essai`
dont **assistant 21/21** contre un faux site : page modifiée et longueur limitée ⇒ rien tapé ni envoyé ; redirection vers
un autre site ⇒ refus avant tout changement ; refus du site ⇒ ancien gardé ; réussite ⇒ nouveau de 20 caractères (50 depuis le lot 19),
ancien dans l'historique ; site muet ⇒ « à vérifier », le menu du site propose les deux, « Le nouveau fonctionne » le
promeut ; mode « apprendre » ⇒ chemin `//*[@id="old"]` enregistré, le clic n'agit pas sur la page ; **après chaque cas,
le mot de passe que le site connaît est dans le coffre**. Défaut trouvé et corrigé : l'erreur « redirection » était
effacée par le rechargement de la fiche. Android : `:core:test` 69/69, `:app:testDebugUnitTest` 24/24, `lintDebug` 0
erreur. Non essayé : sur de vrais sites (pages en plusieurs étapes, double authentification, cadres d'autres sites).

## Lot 19 — Mots de passe générés de 50 caractères   ·   statut : livré
**Objectif :** tout mot de passe proposé ou renouvelé fait 50 caractères par défaut (générateur de l'extension et de
l'application, proposition sur les formulaires d'inscription, assistant de changement).
**Décision du propriétaire (2026-12-31) :** 50 caractères par défaut, pour la création comme pour le renouvellement.
**Tâches :**
- [x] Longueur par défaut 50 (JS et Kotlin), curseurs de la popup et de l'application à 50
- [x] Assistant de changement : 50, ou la longueur maximale réglée pour le site si elle est plus courte
- [x] Formulaire d'inscription dont le champ limite la longueur (`maxlength`) : le mot de passe tiré est coupé à cette
  longueur, le même dans tous les champs, pour que le coffre enregistre exactement ce que le site reçoit
**Tests à passer avant de clore le lot :**
- [x] `npm test`, `npm run essai` (générateur à 50, champs d'inscription à 50, champ limité à 32 ⇒ 32 partout, assistant à 50)
- [x] Android : tests JVM et d'écrans (générateur à 50)
**Vérifié le :** 2026-12-31 — `npm test` 103/103 ; `npm run essai` : création 25/25, synchronisation 18/18, entrées
33/33 (générateur à 50), préremplissage 34/34 (champs d'inscription à 50 ; champ `maxlength="32"` ⇒ 32 caractères,
identiques dans les deux champs), parité 19/19, rotation 29/29, assistant 21/21 (nouveau de 50 caractères ; `maxlength`
plus court ⇒ arrêt avant de taper, inchangé) ; Android : `:core:test` 69/69, `:app:testDebugUnitTest` 24/24 (générateur
à 50), `lintDebug` 0 erreur. Limite : sur Android, la saisie automatique ne connaît pas la longueur maximale du champ ;
c'est la valeur réellement saisie qui est proposée à l'enregistrement.

## Application Android (`android/`)

Décision du propriétaire (2026-11-21) : une application Android complète, parce que Chrome pour
Android n'accepte aucune extension mais accepte, depuis Chrome 135, un **service de saisie
automatique** tiers. Même coffre, même format (`docs/FORMAT.md` v1), mêmes entrées dans `storage`.
Distribution par APK téléchargeable (lien du README), sans boutique. Identifiant d'application
`io.github.sacha37420.coffre` (définitif dès la première installation). Aucune bibliothèque tierce à
l'exécution : API de la plateforme seulement (JCA, `org.json`, `AutofillService`).

## Lot 7 — Android : socle, format v1 en Kotlin, APK de démonstration   ·   statut : livré
**Objectif :** un module Kotlin pur (`android/core`) qui lit et écrit exactement les fichiers de
l'extension, prouvé par des vecteurs croisés, et une APK qui s'installe (générateur de mots de passe).
**Tâches :**
- [x] Projet Gradle `android/` : module JVM `core` (testable sans téléphone), module `app` (minSdk 26, cible 36)
- [x] `core` : base64url, fichier de clé (PBKDF2-HMAC-SHA256 600 000 → AES-256-GCM), enveloppes d'entrée,
  descripteur ; mêmes données associées, mêmes refus, mêmes codes d'erreur que `src/lib/crypto.js`
- [x] PBKDF2 assemblé sur `Mac("HmacSHA256")` de la plateforme, phrase encodée en UTF-8 (après NFC)
  explicitement : `SecretKeyFactory` n'a pas le même encodage de la phrase selon les versions
  d'Android, un accent donnerait une autre clé que l'extension
- [x] Générateur de mots de passe (mêmes familles, même tirage sans biais)
- [x] Vecteurs croisés : fichier de clé et enveloppe produits par l'extension (`tests/vecteurs/v1.json`)
  ouverts par Kotlin ; enveloppe produite par Kotlin ouverte par l'extension
- [x] APK de démonstration : écran du générateur, thème clair/sombre de la plateforme
**Tests à passer avant de clore le lot :**
- [x] `gradle :core:test` : vecteurs RFC 7914 (PBKDF2-HMAC-SHA256), vecteurs de l'extension, refus
  (mauvaise phrase, fichier altéré, autre clé, id déplacé, itérations abaissées), générateur
- [x] Vecteur produit par Kotlin vérifié par le code de l'extension (`scripts/verifier-vecteur.mjs`, lancé par le test JVM)
- [x] `gradle :app:assembleDebug` produit une APK ; `lintDebug` sans erreur
- [x] Installation sur un vrai téléphone par le propriétaire (pas d'émulateur ici : pas de KVM) — faite le 2026-11-22 : s'installe et s'ouvre
**Vérifié le :** 2026-11-21 — `./gradlew :core:test` 10/10 (RFC 7914, PBKDF2 identique au JDK accents
compris, vecteurs de l'extension ouverts par Kotlin, phrase NFD, enveloppe Kotlin ouverte par l'extension,
refus, changement de phrase, générateur) ; `:app:assembleDebug` + `:app:lintDebug` : 0 erreur, 4
avertissements de présentation ; APK : aucune permission, minSdk 26, aucune bibliothèque hors runtime Kotlin.
SDK Android dans le conteneur depuis l'ajout de `dl.google.com` à l'environnement (accord du propriétaire).

## Lot 8 — Android : coffre local   ·   statut : en cours
**Objectif :** importer le fichier de clé depuis une clé USB, déverrouiller, verrouiller.
**Tâches :**
- [x] `core` : état du coffre (aucun / verrouillé / déverrouillé), testable sur la JVM : installation
  (refus d'un autre coffre sans le demander), déverrouillage, verrouillage après inactivité (même
  choix de délais que l'extension, 15 min par défaut), confirmation de la phrase datée (pour le lot 10)
- [x] Clé déverrouillée **en mémoire du processus seulement** (jamais écrite) ; fichier de clé (chiffré)
  dans le stockage privé de l'application
- [x] Import du `.coffre-cle` par le sélecteur de fichiers d'Android (clé USB-C ou adaptateur OTG),
  10 ko au plus ; dérivation sur un fil d'arrière-plan avec indicateur
- [x] Écrans : « importer mon fichier de clé » (consignes USB), « déverrouiller », accueil (générateur,
  verrouiller, réglages : délai, empreinte, retirer le coffre)
- [x] Empreinte ou visage (Android 11+ : seule version où la plateforme garantit une biométrie **forte**), en option : clé Android Keystore exigeant l'authentification
  biométrique **forte** à chaque usage, invalidée si une empreinte est ajoutée ; elle chiffre une copie de la
  clé de coffre, stockée dans le stockage privé. La phrase reste toujours possible
- [x] Permission ajoutée : `USE_BIOMETRIC` (normale, sans demande à l'utilisateur) pour l'option empreinte
**Tests à passer avant de clore le lot :**
- [x] Tests JVM de l'état du coffre (mêmes cas que `tests/vault-state.test.mjs`)
- [x] Tests des écrans sur la JVM (Robolectric, dépendance de test seulement) : import refusé puis accepté, mauvaise phrase sans effet, ouverture, verrouillage, déverrouillage, retour au premier plan verrouillé, retrait, générateur, copie marquée sensible, `FLAG_SECURE`
- [x] `assembleDebug` + `lintDebug` sans erreur
- [ ] Essai sur téléphone par le propriétaire : import depuis une clé USB d'un fichier créé par l'extension,
  mauvaise phrase, déverrouillage, verrouillage automatique, empreinte
**Vérifié le :** 2026-11-22 — `./gradlew :core:test` 20/20, `:app:testDebugUnitTest` 2/2 (Robolectric, SDK 35),
`:app:assembleDebug`, `:app:lintDebug` 0 erreur ; APK : permission `USE_BIOMETRIC` seule, aucun paquet AndroidX
ni Robolectric embarqué. Reste : l'essai sur téléphone (clé USB réelle, empreinte réelle).

## Lot 9 — Android : connexion au lab et synchronisation   ·   statut : en cours
**Objectif :** mêmes entrées que les navigateurs, par `storage`.
**Décisions du propriétaire (2026-11-22) :** lot lancé avant la fin de l'essai du lot 8 (exception à
« un seul lot en cours ») ; retour de connexion par **Android App Links** (option 3) :
`https://<domaine>/coffre-retour/`, fichier `/.well-known/assetlinks.json` et page de secours servis par
`fallback`, adresse ajoutée au client `coffre-navigateur` (fait sur l'hôte le 2026-11-22, rapport du
propriétaire : Google reconnaît le lien, trois adresses de retour, PKCE S256, flow lié).
**Tâches :**
- [x] Adresse du lab **fixée à la construction** (`LAB_URL` ou `config.local.json`, comme l'extension) :
  l'APK revendique l'adresse de retour de ce lab-là et pas d'autre ; sans adresse, la connexion est désactivée
- [x] `core` : adresses du lab, OIDC code + PKCE S256 (`state` vérifié), client `storage` (Bearer, 401
  comme 403 ⇒ un renouvellement puis refus), synchronisation identique à `src/lib/sync.js` (fusion par
  `updated`, pierres tombales, entrée disparue redéposée, enveloppe illisible ignorée, autre clé refusée),
  client HTTP sur `HttpURLConnection` (plateforme)
- [x] Jetons : en mémoire ; le jeton de rafraîchissement est aussi gardé **chiffré par la clé du coffre**
  (AES-GCM) dans le stockage privé, donc inutilisable coffre verrouillé ; vérificateur PKCE en attente gardé
  10 min au plus pendant le passage par le navigateur
- [x] Connexion par le navigateur du téléphone ; retour par l'activité `RetourActivity`
  (`autoVerify`, seul chemin `/coffre-retour/` de ce domaine)
- [x] Accueil : carte « Connexion au lab » (se connecter, synchroniser, se déconnecter, dernier passage) ;
  synchronisation au déverrouillage et à la demande
- [x] Permission ajoutée : `INTERNET` (normale) pour joindre le lab
**Tests à passer avant de clore le lot :**
- [x] Tests JVM : adresses, PKCE, URL d'autorisation, retour (`state`, erreur, autre adresse), jetons
  (rafraîchissement, renouvellement), client `storage` et synchronisation **contre le faux lab de
  l'extension** (`scripts/faux-lab.cjs`, vrai HTTP), interopérabilité : enveloppe déposée par l'extension (vecteur) reçue par la synchronisation Android
- [x] Tests d'écrans (Robolectric) : bouton « Se connecter » → navigateur avec PKCE ; retour → connecté et synchronisé
- [ ] Essai réel par le propriétaire : connexion depuis le téléphone, entrée créée dans le navigateur visible
  sur le téléphone (compte des entrées) et inversement au lot 10
**Vérifié le :** 2026-11-22 — `./gradlew :core:test` 39/39 (dont connexion par le faux Keycloak et synchronisation
à deux appareils en **vrai HTTP** contre `scripts/faux-lab.cjs`, adresse de retour étrangère refusée ;
jetons chiffrés par la clé du coffre, illisibles coffre verrouillé ou avec un autre coffre ; 403 ⇒ un
renouvellement), `:app:testDebugUnitTest` 5/5 (« Se connecter » → navigateur PKCE, retour à `state` faux
refusé, vrai retour → connecté, synchronisé, rien de clair sur le faux lab, déconnexion), `assembleDebug`,
`lintDebug` 0 erreur ; APK : `INTERNET` et `USE_BIOMETRIC` seulement, App Link vers
`https://sacha37420.hopto.org/coffre-retour/` avec `autoVerify`, aucun paquet AndroidX. Reste : l'essai réel.

## Lot 10 — Android : gérer les entrées   ·   statut : en cours
**Objectif :** liste, recherche, fiche, générateur, affichage avec redemande, copie (presse-papiers
marqué « sensible », vidé après 30 s), ajout, modification, suppression — comme la page « Mes mots de passe »
de l'extension.
**Décision du propriétaire (2026-11-23) :** lot lancé pendant ses essais réels.
**Tâches :**
- [x] `core` : modification complète d'une entrée et pierre tombale, identiques à `editEntry`/`tombstone` de l'extension
- [x] Écran « Mes mots de passe » : liste triée, recherche (accents et casse ignorés), compteur, « Ajouter »
- [x] Fiche : nom, sites (un par ligne), identifiant, mot de passe, notes ; copier l'identifiant / le mot de passe ;
  « Générer » ; enregistrer ; supprimer (confirmation) ; chaque modification part à la synchronisation
- [x] Afficher un mot de passe : direct si la phrase (ou l'empreinte) date de moins de 5 min, sinon redemandée
  (phrase, ou empreinte si activée) ; masqué de nouveau après 30 s
- [x] Coffre verrouillé pendant l'usage (délai, autre écran) : l'écran se ferme et la fiche est vidée
- [x] Accueil : bouton « Mes mots de passe (N) »
- [x] Défaut trouvé par les tests et corrigé : changer le type du champ (masqué/affiché) relançait l'observateur de saisie, la fiche croyait le mot de passe modifié et le réaffichait sans redemander la phrase ; on compare désormais le texte au mot de passe enregistré
- [x] Retour (geste Android 13+) : rappel de la plateforme, confirmation si des modifications ne sont pas enregistrées
**Tests à passer avant de clore le lot :**
- [x] Tests JVM du modèle (modification, pierre tombale, horodatage croissant, compatibilité avec l'extension)
- [x] Tests d'écrans (Robolectric) : liste, recherche, ajout avec génération, modification, affichage direct puis
  redemande après 5 min (mauvaise phrase refusée), copie marquée sensible, suppression, fermeture au verrouillage
- [ ] Essai sur téléphone par le propriétaire
**Vérifié le :** 2026-11-23 — `./gradlew :core:test` 49/49, `:app:testDebugUnitTest` 19/19 (liste triée, recherche sans accent,
ouverture d'une fiche, ajout avec génération et origine normalisée, affichage direct puis redemande après 5 min avec
mauvaise phrase refusée, masquer/afficher sans contournement, copie marquée sensible, modification, pierre tombale,
fermeture et fiche vidée au verrouillage, bouton de l'accueil), `assembleDebug`, `lintDebug` 0 erreur. Reste : l'essai sur téléphone.

## Lot 11 — Android : saisie automatique (Chrome et applications)   ·   statut : en cours
**Objectif :** l'application devient le service de saisie automatique d'Android : propositions sur les champs de
connexion des sites enregistrés dans Chrome, proposition d'enregistrer, génération ; et un écran qui explique
pas à pas comment l'activer.
**Décisions du propriétaire (2026-11-23) :** lot 11 avant le lot 10 ; « bien intégrer le comment faire » dans l'application.
**Tâches :**
- [x] `core` : modèle d'entrée (création, modification, recherche) et correspondance site ↔ entrées, identiques à
  `src/lib/entries.js` et `src/lib/sites.js` (origine exacte) ; analyse des champs d'un formulaire sur un arbre
  neutre (testable sur la JVM) : identifiant, mot de passe, création de compte (deux mots de passe / `new-password`)
- [x] Domaine annoncé **cru seulement s'il vient d'un navigateur fiable** (liste de navigateurs connus ET appli système
  ou installée depuis le Play Store) : sinon une appli pourrait se dire « banque.fr » et recevoir vos mots de passe.
  https seulement. Applications (hors navigateur) : rien proposé dans ce lot
- [x] `AutofillService` (plateforme) : coffre ouvert ⇒ un choix par compte du site (remplissage au toucher) +
  « Générer un mot de passe » sur une création de compte ; coffre verrouillé ⇒ « Déverrouiller le Coffre du lab »
  (écran de déverrouillage, puis propositions) ; enregistrement proposé par Android (« Enregistrer dans Coffre du
  lab ? ») : nouveau compte ou mise à jour, coffre verrouillé ⇒ déverrouiller puis enregistrer ; synchronisation ensuite
- [x] Écran « Saisie automatique dans Chrome » : état (service Android choisi ? Chrome réglé ?), étapes expliquées,
  bouton qui ouvre directement le choix du service Android, bouton qui ouvre le réglage de Chrome, et rappel sur
  l'ordinateur (désactiver le gestionnaire intégré de Chrome) ; proposé après l'import et depuis l'accueil
- [x] Mode d'emploi de l'extension : désactiver le gestionnaire intégré de Chrome sur l'ordinateur
- [x] Permission : aucune nouvelle ; `<queries>` des navigateurs connus (vérifier leur authenticité) ; service lié par `BIND_AUTOFILL_SERVICE` seulement
**Tests à passer avant de clore le lot :**
- [x] Tests JVM : analyse des formulaires (connexion, création, champs sans indice, iframe/autre domaine), origine,
  navigateur fiable ou non, correspondance exacte, décision d'enregistrement (nouveau / mise à jour / rien)
- [x] Tests d'écrans (Robolectric) : écran d'explication (états, intentions ouvertes), déverrouillage pour la saisie
- [ ] Essai dans Chrome pour Android par le propriétaire (service choisi, réglage Chrome, connexion sur un site enregistré)
**Vérifié le :** 2026-11-23 — `./gradlew :core:test` 48/48, `:app:testDebugUnitTest` 12/12 (navigateur fiable ou non sur
applications simulées, écran d'explication : états et intentions vers le choix du service Android et le réglage
de Chrome, guide ouvert une fois après l'import, déverrouillage pour enregistrer et pour remplir),
`assembleDebug`, `lintDebug` 0 erreur ; npm test et essais Chromium inchangés. Reste : l'essai dans Chrome sur téléphone.

## Lot 12 — Android : APK signée publiée et mode d'emploi   ·   statut : en cours
**Objectif :** l'APK signée part avec chaque Release ; lien dans le README ; installation pas à pas.
**Décision du propriétaire (2026-11-22) :** publier la 0.5.0 de toutes les extensions et de l'APK (Firefox signé plus tard).
**Tâches :**
- [x] Version de l'APK = version publiée (`COFFRE_VERSION` ou `package.json`), code = majeur×10000 + mineur×100 + correctif
- [x] Signature de publication par variables d'environnement (jamais dans le dépôt) ; workflow : clé décodée des
  secrets, tests JVM et d'écrans, `assembleRelease`, `lintRelease`, `coffre-android.apk` et empreinte du certificat
  dans les notes de la Release ; clé effacée du runner
- [x] README : lien `coffre-android.apk` et installation pas à pas
- [x] Clé de publication créée (2026-12-30), mise dans les secrets, son empreinte ajoutée à `assetlinks.json` (hôte)
- [x] Publication 0.8.1 : APK signée par la clé de publication (empreinte `d5e199…290b26` relevée par apksigner)
**Tests à passer avant de clore le lot :**
- [x] `assembleRelease` + `lintRelease` avec une clé jetable : APK signée, version 0.5.0 / 500, non débogable
- [ ] Installation réelle depuis le lien du README, puis mise à jour par-dessus

## Lot 15 — Android : rotation de la clé, export du fichier de clé   ·   statut : livré
**Objectif :** même comportement que l'extension (lot 14), à l'identique du format v2 ; l'application sait
enregistrer une copie de son fichier de clé, pour réimporter la clé sur un appareil en retard.
**Tâches :**
- [x] `android/core` : descripteur v2, passage, sceau, détection du retard, rechiffrement, à l'identique du JS
- [x] Écrans : renouveler la clé (douce, forcée), appareil en retard (récupérer ou réimporter), enregistrer une
  copie du fichier de clé (sélecteur de fichiers du système, aucune permission)
**Tests à passer avant de clore le lot :**
- [x] Tests JVM : mêmes cas que le lot 14 ; vecteurs v2 vérifiés dans les deux sens
- [x] Tests d'écrans (Robolectric) : rotation, appareil en retard, export
**Vérifié le :** 2026-12-31 — `./gradlew :core:test` 61/61 (dont `RotationTest` 12/12 : mêmes cas que l'extension,
reprise après un arrêt entre l'état et le fichier de clé, vecteur v2 de l'extension ouvert par Kotlin, rotation produite par
Kotlin vérifiée par `scripts/verifier-rotation.mjs`) ; `:app:testDebugUnitTest` 22/22 (dont `RotationEcransTest` 2/2 :
appareil en retard ⇒ récupération par la phrase, session du lab gardée ; copie du fichier de clé par le sélecteur du système ;
rotation forcée ailleurs ⇒ réimport, ancienne phrase refusée ; renouvellement depuis l'écran ; renouvellement mensuel au
déverrouillage) ; `assembleDebug` ; `lintDebug` 0 erreur ; aucun paquet `androidx` dans l'APK (`apkanalyzer`). Non essayé :
sur un téléphone réel.

**À surveiller (2026-12-31) :** `RotationEcransTest` a dépassé son délai deux fois sur les machines de publication de
GitHub (une fois chacun de ses deux tests), sans jamais échouer en local (10 s par passage). Le délai est passé à 3 min,
chaque attente dit son numéro, et le journal affiche désormais le message complet : au prochain échec, on saura quelle
étape attend. Publication 0.11.0 passée au troisième essai (un essai perdu aussi sur un téléchargement Maven refusé).
