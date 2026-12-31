# Contrat de format — v1 et v2

Ce document fait foi. Un fichier écrit par l'extension doit s'y conformer ; un fichier qui n'y
est pas conforme est refusé, jamais « réparé ». Toute évolution crée une **version 2** lue à côté
de la v1 : on ne modifie jamais le sens d'un champ existant.

Encodage binaire : **base64url sans remplissage** (RFC 4648 §5), noté `b64u`.

## 1. Principe

- Une **clé de coffre** : 32 octets aléatoires (AES-256-GCM), tirée par l'extension à la création.
  Elle ne quitte jamais l'appareil autrement que **dans le fichier de clé**, chiffrée.
- Un **identifiant de clé** (`key_id`) : 16 octets aléatoires, public. Il permet de reconnaître
  qu'une entrée ou un coffre distant correspond bien à la clé chargée, sans rien révéler d'elle.
- Le serveur (`storage`) ne reçoit que des **enveloppes d'entrée** chiffrées et un descripteur
  public. Il ne voit jamais la clé, la phrase de passe ni un mot de passe en clair.

## 2. Fichier de clé — `<nom>.coffre-cle`

Fichier JSON, écrit par l'utilisateur sur une clé USB. **Ne transite jamais par Internet**.

```json
{
  "format": "coffre-navigateur/cle",
  "version": 1,
  "key_id": "<b64u, 16 octets>",
  "created": "2026-11-18T10:00:00.000Z",
  "kdf": { "name": "PBKDF2-SHA256", "iterations": 600000, "salt": "<b64u, 16 octets>" },
  "iv": "<b64u, 12 octets>",
  "wrapped": "<b64u, 32 octets de clé + 16 octets d'étiquette GCM>"
}
```

- Clé d'emballage = PBKDF2-HMAC-SHA256(phrase de passe NFC, `salt`, `iterations`) → AES-256-GCM.
- `wrapped` = AES-GCM(clé d'emballage, `iv`, clé de coffre brute),
  données associées = `coffre-navigateur/cle|1|<key_id>`.
- `iterations` ≥ 600 000 (recommandation OWASP 2023 pour PBKDF2-SHA256), refusé en dessous.
- Phrase de passe : 12 caractères au moins.
- Une phrase de passe fausse et un fichier altéré donnent la même erreur (`phrase_ou_fichier`) :
  l'étiquette GCM ne permet pas de les distinguer, et c'est voulu.

## 3. Enveloppe d'entrée — `coffre/v1/entrees/<id>.bin` dans `storage`

Une entrée = un fichier, pour qu'une modification concurrente sur deux navigateurs ne puisse
écraser qu'une seule entrée (`storage` n'a pas de contrôle de version).

```json
{
  "format": "coffre-navigateur/entree",
  "version": 1,
  "key_id": "<b64u>",
  "id": "<uuid v4>",
  "iv": "<b64u, 12 octets>",
  "ct": "<b64u>"
}
```

- `ct` = AES-GCM(clé de coffre, `iv`, JSON UTF-8 du contenu ci-dessous),
  données associées = `coffre-navigateur/entree|1|<key_id>|<id>`. Une enveloppe recopiée sous un
  autre `id` ou d'un autre coffre est donc refusée.
- `iv` tiré au hasard à **chaque** chiffrement, jamais réutilisé.
- Déposée avec le type `application/octet-stream`.

Contenu déchiffré :

```json
{
  "id": "<uuid, identique à l'enveloppe>",
  "type": "login",
  "name": "Nom affiché",
  "origins": ["https://exemple.fr"],
  "username": "moi",
  "password": "…",
  "notes": "",
  "created": "<ISO 8601>",
  "updated": "<ISO 8601>",
  "deleted": false
}
```

- `password_changed` (facultatif, ajouté le 2026-12-31) : date ISO 8601 du dernier changement du **mot de passe**
  lui-même (création comprise) ; une modification d'un autre champ ne la change pas. Une version qui ne le connaît
  pas le recopie sans le mettre à jour. Sert à l'âge affiché du mot de passe : moins de 30 jours « récent », moins d'un
  an « à surveiller », au-delà « à changer ». Absent ou illisible (entrée enregistrée avant la 0.10.0) : « date
  inconnue », à remplacer en priorité — la date de création de l'entrée ne dit rien de l'âge du mot de passe.
