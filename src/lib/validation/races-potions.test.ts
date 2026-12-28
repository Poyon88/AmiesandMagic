// Race Potions (2026-12-19) : une race faite d'ACTIONS — chaque carte symbolise
// l'effet d'une potion magique. D'abord rangée chez les Mercenaires (hors
// quota), elle appartient depuis le 2026-12-24 au réservoir UNIVERSEL : sans
// alliance, sans faction, générée seulement en Action.
import { describe, expect, it } from "vitest";
import {
  ALLIANCES,
  RACES_ACTIONS_SEULEMENT,
  compteCommeMercenaire,
  getFactionNamesForRace,
  getAllianceForRace,
} from "@/lib/card-engine/constants";
import { sanitizeBrief, type CardBrief } from "@/lib/card-engine/brief";
import { affinite, planBatch, poidsAction, seededRng } from "@/lib/card-engine/brief-generator";
import { ABILITIES } from "@/lib/game/abilities";
import { RACE_FORMS_FR } from "@/lib/card-engine/race-forms";
import { RACE_VISUALS } from "@/lib/ai/race-visuals";
import { decksEtFormats } from "@/lib/regles/chapitres/10-decks-formats";
import { contexteCourant } from "@/lib/regles/livret";
import { validateRace } from "./alliance-faction";
import fr from "../../../messages/fr.json";
import en from "../../../messages/en.json";

const merc = () => ALLIANCES["Universel"];
const profil = () => merc().raceProfiles?.["Potions"] ?? {};
const nom = (id: string) => ABILITIES[id]?.creature?.label ?? ABILITIES[id]?.label ?? "";

const lot = (over: Partial<CardBrief> = {}) => sanitizeBrief({
  count: 120, alliance: "Universel", races: ["Potions"], types: { "Unité": 1, "Action": 1 },
  rarities: { Commune: 2, "Peu Commune": 1, Rare: 1, "Épique": 1 }, abilities: [], triggers: [], additionalCosts: [],
  gender: { M: 50, F: 50, O: 0 }, ...over,
}).brief;

describe("rattachement", () => {
  it("appartient à Universel, sans faction, et plus aux Mercenaires", () => {
    expect(merc().races).toContain("Potions");
    expect(ALLIANCES["Mercenaires"].races).not.toContain("Potions");
    expect(getAllianceForRace("Potions")).toBe("Universel");
    expect(getFactionNamesForRace("Universel", "Potions")).toEqual([]);
  });

  it("passe la validation serveur, y compris hors de son alliance (pool neutre)", () => {
    expect(validateRace("Potions", "Universel")).toEqual({ ok: true, race: "Potions" });
    expect(validateRace("Potions", "Elfes")).toEqual({ ok: true, race: "Potions" });
  });

  it("est féminine, décrite pour l'illustration et traduite", () => {
    expect(RACE_FORMS_FR["Potions"].def).toBe("la Potion");
    expect(RACE_FORMS_FR["Potions"].all).toBe("toutes les Potions");
    expect(RACE_VISUALS["Potions"]).toMatch(/potion/);
    expect(fr.vocab.races["Potions" as keyof typeof fr.vocab.races]).toBe("Potions");
    expect(en.vocab.races_forms["Potions" as keyof typeof en.vocab.races_forms]).toMatchObject({ one: "a Potion" });
  });
});

