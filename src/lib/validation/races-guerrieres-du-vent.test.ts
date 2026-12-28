// Races « Pégases » et « Sphinx », ajoutées aux **Guerrières du Vent** (alliance
// d'id `Humains`, « Les Royaumes Libres ») le 2026-09-20 — le bestiaire du mythe
// grec pour l'ancien faction des Amazones.
//
// Deux faits verrouillés ici :
//   1. le groupe de factions transversal de l'alliance a dû être SCINDÉ (une entrée
//      par race) : avec `appliesTo: "all"`, déclarer ces deux races les aurait
//      ouvertes aux quatre factions en silence. Humains, Griffons et Faucons
//      gardent EXACTEMENT ce qu'ils avaient ;
//   2. arbitrage des Nagas : « Humains » étant partagée par les quatre factions, le
//      faction GARDE son corps 1.15/0.85 et les deux races n'en déclarent aucun —
//      c'est la table de pouvoirs qui les distingue.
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
import { validateRace } from "./alliance-faction";

const FACTION = "Les Guerrières du Vent";
const NOUVELLES = ["Pégases", "Sphinx"] as const;

const def = () => ALLIANCES["Humains"];
const faction = () => def().factionProfiles?.[FACTION] ?? {};
const profil = (race: string) => def().raceProfiles?.[race] ?? {};
const pouvoirs = (race: string) => Object.keys(profil(race).likelyKeywords ?? {});

describe("rattachement", () => {
  it.each(NOUVELLES)("%s appartient aux Royaumes Libres, sans ambiguïté", (race) => {
    expect(def().races).toContain(race);
    expect(getAllianceForRace(race)).toBe("Humains");
  });

  it.each(NOUVELLES)("%s n'ouvre QUE Les Guerrières du Vent", (race) => {
    expect(getFactionNamesForRace("Humains", race)).toEqual([FACTION]);
  });

  it("porte la faction à cinq races, sans en ouvrir aux autres factions", () => {
    expect(getRacesForFaction(FACTION).sort()).toEqual(["Faucons", "Griffons", "Humains", "Pégases", "Sphinx"]);
    // Le Royaume du Nord a gagné les Yétis (cf. races-royaume-du-nord.test.ts).
    for (const c of ["L'Ordre de l'Aube", "La Sublime Porte"]) {
      expect(getRacesForFaction(c).sort(), c).toEqual(["Faucons", "Griffons", "Humains"]);
    }
  });

  it.each(NOUVELLES)("%s passe la validation serveur, et seulement dans son alliance", (race) => {
    expect(validateRace(race, "Humains")).toEqual({ ok: true, race });
    expect(validateRace(race, "Elfes").ok).toBe(false);
  });
});

describe("scission du groupe transversal — rien ne bouge pour les races en place", () => {
  it("l'alliance ne déclare plus AUCUN groupe « all »", () => {
    // C'est lui qui aurait ouvert les quatre factions aux deux nouvelles races.
    expect((def().factions ?? []).some((g) => g.appliesTo === "all" || !g.appliesTo)).toBe(false);
  });

  it.each(["Humains", "Griffons", "Faucons"])("%s garde ses quatre factions, dans l'ordre", (race) => {
    expect(getFactionNamesForRace("Humains", race)).toEqual([
      "Le Royaume du Nord", "L'Ordre de l'Aube", FACTION, "La Sublime Porte",
    ]);
    expect(getFactionNamesForRace("Humains", race)).toEqual(getAllFactionNames("Humains"));
  });

  it("chaque race déclarée a bien son groupe — aucune n'est orpheline de faction", () => {
    // Le piège INVERSE : sans groupe « all », une race ajoutée à `races` sans
    // entrée dans `factions` n'ouvrirait plus aucune faction, en silence elle aussi.
    for (const race of def().races) {
      expect(getFactionNamesForRace("Humains", race).length, race).toBeGreaterThan(0);
    }
  });
});

describe("la faction GARDE ses stats — les deux races n'en déclarent aucune", () => {
  it.each(NOUVELLES)("%s ne déclare AUCUN statWeights", (race) => {
    // La cascade est `factionStatW ?? raceStatW` : un choix d'OBJET ENTIER. La faction
    // déclarant les siens, tout gabarit posé ici serait mort-né sans le moindre
    // avertissement. L'omission est la façon de le DIRE.
    expect(profil(race).statWeights).toBeUndefined();
  });

  it("la faction, elle, garde bien les siens", () => {
    expect(faction().statWeights).toEqual({ atk: 1.15, def: 0.85 });
    expect(def().raceProfiles?.["Humains"]).toBeUndefined();
  });
});

