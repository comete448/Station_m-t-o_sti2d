# Station météo SIN — site web

Site web et API de la station météo connectée (Bac STI2D SIN 2026–2027, Lycée Charles Poncet).

La micro:bit V2 + weather:bit envoie une trame toutes les 10 s par USB au Raspberry Pi 4B.
`serveur.py` la lit, l'enregistre dans une base SQLite et sert le site et l'API sur le réseau (port 5000).

```
Capteurs → micro:bit V2 + weather:bit → USB → Raspberry Pi 4B (SQLite + Flask) → Ethernet → navigateur / appli mobile
```

## Pages

| Page | Contenu |
|---|---|
| `/` En direct | Dernier relevé, boussole du vent, tendance sur 30 min, courbes de la dernière heure |
| `/historique` | Min / moyenne / max, graphiques et rose des vents sur 1 h, 24 h, 7 jours ou 30 jours, export CSV |
| `/projet` | Présentation du projet, de l'équipe et de l'API |

Le site ne charge rien depuis Internet : il marche même si le Pi n'est relié qu'au réseau local.

## Lancer sur le Raspberry Pi

```bash
sudo apt install python3-flask python3-serial
python3 serveur.py /dev/ttyACM0
```

Puis ouvrir `http://ADRESSE-DU-PI:5000` depuis un ordinateur du même réseau (`hostname -I` donne l'adresse du Pi).

## Tester sans la micro:bit

```bash
python serveur.py --simulation
```

Génère des mesures fictives (et 30 jours d'historique au premier lancement) dans `meteo_demo.db`.
La vraie base `meteo.db` n'est pas touchée. Sur Windows : `pip install flask` d'abord.

## Format de la trame (USB et Bluetooth)

```
METEO;vent;direction;pluie;temperature;humidite;pression;lumiere
METEO;7.2;225;1.12;18.4;63;1013;140
```

| Champ | Unité | Remarque |
|---|---|---|
| vent | km/h | |
| direction | degrés | d'où vient le vent, par pas de 22,5° |
| pluie | mm | cumul depuis le démarrage de la micro:bit |
| temperature | °C | |
| humidite | % | |
| pression | hPa | |
| lumiere | 0–255 | capteur de la micro:bit |

## API (pour l'application mobile)

Réponses en JSON, lisibles depuis n'importe quelle origine.

| Adresse | Renvoie |
|---|---|
| `GET /api/actuel` | le dernier relevé |
| `GET /api/historique?periode=24h` | relevés moyennés (`1h`, `24h`, `7j`, `30j`) ; `pluie` = mm tombés dans chaque intervalle |
| `GET /api/stats?periode=24h` | min / moy / max, pluie totale, rose des vents |
| `GET /api/export.csv?periode=7j` | tous les relevés en CSV (séparateur `;`) |

## Fichiers

```
serveur.py            réception USB, base SQLite, API, pages
templates/            pages HTML (Jinja)
static/style.css      mise en page (thème clair et sombre)
static/commun.js      fonctions communes
static/graphiques.js  courbes, barres et rose des vents en SVG
static/direct.js      page En direct
static/historique.js  page Historique
microbit/programme.ts programme MakeCode de la micro:bit (envoie la trame)
```
