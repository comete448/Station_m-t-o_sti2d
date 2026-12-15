// Page "En direct" : dernier relevé + courbes de la dernière heure, mis à jour toutes les 10 s

// Le rythme et la provenance des données sont réglés dans source.js
document.getElementById("frequence").textContent = SOURCE.rythme;
let dateReleve = null;   // date du relevé affiché, pour le compteur « il y a … »

// Graduations de la boussole
const graduationsBoussole = document.querySelector(".boussole-graduations");
for (let i = 0; i < 16; i++) {
  const a = i * 22.5 * Math.PI / 180, long = i % 4 ? 4 : 8;
  creer("line", {
    x1: 60 + 54 * Math.sin(a), y1: 60 - 54 * Math.cos(a),
    x2: 60 + (54 - long) * Math.sin(a), y2: 60 - (54 - long) * Math.cos(a),
  }, graduationsBoussole);
}

// Échelle de Beaufort (km/h)
const BEAUFORT = [[1, "Calme"], [6, "Très légère brise"], [12, "Légère brise"], [20, "Petite brise"],
  [29, "Jolie brise"], [39, "Bonne brise"], [50, "Vent frais"], [62, "Grand frais"],
  [75, "Coup de vent"], [89, "Fort coup de vent"], [103, "Tempête"], [118, "Violente tempête"], [Infinity, "Ouragan"]];

let angleFleche = 0;

function afficherEtat(classe, texte) {
  const etat = document.getElementById("etat");
  etat.className = "etat " + classe;
  document.getElementById("etat-texte").textContent = texte;
}

function tendance(cle, releves, actuel) {
  // compare à la valeur d'il y a environ 30 minutes
  const el = document.getElementById("t-" + cle);
  if (!el || releves.length < 10) return;
  const ancien = releves[Math.max(0, releves.length - 180)][cle];
  const diff = actuel[cle] - ancien;
  const g = GRANDEURS[cle];
  const seuil = cle === "temperature" ? 0.2 : cle === "pression" ? 0.5 : 2;
  if (cle === "pluie") {
    el.textContent = diff > 0 ? `+${formater(diff, 1)} mm en 30 min` : "Pas de pluie depuis 30 min";
  } else if (Math.abs(diff) < seuil) {
    el.textContent = "→ stable sur 30 min";
  } else {
    el.textContent = `${diff > 0 ? "↗" : "↘"} ${diff > 0 ? "+" : ""}${formater(diff, g.decimales)} ${g.unite} en 30 min`;
  }
}

async function actualiser() {
  let actuel, historique;
  try {
    [actuel, historique] = await Promise.all([SOURCE.lire("actuel"), SOURCE.lire("historique", "1h")]);
  } catch (e) {
    dateReleve = null;
    afficherEtat("etat-erreur", SOURCE === SOURCE_PI ? "Serveur injoignable" : "Aucune donnée publiée pour l'instant");
    return;
  }
  if (!actuel.date) {
    afficherEtat("etat-attente", "En attente du premier relevé");
    return;
  }
  bandeauSimulation(actuel);

  if (dateReleve && lireDate(actuel.date).getTime() === dateReleve.getTime()) return;   // rien de nouveau
  dateReleve = lireDate(actuel.date);
  afficherAge();

  for (const [cle, g] of Object.entries(GRANDEURS)) {
    document.getElementById("v-" + cle).textContent = formater(actuel[cle], g.decimales);
  }
  document.getElementById("v-direction").textContent = `${pointCardinal(actuel.direction)} (${formater(actuel.direction, 0)}°)`;
  const force = BEAUFORT.findIndex(([max]) => actuel.vent < max);
  document.getElementById("beaufort").textContent = `Force ${force} · ${BEAUFORT[force][1]}`;

  // la flèche tourne par le chemin le plus court
  let ecart = ((actuel.direction - angleFleche) % 360 + 540) % 360 - 180;
  angleFleche += ecart;
  // la girouette donne d'où vient le vent : la flèche pointe vers où il va
  document.getElementById("fleche").style.transform = `rotate(${angleFleche + 180}deg)`;

  // courbes de la dernière heure (pour la pluie : cumul, comme la carte)
  const releves = historique.releves;
  let cumul = 0;
  for (const cle of Object.keys(GRANDEURS)) {
    const el = document.getElementById("s-" + cle);
    if (!el) continue;
    const points = releves.map(r => {
      if (cle === "pluie") cumul += r.pluie;
      return { t: lireDate(r.date), v: cle === "pluie" ? cumul : r[cle] };
    });
    graphique(el, points, { mini: true, zero: cle === "pluie" });
  }
  const pleins = releves.map(r => ({ ...r }));
  // la tendance de pluie se calcule sur la quantité tombée
  let cumulTendance = 0;
  pleins.forEach(r => { cumulTendance += r.pluie; r.pluie = cumulTendance; });
  const dernier = { ...actuel, pluie: cumulTendance };
  for (const cle of ["temperature", "humidite", "pression", "lumiere", "pluie"]) tendance(cle, pleins, dernier);
}

// « relevé de 11:02:58 · il y a 25 s », recalculé chaque seconde
function afficherAge() {
  if (!dateReleve) return;
  const retard = Math.max(0, Math.round((Date.now() - dateReleve) / 1000));
  const heure = retard > 86400
    ? dateReleve.toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : dateReleve.toLocaleTimeString("fr-FR");
  const age = retard < 60 ? `${retard} s` : retard < 3600 ? `${Math.floor(retard / 60)} min ${retard % 60} s` : null;
  if (retard > SOURCE.retardMaxS) afficherEtat("etat-vieux", `Station muette depuis ${heure}`);
  else afficherEtat("etat-ok", `En ligne · relevé de ${heure}${age ? " · il y a " + age : ""}`);
}

actualiser();
setInterval(actualiser, SOURCE.intervalleMs);
setInterval(afficherAge, 1000);
window.addEventListener("resize", () => { dateReleve = null; actualiser(); });
