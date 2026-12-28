// Lecture de l'historique des parties écrit AVANT les renommages techniques de
// 2026-12 (temps A : le niveau du haut devient « alliance » ; temps B : le
// niveau du milieu devient « faction »).
//
// `match_state`, `match_setups` et `match_actions` stockent du JSON produit par
// le moteur : cartes, viviers, filtres. Ces lignes ne sont pas réécrites en
// base ; une partie commencée sous l'ancien code et reprise ou soldée sous le
// nouveau est convertie ICI, à la lecture.
//
// Trois générations de documents existent :
//   1. avant A    : clés du haut ET du milieu sous leurs anciens noms ;
//   2. entre A et B : « alliance » en haut, ancien nom au milieu ;
//   3. depuis B   : « alliance » / « faction ».
// Le mot « faction » a donc désigné le niveau du HAUT (1) puis celui du MILIEU
// (3). Ce qui les distingue : un document 1 ou 2 contient toujours l'ancien nom
// du milieu (toute carte le porte) SANS que le même objet porte à la fois
// « alliance » et « faction » ; un document 3, si.
//
// Depuis fin 2026-12 l'ancien nom du milieu est REVENU dans les données, avec
// un autre sens : c'est le troisième niveau, narratif (colonne des cartes). Une
// carte récente porte donc les trois clés. La présence du mot ne suffit plus à
// reconnaître un vieux document : il faut qu'il apparaisse dans un objet qui
// n'a pas les deux clés du format actuel.
//
// Limite connue : un document d'avant A qui ne contiendrait AUCUNE carte ni
// aucun filtre du milieu, mais une clé du haut, serait lu comme récent. Les
// documents sont convertis en bloc (un état, ou toutes les actions d'une
// partie) justement pour que ce cas ne se présente pas.
//
// Les anciens noms sont écrits par morceaux : ce fichier est le seul endroit du
// code où ils subsistent, et l'outil de renommage ne doit pas les réécrire.

const MILIEU = "cl" + "an";
const HAUT = "fac" + "tion";
const RE_MILIEU = new RegExp(MILIEU, "i");
const RE_MILIEU_G = new RegExp(MILIEU, "gi");
const RE_HAUT_G = new RegExp(HAUT, "gi");

/** Valeurs renommées (clés ET valeurs) : les deux identifiants de capacité du
 *  temps B, et les deux factions dont le nom commençait par l'ancien mot. */
const ANCIEN_NOM = MILIEU[0].toUpperCase() + MILIEU.slice(1) + " des ";
/** Les deux ids de capacité d'avant B : leur seule présence date le document. */
const ANCIENS_IDS_DE_CAPACITE: Record<string, true> = {
  ["appel_du_" + MILIEU]: true,
  ["fierte_du_" + MILIEU]: true,
};
const IDS: Record<string, string> = {
  ["appel_du_" + MILIEU]: "appel_de_la_faction",
  ["fierte_du_" + MILIEU]: "fierte_de_la_faction",
  [ANCIEN_NOM + "Mille Tunnels"]: "Les Mille Tunnels",
  [ANCIEN_NOM + "Premiers Géants"]: "Les Premiers Géants",
  // Factions rebaptisées le 2026-12-28, après le temps B.
  ["Les Hauts-" + "Elfes"]: "Les Elfes de Lumière",
  ["La Garde " + "Noire"]: "La Garde Damnée",
  ["L'Empire de " + "Jade"]: "La Dynastie du Lotus",
  ["La Guilde des " + "Ingénieurs"]: "Les Inventeurs du Sous-Monde",
  // Race fondue dans « Humains » le 2026-12-28.
  ["Guerriers du " + "Chaos"]: "Humains",
  // Identifiant d'alliance renommé le 2026-12-28.
  ["Elfes " + "Noirs"]: "LegionsDechues",
  // Race renommée le 2026-12-28.
  ["War" + "gs"]: "Vargs",
};

function casse(modele: string, mot: string): string {
  if (modele === modele.toUpperCase()) return mot.toUpperCase();
  if (modele[0] === modele[0].toUpperCase()) return mot[0].toUpperCase() + mot.slice(1);
  return mot;
}

function nouvelleCle(cle: string): string {
  if (IDS[cle]) return IDS[cle];
  // L'ordre compte : le haut d'abord, sinon l'ancien milieu, une fois renommé,
  // serait pris pour l'ancien haut.
  return cle
    .replace(RE_HAUT_G, (m) => casse(m, "alliance"))
    .replace(RE_MILIEU_G, (m) => casse(m, "faction"));
}

function estAncien(v: unknown): boolean {
  if (Array.isArray(v)) return v.some(estAncien);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    // Format actuel : l'objet porte « alliance » ET « faction » ; le troisième
    // niveau peut alors s'y trouver sans rien dire de l'âge du document.
    const actuel = "alliance" in o && "faction" in o;
    for (const [k, x] of Object.entries(o)) {
      if (!actuel && RE_MILIEU.test(k)) return true;
      if (estAncien(x)) return true;
    }
    return false;
  }
  return typeof v === "string" && v in ANCIENS_IDS_DE_CAPACITE;
}

function convertir(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(convertir);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[nouvelleCle(k)] = convertir(x);
    return out;
  }
  return typeof v === "string" && v in IDS ? IDS[v] : v;
}

/** Renvoie `v` au format actuel. Un document déjà récent ressort tel quel (le
 *  MÊME objet, sans copie) ; l'objet reçu n'est jamais modifié. Passer le
 *  document ENTIER (un état, ou la liste complète des actions d'une partie). */
export function lireHistorique<T>(v: T): T {
  return (estAncien(v) ? convertir(v) : v) as T;
}
