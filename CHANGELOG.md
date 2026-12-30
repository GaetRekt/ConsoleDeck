# Journal des versions

**Français** · [English](CHANGELOG.en.md)

Les changements visibles de chaque version de ConsoleDeck. Les versions publiées et leurs archives sont sur la page
[Versions](https://github.com/GaetRekt/ConsoleDeck/releases).

## 0.43.1

- **Jeu à plusieurs** : c’est le nouveau nom de « Jeu à deux », car SplitDeck réunit de deux à quatre joueurs. Les notifications, leur historique et les raccourcis le disent ainsi ; les lignes déjà enregistrées prennent le nouveau nom et gardent leur date.

## 0.43.0

- **Journal des mises à jour** : il dit vrai. Une mise à jour de plus de 30 secondes était notée comme refusée, et la page affirmait que la console n’en avait encore fait aucune. Elle dit maintenant si la dernière a réussi, si une autre est en cours ou si la dernière n’a pas pu démarrer. Le redémarrage que demande une longue mise à jour n’est plus oublié. Un passage noté à tort est relu et corrigé une fois, au démarrage.
- **Économiseur d’écran** : la croix de la manette le ferme aussi, comme les boutons.
- **Repos** : si ConsoleDeck est mis à jour ou rechargé pendant le repos, le jeu gelé repart et le son revient à chaque fois.
- **Mises à jour au repos** : l’installation et le redémarrage attendent la fin d’un téléchargement de Steam, et la page le dit.
- **Mises à jour de ConsoleDeck** : une version que vous avez quittée pour la précédente ne revient plus toute seule, la suivante s’installera. Un réglage changé pendant une vérification n’est plus perdu. Les fichiers sont écrits sur le disque avant que les anciens partent, en cas de coupure de courant.
- **Stockage** : les boutons des sauvegardes sont là dès l’ouverture, la liste ne descend plus sous le focus.
- **Paramètres** : le titre de la colonne de gauche reste entier en haut ; seules les lignes défilent.
- **Sons de la console** : c’est le nouveau nom du pack de sons, « BC250 Console » dans Audio Loader. Si vous l’aviez choisi, il change de dossier tout seul et reste choisi ; les sons sont les mêmes. Leur volume est gardé.
- **Système** : la rubrique s’appelle « À propos de la console ». La langue, l’heure et les couleurs de l’économiseur de la console suivent la version à jour du guide BC250-Console.
- **Sûreté** : ConsoleDeck ne peut plus être amené à écrire ailleurs que prévu par un lien posé dans vos dossiers. Les identifiants de Pangolin et l’adresse des mises à jour sont gardés là où seul le système écrit ; ceux d’avant sont repris.

## 0.42.4

- **Notifications de Steam** : en français, la console dit « Manette connectée » et « Manette déconnectée », comme partout ailleurs, au lieu de « Contrôleur ». Les autres langues gardent les mots de Steam.
- **Notifications › Place et style** : l’aperçu montre la nouvelle bulle du thème BC250 Nova 3.0.8. Le style « Plus sombre » s’appelle « Translucide » : la page ou le jeu se devine maintenant au travers.

## 0.42.3

- **Sons de l’interface** : le pack de la console est refait. Les bips aigus, qui rappelaient les touches d’un téléphone, laissent place à des sons graves, courts et feutrés, comme un doigt sur du bois. Le pack déjà installé se met à jour tout seul.
- **Colonnes** : le nom en tête d’une colonne reste en un mot quand il peut y tenir.

## 0.42.2

- **Notifications › Récentes** : les mises à jour annoncées par DeckyHub tiennent sur une seule ligne, en français (« 4 plugins à mettre à jour » et leurs noms), au lieu d’une ligne « Updates available » par annonce. Elle s’en va quand ces plugins sont à jour. Les images d’un jeu changées avec SteamGridDB font une seule ligne par jeu, « Images du jeu changées ». Les lignes déjà enregistrées sont relues de la même façon.
- **Paramètres** : sans thème et avec le plus grand texte, le titre « Paramètres » reste en un seul mot dans la colonne de gauche.

## 0.42.1

- **Repos** : pendant le repos, ConsoleDeck regarde si un jeu démarre toutes les 5 secondes, hors de sa boucle principale, au lieu de relire chaque seconde la liste de tous les programmes. Le repos use bien moins de processeur ; une touche ou la manette y mettent toujours fin dans la seconde.

## 0.42.0

- **Paramètres de la console** : la colonne de gauche défile comme la page. La ligne qui a le focus reste au-dessus de la légende « Rubriques · A · B », jusqu’à « Accueil et amis » ; en remontant, la première ligne fait revenir le titre « Paramètres ». Même correction dans les autres pages à colonne qui utilisent le même kit.
- **Audio › Sortie** : les choix portent le nom de la sortie, comme la ligne d’état en dessous : « Téléviseur (HDMI) », « Boîtier de contrôle à distance (USB) », « Casque ou enceinte USB », « Prise casque ». Avant, c’était le nom anglais de la carte son (« HD-Audio Generic »). Deux sorties de même nom gardent le nom de Steam à la suite.
- **VPN** : chaque connexion écrit son nom une seule fois, son état en toutes lettres dessous (« Coupé », « Connecté », « Connexion au compte demandée »). Le premier bouton dit ce que fait A, « Connecter » ou « Couper ». « Au démarrage » et « Couper pendant un jeu » sont des boutons à interrupteur. « Au démarrage » déjà allumé n’est plus grisé pendant que le compte NetBird attend d’être relié : on peut l’éteindre.
- **Repos** : un repos terminé depuis sa page, le téléphone ou un outil ne repart plus tout seul quelques secondes après. Après un réveil, le repos automatique attend de nouveau le nombre de minutes réglé.
- **Rideau de lancement** : l’interrupteur « Rideau au lancement des jeux » est en tête de la page de réglage, et a le focus quand le rideau est éteint. La page ne renvoie plus vers un autre panneau.

## 0.41.4

- **Paramètres** : une notification de Stockage, ouverte alors que Paramètres montre une autre rubrique, garde Stockage à l’écran. Avant, Stockage apparaissait un instant, puis la rubrique d’avant revenait ; la ligne de Stockage prend maintenant le focus dans la colonne de gauche.

## 0.41.3

- **Copie des sauvegardes** : une copie s'arrête si un jeu démarre pendant qu'elle se prépare, par exemple le jeu qu'on vient d'installer. Rien n'est écrit, la dernière copie reste celle d'avant, et la copie reprend après le jeu. Une copie qui écrit déjà va jusqu'au bout, pour ne jamais laisser une copie à moitié faite.
- La console répond pendant une mise à jour : le téléphone, la sortie du repos et le panneau n'attendent plus les lectures de l'état du système. Deux démarrages de mise à jour au même instant n'en lancent qu'un.
- **Paramètres** : une notification de Stockage ouvre bien Stockage quand Paramètres est déjà ouvert sur une autre rubrique.

## 0.41.2

- Menu rapide, section Mises à jour : après « Vérifier maintenant », « À jour » n’est plus dit deux fois de suite ; la version reste écrite dessous. Deux appuis sur A au même instant ne lancent qu’une vérification ou qu’une installation.
- Steam en anglais : orthographe américaine dans tous les textes (« color », « center », « gray ») et une phrase plus claire sous l’aperçu d’une couleur de palette (« A to keep it; nothing changes until then »). Rien ne change en français.

## 0.41.1

- Steam en anglais : des phrases plus naturelles dans tout le panneau (Moonlight, entretien du disque, choix du serveur, refus du VPN, copies des sauvegardes, page du téléphone). L’interrupteur « Geler le jeu pendant le repos » porte le même nom anglais partout où il est cité, et les guillemets anglais remplacent « » dans les textes anglais.
- Les sections repliables disent « Expand » et « Collapse » en anglais. Rien ne change en français.

## 0.41.0

- **Restaurer une sauvegarde** : avant de remettre une copie en place, la console garde d'abord les parties actuelles, dans un
  dossier à part, à côté des copies. Si elles n'ont pas pu être gardées, rien n'est restauré et la page le dit. Les parties
  gardées apparaissent sous leur jeu, sur la même page (« Gardée avant une restauration, le … ») : une restauration faite par
  erreur se défait au même endroit. La question avant la restauration le dit.
- **Extinction après un long repos** et **retour en veille après l'entretien** : quand le système les refuse (un programme
  les bloque), une notification le dit, avec le nom du programme s'il est connu, et ouvre Alimentation. La console reste
  allumée et ne fait plus comme si elle s'était éteinte.
