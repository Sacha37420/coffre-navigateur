# Coffre du lab — extension de navigateur

Gestionnaire de mots de passe pour Chrome, Edge et Firefox, branché sur le lab :

- les mots de passe sont **chiffrés dans le navigateur** (AES-256-GCM) avant de partir ;
- ils sont rangés dans **votre espace personnel de `storage`** (`coffre/v1/`), qui ne voit que du chiffré ;
- la **clé de chiffrement** est dans un fichier (`.coffre-cle`) que **vous gardez sur une clé USB** et
  que vous chargez vous-même dans chaque navigateur. Elle ne passe jamais par Internet.

- la clé est **renouvelée chaque mois** (au premier déverrouillage d'un appareil connecté) ; vos autres
  appareils ont **7 jours** pour récupérer la nouvelle, chiffrée par l'ancienne. Après une fuite, un
  renouvellement **forcé** impose de réimporter le fichier par clé USB sur chaque appareil (`docs/FORMAT.md` §8).

> ⚠ Perdre toutes les copies du fichier de clé, ou sa phrase de passe, c'est perdre tous les
> mots de passe, sans recours possible. Gardez **deux** copies sur **deux** clés USB, et **refaites-les
> après chaque renouvellement mensuel** : une copie qui a plus de 7 jours de retard n'ouvre plus le coffre.
> N'envoyez jamais ce fichier par email, messagerie ou service en ligne.

Mode d'emploi pour l'utilisateur : `src/pages/guide.html` (aussi ouvert depuis l'extension). Comparaison avec
1Password, Bitwarden, KeePassXC et d'autres : [plus bas](#comparaison-avec-dautres-gestionnaires-de-mots-de-passe).
État d'avancement : `FEUILLE_DE_ROUTE.md`. Format des fichiers : `docs/FORMAT.md`.

## Télécharger et installer

| Navigateur | Linux et Windows | Installation |
|---|---|---|
| **Firefox** | [⬇ coffre-firefox.xpi](https://github.com/Sacha37420/coffre-navigateur/releases/latest/download/coffre-firefox.xpi) | un clic |
| **Chrome** | [⬇ coffre-chrome-edge.zip](https://github.com/Sacha37420/coffre-navigateur/releases/latest/download/coffre-chrome-edge.zip) | mode développeur, 2 minutes |
| **Edge** | [⬇ coffre-chrome-edge.zip](https://github.com/Sacha37420/coffre-navigateur/releases/latest/download/coffre-chrome-edge.zip) (même fichier que Chrome) | mode développeur, 2 minutes |
| **Android** (Chrome compris) | [⬇ coffre-android.apk](https://github.com/Sacha37420/coffre-navigateur/releases/latest/download/coffre-android.apk) | application, 2 minutes |

L'adresse du lab est déjà préremplie dans l'extension. Une fois installée : icône du coffre →
« Configurer le coffre », puis suivez le mode d'emploi intégré.

### Firefox (Linux, Windows)

1. Ouvrez le lien **coffre-firefox.xpi** ci-dessus **avec Firefox**.
2. Firefox affiche « Firefox a empêché ce site de vous demander d'installer un logiciel » :
   cliquez sur **« Continuer l'installation »**.
3. Cliquez sur **« Ajouter »**. L'icône du coffre apparaît dans la barre (sinon : pièce de puzzle 🧩
   → épingler « Coffre du lab »).

Mises à jour : refaire la même chose avec le nouveau fichier ; le coffre et les réglages sont gardés.

### Chrome et Edge (Linux, Windows)

Chrome et Edge n'installent en un clic que depuis leur boutique ; hors boutique, il faut le
**mode développeur**. C'est sans risque pour l'ordinateur, il permet seulement de charger une
extension depuis un dossier.

1. Téléchargez **coffre-chrome-edge.zip**.
2. Décompressez-le dans un dossier **que vous garderez** (par exemple `Documents/coffre-du-lab`) :
   - Windows : clic droit sur le fichier → « Extraire tout… » → choisir le dossier → « Extraire » ;
   - Linux : clic droit → « Extraire ici », ou `unzip coffre-chrome-edge.zip -d ~/coffre-du-lab`.

   ⚠ Ne supprimez pas ce dossier ensuite : le navigateur charge l'extension depuis lui.
3. Ouvrez la page des extensions : tapez `chrome://extensions` (Chrome) ou `edge://extensions`
   (Edge) dans la barre d'adresse.
4. Activez **« Mode développeur »** : en haut à droite dans Chrome, dans la colonne de gauche dans Edge.
5. Cliquez sur **« Charger l'extension non empaquetée »** (Chrome) ou **« Charger l'extension
   décompressée »** (Edge), puis choisissez le dossier de l'étape 2 (celui qui contient `manifest.json`).
6. Épinglez l'icône : pièce de puzzle 🧩 → épingle à côté de « Coffre du lab ».

Mises à jour : téléchargez le nouveau zip, **remplacez le contenu** du même dossier, puis cliquez
sur la flèche circulaire « Actualiser » de l'extension dans la page des extensions. L'identifiant
de l'extension ne change pas : le coffre, la connexion et les réglages sont gardés.

### Android

Chrome pour Android n'accepte aucune extension : sur téléphone, c'est une **application**, « Coffre du
lab », qui garde le même coffre et se synchronise avec vos navigateurs.

1. Sur le téléphone, ouvrez le lien **coffre-android.apk** ci-dessus et téléchargez le fichier.
2. Ouvrez-le (notification de téléchargement, ou application « Fichiers »). Android demande d'autoriser
   votre navigateur à **installer des applications inconnues** : « Paramètres » → activer → retour.
3. Touchez **« Installer »**. Play Protect peut prévenir qu'il ne connaît pas l'application : c'est normal
   pour une application hors Play Store (« Installer quand même »).
4. Ouvrez « Coffre du lab » : branchez la clé USB qui porte votre fichier `.coffre-cle`, « Choisir le
   fichier de clé », phrase de passe. Puis, sur l'accueil, « Se connecter » au lab.

Mises à jour : installez la nouvelle APK par-dessus ; le coffre est gardé. Le numéro de version est
affiché en bas de chaque écran. (Une APK d'essai reçue avant la version 0.5.0 a une autre signature :
désinstallez-la d'abord.)

<!-- comparatif:debut (généré par scripts/comparatif.mjs depuis docs/comparatif.json : ne pas modifier à la main) -->

## Comparaison avec d’autres gestionnaires de mots de passe

Recherche du 31 décembre 2026. Les cases du Coffre du lab viennent de son code et de docs/FORMAT.md ; les autres, des sources ci-dessous (souvent des sites de comparaison, parfois en désaccord) : vérifiez chez l’éditeur.

Légende : ✅ oui, bien couvert · 🟡 partiel ou avec réserve · ❌ non · ❔ non relevé dans les sources (ce qui ne prouve pas que ça n’existe pas). Importance : **Essentiel** (sans lui, le reste ne protège plus), **Important** (réduit nettement le risque), **Utile** (confort ou défense de second rang). Le détail de chaque case est sous le tableau.

| Critère | Importance | **Coffre du lab** | 1Password | Bitwarden | Vaultwarden | KeePassXC | Proton Pass | Dashlane | Apple | Google | LastPass |
|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **Chiffrement et conception** | | | | | | | | | | | |
| Chiffrement de bout en bout par défaut | Essentiel | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | 🟡 | ✅ |
| Second secret hors serveur | Essentiel | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ | ❌ | 🟡 | 🟡 | ❌ |
| Dérivation de la clé | Important | 🟡 | 🟡 | ✅ | ✅ | ✅ | ❔ | ✅ | ❔ | ❔ | 🟡 |
| Algorithme de chiffrement | Utile | ✅ | ✅ | ✅ | ✅ | ✅ | ❔ | ✅ | ❔ | ❔ | ❔ |
| Métadonnées chiffrées | Important | 🟡 | ❔ | ❔ | ❔ | ✅ | ❔ | ❔ | ❔ | ❔ | ❌ |
| Résistance à un serveur malveillant | Essentiel | 🟡 | ✅ | ❌ | ❔ | ✅ | ❔ | 🟡 | ❔ | ❔ | ❌ |
| Intégrité et retour en arrière | Utile | ✅ | ❔ | ❔ | ❔ | 🟡 | ❔ | ❔ | ❔ | ❔ | ❔ |
| **Accès au compte et usage** | | | | | | | | | | | |
| Double authentification du compte | Important | 🟡 | ✅ | ✅ | ✅ | 🟡 | ✅ | ✅ | ✅ | ✅ | ✅ |
| Verrouillage automatique | Important | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | 🟡 | 🟡 | ✅ |
| Déverrouillage biométrique | Utile | 🟡 | ✅ | ✅ | ✅ | 🟡 | ✅ | ✅ | ✅ | ✅ | ✅ |
| Clés d’accès (passkeys) | Important | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❔ |
| Préremplissage prudent | Important | ✅ | ❔ | 🟡 | 🟡 | 🟡 | ❔ | ❔ | ❔ | ❔ | ❔ |
| Santé des mots de passe | Utile | ✅ | ✅ | 🟡 | 🟡 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Alerte de fuite | Utile | 🟡 | ✅ | 🟡 | ❔ | 🟡 | ✅ | ✅ | ✅ | ✅ | ❔ |
| Changement de mot de passe assisté | Utile | ✅ | ❔ | ❔ | ❔ | ❌ | ❔ | ❔ | ❔ | ❔ | ❔ |
| **Preuves et confiance** | | | | | | | | | | | |
| Code ouvert | Important | ✅ | ❌ | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Audits indépendants réguliers et publiés | Essentiel | ❌ | 🟡 | ✅ | 🟡 | 🟡 | ✅ | 🟡 | ❌ | ❌ | ❔ |
| Certification | Utile | ❌ | 🟡 | ❔ | ❌ | ✅ | ❔ | 🟡 | ❔ | ❔ | ❔ |
| Chasse aux failles | Important | ❌ | ✅ | ✅ | ❔ | ❔ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Fonctionnement publié | Important | ✅ | ✅ | ✅ | 🟡 | ✅ | ❔ | ✅ | ✅ | ❔ | ❔ |
| Incidents connus | Essentiel | 🟡 | ✅ | ✅ | 🟡 | 🟡 | 🟡 | ✅ | ✅ | ✅ | ❌ |
| **Clés, données et dépendance** | | | | | | | | | | | |
| Rotation de la clé | Utile | ✅ | ❔ | 🟡 | 🟡 | ❌ | ❔ | ❔ | ❔ | ❔ | ❔ |
| Où sont les données | Important | ✅ | 🟡 | ✅ | ✅ | ✅ | 🟡 | 🟡 | 🟡 | 🟡 | 🟡 |
| Auto-hébergement | Utile | ✅ | ❌ | ✅ | ✅ | 🟡 | ❌ | ❌ | ❌ | ❌ | ❌ |
| Export et départ | Important | 🟡 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Phrase oubliée ou perdue | Important | ❌ | 🟡 | 🟡 | ❌ | ❌ | 🟡 | 🟡 | ✅ | ✅ | 🟡 |
| Copie hors ligne | Utile | 🟡 | ❔ | 🟡 | 🟡 | ✅ | ❔ | ❔ | ❌ | ❌ | ❔ |
| Plateformes | Utile | 🟡 | ✅ | ✅ | ✅ | 🟡 | ✅ | ✅ | 🟡 | 🟡 | ✅ |

<details><summary>Ce que mesure chaque critère</summary>

- **Chiffrement de bout en bout par défaut** (essentiel) : Les données sont chiffrées sur votre appareil, avant de partir. Sans cela, l’éditeur, un employé ou un pirate du serveur lit tout.
- **Second secret hors serveur** (essentiel) : Un secret que le serveur n’a jamais (fichier de clé, Secret Key). Si le serveur est volé, l’attaquant ne peut même pas tenter de deviner votre phrase : c’est ce qui a manqué aux clients de LastPass.
- **Dérivation de la clé** (important) : Ralentit chaque essai de phrase de passe. Argon2 résiste mieux aux cartes graphiques que PBKDF2. Compte surtout s’il n’y a pas de second secret.
- **Algorithme de chiffrement** (utile) : AES-256 et ChaCha20 sont sûrs : tous les produits sérieux les utilisent. Rarement le point faible.
- **Métadonnées chiffrées** (important) : Noms, adresses des sites, identifiants. En clair, ils disent où vous avez des comptes, et aident à vous hameçonner (fuite LastPass).
- **Résistance à un serveur malveillant** (essentiel) : Si le serveur est piraté et ment (étude ETH Zurich, 2026), peut-il vous faire livrer vos mots de passe ? La récupération de compte et le partage étaient les points faibles.
- **Intégrité et retour en arrière** (utile) : Le serveur peut-il servir une ancienne version du coffre, ou modifier un élément sans que vous le voyiez ?
- **Double authentification du compte** (important) : Protège l’accès au compte et aux données chiffrées. Ne protège pas un coffre déjà volé.
- **Verrouillage automatique** (important) : Referme le coffre après inactivité : protège un appareil laissé ouvert ou volé allumé.
- **Déverrouillage biométrique** (utile) : Confort ; permet une phrase plus longue sans la taper sans cesse.
- **Clés d’accès (passkeys)** (important) : Remplacent le mot de passe par une clé liée au site : rien à voler, rien à taper sur un faux site. La meilleure défense contre l’hameçonnage.
- **Préremplissage prudent** (important) : Proposer le mot de passe seulement sur le bon site (origine exacte), au clic : évite de le remplir sur un faux site ou dans un cadre caché.
- **Santé des mots de passe** (utile) : Signale les mots de passe faibles, réutilisés ou anciens : ceux qu’il faut changer d’abord.
- **Alerte de fuite** (utile) : Prévient quand un site où vous avez un compte, ou votre adresse, apparaît dans une fuite connue.
- **Changement de mot de passe assisté** (utile) : Changer le mot de passe sur le site depuis le gestionnaire, sans risque de perdre le nouveau : utile pour remplacer vite les mots de passe faibles, anciens ou ayant fuité.
- **Code ouvert** (important) : Chacun peut relire le code : les erreurs ont plus de chances d’être vues. Ne remplace pas un audit.
- **Audits indépendants réguliers et publiés** (essentiel) : Une entreprise spécialisée cherche les failles, et publie le rapport. C’est la preuve que la conception tient dans le code réel.
- **Certification** (utile) : Évaluation officielle (ANSSI CSPN en France) d’une version précise. Rare pour un gestionnaire grand public.
- **Chasse aux failles** (important) : Des chercheurs sont payés pour signaler une faille au lieu de l’exploiter.
- **Fonctionnement publié** (important) : Un document qui dit comment le chiffrement est fait : sans lui, impossible de juger.
- **Incidents connus** (essentiel) : L’histoire réelle : une fuite de coffres, et comment elle a été gérée, en dit long. Un produit trop récent n’a pas d’histoire.
- **Rotation de la clé** (utile) : Changer la clé qui chiffre tout : une copie volée de l’ancienne se périme, et on peut couper l’accès après une fuite.
- **Où sont les données** (important) : Chez l’éditeur, chez vous, ou nulle part (fichier local). Change qui peut voler le coffre chiffré.
- **Auto-hébergement** (utile) : Garder le serveur chez soi : plus de contrôle, mais sa sécurité devient la vôtre.
- **Export et départ** (important) : Pouvoir partir avec ses données : sans export, vous dépendez de l’outil. Un export en clair doit rester exceptionnel.
- **Phrase oubliée ou perdue** (important) : Toute récupération est un passage de plus pour un attaquant ; aucune, et une perte est définitive. Un choix à connaître.
- **Copie hors ligne** (utile) : Une copie qui ne dépend d’aucun serveur : votre dernier recours.
- **Plateformes** (utile) : Où il fonctionne : un outil absent d’un appareil pousse à recopier des mots de passe ailleurs.

</details>

<details><summary>Détail : Coffre du lab (votre extension et votre application)</summary>

- ✅ **Chiffrement de bout en bout par défaut** : Oui, toujours
- ✅ **Second secret hors serveur** : Oui : fichier de clé sur USB, jamais envoyé
- 🟡 **Dérivation de la clé** : PBKDF2-SHA256, 600 000 itérations
- ✅ **Algorithme de chiffrement** : AES-256-GCM, données associées
- 🟡 **Métadonnées chiffrées** : Oui (noms, sites, identifiants) ; le serveur voit le nombre, la taille et les dates
- 🟡 **Résistance à un serveur malveillant** : Conçu contre (descripteur scellé, retour en arrière refusé, ni récupération ni partage) ; jamais testé par un tiers
- ✅ **Intégrité et retour en arrière** : Oui : sceau et génération du descripteur
- 🟡 **Double authentification du compte** : Par le compte du lab (Keycloak)
- ✅ **Verrouillage automatique** : Oui, délai réglable
- 🟡 **Déverrouillage biométrique** : Android seulement
- ❌ **Clés d’accès (passkeys)** : Non
- ✅ **Préremplissage prudent** : Origine exacte, au clic, cadre de l’extension
- ✅ **Santé des mots de passe** : Solidité (liste intégrée, hors ligne), réutilisation, âge du mot de passe
- 🟡 **Alerte de fuite** : Liste hors ligne de 100 000 mots de passe courants ; pas d’alerte de fuite de compte
- ✅ **Changement de mot de passe assisté** : Assisté (extension) : nouveau enregistré avant, contrôles, rien de perdu en cas de doute
- ✅ **Code ouvert** : Oui, dans votre dépôt
- ❌ **Audits indépendants réguliers et publiés** : Aucun
- ❌ **Certification** : Aucune
- ❌ **Chasse aux failles** : Aucune
- ✅ **Fonctionnement publié** : docs/FORMAT.md
- 🟡 **Incidents connus** : Aucun, mais pas encore utilisé en vrai
- ✅ **Rotation de la clé** : Chaque mois (7 jours de transition), et forcée après une fuite
- ✅ **Où sont les données** : Votre lab (storage)
- ✅ **Auto-hébergement** : Oui
- 🟡 **Export et départ** : Fichier de clé et format publiés ; pas d’export en clair
- ❌ **Phrase oubliée ou perdue** : Aucune récupération
- 🟡 **Copie hors ligne** : Fichier de clé sur USB ; entrées sur le lab
- 🟡 **Plateformes** : Chrome, Edge, Firefox, Android

</details>

<details><summary>Détail : 1Password (AgileBits, cloud)</summary>

- ✅ **Chiffrement de bout en bout par défaut** : Oui
- ✅ **Second secret hors serveur** : Oui : Secret Key de 128 bits
- 🟡 **Dérivation de la clé** : PBKDF2-SHA256, 650 000 itérations
- ✅ **Algorithme de chiffrement** : AES-256-GCM
- ❔ **Métadonnées chiffrées** : Non relevé
- ✅ **Résistance à un serveur malveillant** : 2 scénarios, le meilleur des 4 testés
- ❔ **Intégrité et retour en arrière** : Non relevé
- ✅ **Double authentification du compte** : Oui
- ✅ **Verrouillage automatique** : Oui
- ✅ **Déverrouillage biométrique** : Oui
- ✅ **Clés d’accès (passkeys)** : Oui
- ❔ **Préremplissage prudent** : Non relevé
- ✅ **Santé des mots de passe** : Watchtower
- ✅ **Alerte de fuite** : Oui
- ❔ **Changement de mot de passe assisté** : Non relevé
- ❌ **Code ouvert** : Non
- 🟡 **Audits indépendants réguliers et publiés** : Oui, mais les sources divergent sur les rapports récents
- 🟡 **Certification** : SOC 2 Type 2 (organisation)
- ✅ **Chasse aux failles** : Oui (HackerOne)
- ✅ **Fonctionnement publié** : Livre blanc de sécurité
- ✅ **Incidents connus** : Aucune fuite de coffres connue
- ❔ **Rotation de la clé** : Non relevé
- 🟡 **Où sont les données** : Leur cloud
- ❌ **Auto-hébergement** : Non
- ✅ **Export et départ** : Oui
- 🟡 **Phrase oubliée ou perdue** : Kit de secours, organisateur de la famille
- ❔ **Copie hors ligne** : Non relevé
- ✅ **Plateformes** : Toutes

</details>

<details><summary>Détail : Bitwarden (cloud ou serveur officiel)</summary>

- ✅ **Chiffrement de bout en bout par défaut** : Oui
- ❌ **Second secret hors serveur** : Non : mot de passe maître seul
- ✅ **Dérivation de la clé** : PBKDF2 600 000 minimum, ou Argon2id
- ✅ **Algorithme de chiffrement** : AES-256-CBC + HMAC
- ❔ **Métadonnées chiffrées** : Non relevé
- ❌ **Résistance à un serveur malveillant** : 12 scénarios, la plupart corrigés
- ❔ **Intégrité et retour en arrière** : Non relevé
- ✅ **Double authentification du compte** : Oui
- ✅ **Verrouillage automatique** : Oui
- ✅ **Déverrouillage biométrique** : Oui
- ✅ **Clés d’accès (passkeys)** : Oui
- 🟡 **Préremplissage prudent** : Domaine par défaut, réglable
- 🟡 **Santé des mots de passe** : Rapports (payant)
- 🟡 **Alerte de fuite** : Rapports (payant)
- ❔ **Changement de mot de passe assisté** : Non relevé
- ✅ **Code ouvert** : Oui
- ✅ **Audits indépendants réguliers et publiés** : Chaque année (Cure53 et autres)
- ❔ **Certification** : Non relevé
- ✅ **Chasse aux failles** : Oui (HackerOne)
- ✅ **Fonctionnement publié** : Livre blanc de sécurité
- ✅ **Incidents connus** : Aucune fuite de coffres connue
- 🟡 **Rotation de la clé** : À la main, déconnecte les autres sessions
- ✅ **Où sont les données** : Leur cloud, ou chez vous
- ✅ **Auto-hébergement** : Oui
- ✅ **Export et départ** : Oui, dont chiffré
- 🟡 **Phrase oubliée ou perdue** : Accès d’urgence (payant)
- 🟡 **Copie hors ligne** : Export
- ✅ **Plateformes** : Toutes

</details>

<details><summary>Détail : Vaultwarden (serveur libre compatible Bitwarden)</summary>

- ✅ **Chiffrement de bout en bout par défaut** : Oui (clients Bitwarden)
- ❌ **Second secret hors serveur** : Non
- ✅ **Dérivation de la clé** : Comme Bitwarden
- ✅ **Algorithme de chiffrement** : Comme Bitwarden
- ❔ **Métadonnées chiffrées** : Non relevé
- ❔ **Résistance à un serveur malveillant** : Non testé
- ❔ **Intégrité et retour en arrière** : Non relevé
- ✅ **Double authentification du compte** : Oui
- ✅ **Verrouillage automatique** : Clients Bitwarden
- ✅ **Déverrouillage biométrique** : Clients Bitwarden
- ✅ **Clés d’accès (passkeys)** : Clients Bitwarden
- 🟡 **Préremplissage prudent** : Comme Bitwarden
- 🟡 **Santé des mots de passe** : Selon les clients
- ❔ **Alerte de fuite** : Non relevé
- ❔ **Changement de mot de passe assisté** : Non relevé
- ✅ **Code ouvert** : Oui
- 🟡 **Audits indépendants réguliers et publiés** : BSI (CAOS) sur la v1.30.3 : deux failles graves, corrigées
- ❌ **Certification** : Aucune
- ❔ **Chasse aux failles** : Non relevé
- 🟡 **Fonctionnement publié** : Celui de Bitwarden
- 🟡 **Incidents connus** : Failles publiées et corrigées
- 🟡 **Rotation de la clé** : Comme Bitwarden
- ✅ **Où sont les données** : Chez vous seulement
- ✅ **Auto-hébergement** : Oui
- ✅ **Export et départ** : Oui
- ❌ **Phrase oubliée ou perdue** : Non
- 🟡 **Copie hors ligne** : Export
- ✅ **Plateformes** : Celles de Bitwarden

</details>

<details><summary>Détail : KeePassXC (fichier local (KeePassDX sur Android))</summary>

- ✅ **Chiffrement de bout en bout par défaut** : Oui (fichier chiffré)
- ✅ **Second secret hors serveur** : Facultatif : fichier de clé, YubiKey
- ✅ **Dérivation de la clé** : Argon2
- ✅ **Algorithme de chiffrement** : AES-256 ou ChaCha20
- ✅ **Métadonnées chiffrées** : Tout le fichier est chiffré
- ✅ **Résistance à un serveur malveillant** : Sans objet : pas de serveur
- 🟡 **Intégrité et retour en arrière** : Selon votre façon de synchroniser
- 🟡 **Double authentification du compte** : Sans objet ; YubiKey possible
- ✅ **Verrouillage automatique** : Oui
- 🟡 **Déverrouillage biométrique** : Selon le système
- ✅ **Clés d’accès (passkeys)** : Oui
- 🟡 **Préremplissage prudent** : Par l’extension KeePassXC-Browser
- ✅ **Santé des mots de passe** : Rapport de santé
- 🟡 **Alerte de fuite** : Vérification des fuites connues
- ❌ **Changement de mot de passe assisté** : Non
- ✅ **Code ouvert** : Oui
- 🟡 **Audits indépendants réguliers et publiés** : Revue indépendante en 2023 (bénévole)
- ✅ **Certification** : Visa ANSSI CSPN (nov. 2025, v2.7.9, Windows 10)
- ❔ **Chasse aux failles** : Non relevé
- ✅ **Fonctionnement publié** : Format KDBX documenté
- 🟡 **Incidents connus** : Failles de gravité faible à moyenne corrigées
- ❌ **Rotation de la clé** : Non
- ✅ **Où sont les données** : Chez vous, aucun serveur
- 🟡 **Auto-hébergement** : Sans objet
- ✅ **Export et départ** : Oui
- ❌ **Phrase oubliée ou perdue** : Aucune récupération
- ✅ **Copie hors ligne** : Oui, c’est le principe
- 🟡 **Plateformes** : Ordinateurs ; Android par KeePassDX

</details>

<details><summary>Détail : Proton Pass (Proton, cloud en Suisse)</summary>

- ✅ **Chiffrement de bout en bout par défaut** : Oui
- ❌ **Second secret hors serveur** : Non : mot de passe du compte Proton
- ❔ **Dérivation de la clé** : Non relevé
- ❔ **Algorithme de chiffrement** : Non relevé
- ❔ **Métadonnées chiffrées** : Non relevé
- ❔ **Résistance à un serveur malveillant** : Non testé
- ❔ **Intégrité et retour en arrière** : Non relevé
- ✅ **Double authentification du compte** : Oui
- ✅ **Verrouillage automatique** : Oui
- ✅ **Déverrouillage biométrique** : Oui
- ✅ **Clés d’accès (passkeys)** : Oui
- ❔ **Préremplissage prudent** : Non relevé
- ✅ **Santé des mots de passe** : Pass Monitor
- ✅ **Alerte de fuite** : Oui
- ❔ **Changement de mot de passe assisté** : Non relevé
- ✅ **Code ouvert** : Oui
- ✅ **Audits indépendants réguliers et publiés** : Cure53 (2023), Recurity Labs (2026, aucune faille grave)
- ❔ **Certification** : Non relevé
- ✅ **Chasse aux failles** : Oui
- ❔ **Fonctionnement publié** : Non relevé
- 🟡 **Incidents connus** : Failles corrigées en 2024
- ❔ **Rotation de la clé** : Non relevé
- 🟡 **Où sont les données** : Leur cloud
- ❌ **Auto-hébergement** : Non
- ✅ **Export et départ** : Oui
- 🟡 **Phrase oubliée ou perdue** : Récupération du compte Proton
- ❔ **Copie hors ligne** : Non relevé
- ✅ **Plateformes** : Toutes

</details>

<details><summary>Détail : Dashlane (cloud)</summary>

- ✅ **Chiffrement de bout en bout par défaut** : Oui
- ❌ **Second secret hors serveur** : Non : mot de passe maître
- ✅ **Dérivation de la clé** : Argon2 (PBKDF2 pour les anciens comptes)
- ✅ **Algorithme de chiffrement** : AES-256-CBC + HMAC
- ❔ **Métadonnées chiffrées** : Non relevé
- 🟡 **Résistance à un serveur malveillant** : 6 scénarios
- ❔ **Intégrité et retour en arrière** : Non relevé
- ✅ **Double authentification du compte** : Oui
- ✅ **Verrouillage automatique** : Oui
- ✅ **Déverrouillage biométrique** : Oui
- ✅ **Clés d’accès (passkeys)** : Oui
- ❔ **Préremplissage prudent** : Non relevé
- ✅ **Santé des mots de passe** : Santé des mots de passe
- ✅ **Alerte de fuite** : Oui
- ❔ **Changement de mot de passe assisté** : Non relevé
- ❌ **Code ouvert** : Non
- 🟡 **Audits indépendants réguliers et publiés** : Peu de rapports publics
- 🟡 **Certification** : SOC 2, ISO 27001 annoncés (organisation)
- ✅ **Chasse aux failles** : Oui
- ✅ **Fonctionnement publié** : Livre blanc
- ✅ **Incidents connus** : Aucune fuite de coffres connue
- ❔ **Rotation de la clé** : Non relevé
- 🟡 **Où sont les données** : Leur cloud
- ❌ **Auto-hébergement** : Non
- ✅ **Export et départ** : Oui
- 🟡 **Phrase oubliée ou perdue** : Par appareil ou administrateur
- ❔ **Copie hors ligne** : Non relevé
- ✅ **Plateformes** : Toutes

</details>

<details><summary>Détail : Mots de passe Apple (trousseau iCloud)</summary>

- ✅ **Chiffrement de bout en bout par défaut** : Oui, par défaut
- 🟡 **Second secret hors serveur** : Lié à vos appareils et à leur code
- ❔ **Dérivation de la clé** : Non publié
- ❔ **Algorithme de chiffrement** : Non relevé
- ❔ **Métadonnées chiffrées** : Non relevé
- ❔ **Résistance à un serveur malveillant** : Non testé
- ❔ **Intégrité et retour en arrière** : Non relevé
- ✅ **Double authentification du compte** : Compte Apple
- 🟡 **Verrouillage automatique** : Verrouillage de l’appareil
- ✅ **Déverrouillage biométrique** : Oui
- ✅ **Clés d’accès (passkeys)** : Oui
- ❔ **Préremplissage prudent** : Non relevé
- ✅ **Santé des mots de passe** : Recommandations de sécurité
- ✅ **Alerte de fuite** : Oui
- ❔ **Changement de mot de passe assisté** : Non relevé
- ❌ **Code ouvert** : Non
- ❌ **Audits indépendants réguliers et publiés** : Aucun audit public du coffre
- ❔ **Certification** : Non relevé
- ✅ **Chasse aux failles** : Apple Security Bounty
- ✅ **Fonctionnement publié** : Guide de sécurité des plateformes
- ✅ **Incidents connus** : Aucune fuite de coffres connue
- ❔ **Rotation de la clé** : Non relevé
- 🟡 **Où sont les données** : iCloud
- ❌ **Auto-hébergement** : Non
- ✅ **Export et départ** : Oui
- ✅ **Phrase oubliée ou perdue** : Par vos appareils, ou Apple
- ❌ **Copie hors ligne** : Non
- 🟡 **Plateformes** : Apple ; Windows par iCloud

</details>

<details><summary>Détail : Gestionnaire Google (Chrome et Android)</summary>

- 🟡 **Chiffrement de bout en bout par défaut** : Seulement avec le chiffrement sur l’appareil
- 🟡 **Second secret hors serveur** : Une fois ce chiffrement activé
- ❔ **Dérivation de la clé** : Non publié
- ❔ **Algorithme de chiffrement** : Non relevé
- ❔ **Métadonnées chiffrées** : Non relevé
- ❔ **Résistance à un serveur malveillant** : Non testé
- ❔ **Intégrité et retour en arrière** : Non relevé
- ✅ **Double authentification du compte** : Compte Google
- 🟡 **Verrouillage automatique** : Verrouillage de l’appareil
- ✅ **Déverrouillage biométrique** : Oui
- ✅ **Clés d’accès (passkeys)** : Oui
- ❔ **Préremplissage prudent** : Non relevé
- ✅ **Santé des mots de passe** : Check-up des mots de passe
- ✅ **Alerte de fuite** : Oui
- ❔ **Changement de mot de passe assisté** : Non relevé
- ❌ **Code ouvert** : Non
- ❌ **Audits indépendants réguliers et publiés** : Aucun audit public du coffre
- ❔ **Certification** : Non relevé
- ✅ **Chasse aux failles** : Google VRP
- ❔ **Fonctionnement publié** : Non relevé
- ✅ **Incidents connus** : Aucune fuite de coffres connue
- ❔ **Rotation de la clé** : Non relevé
- 🟡 **Où sont les données** : Compte Google
- ❌ **Auto-hébergement** : Non
- ✅ **Export et départ** : Oui
- ✅ **Phrase oubliée ou perdue** : Par le compte Google
- ❌ **Copie hors ligne** : Non
- 🟡 **Plateformes** : Chrome et Android

</details>

<details><summary>Détail : LastPass (cloud — à éviter)</summary>

- ✅ **Chiffrement de bout en bout par défaut** : Oui
- ❌ **Second secret hors serveur** : Non : mot de passe maître seul
- 🟡 **Dérivation de la clé** : PBKDF2 600 000, imposé après la fuite
- ❔ **Algorithme de chiffrement** : Non relevé
- ❌ **Métadonnées chiffrées** : Adresses des sites en clair lors de la fuite de 2022
- ❌ **Résistance à un serveur malveillant** : 7 scénarios
- ❔ **Intégrité et retour en arrière** : Non relevé
- ✅ **Double authentification du compte** : Oui
- ✅ **Verrouillage automatique** : Oui
- ✅ **Déverrouillage biométrique** : Oui
- ❔ **Clés d’accès (passkeys)** : Non relevé
- ❔ **Préremplissage prudent** : Non relevé
- ✅ **Santé des mots de passe** : Tableau de sécurité
- ❔ **Alerte de fuite** : Non relevé
- ❔ **Changement de mot de passe assisté** : Non relevé
- ❌ **Code ouvert** : Non
- ❔ **Audits indépendants réguliers et publiés** : Non relevé
- ❔ **Certification** : Non relevé
- ✅ **Chasse aux failles** : Oui
- ❔ **Fonctionnement publié** : Non relevé
- ❌ **Incidents connus** : Coffres de plus de 25 millions d’utilisateurs volés en 2022 ; environ 35 M$ de cryptomonnaies volés depuis
- ❔ **Rotation de la clé** : Non relevé
- 🟡 **Où sont les données** : Leur cloud
- ❌ **Auto-hébergement** : Non
- ✅ **Export et départ** : Oui
- 🟡 **Phrase oubliée ou perdue** : Par appareil
- ❔ **Copie hors ligne** : Non relevé
- ✅ **Plateformes** : Toutes

</details>

### Prix par an

Formule individuelle payée à l’année, en dollars américains (les prix en euros diffèrent).

| Application | Par an | Remarques |
|---|--:|---|
| Coffre du lab | 0 $ | votre serveur |
| KeePassXC | 0 $ | gratuit |
| Vaultwarden | 0 $ | votre serveur |
| Mots de passe Apple | 0 $ | gratuit |
| Gestionnaire Google | 0 $ | gratuit |
| Bitwarden | 19,80 $ | familles 47,88 $ (6) ; gratuit possible |
| Proton Pass | 35,88 $ | familles 59,88 $ (6) ; gratuit possible |
| LastPass | environ 36 $ | familles 48 $ (6) |
| 1Password | 47,88 $ | familles 71,88 $ (5) ; pas de gratuit |
| Dashlane | environ 60 $ | familles environ 90 $ (10) ; pas de gratuit |

### Sources

Les sites des éditeurs et les rapports officiels font foi ; beaucoup de chiffres viennent de sites de comparaison.

- [Étude ETH Zurich, serveur malveillant (février 2026)](https://ethz.ch/en/news-and-events/eth-news/news/2026/02/password-managers-less-secure-than-promised.html)
- [The Hacker News : 25 attaques de récupération de mots de passe](https://thehackernews.com/2026/02/study-uncovers-25-password-recovery.html)
- [SecurityWeek : coffres vulnérables à un serveur malveillant](https://www.securityweek.com/password-managers-vulnerable-to-vault-compromise-under-malicious-server/)
- [Livre blanc de sécurité de 1Password (2SKD, PBKDF2 650 000)](https://agilebits.github.io/security-design/1Password_Security_Design.pdf)
- [1Password : historique du livre blanc](https://agilebits.github.io/security-design/changelog.html)
- [Prix 1Password 2026](https://www.usecarly.com/blog/1password-pricing/)
- [Prix 1Password 2026 (hausse de mars 2026)](https://tools8020.com/tools/1password/pricing/)
- [Livre blanc de sécurité de Bitwarden](https://bitwarden.com/help/bitwarden-security-white-paper/)
- [Bitwarden : rotation de la clé de chiffrement](https://bitwarden.com/help/account-encryption-key/)
- [Prix Bitwarden 2026](https://safepasswordgenerator.net/blog/bitwarden-pricing-2026/)
- [Vaultwarden : audits](https://raw.githubusercontent.com/wiki/dani-garcia/vaultwarden/Audits.md)
- [heise : failles signalées par le BSI dans Vaultwarden](https://heise.de/-9982432)
- [KeePassXC : visa ANSSI CSPN et revue de 2023](https://europeanpurpose.com/compare/keepass-vs-keepassxc)
- [KeePassXC sur Wikipédia](https://en.wikipedia.org/wiki/KeePassXC)
- [Proton Pass : prix 2026](https://cyberpresso.com/blog/proton-pass-pricing)
- [Proton Pass : audits Cure53 et Recurity Labs](https://oreaxe.com/tools/proton-pass-review/)
- [Proton Pass sur Wikipédia](https://en.wikipedia.org/wiki/Proton_Pass)
- [Dashlane : sécurité et prix 2026](https://www.panicvault.org/password-managers/is-dashlane-safe/)
- [Apple : sécurité des données iCloud](https://support.apple.com/en-us/102651)
- [Mots de passe Apple et Gestionnaire Google](https://pandromeda.com/security/google-password-manager-vs-apple-passwords-which-should-you-use)
- [TechCrunch : coffres LastPass volés (2022)](https://techcrunch.com/2022/12/22/lastpass-customer-password-vaults-stolen/)
- [TechRadar : vols de cryptomonnaies après la fuite LastPass](https://www.techradar.com/pro/security/historic-lastpass-breach-enabling-cryptocurrency-theft-investigation-reveals)
- [LastPass : avis et prix 2026](https://www.panicvault.org/password-managers/lastpass-review/)

<!-- comparatif:fin -->

## Publier une nouvelle version (mainteneur)

Réglages du dépôt, une fois (Settings → Secrets and variables → Actions) :
- variable `LAB_URL` = l'adresse du lab à préremplir ;
- secrets `AMO_JWT_ISSUER` et `AMO_JWT_SECRET` = clés d'API addons.mozilla.org (« Outils » →
  « Gérer les clés d'API »). Sans eux, Firefox est publié **non signé** et ne s'installe pas en un clic.
- secrets `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` =
  clé de publication de l'application Android. Sans eux, pas d'APK. **Gardez une copie du keystore hors de
  GitHub** : perdu, plus aucune mise à jour ne s'installe par-dessus l'application. Son empreinte SHA-256
  doit figurer dans `https://<domaine>/.well-known/assetlinks.json` (connexion au lab).

Puis, après avoir mis `version` à jour dans `package.json` et poussé : onglet **Actions** →
**publication** → **Run workflow**, en donnant la version (par exemple `0.4.0`) ; ou bien, depuis un
poste qui a le droit de pousser des étiquettes :

```bash
git tag v0.3.0 && git push origin v0.3.0
```

Le workflow `publication` teste, construit, contrôle (`web-ext lint`), fait signer la version
Firefox par Mozilla (diffusion « non listée » : signée, mais absente de leur catalogue) et publie
la Release : les liens ci-dessus pointent toujours vers la dernière.

## Développer

```bash
npm test                          # tests unitaires (Node ≥ 20, aucune dépendance)
npm run build                     # dist/chrome (Chrome et Edge) et dist/firefox
npm run essai                     # parcours complet dans Chromium (Playwright)
npm run paquets                   # paquets/ : coffre-chrome-edge.zip, coffre-firefox-non-signe.zip
```

**Adresse du lab préremplie** (facultatif, recommandé pour votre installation) : copier
`config.local.example.json` en `config.local.json` et y mettre l'adresse du lab. Ce fichier est
ignoré par git ; `npm run build` l'intègre à `dist/`. L'utilisateur clique encore « Enregistrer
l'adresse » : c'est ce clic qui demande au navigateur l'autorisation d'accès au site.

Charger l'extension non empaquetée pour l'essayer :
- **Chrome / Edge** : `chrome://extensions` (ou `edge://extensions`) → « Mode développeur » →
  « Charger l'extension non empaquetée » → `dist/chrome`.
- **Firefox** : `about:debugging#/runtime/this-firefox` → « Charger un module temporaire » →
  `dist/firefox/manifest.json`.

## Réglages côté lab (une fois, par l'administrateur, depuis la racine du lab)

Aucun nouveau service : un client Keycloak pour l'extension, et son ajout à la liste des clients
de confiance de `storage`. `storage` n'est pas modifié.

**1. Client Keycloak `coffre-navigateur`** — public, PKCE S256, sans dossier d'app (`--no-env`),
ouvert à tout compte membre d'**au moins un groupe** (même liste que `oauth-hub`) :

```bash
bash scripts/create-app-client.sh coffre-navigateur --public --no-env --pkce \
  --native-redirect 'https://kainmmlggnfinglcapceocelpngjhnol.chromiumapp.org/' \
  --native-redirect 'https://9b3af4d723281ec8a520114f8d952e5d3743cd4f.extensions.allizom.org/' \
  $(grep -o -- '--require-group [^ ]*' oauth-hub/.keycloak-client-opts)
```

- La première adresse est celle de Chrome et d'Edge (identifiant fixé par la clé du manifeste).
- La seconde est celle que Firefox calcule pour `coffre-navigateur@lab.local` (empreinte SHA-1 de
  l'identifiant). **À vérifier** au premier essai sous Firefox : l'adresse réelle est affichée dans
  la page de gestion, « Informations pour l'administrateur du lab ». Si elle diffère, relancer la
  commande avec la bonne adresse (une URI de retour s'ajoute, elle ne remplace rien).
- Comme pour `oauth-hub` : un **nouveau groupe LDAP** doit aussi être ajouté à ce client.

**1 bis. Origine de l'extension dans les « Web origins » du client** — sans elle, Keycloak refuse
l'échange du code par `403 {"error":"Invalid origin"}` (Chrome et Edge envoient l'en-tête
`Origin: chrome-extension://kainmmlggnfinglcapceocelpngjhnol`). `create-app-client.sh` ne l'ajoute pas : par
l'API d'administration (adresse interne), ajouter `chrome-extension://kainmmlggnfinglcapceocelpngjhnol` aux
`webOrigins` du client `coffre-navigateur`, sans retirer les autres. ⚠ Relancer `create-app-client.sh` avec
`--prune-uris` la retirerait. Firefox envoie `moz-extension://<identifiant interne>`, propre à chaque
installation (visible dans `about:debugging`) : à ajouter de la même façon pour chaque Firefox.

**2. Autoriser l'extension à appeler `storage`** — la clé `KEYCLOAK_*` est gérée par le cadriciel,
`app-env.sh` la refuse : édition directe, puis redémarrage sans reconstruction :

```bash
grep '^KEYCLOAK_TRUSTED_CLIENTS=' storage/.env
```

```bash
grep -q '^KEYCLOAK_TRUSTED_CLIENTS=.*coffre-navigateur' storage/.env \
  || sed -i '/^KEYCLOAK_TRUSTED_CLIENTS=/ s/$/,coffre-navigateur/' storage/.env
```

```bash
bash scripts/app-restart.sh storage
```

L'utilisateur doit aussi satisfaire `KEYCLOAK_REQUIRED_GROUPS` de `storage/.env` (contrôle inchangé).

> `storage` répond **403**, et non 401, sans jeton ou avec un jeton expiré ou révoqué
> (`authenticate_header` absent de sa classe d'authentification). L'extension en tient compte : sur
> 401 comme sur 403, elle renouvelle son jeton une fois avant de conclure à un refus.

**3. Essai** : charger l'extension, créer un coffre, « Gérer le coffre » → « Connexion au lab » :
adresse `https://<domaine>`, « Enregistrer l'adresse » (le navigateur demande l'autorisation pour
ce seul site), « Se connecter ». Une entrée créée dans un navigateur doit apparaître dans l'autre
après « Synchroniser maintenant ».
