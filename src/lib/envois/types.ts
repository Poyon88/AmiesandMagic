// ENVOIS — remise d'une récompense à un ou plusieurs joueurs, avec un mot.
// Types partagés par les routes, l'écran d'administration et la fenêtre du
// joueur. Le SQL correspondant est dans supabase-migration-envois.sql.

/** Fenêtre de temps d'un critère. Les formes RELATIVES sont recalculées au
 *  moment de l'envoi : c'est ce qui permet de programmer « ceux qui auront
 *  joué cette semaine-là ». Bornes en temps universel (UTC). */
export type Periode =
  | { type: "toujours" }
  | { type: "derniers_jours"; jours: number }
  | { type: "semaine_en_cours" }
  | { type: "mois_en_cours" }
  | { type: "mois_precedent" }
  /** Dates AAAA-MM-JJ, bornes incluses. */
  | { type: "absolue"; debut: string; fin: string };

export const CRITERES = [
  "tous",
  "achat_or", "achat_tickets", "achat_abonnement", "depense_euros", "abonne_en_cours",
  "matchs_joues", "matchs_gagnes", "possede_deck",
  "inscription", "derniere_connexion",
  "solde_or", "solde_essence", "or_recu", "a_encheri", "inscrit_tournoi", "taille_collection", "alliance_depart",
] as const;
export type CritereId = (typeof CRITERES)[number];

/** Une condition. `min` / `max` bornent la quantité mesurée par le critère
 *  (nombre d'achats, de matchs, euros, solde…) ; sans borne, « au moins 1 ».
 *  `inverse` retourne la condition : « ceux qui n'ont PAS… ». */
export interface Condition {
  critere: CritereId;
  periode: Periode;
  min: number | null;
  max: number | null;
  /** Alliance de départ (identifiant interne), pour `alliance_depart`. */
  valeur: string | null;
  inverse: boolean;
}

/** Comment les destinataires sont choisis. Rejouée telle quelle par un envoi
 *  programmé. */
export interface Selection {
  /** Phrase d'origine donnée à l'IA — mémoire seulement, jamais réinterprétée. */
  phrase: string | null;
  /** `tous` : chaque condition doit être remplie ; `au_moins_un` : une suffit. */
  mode: "tous" | "au_moins_un";
  conditions: Condition[];
  /** Joueurs ajoutés à la main (en plus des conditions). */
  ajoutes: string[];
  /** Joueurs retirés à la main. */
  retires: string[];
  /** Admins et testeurs sont écartés des conditions sauf si coché. Un joueur
   *  ajouté à la main passe toujours. Les comptes suspendus ne passent jamais. */
  inclurePersonnel: boolean;
}

export const SELECTION_VIDE: Selection = {
  phrase: null, mode: "tous", conditions: [], ajoutes: [], retires: [], inclurePersonnel: false,
};

export type ItemKind = "card" | "hero" | "board" | "card_back";
/** `extra` : exemplaire hors série ; `print` : exemplaire libre du tirage. */
export type ItemMode = "extra" | "print";
export interface RewardItem { kind: ItemKind; id: number; mode: ItemMode }

export interface Rewards {
  gold: number;
  essence: number;
  tickets: number;
  items: RewardItem[];
}

export const RECOMPENSE_VIDE: Rewards = { gold: 0, essence: 0, tickets: 0, items: [] };

/** Plafonds par joueur : garde-fou contre une faute de frappe. */
export const PLAFONDS = { gold: 100_000, essence: 100_000, tickets: 100, items: 20 } as const;

export type SendStatus = "draft" | "scheduled" | "sending" | "sent" | "cancelled" | "failed";

/** Le mot, par langue. Le français est la source. */
export type Mot = Record<string, string>;

export interface JoueurResume { id: string; username: string; role: string }