- **Apparence › Notifications › Style** : « Verre sans flou » s'appelle « Plus sombre ». L'aide ne promet plus de voir le jeu
  au travers : Steam affiche ses notifications sur un fond opaque. L'aperçu la montre sur ce fond. Le choix déjà fait est gardé.
- **« Vérifier maintenant » garde la sélection** dans le menu d'accès rapide (section Mises à jour) : le bouton ne se grise
  plus pendant la vérification. Un second A pendant la vérification ne relance rien ; la ligne d'état affiche
  « Vérification… ». Même chose pour « Installer » et « Revenir à ».
- Les certificats du système ne sont lus qu'une fois pour toutes les demandes de mise à jour, au lieu d'une fois
  par demande.

## 0.40.0

- **Mises à jour par Decky** (magasin, DeckyHub, archive) : l'état de la console, les journaux, les réglages du VPN, les identifiants de Pangolin et l'historique des notifications sont gardés. Une mise à jour lancée depuis ConsoleDeck laisse aussi en place la durée du menu de démarrage et le nombre d'instantanés.
- **Fin du repos** : si la télé ne retrouve pas l'image, la console redemande le signal toutes les 5 secondes, six fois.
- **Redémarrage** : quand un programme empêche le redémarrage, il reste prévu et « Redémarrer » le dit. La console réessaie un quart d'heure plus tard.
- **Menu rapide** : « Tester la connexion » et « Revérifier la connexion » gardent la sélection pendant le test.
- **Mises à jour › Détails** : l'option s'appelle « Changer de serveur s’il n’est pas à jour ».
- Un téléchargement lent du Catalogue compte comme un transfert : ni mise à jour du système, ni redémarrage pendant ce temps.
- Les mises à jour de Decky ne restent plus masquées toute la séance quand la première lecture échoue au démarrage.
- **Notifications** : la vue compacte nomme le lieu (« Catalogue », « Vidéos et directs »), comme l'historique. Couper « Heures calmes » ou « Ne pas déranger pendant un jeu » affiche aussitôt ce qui attendait ; des essais de son à la suite ne s'empilent plus.
- **Heures calmes** : le texte dit que les erreurs attendent aussi la fin des heures calmes.
- **Paramètres** : la charge des manettes suit leur branchement, et une console qui ne répond pas est signalée au lieu de laisser un interrupteur figé.
- **Volume de ce jeu** : un curseur maintenu applique ses pas dans l'ordre et finit sur la bonne valeur.
- Le journal de Sunshine n'est plus relu chaque minute une fois l'encodeur trouvé.