describe("tables de pouvoirs", () => {
  it("le pégase vole, fond sur sa proie et vit en harde", () => {
    expect(pouvoirs("Pégases")).toEqual(expect.arrayContaining(["Vol", "Raid", "Loyauté"]));
  });

  it("la sphinx pose l'énigme, lit l'avenir et condamne — sans voler", () => {
    expect(pouvoirs("Sphinx")).toEqual(expect.arrayContaining(["Présage", "Divination", "Malédiction X"]));
    expect(pouvoirs("Sphinx")).not.toContain("Vol");
  });

  it("les deux registres ne se recoupent sur AUCUN pouvoir", () => {
    const sphinx = new Set(pouvoirs("Sphinx"));
    expect(pouvoirs("Pégases").filter((k) => sphinx.has(k))).toEqual([]);
  });

  it.each(NOUVELLES)("%s ne double AUCUN pouvoir de la faction", (race) => {
    // Le poids de faction gagne pouvoir par pouvoir : un doublon serait une ligne
    // morte. Double Attaque, évidente pour un coursier, lui vient donc de la faction.
    const duFaction = new Set(Object.keys(faction().likelyKeywords ?? {}));
    expect(duFaction.has("Double Attaque")).toBe(true);
    expect(pouvoirs(race).filter((k) => duFaction.has(k))).toEqual([]);
  });

  it.each(NOUVELLES)("%s dépasse l'ombrelle d'alliance là où il la recoupe", (race) => {
    const alliance = def().likelyKeywords;
    for (const [kw, poids] of Object.entries(profil(race).likelyKeywords ?? {})) {
      if (alliance[kw] !== undefined) expect(poids, kw).toBeGreaterThan(alliance[kw]);
    }
  });

  it("les recoupements avec l'ombrelle sont bien ceux qu'on croit", () => {
    const f = def().likelyKeywords;
    expect(pouvoirs("Pégases").filter((k) => f[k] !== undefined).sort()).toEqual(["Bénédiction", "Loyauté"]);
    expect(pouvoirs("Sphinx").filter((k) => f[k] !== undefined)).toEqual(["Provocation"]);
  });

  it.each(NOUVELLES)("%s ne sollicite aucun pouvoir interdit de l'alliance", (race) => {
    const interdits = new Set(def().forbiddenKeywords);
    expect(pouvoirs(race).filter((k) => interdits.has(k))).toEqual([]);
  });

  it.each(NOUVELLES)("%s ne cite que des pouvoirs qui EXISTENT", (race) => {
    // Un libellé mal orthographié ne lève aucune erreur : la ligne est morte.
    expect(pouvoirs(race).filter((k) => !(k in KEYWORDS))).toEqual([]);
  });
});

describe("génération et formes", () => {
  it.each(NOUVELLES)("%s : la génération renvoie la race et des stats non nulles", (race) => {
    const c = generateCardStats("Humains", "Unité", "Rare", 4, race, FACTION);
    expect(c.race).toBe(race);
    expect((c.attack ?? 0) + (c.defense ?? 0)).toBeGreaterThan(0);
  });

  it("le pégase et la sphinx volent TOUJOURS", () => {
    // La sphinx ne volait pas d'office ; arbitrage de l'auteur du 2026-10-17 :
    // toute race dessinée avec des ailes reçoit Vol d'office.
    for (let i = 0; i < 60; i++) {
      expect(generateCardStats("Humains", "Unité", "Commune", 3, "Pégases", FACTION).keywords).toContain("Vol");
      expect(generateCardStats("Humains", "Unité", "Commune", 3, "Sphinx", FACTION).keywords).toContain("Vol");
    }
  });

  it("sont déclinées en français", () => {
    expect(RACE_FORMS_FR["Pégases"]).toMatchObject({ def: "le Pégase", bare: "Pégase", de: "du Pégase" });
    // Invariable : pas de « Sphin ».
    expect(RACE_FORMS_FR["Sphinx"]).toMatchObject({ def: "le Sphinx", bare: "Sphinx", de: "du Sphinx" });
  });
});
