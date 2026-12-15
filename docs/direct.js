// Page "En direct" : dernier relevé + courbes de la dernière heure, mis à jour toutes les 10 s

// Sur le Pi : nouveau relevé toutes les 10 s. Sur GitHub : publication toutes les 5 min (+ jusqu'à 5 min de cache).
const ACTUALISATION_MS = SUR_GITHUB ? 60000 : 10000;
const RETARD_MAX_S = SUR_GITHUB ? 20 * 60 : 60;   // au-delà, on considère que la station ne transmet plus
document.getElementById("frequence").textContent = SUR_GITHUB
  ? "Données publiées par la station toutes les 5 minutes"
  : "Mise à jour automatique toutes les 10 secondes";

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
    [actuel, historique] = await Promise.all([lireJSON(adresse("actuel")), lireJSON(adresse("historique", "1h"))]);
  } catch (e) {
    afficherEtat("etat-erreur", SUR_GITHUB ? "Aucune donnée publiée pour l'instant" : "Serveur injoignable");
    return;
  }
  if (!actuel.date) {
    afficherEtat("etat-attente", "En attente du premier relevé");
    return;
  }
  bandeauSimulation(actuel);

  const date = lireDate(actuel.date);
  const retard = (Date.now() - date) / 1000;
  const heure = retard > 86400
    ? date.toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : date.toLocaleTimeString("fr-FR", SUR_GITHUB ? { hour: "2-digit", minute: "2-digit" } : {});
  if (retard > RETARD_MAX_S) afficherEtat("etat-vieux", `Station muette depuis ${heure}`);
  else afficherEtat("etat-ok", `En ligne · relevé de ${heure}`);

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

actualiser();
setInterval(actualiser, ACTUALISATION_MS);
window.addEventListener("resize", actualiser);