## 0.39.0

- **Menu principal de Steam** : les portes des jeux sont réunies juste après la bibliothèque. Découvrir vient en tête, puis Catalogue et Consoles, puis le Magasin Steam et Boutiques. « Contacts et chat » devient « Amis » : la page des amis de NovaHome quand il est là, celle de Steam sinon. « Médias » devient « Captures », même sans le thème.
- **Mises à jour** : quand une installation coupée a laissé son verrou, « Réparer » le retire après une question, vérifie les paquets, puis propose la mise à jour. Le bouton n'apparaît que dans ce cas.
- **Mises à jour** : « Le serveur de mises à jour n'est pas à jour » remplace « Le système n'a pas pu être vérifié » quand le premier serveur n'a pas fini de se mettre à jour. Sous « Détails », le serveur de chaque liste, le choix d'un autre et, en option, le choix automatique du plus sain. La liste d'avant est gardée.
- **Système › À propos** : « Nom de la console », le nom que voient les autres appareils du réseau, se change sans redémarrer.

## 0.38.1

- **Manettes** : la page dit qu'une manette sans fil se branche avec son récepteur USB. Seul le Bluetooth demande un adaptateur.
- **Notifications** : une ligne de « Vidéos et directs » ouvre le film, la chaîne ou la vidéo dont elle parle, au lieu de l'accueil de l'application (avec MediaDeck 0.42.0). Au retour avec B, la ligne est de nouveau choisie.
- Les mises à jour annoncées par un autre plugin sont rangées sous « Mises à jour ».
- En anglais, les réglages du repos sont plus clairs.

## 0.38.0

- **Redémarrage** : une mise à jour qui demande un redémarrage ne le demande plus une fois la console redémarrée, quelle qu'en soit la raison.
- **Mises à jour** : la page dit en une phrase ce qui reste à faire, avec un seul bouton ; le reste est sous « Détails ». Quand une seule application attend, elle est nommée. La notification de fin d'installation dit la même chose que la page.
- **Vérification** : si elle échoue, la console réessaie après 10 minutes, puis 30, puis toutes les heures jusqu'à y arriver.
- **Pilotes des manettes** : ceux du système en service sont contrôlés au démarrage. Un pilote absent est signalé sur la page, et ne retient le redémarrage que si la console s'en sert.
- **Arrêt inattendu** : les détails techniques gardent la température, la raison donnée par le processeur et la fin du journal.
- **Notifications** : une seule ligne par plugin pour ses nouvelles versions, et « Dans l'historique seulement » quand rien ne s'est affiché.

## 0.37.1

- **Écran de repos** : l'heure a le même dessin que celle de l'écran de veille, plus grande et plus lisible, toujours aussi sombre.
- **Stockage** : sur un jeu de la liste, A s'appelle « Page du jeu », comme partout ailleurs sur la console.

## 0.37.0

Une version de solidité : rien de nouveau à régler.

- **Télécommande, toujours là** : un appareil du réseau, même non associé, pouvait figer la page du téléphone jusqu'à ce qu'on
  éteigne la télécommande. Elle limite maintenant ce qu'un appareil peut lui demander, et un serveur qui ne répond plus est
  relancé tout seul.
- **Télécommande dans les menus** : la croix et A parcourent enfin le menu Steam et le menu d'accès rapide. Après un jeu qui se
  joue à la souris, le premier appui remontre où est la sélection au lieu de ne rien faire.
- **Pendant un jeu**, la croix et les boutons du téléphone n'agissent plus sur la page de Steam cachée derrière : le téléphone
  dit d'ouvrir d'abord le menu Steam ou le menu rapide. Une flèche maintenue s'arrête dès que le doigt se lève.
- **Quelqu'un au téléphone compte comme quelqu'un devant la console** : aucune installation ni aucun redémarrage ne démarre
  pendant que la télécommande sert.
- **Réveil** : le jeu gelé et le son reviennent sans attendre l'image du téléviseur. Un repos demandé pendant un réveil ne laisse
  plus le son coupé.
- **Mises à jour** : une installation coupée par une panne de courant bloquait les suivantes sans explication. La page le dit
  et donne les deux commandes à lancer ; l'entretien du disque et l'extinction programmée ne sont plus retenus.
- **Désinstallation** : la durée du menu de démarrage, le nombre d'instantanés gardés et le service masqué reprennent leur état
  d'avant.
- Le temps passé en veille ou une horloge remise à l'heure ne comptent plus comme du temps sans personne ; l'arrêt du plugin est
  plus rapide.

## 0.36.0

- **Télécommande, corrigé** : quand l'économiseur d'écran de Steam était affiché, « Lancer » et « Mettre en repos » le fermaient
  sans rien faire de plus, et le téléphone disait « Lancement demandé ». Maintenant la console se réveille, puis lance le jeu ou
  se met en repos. Une touche seule réveille, comme avant. L'économiseur d'écran de la console, que ConsoleDeck ne voyait pas, est
  reconnu : la télécommande, un appel ou une invitation le ferment aussi.
