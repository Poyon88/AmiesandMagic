// Race « Insectes », ajoutée à **La Forêt Enchantée** (alliance d'id
// `Hommes-Bêtes`, « La Meute ») le 2026-09-13 — la faction passe des seuls Mimis à
// deux races.
//
// Arbitrage des Ghoules : la faction GARDE ses `statWeights`, la race n'en déclare
// aucun. Les Mimis n'ont aucun profil de race — la Meute n'en avait aucun avant
// celui-ci — et céder le gabarit de la faction les aurait renvoyés à l'ombrelle de
// alliance (1.20/1.00 au lieu de 0.85/0.90). C'est la table de pouvoirs, qui se
// comble pouvoir par pouvoir, qui fait l'insecte.
import { describe, expect, it } from "vitest";
import {
  ALLIANCES,
  RACES_TRANSVERSES,
  getAllFactionNames,
  getAssignableRaces,
  getFactionNamesForRace,
  getAllianceForRace,
  getRacesForFaction,
  getTransverseRaceProfile,
} from "@/lib/card-engine/constants";
import { generateCardStats } from "@/lib/card-engine/generator";
import { RACE_FORMS_FR } from "@/lib/card-engine/race-forms";
import { validateRace } from "./alliance-faction";

const def = () => ALLIANCES["Hommes-Bêtes"];
const faction = () => def().factionProfiles?.["La Forêt Enchantée"] ?? {};
const insectes = () => def().raceProfiles?.["Insectes"] ?? {};

describe("rattachement", () => {
  it("appartient à la Meute, sans ambiguïté", () => {
    expect(def().races).toContain("Insectes");
    expect(getAllianceForRace("Insectes")).toBe("Hommes-Bêtes");
  });

  it("ouvre La Forêt Enchantée ET le Pacte des Griffes (transversal), rien d'autre", () => {
    const factions = getFactionNamesForRace("Hommes-Bêtes", "Insectes");
    expect(factions).toHaveLength(2);
    expect(factions).toEqual(expect.arrayContaining(["La Forêt Enchantée", "Le Pacte des Griffes"]));
  });

  it("porte la faction à deux races, rangée après les Mimis", () => {
    expect(getRacesForFaction("La Forêt Enchantée")).toEqual(["Mimis", "Insectes"]);
  });

  it("passe la validation serveur dans son alliance", () => {
    expect(validateRace("Insectes", "Hommes-Bêtes")).toEqual({ ok: true, race: "Insectes" });
  });
});

// Race TRANSVERSE (demande de l'auteur du 2026-09-13) : assignable à une carte
// de n'importe quelle alliance depuis l'éditeur, comme le pool neutre des
// Mercenaires — la Meute reste son alliance d'ORIGINE (profil, factions, icône).
describe("transversalité", () => {
  it("est déclarée transverse, et la Meute reste son alliance d'origine", () => {
    expect(RACES_TRANSVERSES).toContain("Insectes");
    expect(getAllianceForRace("Insectes")).toBe("Hommes-Bêtes");
  });

  it("est assignable depuis l'éditeur dans TOUTES les alliances", () => {
    for (const f of Object.keys(ALLIANCES)) {
      expect(getAssignableRaces(f), f).toContain("Insectes");
    }
  });

  it("passe la validation serveur dans une autre alliance — là où une race ordinaire est refusée", () => {
    expect(validateRace("Insectes", "Elfes")).toEqual({ ok: true, race: "Insectes" });
    expect(validateRace("Insectes", "Morts-Vivants")).toEqual({ ok: true, race: "Insectes" });
    expect(validateRace("Ghoules", "Elfes").ok).toBe(false);
  });

  it("hors de la Meute, n'ouvre que des factions de l'alliance hôte (ceux qui acceptent toutes les races)", () => {
    const factions = getFactionNamesForRace("Elfes", "Insectes");
    const tous = new Set(getAllFactionNames("Elfes"));
    for (const c of factions) expect(tous.has(c), c).toBe(true);
    expect(factions).not.toContain("La Forêt Enchantée");
  });

  it("garde son profil de pouvoirs hors de son alliance d'origine", () => {
    expect(getTransverseRaceProfile("Insectes")).toBe(ALLIANCES["Hommes-Bêtes"].raceProfiles?.["Insectes"]);
    expect(getTransverseRaceProfile("Ghoules")).toBeUndefined();
    // Génération dans une alliance hôte : la race est conservée et la carte sort.
    const c = generateCardStats("Elfes", "Unité", "Rare", 4, "Insectes");
    expect(c.race).toBe("Insectes");
    expect((c.attack ?? 0) + (c.defense ?? 0)).toBeGreaterThan(0);
  });
});

