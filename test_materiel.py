"""Station météo SIN : banc de test du matériel (micro:bit V2 + weather:bit + capteurs).

Affiche les trames de la micro:bit en direct, signale celles qui sont fausses et aide à étalonner.
À lancer sur le Raspberry Pi À LA PLACE de serveur.py (un seul programme peut ouvrir le port USB).

    python3 test_materiel.py                  port /dev/ttyACM0
    python3 test_materiel.py /dev/ttyACM1     autre port
    python3 test_materiel.py fichier.txt      relit des trames enregistrées (test sans micro:bit)

Pendant le test :
    - bouton A de la micro:bit : affiche la valeur brute de la girouette et la direction trouvée
      (tourner la girouette sur chacune des 16 positions et appuyer sur A à chaque fois) ;
    - Ctrl+C : arrête et affiche le bilan (et le tableau d'étalonnage de la girouette).
"""
import sys, time

PERIODE_S = 10                      # doit être égal à PERIODE_S du programme micro:bit
MM_PAR_IMPULSION = 0.2794           # pluviomètre
KMH_PAR_HZ = 2.4                    # anémomètre
R_RAPPEL = 10000                    # mêmes valeurs que le programme micro:bit
R_GIROUETTE = [33000, 6570, 8200, 891, 1000, 688, 2200, 1410,
               3900, 3140, 16000, 14120, 120000, 42120, 64900, 21880]
NOMS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
        "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"]

# Valeurs possibles de chaque champ : (nom, unité, minimum, maximum)
CHAMPS = [("vent", "km/h", 0, 150), ("direction", "°", 0, 337.5), ("pluie", "mm", 0, 1000),
          ("temperature", "°C", -20, 50), ("humidite", "%", 0, 100),
          ("pression", "hPa", 900, 1060), ("lumiere", "", 0, 255)]

sys.stdout.reconfigure(line_buffering=True, encoding="utf-8")


def theorie(i, r_rappel=R_RAPPEL):
    """Valeur analogique (0-1023) attendue pour la position i de la girouette."""
    return 1023 * R_GIROUETTE[i] / (R_GIROUETTE[i] + r_rappel)


def position_proche(brut, r_rappel=R_RAPPEL):
    """Indice de la position dont la valeur théorique est la plus proche, et l'écart."""
    i = min(range(16), key=lambda k: abs(brut - theorie(k, r_rappel)))
    return i, abs(brut - theorie(i, r_rappel))


