"""Station météo SIN : réception USB, base SQLite, API JSON et site web (Raspberry Pi 4B).

Installation (Raspberry Pi) : sudo apt install python3-flask python3-serial
Lancement avec la micro:bit : python3 serveur.py /dev/ttyACM0
Lancement sans la micro:bit : python3 serveur.py --simulation   (fausses mesures, base meteo_demo.db)
Publication sur GitHub       : ajouter --publier (git doit pouvoir pousser sur le dépôt, voir README)

Trame attendue sur le port USB (une ligne toutes les 10 s) :
    METEO;vent;direction;pluie;temperature;humidite;pression;lumiere
    ex. METEO;7.2;225;1.12;18.4;63;1013;140
"""
import csv, io, math, os, random, sqlite3, sys, threading, time
import shutil, subprocess
from datetime import datetime, timedelta
from flask import Flask, Response, jsonify, request, send_from_directory

CHAMPS = ["vent", "direction", "pluie", "temperature", "humidite", "pression", "lumiere"]

# Périodes de l'historique : durée et taille des "paquets" de moyenne (en secondes).
# Sur 30 jours on fait des moyennes sur 2 h, sinon le graphique aurait 260 000 points.
PERIODES = {
    "1h":  (3600,        10),        # tous les relevés
    "24h": (86400,       300),       # moyenne toutes les 5 min
    "7j":  (7 * 86400,   1800),      # toutes les 30 min
    "30j": (30 * 86400,  7200),      # toutes les 2 h
}

sys.stdout.reconfigure(line_buffering=True)   # affiche les messages tout de suite
SIMULATION = "--simulation" in sys.argv
PUBLIER = "--publier" in sys.argv
DOSSIER = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.join(DOSSIER, "meteo_demo.db" if SIMULATION else "meteo.db")
SITE = os.path.join(DOSSIER, "docs")          # pages du site (les mêmes que sur GitHub Pages)

# Publication sur GitHub : le Pi envoie ses données sur la branche "donnees" du dépôt,
# et le site hébergé par GitHub Pages les lit. Le Pi n'a pas besoin d'être joignable depuis Internet.
DEPOT = "comete448/Station_m-t-o_sti2d"
BRANCHE_DONNEES = "donnees"
PUBLICATION_S = 60                             # toutes les minutes

app = Flask(__name__, static_folder=None)


# ---------------------------------------------------------------- base de données
def base():
    db = sqlite3.connect(BASE)
    db.row_factory = sqlite3.Row
    return db


def creer_base():
    db = base()
    db.execute("CREATE TABLE IF NOT EXISTS releves (date TEXT DEFAULT "
               "(datetime('now','localtime')), " + " REAL, ".join(CHAMPS) + " REAL)")
    db.execute("CREATE INDEX IF NOT EXISTS idx_date ON releves(date)")
    db.commit()
    db.close()


def enregistrer(valeurs, date=None):
    db = base()
    with db:
        if date is None:
            db.execute(f"INSERT INTO releves ({','.join(CHAMPS)}) VALUES (?,?,?,?,?,?,?)", valeurs)
        else:
            db.execute(f"INSERT INTO releves (date,{','.join(CHAMPS)}) VALUES (?,?,?,?,?,?,?,?)",
                       [date] + list(valeurs))
    db.close()


def debut(periode):
    """Date de début ('AAAA-MM-JJ HH:MM:SS') d'une période comme '24h'."""
    secondes = PERIODES[periode][0]
    return (datetime.now() - timedelta(seconds=secondes)).strftime("%Y-%m-%d %H:%M:%S")


def lire_periode():
    periode = request.args.get("periode", "1h")
    return periode if periode in PERIODES else "1h"


# ---------------------------------------------------------------- réception USB
def decoder(ligne):
    """Renvoie les 7 valeurs de la trame, ou None si elle est incorrecte."""
    parties = ligne.strip().split(";")
    if len(parties) != 8 or parties[0] != "METEO":
        return None
    try:
        return [float(v) for v in parties[1:]]
    except ValueError:
        return None


