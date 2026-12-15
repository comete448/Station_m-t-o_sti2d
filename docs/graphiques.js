// Petits graphiques en SVG, sans bibliothèque (le Pi n'a pas forcément Internet).

const SVG = "http://www.w3.org/2000/svg";

function creer(nom, attributs = {}, parent = null) {
  const el = document.createElementNS(SVG, nom);
  for (const [cle, valeur] of Object.entries(attributs)) el.setAttribute(cle, valeur);
  if (parent) parent.appendChild(el);
  return el;
}

// Graduations "rondes" entre min et max (ex. 10, 12, 14…)
function graduations(min, max, nombre = 4) {
  const brut = (max - min) / nombre || 1;
  const puissance = 10 ** Math.floor(Math.log10(brut));
  const pas = [1, 2, 2.5, 5, 10].map(m => m * puissance).find(p => p >= brut);
  const liste = [];
  for (let v = Math.ceil(min / pas) * pas; v <= max + pas / 1000; v += pas) liste.push(+v.toFixed(6));
  return liste;
}

function etiquetteTemps(date, dureeTotaleMs) {
  if (dureeTotaleMs > 2 * 86400000) {
    return date.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  }
  return date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

/**
 * Courbe (ou barres) dans l'élément `conteneur`.
 * points : [{ t: Date, v: nombre }]
 * options : { unite, decimales, barres, mini (sans axes), zero (axe depuis 0) }
 */
function graphique(conteneur, points, options = {}) {
  conteneur.innerHTML = "";
  points = points.filter(p => p.v !== null && !isNaN(p.v));
  if (points.length < 2) {
    if (!options.mini) conteneur.innerHTML = '<div class="vide">Pas encore assez de données</div>';
    return;
  }
  const L = conteneur.clientWidth, H = conteneur.clientHeight;
  const marge = options.mini ? { g: 0, d: 0, h: 4, b: 4 } : { g: 46, d: 10, h: 10, b: 26 };
  const larg = L - marge.g - marge.d, haut = H - marge.h - marge.b;

  const t0 = points[0].t.getTime(), t1 = points[points.length - 1].t.getTime();
  let vmin = Math.min(...points.map(p => p.v)), vmax = Math.max(...points.map(p => p.v));
  if (options.zero || options.barres) vmin = Math.min(0, vmin);
  if (vmax - vmin < 1e-9) { vmin -= 1; vmax += 1; }
  const ecart = vmax - vmin;
  if (!options.zero && !options.barres) vmin -= ecart * 0.08;
  vmax += ecart * 0.08;

  const x = t => marge.g + (t - t0) / (t1 - t0 || 1) * larg;
  const y = v => marge.h + (1 - (v - vmin) / (vmax - vmin)) * haut;

  const svg = creer("svg", { viewBox: `0 0 ${L} ${H}`, preserveAspectRatio: "none" }, conteneur);

  if (!options.mini) {
    const axe = creer("g", { class: "axe" }, svg);
    for (const v of graduations(vmin, vmax)) {
      creer("line", { x1: marge.g, x2: L - marge.d, y1: y(v), y2: y(v) }, axe);
      const texte = creer("text", { x: marge.g - 8, y: y(v) + 4, "text-anchor": "end" }, axe);
      texte.textContent = formater(v, Math.abs(v) < 10 && v % 1 ? 1 : 0);
    }
    const nbEtiquettes = Math.max(2, Math.floor(larg / 110));
    for (let i = 0; i <= nbEtiquettes; i++) {
      const t = t0 + (t1 - t0) * i / nbEtiquettes;
      const texte = creer("text", {
        x: x(t), y: H - 6,
        "text-anchor": i === 0 ? "start" : i === nbEtiquettes ? "end" : "middle",
      }, axe);
      texte.textContent = etiquetteTemps(new Date(t), t1 - t0);
    }
  }

  if (options.barres) {
    const largeurBarre = Math.max(1, larg / points.length * 0.7);
    for (const p of points) {
      if (p.v <= 0) continue;
      creer("rect", {
        class: "barre", x: x(p.t.getTime()) - largeurBarre / 2, y: y(p.v),
        width: largeurBarre, height: y(0) - y(p.v), rx: Math.min(2, largeurBarre / 2),
      }, svg);
    }
  } else {
    const trace = points.map((p, i) => (i ? "L" : "M") + x(p.t.getTime()).toFixed(1) + " " + y(p.v).toFixed(1)).join(" ");
    creer("path", { class: "aire", d: `${trace} L${x(t1)} ${marge.h + haut} L${x(t0)} ${marge.h + haut} Z` }, svg);
    creer("path", { class: "courbe", d: trace, "vector-effect": "non-scaling-stroke" }, svg);
  }

  if (!options.mini) survol(conteneur, svg, points, x, y, marge, haut, options);
}

// Ligne verticale + bulle avec la valeur sous la souris (ou le doigt)
function survol(conteneur, svg, points, x, y, marge, haut, options) {
  const curseur = creer("line", { class: "curseur", y1: marge.h, y2: marge.h + haut, visibility: "hidden" }, svg);
  const point = creer("circle", { class: "point", r: 4, visibility: "hidden" }, svg);
  const bulle = document.createElement("div");
  bulle.className = "bulle";
  bulle.hidden = true;
  conteneur.appendChild(bulle);

  function bouger(evenement) {
    const rect = svg.getBoundingClientRect();
    const sourisX = (evenement.touches ? evenement.touches[0].clientX : evenement.clientX) - rect.left;
    let proche = points[0];
    for (const p of points) if (Math.abs(x(p.t.getTime()) - sourisX) < Math.abs(x(proche.t.getTime()) - sourisX)) proche = p;
    const px = x(proche.t.getTime()), py = y(proche.v);
    curseur.setAttribute("x1", px); curseur.setAttribute("x2", px);
    point.setAttribute("cx", px); point.setAttribute("cy", py);
    curseur.setAttribute("visibility", "visible");
    point.setAttribute("visibility", options.barres ? "hidden" : "visible");
    bulle.hidden = false;
    bulle.style.left = px + "px";
    bulle.style.top = py + "px";
    const date = proche.t.toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    bulle.textContent = `${formater(proche.v, options.decimales ?? 1)} ${options.unite || ""} · ${date}`;
  }
  function cacher() {
    curseur.setAttribute("visibility", "hidden");
    point.setAttribute("visibility", "hidden");
    bulle.hidden = true;
  }
  svg.addEventListener("mousemove", bouger);
  svg.addEventListener("touchmove", bouger, { passive: true });
  svg.addEventListener("mouseleave", cacher);
  svg.addEventListener("touchend", cacher);
}

/** Rose des vents : comptes = { "225.0": 120, "247.5": 40, … } */
function roseDesVents(conteneur, comptes) {
  conteneur.innerHTML = "";
  const total = Object.values(comptes).reduce((a, b) => a + b, 0);
  if (!total) { conteneur.innerHTML = '<div class="vide">Pas encore de données</div>'; return; }
  const secteurs = new Array(16).fill(0);
  for (const [degres, n] of Object.entries(comptes)) secteurs[Math.round(degres / 22.5) % 16] += n;
  const maxi = Math.max(...secteurs);

  const svg = creer("svg", { viewBox: "-110 -110 220 220" }, conteneur);
  for (const r of [30, 60, 90]) creer("circle", { class: "rose-cercle", r }, svg);
  secteurs.forEach((n, i) => {
    if (!n) return;
    const r = 8 + 82 * n / maxi;
    const a1 = (i * 22.5 - 9 - 90) * Math.PI / 180, a2 = (i * 22.5 + 9 - 90) * Math.PI / 180;
    const secteur = creer("path", {
      class: "rose-secteur",
      d: `M0 0 L${r * Math.cos(a1)} ${r * Math.sin(a1)} A${r} ${r} 0 0 1 ${r * Math.cos(a2)} ${r * Math.sin(a2)} Z`,
    }, svg);
    creer("title", {}, secteur).textContent = `${POINTS_CARDINAUX[i]} : ${formater(100 * n / total, 0)} %`;
  });
  for (const [lettre, a] of [["N", 0], ["E", 90], ["S", 180], ["O", 270]]) {
    const rad = (a - 90) * Math.PI / 180;
    creer("text", { class: "rose-lettre", x: 102 * Math.cos(rad), y: 102 * Math.sin(rad) }, svg).textContent = lettre;
  }
}
