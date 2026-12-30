<p align="center"><img src="assets/logo.svg" alt="" width="112"></p>

<h1 align="center">ConsoleDeck</h1>

<p align="center"><b>Les paramètres et l'entretien d'une console Steam, à la manette, sans repasser par le bureau.</b></p>

<p align="center"><b>Français</b> · <a href="README.en.md">English</a></p>

<p align="center">
  <img src="https://img.shields.io/badge/Decky%20Loader-3.3%20%C2%B7%204.0-eeebe4?labelColor=0d0c0a" alt="Decky Loader 3.3 et 4.0">
  <img src="https://img.shields.io/badge/Steam-mode%20jeu-eeebe4?labelColor=0d0c0a" alt="Steam en mode jeu">
  <img src="https://img.shields.io/badge/licence-MIT-eeebe4?labelColor=0d0c0a" alt="Licence MIT">
</p>

<!-- ai-notice -->
> [!IMPORTANT]
> **Projet réalisé avec l'IA, à l'état d'ébauche.** Le code et la documentation de ce dépôt ont été écrits avec l'aide de l'intelligence artificielle. Ce n'est pas un produit fini : il sert à proposer des idées et à montrer ce qu'il est possible de faire. Libre à vous de l'essayer et de le reprendre ; il est fourni sans garantie ni suivi promis.