class Bilan:
    def __init__(self):
        self.ok = self.fausses = self.autres = 0
        self.derniere_heure = None
        self.trous = []                     # durées anormales entre deux trames
        self.derniere_pluie = None
        self.girouette = []                 # valeurs brutes relevées avec le bouton A

    # ------------------------------------------------------------ trames METEO
    def trame(self, ligne, maintenant):
        alertes = []
        # Délai depuis la trame précédente (normalement PERIODE_S)
        if self.derniere_heure is not None:
            ecart = maintenant - self.derniere_heure
            if not PERIODE_S * 0.7 <= ecart <= PERIODE_S * 1.5:
                self.trous.append(ecart)
                alertes.append(f"{ecart:.1f} s depuis la trame précédente (attendu {PERIODE_S} s)")
        self.derniere_heure = maintenant

        parties = ligne.split(";")
        if len(parties) != 8:
            return self.erreur(ligne, f"{len(parties) - 1} valeurs au lieu de 7")
        try:
            valeurs = [float(v) for v in parties[1:]]
        except ValueError:
            return self.erreur(ligne, "une valeur n'est pas un nombre")

        for (nom, unite, mini, maxi), v in zip(CHAMPS, valeurs):
            if not mini <= v <= maxi:
                alertes.append(f"{nom} = {v} {unite} hors de [{mini} ; {maxi}]")
        vent, direction, pluie = valeurs[0], valeurs[1], valeurs[2]
        if direction % 22.5:
            alertes.append(f"direction {direction}° n'est pas un multiple de 22,5°")


        # Pluie : cumul depuis le démarrage de la micro:bit, ne doit jamais baisser
        impulsions = round(pluie / MM_PAR_IMPULSION)
        info_pluie = f"{impulsions} imp."
        if self.derniere_pluie is not None:
            nouvelles = impulsions - round(self.derniere_pluie / MM_PAR_IMPULSION)
            if nouvelles < 0:
                alertes.append("le cumul de pluie a baissé (micro:bit redémarrée ?)")
            elif nouvelles == 1:
                info_pluie += " (+1 basculement)"
            elif nouvelles > 1:
                info_pluie += f" (+{nouvelles} : si un seul basculement, c'est un REBOND)"
        self.derniere_pluie = pluie

        heure = time.strftime("%H:%M:%S")
        tours = vent / KMH_PAR_HZ * PERIODE_S
        print(f"{heure}  vent {vent:5.1f} km/h ({tours:.0f} imp./{PERIODE_S} s)  "
              f"dir {direction:5.1f}° {NOMS[int(direction // 22.5) % 16]:<3}  "
              f"pluie {pluie:6.2f} mm {info_pluie}")
        print(f"          T {valeurs[3]:5.1f} °C   H {valeurs[4]:3.0f} %   "
              f"P {valeurs[5]:4.0f} hPa   lum {valeurs[6]:3.0f}")
        for a in alertes:
            print("   !!", a)
        if alertes:
            self.fausses += 1
        else:
            self.ok += 1

    def erreur(self, ligne, raison):
        self.fausses += 1
        print(f"   !! trame fausse ({raison}) : {ligne!r}")

    # ------------------------------------------------------------ bouton A
    def brut_girouette(self, texte):
        try:
            brut = float(texte)
        except ValueError:
            return self.erreur(texte, "valeur de girouette illisible")
        i, ecart = position_proche(brut)
        self.girouette.append(brut)
        doute = "   <- écart important, vérifier R_RAPPEL ou le câblage" if ecart > 15 else ""
        print(f"   girouette : brut {brut:.0f}  ->  {NOMS[i]} ({i * 22.5}°), "
              f"théorie {theorie(i):.0f}, écart {ecart:.0f}{doute}")

    # ------------------------------------------------------------ fin du test
    def afficher(self):
        print("\n================ BILAN ================")
        print(f"Trames correctes : {self.ok}   trames avec alerte : {self.fausses}   "
              f"autres lignes : {self.autres}")
        if self.trous:
            print(f"Délais anormaux entre trames : {len(self.trous)} "
                  f"(plus long : {max(self.trous):.0f} s)")
        if self.girouette:
            r = self.meilleur_rappel()
            print(f"\nGirouette : {len(self.girouette)} appuis sur A, rangés avec R_RAPPEL = {r} ohms")
            print("Pos.  Dir.   théorie   mesures")
            par_position = {}
            for m in self.girouette:
                par_position.setdefault(position_proche(m, r)[0], []).append(m)
            for i in range(16):
                mesures = " ".join(f"{m:.0f}" for m in par_position.get(i, [])) or "-"
                print(f"{i:>3}   {NOMS[i]:<4}  {theorie(i, r):6.0f}    {mesures}")
            print(f"{len(par_position)}/16 positions vues. Chaque direction doit avoir ses mesures "
                  "sur sa ligne et aucune ligne ne doit en avoir deux différentes.")
            if len(par_position) == 16:
                valeurs = [round(sum(par_position[i]) / len(par_position[i])) for i in range(16)]
                print("\nLigne à coller dans programme.ts (girouette étalonnée sur les vraies mesures) :")
                print("const MESURES_GIROUETTE: number[] = [" + ", ".join(map(str, valeurs)) + "]")
            if r != R_RAPPEL:
                print(f"\n-> La résistance de rappel réelle semble être {r} ohms (programme : {R_RAPPEL}).")
                print(f"   Mettre R_RAPPEL = {r} dans le programme micro:bit ET dans ce script,"
                      " puis refaire le relevé.")

    def meilleur_rappel(self):
        """Résistance de rappel pour laquelle les mesures tombent au plus près des valeurs théoriques.
        Il faut au moins 6 positions différentes ; sinon on garde R_RAPPEL."""
        if len(set(round(m / 20) for m in self.girouette)) < 6:
            return R_RAPPEL
        def ecart_total(r):
            return sum(position_proche(m, r)[1] for m in self.girouette)
        meilleure = min(range(1000, 47001, 100), key=ecart_total)
        # on ne change que si c'est nettement mieux qu'avec la valeur actuelle
        if ecart_total(meilleure) < 0.7 * ecart_total(R_RAPPEL):
            return meilleure
        return R_RAPPEL


def lignes_depuis(source):
    """Renvoie les lignes reçues (port série ou fichier texte)."""
    if not source.startswith("/dev/") and not source.upper().startswith("COM"):
        with open(source, encoding="utf-8", errors="ignore") as f:
            for ligne in f:
                yield ligne
        return
    import serial
    while True:
        try:
            with serial.Serial(source, 115200, timeout=PERIODE_S * 2) as usb:
                print("micro:bit connectée sur", source, "- en attente des trames...")
                while True:
                    octets = usb.readline()
                    if not octets:
                        print(f"   !! rien reçu depuis {PERIODE_S * 2} s")
                        continue
                    yield octets.decode(errors="ignore")
        except serial.SerialException as e:
            print(f"Port {source} indisponible ({e}).")
            print("   serveur.py tourne-t-il encore ? La micro:bit est-elle branchée ? "
                  "Nouvel essai dans 5 s")
            time.sleep(5)


def main():
    arguments = [a for a in sys.argv[1:] if not a.startswith("--")]
    source = arguments[0] if arguments else "/dev/ttyACM0"
    hors_ligne = not source.startswith("/dev/") and not source.upper().startswith("COM")
    bilan = Bilan()
    debut = time.time()
    n = 0
    try:
        for ligne in lignes_depuis(source):
            ligne = ligne.strip()
            if not ligne:
                continue
            # en relecture de fichier, on fait comme si les trames arrivaient toutes les 10 s
            maintenant = debut + n * PERIODE_S if hors_ligne else time.time()
            if ligne.startswith("METEO"):
                bilan.trame(ligne, maintenant)
                n += 1
            elif ligne.startswith("girouette:"):
                bilan.brut_girouette(ligne.split(":", 1)[1])
            else:
                bilan.autres += 1
                print("   (autre ligne)", ligne)
    except KeyboardInterrupt:
        pass
    bilan.afficher()


if __name__ == "__main__":
    main()
