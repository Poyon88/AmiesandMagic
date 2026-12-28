import { describe, it, expect } from "vitest";
import { ALLIANCES, getAllianceForRace, getFactionNamesForRace, getAllianceDisplayName } from "@/lib/card-engine/constants";
import { validateRace, validateAllianceFaction } from "./alliance-faction";

// 2026-12-28 : la race « Guerriers du Chaos » est fondue dans « Humains », et
// l'alliance d'id `LegionsDechues` s'affiche « Les Légions Déchues ».
describe("Humains des Légions Déchues", () => {
  it("l'alliance porte son nouveau nom", () => {
    expect(getAllianceDisplayName("LegionsDechues")).toBe("Les Légions Déchues");
  });

  it("la race disparue n'est plus déclarée nulle part", () => {
    for (const def of Object.values(ALLIANCES)) expect(def.races).not.toContain("Guerriers du Chaos");
    expect(validateRace("Guerriers du Chaos", "LegionsDechues").ok).toBe(false);
  });

  it("les Humains y sont admis, dans La Garde Damnée et elle seule", () => {
    expect(validateRace("Humains", "LegionsDechues")).toEqual({ ok: true, race: "Humains" });
    expect(getFactionNamesForRace("LegionsDechues", "Humains")).toEqual(["La Garde Damnée"]);
    expect(validateAllianceFaction("LegionsDechues", "La Garde Damnée").ok).toBe(true);
  });

  it("l'alliance d'ORIGINE des Humains reste les Royaumes Libres", () => {
    // « Humains » est déclarée par quatre alliances, dont la dernière du
    // registre : sans règle explicite, c'est elle qui aurait gagné.
    expect(getAllianceForRace("Humains")).toBe("Humains");
  });

  it("les trois alliances humaines d'origine gardent leurs Humains", () => {
    for (const id of ["Humains", "EmpireDuMilieu", "RoyaumesDuSoleil"]) expect(ALLIANCES[id].races).toContain("Humains");
  });
});
