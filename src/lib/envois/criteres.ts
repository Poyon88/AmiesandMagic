// Catalogue des CRITÈRES de sélection et leur évaluation.
//
// Chaque critère mesure une quantité par joueur (nombre d'achats, de matchs,
// euros dépensés, solde…) ; la condition garde ceux dont la quantité tient
// entre `min` et `max`. Sans borne : « au moins 1 ».
//
// L'évaluation ne connaît pas Supabase : elle lit une `SourceDonnees`. Les
// tests lui en donnent une fausse, la production la vraie (source-supabase.ts).
import { ALLIANCES } from "@/lib/card-engine/constants";
import { bornes, dansLaPeriode, libellePeriode } from "./periodes";
import type { Condition, CritereId, Periode, Selection } from "./types";

export interface Joueur {
  id: string;
  username: string;
  role: string;
  created_at: string | null;
  last_sign_in_at: string | null;
  suspendu: boolean;
  starter_alliance: string | null;
}

type Borne = Date | null;

/** Lectures dont l'évaluation a besoin. Les lectures datées reçoivent les
 *  bornes [début, fin[ (null = sans borne) et ne rendent que ce qui y tombe. */
export interface SourceDonnees {
  joueurs(): Promise<Joueur[]>;
  /** Paiements ENCAISSÉS (ni en attente, ni remboursés). */
  paiements(debut: Borne, fin: Borne): Promise<{ user_id: string; type: string; amount_cents: number }[]>;
  /** Joueurs dont l'abonnement est en cours. */
  abonnes(): Promise<string[]>;
  /** Matchs TERMINÉS dans la période. */
  matchs(debut: Borne, fin: Borne): Promise<{ player1_id: string; player2_id: string; winner_id: string | null }[]>;
  /** Un identifiant de joueur par deck. */
  decks(): Promise<string[]>;
  portefeuilles(): Promise<{ user_id: string; balance: number; essence: number }[]>;
  /** Entrées d'or (montants positifs), toutes sources confondues. */
  orRecu(debut: Borne, fin: Borne): Promise<{ user_id: string; amount: number }[]>;
  /** Un identifiant par enchère placée. */
  encheres(debut: Borne, fin: Borne): Promise<string[]>;
  /** Un identifiant par inscription à un tournoi. */
  tournois(debut: Borne, fin: Borne): Promise<string[]>;
  /** Un identifiant par carte possédée. */
  collection(): Promise<string[]>;
}

type Mesure = (c: Condition, src: SourceDonnees, joueurs: Joueur[], maintenant: Date) => Promise<Map<string, number>>;

function compter(ids: Iterable<string>): Map<string, number> {
  const m = new Map<string, number>();
  for (const id of ids) m.set(id, (m.get(id) ?? 0) + 1);
  return m;
}

function sommer<T>(lignes: T[], id: (l: T) => string, valeur: (l: T) => number): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of lignes) m.set(id(l), (m.get(id(l)) ?? 0) + valeur(l));
  return m;
}

const oui = (ids: Iterable<string>) => new Map([...ids].map((id) => [id, 1] as const));

const achats = (type: string): Mesure => async (c, src, _j, maintenant) => {
  const { debut, fin } = bornes(c.periode, maintenant);
  return compter((await src.paiements(debut, fin)).filter((p) => p.type === type).map((p) => p.user_id));
};

interface Definition {
  /** Ce que la condition dit, en clair, pour l'écran et pour l'IA. */
  quantite: string;
  /** La période a-t-elle un sens pour ce critère ? */
  periode: boolean;
  /** `min` / `max` ont-ils un sens ? */
  bornes: boolean;
  mesure: Mesure;
}

