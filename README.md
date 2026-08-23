# Look Up

> Une application web d’exploration du ciel et d’aide à l’observation astronomique, entièrement statique et respectueuse de la vie privée.

**Look Up** transforme une position, une date et les conditions météo en une réponse simple : *que puis-je voir, et quand vaut-il mieux sortir observer ?*

L’application calcule le Soleil, la Lune et les planètes dans le navigateur, dessine le ciel en Canvas 2D, analyse la nuit sélectionnée et repère des lieux d’observation autour de l’utilisateur. Aucun compte, aucune clé API et aucun serveur applicatif ne sont nécessaires.

## Aperçu

[![Look Up — carte sociale](./assets/images/og.png)](./assets/images/og.png)

La carte Open Graph est incluse dans le dépôt ; son [prompt de production](./docs/social-card-prompt.md) est conservé pour rendre l’identité reproductible.

Le dossier [`docs/screenshots`](./docs/screenshots/) est prêt à recevoir les captures de la version publiée :

| Accueil | Ciel et chronologie | Carte des spots |
| --- | --- | --- |
| Hero immersif et localisation volontaire | Dôme céleste, Lune et meilleur créneau | OpenFreeMap et lieux OpenStreetMap |

## Fonctionnalités

- sélection de lieu unifiée : géolocalisation, clic/tap sur la carte ou recherche explicite Nominatim ;
- coordonnées manuelles conservées dans une option avancée ;
- lieu et moment d’observation uniques, partagés par toutes les vues et sérialisables avec `?lat=&lon=&date=&time=` ;
- positions topocentriques du Soleil, de la Lune et des huit planètes ;
- altitude, azimut, magnitude, lever et coucher ;
- phase lunaire dessinée et prévision interactive sur 30 jours ;
- levers, couchers, prochaines nouvelle/pleine lunes et créneaux de faible gêne lunaire ;
- ciel interactif Canvas 2D avec étoiles, constellations et calques ;
- date et heure locales globales, jours précédent/suivant, Aujourd’hui, Demain et retour au présent ;
- voyage temporel sur plusieurs années avec conversion IANA et gestion déterministe des changements d’heure ;
- prévisions astronomiques Open-Meteo ;
- **Observation Score** transparent et non présenté comme une vérité scientifique ;
- analyse horaire de la nuit sélectionnée et meilleur créneau ;
- planificateur du centre galactique avec créneau nocturne, calendrier mensuel et potentiel annuel ;
- potentiel astronomique toujours séparé d’une météo limitée à sa vraie période de prévision ;
- mode Milky Way AR mobile en Three.js : caméra réelle, sphère céleste fixe, quaternion stabilisé, calibration nord, guides hors champ, Time Travel, vision nocturne et fallback Canvas ;
- sélection des objets intéressants à observer ;
- carte MapLibre/OpenFreeMap ;
- recherche Overpass de points de vue, sommets, observatoires et planétariums ;
- cache local à durée limitée et défaillance isolée de chaque service externe ;
- interface responsive, accessible au clavier et adaptée au tactile.

## Lancer le projet

Aucune installation ni compilation n’est nécessaire. Les modules JavaScript chargent des fichiers JSON locaux : servez donc le dossier avec n’importe quel serveur HTTP statique, par exemple :

```bash
python3 -m http.server 8000
```

Puis ouvrez `http://localhost:8000`.

Ouvrir directement `index.html` avec le protocole `file://` n’est pas recommandé, car certains navigateurs bloquent alors les modules ES et les requêtes vers les fichiers JSON.

### Vérification astronomique

Une suite sans dépendance contrôle les invariants lunaires, les dates bissextiles, les changements d’heure, les cas polaires, la météo hors couverture, le centre galactique, le calendrier mensuel, le cycle de permissions AR, les quaternions, la stabilisation, la sphère céleste et les guides hors champ :

```bash
node tests/global-time-smoke.mjs
node tests/astronomy-world-smoke.mjs
node tests/planning-summary-smoke.mjs
node tests/interface-architecture-smoke.mjs
node tests/ar-lifecycle-smoke.mjs
node tests/ar-orientation-smoke.mjs
node tests/ar-celestial-model-smoke.mjs
node tests/ar-offscreen-smoke.mjs
```