- **Un refus se lit sur le téléphone** : jeu déjà en cours, jeu retiré de la bibliothèque, Steam qui ne répond pas… une phrase
  dit pourquoi rien ne s'est passé.
- **Ce que fait la console** : la page montre le jeu en cours, avec « Quitter le jeu » (le téléphone demande confirmation et
  rappelle que la partie non sauvegardée est perdue), et les téléchargements de Steam et de GameDeck avec leur avancement. Pendant
  un jeu, rien n'est lu en boucle.
- **Le téléphone reste associé** après un redémarrage, et la page s'ajoute à l'écran d'accueil avec son icône. Il est oublié
  après 30 jours sans usage, avec « Oublier les téléphones », ou quand la télécommande est coupée. La console ne garde que
  l'empreinte de chaque téléphone.
- **Association plus sûre** : un téléphone n'est accepté que pendant que « Associer un téléphone » est ouvert sur le téléviseur,
  cinq minutes au plus, et chaque code ne sert qu'une fois. Les téléphones associés avant cette version sont à associer de
  nouveau. L'écran et le README disent ce que la page, non chiffrée, ne protège pas.
- **Écrire sur la console** : une ligne tapée sur le téléphone va dans le champ de texte ouvert à l'écran (200 caractères au
  plus). Jamais pendant un jeu ni dans un champ de mot de passe ; le texte n'est ni gardé ni écrit dans un journal.
- **Affichage** : un accès à l'enregistrement de parties de Steam. Sur une BC-250, une phrase prévient que le processeur s'en
  charge, faute d'encodeur vidéo matériel utilisable.

## 0.35.0

- **Listes et curseurs de la console sur toutes les pages plein écran** : un réglage de plus de quatre valeurs (« Après »,
  « Heure d'entretien », « Vérifier toutes les », délai de l'économiseur d'écran, résolution, sortie du son…) s'ouvre en
  liste : A ouvre la liste sur la valeur en place, A choisit et referme, B referme sans rien changer. Jusqu'à quatre
  valeurs, ce sont les boutons de la console, côte à côte, le focus arrivant sur celui en place. Les curseurs (volume,
  taille de l'image, intensité, sons de l'interface) sont ceux de toutes les applications de la console, avec le tic de
  Steam à chaque cran. Le menu d'accès rapide garde les listes de Steam.
- Page du dépôt : les couleurs de la palette Escales y sont nommées comme à l'écran (bleu ciel, vert tendre, mauve, blanc
  craie, « Fond »).

## 0.34.0

- **Invitations la nuit** : pendant les heures calmes, une invitation à jouer n'allume plus l'écran et ne sonne plus. Elle
  attend le matin, déjà écrite dans l'historique. Un appel garde sa sonnerie et réveille l'écran à toute heure.
- **Sons** : la page Audio fait écouter un message (le son d'un message d'ami, le même que celui de Steam) ; il n'y a plus de
  bouton « Écouter » pour une information, qui ne sonne pas. Les sons de notification de la console sont réglés au même volume
  (−22 LUFS) : le message ne passe plus en dessous des autres. Le son d'un succès se tait pendant les heures calmes, le Repos
  et un essai.
- **Journaux de Steam** dans Stockage : la place qu'ils prennent, dont le journal de l'interface de Steam, que Steam ne
  raccourcit jamais. « Vider » demande d'abord et ne touche ni aux jeux, ni aux réglages, ni aux sauvegardes.
- **Disque presque plein** : l'alerte compte aussi en gigaoctets. Un disque passe « presque plein » sous 10 % et 60 Go libres
  (puis 5 % et 30 Go, 2 % et 10 Go), ou sous 10 Go quelle que soit sa taille ; un grand disque avec 250 Go libres n'est plus
  signalé chaque jour.
- **Moins de coulisses** : sur une console en français, la notification d'un plugin tiers écrite en anglais va seulement dans
  l'historique ; la demande d'association de Decky Toolkit est dite en français. Après une mise à jour de Steam, la ligne dit
  ce qui marche ou non sans compter les repères du thème ni nommer les rouages de Steam. La mémoire des plugins n'est plus
  une notification : une ligne de l'historique, en mots simples.
- **Essais** : un essai peut demander le vrai réveil d'une invitation (écran rallumé, Repos fini) sans rien laisser ni dans
  l'historique ni dans les notifications de Steam.
- Apparence et notifications sans jargon (kit partagé 4.1) : « Fond » au lieu d'« Encre », des couleurs nommées, le style
  « Sombre » des notifications ; pastilles à 16 px. Logo aux couleurs d'Escales.

## 0.33.1

- **Mise à jour du système qui demande un redémarrage** : un nouveau noyau ne s'installe plus seul au repos si la console
  ne peut pas redémarrer juste après (« Redémarrer au repos » coupé, notifications gardées dans Steam, mise à jour de Steam
  en attente, redémarrage repoussé). Il attend, et la page Mises à jour le dit : « Mise à jour du système prête ·
  redémarrage nécessaire », avec la raison. Les autres mises à jour s'installent normalement sans lui.
