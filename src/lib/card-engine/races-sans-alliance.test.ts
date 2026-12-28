// Race SANS alliance (Bâtiments) : assignable partout, tous factions, jamais tirée.
import { describe, expect, it } from "vitest";
import { ALLIANCES, getAllFactionNames, getAllRaces, getAssignableRaces, getFactionNamesForRace, RACES_SANS_ALLIANCE } from "./constants";
import { validateRace } from "@/lib/validation/alliance-faction";

describe("races sans alliance", () => {
  it("Bâtiments est assignable dans chaque alliance et acceptée à l'enregistrement", () => {
    for (const alliance of Object.keys(ALLIANCES)) {
      expect(getAssignableRaces(alliance)).toContain("Bâtiments");
      expect(validateRace("Bâtiments", alliance)).toEqual({ ok: true, race: "Bâtiments" });
    }
    expect(validateRace("Bâtiments", null)).toEqual({ ok: true, race: "Bâtiments" });
    expect(getAllRaces()).toContain("Bâtiments");
  });

  it("accueillie par toutes les factions de l'alliance", () => {
    expect(getFactionNamesForRace("Elfes", "Bâtiments").sort()).toEqual(getAllFactionNames("Elfes").sort());
  });

  it("jamais dans les listes de races des alliances (où pioche le générateur)", () => {
    for (const def of Object.values(ALLIANCES)) {
      for (const r of RACES_SANS_ALLIANCE) expect(def.races).not.toContain(r);
    }
  });
});
