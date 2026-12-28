// Rattachement d'un élément à l'édition d'un mois, depuis sa fiche (« Héros du
// mois »). Ce qu'on protège : l'exclusivité — un élément retenu est réservé,
// celui qu'il remplace est libéré, et une édition publiée ne bouge plus.
//
// Supabase est remplacé par une petite base en mémoire qui comprend les
// filtres utilisés par subscription-editions.ts.
import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { affecterEdition, desaffecterEdition } from "../subscription-editions";

type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;

function from(table: string) {
  const rows = () => (tables[table] ??= []);
  const filtres: ((r: Row) => boolean)[] = [];
  let ecriture: { type: "update" | "delete"; patch?: Row } | null = null;
  const q = {
    select: () => q,
    limit: () => q,
    eq: (c: string, v: unknown) => { filtres.push((r) => r[c] === v); return q; },
    neq: (c: string, v: unknown) => { filtres.push((r) => r[c] !== v); return q; },
    is: (c: string, v: unknown) => { filtres.push((r) => (r[c] ?? null) === v); return q; },
    not: (c: string, _op: string, v: unknown) => { filtres.push((r) => (r[c] ?? null) !== v); return q; },
    update: (patch: Row) => { ecriture = { type: "update", patch }; return q; },
    delete: () => { ecriture = { type: "delete" }; return q; },
    upsert: async (row: Row, { onConflict }: { onConflict: string }) => {
      const existante = rows().find((r) => r[onConflict] === row[onConflict]);
      if (existante) Object.assign(existante, row); else rows().push({ ...row });
      return { error: null };
    },
    maybeSingle: async () => ({ data: rows().find((r) => filtres.every((f) => f(r))) ?? null }),
    then: (ok: (v: { data: Row[]; error: null }) => unknown) => {
      const touchees = rows().filter((r) => filtres.every((f) => f(r)));
      if (ecriture?.type === "update") touchees.forEach((r) => Object.assign(r, ecriture!.patch));
      if (ecriture?.type === "delete") tables[table] = rows().filter((r) => !touchees.includes(r));
      return ok({ data: touchees, error: null });
    },
  };
  return q;
}
const db = { from } as unknown as SupabaseClient;

const heros = (id: number) => tables.heroes.find((h) => h.id === id)!;
const edition = (month: string) => tables.subscription_editions.find((e) => e.month === month);

beforeEach(() => {
  tables = {
    heroes: [
      { id: 1, rarity: "Peu Commune", alliance: "Elfes", subscription_only: false },
      { id: 2, rarity: "Peu Commune", alliance: "Elfes", subscription_only: false },
      { id: 3, rarity: "Peu Commune", alliance: "Nains", subscription_only: false },
      { id: 4, rarity: "Rare", alliance: "Elfes", subscription_only: false },
    ],
    game_boards: [
      { id: 10, rarity: "Peu Commune", alliance: "Elfes", faction: "Sylvains", subscription_only: false },
      { id: 11, rarity: "Peu Commune", alliance: "Elfes", faction: null, subscription_only: false },
    ],
    card_backs: [
      { id: 20, rarity: "Peu Commune", alliance: "Elfes", faction: "Sylvains", subscription_only: false },
      { id: 21, rarity: "Peu Commune", alliance: "Elfes", faction: null, subscription_only: false },
      { id: 22, rarity: "Peu Commune", alliance: "Elfes", faction: "Les Elfes de Lumière", subscription_only: false },
    ],
    user_card_back_prints: [],
    hero_prints: [],
    user_board_prints: [],
    subscription_editions: [],
  };
});

describe("affecter un héros au mois", () => {
  it("crée l'édition à l'alliance du héros et le réserve à l'abonnement", async () => {
    expect(await affecterEdition(db, "hero_id", 1, "2027-01-01")).toBeNull();
    expect(edition("2027-01-01")).toMatchObject({ hero_id: 1, alliance: "Elfes" });
    expect(heros(1).subscription_only).toBe(true);
  });

  it("remplace le héros déjà choisi, qui retourne au catalogue normal", async () => {
    await affecterEdition(db, "hero_id", 1, "2027-01-01");
    expect(await affecterEdition(db, "hero_id", 2, "2027-01-01")).toBeNull();
    expect(edition("2027-01-01")?.hero_id).toBe(2);
    expect(heros(1).subscription_only).toBe(false);
    expect(heros(2).subscription_only).toBe(true);
  });

  it("changer de mois : le héros quitte l'ancienne édition", async () => {
    await affecterEdition(db, "hero_id", 1, "2027-01-01");
    expect(await affecterEdition(db, "hero_id", 1, "2027-02-01")).toBeNull();
    expect(edition("2027-01-01")?.hero_id).toBeNull();
    expect(edition("2027-02-01")?.hero_id).toBe(1);
  });

  it("refuse un héros d'une autre alliance que les éléments déjà retenus", async () => {
    await affecterEdition(db, "board_id", 10, "2027-01-01"); // plateau Elfes
    expect(await affecterEdition(db, "hero_id", 3, "2027-01-01")).toMatch(/alliance Elfes/);
    expect(heros(3).subscription_only).toBe(false);
  });

  it("refuse un héros qui n'est pas Peu Commun, ou déjà détenu par un joueur", async () => {
    expect(await affecterEdition(db, "hero_id", 4, "2027-01-01")).toMatch(/Peu Commun/);
    tables.hero_prints.push({ id: 1, hero_id: 1, owner_id: "joueur" });
    expect(await affecterEdition(db, "hero_id", 1, "2027-01-01")).toMatch(/déjà détenu/);
  });

  it("une édition PUBLIÉE ne se modifie plus, ni en entrée ni en sortie", async () => {
    await affecterEdition(db, "hero_id", 1, "2027-01-01");
    edition("2027-01-01")!.published_at = "2026-12-20T10:00:00Z";
    expect(await affecterEdition(db, "hero_id", 2, "2027-01-01")).toMatch(/publiée/);
    expect(await affecterEdition(db, "hero_id", 1, "2027-02-01")).toMatch(/déjà publiée/);
    expect(await desaffecterEdition(db, "hero_id", 1)).toMatch(/publiée/);
    expect(heros(1).subscription_only).toBe(true);
  });

  it("mois mal formé : refusé", async () => {
    expect(await affecterEdition(db, "hero_id", 1, "2027-01-15")).toMatch(/mois invalide/);
  });
});

