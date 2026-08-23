# Milky Way AR — protocole de validation sur téléphone réel

Ce protocole complète les tests automatisés. Il doit être exécuté sur des appareils physiques : un navigateur de bureau et des événements simulés ne permettent pas de certifier la boussole, les conventions propres au constructeur, le champ de la caméra ni la stabilité du gyroscope.

## Matrice minimale

| Plateforme | Navigateur | Orientation | État |
| --- | --- | --- | --- |
| iPhone récent | Safari iOS | portrait + paysage | À exécuter sur appareil |
| Android récent | Chrome | portrait + paysage | À exécuter sur appareil |

Servir le projet en HTTPS, autoriser la caméra et les mouvements uniquement après avoir ouvert le mode AR, désactiver le verrouillage de rotation, puis choisir un lieu dont les points cardinaux sont connus. Éloigner le téléphone des aimants et coques magnétiques. Utiliser **Recalibrer → Définir le nord** si le nord magnétique diverge du nord réel.

Consigner le badge de rendu, le statut d’orientation visible, la rotation d’écran, le FOV choisi et l’état de la caméra. Aucun diagnostic n’est envoyé sur le réseau.

## Scénarios obligatoires

| Scénario | Action | Résultat attendu | iOS | Android |
| --- | --- | --- | --- | --- |
| Téléphone immobile | Tenir le téléphone fixe 15 s | Les étoiles et la bande restent pratiquement immobiles ; aucune vibration continue visible | ☐ | ☐ |
| Rotation lente | Balayer environ 90° en 8 s | Le ciel reste fixé au monde et traverse le cadre sans retard gênant | ☐ | ☐ |
| Rotation rapide | Tourner de 90° puis s’arrêter | Suivi rapide, rattrapage doux, aucun saut isolé persistant | ☐ | ☐ |
| Tour complet | Effectuer 360° à l’horizon | Retour au même ciel et au même cap, sans dérive majeure | ☐ | ☐ |
| Horizon | Viser la ligne d’horizon | La ligne et N/NE/E/SE/S/SW/W/NW restent cohérents | ☐ | ☐ |
| Zénith | Lever le téléphone au-dessus de la tête | La scène reste stable ; le cap ne s’emballe pas ; la calibration nord est refusée si la visée est trop verticale | ☐ | ☐ |
| Nord vers sud | Passer lentement de N à S | Les objets ne suivent pas l’écran ; ils quittent un bord et les guides prennent le relais | ☐ | ☐ |
| Portrait | Répéter N/E/S/W en portrait | Cap et roulis corrects, caméra arrière non inversée | ☐ | ☐ |
| Paysage | Tourner l’écran dans les deux paysages | L’axe visé reste identique pendant la rotation d’écran ; seul le haut de l’image pivote | ☐ | ☐ |
| Galactic Core hors champ | Regarder à l’opposé du marqueur | Une flèche de bord indique toujours la direction et l’écart ; sous l’horizon, le texte le dit explicitement | ☐ | ☐ |
| Voie lactée hors champ | Regarder loin du plan galactique | La flèche « VOIE LACTÉE » mène vers la partie visible la plus proche | ☐ | ☐ |
| Calibration manuelle | Viser le nord réel puis « Définir le nord » | Le cap converge vers N · 0° sans déplacer le ciel brutalement ; la correction tient toute la session | ☐ | ☐ |
| Time Travel | Choisir une heure nocturne future en plein jour | La scène et les cartes d’information utilisent l’heure choisie ; TIME TRAVEL reste visible ; l’état réel peut rester « Non visible » | ☐ | ☐ |
| Changement de date | Avancer d’un jour | Les positions sont reconstruites une fois et se stabilisent sans rechargement de page | ☐ | ☐ |
| Changement de position | Choisir un autre lieu puis rouvrir l’AR | Le centre galactique, le plan, les étoiles et les directions utilisent le nouveau lieu | ☐ | ☐ |
| Caméra refusée | Refuser la caméra, autoriser ou non le mouvement | Le Sky Viewer reste utilisable sur fond sombre ; glisser permet d’explorer sans capteur | ☐ | ☐ |
| Orientation refusée | Autoriser la caméra, refuser le mouvement | La vidéo reste active et le viewer tactile ne prétend pas connaître le nord | ☐ | ☐ |
| Cap relatif non calibré | Autoriser une orientation relative, sans définir le nord | « CAP RELATIF » est affiché ; les lettres cardinales et guides absolus restent masqués | ☐ | ☐ |
| WebGL2 indisponible | Désactiver WebGL2 sur un appareil de test | Le badge « CANVAS SECOURS » apparaît et le repérage ne plante pas | ☐ | ☐ |
| Vision nocturne | Activer/désactiver le mode | Interface et objets virtuels deviennent rouge sombre ; la vidéo n’est pas filtrée | ☐ | ☐ |

## Critères de sortie

- aucune permission demandée avant le geste explicite de l’utilisateur ;
- aucune piste caméra active après fermeture du dialogue ;
- aucune disparition silencieuse du Galactic Core ou de la Voie lactée hors champ ;
- pas de rotation appliquée aux groupes célestes : seule la caméra change ;
- écart cardinal acceptable après calibration manuelle dans les quatre directions ;
- pas de fuite GPU ou ralentissement croissant après cinq ouvertures/fermetures ;
- les résultats, modèle exact de téléphone et version du système sont consignés avant de déclarer la validation physique terminée.