export const DEFINITIONS: Record<CritereId, Definition> = {
  tous: {
    quantite: "tous les joueurs", periode: false, bornes: false,
    mesure: async (_c, _s, joueurs) => oui(joueurs.map((j) => j.id)),
  },
  achat_or: { quantite: "achats d'or (argent réel)", periode: true, bornes: true, mesure: achats("gold_pack") },
  achat_tickets: { quantite: "achats de tickets (argent réel)", periode: true, bornes: true, mesure: achats("ticket_pack") },
  achat_abonnement: { quantite: "paiements d'abonnement", periode: true, bornes: true, mesure: achats("subscription") },
  depense_euros: {
    quantite: "euros dépensés (tous achats)", periode: true, bornes: true,
    mesure: async (c, src, _j, maintenant) => {
      const { debut, fin } = bornes(c.periode, maintenant);
      return sommer(await src.paiements(debut, fin), (p) => p.user_id, (p) => p.amount_cents / 100);
    },
  },
  abonne_en_cours: {
    quantite: "abonnement en cours", periode: false, bornes: false,
    mesure: async (_c, src) => oui(await src.abonnes()),
  },
  matchs_joues: {
    quantite: "matchs joués (terminés)", periode: true, bornes: true,
    mesure: async (c, src, _j, maintenant) => {
      const { debut, fin } = bornes(c.periode, maintenant);
      return compter((await src.matchs(debut, fin)).flatMap((m) => [m.player1_id, m.player2_id]));
    },
  },
  matchs_gagnes: {
    quantite: "matchs gagnés", periode: true, bornes: true,
    mesure: async (c, src, _j, maintenant) => {
      const { debut, fin } = bornes(c.periode, maintenant);
      return compter((await src.matchs(debut, fin)).flatMap((m) => (m.winner_id ? [m.winner_id] : [])));
    },
  },
  possede_deck: {
    quantite: "decks créés", periode: false, bornes: true,
    mesure: async (_c, src) => compter(await src.decks()),
  },
  inscription: {
    quantite: "inscription au jeu", periode: true, bornes: false,
    mesure: async (c, _s, joueurs, maintenant) =>
      oui(joueurs.filter((j) => dansLaPeriode(j.created_at, c.periode, maintenant)).map((j) => j.id)),
  },
  derniere_connexion: {
    quantite: "dernière connexion", periode: true, bornes: false,
    mesure: async (c, _s, joueurs, maintenant) =>
      oui(joueurs.filter((j) => dansLaPeriode(j.last_sign_in_at, c.periode, maintenant)).map((j) => j.id)),
  },
  solde_or: {
    quantite: "solde d'or", periode: false, bornes: true,
    mesure: async (_c, src) => new Map((await src.portefeuilles()).map((w) => [w.user_id, w.balance])),
  },
  solde_essence: {
    quantite: "solde d'essence", periode: false, bornes: true,
    mesure: async (_c, src) => new Map((await src.portefeuilles()).map((w) => [w.user_id, w.essence])),
  },
  or_recu: {
    quantite: "or reçu (toutes sources : achats, ventes, récompenses, dons)", periode: true, bornes: true,
    mesure: async (c, src, _j, maintenant) => {
      const { debut, fin } = bornes(c.periode, maintenant);
      return sommer(await src.orRecu(debut, fin), (t) => t.user_id, (t) => t.amount);
    },
  },
  a_encheri: {
    quantite: "enchères placées", periode: true, bornes: true,
    mesure: async (c, src, _j, maintenant) => {
      const { debut, fin } = bornes(c.periode, maintenant);
      return compter(await src.encheres(debut, fin));
    },
  },
  inscrit_tournoi: {
    quantite: "inscriptions à un tournoi", periode: true, bornes: true,
    mesure: async (c, src, _j, maintenant) => {
      const { debut, fin } = bornes(c.periode, maintenant);
      return compter(await src.tournois(debut, fin));
    },
  },
  taille_collection: {
    quantite: "cartes en collection", periode: false, bornes: true,
    mesure: async (_c, src) => compter(await src.collection()),
  },
  alliance_depart: {
    quantite: "alliance de départ", periode: false, bornes: false,
    mesure: async (c, _s, joueurs) => oui(joueurs.filter((j) => j.starter_alliance === c.valeur).map((j) => j.id)),
  },
};

/** Joueurs qui remplissent UNE condition, parmi `joueurs`. */
export async function evaluerCondition(
  c: Condition, src: SourceDonnees, joueurs: Joueur[], maintenant: Date,
): Promise<Set<string>> {
  const def = DEFINITIONS[c.critere];
  const mesure = await def.mesure(c, src, joueurs, maintenant);
  // Sans borne : « au moins 1 ». Avec un maximum seul : de 0 à ce maximum, pour
  // que « moins de 3 matchs » compte aussi ceux qui n'en ont joué aucun.
  const min = def.bornes ? (c.min ?? (c.max != null ? 0 : 1)) : 1;
  const max = def.bornes ? c.max : null;
  const retenus = new Set<string>();
  for (const j of joueurs) {
    const n = mesure.get(j.id) ?? 0;
    const dedans = n >= min && (max == null || n <= max);
    if (dedans !== c.inverse) retenus.add(j.id);
  }
  return retenus;
}