- Assistant de changement (lot 17, ajoutés le 2026-12-31, tous facultatifs) :
  - `change` : `{ url, old, new, submit, success, errors, max_length, symbols }` — page de changement (sur une origine
    **exacte** de l'entrée), listes de chemins XPath (ancien mot de passe ; nouveau et sa confirmation ; déclencheurs ;
    éléments de réussite ; éléments d'erreur), longueur maximale acceptée (8 à 128, ou `null`) et symboles acceptés ;
  - `pending_password`, `pending_since`, `pending_state` (`en_cours` | `a_verifier`) : nouveau mot de passe enregistré
    **avant** toute action sur le site ; retiré après une erreur, promu en `password` après une réussite ;
  - `previous_passwords` : `[{ password, until }]`, les 5 derniers mots de passe remplacés par l'assistant.
  Une version qui ne les connaît pas les recopie tels quels ; une pierre tombale les efface.
- `origins` : origines **exactes** (schéma + hôte + port). Le préremplissage n'est proposé que sur
  une origine listée, jamais sur un domaine « ressemblant ».
- Suppression = entrée gardée avec `deleted: true` et ses champs secrets vidés (pierre tombale),
  pour qu'un autre navigateur hors ligne apprenne la suppression au lieu de la ré-envoyer.
- Fusion : pour un même `id`, la version au `updated` le plus récent gagne.

## 4. Descripteur public — `coffre/v1/coffre.json` dans `storage`

```json
{ "format": "coffre-navigateur/coffre", "version": 1, "key_id": "<b64u>", "created": "<ISO 8601>" }
```

Aucun secret. Sert à refuser de synchroniser avec un navigateur qui a chargé une autre clé.

## 5. Dans le navigateur

- `storage.local` : le **fichier de clé** (chiffré, identique au `.coffre-cle`) sous `cle`, et les
  réglages sous `reglages`. Jamais une clé en clair.
- `storage.session` (mémoire seulement, vidée à la fermeture du navigateur, inaccessible aux
  scripts de contenu) : sous `session`, `{ key_id, raw: <b64u, 32 octets>, expires: <ms> }` tant
  que le coffre est déverrouillé. C'est le seul endroit où la clé brute existe hors d'un calcul :
  un processus de fond d'extension est arrêté par le navigateur au bout de quelques secondes
  d'inactivité, une clé gardée en mémoire du processus serait perdue à chaque fois.
- `expires` recule à chaque utilisation ; passé ce délai, la session est effacée (verrouillage).
- `storage.session`, sous `propositions` : `{ <id d'onglet>: { origin, username, password, kind, entryId, at } }`,
  la proposition d'enregistrement faite après une soumission de formulaire, 3 minutes au plus, en mémoire
  seulement, effacée dès qu'on y répond.
- `storage.local`, sous `jetons_scelles` : `{ key_id, iv, ct }`, les jetons de la session au lab chiffrés en
  AES-256-GCM par la **clé du coffre** (données associées `coffre-navigateur/jetons|1|<key_id>`, IV neuf à chaque
  écriture), comme l'application Android : après un redémarrage du navigateur, le déverrouillage suffit à reprendre
  la synchronisation. Illisible coffre verrouillé ; effacé à la déconnexion, au changement d'adresse et au retrait.
- `storage.local`, sous `mise_en_route` : `{ gestionnaire: true }` quand l'utilisateur indique avoir désactivé le
  gestionnaire de mots de passe intégré du navigateur (rien de secret).
- `storage.local`, sous `index_sites` et `sites_refuses` : empreintes SHA-256 hexadécimales de
  `<key_id>|<origin>` (sites connus du coffre ; sites « Jamais pour ce site »), pour savoir sans
  déverrouiller si un site est connu. Limite : quelqu'un qui lit le disque peut tester une liste de
  sites contre ces empreintes (le `key_id` est public).

## 6. Copie partageable du fichier de clé

Un fichier de clé §2 dont la clé de coffre est emballée sous une **autre** phrase de passe (même `key_id`, `salt`,
`iv` et `wrapped` neufs) : il ouvre le même coffre. Nom `coffre-du-lab-<6 premiers caractères>-partage.coffre-cle`.
Le fichier de clé du navigateur n'est pas modifié. Révoquer un tel accès demande un nouveau coffre.

## 7. Ce que le chiffrement ne protège pas (limites connues)

- Le serveur et toute app qui reçoit le jeton de l'utilisateur voient le **nombre** d'entrées,
  leur taille et leurs dates de dépôt, et peuvent les **supprimer** ou servir une **ancienne**
  version d'une entrée. Ils ne peuvent ni les lire ni en fabriquer une valide.
- La perte de toutes les copies du fichier de clé, ou de la phrase de passe, rend le coffre
  illisible pour toujours. Il n'existe aucune récupération, par construction.

## 8. Rotation de la clé du coffre — v2

Ajoutée le 2026-12-31. Le fichier de clé (§2) et les enveloppes (§3) **ne changent pas** : une rotation produit un
fichier de clé v1 ordinaire, avec un nouveau `key_id`, et des enveloppes v1 chiffrées par la nouvelle clé. Seul le
descripteur passe en version 2, et seulement à la première rotation ; un coffre jamais renouvelé garde son
descripteur v1, qui vaut **génération 0**.

**Une seule clé par utilisateur.** Le descripteur du serveur désigne la clé en service. Un appareil dont la clé
n'est pas celle-là n'écrit plus rien dans `coffre/` : il récupère la nouvelle clé (rotation douce, pendant la
période de transition), ou refuse de se synchroniser jusqu'à ce qu'on lui réimporte le fichier de clé à jour
(depuis un appareil à jour, par clé USB).

### 8.1 Descripteur v2 — `coffre/v1/coffre.json`

```json
{
  "format": "coffre-navigateur/coffre",
  "version": 2,
  "key_id": "<b64u, clé en service>",
  "created": "<ISO 8601, création de cette clé>",
  "generation": 1,
  "rotated": "<ISO 8601, date de la rotation>",
  "mode": "douce",
  "previous": { "key_id": "<b64u>", "iv": "<b64u, 12 octets>", "wrapped": "<b64u, 48 octets>" },
  "seal": { "iv": "<b64u, 12 octets>", "tag": "<b64u, 16 octets>" }
}
```

- `generation` : entier ≥ 1, augmenté de 1 à chaque rotation. `mode` : `douce` ou `forcee`.
- `previous.wrapped` = AES-GCM(**nouvelle** clé, `previous.iv`, clé précédente brute), données associées
  `coffre-navigateur/precedente|2|<key_id>|<previous.key_id>|<generation>`. Seul un détenteur de la nouvelle clé
  l'ouvre : il s'en sert pour relire les entrées encore chiffrées par la clé précédente (rotation interrompue,
  appareil en retard qui vient de récupérer la clé) et les rechiffrer. La donner n'élargit rien : qui a la nouvelle
  clé lit déjà tout.
- `seal.tag` = étiquette AES-GCM(nouvelle clé, `seal.iv`, texte vide), données associées
  `coffre-navigateur/coffre|2|<key_id>|<created>|<generation>|<rotated>|<mode>|<previous.key_id>|<previous.iv>|<previous.wrapped>`.
  Un appareil qui a la clé en service refuse un descripteur dont le sceau ne se vérifie pas.
- Un appareil retient la plus haute génération vue pour sa clé et refuse un descripteur de génération inférieure
  (ancienne version servie par le serveur).

### 8.2 Passage — `coffre/v1/passage.json` (rotation douce seulement)

```json
{
  "format": "coffre-navigateur/passage",
  "version": 1,
  "from": "<b64u, key_id précédent>",
  "to": "<b64u, key_id en service>",
  "generation": 1,
  "created": "<ISO 8601>",
  "expires": "<ISO 8601, created + 7 jours>",
  "iv": "<b64u, 12 octets>",
  "wrapped": "<b64u, 48 octets>"
}
```

- `wrapped` = AES-GCM(clé **précédente**, `iv`, nouvelle clé brute), données associées
  `coffre-navigateur/passage|1|<from>|<to>|<generation>|<expires>`. Le serveur ne peut ni le lire, ni en reculer
  l'échéance sans que l'ouverture échoue.
- Un appareil à la clé `from` l'ouvre avec sa phrase de passe : il obtient la nouvelle clé et en fait son fichier de
  clé (même phrase). Après `expires`, il est refusé, et le premier appareil à jour qui le voit le supprime.
- **Rotation forcée : aucun passage.** L'appareil qui la fait supprime tout `passage.json`. Un appareil à jour qui en
  trouve un alors que le descripteur est `forcee`, ou qui mène à une autre clé que la sienne, le supprime et
  **prévient** l'utilisateur : quelqu'un a l'ancienne clé et un accès à son compte du lab.

- **Rythme (décision du 2026-12-31)** : une rotation douce par mois, avec une semaine de transition. Elle se fait
  d'elle-même au premier déverrouillage, 30 jours au moins après la précédente (`rotated`, ou `created` du fichier de
  clé pour un descripteur v1), sur un appareil connecté et à jour : c'est le seul moment où la phrase de passe, qui
  emballe le nouveau fichier de clé, est disponible. Un vecteur peut porter une autre échéance : seule `expires` fait foi.