- « Installer et redémarrer » installe tout, noyau compris, puis lance le compte à rebours du redémarrage (une touche le
  repousse). « Installer maintenant » installe le reste et laisse le noyau en attente.
- Après l'installation d'un noyau, ConsoleDeck vérifie que les pilotes construits pour lui (DKMS : manettes Xbox et
  filaires) sont prêts. S'il en manque un, la page le nomme et la console ne redémarre pas d'elle-même.

## 0.33.0

- **Invitations à jouer** : un rappel de la même invitation remplace la première au lieu d'en ajouter une : une seule ligne
  dans l'historique, une seule entrée dans les notifications de Steam. Le sous-titre d'une notification (« Menu d'accès
  rapide, Notifications : ouvrir l'invitation ») s'affiche en deuxième ligne.
- Tant qu'une invitation attend ou qu'un appel sonne, l'économiseur d'écran ne revient pas par-dessus (quinze minutes au
  plus). Une invitation arrivée pendant l'économiseur le fait partir et ne s'affiche qu'une fois l'écran revenu, comme
  pendant le Repos.
- Dans l'historique des notifications, A sur une invitation l'ouvre, comme A sur sa notification (« A Ouvrir »). La ligne
  d'un plugin désinstallé ou éteint ne mène plus vers une page vide.
- Seul, ConsoleDeck ne cite plus de plugin absent : « Succès hors Steam » n'apparaît qu'avec le Catalogue, les phrases sur
  les notifications et sur la télécommande nomment seulement les lieux installés, et l'absence du chargeur de thèmes est
  dite simplement.
- La télécommande web et l'heure du Repos prennent les couleurs de la palette choisie ; le panneau du menu d'accès rapide
  porte la teinte des réglages, comme les pages de ConsoleDeck.
- Kit partagé 4.0.1 : dans Apparence, ◀ ▶ montre une teinte sans la changer, A l'enregistre, B rend celle d'avant ;
  l'intensité passe sur Y.

## 0.32.0

- **Palettes au choix** : Apparence propose six palettes, les mêmes dans toutes les applications de la console. Le défaut
  devient **Escales**, une teinte par lieu (ambre à l'accueil, bleu de Rigel dans les magasins, brique dans les vidéos,
  lichen chez les amis, bruyère dans les consoles, craie dans les réglages) sur une encre graphite, sans aucun halo. Les
  autres : Veillée, Craie, Ardoise, Menthe 2026 (l'ancienne menthe, sans halo) et Personnalisée.
- Le focus sur une carte montre la palette aussitôt, A la choisit, B rend celle d'avant, Y l'ouvre en grand. Dans Escales
  et Craie, la teinte de chaque lieu se règle à la croix (◀ ▶), son intensité avec A, X la rétablit. Encre, densité,
  taille du texte et animations réduites sont dans la même section.
- Le choix vaut pour toute la console, avec ou sans le thème BC250 Nova, et ConsoleDeck en garde une copie qui revient si
  Steam perd ses données locales. La taille du texte et les animations réduites choisies avant sont reprises une fois ;
  « Réduire les mouvements » de Steam suit toujours.
- Sans chargeur de thèmes installé, la page le dit simplement (plus d'alerte « ne répond pas ») et les couleurs restent
  réglables.
- Le rideau de lancement, la notification compacte et la télécommande web prennent les couleurs de la
  palette (ambre sur graphite par défaut) ; le style de notification « Menthe » s'appelle « Accent ».
- Kit partagé 4.0.

## 0.31.1

- Captures du dépôt mises à jour (Affichage, Audio, Apparence, réglages des notifications, sans thème).

## 0.31.0

- Boutons de la charte partout dans les pages : contour au repos, plein d'accent au focus, beaux sans thème (Apparence, Notifications, Onglets et raccourcis, VPN, rideau, résolution à garder, questions de confirmation). Plus de bouton gris de Steam.
- Un seul interrupteur de ligne : « Animations réduites », les réglages des notifications et chaque interrupteur des pages ont la même ligne, toute la ligne prend le focus.
- La rubrique ouverte de la barre latérale est marquée par une barre d'accent à gauche, jamais comme le focus.
- Une seule largeur pour les pages de réglages (1100 px).
- Kit partagé 3.10.

## 0.30.10

- **Mise à jour de Steam dite au joueur** : quand une nouvelle version de Steam est téléchargée, la page Mises à jour le dit
  (« Elle s'appliquera au prochain redémarrage de Steam : choisissez le moment ») et propose « Redémarrer Steam
  maintenant ». Avant de redémarrer, la console lit les notifications gardées dans Steam et prévient de celles qui seront
  effacées. En attendant, ni Steam ni la console ne redémarrent d'eux-mêmes, y compris après une mise à jour du système.
- **Alerte après une mise à jour de Steam** : si les plugins de la console ne trouvent plus un élément de Steam, ou si le
  thème perd trop de ses repères (comparés à la première vérification et à l'ensemble), une notification le dit et la page
  Mises à jour garde la ligne jusqu'à ce qu'une vérification suivante trouve tout.
- **Steam qui devrait redémarrer** : quand la mémoire de son interface reste trop haute et que le redémarrage au repos
  attend (notifications gardées, mise à jour de Steam en attente), la page Mises à jour le dit, et une notification le
  signale une fois.
- **Appels et invitations** : un appel ou une invitation à jouer réveille l'écran (fin du Repos, économiseur de Steam
  fermé), comme une personne devant la console ; une invitation attend la fin des heures calmes.
- **Essais des autres plugins** : Salons, Consoles et Jeu à deux ont aussi leur marque d'essai ; leurs notes d'essai ne sont
  ni montrées ni gardées.
- Système : la mémoire d'échange des plugins est suivie sur une journée. Stockage ne relit plus les copies de sauvegarde
  quand elles ont moins de deux minutes. « Lecture… » devient « Chargement… ».

## 0.30.9

- Captures du dépôt mises à jour.

## 0.30.8

- **Mise à jour de Steam surveillée** : tant qu'une nouvelle version de Steam attend d'être appliquée, ConsoleDeck ne relance
  plus Steam au repos. Après chaque changement de version, il vérifie ce que les plugins de la console trouvent dans la
  nouvelle interface et si le thème s'applique encore, et l'écrit dans l'historique (« Steam mis à jour »), sans notification.
- **Notifications de Steam préservées** : un redémarrage décidé par la console (Steam relancé au repos, redémarrage après une
  mise à jour du système) attend que plus aucune notification ne soit gardée dans Steam, puisqu'il les effacerait. La page
  Mises à jour dit pourquoi il attend ; le bouton « Redémarrer pour finir la mise à jour » reste possible.
- **Arrêt inattendu dit à l'écran** : après une coupure ou un plantage, la notification s'affiche une fois, à l'arrivée sur
  l'accueil, et plus seulement dans l'historique.
- **Économiseur d'écran de la console** : il reçoit la langue de Steam et son format d'heure (12 ou 24 h).
- **Paramètres** : une rubrique qui lit encore ses informations affiche « Lecture… » au lieu d'un volet vide ; Stockage garde
  sa dernière lecture deux minutes et ne lit rien quand on ne fait que passer dessus ; tous les interrupteurs du hub ont le
  dessin commun ; la page Mises à jour ne nomme plus la distribution en tête.
- Historique : une ligne répétée dit son jour (« 3 fois · dernière hier 18:34 ») ; « Retenue » devient « Montrée plus tard » ; les lignes de Salons, Consoles et Jeu à deux ouvrent leur page.
- Le Repos écrit l'heure comme l'économiseur (« 03:36 »). Haut-parleurs : « Center » en anglais. Test de connexion :
  « Magasin Steam ».

## 0.30.7

- **Écran en mots simples** : Paramètres › Affichage dit « Téléviseur · 49 pouces · 1080p » au lieu du nom brut donné par
  l'écran ; ce nom et la taille de l'image sont rangés sous « Détails techniques ». La rubrique Système dit « Linux », la
  distribution, les instantanés et le menu de démarrage passent eux aussi sous « Détails techniques ».
- **Historique sans ligne périmée** : « Console redémarrée » remplace la fin de la mise à jour qu'elle conclut, et
  « Redémarrage dans 10 s » disparaît une fois la console redémarrée. Les jeux dont le dossier de sauvegarde n'est pas
  connu sont nommés, et la ligne s'efface quand le problème est réglé. La ligne du disque presque plein suit la place libre :
  même pourcentage que la pastille de Stockage, sans nouvelle notification. Plus aucun renvoi vers un écran qui n'existe pas.
- **Arrêt inattendu** : après une coupure de courant ou un plantage, l'historique le dit une fois (« La console s'est
  éteinte sans prévenir à 20:14 »).
- Les interrupteurs des pages Apparence et Notifications ont le dessin commun des plugins de la console.
- **Salon prêt visible en jeu** : les notifications de salon des plugins de jeu à plusieurs passent par-dessus un jeu, comme
  les messages.
- **Essais des autres plugins** : pendant un essai de GameDeck ou de MediaDeck, leurs notifications d'essai (sauvegardes
  copiées, succès) ne sont ni dites ni gardées.
- Textes anglais réécrits dans tout le hub, orthographe américaine ; quelques phrases françaises clarifiées.

## 0.30.6

- **Page du dépôt refaite** : logo, présentation courte, captures, compatibilité, installation (par URL ou par fichier zip), réglages par défaut, confidentialité (ce qui est gardé, ce qui sort sur le réseau), dépannage et construction depuis les sources, en français et en anglais. Le journal des versions est réécrit pour les utilisateurs.
- **Code nettoyé**, sans changement de comportement : fonctions qui ne servaient plus retirées, petites aides du backend regroupées en un seul module, commentaires réécrits en explications techniques.
- Mises à jour de ConsoleDeck : dans le formulaire de la source, le champ du compte s'appelle désormais « Compte ».

## 0.30.5

- **Sourdine HDMI respectée** : tant que la sortie est en sourdine, régler le volume ne la lève plus, même un instant.
- **Historique plus court** : une seule ligne par sujet, quel que soit l'écart entre deux notifications ; la plus récente
  remplace les autres et indique leur nombre.
- **Offres de nouvelle version** sans numéro dans le titre (« Consoles : nouvelle version disponible ») ; la ligne disparaît
  une fois la version installée.
- **Erreurs des autres plugins** dites en mots simples, dans la langue de la console ; celles de Decky Ludusavi sont rangées
  sous « Sauvegardes ».
- **Mise à jour d'un jeu refusée** : le Catalogue ne la propose plus, et une ligne de Notifications › Réglages permet de la
  faire annoncer de nouveau.

## 0.30.4

- Sourdine HDMI gardée quand la croix directionnelle est maintenue sur le curseur de volume.
- Plus aucune adresse de la console (carte, MAC, IP) dans les Paramètres ; le Wake on LAN est décrit en mots.
- Une seule notification par cycle de mises à jour du système ; le rappel quotidien, l'installation et sa fin vont à
  l'historique.
- « Paramètres » du menu principal de Steam : la porte vers l'application est plus robuste.

## 0.30.3

- Le curseur de volume est un arrêt de la navigation : la croix ne passe plus au-dessus pour atteindre la recherche.
- Une rubrique ne prend plus le focus d'elle-même quand elle finit de se charger.

## 0.30.2

- **Une seule porte « Paramètres »** : l'entrée du menu principal de Steam ouvre l'application ; si elle ne peut pas
  s'afficher, la page de Steam s'ouvre à sa place. « Réglages avancés de Steam » est en tête de la barre latérale.
- Les rubriques prennent un nom court : Affichage, Audio, Manettes, Alimentation.
- Les curseurs se règlent à la croix sans quitter leur ligne ; A entre dans la première ligne de la rubrique ouverte.
- Manettes : une manette créée par un logiciel est dite « Virtuelle » ; sans Bluetooth, la page invite à brancher une manette
  en USB.
- Les adresses du réseau local ne s'affichent que sur demande.

## 0.30.1

- Le téléviseur est nommé par son propre nom ; le HDR n'est dit « activé » que lorsque le téléviseur le reçoit ; les tailles
  16:9 du téléviseur viennent en premier.
- La veille du système, le fuseau horaire et la version de Decky sont lus correctement avec le nouveau client de Steam.
- Bluetooth : un service arrêté est dit tout de suite, sans attente.

## 0.30.0

- **Nouvelle application Paramètres** : une barre latérale de rubriques au lieu d'une grille de tuiles — Affichage, Audio,
  Manettes, Connexions, Alimentation, Stockage, Mises à jour, Système, Notifications, Apparence, Accès rapide.
- Résolution choisie parmi les modes de Steam, avec retour automatique au mode d'avant après 15 s sans confirmation (jamais
  pendant un jeu).
- Volume, sourdine et sortie ; manettes et leurs batteries avec « Identifier » ; état du Bluetooth.
- Délai de l'économiseur d'écran, veille du système, vérification de la mise à jour de Steam, page « À propos ».
- Chaque réglage de Steam écrit est relu ; s'il n'a pas été gardé, la page le dit.

## 0.29

- **Heures calmes** (23:00 – 08:00 par défaut) : rien de non urgent pendant la nuit, tout s'affiche ensuite.
- L'historique retire de lui-même les lignes qui ne sont plus vraies (une version déjà installée, un plugin qui a fini par se
  charger).