const PERSONNEL = new Set(["admin", "testeur"]);

export interface Resolution {
  /** Destinataires, dans l'ordre alphabétique des pseudos. */
  joueurs: Joueur[];
  /** Ajoutés à la main mais introuvables ou suspendus : écartés. */
  ecartes: string[];
}

/** Résout une sélection en liste de joueurs.
 *
 *  (conditions combinées, sans le personnel sauf si demandé) ∪ ajoutés à la
 *  main − retirés à la main − comptes suspendus. Sans condition, seuls les
 *  joueurs ajoutés à la main sont retenus. */
export async function resoudreSelection(s: Selection, src: SourceDonnees, maintenant = new Date()): Promise<Resolution> {
  const tous = await src.joueurs();
  const actifs = tous.filter((j) => !j.suspendu);
  const eligibles = s.inclurePersonnel ? actifs : actifs.filter((j) => !PERSONNEL.has(j.role));

  let retenus = new Set<string>();
  if (s.conditions.length > 0) {
    const ensembles: Set<string>[] = [];
    for (const c of s.conditions) ensembles.push(await evaluerCondition(c, src, eligibles, maintenant));
    retenus = s.mode === "au_moins_un"
      ? new Set(ensembles.flatMap((e) => [...e]))
      : new Set([...ensembles[0]].filter((id) => ensembles.every((e) => e.has(id))));
  }

  const parId = new Map(actifs.map((j) => [j.id, j]));
  const ecartes: string[] = [];
  for (const id of s.ajoutes) {
    if (parId.has(id)) retenus.add(id);
    else ecartes.push(id);
  }
  for (const id of s.retires) retenus.delete(id);

  const joueurs = [...retenus].map((id) => parId.get(id)!).filter(Boolean)
    .sort((a, b) => a.username.localeCompare(b.username, "fr"));
  return { joueurs, ecartes };
}

// ─── Assainissement ─────────────────────────────────────────────────────────

const estEntier = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const borner = (v: unknown, lo: number, hi: number): number | null =>
  estEntier(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : null;

function assainirPeriode(p: unknown): Periode | null {
  if (!p || typeof p !== "object") return null;
  const o = p as Record<string, unknown>;
  switch (o.type) {
    case "toujours": case "semaine_en_cours": case "mois_en_cours": case "mois_precedent":
      return { type: o.type };
    case "derniers_jours": {
      const jours = borner(o.jours, 1, 3650);
      return jours == null ? null : { type: "derniers_jours", jours };
    }
    case "absolue": {
      // Chaînes ISO : l'ordre alphabétique est l'ordre chronologique.
      const { debut, fin } = o;
      if (typeof debut !== "string" || typeof fin !== "string") return null;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(debut) || !/^\d{4}-\d{2}-\d{2}$/.test(fin)) return null;
      if (Number.isNaN(Date.parse(`${debut}T00:00:00Z`)) || Number.isNaN(Date.parse(`${fin}T00:00:00Z`))) return null;
      return debut <= fin ? { type: "absolue", debut, fin } : { type: "absolue", debut: fin, fin: debut };
    }
    default:
      return null;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Rend une condition sûre, ou null si elle ne veut rien dire. Tout ce qui
 *  vient de l'IA ou du navigateur passe par ici avant d'être exécuté. */
export function assainirCondition(brut: unknown): Condition | null {
  if (!brut || typeof brut !== "object") return null;
  const o = brut as Record<string, unknown>;
  const critere = o.critere as CritereId;
  const def = DEFINITIONS[critere];
  if (!def || !Object.hasOwn(DEFINITIONS, critere)) return null;

  const periode = def.periode ? (assainirPeriode(o.periode) ?? { type: "toujours" as const }) : { type: "toujours" as const };
  let min = def.bornes ? borner(o.min, 0, 1_000_000_000) : null;
  let max = def.bornes ? borner(o.max, 0, 1_000_000_000) : null;
  if (min != null && max != null && min > max) [min, max] = [max, min];

  let valeur: string | null = null;
  if (critere === "alliance_depart") {
    if (typeof o.valeur !== "string" || !Object.hasOwn(ALLIANCES, o.valeur)) return null;
    valeur = o.valeur;
  }
  return { critere, periode, min, max, valeur, inverse: o.inverse === true };
}

export function assainirSelection(brut: unknown): Selection {
  const o = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const ids = (v: unknown) => [...new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && UUID.test(x)) : [])];
  return {
    phrase: typeof o.phrase === "string" ? o.phrase.slice(0, 1000) : null,
    mode: o.mode === "au_moins_un" ? "au_moins_un" : "tous",
    conditions: (Array.isArray(o.conditions) ? o.conditions : []).slice(0, 12)
      .map(assainirCondition).filter((c): c is Condition => c !== null),
    ajoutes: ids(o.ajoutes).slice(0, 5000),
    retires: ids(o.retires).slice(0, 5000),
    inclurePersonnel: o.inclurePersonnel === true,
  };
}

