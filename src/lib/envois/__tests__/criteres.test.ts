// Sélection des destinataires : périodes, critères, combinaison, garde-fous.
import { describe, expect, it } from "vitest";
import { assainirCondition, assainirSelection, libelleCondition, resoudreSelection, type Joueur, type SourceDonnees } from "../criteres";
import { bornes } from "../periodes";
import { SELECTION_VIDE, type Condition, type Selection } from "../types";

const MAINTENANT = new Date("2026-12-09T15:00:00Z"); // un mercredi

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [A, B, C, ADMIN, BANNI] = [1, 2, 3, 4, 5].map(id);

const JOUEURS: Joueur[] = [
  { id: A, username: "alba", role: "player", created_at: "2026-01-10T00:00:00Z", last_sign_in_at: "2026-12-08T10:00:00Z", suspendu: false, starter_alliance: "Elfes" },
  { id: B, username: "boris", role: "player", created_at: "2026-11-20T00:00:00Z", last_sign_in_at: "2026-10-01T10:00:00Z", suspendu: false, starter_alliance: "Nains" },
  { id: C, username: "cleo", role: "player", created_at: "2026-12-02T00:00:00Z", last_sign_in_at: null, suspendu: false, starter_alliance: null },
  { id: ADMIN, username: "zed", role: "admin", created_at: "2025-01-01T00:00:00Z", last_sign_in_at: "2026-12-09T10:00:00Z", suspendu: false, starter_alliance: "Elfes" },
  { id: BANNI, username: "yann", role: "player", created_at: "2026-01-01T00:00:00Z", last_sign_in_at: "2026-12-09T10:00:00Z", suspendu: true, starter_alliance: "Elfes" },
];

type Date_ = Date | null;
const entre = (quand: string, debut: Date_, fin: Date_) => {
  const t = new Date(quand).getTime();
  return (!debut || t >= debut.getTime()) && (!fin || t < fin.getTime());
};

const PAIEMENTS = [
  { user_id: A, type: "gold_pack", amount_cents: 999, quand: "2026-12-03T10:00:00Z" },
  { user_id: A, type: "gold_pack", amount_cents: 1999, quand: "2026-11-15T10:00:00Z" },
  { user_id: B, type: "ticket_pack", amount_cents: 500, quand: "2026-12-05T10:00:00Z" },
  { user_id: ADMIN, type: "gold_pack", amount_cents: 999, quand: "2026-12-04T10:00:00Z" },
  { user_id: BANNI, type: "gold_pack", amount_cents: 999, quand: "2026-12-04T10:00:00Z" },
];
const MATCHS = [
  { player1_id: A, player2_id: B, winner_id: A, quand: "2026-12-08T10:00:00Z" }, // mardi de cette semaine
  { player1_id: A, player2_id: C, winner_id: C, quand: "2026-12-07T00:30:00Z" }, // lundi
  { player1_id: B, player2_id: C, winner_id: B, quand: "2026-12-06T23:00:00Z" }, // dimanche d'avant
];

const SOURCE: SourceDonnees = {
  joueurs: async () => JOUEURS,
  paiements: async (d, f) => PAIEMENTS.filter((p) => entre(p.quand, d, f)),
  abonnes: async () => [B],
  matchs: async (d, f) => MATCHS.filter((m) => entre(m.quand, d, f)),
  decks: async () => [A, A, B],
  portefeuilles: async () => [{ user_id: A, balance: 500, essence: 0 }, { user_id: B, balance: 20, essence: 3000 }],
  orRecu: async () => [{ user_id: A, amount: 100 }, { user_id: A, amount: 50 }, { user_id: C, amount: 10 }],
  encheres: async () => [C],
  tournois: async () => [],
  collection: async () => [A, A, A, B],
};

const cond = (c: Partial<Condition> & Pick<Condition, "critere">): Condition =>
  ({ periode: { type: "toujours" }, min: null, max: null, valeur: null, inverse: false, ...c });