describe("retirer un héros du mois", () => {
  it("le sort de son édition et le rend au catalogue normal", async () => {
    await affecterEdition(db, "hero_id", 1, "2027-01-01");
    expect(await desaffecterEdition(db, "hero_id", 1)).toBeNull();
    expect(edition("2027-01-01")?.hero_id).toBeNull();
    expect(heros(1).subscription_only).toBe(false);
  });
});

describe("plateaux et dos du mois", () => {
  it("un plateau se rattache comme un héros, et perd ses exemplaires libres", async () => {
    tables.user_board_prints.push({ id: 1, board_id: 10, owner_id: null }, { id: 2, board_id: 10, owner_id: null });
    expect(await affecterEdition(db, "board_id", 10, "2027-01-01")).toBeNull();
    expect(edition("2027-01-01")).toMatchObject({ board_id: 10, alliance: "Elfes" });
    expect(tables.game_boards[0].subscription_only).toBe(true);
    // Aucun exemplaire ne doit rester attribuable ou vendable hors abonnement.
    expect(tables.user_board_prints).toEqual([]);
  });

  it("héros puis plateau de la même alliance : une seule édition, complète à deux tiers", async () => {
    await affecterEdition(db, "hero_id", 1, "2027-01-01");
    expect(await affecterEdition(db, "board_id", 10, "2027-01-01")).toBeNull();
    expect(edition("2027-01-01")).toMatchObject({ hero_id: 1, board_id: 10, alliance: "Elfes" });
  });

  it("un plateau sans alliance n'entre pas dans une édition", async () => {
    tables.game_boards[0].alliance = null;
    expect(await affecterEdition(db, "board_id", 10, "2027-01-01")).toMatch(/doit avoir une alliance/);
  });
});

describe("faction du plateau du mois", () => {
  it("un plateau sans faction n'entre pas dans une édition", async () => {
    expect(await affecterEdition(db, "board_id", 11, "2027-01-01")).toMatch(/doit avoir une faction/);
    expect(edition("2027-01-01")).toBeUndefined();
  });

  it("refuse un plateau d'une autre faction que le héros déjà retenu, et l'inverse", async () => {
    heros(1).faction = "Les Elfes de Lumière";
    expect(await affecterEdition(db, "hero_id", 1, "2027-01-01")).toBeNull();
    expect(await affecterEdition(db, "board_id", 10, "2027-01-01")).toMatch(/faction Les Elfes de Lumière/);

    heros(2).faction = "Les Elfes de Lumière";
    expect(await affecterEdition(db, "board_id", 10, "2027-02-01")).toBeNull();
    expect(await affecterEdition(db, "hero_id", 2, "2027-02-01")).toMatch(/faction Sylvains/);
  });

  it("accepte un héros de la même faction, ou sans faction", async () => {
    heros(1).faction = "Sylvains";
    expect(await affecterEdition(db, "board_id", 10, "2027-01-01")).toBeNull();
    expect(await affecterEdition(db, "hero_id", 1, "2027-01-01")).toBeNull();
    expect(await affecterEdition(db, "hero_id", 2, "2027-01-01")).toBeNull();
  });
});

describe("faction du dos du mois", () => {
  it("un dos sans faction n'entre pas dans une édition", async () => {
    expect(await affecterEdition(db, "card_back_id", 21, "2027-01-01")).toMatch(/doit avoir une faction/);
  });

  it("plateau et dos d'une même édition sont de la même faction", async () => {
    expect(await affecterEdition(db, "board_id", 10, "2027-01-01")).toBeNull();
    expect(await affecterEdition(db, "card_back_id", 22, "2027-01-01")).toMatch(/plateau est de la faction Sylvains, le dos de carte de la faction Les Elfes de Lumière/);
    expect(await affecterEdition(db, "card_back_id", 20, "2027-01-01")).toBeNull();
    expect(edition("2027-01-01")).toMatchObject({ board_id: 10, card_back_id: 20 });
  });
});
