// Prompt d'un plateau : ce qui est fixe, ce que la faction apporte, et qui
// l'emporte en cas de contradiction.
import { describe, expect, it } from "vitest";
import { chartePourPlateau, construirePromptPlateau } from "./prompt";

const charte = {
  faction: "Les Défenseurs d'Ivoire",
  palette: "ivoire, or pâle",
  lighting: "aube claire",
  art_style: "peinture numérique, portrait en pied",
  environments: "temples anciens ; cloîtres",
  materials: "marbre veiné, armures d'ivoire",
  motifs: "soleil à huit branches",
  avoid: "néons",
  notes: null,
};
const taverne = { hints: "cosy wooden tavern, mugs, barrels, ember and ash palette" };

describe("prompt d'un plateau", () => {
  it("garde toujours la caméra à 45°, la surface vide et la variété du décor", () => {
    const p = construirePromptPlateau({ decor: taverne });
    expect(p).toContain("camera pitched about 45° downward");
    expect(p).toContain("Not top-down, not isometric");
    expect(p).toContain("at least 80% as wide");
    expect(p).toContain("at least four DIFFERENT kinds of elements");
    expect(p).not.toMatch(/strictly symmetric/i);
    expect(p).toContain("no ink outlines");
    expect(p).not.toContain("non-photorealistic");
  });

  it("les instructions supplémentaires complètent le décor et la charte au lieu de les remplacer", () => {
    const p = construirePromptPlateau({ decor: taverne, faction: charte.faction, charte, instructions: "pluie battante" });
    expect(p).toContain("cosy wooden tavern");
    expect(p).toContain("ART DIRECTION");
    expect(p).toContain("pluie battante");
    expect(p).toContain("they WIN");
    expect(p.indexOf("ART DIRECTION")).toBeLessThan(p.indexOf("ADDITIONAL INSTRUCTIONS"));
  });

  it("avec une faction, le décor ne donne que le lieu et l'ambiance d'alliance disparaît", () => {
    const avec = construirePromptPlateau({ decor: taverne, alliance: "Les Royaumes Libres", alignement: "bon", faction: charte.faction, charte });
    expect(avec).not.toContain("ember and ash palette");
    expect(avec).not.toContain("Thematic alliance");
    const sans = construirePromptPlateau({ decor: taverne, alliance: "Les Royaumes Libres", alignement: "bon" });
    expect(sans).toContain("ember and ash palette");
    expect(sans).toContain("warm gold and ivory accents");
  });

  it("sans décor choisi, le générateur prend un lieu de la faction", () => {
    const p = construirePromptPlateau({ decor: null, faction: charte.faction, charte });
    expect(p).toContain("choose it yourself");
    expect(p).toContain(`"${charte.faction}"`);
    expect(p).toContain("temples anciens");
  });

  it("la charte est relue pour un plateau : ni costume ni cadrage", () => {
    const c = chartePourPlateau(charte)!;
    expect(c).toContain("ignore costume, armour and anything worn");
    expect(c).toContain("ignore the framing, format and character instructions");
    expect(c).not.toContain("Notes");
    expect(chartePourPlateau({ ...charte, palette: null, lighting: null, art_style: null, environments: null, materials: null, motifs: null, avoid: null })).toBeNull();
  });
});

describe("charte et décor choisi", () => {
  it("un décor de la liste écarte les lieux de la charte", () => {
    const p = construirePromptPlateau({ decor: { hints: "cosy wooden tavern" }, faction: "F", charte: { faction: "F", palette: "ivoire", lighting: null, art_style: null, environments: "temples anciens", materials: null, motifs: null, avoid: null, notes: null } });
    expect(p).toContain("ivoire");
    expect(p).not.toContain("temples anciens");
  });
});

describe("race du plateau", () => {
  it("décrit la race au modèle et lui demande un lieu bâti par et pour elle, sans être vivant", () => {
    const p = construirePromptPlateau({ decor: null, race: "Nagas" });
    expect(p).toContain("home ground of the Nagas (serpent temple guardian");
    expect(p).toContain("built BY and FOR them");
    expect(p).toContain("No living Nagas is shown");
    expect(p).toContain("statues and carvings that belong to the architecture are allowed");
  });
  it("une race sans apparence connue garde le bloc, sans description", () => {
    expect(construirePromptPlateau({ decor: null, race: "Inconnus" })).toContain("home ground of the Inconnus. No living");
  });
  it("sans race, aucun bloc", () => {
    expect(construirePromptPlateau({ decor: null })).not.toContain("RACE —");
  });
});
