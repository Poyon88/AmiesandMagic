// Tests des gardes d'entrée serveur (card save / boards / heroes). Fonctions
// pures validées contre la constante ALLIANCES réelle.
import { describe, expect, it } from "vitest";
import { validateAllianceFaction, validateRace } from "./alliance-faction";

// Valeurs stables de ALLIANCES (cf. card-engine/constants.ts, post-refonte) :
//   Hommes-Bêtes — races: Hommes-Loups, Hommes-Ours, Hommes-Félins, Centaures,
//                         Mimis, Hommes-Chiens, Hommes-Renards, Hommes-Cerfs
//                  factions: Cour Pourpre, Enfants de la Lune, Pacte des Griffes,
//                         Harde Sauvage, La Forêt Enchantée (Mimis — ex-« Les
//                         Mignons », faction bonus inerte réactivé et renommé)
describe("validateAllianceFaction", () => {
  it("accepte alliance + faction valides", () => {
    expect(validateAllianceFaction("Hommes-Bêtes", "Le Pacte des Griffes")).toEqual({ ok: true, alliance: "Hommes-Bêtes", faction: "Le Pacte des Griffes" });
  });

  it("rejette une alliance inconnue", () => {
    expect(validateAllianceFaction("Atlantes", null)).toEqual({ ok: false, error: "Alliance invalide" });
  });

  it("rejette une faction sans alliance", () => {
    expect(validateAllianceFaction(null, "Forêt")).toEqual({ ok: false, error: "Faction sans alliance" });
  });

  it("rejette une faction invalide pour l'alliance", () => {
    expect(validateAllianceFaction("Hommes-Bêtes", "FactionBidon")).toEqual({ ok: false, error: "Faction invalide pour cette alliance" });
  });

  it("traite alliance/faction null comme absence", () => {
    expect(validateAllianceFaction(null, null)).toEqual({ ok: true, alliance: null, faction: null });
  });

  it("traite les chaînes vides / blanches comme absence", () => {
    expect(validateAllianceFaction("", "")).toEqual({ ok: true, alliance: null, faction: null });
    expect(validateAllianceFaction("   ", null)).toEqual({ ok: true, alliance: null, faction: null });
  });
});

describe("validateRace", () => {
  it("accepte une race de l'alliance (dont la race ajoutée « Mimis »)", () => {
    expect(validateRace("Centaures", "Hommes-Bêtes")).toEqual({ ok: true, race: "Centaures" });
    expect(validateRace("Mimis", "Hommes-Bêtes")).toEqual({ ok: true, race: "Mimis" });
  });

  it("rejette une race n'appartenant pas à l'alliance donnée", () => {
    expect(validateRace("Centaures", "Élémentaires")).toEqual({ ok: false, error: "Race invalide pour cette alliance" });
  });

  it("sans alliance : accepte une race existant dans une alliance quelconque", () => {
    expect(validateRace("Centaures", null)).toEqual({ ok: true, race: "Centaures" });
  });

  it("sans alliance : rejette une race inconnue partout", () => {
    expect(validateRace("Atlante", null)).toEqual({ ok: false, error: "Race inconnue" });
  });

  it("traite null / chaîne vide comme absence de race", () => {
    expect(validateRace(null, "Hommes-Bêtes")).toEqual({ ok: true, race: null });
    expect(validateRace("", "Hommes-Bêtes")).toEqual({ ok: true, race: null });
  });

  it("rejette une valeur non-string", () => {
    expect(validateRace(123, null)).toEqual({ ok: false, error: "Race invalide" });
  });
});

// Refonte alliances & factions (Phase A) : nouvelles alliances, alliances absorbées,
// nouvelles races et race libre.
describe("refonte alliances & factions", () => {
  it("les alliances absorbées ne sont plus valides", () => {
    expect(validateAllianceFaction("Orcs", null)).toEqual({ ok: false, error: "Alliance invalide" });
    expect(validateAllianceFaction("Hobbits", null)).toEqual({ ok: false, error: "Alliance invalide" });
  });

  it("accepte les nouvelles alliances humaines et leurs factions", () => {
    expect(validateAllianceFaction("EmpireDuMilieu", "Les Lames de l'Ombre")).toEqual({ ok: true, alliance: "EmpireDuMilieu", faction: "Les Lames de l'Ombre" });
    expect(validateAllianceFaction("RoyaumesDuSoleil", "Les Enfants du Soleil")).toEqual({ ok: true, alliance: "RoyaumesDuSoleil", faction: "Les Enfants du Soleil" });
  });

  it("accepte les nouvelles factions des alliances refondues", () => {
    expect(validateAllianceFaction("Elfes", "La Combe Verte").ok).toBe(true);
    expect(validateAllianceFaction("Elfes Noirs", "Les Cohortes Sanglantes").ok).toBe(true);
    expect(validateAllianceFaction("Nains", "Les Inventeurs du Sous-Monde").ok).toBe(true);
  });

  it("La Forêt Enchantée (faction des Mimis) est valide, son ancien nom ne l'est plus", () => {
    expect(validateAllianceFaction("Hommes-Bêtes", "La Forêt Enchantée")).toEqual({ ok: true, alliance: "Hommes-Bêtes", faction: "La Forêt Enchantée" });
    expect(validateAllianceFaction("Hommes-Bêtes", "Les Mignons")).toEqual({ ok: false, error: "Faction invalide pour cette alliance" });
  });

  it("rattache les races absorbées et les nouvelles races à leur alliance", () => {
    expect(validateRace("Orcs", "Elfes Noirs")).toEqual({ ok: true, race: "Orcs" });
    expect(validateRace("Hobbits", "Elfes")).toEqual({ ok: true, race: "Hobbits" });
    expect(validateRace("Gnomes", "Nains")).toEqual({ ok: true, race: "Gnomes" });
    expect(validateRace("Guerriers du Chaos", "Elfes Noirs")).toEqual({ ok: true, race: "Guerriers du Chaos" });
  });

  it("rattache les races ailées Griffons et Faucons aux Royaumes Libres", () => {
    expect(validateRace("Griffons", "Humains")).toEqual({ ok: true, race: "Griffons" });
    expect(validateRace("Faucons", "Humains")).toEqual({ ok: true, race: "Faucons" });
    expect(validateRace("Griffons", "Elfes")).toEqual({ ok: false, error: "Race invalide pour cette alliance" });
  });
});