La validation des conventions de cap propres aux appareils reste une étape physique. Le protocole iOS/Android est détaillé dans [`docs/ar-phone-test-checklist.md`](./docs/ar-phone-test-checklist.md).

## Déploiement GitHub Pages

Deux méthodes sont possibles :

1. Dans **Settings → Pages**, choisir **Deploy from a branch**, la branche `main`, puis le dossier `/ (root)`.
2. Conserver le workflow [`deploy-pages.yml`](./.github/workflows/deploy-pages.yml), activer GitHub Pages avec **GitHub Actions** comme source, puis pousser sur `main`.

Les chemins sont relatifs et le fichier `.nojekyll` est présent : le site fonctionne aussi sous une URL de projet telle que `https://utilisateur.github.io/look-up/`.

## Fonctionnement astronomique

Le bundle navigateur d’**Astronomy Engine 2.1.19** expose `window.Astronomy`. Pour chaque objet du Système solaire :

1. un `Observer` est créé à partir de la latitude, de la longitude et de l’altitude ;
2. `Equator(..., true, true)` calcule les coordonnées équatoriales de date avec aberration ;
3. `Horizon(..., "normal")` fournit altitude et azimut avec réfraction ;
4. `SearchRiseSet` cherche les prochains levers et couchers ;
5. `Illumination` fournit magnitude et fraction éclairée ;
6. `MoonPhase` distingue les phases croissantes et décroissantes.

Les étoiles sont un sous-ensemble local de HYG 4.1. Leurs vecteurs J2000 sont transformés vers l’horizon avec la matrice `Rotation_EQJ_HOR`, puis projetés de façon stéréographique sur le Canvas.

Le planificateur de Voie lactée utilise la position J2000 du centre galactique (ascension droite proche de 17 h 45 min 40 s, déclinaison proche de −29°). Le vecteur EQJ est transformé vers l’horizon local avec `Rotation_EQJ_HOR` : l’altitude, l’azimut, la nuit astronomique et l’interférence lunaire sont donc recalculés pour chaque lieu et chaque instant. Cette estimation concerne le **centre galactique** ; elle ne garantit pas la visibilité réelle, qui dépend aussi du relief, de la transparence et de la pollution lumineuse.

Le viewer AR conserve ces calculs dans Astronomy Engine. Three.js r185 ne calcule aucune éphéméride : il place les coordonnées horizontales sur une sphère fixe (`+X` est, `+Y` zénith, `−Z` nord), tandis que l’attitude du téléphone pilote uniquement le quaternion de la caméra. La bande galactique est procédurale et locale : un ruban diffus, un nuage irrégulier et une veine sombre suivent le plan galactique réel, sans texture externe. Les positions ne sont reconstruites qu’après un changement de lieu, d’instant ou de disponibilité des catalogues locaux ; la boucle d’animation filtre principalement l’orientation. Tant qu’une source relative ou le viewer tactile n’a pas été calibré, l’interface affiche « CAP RELATIF » et masque les repères qui prétendraient connaître le nord.

## Observation Score

Le calcul est centralisé dans [`js/modules/observation-score.js`](./js/modules/observation-score.js). Les pondérations sont volontairement explicites :

| Facteur | Poids |
| --- | ---: |
| Couverture nuageuse | 32 |
| Obscurité naturelle / Soleil | 26 |
| Visibilité atmosphérique | 15 |
| Précipitations | 12 |
| Lune | 8 |
| Humidité | 7 |

Ce score est une aide à la décision. Il ne remplace ni une mesure de qualité du ciel ni une prévision locale professionnelle.

### Pollution lumineuse

Look Up ne fabrique aucune valeur Bortle. Le module [`js/modules/light-pollution.js`](./js/modules/light-pollution.js) prépare une future couche statique NASA VIIRS / Black Marble, mais reste explicitement désactivé tant qu’aucune donnée mondiale prétraitée et correctement attribuée n’est intégrée.

## Architecture

```text
.
├── index.html
├── css/                    # fondations, mise en page, composants, responsive
├── js/
│   ├── app.js              # orchestration et états de l’interface
│   ├── modules/            # astronomie, Lune, Voie lactée, géocodage, météo, carte…
│   │   └── ar/             # orientation quaternion, modèle céleste, scène Three et guides
│   └── utils/              # dates, formats, DOM et mathématiques
├── data/
│   ├── bright-stars.json   # 70 étoiles brillantes dérivées de HYG 4.1
│   └── constellations.json # 11 tracés utilisant les identifiants Hipparcos
├── vendor/
│   ├── astronomy.browser.min.js
│   ├── three.module.min.js
│   └── three.core.min.js
└── .github/workflows/      # déploiement statique GitHub Pages
```

