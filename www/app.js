// Station météo SIN — logique de l'application

const $ = id => document.getElementById(id);
let source = localStorage.getItem("meteo-sin-source") === "bluetooth" ? SOURCE_BLUETOOTH : SOURCE_INTERNET;
let vue = "direct";
let periode = "24h";
let dateReleve = null;      // date du relevé affiché (pour « il y a … »)
let angleFleche = 0;

const BEAUFORT = [[1, "Calme"], [6, "Très légère brise"], [12, "Légère brise"], [20, "Petite brise"],
  [29, "Jolie brise"], [39, "Bonne brise"], [50, "Vent frais"], [62, "Grand frais"],
  [75, "Coup de vent"], [89, "Fort coup de vent"], [103, "Tempête"], [118, "Violente tempête"], [Infinity, "Ouragan"]];

// ---------------------------------------------------------------- navigation
function changerVue(nouvelle) {
  vue = nouvelle;
  for (const nom of ["direct", "historique", "reglages"]) $("vue-" + nom).hidden = nom !== vue;
  document.querySelectorAll(".onglets button").forEach(b => b.classList.toggle("actif", b.dataset.vue === vue));
  window.scrollTo(0, 0);
  actualiser();
}
document.querySelectorAll(".onglets button").forEach(b => b.addEventListener("click", () => changerVue(b.dataset.vue)));
$("pastille-source").addEventListener("click", () => changerVue("reglages"));

function changerSource(nouvelle) {
  source = nouvelle;
  localStorage.setItem("meteo-sin-source", source.nom);
  dateReleve = null;
  $("bandeau-simulation").hidden = true;
  afficherReglages();
  actualiser();
}

// ---------------------------------------------------------------- état (barre du haut)
function afficherEtat(classe, texte) {
  $("age").className = "age " + classe;
  $("age").textContent = texte;
}