- Une notification dit de quoi elle parle (« Mises à jour », « Sauvegardes », « Stockage ») plutôt que le nom du plugin.
- Un message reçu sonne comme un message de Steam ; jamais de son de succès sans notification visible.
- Un seul curseur pour le volume des sons de l'interface.
- Système : la mémoire utilisée par les plugins, avec une alerte au-delà de 4 Go.
- Moonlight : « Prête » seulement quand Sunshine a trouvé un encodeur ; il est relancé une fois l'écran allumé.

## 0.28

- **Menu rapide dans la charte, même sans thème** : focus menthe, titres en casse de phrase, textes de 16 px.
- Les notifications de Decky et des autres plugins passent par la file de la console : retenues pendant un jeu, dans la langue
  de la console, sans doublon dans le plateau de Steam.
- Contrôle de la bibliothèque : un raccourci problématique est masqué dans Steam, jamais supprimé ; les outils choisis par
  l'utilisateur restent visibles.
- Succès des jeux de GameDeck : un seul son par succès.
- Arrêt du plugin plus rapide et toujours borné.
- Moonlight : la page indique où saisir le code PIN, à l'écran seulement.

## 0.27

- **Compatibilité avec le nouveau client de Steam et Decky 4** : tout ce qui touche aux internes de Steam passe par un seul
  module qui connaît les deux clients.