ConsoleDeck est un plugin [Decky Loader](https://decky.xyz/) pour les PC qui démarrent directement dans le mode jeu de Steam
(gamescope) : CachyOS, Arch, Bazzite, SteamOS. Il ajoute ce que Steam n'offre pas sur un tel PC branché à un téléviseur :

- une application **Paramètres** en plein écran (image, son, manettes, connexions, alimentation, stockage, mises à jour,
  notifications, apparence) ;
- les **mises à jour du système et des Flatpak**, installées quand personne ne joue ;
- un **mode repos** (écran noir, son coupé, jeu gelé) qui remplace la veille quand elle ne revient pas ;
- une **file de notifications** unique, retenue pendant les jeux, avec son historique ;
- le **stockage** : place libre, jeux peu lancés, copies des sauvegardes avec Ludusavi ;
- une **télécommande** sur le téléphone, la **diffusion vers Moonlight**, les **VPN** et le **réveil par le réseau**.

Tout s'utilise à la manette. Les textes sont en français quand Steam est en français, en anglais sinon.

> [!WARNING]
> ConsoleDeck tourne avec les droits **root** (`"flags": ["root"]` dans `plugin.json`) : il lance le gestionnaire de paquets,
> écrit des réglages de systemd et redémarre la console quand on le lui demande. Les mises à jour automatiques, le redémarrage
> au repos et l'entretien pendant le sommeil sont désactivés à l'installation et s'activent un par un. Garder de quoi revenir en
> arrière (instantanés snapper, image précédente de rpm-ostree) avant de les activer.

## Sommaire

- [Captures](#captures)
- [Compatibilité](#compatibilité)
- [Installation](#installation)
- [Premiers pas](#premiers-pas)
- [Fonctionnalités](#fonctionnalités)
- [Avec les autres plugins](#avec-les-autres-plugins)
- [Réglages par défaut](#réglages-par-défaut)
- [Confidentialité](#confidentialité)
- [Sûreté](#sûreté)
- [Dépannage](#dépannage)
- [Limites connues](#limites-connues)
- [Construire depuis les sources](#construire-depuis-les-sources)
- [Licence](#licence)

## Captures

<p align="center">
  <img src="media/settings.jpg" alt="Paramètres, rubrique Affichage : le téléviseur, la liste des résolutions ouverte sur celle en place, le HDR et le réglage de l’image" width="720">
</p>

<table>
  <tr>
    <td><img src="media/settings-sound.jpg" alt="Paramètres, rubrique Audio : le curseur du volume, la sourdine, la sortie et le volume du test en liste"></td>
    <td><img src="media/settings-controllers.jpg" alt="Paramètres, rubrique Manettes"></td>
  </tr>
  <tr>
    <td align="center">Audio</td>
    <td align="center">Manettes</td>
  </tr>
  <tr>
    <td><img src="media/notifications.jpg" alt="Historique des notifications : une ligne par sujet, avec son lieu et son nombre"></td>
    <td><img src="media/storage.jpg" alt="Stockage : place libre, actions et plus gros jeux"></td>
  </tr>
  <tr>
    <td align="center">Notifications</td>
    <td align="center">Stockage</td>
  </tr>
  <tr>
    <td><img src="media/panel.jpg" alt="Le panneau du menu rapide"></td>
    <td><img src="media/settings-notheme.jpg" alt="Paramètres sans thème : le même dessin, posé par le plugin seul"></td>
  </tr>
  <tr>
    <td align="center">Panneau du menu rapide</td>
    <td align="center">Sans thème installé</td>
  </tr>
</table>

<details>
<summary>Autres captures</summary>

| | |
|---|---|
| <img src="media/appearance.jpg" alt="Apparence : les six palettes et la couleur de chaque lieu, nommée"> | <img src="media/make-room.jpg" alt="Faire de la place : jeux peu lancés et état de leurs sauvegardes"> |
| Apparence | Faire de la place |
| <img src="media/moonlight.jpg" alt="Diffusion vers Moonlight, code d'appairage flouté"> | <img src="media/sound.jpg" alt="Audio : test des haut-parleurs, sons de l’interface et écoute de chaque genre de notification"> |
| Diffusion vers Moonlight | Audio : haut-parleurs et sons |
| <img src="media/game-volume.jpg" alt="Volume de ce jeu dans le menu rapide"> | <img src="media/quiet-hours-notheme.jpg" alt="Réglages des notifications sans thème : heures calmes"> |
| Volume de ce jeu | Heures calmes, sans thème |
| <img src="media/panel-notheme.jpg" alt="Panneau du menu rapide sans thème"> | <img src="media/updates.jpg" alt="Mises à jour, « Détails » déplié : le serveur de chaque liste, le choix automatique d’un serveur à jour et « Choisir le serveur… »"> |
| Panneau sans thème | Mises à jour |
| <img src="media/storage-upkeep.jpg" alt="Stockage, Entretien : réserve du disque, caches des jeux absents et journaux de Steam"> | <img src="media/connections.jpg" alt="Connexions : la télécommande, la diffusion vers Moonlight et les réglages Internet de Steam"> |
| Entretien du stockage et journaux de Steam | Télécommande, sur la console |
| <img src="media/remote-phone.jpg" alt="La télécommande sur le téléphone : le jeu en cours, les téléchargements, la croix et les boutons, puis « Écrire sur la console »"> | |
| Télécommande, sur le téléphone (jeux d'exemple) | |

</details>

## Compatibilité

| | |
|---|---|
| **Decky Loader** | 4.0 (nouveau client Steam) et 3.3. |
| **Steam** | Mode jeu (gamescope), client actuel et client précédent : les internes de Steam sont lus par un seul module qui connaît les deux. |
| **Système** | **Arch / CachyOS** : mises à jour par pacman. **Bazzite / Fedora Atomic** : par rpm-ostree. **SteamOS** : le système reste à Steam, ConsoleDeck s'occupe des Flatpak. **Autres** (Debian, Ubuntu…) : Flatpak seulement. |
| **Matériel** | Utilisé au quotidien sur une ASRock BC-250 sous CachyOS, branchée à un téléviseur. Les réglages propres à cette carte (BC-250 Performance, veille S3) restent sans effet ailleurs. |
| **Requis** | `python3` dans `/usr/bin`, systemd, PipeWire. NetworkManager pour le Wake on LAN et les VPN. |
| **Facultatif** | [Ludusavi](https://github.com/mtkennerly/ludusavi) (Flatpak) pour les sauvegardes, Sunshine pour Moonlight, snapper et snap-pac pour les instantanés, le thème BC250 Nova (CSS Loader) et les autres plugins de la famille : [GameDeck](https://github.com/GaetRekt/GameDeck), [MediaDeck](https://github.com/GaetRekt/MediaDeck), [NovaHome](https://github.com/GaetRekt/NovaHome), [ROMDeck](https://github.com/GaetRekt/ROMDeck), [DeckLink](https://github.com/GaetRekt/DeckLink), [SplitDeck](https://github.com/GaetRekt/SplitDeck) ([ce que chacun apporte](#avec-les-autres-plugins)). ConsoleDeck fonctionne et garde son apparence sans aucun d'eux. |

## Installation

ConsoleDeck n'est pas dans le magasin de Decky : il s'installe depuis ses versions publiées.

**Depuis une URL (le plus simple)**

1. Dans Decky : **Paramètres › Général**, activer le **mode développeur**.
2. **Paramètres › Développeur › Installer un plugin depuis une URL**, puis coller l'adresse de l'archive
   `ConsoleDeck-v<version>-decky.zip` de la [dernière version](https://github.com/GaetRekt/ConsoleDeck/releases/latest).
3. Confirmer : Decky télécharge, installe et charge le plugin.

**Depuis un fichier zip**

1. Télécharger `ConsoleDeck-v<version>-decky.zip` (et vérifier son empreinte avec le fichier `.sha256` publié à côté).
2. Le copier sur la console, puis **Paramètres de Decky › Développeur › Installer un plugin depuis un fichier zip**.

**Mises à jour**

Une fois installé, ConsoleDeck se met à jour lui-même depuis ce dépôt
(<https://github.com/GaetRekt/ConsoleDeck>) : **Paramètres › Mises à jour**, bloc « Paramètres de la console », en mode
« Manuel », « Prévenir » (par défaut) ou « Installer au repos ». Une archive dont l'empreinte SHA-256 ne correspond pas à celle
publiée est refusée. Une version qui ne démarre pas est retirée et la précédente remise. « Installer au repos » ne remet pas une
version que vous avez quittée pour la précédente : il attend la suivante. Ce qui change d'une version à l'autre est dans le
[journal des modifications](CHANGELOG.md).

**Désinstallation**

Depuis la liste des plugins de Decky. La désinstallation retire aussi ce que ConsoleDeck a écrit dans le système : le réglage
« Empêcher la mise en veille », le crochet de veille, `/var/lib/consoledeck/` et `/var/log/consoledeck/`. La durée du menu de
démarrage et le nombre d'instantanés gardés reprennent leurs valeurs d'avant ; si l'une n'a pas pu être rendue, sa copie d'avant
reste dans `/var/lib/consoledeck/` (`limine.conf.before`, `snapper-root.before`).

L'état, les journaux, les réglages du VPN, les identifiants de Pangolin et l'historique des notifications sont mis de côté dans
`/var/lib/consoledeck-kept/` (lisible par root seulement) : une réinstallation dans les dix minutes les reprend, c'est le cas d'une
mise à jour par le magasin de Decky, DeckyHub ou une archive. Passé ce délai, ils sont effacés. Une mise à jour lancée depuis
ConsoleDeck ne rend rien au système et ne déplace rien.

Restent en place : la diffusion vers Moonlight (Sunshine) dans l'état choisi, les outils VPN installés et les profils importés
dans NetworkManager, et les réglages du plugin dans le dossier de réglages de Decky, dont l'empreinte des téléphones associés
(éteindre la télécommande avant de désinstaller les oublie).

## Premiers pas

1. Ouvrir le menu rapide (bouton `…`) et l'onglet **Paramètres de la console** (icône de téléviseur) : le panneau montre
   l'état des mises à jour ; « Détails » dit ce qui se met à jour sur ce système.
2. **Vérifier maintenant**, puis une première fois **Installer maintenant** (ou **Installer et redémarrer** quand un noyau attend) en
   suivant le journal.
3. Si tout se passe bien, activer **Installer au repos** (et, si voulu, **Redémarrer au repos**) dans **Paramètres › Mises à jour**.
4. **Paramètres** dans le menu principal de Steam ouvre désormais l'application de ConsoleDeck ; « Réglages avancés de Steam »,
   en tête de la barre latérale, mène aux pages de Steam.

## Fonctionnalités

### Menu principal de Steam

Les portes des jeux y sont réunies, juste après la bibliothèque : **Découvrir** (NovaHome) en tête, puis **Catalogue**
(GameDeck) et **Consoles** (ROMDeck), puis le **Magasin Steam** et **Boutiques** (SkullKey), qui quittent le menu dès que
Découvrir les ouvre lui-même. « Contacts et chat » de Steam s'appelle **Amis** et ouvre la page des amis de NovaHome quand il
est installé, celle de Steam sinon ; les « Médias » de Steam s'appellent **Captures**. Chaque entrée reste celle de Steam ou
du plugin (icône, son, ce que fait A) ; une entrée inconnue garde sa place, un plugin absent laisse simplement la sienne vide.

### Paramètres

Une application en plein écran, ouverte par **Paramètres** dans le menu principal de Steam (si elle ne peut pas s'afficher, la
page de Steam s'ouvre à sa place), par le panneau ou par l'accueil de NovaHome. À gauche, une barre de rubriques ; LB et RB
passent d'une rubrique à l'autre, A entre, B revient.

| Rubrique | Contenu |
|---|---|
| **Affichage** | Le téléviseur et son mode, la résolution parmi les modes de Steam (retour au mode d'avant après 15 s sans confirmation, jamais pendant un jeu), l'état du HDR, réduction de l'image, mode nuit, accès à l'enregistrement de parties de Steam. |
| **Audio** | Volume et sourdine de la sortie, choix de la sortie, ce que le téléviseur sait lire (stéréo, 5.1, Dolby…), test des haut-parleurs enceinte par enceinte, écoute de chaque genre de notification (action, erreur, message, appel), volume des sons de l'interface, réglé sur une cible de −22 LUFS. |
| **Manettes** | Les manettes connectées et leur batterie, « Identifier » (vibration), les manettes virtuelles signalées comme telles, l'état du Bluetooth (lu seulement). |
| **Connexions** | Test de connexion, VPN, Wake on LAN, télécommande, diffusion vers Moonlight. |
| **Alimentation** | Mode repos, repos automatique, extinction après un long repos, délai de l'économiseur d'écran, veille du système. |
| **Stockage** | Place libre par disque, entretien Btrfs, Faire de la place, journaux de Steam, copies et restauration des sauvegardes. |
| **Mises à jour** | Système, Flatpak, ConsoleDeck, MediaDeck et NovaHome, Steam, instantanés gardés, délai du menu de démarrage. |
| **Système** | Nom de la console sur le réseau (renommable, sans redémarrage), versions (système, noyau, Steam, Decky), temps depuis le démarrage, températures, mémoire des plugins. |
| **Notifications** | Historique, durée, place et style, heures calmes, « Ne pas déranger pendant un jeu ». |
| **Apparence** | Palette de la console (Escales par défaut, une couleur par lieu), couleur de chaque lieu, fond, taille du texte, animations réduites, densité. |
| **Accès rapide** | L'ordre et l'affichage des onglets du menu rapide, un onglet « Raccourcis » vers des plugins épinglés. |
| **Accueil et amis** | Les réglages de NovaHome, quand il est installé. |

Chaque réglage de Steam modifié depuis ces pages est relu une seconde plus tard ; si Steam ne l'a pas gardé, la page le dit et
montre la valeur d'avant.

### Mises à jour du système

- **Système reconnu** à partir de `/etc/os-release` : pacman sur Arch et CachyOS (contrôle sur une copie privée des bases avec
  `checkupdates`), rpm-ostree sur Bazzite et Fedora Atomic. Les Flatpak sont suivis partout, ceux du système comme ceux de
  l'utilisateur, puis `flatpak uninstall --unused`.
- **Contrôle** toutes les 6 h (de 1 à 24 h). L'installation, si elle est activée, n'a lieu qu'**au repos** : aucun jeu, aucune
  manette touchée depuis 30 min (réglable), aucun téléchargement de Steam, de GameDeck, de ROMDeck ou du gestionnaire de
  paquets, ni vidéo, ni appel, ni session Moonlight en cours. Un contrôle qui échoue est refait après 10 minutes, puis 30,
  puis toutes les heures jusqu'à ce qu'un contrôle aboutisse.
- **Une conclusion, un bouton** : la page Mises à jour dit en une phrase ce qui reste à faire et met en avant l'action utile ;
  le reste est sous « Détails ». Une application seule à attendre est nommée.
- **Serveur pas à jour** : quand le premier serveur sert une base que sa signature ne couvre pas (il n'a pas fini de se mettre
  à jour), la page le dit tel quel au lieu d'un échec de vérification. Sous « Détails », le serveur de chaque liste et le choix
  d'un autre : les serveurs sont examinés (en-têtes de la base et de sa signature, rien n'est téléchargé), les plus sains en
  tête ; la liste d'avant est copiée à côté (`.bak-AAAAMMJJ`). En option, la console met d'elle-même le plus sain en tête quand
  le premier n'est pas à jour, puis vérifie de nouveau.
- **Installation coupée** : si une coupure a laissé le verrou de pacman (plus ancien que le démarrage, aucun gestionnaire de
  paquets en cours), « Réparer » le retire après une question, vérifie les paquets (`pacman -Dk`) puis propose la mise à jour.
  Jamais sans votre accord.
- **Pilotes des manettes** (DKMS) : ceux du noyau en service sont contrôlés au démarrage. Un pilote absent est signalé sur la
  page (sous « Détails » si la console ne s'en sert pas) ; il ne retient le redémarrage que si la console s'en sert (pilote
  chargé récemment, ou appareil branché).
- **Redémarrage au repos** (facultatif) après un noyau, des pilotes graphiques, Steam, systemd ou une nouvelle image
  rpm-ostree, une seule fois : si la console a redémarré entre-temps, la demande est oubliée. Hors du mode
  repos, une notification « Redémarrage dans 1 min » le précède et une touche de manette le reporte ; pendant le mode repos,
  il se fait aussitôt et le repos reprend après. Il attend tant que des notifications sont gardées dans Steam (un
  redémarrage les effacerait), et tant qu'une mise à jour de Steam téléchargée attend (le démarrage suivant l'appliquerait
  sans personne devant l'écran) ; « Redémarrer pour finir la mise à jour » reste possible.
- **Mise à jour de Steam en attente** : la page Mises à jour dit qu'elle s'appliquera au prochain redémarrage de Steam et
  propose « Redémarrer Steam maintenant ». La question qui précède compte les notifications gardées dans Steam, qui seront
  effacées : le moment est choisi par le joueur.
- **Relancer Steam au repos** quand la mémoire de son interface déborde après beaucoup de mises à jour de plugins : jamais
  pendant un jeu, un téléchargement, une vidéo, une session à distance, ni quand des notifications sont gardées dans Steam, ni
  quand une nouvelle version de Steam attend d'être appliquée (elle changerait l'interface sans personne pour la voir).
- **Après une mise à jour de Steam**, ConsoleDeck vérifie ce que les plugins de la console trouvent dans la nouvelle interface
  et si le thème s'applique encore. Tout va bien : une ligne dans l'historique (« Steam mis à jour »). Un élément manque, ou le
  thème perd trop de ses repères : une notification, et une ligne sur la page Mises à jour jusqu'à ce que tout revienne.
- **Steam qui devrait redémarrer** sans pouvoir le faire seul (notifications gardées, mise à jour de Steam en attente) : la page
  Mises à jour le dit, et une notification le signale une fois si sa mémoire reste trop haute.
- **Entretien pendant le sommeil** (facultatif) : avant chaque mise en veille, l'horloge est réglée pour réveiller la console à
  l'heure d'entretien (04:00 par défaut) ; elle vérifie, installe, redémarre si besoin, puis se rendort.
- La mise à jour tourne dans une **unité systemd à part**, sous un verrou qui empêche la veille et l'arrêt : un redémarrage de
  Steam ou de Decky ne l'interrompt pas. Le journal de la dernière mise à jour s'ouvre en plein écran.
- **Instantanés** : avec snapper et snap-pac, chaque mise à jour laisse un instantané avant et après ; le nombre gardé se règle
  (réglage du système, 10 ou 20).

### Repos

- **Arrêt inattendu** : après une coupure de courant ou un plantage, la console le dit une fois, à l'arrivée sur l'accueil.
- **Économiseur d'écran de la console** : s'il est installé, il suit la langue de Steam et son format d'heure (12 ou 24 h).
- **Économiseur d'écran** : la croix de la manette le ferme aussi, comme les boutons (Steam seul ne réagit pas à la croix).
- **Mettre en repos** (panneau, télécommande, ou tout seul après 60 min sans manette) : écran noir, signal du téléviseur coupé,
  son coupé, téléchargements de Steam en pause si on le choisit. La première touche réveille tout et rend ce qui tournait avant.
  Un appel ou une invitation à jouer réveillent aussi l'écran (Repos et économiseur de Steam). Pendant les heures calmes, une
  invitation n'allume pas l'écran et ne sonne pas : elle attend le matin, dans l'historique ; un appel sonne à toute heure.
  Tant qu'une invitation attend (quinze minutes au plus), l'économiseur ne revient pas par-dessus.
- **Repos complet** : un jeu en cours est gelé (SIGSTOP) et repart au même endroit au réveil ; le processeur et le graphique
  passent à leur niveau le plus bas ; extinction facultative après 1 à 8 h de repos.
- **Empêcher la mise en veille** : sur une console qui ne revient pas de la veille S3, la veille du système est désactivée par
  un fichier de `/etc/systemd/sleep.conf.d/`, et l'entrée « Mettre en veille » du menu de Steam est masquée.

### Notifications

- **Une seule file pour toute la console** : ConsoleDeck, MediaDeck, NovaHome, GameDeck, Decky et les autres plugins passent
  par elle ; une notification à la fois, à la place, pour la durée et dans le style choisis.
- **Ne pas déranger pendant un jeu** et **heures calmes** (23:00 – 08:00 par défaut) : ce qui n'est pas urgent attend et
  s'affiche ensuite, résumé. Les messages d'amis et un salon prêt à rejoindre passent quand même, comme les messages de Steam.
- **Historique** : une ligne par sujet, la plus récente à la place des autres avec leur nombre ; A ouvre l'écran concerné, et
  sur une invitation à jouer, l'invitation elle-même. Les lignes qui ne sont plus vraies (une mise à jour déjà installée)
  s'en vont d'elles-mêmes ; celle d'un plugin désinstallé reste lisible sans mener vers une page vide.
  Les mises à jour annoncées par DeckyHub et les images d'un jeu changées avec SteamGridDB y tiennent chacune sur une ligne,
  dans la langue de la console.
- **Invitations** : le rappel d'une invitation remplace la première (une ligne, une entrée dans Steam), son sous-titre
  s'affiche en deuxième ligne, et rien ne s'affiche sous l'économiseur d'écran.
- **Arrêt inattendu** : après une coupure de courant ou un plantage, l'historique le dit une fois, avec l'heure. Lu dans
  le journal des connexions du système (`/var/log/wtmp`), sans droit particulier.
- Pendant un essai d'un plugin de la console, ses notifications d'essai ne sont ni dites ni gardées. Un essai peut aussi
  demander le vrai réveil (une invitation qui rallume l'écran) sans rien laisser : ni ligne d'historique, ni entrée dans Steam.
- Les notifications d'un plugin tiers écrites en anglais, sur une console en français, vont seulement dans l'historique.
- **Succès** : un son selon la rareté, « 100 % » quand tous les succès d'un jeu sont obtenus. Rien ne sonne pendant les heures
  calmes, le Repos ou un essai.
- Une notification d'un autre plugin reste dans l'historique de ConsoleDeck sans s'ajouter aussi au plateau de Steam.

### Stockage et sauvegardes

- Place libre par disque ; une alerte quand un disque passe sous 10 % **et** sous 60 Go libres (puis 5 % et 30 Go, 2 % et
  10 Go), ou sous 10 Go quelle que soit sa taille : un grand disque avec de la place n'est plus dit « presque plein ». Sur
  Btrfs, la réserve du disque est suivie et
  l'entretien (`btrfs balance`) se fait au repos quand elle devient trop basse.
- **Faire de la place** : les jeux pas lancés depuis 3 mois (1 à 12), les plus gros d'abord, avec l'état de leurs sauvegardes
  (Steam Cloud, Ludusavi). La désinstallation passe toujours par Steam ou par GameDeck, après confirmation.
- **Copier les sauvegardes** au repos avec Ludusavi, et **Restaurer une sauvegarde** depuis une copie datée.
  Les parties en place sont gardées avant, et se remettent depuis la même page. Une copie attend la fin d'un jeu : si un jeu
  démarre pendant qu'elle prépare, elle s'arrête avant d'écrire et reprend après.
- **Caches des jeux absents** et **contrôle de la bibliothèque** : caches de shaders orphelins, raccourcis dont le programme a
  disparu. Un raccourci est seulement masqué dans Steam, jamais supprimé.
- **Journaux de Steam** : la place que prennent les journaux de Steam, dont celui de son interface, que Steam ne raccourcit
  jamais (il peut atteindre des dizaines de gigaoctets). « Vider » demande d'abord ; les jeux, les réglages et les
  sauvegardes ne sont pas touchés.
- **Transférer des fichiers** : ouvre Decky Localsend, quand il est installé.

### Jeux

- **Mode de ce jeu** : avec le plugin BC-250 Performance, un de ses profils par jeu, activé au lancement et rendu à la fin.
- **Volume de ce jeu** : dans le menu rapide pendant une partie, le son du jeu seul de 0 à 150 %, gardé pour ce jeu.
- **Rideau de lancement** (désactivé par défaut) : l'illustration et le logo du jeu en plein écran pendant le lancement,
  par-dessus les fenêtres des lanceurs et de Proton ; placement réglable à la manette, jeu par jeu, sur la page qui l'active.

### Réseau

- **Télécommande web** (désactivée par défaut) : une page pour téléphone sur le réseau local, avec croix directionnelle,
  A/B/X/Y, volume, mise en repos et lancement des derniers jeux. Elle dit aussi le jeu en cours, avec « Quitter le jeu » (après
  confirmation), et les téléchargements de Steam et de GameDeck. « Écrire sur la console » envoie une ligne tapée sur le
  téléphone dans le champ de texte ouvert à l'écran (recherche…), avec ou sans Entrée, jamais pendant un jeu ni dans un champ de mot de passe.
- **Associer un téléphone** : ouvrir « Associer un téléphone » dans Paramètres de la console › Connexions, puis scanner le QR code
  ou saisir le code à six chiffres. Le téléphone reste ensuite associé, même après un redémarrage ; le menu du navigateur ›
  « Ajouter à l'écran d'accueil » lui donne une icône. Sur un iPhone, l'icône peut demander un code une première fois. La même
  page liste ce que les autres plugins proposent au téléphone.
- **Diffusion vers Moonlight** : Sunshine démarre avec la console ; l'interrupteur montre l'état réel de son service et la page
  indique où saisir le code PIN de Moonlight.
- **VPN** : profils WireGuard et OpenVPN de NetworkManager, NetBird et Pangolin sur vos propres serveurs ; connexion au
  démarrage, coupure pendant un jeu ; ce qui manque s'installe d'un bouton, au repos.
- **Wake on LAN** sur la connexion filaire, avec son état expliqué en mots.
- **Test de connexion** sur demande : DNS, latence, et débit sur 10 Mo au plus.

### Apparence

Les couleurs de la console sont une **palette** au choix, la même dans toutes les applications de la console :

| Palette | En deux mots |
|---|---|
| **Escales** (par défaut) | Une couleur par lieu : ambre à l'accueil, bleu ciel dans les magasins, brique dans les vidéos, vert tendre chez les amis, mauve dans les consoles, blanc craie dans les réglages. |
| Veillée | Une seule lumière chaude, l'ambre d'une lampe, sur un fond brun très sombre. |
| Craie | Ce qui a le focus est toujours en blanc craie ; la couleur du lieu ne sert qu'aux repères. |
| Ardoise | Une seule couleur, un bleu gris et froid. |
| Menthe 2026 | L'ancienne identité, sans halo. |
| Personnalisée | Une couleur et son intensité choisies à la manette ; le texte reste toujours lisible. |

Le focus sur une carte montre la palette aussitôt, A la choisit, B rend celle d'avant, Y l'ouvre en grand. Dans Escales et
Craie, la couleur de chaque lieu est nommée (ambre, bleu ciel…) et s'essaie en aperçu : ◀ ▶ en propose une autre, Y
change son intensité, X rend celle de la palette, A la garde, B rend celle d'avant. On y règle aussi le fond (Graphite, Brun, Bleuté ou Noir pour les
écrans OLED), la taille du texte de toutes les pages plein écran de la famille, les animations réduites (« Réduire les mouvements » de Steam suit) et la densité.

Le choix vaut pour toute la console, avec ou sans le thème BC250 Nova. ConsoleDeck en garde une copie, qui revient si Steam
perd ses données locales. Sans aucun thème ni autre plugin, ConsoleDeck dessine lui-même ses pages et son panneau dans la
palette choisie.

## Avec les autres plugins

Aucun n'est nécessaire : ConsoleDeck regarde lesquels sont là, et l'absence de l'un ne retire que ce qu'il apporte. Les six
premiers lui confient leurs notifications ; sans ConsoleDeck, chacun affiche les siennes.

| Avec | Ce que cela ajoute | Sans lui |
|---|---|---|
| [NovaHome](https://github.com/GaetRekt/NovaHome) | « Découvrir » en tête du menu principal, « Amis » sur sa page, ses réglages dans « Accueil et amis », ses mises à jour sur la page Mises à jour ; son menu d'alimentation propose le repos de ConsoleDeck. | « Amis » ouvre la page de Steam ; pas de rubrique « Accueil et amis ». |
| [GameDeck](https://github.com/GaetRekt/GameDeck) | Ses jeux dans Stockage et Faire de la place, ses téléchargements sur la télécommande, ses succès et l'état de ses sauvegardes, ses pages pour téléphone. | Seuls les jeux, les téléchargements et les succès de Steam. |
| [MediaDeck](https://github.com/GaetRekt/MediaDeck) | Pendant une vidéo en plein écran, les notifications attendent ; une vidéo ouverte retient les installations et le redémarrage. Ses mises à jour sont sur la page Mises à jour, ses pages pour téléphone dans la télécommande. | Rien à attendre. |
| [ROMDeck](https://github.com/GaetRekt/ROMDeck) | « Consoles » à sa place dans le menu principal, ses notifications dans la file. | Sa place reste vide. |
| [DeckLink](https://github.com/GaetRekt/DeckLink) | L'économiseur d'écran attend tant qu'une invitation à jouer attend une réponse (quinze minutes au plus). | Pas d'invitation de DeckLink. |
| [SplitDeck](https://github.com/GaetRekt/SplitDeck) | Ses notifications dans la file, et un raccourci possible dans « Raccourcis ». | Rien ne change. |
| Thème BC250 Nova ([BC250-Console](https://github.com/GaetRekt/BC250-Console)) | Le même dessin dans toute l'interface de Steam, avec la palette choisie dans ConsoleDeck. | ConsoleDeck dessine lui-même ses pages. |
| BC-250 Performance (autre auteur) | « Mode de ce jeu » : un profil par jeu. | La section est absente. |
| Decky Localsend (autre auteur) | « Transférer des fichiers » dans Stockage. | L'entrée est absente. |

## Réglages par défaut

Après l'installation, ConsoleDeck **lit** sans rien installer ni redémarrer. Quelques réglages sont actifs d'emblée, choisis
pour une console de salon :

| Actif par défaut | Désactivé par défaut |
|---|---|
| Contrôle des mises à jour (lecture seule) | Installation automatique des mises à jour |
| Repos automatique après 60 min sans manette (jamais pendant un jeu ou une vidéo) | Redémarrage au repos |
| Empêcher la mise en veille (et masquer « Mettre en veille ») | Entretien pendant le sommeil |
| Entretien Btrfs quand la réserve d'un disque passe sous 5 Go | Télécommande web |
| Ne pas déranger pendant un jeu, heures calmes 23:00 – 08:00 | Rideau de lancement |
| Alertes de santé (disque presque plein, température) | Couper un VPN pendant un jeu |
| Diffusion vers Moonlight : l'état déjà choisi pour Sunshine, rien n'est démarré | Onglet « Raccourcis » |

## Confidentialité

**Ce qui est gardé sur la console**

- Les réglages, l'historique des notifications (les 20 dernières) et l'état des alertes, dans le dossier de réglages de Decky
  (`~/homebrew/settings/ConsoleDeck/`).
- L'état des mises à jour et des opérations en cours (jeu gelé, profil d'avant, crochet de veille, dernière minute où la
  console était allumée), et le dépôt choisi pour les mises à jour de ConsoleDeck, dans `/var/lib/consoledeck/`.
- Les cinq derniers journaux de mise à jour dans `/var/log/consoledeck/` et, après un arrêt inattendu, la fin du journal du
  système (400 lignes, trois arrêts au plus, lisible par root seulement).
- Pour Pangolin seulement : l'identifiant, le secret et l'adresse du client, dans `/var/lib/consoledeck/pangolin.env`
  (lisible par root seulement).
- Pour la télécommande : l'empreinte (SHA-256) de chaque téléphone associé et la date de son dernier usage, huit téléphones au
  plus, dans `phones.json` (droits 0600). Le jeton lui-même ne reste que dans le navigateur du téléphone, jamais sur la console
  ni dans un journal. Un téléphone est oublié après 30 jours sans usage, avec « Oublier les téléphones », avec « Oublier ce
  téléphone » sur sa page, ou quand la télécommande est coupée.

**Ce qui n'est jamais lu ni gardé**

- Le clavier, la souris et le reste des entrées : seules les manettes sont surveillées, et seule l'heure de leur dernier
  évènement est gardée.
- Les fichiers d'état de Sunshine et les codes PIN, les clés WireGuard et OpenVPN (masquées dans les journaux), la clé
  d'installation de NetBird (passée par un fichier temporaire effacé aussitôt).
- Aucune adresse de la console (MAC, IP) n'est affichée sans être demandée, ni envoyée nulle part.

**Ce qui sort sur le réseau**

| Quand | Vers |
|---|---|
| Mise à jour du système | Les dépôts déjà configurés sur la console (pacman, rpm-ostree, Flatpak). |
| Mise à jour de ConsoleDeck | Ce dépôt (`github.com`), ou la source choisie dans ses réglages. |
| Test de connexion, sur demande | `store.steampowered.com` (DNS et latence), `client-update.steamstatic.com` (débit, 10 Mo au plus, rien n'est gardé). |
| Installation d'un client VPN, sur demande | Les dépôts du système, ou les versions publiées de NetBird et de Pangolin sur GitHub, vérifiées par leur empreinte. |
| VPN, télécommande, Moonlight | Les serveurs que vous configurez ; la télécommande ne répond qu'au réseau local. |

Aucune statistique, aucun suivi, aucun service tiers en dehors de ceux-là.

## Sûreté

- **pacman n'est lancé que sur Arch et CachyOS**, jamais sur SteamOS ni sur un système dont `/usr` est en lecture seule.
  Les commandes sont passées sans shell, chaque partie de la mise à jour (système, Flatpak du système, Flatpak de
  l'utilisateur) séparément : l'échec de l'une n'empêche pas les autres.
- Quand pacman ne peut pas résoudre une mise à jour seul (conflit), il s'arrête avant de toucher au système ; ConsoleDeck le dit
  et ne réessaie pas en boucle.
- **Rien pendant un jeu** : ni contrôle, ni installation, ni redémarrage, ni notification non urgente (sauf un message d'ami
  ou un salon prêt à rejoindre).
- **Télécommande** : un serveur à part, sous l'utilisateur de la console (pas root), qui ne répond qu'aux adresses du réseau
  local, vérifie l'en-tête `Host` et demande un jeton à chaque commande. Un téléphone n'est accepté que pendant que « Associer
  un téléphone » est ouvert sur le téléviseur, cinq minutes au plus ; un code n'associe qu'un téléphone, et cinq codes faux
  bloquent l'association un moment.
- **Ce que la télécommande ne protège pas** : sa page passe en HTTP, sans chiffrement. Sur un Wi-Fi public, sans mot de passe ou
  partagé avec des inconnus, quelqu'un peut lire ce qui circule (le code, le jeton, le texte envoyé) et s'en servir pour piloter
  la console jusqu'à ce que le téléphone soit oublié. À n'allumer que sur le réseau de la maison ; en cas de doute, « Oublier
  les téléphones ».
- **Repos** : la liste des processus gelés et les réglages d'énergie d'avant sont écrits sur le disque **avant** d'agir, et
  rendus au réveil, au déchargement du plugin ou au démarrage suivant après un plantage.
- **Mise à jour de ConsoleDeck** : HTTPS seulement, empreinte SHA-256 vérifiée, contenu de l'archive inspecté, remplacement
  fichier par fichier sous un journal, retour à la version précédente si la nouvelle ne démarre pas.
- Les pages internes sont servies sur `127.0.0.1` seulement. Celles du rideau et des notifications compactes portent un jeton
  tiré à chaque démarrage de leur serveur ; celle du repos n'en a pas et ne montre que l'heure et une phrase.

## Dépannage

| Symptôme | Que faire |
|---|---|
| « Moteur de mise à jour non pris en charge sur … » (détails techniques) | Le système n'est ni Arch/CachyOS ni rpm-ostree : seuls les Flatpak sont mis à jour. |
| Une mise à jour s'arrête sur un conflit de paquets | La faire une fois à la main : `sudo pacman -Syu`, puis **Vérifier maintenant**. |
| Les mises à jour ne s'installent jamais | Elles attendent le repos : ni manette ni télécommande utilisée pendant le délai choisi, aucun jeu, aucun téléchargement (Steam, GameDeck, ROMDeck, gestionnaire de paquets). Le panneau dit ce qui les retient. |
| « La dernière installation a été interrompue » | Une coupure pendant une mise à jour a laissé le verrou de pacman. **Réparer** (page Mises à jour) le retire après une question et vérifie les paquets ; à la main, en mode bureau : `sudo rm /var/lib/pacman/db.lck`, puis `sudo pacman -Syu`. |
| « Le serveur de mises à jour n'est pas à jour » | Le premier serveur de la liste n'a pas fini de se mettre à jour. Attendre le prochain essai, ou en choisir un autre sous **Détails › Choisir le serveur…**. |
| « Paramètres » de Steam ouvre la page de Steam | L'application n'a pas pu s'afficher ; elle revient au prochain chargement de ConsoleDeck. Le journal de Decky en donne la raison. |
| La télécommande ne répond pas | Le téléphone doit être sur le même réseau local (pas à travers un VPN) ; avec un pare-feu (ufw, firewalld), autoriser le port de la télécommande en TCP (8795 par défaut). L'icône du téléphone suit l'adresse de la console : si la box lui en donne une autre, associer de nouveau le téléphone, ou réserver l'adresse dans la box. |
| Le Wake on LAN ne réveille pas une console éteinte | Il dépend du BIOS (« Wake on LAN » ou « PCIe PME ») ; depuis la veille, de la carte réseau et de son pilote. |
| Moonlight ne trouve pas d'encodeur | Sunshine a démarré avant que l'écran soit allumé ; ConsoleDeck le relance une fois l'écran allumé. Sinon, couper puis rallumer la diffusion. |
| Le téléviseur reste allumé pendant le repos | Certains écrans ignorent la coupure du signal ; l'écran reste alors noir. |
| Une mise à jour de Steam a cassé une page | L'historique des notifications dit, sous « Steam mis à jour », ce que les plugins ne trouvent plus ; une mise à jour de ConsoleDeck suit d'habitude. |
| Journaux | Decky : `journalctl -u plugin_loader`. Mises à jour du système : `/var/log/consoledeck/`. |

## Limites connues

- Le moteur rpm-ostree (Bazzite, Fedora Atomic) et SteamOS n'ont pas été essayés sur une vraie console ; seule la voie pacman
  (CachyOS) l'est au quotidien.
- Sur SteamOS, le système n'est pas mis à jour par ConsoleDeck (Steam s'en charge) ; seuls les Flatpak le sont.
- Seules les manettes et la télécommande comptent pour le repos : jouer au clavier et à la souris n'empêche ni une mise à jour
  ni le repos automatique.
- La télécommande pilote l'interface de Steam (mode Big Picture), pas un jeu en cours : pendant un jeu, sa croix et ses boutons
  n'agissent que dans le menu Steam, le menu rapide et les pages de Steam ouvertes par-dessus.
- Un jeu gelé pendant le repos peut être déconnecté par un serveur en ligne ou mal pris par un anti-triche : le gel se coupe
  dans les réglages du repos.
- L'ordre des onglets du menu rapide passe par un crochet interne de Decky ; une mise à jour de Steam ou de Decky peut le
  retirer, le menu garde alors l'ordre de Steam.
- « Mode de ce jeu » passe par l'appel que Decky utilise entre plugins ; si BC-250 Performance change, la section disparaît
  sans erreur.

## Construire depuis les sources

Prérequis : Node.js 22 et pnpm 9.

```bash
pnpm install --frozen-lockfile
pnpm build          # écrit dist/index.js
pnpm typecheck      # facultatif
```

Le plugin se compose de `plugin.json`, `package.json`, `main.py`, `py_modules/`, `dist/index.js` et `LICENSE`. Pour l'essayer à
la main, copier ces fichiers dans `~/homebrew/plugins/ConsoleDeck/` sur la console, puis recharger Decky.

| Dossier | Contenu |
|---|---|
| `src/` | L'interface (TypeScript, React) : pages plein écran, panneau du menu rapide, file de notifications. `src/ui/` réunit la charte visuelle et les modules communs aux plugins de la famille. |
| `main.py` | Le point d'entrée du backend, appelé par Decky. |
| `py_modules/consoledeck/` | Le backend (Python, bibliothèque standard seule) : mises à jour, repos, stockage, réseau, télécommande. |
| `py_modules/consoledeck/sounds/BC250 Console/` | Le jeu de sons de l'interface, pour Audio Loader. |
| `media/`, `assets/` | Captures et logo de cette page. |

## Licence

[MIT](LICENSE). Une partie du code de « Volume de ce jeu » est adaptée de Guided, sous licence MIT, et l'interface embarque
quelques bibliothèques et icônes : voir [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
