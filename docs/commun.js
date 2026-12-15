// Fonctions partagées par toutes les pages

// D'où viennent les données ?
// - site ouvert sur le Raspberry Pi : directement l'API du Pi (/api/…), en temps réel ;
// - site ouvert sur GitHub Pages : les fichiers JSON que le Pi publie toutes les minutes sur la branche "donnees".
const DEPOT = "comete448/Station_m-t-o_sti2d";
const BRANCHE_DONNEES = "donnees";
const parametreDonnees = new URLSearchParams(location.search).get("donnees");   // pour tester : ?donnees=URL
if (parametreDonnees) sessionStorage.setItem("donnees", parametreDonnees);
const SOURCE_TEST = sessionStorage.getItem("donnees");
const SUR_GITHUB = SOURCE_TEST !== null || location.hostname.endsWith("github.io");

// GitHub garde en cache 5 min l'adresse ".../donnees/fichier.json" (nom de la branche).
// L'adresse avec l'identifiant (sha) du commit, elle, est toujours à jour.
// On demande donc d'abord à GitHub le sha du dernier commit de la branche (au plus une fois toutes les 20 s).
let promesseDossier = null, dossierLuA = 0;

async function lireDossierGitHub() {
  try {
    const reponse = await fetch(`https://api.github.com/repos/${DEPOT}/commits/${BRANCHE_DONNEES}`,
      { headers: { Accept: "application/vnd.github.sha" } });
    if (reponse.ok) return `https://raw.githubusercontent.com/${DEPOT}/${(await reponse.text()).trim()}/`;
  } catch (e) { /* réseau */ }
  // limite de 60 demandes/heure atteinte : on passe par le nom de branche (jusqu'à 5 min de retard)
  return `https://raw.githubusercontent.com/${DEPOT}/${BRANCHE_DONNEES}/`;
}

function dossierGitHub() {
  if (SOURCE_TEST) return SOURCE_TEST;
  if (!promesseDossier || Date.now() - dossierLuA > 20000) {
    promesseDossier = lireDossierGitHub();   // partagée par les demandes faites en même temps
    dossierLuA = Date.now();
  }
  return promesseDossier;
}

// adresse("actuel") ou adresse("historique", "24h")
async function adresse(type, periode) {
  if (SUR_GITHUB) {
    // ?t=… évite que le navigateur garde une ancienne version en cache
    return `${await dossierGitHub()}${type}${periode ? "_" + periode : ""}.json?t=${Date.now()}`;
  }
  return `/api/${type}${periode ? "?periode=" + periode : ""}`;
}

function bandeauSimulation(actuel) {
  document.getElementById("bandeau-simulation").hidden = !actuel.simulation;
}

const POINTS_CARDINAUX = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
  "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"];

const GRANDEURS = {
  temperature: { nom: "Température", unite: "°C", decimales: 1 },
  humidite:    { nom: "Humidité",    unite: "%",   decimales: 0 },
  pression:    { nom: "Pression",    unite: "hPa", decimales: 0 },
  vent:        { nom: "Vent",        unite: "km/h", decimales: 1 },
  lumiere:     { nom: "Luminosité",  unite: "/255", decimales: 0 },
  pluie:       { nom: "Pluie",       unite: "mm",  decimales: 1 },
};

function pointCardinal(degres) {
  return POINTS_CARDINAUX[Math.round(degres / 22.5) % 16];
}

function formater(valeur, decimales) {
  if (valeur === null || valeur === undefined || isNaN(valeur)) return "–";
  return Number(valeur).toLocaleString("fr-FR", {
    minimumFractionDigits: decimales, maximumFractionDigits: decimales,
  });
}

// "2026-12-15 14:32:10" (heure locale du Pi) -> objet Date
function lireDate(texte) {
  return new Date(texte.replace(" ", "T"));
}

async function lireJSON(adresse) {
  const reponse = await fetch(await adresse, { cache: "no-store" });
  if (!reponse.ok) throw new Error("Erreur " + reponse.status);
  return reponse.json();
}
