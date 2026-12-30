# BC250 Console — sons de l'interface

Pack Audio Loader de la console BC250. Des sons graves et feutrés, comme un doigt sur du bois : un choc étouffé, une
note courte, rien d'aigu. Les deux notes sont celles de la vidéo de démarrage, mi et si, deux octaves plus bas (164,8 et
246,9 Hz) : montant pour avancer, descendant pour revenir, une seule note pour se déplacer, plus grave pour un refus ou
un échec. La première version, à 659 et 988 Hz, ressemblait aux touches d'un téléphone. Sons de synthèse, sous licence MIT.

## Volume (cible, 24 décembre 2026)

Mesuré hors de la console (ffmpeg `ebur128`, aucun son joué), selon l'ITU-R BS.1770 :

- **sons de notification** (0,4 s et plus : message, toast, erreur, succès, lancement d'un jeu) : **−22 LUFS intégrés,
  à ±0,5 LU près**, crête sous −9 dBFS ;
- **sons de l'interface** (sous 0,4 s, trop courts pour une mesure intégrée) : crête entre −14 et −31 dBFS, plus bas
  pour les sons répétés (navigation, curseur, frappe) que pour les sons d'une action (valider, ouvrir).