def lire_serie(port):
    import serial
    while True:
        try:
            with serial.Serial(port, 115200, timeout=15) as usb:
                print("micro:bit connectée sur", port)
                while True:
                    valeurs = decoder(usb.readline().decode(errors="ignore"))
                    if valeurs:
                        enregistrer(valeurs)
        except serial.SerialException:
            print("micro:bit introuvable sur", port, "- nouvel essai dans 5 s")
            time.sleep(5)


# ---------------------------------------------------------------- simulation
def mesure_simulee(t, pluie):
    """Fausses mesures réalistes à l'instant t (variation jour/nuit + bruit)."""
    heure = t.hour + t.minute / 60
    jour = math.sin((heure - 9) / 24 * 2 * math.pi)            # max vers 15 h
    soleil = max(0.0, math.sin((heure - 7) / 13 * math.pi))     # entre 7 h et 20 h
    if random.random() < 0.004:
        pluie += 0.2794                                         # une bascule du pluviomètre
    return [
        round(max(0, 8 + 6 * math.sin(t.timestamp() / 7000) + random.gauss(0, 2)), 1),
        random.choice([180, 202.5, 225, 225, 247.5, 270]),      # vent d'ouest dominant
        round(pluie, 2),
        round(9 + 6 * jour + random.gauss(0, 0.3), 1),
        round(min(100, max(20, 70 - 18 * jour + random.gauss(0, 2)))),
        round(1013 + 6 * math.sin(t.timestamp() / 200000) + random.gauss(0, 0.4)),
        round(min(255, 230 * soleil + random.uniform(0, 20))),
    ], pluie


def simuler():
    """Remplit 30 jours d'historique au premier lancement, puis un relevé toutes les 10 s."""
    db = base()
    vide = db.execute("SELECT COUNT(*) FROM releves").fetchone()[0] == 0
    db.close()
    pluie = 0.0
    if vide:
        print("Simulation : création de 30 jours d'historique…")
        t = datetime.now() - timedelta(days=30)
        db = base()
        with db:
            while t < datetime.now():
                valeurs, pluie = mesure_simulee(t, pluie)
                db.execute(f"INSERT INTO releves (date,{','.join(CHAMPS)}) VALUES (?,?,?,?,?,?,?,?)",
                           [t.strftime("%Y-%m-%d %H:%M:%S")] + valeurs)
                t += timedelta(minutes=2)
        db.close()
    while True:
        valeurs, pluie = mesure_simulee(datetime.now(), pluie)
        enregistrer(valeurs)
        time.sleep(10)


# ---------------------------------------------------------------- calculs
def pluie_tombee(valeurs):
    """Le pluviomètre envoie un cumul depuis le démarrage de la micro:bit.
    La pluie tombée = somme des augmentations (si le cumul retombe à 0, la carte a redémarré)."""
    total, precedente = 0.0, None
    for v in valeurs:
        if precedente is not None:
            total += v - precedente if v >= precedente else v
        precedente = v
    return round(total, 2)


# ---------------------------------------------------------------- API JSON
@app.get("/api/actuel")
def api_actuel():
    """Dernier relevé."""
    db = base()
    ligne = db.execute("SELECT * FROM releves ORDER BY date DESC LIMIT 1").fetchone()
    db.close()
    if not ligne:
        return jsonify({})
    return jsonify(dict(ligne) | {"simulation": SIMULATION})