- **Diffusion vers Moonlight** : Sunshine démarre avec la console ; l'interrupteur montre l'état réel de son service.
- **Volume de ce jeu** : le son du jeu en cours seul, de 0 à 150 %, gardé pour ce jeu.
- « Redémarrer pour finir la mise à jour » demande confirmation.
- Repli facultatif pour les sons de l'interface et le thème quand Audio Loader ou CSS Loader ne les appliquent plus.

## 0.26

- **Sauvegardes plus fiables** : « pas encore de partie » seulement quand rien n'est trouvé, y compris les dossiers des clients
  Steam émulés.
- **Restaurer une sauvegarde** depuis une copie datée, avec confirmation.
- Désinstaller un jeu de GameDeck depuis Stockage, après avoir vu l'état de ses sauvegardes.
- **Relancer Steam au repos** quand son interface utilise trop de mémoire (désactivable).
- Les essais de son et de notification ne laissent rien dans le plateau de Steam.

## 0.25

- Sans thème, l'accent est la menthe de la console sur fond d'encre, jamais le bleu de Steam.
- Les pages à onglets suivent la charte même sans thème.

## 0.24

- Tous les pourcentages en français avec l'espace fine insécable (« 95 % utilisés »).
- Apparence dit précisément quelles pages suivent la taille du texte et les animations réduites.

