// ============================================================================
// D'OÙ VIENNENT LES MESURES
//   - SOURCE_INTERNET  : fichiers JSON publiés par le Raspberry Pi sur GitHub (toutes les minutes)
//   - SOURCE_BLUETOOTH : trames envoyées directement par la micro:bit (toutes les 10 s)
// Les deux fournissent lire("actuel") et lire("historique", periode) avec le même format que l'API du Pi.
// ============================================================================

const CHAMPS = ["vent", "direction", "pluie", "temperature", "humidite", "pression", "lumiere"];

const GRANDEURS = {
  temperature: { nom: "Température", unite: "°C", decimales: 1 },
  humidite:    { nom: "Humidité",    unite: "%",   decimales: 0 },
  pression:    { nom: "Pression",    unite: "hPa", decimales: 0 },
  vent:        { nom: "Vent",        unite: "km/h", decimales: 1 },
  lumiere:     { nom: "Luminosité",  unite: "/255", decimales: 0 },
  pluie:       { nom: "Pluie",       unite: "mm",  decimales: 1 },
};

const POINTS_CARDINAUX = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
  "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"];

function pointCardinal(degres) {
  return POINTS_CARDINAUX[Math.round(degres / 22.5) % 16];
}

function formater(valeur, decimales) {
  if (valeur === null || valeur === undefined || isNaN(valeur)) return "–";
  return Number(valeur).toLocaleString("fr-FR", { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}

// "2026-12-15 14:32:10" (heure locale) <-> Date
function lireDate(texte) { return new Date(texte.replace(" ", "T")); }
function ecrireDate(date) {
  const d = n => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${d(date.getMonth() + 1)}-${d(date.getDate())} ${d(date.getHours())}:${d(date.getMinutes())}:${d(date.getSeconds())}`;
}

async function lireJSON(adresse, cache = "no-store") {
  const reponse = await fetch(adresse, { cache });
  if (!reponse.ok) throw new Error("Erreur " + reponse.status);
  return reponse.json();
}


// ---------------------------------------------------------------- Internet (GitHub)
// GitHub garde 5 min en cache un fichier déjà demandé, mais sert tout de suite un fichier au nom NOUVEAU.
// Le Pi publie donc chaque minute, à hh:mm:02, le dernier relevé dans direct/<minute>/
// (minute = secondes depuis 1970 divisé par 60). On lit le fichier de la minute en cours à partir
// de hh:mm:15, ou celui d'une minute précédente s'il manque. Aucune demande à l'API de GitHub :
// pas de limite, même si toute la classe regarde en même temps depuis le même réseau.
const DONNEES = "https://raw.githubusercontent.com/comete448/Station_m-t-o_sti2d/donnees/";

async function lireDirectGitHub(fichier) {
  const minute = Math.floor((Date.now() / 1000 - 15) / 60);
  for (let m = minute; m > minute - 4; m--) {
    try {
      return await lireJSON(`${DONNEES}direct/${m}/${fichier}`, "default");   // ne change jamais : cache permis
    } catch (e) { /* pas (encore) publié : minute précédente */ }
  }
  return lireJSON(DONNEES + fichier, "default");   // secours : jusqu'à 5 min de retard
}

// "actuel" et "historique 1h" : fichiers de la minute ; le reste change lentement (jusqu'à 5 min de retard)
function lireGitHub(type, periode) {
  const fichier = `${type}${periode ? "_" + periode : ""}.json`;
  return type === "actuel" || (type === "historique" && periode === "1h")
    ? lireDirectGitHub(fichier)
    : lireJSON(DONNEES + fichier, "default");
}

const SOURCE_INTERNET = {
  nom: "internet",
  etiquette: "Internet",
  intervalleMs: 10000,
  retardMaxS: 5 * 60,
  avecPeriodes: true,
  lire: lireGitHub,
};


// ---------------------------------------------------------------- Bluetooth (micro:bit)
// Service UART Bluetooth de la micro:bit (bluetooth.startUartService() dans MakeCode).
// La micro:bit envoie sur la caractéristique TX ; une trame peut arriver en plusieurs morceaux de 20 octets.
const UART_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const UART_TX = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
const MEMOIRE_BT = "meteo-sin-bluetooth";      // relevés reçus, gardés sur le téléphone
const MAX_RELEVES_BT = 8640;                   // 24 h à raison d'un relevé toutes les 10 s

// Dans l'APK (Capacitor), le Bluetooth du navigateur n'existe pas : on passe par le module Android natif
// @capacitor-community/bluetooth-le. Dans Chrome, on utilise le Bluetooth web. Même fonctionnement pour le reste.
const NATIF = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const BLE = NATIF ? window.Capacitor.Plugins.BluetoothLe : null;

// le module natif donne les octets reçus en texte hexadécimal ("4d 45 54…") : on les reconvertit
function hexVersOctets(valeur) {
  if (typeof valeur !== "string") return new Uint8Array(valeur.buffer || valeur);
  const chiffres = valeur.replace(/[^0-9a-f]/gi, "");
  const octets = new Uint8Array(chiffres.length / 2);
  for (let i = 0; i < octets.length; i++) octets[i] = parseInt(chiffres.substr(2 * i, 2), 16);
  return octets;
}

const Bluetooth = {
  disponible: NATIF || "bluetooth" in navigator,
  appareil: null,                              // { name, id } de la micro:bit choisie
  connecte: false,
  tampon: "",
  releves: JSON.parse(localStorage.getItem(MEMOIRE_BT) || "[]"),
  surChangement: () => {},                     // appelé à chaque relevé et à chaque (dé)connexion
  gatt: null,                                  // Bluetooth web : appareil du navigateur

  perdu() {
    this.connecte = false;
    this.surChangement();
  },

  async connecter() {
    if (NATIF) {
      await BLE.initialize({ androidNeverForLocation: true });
      const appareil = await BLE.requestDevice({ namePrefix: "BBC micro:bit", optionalServices: [UART_SERVICE] });
      this.appareil = { id: appareil.deviceId, name: appareil.name };
      await BLE.addListener(`disconnected|${appareil.deviceId}`, () => this.perdu());
      await BLE.addListener(`notification|${appareil.deviceId}|${UART_SERVICE}|${UART_TX}`,
        resultat => this.recevoir(hexVersOctets(resultat.value)));
    } else {
      this.gatt = await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: "BBC micro:bit" }],
        optionalServices: [UART_SERVICE],
      });
      this.appareil = { id: this.gatt.id, name: this.gatt.name };
      this.gatt.addEventListener("gattserverdisconnected", () => this.perdu());
    }
    await this.ouvrir();
  },

  async ouvrir() {
    if (NATIF) {
      await BLE.connect({ deviceId: this.appareil.id, timeout: 15000 });
      await BLE.startNotifications({ deviceId: this.appareil.id, service: UART_SERVICE, characteristic: UART_TX });
    } else {
      const serveur = await this.gatt.gatt.connect();
      const service = await serveur.getPrimaryService(UART_SERVICE);
      const tx = await service.getCharacteristic(UART_TX);
      tx.addEventListener("characteristicvaluechanged", e => this.recevoir(e.target.value));
      await tx.startNotifications();
    }
    this.connecte = true;
    this.tampon = "";
    this.surChangement();
  },

  async reconnecter() {
    if (this.appareil && !this.connecte) await this.ouvrir();
  },

  async deconnecter() {
    if (this.connecte) {
      if (NATIF) await BLE.disconnect({ deviceId: this.appareil.id }).catch(() => {});
      else this.gatt.gatt.disconnect();
    }
    this.appareil = null;
    this.gatt = null;
    this.connecte = false;
    this.surChangement();
  },

  recevoir(donnees) {
    this.tampon += new TextDecoder().decode(donnees);
    const lignes = this.tampon.split("\n");
    this.tampon = lignes.pop();                // morceau de trame pas encore complet
    for (const ligne of lignes) {
      const releve = decoderTrame(ligne);
      if (!releve) continue;
      this.releves.push(releve);
      if (this.releves.length > MAX_RELEVES_BT) this.releves.shift();
      localStorage.setItem(MEMOIRE_BT, JSON.stringify(this.releves));
      this.surChangement();
    }
  },

  effacer() {
    this.releves = [];
    localStorage.removeItem(MEMOIRE_BT);
    this.surChangement();
  },
};

// "METEO;7.2;225;1.12;18.4;63;1013;140" -> { date, vent, direction, … } ou null si la trame est incorrecte
function decoderTrame(ligne) {
  const parties = ligne.trim().split(";");
  if (parties.length !== 8 || parties[0] !== "METEO") return null;
  const valeurs = parties.slice(1).map(Number);
  if (valeurs.some(isNaN)) return null;
  const releve = { date: ecrireDate(new Date()) };
  CHAMPS.forEach((champ, i) => { releve[champ] = valeurs[i]; });
  return releve;
}

const SOURCE_BLUETOOTH = {
  nom: "bluetooth",
  etiquette: "Bluetooth",
  intervalleMs: 10000,
  retardMaxS: 60,
  avecPeriodes: false,
  async lire(type) {
    const releves = Bluetooth.releves;
    if (type === "actuel") return releves.length ? { ...releves[releves.length - 1] } : {};
    // même format que l'historique de l'API : pour la pluie, la quantité tombée depuis le relevé précédent
    // (le cumul de la micro:bit repart de 0 quand elle redémarre)
    return {
      releves: releves.map((r, i) => {
        const avant = i ? releves[i - 1].pluie : r.pluie;
        return { ...r, pluie: r.pluie >= avant ? +(r.pluie - avant).toFixed(2) : r.pluie };
      }),
    };
  },
};
