# Liste des mots de passe courants

`mots-de-passe-courants.txt` : un mot de passe par ligne, en minuscules (NFC), 4 caractères au moins, sans doublon.
Sert à la vérification de solidité (lot 18), **sur l'appareil seulement** : aucun mot de passe ni rien qui en soit
dérivé ne part sur le réseau.

Origine :
- les 100 000 mots de passe les plus fréquents de la liste « xato-net-10-million-passwords » (Mark Burnett), telle que
  publiée dans SecLists (https://github.com/danielmiessler/SecLists, `Passwords/Common-Credentials/`,
  licence MIT, © 2018 Daniel Miessler) ; fichier source : empreinte SHA-256
  `1472aafa2561df5e3293aee252aee3ca660c12b399a283cf808bb01b39be388b` (relevée le 2026-12-31) ;
- complétés par une courte liste de mots de passe français courants écrite pour ce projet (azerty, motdepasse, soleil…).

Pour la refaire : télécharger le fichier source, passer en minuscules NFC, retirer ce qui fait moins de 4 caractères
et les doublons, en gardant l'ordre de fréquence.
