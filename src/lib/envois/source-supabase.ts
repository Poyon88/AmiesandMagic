// Lectures réelles derrière les critères de sélection (client service).
//
// Toute lecture de table entière passe par `fetchAllRows` : PostgREST plafonne
// une réponse à 1 000 lignes sans le dire.
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/supabase/fetchAllRows";
import { SUBSCRIPTION_LIVE_STATUSES } from "@/lib/payments/config";
import type { Joueur, SourceDonnees } from "./criteres";

type Borne = Date | null;

export function sourceSupabase(db: SupabaseClient): SourceDonnees {
  /** Lecture paginée d'une table, bornée sur `colonne`. */
  async function lire<T>(table: string, colonnes: string, colonne: string | null, debut: Borne, fin: Borne,
                         filtre?: (q: any) => any): Promise<T[]> {  // eslint-disable-line @typescript-eslint/no-explicit-any
    return fetchAllRows<T>((from, to) => {
      let q = db.from(table).select(colonnes);
      if (colonne && debut) q = q.gte(colonne, debut.toISOString());
      if (colonne && fin) q = q.lt(colonne, fin.toISOString());
      if (filtre) q = filtre(q);
      return q.order("id").range(from, to) as unknown as PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
    }, { label: `Sélection (${table})` });
  }

  let cacheJoueurs: Promise<Joueur[]> | null = null;

  return {
    joueurs() {
      cacheJoueurs ??= (async () => {
        const profils = await lire<{ id: string; username: string; role: string | null; created_at: string | null; starter_alliance: string | null }>(
          "profiles", "id, username, role, created_at, starter_alliance", null, null, null);
        const comptes = new Map<string, { created_at: string; last_sign_in_at: string | null; suspendu: boolean }>();
        for (let page = 1; ; page++) {
          const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
          if (error) throw new Error(`Lecture des comptes : ${error.message}`);
          for (const u of data.users) {
            const jusqu = (u as { banned_until?: string | null }).banned_until;
            comptes.set(u.id, {
              created_at: u.created_at,
              last_sign_in_at: u.last_sign_in_at ?? null,
              suspendu: !!jusqu && new Date(jusqu).getTime() > Date.now(),
            });
          }
          if (data.users.length < 1000) break;
        }
        // Un profil sans compte (supprimé entre-temps) n'est pas un destinataire.
        return profils.flatMap((p) => {
          const c = comptes.get(p.id);
          return c ? [{
            id: p.id, username: p.username, role: p.role ?? "player",
            created_at: c.created_at ?? p.created_at, last_sign_in_at: c.last_sign_in_at,
            suspendu: c.suspendu, starter_alliance: p.starter_alliance,
          }] : [];
        });
      })();
      return cacheJoueurs;
    },
    paiements: (debut, fin) =>
      lire("payments", "id, user_id, type, amount_cents", "created_at", debut, fin, (q) => q.eq("status", "completed")),
    async abonnes() {
      const lignes = await lire<{ user_id: string }>("subscriptions", "id, user_id", null, null, null,
        (q) => q.is("ended_at", null).in("status", SUBSCRIPTION_LIVE_STATUSES as string[]));
      return lignes.map((l) => l.user_id);
    },
    matchs: (debut, fin) =>
      lire("matches", "id, player1_id, player2_id, winner_id", "finished_at", debut, fin, (q) => q.eq("status", "finished")),
    async decks() {
      return (await lire<{ user_id: string }>("decks", "id, user_id", null, null, null)).map((l) => l.user_id);
    },
    async portefeuilles() {
      return fetchAllRows<{ user_id: string; balance: number; essence: number }>((from, to) =>
        db.from("wallets").select("user_id, balance, essence").order("user_id").range(from, to),
        { label: "Sélection (wallets)" });
    },
    orRecu: (debut, fin) =>
      lire("wallet_transactions", "id, user_id, amount", "created_at", debut, fin, 
        // Le remboursement d'une enchère dépassée rend au joueur son propre or :
        // ce n'est pas de l'or « reçu ».
        (q) => q.gt("amount", 0).neq("type", "auction_refund")),
    async encheres(debut, fin) {
      return (await lire<{ bidder_id: string }>("auction_bids", "id, bidder_id", "created_at", debut, fin)).map((l) => l.bidder_id);
    },
    async tournois(debut, fin) {
      return (await lire<{ user_id: string }>("tournament_entries", "id, user_id", "created_at", debut, fin)).map((l) => l.user_id);
    },
    async collection() {
      return (await lire<{ user_id: string }>("user_collections", "id, user_id", null, null, null)).map((l) => l.user_id);
    },
  };
}
