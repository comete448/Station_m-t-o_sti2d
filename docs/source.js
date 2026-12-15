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
// Le Pi publie toutes les minutes. GitHub garde 5 min en cache l'adresse ".../donnees/fichier.json",
// donc on demande d'abord l'identifiant (sha) du dernier commit, puis on lit ".../<sha>/fichier.json",
// qui est toujours à jour. La demande du sha est « conditionnelle » : tant que rien n'a changé, GitHub
// répond 304 et cela ne compte pas dans sa limite de 60 demandes par heure.
const DEPOT = "comete448/Station_m-t-o_sti2d";
const BRANCHE_DONNEES = "donnees";
let promesseDossier = null, dossierLuA = 0;

async function lireDossierGitHub() {
  try {
    const reponse = await fetch(`https://api.github.com/repos/${DEPOT}/commits/${BRANCHE_DONNEES}`,
      { headers: { Accept: "application/vnd.github.sha" }, cache: "no-cache" });
    if (reponse.ok) return { adresse: `https://raw.githubusercontent.com/${DEPOT}/${(await reponse.text()).trim()}/`, fixe: true };
  } catch (e) { /* réseau */ }
  // limite atteinte : on passe par le nom de la branche (jusqu'à 5 min de retard)
  return { adresse: `https://raw.githubusercontent.com/${DEPOT}/${BRANCHE_DONNEES}/`, fixe: false };
}

function dossierGitHub() {
  if (!promesseDossier || Date.now() - dossierLuA > 5000) {
    promesseDossier = lireDossierGitHub();   // partagée par les demandes faites en même temps
    dossierLuA = Date.now();
  }
  return promesseDossier;
}

const SOURCE_GITHUB = {
  nom: "github",
  intervalleMs: 10000,       // on vérifie souvent : ça ne coûte rien tant que rien n'a changé
  retardMaxS: 5 * 60,
  rythme: "Données publiées par la station toutes les minutes",
  async lire(type, periode) {
    const fichier = `${type}${periode ? "_" + periode : ""}.json`;
    const dossier = await dossierGitHub();
    // un fichier lu par son sha ne change jamais : le navigateur peut le garder en cache
    return dossier.fixe
      ? lireJSON(dossier.adresse + fichier, "default")
      : lireJSON(`${dossier.adresse}${fichier}?t=${Date.now()}`);
  },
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
