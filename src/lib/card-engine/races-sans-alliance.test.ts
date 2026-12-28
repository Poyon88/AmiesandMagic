// Race SANS alliance (Bâtiments) : assignable partout, tous clans, jamais tirée.
import { describe, expect, it } from "vitest";
import { ALLIANCES, getAllClanNames, getAllRaces, getAssignableRaces, getClanNamesForRace, RACES_SANS_ALLIANCE } from "./constants";
import { validateRace } from "@/lib/validation/alliance-clan";

describe("races sans faction", () => {
  it("Bâtiments est assignable dans chaque faction et acceptée à l'enregistrement", () => {
    for (const alliance of Object.keys(ALLIANCES)) {
      expect(getAssignableRaces(alliance)).toContain("Bâtiments");
      expect(validateRace("Bâtiments", alliance)).toEqual({ ok: true, race: "Bâtiments" });
    }
    expect(validateRace("Bâtiments", null)).toEqual({ ok: true, race: "Bâtiments" });
    expect(getAllRaces()).toContain("Bâtiments");
  });

  it("accueillie par tous les clans de la faction", () => {
    expect(getClanNamesForRace("Elfes", "Bâtiments").sort()).toEqual(getAllClanNames("Elfes").sort());
  });

  it("jamais dans les listes de races des factions (où pioche le générateur)", () => {
    for (const def of Object.values(ALLIANCES)) {
      for (const r of RACES_SANS_ALLIANCE) expect(def.races).not.toContain(r);
    }
  });
});