## 0.23

- **Sauvegardes copiées au repos** avec Ludusavi, et leur état dans Stockage.
- Page Son : la sortie, ce que lit le téléviseur, les plugins de sons sous des noms clairs.
- Une erreur ne sonne plus comme une réussite.
- Un seul geste B pour revenir, partout.
- Notifications de Decky Ludusavi en français.

## 0.22

- Les Paramètres portent l'emblème de la console et son jeu de sons pour Audio Loader (Son › Sons de la console).
- Une notification qui propose une action sonne de nouveau.
- Textes français au registre de la console, sans tutoiement.

## 0.21

- **Entretien du disque** Btrfs au repos quand la réserve d'un disque devient trop basse.
- **Démarrage et instantanés** : nombre d'instantanés snapper gardés, délai du menu de démarrage Limine.
- Repos automatique activé par défaut, jamais pendant un jeu ni une vidéo.
- Redémarrage au repos plus prudent (jamais juste après l'installation d'un plugin ou pendant une session à distance).
- Le profil « Repos » de BC-250 Performance est pris pendant le repos.

## 0.20

- **Repos** : signal du téléviseur coupé, page noire avec l'heure ; redémarrage de mise à jour annoncé une minute avant.
- **Taille du texte** et **Animations réduites** pour toute la console.
- **Caches des jeux absents** et **Contrôle de la bibliothèque** dans Stockage.
- Page Son ; une seule page Mises à jour ; succès plus lisibles.

## 0.19

- **Paramètres de la console** : une grille de pages plein écran (Connexions, Alimentation et repos, Mises à jour, Accueil et
  amis).
- Le panneau du menu rapide s'ouvre sur Paramètres, Notifications et Stockage.
- Une seule page Notifications : historique et réglages.

## 0.18

- Historique des notifications et page Stockage en plein écran.
- Panneau du menu rapide rangé ; notifications compactes au-dessus de la légende des boutons.

## 0.17

- La télécommande et le portail du téléphone tournent sous l'utilisateur de la console, plus en root.

## 0.16

- **Une seule file de notifications pour toute la console**, et « Ne pas déranger pendant un jeu » valable pour tous les plugins.
- **Une seule adresse pour le téléphone** : la télécommande liste aussi ce que proposent les autres plugins.

## 0.15

- **Mode de ce jeu** : un profil de BC-250 Performance par jeu.
- « Mettre en veille » masqué dans le menu Marche/arrêt de Steam quand la veille est empêchée.
- Journal des mises à jour plus lisible.

## 0.14

- **Empêcher la mise en veille** pour les consoles qui ne reviennent pas de la veille S3.
- **Repos complet** : jeu gelé, consommation réduite, extinction après un long repos.
- **Faire de la place** : les jeux peu lancés, les plus gros d'abord.
- Télécommande du téléphone améliorée ; notifications compactes.

## 0.13

- **Rideau de lancement** et son éditeur de placement à la manette.

## 0.12

- **Télécommande sur le téléphone**, **mode repos**, cartes Santé, Stockage, Test de connexion et Test des haut-parleurs.
- **Page VPN** : WireGuard, OpenVPN, NetBird, Pangolin.

## 0.11

- L'ordre des onglets du menu rapide se choisit ; onglet « Raccourcis » vers des plugins épinglés.
- Succès plus riches ; « Ne pas déranger pendant un jeu » ; réglages d'accessibilité.

## 0.10

- La couleur d'accent de la console se choisit à la manette.
- Les onglets du menu rapide restent corrects après une mise à jour à chaud, y compris avec DeckyHub.

## 0.9

- Plus jamais de mise à jour, de redémarrage ni de veille par-dessus un film, un appel ou un téléchargement.
- Le cache des paquets ne grossit plus sans fin sur Arch et CachyOS.

## 0.8

- CachyOS sans `pacman-contrib` ; prise en charge de Bazzite (rpm-ostree) ; SteamOS limité aux Flatpak.
- Le choix en cours ne ressemble plus au focus.

## 0.7

- **ConsoleDeck se met à jour lui-même** depuis ses versions publiées, avec vérification de l'empreinte.
- Le titre des pages plein écran ne passe plus sous la barre de Steam.

## 0.6

- Page **Apparence** en plein écran : place, taille et style des notifications, avec un aperçu ; sons des notifications.

## 0.5

- Charte console, journal en plein écran, notifications avec l'icône de ConsoleDeck, onglet propre dans le menu rapide.

## 0.4

- Rien d'automatique à l'installation : chaque automatisme s'active à part.
- Système reconnu, Flatpak de l'utilisateur, étapes de mise à jour séparées et sans shell.
- Aucun coût pendant un jeu ; seules les manettes comptent pour savoir si quelqu'un joue.
- Heures affichées comme l'horloge de Steam.

## 0.3

- Français ou anglais selon la langue de Steam.
- Retour au bon plugin quand on quitte un panneau avec B.

## 0.2

- Entretien pendant le sommeil avec bc250-sleep ; réveil reconnu par les horloges du système.

## 0.1

- Première version : mises à jour du système et des Flatpak au repos, redémarrage au repos, entretien pendant le sommeil,
  Wake on LAN.