describe("la faction GARDE ses stats — la race n'en déclare aucune", () => {
  it("les Insectes ne déclarent AUCUN statWeights", () => {
    expect(insectes().statWeights).toBeUndefined();
  });

  it("la faction, elle, garde bien les siens", () => {
    expect(faction().statWeights).toEqual({ atk: 0.85, def: 0.90 });
  });

  it("ne change RIEN pour les Mimis, qui n'ont toujours aucun profil", () => {
    expect(def().raceProfiles?.["Mimis"]).toBeUndefined();
  });

  it("Mimis et Insectes partagent le même corps — c'est l'arbitrage assumé", () => {
    const moy = (race: string, champ: "attack" | "defense") => {
      let t = 0;
      for (let i = 0; i < 200; i++) {
        t += generateCardStats("Hommes-Bêtes", "Unité", "Rare", 10, race, "La Forêt Enchantée")[champ] ?? 0;
      }
      return t / 200;
    };
    const mimi = moy("Mimis", "attack") + moy("Mimis", "defense");
    const ins = moy("Insectes", "attack") + moy("Insectes", "defense");
    expect(Math.abs(ins - mimi)).toBeLessThan(1.5);
  });
});

describe("table de pouvoirs — c'est elle qui fait l'insecte", () => {
  it("empoisonne, pullule, vole et se dérobe", () => {
    const kws = Object.keys(insectes().likelyKeywords ?? {});
    expect(kws).toContain("Poison");
    expect(kws).toContain("Convocations multiples");
    expect(kws).toContain("Vol");
    expect(kws).toContain("Esquive");
  });

  it("ne double AUCUN pouvoir de la faction", () => {
    const duFaction = new Set(Object.keys(faction().likelyKeywords ?? {}));
    expect(Object.keys(insectes().likelyKeywords ?? {}).filter((k) => duFaction.has(k))).toEqual([]);
  });

  it("dépasse l'ombrelle d'alliance partout où elle la recoupe (Vol, Esquive)", () => {
    const alliance = def().likelyKeywords;
    const recoupes: string[] = [];
    for (const [kw, poids] of Object.entries(insectes().likelyKeywords ?? {})) {
      if (alliance[kw] !== undefined) { recoupes.push(kw); expect(poids, kw).toBeGreaterThan(alliance[kw]); }
    }
    expect(recoupes.sort()).toEqual(["Esquive", "Vol"]);
  });

  it("ne sollicite aucun pouvoir interdit de l'alliance", () => {
    const interdits = new Set(def().forbiddenKeywords);
    expect(Object.keys(insectes().likelyKeywords ?? {}).filter((k) => interdits.has(k))).toEqual([]);
  });
});

describe("génération et formes", () => {
  it("renvoie bien la race et des stats non nulles", () => {
    const c = generateCardStats("Hommes-Bêtes", "Unité", "Rare", 4, "Insectes", "La Forêt Enchantée");
    expect(c.race).toBe("Insectes");
    expect((c.attack ?? 0) + (c.defense ?? 0)).toBeGreaterThan(0);
  });

  it("est déclinée en français — masculine, AVEC élision", () => {
    expect(RACE_FORMS_FR["Insectes"]).toMatchObject({
      def: "l'Insecte", bare: "Insecte", de: "de l'Insecte",
    });
  });
});
