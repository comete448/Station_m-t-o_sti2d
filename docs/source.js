// ============================================================================
// SOURCE DES DONNÉES : le seul fichier à modifier pour changer d'où viennent les mesures.
//
// Chaque source fournit :
//   lire(type, periode)  -> promesse du JSON ; type = "actuel", "historique" ou "stats",
//                           periode = "1h", "24h", "7j" ou "30j" (pas de période pour "actuel")
//   exportCSV(periode)   -> adresse du fichier CSV, ou null s'il n'existe pas
//   intervalleMs         -> tous les combien la page En direct redemande les données
//   retardMaxS           -> au-delà de ce retard, on affiche « station muette »
//   rythme               -> phrase affichée sous le titre de la page En direct
//
// Les pages n'utilisent que SOURCE. Pour passer plus tard au temps réel (MQTT, base en ligne…),
// il suffit d'écrire une nouvelle source avec les mêmes fonctions et de la choisir tout en bas.
// ============================================================================

// ---- Source 1 : l'API du Raspberry Pi (site ouvert sur le réseau du Pi, temps réel)
const SOURCE_PI = {
  nom: "pi",
  intervalleMs: 10000,
  retardMaxS: 60,
  rythme: "Mise à jour automatique toutes les 10 secondes",
  lire(type, periode) {
    return lireJSON(`/api/${type}${periode ? "?periode=" + periode : ""}`);
  },
  exportCSV(periode) {
    return "/api/export.csv?periode=" + periode;
  },
};

// ---- Source 2 : les fichiers JSON publiés par le Pi sur la branche "donnees" du dépôt GitHub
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

const SOURCE_GITHUB = {
  nom: "github",
  intervalleMs: 10000,       // vérifie souvent : le navigateur garde le fichier de la minute en cache
  retardMaxS: 5 * 60,
  rythme: "Données publiées par la station toutes les minutes",
  lire: lireGitHub,
  exportCSV() {
    return null;             // le CSV complet est trop gros pour être publié : il n'existe que sur le Pi
  },
};

// ---- Source de test : fichiers dans un dossier (ex. ?donnees=/_test_donnees/)
const parametreDonnees = new URLSearchParams(location.search).get("donnees");
if (parametreDonnees) sessionStorage.setItem("donnees", parametreDonnees);
const SOURCE_TEST = sessionStorage.getItem("donnees") && {
  ...SOURCE_GITHUB,
  nom: "test",
  lire(type, periode) {
    return lireJSON(`${sessionStorage.getItem("donnees")}${type}${periode ? "_" + periode : ""}.json`);
  },
};

// ---- Choix de la source
const SOURCE = SOURCE_TEST
  || (location.hostname.endsWith("github.io") ? SOURCE_GITHUB : SOURCE_PI);
