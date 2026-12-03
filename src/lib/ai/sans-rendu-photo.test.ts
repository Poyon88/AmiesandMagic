// Création assistée : les illustrations ne sont jamais photoréalistes. La
// mention de rendu peint est ajoutée d'office, les termes de photo retirés.
import { describe, expect, it } from "vitest";
import { RENDU_PEINT, sansRenduPhoto } from "./card-concepts";

describe("sansRenduPhoto", () => {
  it("ajoute la mention de rendu peint en fin de prompt", () => {
    expect(sansRenduPhoto("A dark elf guard on a rampart at dusk")).toBe(`A dark elf guard on a rampart at dusk. ${RENDU_PEINT}`);
  });

  it("retire les termes de photographie, négations comprises", () => {
    const r = sansRenduPhoto("Photorealistic dark elf guard, DSLR, 35mm, bokeh, 8k, cinematic dark fantasy, not a photograph.");
    const avant = r.slice(0, r.indexOf(RENDU_PEINT));
    expect(avant).not.toMatch(/photo|dslr|35 ?mm|bokeh|8k/i);
    expect(avant).toContain("dark elf guard");
    expect(avant).toContain("cinematic dark fantasy");
  });

  it("ne double pas la mention si elle y est déjà", () => {
    const une = sansRenduPhoto("A scene");
    expect(sansRenduPhoto(une)).toBe(une);
  });
});