function afficherAge() {
  if (source === SOURCE_BLUETOOTH && !Bluetooth.connecte && !dateReleve) {
    afficherEtat("erreur", "Bluetooth non connecté");
    return;
  }
  if (!dateReleve) return;
  const s = Math.max(0, Math.round((Date.now() - dateReleve) / 1000));
  const age = s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s`
    : s < 86400 ? `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min` : `${Math.floor(s / 86400)} j`;
  const deconnecte = source === SOURCE_BLUETOOTH && !Bluetooth.connecte;
  if (deconnecte) afficherEtat("erreur", `Bluetooth coupé · dernier relevé il y a ${age}`);
  else if (s > source.retardMaxS) afficherEtat("vieux", `Station muette · dernier relevé il y a ${age}`);
  else afficherEtat("ok", `Relevé de ${dateReleve.toLocaleTimeString("fr-FR")} · il y a ${age}`);
}

// ---------------------------------------------------------------- en direct
function tendance(cle, releves, actuel) {
  const el = $("t-" + cle);
  if (!el) return;
  // relevé d'il y a environ 30 min
  const cible = lireDate(actuel.date) - 30 * 60000;
  const ancien = releves.find(r => lireDate(r.date) >= cible);
  if (!ancien || releves.length < 10) { el.textContent = ""; return; }
  const diff = actuel[cle] - ancien[cle];
  const g = GRANDEURS[cle];
  const seuil = cle === "temperature" ? 0.2 : cle === "pression" ? 0.5 : 2;
  if (cle === "pluie") el.textContent = diff > 0 ? `+${formater(diff, 1)} mm en 30 min` : "Sec depuis 30 min";
  else if (Math.abs(diff) < seuil) el.textContent = "→ stable";
  else el.textContent = `${diff > 0 ? "↗ +" : "↘ "}${formater(diff, g.decimales)} ${g.unite} en 30 min`;
}

async function afficherDirect() {
  let actuel, historique;
  try {
    [actuel, historique] = await Promise.all([source.lire("actuel"), source.lire("historique", "1h")]);
  } catch (e) {
    dateReleve = null;
    afficherEtat("erreur", navigator.onLine ? "Aucune donnée publiée pour l'instant" : "Pas de connexion Internet");
    return;
  }
  if (!actuel.date) {
    dateReleve = null;
    if (source === SOURCE_BLUETOOTH) afficherEtat(Bluetooth.connecte ? "" : "erreur",
      Bluetooth.connecte ? "Connecté · en attente de la première trame" : "Bluetooth non connecté");
    else afficherEtat("", "En attente du premier relevé");
    $("note-direct").textContent = source === SOURCE_BLUETOOTH && !Bluetooth.connecte
      ? "Va dans Réglages pour te connecter à la micro:bit." : "";
    return;
  }
  $("bandeau-simulation").hidden = !actuel.simulation;
  dateReleve = lireDate(actuel.date);
  afficherAge();

  for (const [cle, g] of Object.entries(GRANDEURS)) $("v-" + cle).textContent = formater(actuel[cle], g.decimales);
  $("v-direction").textContent = `${pointCardinal(actuel.direction)} (${formater(actuel.direction, 0)}°)`;
  const force = BEAUFORT.findIndex(([max]) => actuel.vent < max);
  $("beaufort").textContent = `Force ${force} · ${BEAUFORT[force][1]}`;
  angleFleche += ((actuel.direction - angleFleche) % 360 + 540) % 360 - 180;   // chemin le plus court
  $("fleche").style.transform = `rotate(${angleFleche + 180}deg)`;            // vers où va le vent

  // dernière heure seulement (en Bluetooth, l'historique peut être plus long)
  const limite = dateReleve - 3600000;
  const releves = historique.releves.filter(r => lireDate(r.date) >= limite);
  let cumul = 0;
  const avecCumul = releves.map(r => ({ ...r, pluie: (cumul += r.pluie) }));
  for (const cle of ["temperature", "humidite", "pression", "pluie", "lumiere"]) {
    graphique($("s-" + cle), avecCumul.map(r => ({ t: lireDate(r.date), v: r[cle] })), { mini: true, zero: cle === "pluie" });
    tendance(cle, avecCumul, { ...actuel, pluie: cumul });
  }
  $("note-direct").textContent = source === SOURCE_INTERNET
    ? "Données publiées par la station toutes les minutes. Courbes : dernière heure."
    : "Mesures reçues de la micro:bit en Bluetooth. Courbes : dernière heure.";
}

// ---------------------------------------------------------------- historique
const NOMS_PERIODES = { "1h": "la dernière heure", "24h": "les dernières 24 h", "7j": "les 7 derniers jours", "30j": "les 30 derniers jours" };

// statistiques calculées dans l'appli (mode Bluetooth : pas de fichier stats)
function calculerStats(releves) {
  const stats = {};
  for (const cle of ["temperature", "humidite", "pression", "vent", "lumiere"]) {
    const v = releves.map(r => r[cle]);
    stats[cle] = v.length ? { min: Math.min(...v), moy: v.reduce((a, b) => a + b, 0) / v.length, max: Math.max(...v) } : {};
  }
  const rose = {};
  releves.forEach(r => { rose[r.direction] = (rose[r.direction] || 0) + 1; });
  return {
    nb_releves: releves.length, stats, rose_des_vents: rose,
    pluie_totale: releves.reduce((a, r) => a + r.pluie, 0),
  };
}

async function afficherHistorique() {
  $("choix-periode").hidden = !source.avecPeriodes;
  document.querySelectorAll("#choix-periode button").forEach(b => b.classList.toggle("actif", b.dataset.periode === periode));
  let historique, stats;
  try {
    if (source.avecPeriodes) {
      [historique, stats] = await Promise.all([source.lire("historique", periode), source.lire("stats", periode)]);
    } else {
      historique = await source.lire("historique");
      stats = calculerStats(historique.releves);
    }
  } catch (e) {
    $("resume").textContent = "Impossible de lire l'historique.";
    return;
  }
  $("resume").textContent = source.avecPeriodes
    ? `${stats.nb_releves.toLocaleString("fr-FR")} relevés sur ${NOMS_PERIODES[periode]}`
    : `${stats.nb_releves.toLocaleString("fr-FR")} relevés reçus en Bluetooth sur ce téléphone (24 h au plus)`;

  const lignes = ['<tr class="entete"><td></td><td>Min</td><td>Moy</td><td>Max</td></tr>'];
  for (const cle of ["temperature", "humidite", "pression", "vent", "lumiere"]) {
    const g = GRANDEURS[cle], s = stats.stats[cle] || {};
    lignes.push(`<tr><td>${g.nom}</td><td>${formater(s.min, g.decimales)}</td><td>${formater(s.moy, g.decimales)}</td><td>${formater(s.max, g.decimales)} ${g.unite}</td></tr>`);
  }
  const dominante = Object.entries(stats.rose_des_vents).sort((a, b) => b[1] - a[1])[0];
  lignes.push(`<tr><td>Pluie totale</td><td colspan="3">${formater(stats.pluie_totale, 1)} mm</td></tr>`);
  if (dominante) lignes.push(`<tr><td>Vent dominant</td><td colspan="3">${pointCardinal(dominante[0])}</td></tr>`);
  $("stats").innerHTML = lignes.join("");

  for (const cle of ["temperature", "humidite", "pression", "vent", "pluie", "lumiere"]) {
    const g = GRANDEURS[cle];
    graphique($("g-" + cle), historique.releves.map(r => ({ t: lireDate(r.date), v: r[cle] })), {
      unite: g.unite, decimales: cle === "pluie" ? 2 : g.decimales,
      barres: cle === "pluie", zero: cle === "vent" || cle === "lumiere",
    });
  }
  roseDesVents($("rose"), stats.rose_des_vents);
}

document.querySelectorAll("#choix-periode button").forEach(b => b.addEventListener("click", () => {
  periode = b.dataset.periode;
  afficherHistorique();
}));

// ---------------------------------------------------------------- réglages
function afficherReglages() {
  $("pastille-source").textContent = source.etiquette;
  document.querySelectorAll('input[name="source"]').forEach(r => { r.checked = r.value === source.nom; });
  $("carte-bluetooth").hidden = source !== SOURCE_BLUETOOTH;

  const bouton = $("bouton-bluetooth");
  if (!Bluetooth.disponible) {
    $("etat-bluetooth").textContent = "Bluetooth indisponible dans ce navigateur";
    $("etat-bluetooth").className = "etat-bt";
    bouton.disabled = true;
    $("aide-bluetooth").textContent = "Le Bluetooth direct marche avec Chrome sur Android (ou sur ordinateur). "
      + "Sur iPhone, Safari ne le permet pas : utilise le mode Internet.";
    return;
  }
  bouton.disabled = false;
  if (Bluetooth.connecte) {
    $("etat-bluetooth").textContent = `Connecté à ${Bluetooth.appareil.name || "la micro:bit"}`;
    $("etat-bluetooth").className = "etat-bt connecte";
    bouton.textContent = "Se déconnecter";
  } else {
    $("etat-bluetooth").textContent = Bluetooth.appareil ? "Connexion perdue" : "Non connecté";
    $("etat-bluetooth").className = "etat-bt";
    bouton.textContent = Bluetooth.appareil ? "Se reconnecter" : "Se connecter à la micro:bit";
  }
  $("aide-bluetooth").textContent = `${Bluetooth.releves.length} relevés gardés sur ce téléphone. `
    + "Allume la micro:bit, active le Bluetooth et la localisation du téléphone, puis choisis « BBC micro:bit [...] » dans la liste.";
}

document.querySelectorAll('input[name="source"]').forEach(r => r.addEventListener("change", () => {
  changerSource(r.value === "bluetooth" ? SOURCE_BLUETOOTH : SOURCE_INTERNET);
}));

$("bouton-bluetooth").addEventListener("click", async () => {
  try {
    if (Bluetooth.connecte) await Bluetooth.deconnecter();
    else if (Bluetooth.appareil) await Bluetooth.reconnecter();
    else await Bluetooth.connecter();
  } catch (e) {
    // l'utilisateur a fermé la liste, ou la micro:bit est hors de portée
    const annule = e.name === "NotFoundError" || /cancel/i.test(e.message || "");
    if (!annule) $("etat-bluetooth").textContent = "Échec : " + (e.message || e);
    if (!annule) return;
  }
  afficherReglages();
});

Bluetooth.surChangement = () => {
  afficherReglages();
  if (source === SOURCE_BLUETOOTH) actualiser();
};

// ---------------------------------------------------------------- boucle
let enCours = false;
async function actualiser() {
  if (enCours) return;
  enCours = true;
  try {
    if (vue === "direct") await afficherDirect();
    else if (vue === "historique") await afficherHistorique();
    else afficherReglages();
  } finally { enCours = false; }
}

// graduations de la boussole
for (let i = 0; i < 16; i++) {
  const a = i * 22.5 * Math.PI / 180, long = i % 4 ? 4 : 8;
  creer("line", {
    x1: 60 + 54 * Math.sin(a), y1: 60 - 54 * Math.cos(a),
    x2: 60 + (54 - long) * Math.sin(a), y2: 60 - (54 - long) * Math.cos(a),
  }, $("graduations"));
}

afficherReglages();
actualiser();
setInterval(() => { if (vue !== "reglages" && !document.hidden) actualiser(); }, 10000);
setInterval(afficherAge, 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) actualiser(); });
let minuterie;
window.addEventListener("resize", () => { clearTimeout(minuterie); minuterie = setTimeout(actualiser, 200); });

// ---------------------------------------------------------------- installation sur le téléphone
// (dans l'APK, l'appli est déjà installée : ni service worker ni message d'installation)
if ("serviceWorker" in navigator && !NATIF) navigator.serviceWorker.register("sw.js");
const autonome = NATIF || matchMedia("(display-mode: standalone)").matches || navigator.standalone;
$("installer").textContent = autonome ? "" : /iPhone|iPad/.test(navigator.userAgent)
  ? "Pour l'installer : bouton Partager, puis « Sur l'écran d'accueil »."
  : "Pour l'installer : menu ⋮ du navigateur, puis « Installer l'application » ou « Ajouter à l'écran d'accueil ».";
