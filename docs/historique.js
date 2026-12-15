// Page "Historique" : statistiques et graphiques sur une période au choix

const NOMS_PERIODES = { "1h": "la dernière heure", "24h": "les dernières 24 h", "7j": "les 7 derniers jours", "30j": "les 30 derniers jours" };
const PAS = { 10: "chaque relevé", 300: "moyennes sur 5 min", 1800: "moyennes sur 30 min", 7200: "moyennes sur 2 h" };

let periode = new URLSearchParams(location.search).get("periode") || "24h";
if (!NOMS_PERIODES[periode]) periode = "24h";
let derniersReleves = [];

function dessinerGraphiques() {
  for (const cle of ["temperature", "humidite", "pression", "vent", "pluie", "lumiere"]) {
    const g = GRANDEURS[cle];
    const points = derniersReleves.map(r => ({ t: lireDate(r.date), v: r[cle] }));
    graphique(document.getElementById("g-" + cle), points, {
      unite: g.unite, decimales: cle === "pluie" ? 2 : g.decimales,
      barres: cle === "pluie", zero: cle === "vent" || cle === "lumiere",
    });
  }
}

async function charger() {
  document.querySelectorAll(".choix-periode button").forEach(b => b.classList.toggle("actif", b.dataset.periode === periode));
  // le CSV complet est trop gros pour être publié sur GitHub : il n'existe que sur le Pi
  const csv = SOURCE.exportCSV(periode);
  document.getElementById("export").hidden = !csv;
  if (csv) document.getElementById("export").href = csv;
  history.replaceState(null, "", "?periode=" + periode);

  let historique, stats;
  try {
    [historique, stats] = await Promise.all([
      SOURCE.lire("historique", periode),
      SOURCE.lire("stats", periode),
    ]);
    SOURCE.lire("actuel").then(bandeauSimulation).catch(() => {});
  } catch (e) {
    document.getElementById("resume").textContent =
      SOURCE === SOURCE_PI ? "Serveur injoignable." : "Aucune donnée publiée pour l'instant.";
    return;
  }

  document.getElementById("resume").textContent =
    `${stats.nb_releves.toLocaleString("fr-FR")} relevés sur ${NOMS_PERIODES[periode]} · graphiques : ${PAS[historique.pas_secondes]}`;

  const lignes = ["temperature", "humidite", "pression", "vent", "lumiere"].map(cle => {
    const g = GRANDEURS[cle], s = stats.stats[cle];
    const cellule = v => `<td>${formater(v, g.decimales)} ${v === null ? "" : g.unite}</td>`;
    return `<tr><td>${g.nom}</td>${cellule(s.min)}${cellule(s.moy)}${cellule(s.max)}</tr>`;
  });
  const dominante = Object.entries(stats.rose_des_vents).sort((a, b) => b[1] - a[1])[0];
  lignes.push(`<tr><td>Pluie totale</td><td colspan="3">${formater(stats.pluie_totale, 1)} mm</td></tr>`);
  if (dominante) lignes.push(`<tr><td>Vent dominant</td><td colspan="3">${pointCardinal(dominante[0])}</td></tr>`);
  document.getElementById("stats").innerHTML = lignes.join("");

  derniersReleves = historique.releves;
  dessinerGraphiques();
  roseDesVents(document.getElementById("rose"), stats.rose_des_vents);
}

document.querySelectorAll(".choix-periode button").forEach(bouton => {
  bouton.addEventListener("click", () => { periode = bouton.dataset.periode; charger(); });
});
let minuterie;
window.addEventListener("resize", () => { clearTimeout(minuterie); minuterie = setTimeout(dessinerGraphiques, 150); });

charger();
setInterval(charger, 60000);