@app.get("/api/historique")
def api_historique():
    """Relevés moyennés par paquets. ?periode=1h|24h|7j|30j"""
    periode = lire_periode()
    paquet = PERIODES[periode][1]
    moyennes = ", ".join(f"ROUND(AVG({c}), 2) AS {c}" for c in CHAMPS if c not in ("direction", "pluie"))
    db = base()
    lignes = db.execute(f"""
        SELECT MIN(date) AS date, {moyennes}, MAX(pluie) AS pluie, COUNT(*) AS nb
        FROM releves WHERE date >= ?
        GROUP BY CAST(strftime('%s', date) AS INTEGER) / ?
        ORDER BY date""", (debut(periode), paquet)).fetchall()
    db.close()
    lignes = [dict(l) for l in lignes]
    # pluie : on remplace le cumul par la quantité tombée pendant chaque paquet
    precedente = None
    for l in lignes:
        cumul = l["pluie"]
        l["pluie"] = 0 if precedente is None else round(cumul - precedente if cumul >= precedente else cumul, 2)
        precedente = cumul
    return jsonify({"periode": periode, "pas_secondes": paquet, "releves": lignes})


@app.get("/api/stats")
def api_stats():
    """Minimum, moyenne et maximum de chaque grandeur, pluie totale, rose des vents."""
    periode = lire_periode()
    champs = [c for c in CHAMPS if c not in ("direction", "pluie")]
    selection = ", ".join(f"MIN({c}), ROUND(AVG({c}), 1), MAX({c})" for c in champs)
    db = base()
    ligne = db.execute(f"SELECT COUNT(*), {selection} FROM releves WHERE date >= ?", (debut(periode),)).fetchone()
    pluies = [r[0] for r in db.execute("SELECT pluie FROM releves WHERE date >= ? ORDER BY date", (debut(periode),))]
    rose = db.execute("SELECT direction, COUNT(*) FROM releves WHERE date >= ? GROUP BY direction",
                      (debut(periode),)).fetchall()
    db.close()
    stats = {c: {"min": ligne[1 + 3 * i], "moy": ligne[2 + 3 * i], "max": ligne[3 + 3 * i]}
             for i, c in enumerate(champs)}
    return jsonify({
        "periode": periode,
        "nb_releves": ligne[0],
        "stats": stats,
        "pluie_totale": pluie_tombee(pluies),
        "rose_des_vents": {str(d): n for d, n in rose if d is not None},
    })