const sel = (s: Partial<Selection>): Selection => ({ ...SELECTION_VIDE, ...s });
const pseudos = async (s: Selection) => (await resoudreSelection(s, SOURCE, MAINTENANT)).joueurs.map((j) => j.username);

describe("périodes", () => {
  it("la semaine en cours commence le lundi à minuit", () => {
    expect(bornes({ type: "semaine_en_cours" }, MAINTENANT).debut?.toISOString()).toBe("2026-12-07T00:00:00.000Z");
    // Un dimanche appartient à la semaine qui s'achève.
    expect(bornes({ type: "semaine_en_cours" }, new Date("2026-12-13T22:00:00Z")).debut?.toISOString()).toBe("2026-12-07T00:00:00.000Z");
  });
  it("le mois précédent s'arrête au 1er du mois en cours, y compris en janvier", () => {
    const b = bornes({ type: "mois_precedent" }, new Date("2027-01-15T00:00:00Z"));
    expect([b.debut?.toISOString(), b.fin?.toISOString()]).toEqual(["2026-12-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"]);
  });
  it("une période absolue inclut son dernier jour entier", () => {
    const b = bornes({ type: "absolue", debut: "2026-12-01", fin: "2026-12-03" }, MAINTENANT);
    expect(b.fin?.toISOString()).toBe("2026-12-04T00:00:00.000Z");
  });
});

describe("critères", () => {
  it("achat d'or ce mois-ci — sans le personnel ni les comptes suspendus", async () => {
    expect(await pseudos(sel({ conditions: [cond({ critere: "achat_or", periode: { type: "mois_en_cours" } })] }))).toEqual(["alba"]);
  });
  it("le personnel entre si on le demande, jamais un compte suspendu", async () => {
    const s = sel({ inclurePersonnel: true, conditions: [cond({ critere: "achat_or", periode: { type: "mois_en_cours" } })] });
    expect(await pseudos(s)).toEqual(["alba", "zed"]);
  });
  it("au moins un match cette semaine", async () => {
    expect(await pseudos(sel({ conditions: [cond({ critere: "matchs_joues", periode: { type: "semaine_en_cours" } })] })))
      .toEqual(["alba", "boris", "cleo"]);
    expect(await pseudos(sel({ conditions: [cond({ critere: "matchs_joues", periode: { type: "semaine_en_cours" }, min: 2 })] })))
      .toEqual(["alba"]);
  });
  it("un maximum seul compte aussi ceux qui sont à zéro", async () => {
    expect(await pseudos(sel({ conditions: [cond({ critere: "possede_deck", max: 1 })] }))).toEqual(["boris", "cleo"]);
  });
  it("inverse : ceux qui ne se sont pas connectés depuis 30 jours, jamais connectés compris", async () => {
    const s = sel({ conditions: [cond({ critere: "derniere_connexion", periode: { type: "derniers_jours", jours: 30 }, inverse: true })] });
    expect(await pseudos(s)).toEqual(["boris", "cleo"]);
  });
  it("euros dépensés, solde, collection, alliance de départ", async () => {
    expect(await pseudos(sel({ conditions: [cond({ critere: "depense_euros", min: 20 })] }))).toEqual(["alba"]);
    expect(await pseudos(sel({ conditions: [cond({ critere: "solde_essence", min: 2000 })] }))).toEqual(["boris"]);
    expect(await pseudos(sel({ conditions: [cond({ critere: "taille_collection", min: 2 })] }))).toEqual(["alba"]);
    expect(await pseudos(sel({ conditions: [cond({ critere: "alliance_depart", valeur: "Nains" })] }))).toEqual(["boris"]);
  });
});