// ─── Lecture en clair ───────────────────────────────────────────────────────

function fourchette(min: number | null, max: number | null, unite: string): string {
  if (min != null && max != null) return min === max ? `exactement ${min} ${unite}` : `entre ${min} et ${max} ${unite}`;
  if (max != null) return `au plus ${max} ${unite}`;
  return `au moins ${min ?? 1} ${unite}`;
}

/** La condition, telle que l'admin doit la lire avant d'envoyer. C'est CE
 *  texte, calculé ici, qui fait foi — pas l'explication rédigée par l'IA. */
export function libelleCondition(c: Condition): string {
  const quand = DEFINITIONS[c.critere].periode ? ` ${libellePeriode(c.periode)}` : "";
  const non = c.inverse;
  const phrase = ((): string => {
    switch (c.critere) {
      case "tous": return "tous les joueurs";
      case "achat_or": return `${non ? "n'a pas fait" : "a fait"} ${fourchette(c.min, c.max, "achat(s) d'or")}${quand}`;
      case "achat_tickets": return `${non ? "n'a pas fait" : "a fait"} ${fourchette(c.min, c.max, "achat(s) de tickets")}${quand}`;
      case "achat_abonnement": return `${non ? "n'a pas payé" : "a payé"} ${fourchette(c.min, c.max, "mensualité(s) d'abonnement")}${quand}`;
      case "depense_euros": return `${non ? "n'a pas dépensé" : "a dépensé"} ${fourchette(c.min, c.max, "€")}${quand}`;
      case "abonne_en_cours": return non ? "n'est pas abonné" : "est abonné en ce moment";
      case "matchs_joues": return `${non ? "n'a pas joué" : "a joué"} ${fourchette(c.min, c.max, "match(s)")}${quand}`;
      case "matchs_gagnes": return `${non ? "n'a pas gagné" : "a gagné"} ${fourchette(c.min, c.max, "match(s)")}${quand}`;
      case "possede_deck": return `${non ? "n'a pas" : "a"} ${fourchette(c.min, c.max, "deck(s)")}`;
      case "inscription": return `${non ? "ne s'est pas inscrit" : "s'est inscrit"}${quand}`;
      case "derniere_connexion": return `${non ? "ne s'est pas connecté" : "s'est connecté pour la dernière fois"}${quand}`;
      case "solde_or": return `${non ? "n'a pas" : "a"} ${fourchette(c.min, c.max, "pièce(s) d'or")} en solde`;
      case "solde_essence": return `${non ? "n'a pas" : "a"} ${fourchette(c.min, c.max, "essence")} en solde`;
      case "or_recu": return `${non ? "n'a pas reçu" : "a reçu"} ${fourchette(c.min, c.max, "pièce(s) d'or, toutes sources confondues,")}${quand}`;
      case "a_encheri": return `${non ? "n'a pas placé" : "a placé"} ${fourchette(c.min, c.max, "enchère(s)")}${quand}`;
      case "inscrit_tournoi": return `${non ? "ne s'est pas inscrit à" : "s'est inscrit à"} ${fourchette(c.min, c.max, "tournoi(s)")}${quand}`;
      case "taille_collection": return `${non ? "n'a pas" : "a"} ${fourchette(c.min, c.max, "carte(s)")} en collection`;
      case "alliance_depart": return `${non ? "n'a pas" : "a"} pour alliance de départ ${ALLIANCES[c.valeur ?? ""]?.displayName ?? c.valeur}`;
    }
  })();
  return phrase.replace(/\s+,/g, ",").replace(/\s+/g, " ").trim();
}
