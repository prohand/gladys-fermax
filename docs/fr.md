# Fermax

Pilotez vos interphones vidéo **Fermax Blue** (DUOX PLUS, moniteurs Wi-Fi VEO-XS / VEO-XL, et tout interphone compatible avec l'application mobile Fermax Blue / DuoxMe) depuis Gladys : ouvrir les portes, appuyer sur le bouton F1, appeler le gardien, activer ou couper la photo du visiteur, et suivre la connexion de l'interphone et qui a ouvert la porte.

L'intégration passe par le **cloud Fermax**, comme l'application mobile : l'interphone doit être connecté à internet, et rien ne passe par votre réseau local.

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **Fermax** et cliquez sur **Installer**.
3. Attendez que le conteneur démarre : l'intégration apparaît dans la liste.

## Configuration

Ouvrez l'onglet **Configuration** de l'intégration :

- **E-mail** et **Mot de passe** : ceux de votre compte Fermax Blue (l'application mobile).
- **Identifiants OAuth de l'application** : Fermax ne publie pas d'API publique, Gladys se fait donc passer pour l'application Fermax Blue et a besoin des identifiants de client OAuth de cette application. Ils ne sont pas fournis avec l'intégration : extrayez-les vous-même du paquet Android de l'application, en suivant le [guide de l'intégration Home Assistant](https://github.com/bvis/fermax-blue-hass#api-credentials) (sa valeur `fermax_auth_basic`). Le champ accepte l'en-tête complet `Basic ...`, sa seule valeur base64, ou `client_id:client_secret`.
- **Intervalle de rafraîchissement** : fréquence de lecture des interphones dans le cloud (5 minutes par défaut, une minute minimum).
- **Avancé** : les serveurs de production Fermax Blue (`oauth-pro-duoxme.fermax.io` et `pro-duoxme.fermax.io`). Ne les changez que si Fermax déplace son API.

Enregistrez, puis cliquez sur **Tester la connexion** : le bouton liste les interphones trouvés sur le compte. Le mot de passe et les identifiants restent dans Gladys et ne sont jamais écrits dans les logs.

## Appareils

Chaque interphone associé au compte apparaît dans l'onglet **Découverte** ; ajoutez ceux que vous voulez. Un interphone propose (noms des fonctions en anglais, renommables dans Gladys) :

- un bouton **Open ...** par porte affichée dans l'application ;
- **F1 button** (bouton F1 ; son effet dépend de l'installation : une deuxième porte, un éclairage...) ;
- **Visitor photo** : active ou coupe la photo automatique des visiteurs ;
- **Connection** : l'état donné par le cloud Fermax (`Connected`, `Disconnected`) ;
- **Wi-Fi signal** : le signal du moniteur, en barres ;
- **Last door opening** : heure, porte et compte de la dernière ouverture.

Les états sont lus à l'intervalle de rafraîchissement, seulement pour les interphones ajoutés à Gladys.

## Scènes et tableaux de bord

**Déclencheurs**

- **Porte ouverte** : une porte a été ouverte (depuis l'application ou par un autre membre de l'installation). Filtre par interphone. Variables : la porte, qui l'a ouverte, et quand. L'ouverture est vue dans l'historique d'ouverture, au rafraîchissement suivant : le déclencheur suit l'intervalle de rafraîchissement. Les ouvertures demandées par Gladys elle-même ne sont pas signalées, une scène ne peut donc pas boucler.
- **Connexion de l'interphone modifiée** : un interphone s'est connecté ou déconnecté du cloud Fermax. Filtres par interphone et par nouvel état. Variable : le nouvel état (`connected` ou `disconnected`).

**Actions**

- **Ouvrir une porte Fermax** : ouvre une porte de l'interphone choisi ; indiquez le nom de la porte (comme dans l'application), ou laissez vide pour la première. Sorties : `opened` (faux si le cloud a échoué) et la porte ouverte (`door`).
- **Appuyer sur le bouton F1** : sortie `pressed`.
- **Appeler le gardien** : appelle le poste de gardien de l'immeuble ; sortie `called`.
- **Lire l'état de l'interphone** : lit l'interphone maintenant. Sorties : `connected`, `wifi_signal`, `last_opening_at`, `last_opened_by`.

**Widget**

Le widget **Interphone Fermax** montre un interphone (celui choisi dans ses réglages, ou le premier du compte) : les dernières ouvertures de porte, la connexion, le signal Wi-Fi et la photo du visiteur, avec des boutons pour ouvrir les portes (une confirmation est demandée) et actionner F1.

## Limites

- Les appels de la sonnette, la vidéo en direct et la conversation passent par des notifications push Firebase et des flux vidéo que seule l'application mobile reçoit : ils ne sont pas disponibles dans Gladys.
- Fermax peut changer à tout moment son API privée ou les identifiants de son application ; l'intégration cesse alors de fonctionner jusqu'à sa mise à jour.

## Aide

Une question ou un problème ? Posez-la sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/prohand/gladys-fermax/issues).