describe("combinaison", () => {
  const joue = cond({ critere: "matchs_joues", periode: { type: "semaine_en_cours" } });
  const abonne = cond({ critere: "abonne_en_cours" });
  it("« tous » exige chaque condition, « au moins un » en accepte une", async () => {
    expect(await pseudos(sel({ mode: "tous", conditions: [joue, abonne] }))).toEqual(["boris"]);
    expect(await pseudos(sel({ mode: "au_moins_un", conditions: [abonne, cond({ critere: "a_encheri" })] }))).toEqual(["boris", "cleo"]);
  });
  it("sans condition, seuls les joueurs ajoutés à la main sont retenus", async () => {
    expect(await pseudos(sel({}))).toEqual([]);
    expect(await pseudos(sel({ ajoutes: [C] }))).toEqual(["cleo"]);
  });
  it("ajouts et retraits à la main : un admin ajouté passe, un suspendu jamais", async () => {
    const r = await resoudreSelection(sel({ conditions: [abonne], ajoutes: [ADMIN, BANNI, id(99)], retires: [B] }), SOURCE, MAINTENANT);
    expect(r.joueurs.map((j) => j.username)).toEqual(["zed"]);
    expect(r.ecartes).toEqual([BANNI, id(99)]);
  });
});

describe("assainissement", () => {
  it("rejette un critère inconnu, y compris un nom d'objet hérité", () => {
    expect(assainirCondition({ critere: "drop_table" })).toBeNull();
    expect(assainirCondition({ critere: "constructor" })).toBeNull();
    expect(assainirCondition(null)).toBeNull();
  });
  it("borne les nombres, remet min et max dans l'ordre, ignore ce qui ne s'applique pas", () => {
    expect(assainirCondition({ critere: "matchs_joues", min: 9, max: 2, periode: { type: "derniers_jours", jours: 99999 }, valeur: "x" }))
      .toEqual({ critere: "matchs_joues", min: 2, max: 9, periode: { type: "derniers_jours", jours: 3650 }, valeur: null, inverse: false });
    // Un critère sans période ni borne les perd.
    expect(assainirCondition({ critere: "abonne_en_cours", min: 5, periode: { type: "mois_en_cours" }, inverse: true }))
      .toEqual({ critere: "abonne_en_cours", min: null, max: null, periode: { type: "toujours" }, valeur: null, inverse: true });
  });
  it("une période illisible retombe sur « depuis toujours », une alliance inconnue annule la condition", () => {
    expect(assainirCondition({ critere: "achat_or", periode: { type: "absolue", debut: "hier", fin: "2026-12-01" } })?.periode)
      .toEqual({ type: "toujours" });
    expect(assainirCondition({ critere: "alliance_depart", valeur: "Atlantes" })).toBeNull();
  });
  it("ne garde que des identifiants de joueur bien formés", () => {
    const s = assainirSelection({ mode: "n'importe", ajoutes: [A, "'; DROP", 3, A], conditions: [{ critere: "tous" }, { critere: "?" }] });
    expect(s).toMatchObject({ mode: "tous", ajoutes: [A], inclurePersonnel: false });
    expect(s.conditions).toHaveLength(1);
  });
});

describe("lecture en clair", () => {
  it.each([
    [cond({ critere: "achat_or", periode: { type: "mois_en_cours" } }), "a fait au moins 1 achat(s) d'or ce mois-ci"],
    [cond({ critere: "matchs_joues", periode: { type: "semaine_en_cours" }, min: 3 }), "a joué au moins 3 match(s) cette semaine (depuis lundi)"],
    [cond({ critere: "derniere_connexion", periode: { type: "derniers_jours", jours: 30 }, inverse: true }), "ne s'est pas connecté sur les 30 derniers jours"],
    [cond({ critere: "depense_euros", min: 10, max: 50, periode: { type: "absolue", debut: "2026-11-01", fin: "2026-11-30" } }), "a dépensé entre 10 et 50 € du 01/11/2026 au 30/11/2026"],
    [cond({ critere: "alliance_depart", valeur: "Elfes" }), "a pour alliance de départ L'Alliance Céleste"],
  ])("%#", (c, attendu) => {
    expect(libelleCondition(c)).toBe(attendu);
  });
});
