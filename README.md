# Station météo SIN — site web

Site web de la station météo connectée (Bac STI2D SIN 2026–2027, Lycée Charles Poncet).

**Site en ligne : https://comete448.github.io/Station_m-t-o_sti2d/**

## Comment ça marche

```
Capteurs ─► micro:bit V2 + weather:bit ─USB─► Raspberry Pi 4B ─────► réseau du lycée : http://ADRESSE-DU-PI:5000 (temps réel)
                                              (serveur.py + SQLite)
                                                     │ toutes les minutes
                                                     ▼
                                     GitHub, branche « donnees » (fichiers JSON)
                                                     │
                                                     ▼
                                     GitHub Pages : le site lit ces fichiers (accessible partout)
```

1. La micro:bit envoie une trame toutes les 10 s par USB au Pi.
2. `serveur.py` l'enregistre dans une base SQLite.
3. Le Pi sert le site et l'API en temps réel sur son réseau (port 5000).
4. Toutes les minutes, le Pi **publie** ses données (dernier relevé, historiques, statistiques) sur la branche `donnees` de ce dépôt.
   C'est le Pi qui envoie vers GitHub : il n'a pas besoin d'être joignable depuis Internet.
5. Le site hébergé par **GitHub Pages** (dossier `docs/`) lit ces fichiers. Les données y ont 1 à 2 minutes de retard.

Les pages de `docs/` sont les mêmes sur le Pi et sur GitHub : elles détectent toutes seules d'où lire les données.

## Pages

| Page | Contenu |
|---|---|
| En direct | Dernier relevé, boussole du vent, tendance sur 30 min, courbes de la dernière heure |
| Historique | Min / moyenne / max, graphiques et rose des vents sur 1 h, 24 h, 7 jours ou 30 jours, export CSV (sur le Pi seulement) |
| Le projet | Présentation du projet, de l'équipe et des données |

## Installation sur le Raspberry Pi

```bash
sudo apt install python3-flask python3-serial
git clone https://github.com/comete448/Station_m-t-o_sti2d.git
cd Station_m-t-o_sti2d
python3 serveur.py /dev/ttyACM0 --publier
```

### Jeton GitHub (pour `--publier`)

Le Pi a besoin d'une autorisation pour écrire dans le dépôt :

1. Sur GitHub : **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. *Repository access* : **Only select repositories** → `Station_m-t-o_sti2d`.
3. *Permissions* → *Repository permissions* → **Contents : Read and write**.
4. Copier le jeton dans un fichier `jeton_github.txt` à côté de `serveur.py`, sur le Pi.

Ce fichier est exclu par `.gitignore` : **ne jamais le publier** ni l'envoyer à quelqu'un.

### Activer GitHub Pages (une seule fois)

Sur la page du dépôt : **Settings → Pages → Branch : `main`, dossier `/docs` → Save**.
Le dépôt doit être public.

## Tester sans la micro:bit

```bash
python serveur.py --simulation
```

Génère des mesures fictives (et 30 jours d'historique au premier lancement) dans `meteo_demo.db`, sans toucher à `meteo.db`.
Ajouter `--publier` pour envoyer ces mesures fictives sur GitHub : le site affiche alors un bandeau « Mode simulation ».
Sur Windows : `pip install flask` d'abord.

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

## Données pour l'application mobile

| Sur le réseau du Pi (temps réel) | Partout (publié toutes les minutes) | Contenu |
|---|---|---|
| `/api/actuel` | `actuel.json` | le dernier relevé |
| `/api/historique?periode=24h` | `historique_24h.json` | relevés moyennés (`1h`, `24h`, `7j`, `30j`) ; `pluie` = mm tombés dans chaque intervalle |
| `/api/stats?periode=24h` | `stats_24h.json` | min / moy / max, pluie totale, rose des vents |
| `/api/export.csv?periode=7j` | — | tous les relevés en CSV (séparateur `;`) |

Fichiers publiés : `https://raw.githubusercontent.com/comete448/Station_m-t-o_sti2d/donnees/actuel.json` (etc.).

## Fichiers

```
serveur.py            réception USB, base SQLite, API, publication sur GitHub
docs/                 le site (servi par le Pi et par GitHub Pages)
  index.html          page En direct
  historique.html     page Historique
  projet.html         page Le projet
  style.css           mise en page (thème clair et sombre)
  commun.js           fonctions communes, choix de la source des données
  graphiques.js       courbes, barres et rose des vents en SVG
  direct.js           page En direct
  historique.js       page Historique
microbit/programme.ts programme MakeCode de la micro:bit (envoie la trame)
```