describe("une race d'actions", () => {
  it("n'a ni gabarit ni capacités d'unité, seulement un profil d'actions", () => {
    expect(profil().statWeights).toBeUndefined();
    expect(profil().likelyKeywords).toBeUndefined();
    expect(Object.keys(profil().actionKeywords ?? {}).length).toBeGreaterThan(0);
    expect(RACES_ACTIONS_SEULEMENT).toContain("Potions");
  });

  it("chaque libellé du profil désigne une capacité de sort existante", () => {
    const libelles = new Set(Object.values(ABILITIES).filter((a) => a.spell).map((a) => a.creature?.label ?? a.label));
    for (const l of Object.keys(profil().actionKeywords ?? {})) expect(libelles.has(l), l).toBe(true);
  });

  it("le générateur ne fait jamais d'Unité Potion", () => {
    for (const s of [1, 2, 3]) {
      for (const races of [["Potions"], [] as string[], ["Potions", "Ogres"]]) {
        const { cards } = planBatch(lot({ races } as Partial<CardBrief>), seededRng(s));
        for (const c of cards.filter((c) => c.type === "Unité")) expect(c.race).not.toBe("Potions");
      }
    }
  });

  it("un lot de Potions seules laisse ses Unités sans race, avec un avertissement", () => {
    const { cards, warnings } = planBatch(lot(), seededRng(4));
    const unites = cards.filter((c) => c.type === "Unité");
    expect(unites.length).toBeGreaterThan(0);
    for (const c of unites) expect(c.race).toBeNull();
    expect(warnings.some((w) => w.includes("Potions"))).toBe(true);
  });

  it("les Actions Potions tirent leurs capacités dans le profil de la potion", () => {
    const profiles = new Set(Object.keys(profil().actionKeywords ?? {}));
    const part = (race: string) => {
      let dans = 0, total = 0;
      for (const s of [5, 6, 7, 8]) {
        const { cards } = planBatch(lot({ races: [race], types: { "Action": 1 } } as Partial<CardBrief>), seededRng(s));
        for (const c of cards) for (const id of c.abilities) { total++; if (profiles.has(nom(id))) dans++; }
      }
      return dans / total;
    };
    // Sans profil (Ogres), ces capacités ne sortent qu'à la marge. Avec, elles
    // font près de la moitié du tirage : le hors-profil garde sa part
    // (PART_HORS_PROFIL) et 30 % du lot reçoit une capacité à choix.
    const potions = part("Potions"), ogres = part("Ogres");
    expect(potions).toBeGreaterThan(0.4);
    expect(potions).toBeGreaterThan(ogres * 2);
  });

  it("le profil d'actions suit la race hors de son alliance", () => {
    expect(poidsAction({ alliance: "Elfes", race: "Potions" }, "Guérison X")).toBe(0.6);
  });

  it("sans profil d'actions de race, rien ne change : l'ombrelle d'alliance", () => {
    for (const [alliance, race] of [["Nains", "Nains"], ["Elfes", "Fées"], ["Mercenaires", "Dragons"], ["Mercenaires", null]] as const) {
      for (const [label, w] of Object.entries(ALLIANCES[alliance].likelyKeywords)) {
        expect(poidsAction({ alliance, race }, label), `${alliance}/${race}/${label}`).toBe(w);
      }
    }
    const c = { index: 0, type: "Action" as const, rarity: "Rare", mana: 3, alliance: "Nains", race: "Nains", faction: null, gender: "neutre", abilities: [], locked: [], modes: {}, cost: null, composes: [] };
    expect(affinite(c as never, "impact")).toBe(ALLIANCES["Nains"].likelyKeywords["Impact X"] ?? 0.12);
  });
});

describe("quota Mercenaires", () => {
  it("une Potion Universel ne compte pas ; tout Mercenaire compte, sans exception de race", () => {
    expect(compteCommeMercenaire({ alliance: "Universel" })).toBe(false);
    expect(compteCommeMercenaire({ alliance: "Mercenaires" })).toBe(true);
    expect(compteCommeMercenaire({ alliance: "Elfes" })).toBe(false);
  });

  it("le livret range les Potions dans Universel, sans limite de nombre", () => {
    const texte = decksEtFormats.texte(contexteCourant());
    expect(texte).toMatch(/Universel.*Potions.*sans limite de nombre/);
    expect(texte).not.toMatch(/ne comptent pas dans cette limite/);
  });
});
