// Liste des alliances offertes au choix de départ. Deux propriétés à verrouiller :
// l'alliance neutre n'y figure pas, et la liste reste alignée sur le registre.
import { describe, expect, it } from "vitest";
import { STARTER_ALLIANCE_IDS, isValidStarterAlliance } from "./starterAlliance";
import { ALLIANCES } from "@/lib/card-engine/constants";
import { NEUTRAL_ALLIANCE } from "@/lib/game/collection";

describe("STARTER_ALLIANCE_IDS", () => {
  it("exclut l'alliance neutre : elle est déjà offerte à tout le monde", () => {
    expect(STARTER_ALLIANCE_IDS).not.toContain(NEUTRAL_ALLIANCE);
  });

  it("propose toutes les AUTRES alliances du registre", () => {
    // Ni Mercenaires ni Universel : aucune des deux n'est une alliance de deck.
    const attendu = Object.keys(ALLIANCES).filter((id) => id !== NEUTRAL_ALLIANCE && id !== "Universel");
    expect(STARTER_ALLIANCE_IDS).not.toContain("Universel");
    expect([...STARTER_ALLIANCE_IDS].sort()).toEqual(attendu.sort());
  });

  it("n'est pas vide — sinon l'écran de choix serait un cul-de-sac", () => {
    expect(STARTER_ALLIANCE_IDS.length).toBeGreaterThan(1);
  });
});

describe("isValidStarterAlliance", () => {
  it("accepte une alliance proposée", () => {
    expect(isValidStarterAlliance(STARTER_ALLIANCE_IDS[0])).toBe(true);
  });

  it("refuse l'alliance neutre, l'inconnu et le non-texte", () => {
    for (const ko of [NEUTRAL_ALLIANCE, "Atlantes", "", null, undefined, 42, {}]) {
      expect(isValidStarterAlliance(ko)).toBe(false);
    }
  });
});
