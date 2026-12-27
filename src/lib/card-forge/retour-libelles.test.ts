// Tout id moteur doit revenir vers un libellé PRÉSENT au catalogue de la
// forge : sinon, à la réédition (jeton, carte), la case reste décochée et la
// capacité devient invisible. Cas d'origine : une capacité revenait sous son ancien nom, retiré du catalogue.
import { describe, expect, it } from "vitest";
import { GAME_TO_FORGE_KEYWORD } from "./keyword-instances";
import { KEYWORDS } from "@/lib/card-engine/constants";

describe("Réciproque id moteur → libellé forge", () => {
  it("aucun id ne revient vers un libellé hors catalogue", () => {
    const perdus = Object.entries(GAME_TO_FORGE_KEYWORD).filter(([, label]) => !(label in KEYWORDS));
    expect(perdus).toEqual([]);
  });
});