@app.get("/api/export.csv")
def api_export():
    """Tous les relevés de la période au format CSV (ouvrable dans un tableur)."""
    periode = lire_periode()
    db = base()
    lignes = db.execute(f"SELECT date,{','.join(CHAMPS)} FROM releves WHERE date >= ? ORDER BY date",
                        (debut(periode),)).fetchall()
    db.close()
    sortie = io.StringIO()
    ecrivain = csv.writer(sortie, delimiter=";")
    ecrivain.writerow(["date"] + CHAMPS)
    ecrivain.writerows(lignes)
    return Response(sortie.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": f"attachment; filename=meteo_{periode}.csv"})


@app.after_request
def autoriser_appli(reponse):
    # permet à l'application mobile (ou une autre page) de lire l'API
    reponse.headers["Access-Control-Allow-Origin"] = "*"
    return reponse


# ---------------------------------------------------------------- pages
# Les pages sont des fichiers HTML ordinaires dans docs/ : les mêmes servent ici et sur GitHub Pages.
@app.get("/")
def accueil():
    return send_from_directory(SITE, "index.html")


@app.get("/<path:fichier>")
def fichier_du_site(fichier):
    return send_from_directory(SITE, fichier)


# ---------------------------------------------------------------- publication sur GitHub
def fichiers_a_publier():
    """Les réponses de l'API, enregistrées comme fichiers JSON (actuel.json, historique_24h.json…)."""
    fichiers = {}
    with app.test_client() as client:
        fichiers["actuel.json"] = client.get("/api/actuel").get_data(as_text=True)
        for periode in PERIODES:
            fichiers[f"historique_{periode}.json"] = client.get(f"/api/historique?periode={periode}").get_data(as_text=True)
            fichiers[f"stats_{periode}.json"] = client.get(f"/api/stats?periode={periode}").get_data(as_text=True)
    return fichiers


def git(*arguments, dossier):
    """Lance une commande git dans `dossier` (renvoie la sortie, lève une erreur si git échoue)."""
    commande = ["git", "-c", "safe.directory=*", "-c", "user.name=Station meteo SIN",
                "-c", "user.email=station@meteo.local", *arguments]
    return subprocess.run(commande, cwd=dossier, check=True, capture_output=True, text=True).stdout


# Fichiers "en direct" des dernières minutes : { numéro de minute : { nom : contenu } }.
# GitHub garde 5 min en cache un fichier déjà demandé. Un fichier au nom NOUVEAU, lui, est servi tout de suite.
# On publie donc chaque minute le dernier relevé dans direct/<minute>/ (minute = secondes depuis 1970 // 60) :
# l'appli et le site calculent le numéro de la minute et lisent toujours un fichier neuf.
MINUTES_GARDEES = 5
recents = {}


def publier():
    """Écrit les fichiers JSON dans le dossier .publication et les envoie sur la branche 'donnees'.
    À chaque fois on repart d'un dépôt neuf avec un seul commit, puis on écrase la branche (push -f) :
    la branche ne garde que la dernière version et le dépôt ne grossit pas."""
    fichiers = fichiers_a_publier()
    minute = int(time.time() // 60)
    recents[minute] = {nom: fichiers[nom] for nom in ("actuel.json", "historique_1h.json")}
    for ancienne in [m for m in recents if m <= minute - MINUTES_GARDEES]:
        del recents[ancienne]
    for m, contenus in recents.items():
        for nom, contenu in contenus.items():
            fichiers[f"direct/{m}/{nom}"] = contenu

    dossier = os.path.join(DOSSIER, ".publication")
    # git met ses fichiers en lecture seule : on enlève cette protection avant de supprimer (Windows)
    if os.path.exists(dossier):
        shutil.rmtree(dossier, onerror=lambda fonction, chemin, _: (os.chmod(chemin, 0o700), fonction(chemin)))
    os.makedirs(dossier)
    for nom, contenu in fichiers.items():
        os.makedirs(os.path.dirname(os.path.join(dossier, nom)), exist_ok=True)
        with open(os.path.join(dossier, nom), "w", encoding="utf-8") as f:
            f.write(contenu)
    git("init", "-q", "-b", BRANCHE_DONNEES, dossier=dossier)
    git("add", "-A", dossier=dossier)
    git("commit", "-q", "-m", "Relevés du " + datetime.now().strftime("%d/%m/%Y %H:%M"), dossier=dossier)
    git("push", "-q", "-f", f"https://github.com/{DEPOT}.git", f"{BRANCHE_DONNEES}:{BRANCHE_DONNEES}", dossier=dossier)


def boucle_publication():
    time.sleep(15)   # laisse arriver le premier relevé
    while True:
        # on publie à hh:mm:02 : l'appli et le site lisent le fichier de la minute à partir de hh:mm:15
        time.sleep(PUBLICATION_S - time.time() % PUBLICATION_S + 2)
        try:
            publier()
            print(datetime.now().strftime("%H:%M:%S"), "données publiées sur GitHub")
        except subprocess.CalledProcessError as erreur:
            print("Publication impossible :", erreur.stderr.strip()[:300])
        except OSError as erreur:
            print("Publication impossible (git est-il installé ?) :", erreur)


if __name__ == "__main__":
    creer_base()
    if PUBLIER:
        threading.Thread(target=boucle_publication, daemon=True).start()
    if SIMULATION:
        threading.Thread(target=simuler, daemon=True).start()
    else:
        ports = [a for a in sys.argv[1:] if not a.startswith("--")]
        threading.Thread(target=lire_serie, args=(ports[0] if ports else "/dev/ttyACM0",), daemon=True).start()
    app.run(host="0.0.0.0", port=5000)