### 8.3 Ce que fait un appareil, selon le descripteur du serveur

| Descripteur du serveur | Décision |
|---|---|
| Même `key_id` que l'appareil, sceau valide, génération ≥ celle retenue | synchronisation normale |
| Même `key_id`, sceau faux ou génération en recul | refus (`serveur`), rien n'est écrit |
| Autre `key_id`, `previous.key_id` = clé de l'appareil, passage valide vers ce `key_id`, non échu, mode `douce` | appareil **en retard** : nouvelle clé récupérée avec la phrase de passe, puis synchronisation |
| Autre `key_id`, et pas de passage valide (mode `forcee`, échu, absent, ou appareil plus d'une génération en retard) | appareil **plus à jour** : synchronisation refusée, réimporter le fichier de clé depuis un appareil à jour |
| Autre `key_id` qui ne descend pas de la clé de l'appareil | refus (`autre_cle`) : ce n'est pas le coffre de l'appareil |

Un appareil en retard ou plus à jour **n'écrit rien** sur le serveur (ni entrée, ni descripteur, ni passage).

### 8.4 Déroulement d'une rotation (appareil qui la lance)

1. Synchronisation complète avec la clé actuelle, phrase de passe confirmée ; refus si le descripteur a changé.
2. Nouvelle clé tirée ; nouveau fichier de clé (même phrase en rotation douce, nouvelle phrase obligatoire en
   rotation forcée) ; descripteur v2 et, en rotation douce, passage (7 jours), préparés.
3. **Localement, en une seule écriture** : nouveau fichier de clé, entrées locales rechiffrées et marquées à
   envoyer, et `rotation_en_cours` (descripteur et passage préparés, déjà chiffrés).
4. Sur le serveur : passage déposé (douce) ou supprimé (forcée), puis descripteur v2 ; `rotation_en_cours` effacé.
   Interrompue, la rotation reprend à la synchronisation suivante, à partir de `rotation_en_cours`.
5. Les entrées partent ; celles qui restent sur le serveur sous la clé précédente sont relues par `previous` et
   rechiffrées par n'importe quel appareil à jour.

### 8.5 État local ajouté (`storage.local`, rien en clair)

- `lignee` : `{ key_id, generation }`, la plus haute génération vue pour la clé de l'appareil.
- `descripteur` : le dernier descripteur vérifié (redéposé s'il disparaît du serveur).
- `rotation_en_cours` : `{ descriptor, passage | null }`, rotation préparée pas encore déposée sur le serveur.
- `rotation_recue` : `{ descriptor, passage | null }`, rotation constatée sur le serveur, que l'appareil n'a pas
  encore récupérée (`passage` nul : réimport obligatoire).
- `cle_a_sauvegarder` : `true` tant que le nouveau fichier de clé n'a pas été enregistré après une rotation.

### 8.6 Limites

- Rotation douce : quiconque a l'ancienne clé obtient la nouvelle pendant la période. Elle sert au renouvellement
  ordinaire, **jamais** après une fuite.
- Rotation forcée : un tiers qui a l'ancienne clé **et** un accès au compte du lab pourrait déposer un faux passage
  vers une clé à lui ; les appareils à jour le détectent et le suppriment, mais un appareil en retard pourrait s'y
  laisser prendre. Après une fuite, il faut donc aussi fermer les sessions du lab et changer son mot de passe.
- Avec une rotation par mois et 7 jours de transition : un appareil resté plus d'une semaine sans se déverrouiller
  connecté doit réimporter le fichier de clé depuis un appareil à jour ; **toute copie du fichier de clé sur USB qui
  n'a pas été refaite** après une rotation n'ouvre plus le coffre au bout de 7 jours. Perdre tous ses appareils avec
  une sauvegarde USB périmée, c'est perdre le coffre.
- Deux appareils qui déverrouillent le même jour à quelques secondes d'intervalle peuvent lancer chacun la rotation
  mensuelle : le second constate que le coffre a changé et demande de réimporter le fichier de l'autre.
- Une seule génération en arrière : deux rotations rapprochées laissent un appareil resté hors ligne sans passage
  (réimport). Les fichiers de clé, les copies partageables et les sites « Jamais » d'avant la rotation ne servent
  plus.
- Ce qu'un appareil compromis a lu avant la rotation reste lu : changer aussi les mots de passe des sites.
