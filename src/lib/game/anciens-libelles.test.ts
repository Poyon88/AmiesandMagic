import { describe, it, expect } from "vitest";
import { parseXValuesFromEffectText } from "./keyword-labels";
import { FORGE_TO_GAME_KEYWORD } from "@/lib/card-forge/keyword-instances";

// Renommage d'affichage du 2026-12-28 : « faction » → « faction ». Le texte déjà
// stocké en base (« [Appel de la faction 5] ») n'est pas réécrit : il doit rester lu.
describe("anciens libellés « … de la faction »", () => {
  it("le texte stocké avant le renommage donne toujours son X", () => {
    expect(parseXValuesFromEffectText("[Appel du clan 5]").appel_de_la_faction).toBe(5);
    expect(parseXValuesFromEffectText("[Discipline +X/+Y 1, Appel du clan 2]").appel_de_la_faction).toBe(2);
    expect(parseXValuesFromEffectText("[Fierté du clan 3]").fierte_de_la_faction).toBe(3);
  });

  it("le nouveau libellé est lu de la même façon", () => {
    expect(parseXValuesFromEffectText("[Appel de la faction 5]").appel_de_la_faction).toBe(5);
    expect(parseXValuesFromEffectText("[Fierté de la faction 3]").fierte_de_la_faction).toBe(3);
  });

  it("la forge accepte encore les anciens libellés en entrée", () => {
    expect(FORGE_TO_GAME_KEYWORD["Appel du clan X"]).toBe("appel_de_la_faction");
    expect(FORGE_TO_GAME_KEYWORD["Fierté du clan X"]).toBe("fierte_de_la_faction");
    expect(FORGE_TO_GAME_KEYWORD["Appel de la faction X"]).toBe("appel_de_la_faction");
  });
});