La partie astronomique ne dépend ni de la météo, ni de la carte, ni d’Overpass. Une panne d’un service secondaire n’empêche donc jamais d’explorer le ciel.

## Confidentialité

- la géolocalisation n’est jamais demandée au chargement ;
- après un choix explicite, les coordonnées peuvent être envoyées à Open-Meteo, Overpass et Nominatim pour la météo, les spots et le nom court du lieu ;
- une recherche textuelle n’est envoyée à Nominatim qu’avec Entrée ou le bouton « Rechercher » ; aucune autocomplétion réseau ;
- aucun compte, cookie publicitaire, analytics ou suivi ;
- aucune base de données ni stockage serveur ;
- `localStorage` sert uniquement aux caches météo, Overpass et géocodage à durée limitée ;
- la position choisie n’est pas conservée comme préférence persistante ; les clés des caches temporaires peuvent contenir des coordonnées arrondies ;
- le lien partageable contient volontairement la latitude, la longitude, la date et l’heure locales d’observation dans l’URL ;
- la caméra et l’orientation ne sont demandées qu’après activation explicite du mode Bêta et sont arrêtées à sa fermeture.

## Data sources & credits

- [Astronomy Engine](https://github.com/cosinekitty/astronomy) par Don Cross — éphémérides, licence MIT ;
- [Three.js r185](https://github.com/mrdoob/three.js/releases/tag/r185) — représentation 3D locale du viewer AR, licence MIT ;
- [Open-Meteo Forecast API](https://open-meteo.com/en/docs) — météo horaire, licence et conditions Open-Meteo ;
- [MapLibre GL JS](https://maplibre.org/maplibre-gl-js/docs/) — rendu cartographique, licence BSD-3-Clause ;
- [OpenFreeMap](https://openfreemap.org/) — styles et tuiles sans clé ;
- [OpenStreetMap](https://www.openstreetmap.org/copyright) et [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) — lieux et géodonnées, ODbL ;
- [Nominatim](https://nominatim.org/) — recherche et noms courts de lieux, uniquement sur action explicite ;
- [HYG Stellar Database 4.1](https://codeberg.org/astronexus/hyg) par David Nash / Astronexus — catalogue dérivé sous CC BY-SA 4.0 ;
- tracés de constellations : sélection locale d’astérismes modernes, basée sur des identifiants Hipparcos et documentée dans [`data/README.md`](./data/README.md) ;
- [NASA VIIRS / Black Marble](https://blackmarble.gsfc.nasa.gov/) — source envisagée uniquement pour une future couche de pollution lumineuse, non incluse aujourd’hui.

Les mentions détaillées figurent dans [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).

## Limites connues

- la météo et les tuiles cartographiques nécessitent une connexion ;
- les instances publiques Overpass peuvent ralentir ou limiter les requêtes ;
- l’instance publique Nominatim est limitée à une requête réseau par seconde dans l’application et convient à une audience modérée ;
- les 70 étoiles privilégient la lisibilité plutôt que l’exhaustivité du ciel à magnitude 6 ;
- le potentiel d’un spot ne mesure pas sa pollution lumineuse ;
- près des pôles, certains levers ou couchers n’existent pas dans la fenêtre recherchée et sont affichés comme indisponibles ;
- le mode caméra est une aide Bêta : l’orientation absolue, la boussole et le champ de vision varient selon l’appareil ; le fallback relatif/tactile ne prétend pas connaître le nord avant calibration ;
- les boussoles mobiles indiquent souvent le nord magnétique alors que les azimuts astronomiques visent le nord vrai : la calibration manuelle reste nécessaire pour un alignement précis ;
- les tests automatisés valident les mathématiques et le cycle de vie, mais la matrice physique Safari iOS / Chrome Android doit encore être cochée sur de vrais téléphones.

## Licence

Le code original de Look Up est publié sous licence [MIT](./LICENSE). Les données et bibliothèques tierces conservent leurs propres licences, détaillées dans les notices.
