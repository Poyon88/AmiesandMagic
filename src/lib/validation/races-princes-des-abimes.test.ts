// Races « Rejetons du Néant » et « Bêtes Abyssales », ajoutées aux **Princes
// des Abîmes** (alliance d'id `Elfes Noirs`, « Les Légions du Chaos ») le
// 2026-12-01. Le clan passe de 1 à 3 races.
//
// Même arbitrage que les Yétis : le clan GARDE son corps 1.35/0.80 et les deux
// races n'en déclarent aucun — c'est la table de pouvoirs qui les distingue.
import { describe, expect, it } from "vitest";
import {
  ALLIANCES,
  KEYWORDS,
  getClanNamesForRace,
  getAllianceForRace,
  getRacesForClan,
} from "@/lib/card-engine/constants";
import { generateCardStats } from "@/lib/card-engine/generator";
import { RACE_FORMS_FR } from "@/lib/card-engine/race-forms";
import { RACE_ABILITY_RULES } from "@/lib/card-engine/race-abilities";
import { validateRace } from "./alliance-clan";

const ALLIANCE = "Elfes Noirs";
const CLAN = "Les Princes des Abîmes";
const RACES = ["Rejetons du Néant", "Bêtes Abyssales"] as const;

const def = () => ALLIANCES[ALLIANCE];
const clan = () => def().clanProfiles?.[CLAN] ?? {};
const pouvoirs = (race: string) => Object.keys(def().raceProfiles?.[race]?.likelyKeywords ?? {});

describe("rattachement", () => {
  it("le clan compte trois races, le Démon compris", () => {
    expect(getRacesForClan(CLAN).sort()).toEqual(["Bêtes Abyssales", "Démons", "Rejetons du Néant"]);
  });

  it.each(RACES)("%s appartient aux Légions du Chaos et n'ouvre QUE Les Princes des Abîmes", (race) => {
    expect(def().races).toContain(race);
    expect(getAllianceForRace(race)).toBe(ALLIANCE);
    expect(getClanNamesForRace(ALLIANCE, race)).toEqual([CLAN]);
  });

  it.each(RACES)("%s passe la validation serveur, et seulement dans sa faction", (race) => {
    expect(validateRace(race, ALLIANCE)).toEqual({ ok: true, race });
    expect(validateRace(race, "Nains").ok).toBe(false);
  });

  it("les autres clans de la faction ne bougent pas", () => {
    expect(getClanNamesForRace(ALLIANCE, "Orcs")).toEqual(["Les Cohortes Sanglantes"]);
    expect(getClanNamesForRace(ALLIANCE, "Démons")).toEqual([CLAN]);
  });
});

describe("le clan GARDE ses stats", () => {
  it.each(RACES)("%s ne déclare AUCUN statWeights", (race) => {
    expect(def().raceProfiles?.[race]?.statWeights).toBeUndefined();
    expect(clan().statWeights).toEqual({ atk: 1.35, def: 0.80 });
  });
});

describe("tables de pouvoirs", () => {
  it("le Rejeton du Néant est insaisissable, la Bête Abyssale écrase et engloutit", () => {
    expect(pouvoirs("Rejetons du Néant")).toEqual(expect.arrayContaining(["Éthérée", "Esquive", "Dédoublement"]));
    expect(pouvoirs("Bêtes Abyssales")).toEqual(expect.arrayContaining(["Piétinement", "Dévoration X", "Régénération X"]));
  });

  it("les deux tables ne se recoupent pas", () => {
    const a = new Set(pouvoirs("Rejetons du Néant"));
    expect(pouvoirs("Bêtes Abyssales").filter((k) => a.has(k))).toEqual([]);
  });

  it.each(RACES)("%s ne double aucun pouvoir du clan, de l'ombrelle de faction, ni un pouvoir interdit", (race) => {
    const duClan = new Set(Object.keys(clan().likelyKeywords ?? {}));
    const f = def().likelyKeywords;
    const interdits = new Set([...def().forbiddenKeywords, ...(RACE_ABILITY_RULES[race]?.interdits ?? [])]);
    expect(pouvoirs(race).filter((k) => duClan.has(k) || f[k] !== undefined || interdits.has(k))).toEqual([]);
  });

  it.each(RACES)("%s ne cite que des pouvoirs qui EXISTENT", (race) => {
    expect(pouvoirs(race).filter((k) => !(k in KEYWORDS))).toEqual([]);
  });

  it.each(RACES)("%s ne vole jamais, malgré le Vol du clan", (race) => {
    expect(RACE_ABILITY_RULES[race]?.interdits).toContain("Vol");
    for (let i = 0; i < 60; i++) {
      expect(generateCardStats(ALLIANCE, "Unité", "Commune", 5, race, CLAN).keywords).not.toContain("Vol");
    }
  });
});

describe("génération et formes", () => {
  it.each(RACES)("%s : la génération renvoie la race et des stats non nulles", (race) => {
    const c = generateCardStats(ALLIANCE, "Unité", "Rare", 4, race, CLAN);
    expect(c.race).toBe(race);
    expect((c.attack ?? 0) + (c.defense ?? 0)).toBeGreaterThan(0);
  });

  it("sont déclinées en français", () => {
    expect(RACE_FORMS_FR["Rejetons du Néant"]).toMatchObject({ def: "le Rejeton du Néant", de: "du Rejeton du Néant", all: "tous les Rejetons du Néant" });
    expect(RACE_FORMS_FR["Bêtes Abyssales"]).toMatchObject({ def: "la Bête Abyssale", de: "de la Bête Abyssale", all: "toutes les Bêtes Abyssales" });
  });
});
