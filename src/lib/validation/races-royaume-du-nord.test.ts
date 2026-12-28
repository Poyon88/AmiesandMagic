// Race « Yétis », ajoutée au **Royaume du Nord** (alliance d'id `Humains`, « Les
// Royaumes Libres ») le 2026-10-31 — le géant des neiges de la faction nordique.
//
// Même arbitrage que Pégases et Sphinx : « Humains » est partagée par les
// quatre factions, la faction GARDE donc son corps 1.15/0.90 et la race n'en déclare
// aucun — c'est la table de pouvoirs qui la distingue.
import { describe, expect, it } from "vitest";
import {
  ALLIANCES,
  KEYWORDS,
  getAllFactionNames,
  getFactionNamesForRace,
  getAllianceForRace,
  getRacesForFaction,
} from "@/lib/card-engine/constants";
import { generateCardStats } from "@/lib/card-engine/generator";
import { RACE_FORMS_FR } from "@/lib/card-engine/race-forms";
import { RACE_ABILITY_RULES } from "@/lib/card-engine/race-abilities";
import { validateRace } from "./alliance-faction";

const FACTION = "Le Royaume du Nord";
const RACE = "Yétis";

const def = () => ALLIANCES["Humains"];
const faction = () => def().factionProfiles?.[FACTION] ?? {};
const profil = () => def().raceProfiles?.[RACE] ?? {};
const pouvoirs = () => Object.keys(profil().likelyKeywords ?? {});

describe("rattachement", () => {
  it("appartient aux Royaumes Libres, sans ambiguïté", () => {
    expect(def().races).toContain(RACE);
    expect(getAllianceForRace(RACE)).toBe("Humains");
  });

  it("n'ouvre QUE Le Royaume du Nord", () => {
    expect(getFactionNamesForRace("Humains", RACE)).toEqual([FACTION]);
  });

  it("porte la faction à quatre races ; Humains, Griffons et Faucons gardent leurs quatre factions", () => {
    expect(getRacesForFaction(FACTION).sort()).toEqual(["Faucons", "Griffons", "Humains", "Yétis"]);
    for (const r of ["Humains", "Griffons", "Faucons"]) {
      expect(getFactionNamesForRace("Humains", r)).toEqual(getAllFactionNames("Humains"));
    }
  });

  it("passe la validation serveur, et seulement dans son alliance", () => {
    expect(validateRace(RACE, "Humains")).toEqual({ ok: true, race: RACE });
    expect(validateRace(RACE, "Nains").ok).toBe(false);
  });
});

describe("la faction GARDE ses stats", () => {
  it("la race ne déclare AUCUN statWeights (il serait mort-né)", () => {
    expect(profil().statWeights).toBeUndefined();
    expect(faction().statWeights).toEqual({ atk: 1.15, def: 0.90 });
  });
});

describe("table de pouvoirs", () => {
  it("le yéti glace, épouvante et écrase", () => {
    expect(pouvoirs()).toEqual(expect.arrayContaining(["Paralysie", "Terreur X", "Piétinement"]));
  });

  it("ne double AUCUN pouvoir de la faction (le poids de faction gagnerait, ligne morte)", () => {
    const duFaction = new Set(Object.keys(faction().likelyKeywords ?? {}));
    expect(pouvoirs().filter((k) => duFaction.has(k))).toEqual([]);
  });

  it("ne recoupe pas l'ombrelle d'alliance, ni ses pouvoirs interdits", () => {
    const f = def().likelyKeywords;
    expect(pouvoirs().filter((k) => f[k] !== undefined)).toEqual([]);
    const interdits = new Set(def().forbiddenKeywords);
    expect(pouvoirs().filter((k) => interdits.has(k))).toEqual([]);
  });

  it("ne cite que des pouvoirs qui EXISTENT", () => {
    expect(pouvoirs().filter((k) => !(k in KEYWORDS))).toEqual([]);
  });

  it("ne vole pas et n'esquive pas", () => {
    expect(RACE_ABILITY_RULES[RACE]?.interdits).toEqual(expect.arrayContaining(["Vol", "Esquive"]));
    for (let i = 0; i < 60; i++) {
      const kws = generateCardStats("Humains", "Unité", "Commune", 5, RACE, FACTION).keywords;
      expect(kws).not.toContain("Vol");
      expect(kws).not.toContain("Esquive");
    }
  });
});

describe("génération et formes", () => {
  it("la génération renvoie la race et des stats non nulles", () => {
    const c = generateCardStats("Humains", "Unité", "Rare", 4, RACE, FACTION);
    expect(c.race).toBe(RACE);
    expect((c.attack ?? 0) + (c.defense ?? 0)).toBeGreaterThan(0);
  });

  it("est déclinée en français", () => {
    expect(RACE_FORMS_FR[RACE]).toMatchObject({ def: "le Yéti", bare: "Yéti", de: "du Yéti", all: "tous les Yétis" });
  });
});
