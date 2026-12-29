// FORGES SUSPECTES — ce que la page d'administration déduit, pour chaque compte
// qui a forgé (ou qui partage sa connexion), des chiffres rendus par la
// fonction SQL `admin_forges_suspectes` (supabase-migration-forges-suspectes.sql).
//
// Ce sont des INDICES, pas des preuves : une fratrie partage une connexion, un
// joueur peut forger avec de l'essence offerte par l'équipe. Le score ne sert
// qu'à trier ce qu'un humain doit regarder d'abord.
import { ESSENCE_CRAFT_COST } from "@/lib/economy/constants";

export interface CompteForge {
  user_id: string;
  username: string | null;
  role: string | null;
  cree_le: string;
  email_confirme: boolean;
  forges: number;
  premiere_forge: string | null;
  derniere_forge: string | null;
  forges_par_rarete: Record<string, number>;
  essence_tutoriel: number;
  essence_victoires: number;
  essence_offerte: number;
  parties_finies: number;
  victoires: number;
  victoires_verifiees: number;
  adversaires_distincts: number;
  comptes_meme_connexion: number;
  grappe: string | null;
}

export type Gravite = "forte" | "moyenne" | "faible";
export interface Signal { cle: string; gravite: Gravite; texte: string }

const POIDS: Record<Gravite, number> = { forte: 3, moyenne: 2, faible: 1 };
const HEURE = 3_600_000;
/** Une forge dans ce délai après l'inscription : le tutoriel seul l'explique. */
export const FORGE_RAPIDE_H = 24;
/** À partir de ce nombre d'AUTRES comptes sur la même connexion, la grappe pèse lourd. */
export const GRAPPE_FORTE = 4;

export const estDuPersonnel = (c: Pick<CompteForge, "role">) => c.role === "admin" || c.role === "testeur";

/** Les indices relevés sur un compte, du plus grave au moins grave. */
export function signaux(c: CompteForge): Signal[] {
  const s: Signal[] = [];
  if (c.forges > 0) {
    // De l'essence offerte par l'équipe explique une forge sans partie.
    const offertes = Math.floor(c.essence_offerte / ESSENCE_CRAFT_COST);
    if (c.parties_finies === 0 && c.forges > offertes) {
      s.push({ cle: "sans-partie", gravite: "forte", texte: "A forgé sans avoir terminé une seule partie contre un joueur" });
    } else if (c.parties_finies > 0 && c.victoires_verifiees === 0 && c.forges > offertes) {
      s.push({ cle: "sans-victoire", gravite: "moyenne", texte: "A forgé sans aucune victoire vérifiée par le serveur" });
    }
    if (c.premiere_forge && Date.parse(c.premiere_forge) - Date.parse(c.cree_le) < FORGE_RAPIDE_H * HEURE && c.forges > offertes) {
      s.push({ cle: "forge-rapide", gravite: "moyenne", texte: `Première forge moins de ${FORGE_RAPIDE_H} h après l'inscription` });
    }
  }
  if (c.parties_finies >= 3 && c.adversaires_distincts === 1) {
    s.push({ cle: "adversaire-unique", gravite: "moyenne", texte: `${c.parties_finies} parties, toutes contre le même adversaire` });
  }
  if (c.comptes_meme_connexion >= GRAPPE_FORTE) {
    s.push({ cle: "grappe", gravite: "forte", texte: `${c.comptes_meme_connexion} autres comptes sur la même connexion` });
  } else if (c.comptes_meme_connexion >= 2) {
    s.push({ cle: "grappe", gravite: "moyenne", texte: `${c.comptes_meme_connexion} autres comptes sur la même connexion` });
  }
  if (!c.email_confirme) s.push({ cle: "email", gravite: "faible", texte: "E-mail non confirmé" });
  return s.sort((a, b) => POIDS[b.gravite] - POIDS[a.gravite]);
}

export const score = (s: Signal[]) => s.reduce((n, x) => n + POIDS[x.gravite], 0);

export interface CompteJuge extends CompteForge { signaux: Signal[]; score: number }

/** Les comptes des joueurs (personnel écarté), les plus suspects d'abord ;
 *  à score égal, la forge la plus récente d'abord. */
export function classer(comptes: CompteForge[]): CompteJuge[] {
  return comptes
    .filter((c) => !estDuPersonnel(c))
    .map((c) => { const sx = signaux(c); return { ...c, signaux: sx, score: score(sx) }; })
    .sort((a, b) => b.score - a.score || (b.derniere_forge ?? "").localeCompare(a.derniere_forge ?? "") || b.cree_le.localeCompare(a.cree_le));
}

/** Grappes de comptes d'une même connexion, les plus peuplées d'abord. */
export function grappes(comptes: CompteJuge[]): { grappe: string; comptes: number; forges: number }[] {
  const par = new Map<string, { comptes: number; forges: number }>();
  for (const c of comptes) {
    if (!c.grappe) continue;
    const g = par.get(c.grappe) ?? { comptes: 0, forges: 0 };
    g.comptes += 1; g.forges += c.forges;
    par.set(c.grappe, g);
  }
  return [...par].map(([grappe, g]) => ({ grappe, ...g })).sort((a, b) => b.comptes - a.comptes || b.forges - a.forges);
}
