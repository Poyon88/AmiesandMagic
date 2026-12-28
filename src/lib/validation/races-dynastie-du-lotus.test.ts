// Race « Qilins », ajoutée à **La Dynastie du Lotus** (alliance `EmpireDuMilieu`) le
// 2026-09-20 — la faction passe de une à deux races.
//
// Quatrième application, le même jour, de l'arbitrage des Nagas : « Humains »
// est partagée par les quatre factions de l'alliance, donc la faction GARDE son corps
// (0.90/1.20) et la race n'en déclare aucun. C'est la table de pouvoirs qui
// fait le qilin : la faction commande et calcule, lui bénit et protège.
import { describe, expect, it } from "vitest";
import {
  ALLIANCES,
  KEYWORDS,
  getFactionNamesForRace,
  getAllianceForRace,
  getRacesForFaction,
} from "@/lib/card-engine/constants";
import { generateCardStats } from "@/lib/card-engine/generator";
import { RACE_FORMS_FR } from "@/lib/card-engine/race-forms";
import { validateRace } from "./alliance-faction";

const FACTION = "La Dynastie du Lotus";

const def = () => ALLIANCES["EmpireDuMilieu"];
const faction = () => def().factionProfiles?.[FACTION] ?? {};
const qilins = () => def().raceProfiles?.["Qilins"] ?? {};
const pouvoirs = () => Object.keys(qilins().likelyKeywords ?? {});

describe("rattachement", () => {
  it("appartient à l'Empire du Milieu, sans ambiguïté", () => {
    expect(def().races).toContain("Qilins");
    expect(getAllianceForRace("Qilins")).toBe("EmpireDuMilieu");
  });

  it("n'ouvre QUE La Dynastie du Lotus", () => {
    expect(getFactionNamesForRace("EmpireDuMilieu", "Qilins")).toEqual([FACTION]);
  });

  it("porte la faction à deux races, sans toucher aux trois autres", () => {
    expect(getRacesForFaction(FACTION)).toEqual(["Humains", "Qilins"]);
    expect(getRacesForFaction("Les Hordes des Steppes")).toEqual(["Humains"]);
    expect(getRacesForFaction("Les Lames de l'Ombre")).toEqual(["Humains", "Tengu", "Oni"]);
    expect(getRacesForFaction("Les Défenseurs d'Ivoire")).toEqual(["Humains", "Nagas"]);
  });

  it("chaque race de l'alliance a son groupe — aucune n'est orpheline de faction", () => {
    // L'alliance n'a plus de groupe « all » : une race déclarée sans entrée dans
    // `factions` n'ouvrirait AUCUN faction, en silence.
    for (const race of def().races) {
      expect(getFactionNamesForRace("EmpireDuMilieu", race).length, race).toBeGreaterThan(0);
    }
  });

  it("passe la validation serveur, et seulement dans son alliance", () => {
    expect(validateRace("Qilins", "EmpireDuMilieu")).toEqual({ ok: true, race: "Qilins" });
    expect(validateRace("Qilins", "Elfes").ok).toBe(false);
  });
});

describe("la faction GARDE ses stats — la race n'en déclare aucune", () => {
  it("les Qilins ne déclarent AUCUN statWeights", () => {
    // La cascade est `factionStatW ?? raceStatW` : un choix d'OBJET ENTIER. Tout
    // gabarit posé ici serait mort-né sans le moindre avertissement.
    expect(qilins().statWeights).toBeUndefined();
  });

  it("la faction, elle, garde bien les siens — et ce corps défensif sied au qilin", () => {
    expect(faction().statWeights).toEqual({ atk: 0.90, def: 1.20 });
    const moy = (champ: "attack" | "defense") => {
      let t = 0;
      for (let i = 0; i < 200; i++) t += generateCardStats("EmpireDuMilieu", "Unité", "Rare", 10, "Qilins", FACTION)[champ] ?? 0;
      return t / 200;
    };
    expect(moy("defense")).toBeGreaterThan(moy("attack"));
  });
});

describe("table de pouvoirs — la faction calcule, le qilin bénit", () => {
  it("guérit, protège, et tire sa force de ce qu'aucun sang n'ait coulé", () => {
    expect(pouvoirs()).toEqual(expect.arrayContaining(["Bénédiction", "Bouclier", "Pureté +X/+Y"]));
  });

  it("ne double AUCUN pouvoir de la faction", () => {
    const duFaction = new Set(Object.keys(faction().likelyKeywords ?? {}));
    expect(pouvoirs().filter((k) => duFaction.has(k))).toEqual([]);
  });

  it("ne recoupe l'ombrelle d'alliance sur aucun pouvoir", () => {
    // Registre entièrement neuf : la question du dépassement ne se pose pas, et
    // ce test le verrouille (là où il la recouperait, il devrait la dépasser).
    const alliance = def().likelyKeywords;
    expect(pouvoirs().filter((k) => alliance[k] !== undefined)).toEqual([]);
  });

  it("ne marche sur aucune autre race de l'alliance", () => {
    // En particulier les Nagas, l'autre race mystique : eux veillent et
    // contre-lancent, lui soigne et protège.
    const ailleurs = new Set(
      Object.entries(def().raceProfiles ?? {})
        .filter(([r]) => r !== "Qilins")
        .flatMap(([, p]) => Object.keys(p.likelyKeywords ?? {})),
    );
    expect(pouvoirs().filter((k) => ailleurs.has(k))).toEqual([]);
  });

  it("ne sollicite aucun pouvoir interdit de l'alliance", () => {
    const interdits = new Set(def().forbiddenKeywords);
    expect(pouvoirs().filter((k) => interdits.has(k))).toEqual([]);
  });

  it("ne cite que des pouvoirs qui EXISTENT", () => {
    // Un libellé mal orthographié ne lève aucune erreur : la ligne est morte.
    // « Pureté +X/+Y » est le cas à surveiller — son libellé porte le suffixe.
    expect(pouvoirs().filter((k) => !(k in KEYWORDS))).toEqual([]);
  });
});

describe("génération et formes", () => {
  it("renvoie bien la race et des stats non nulles", () => {
    const c = generateCardStats("EmpireDuMilieu", "Unité", "Rare", 4, "Qilins", FACTION);
    expect(c.race).toBe("Qilins");
    expect((c.attack ?? 0) + (c.defense ?? 0)).toBeGreaterThan(0);
  });

  it("n'est pas dans la liste « Vol garanti » — il marche, il ne vole pas", () => {
    let volants = 0;
    for (let i = 0; i < 60; i++) {
      if (generateCardStats("EmpireDuMilieu", "Unité", "Commune", 3, "Qilins", FACTION).keywords?.includes("Vol")) volants++;
    }
    expect(volants).toBeLessThan(10);
  });

  it("est décliné en français", () => {
    expect(RACE_FORMS_FR["Qilins"]).toMatchObject({ def: "le Qilin", bare: "Qilin", de: "du Qilin" });
  });
});
