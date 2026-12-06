import { describe, expect, it } from "vitest";
import { ABILITIES, creatureEngineId } from "@/lib/game/abilities";
import { EMPLACEMENTS_SON, sonDeRarete, sonDuType } from "./sons";

describe("sons de la forge d'essence", () => {
  it("sans import, le fichier fixe sert de repli", () => {
    expect(sonDuType("hero", {})).toBe("/sfx/essence/tirage-heros.mp3");
    expect(sonDeRarete("Épique", {})).toBe("/sfx/essence/jingle-epique.mp3");
  });

  it("un son importé prime sur le fichier fixe", () => {
    const importes = { essence_type_carte: "https://x/carte.mp3", essence_jingle_unique: "https://x/u.mp3" };
    expect(sonDuType("card", importes)).toBe("https://x/carte.mp3");
    expect(sonDeRarete("Légendaire", importes)).toBe("https://x/u.mp3");
    // Les autres emplacements gardent leur repli.
    expect(sonDeRarete("Rare", importes)).toBe("/sfx/essence/jingle-rare.mp3");
  });

  it("rareté inconnue : le jingle Peu Commune", () => {
    expect(sonDeRarete("Commune", {})).toBe("/sfx/essence/jingle-peu-commune.mp3");
  });

  // Les clés vivent dans la table des bruitages par CAPACITÉ : une collision
  // ferait jouer un jingle de forge au déclenchement d'une capacité.
  it("aucune clé ne recouvre un id de capacité", () => {
    const ids = new Set(Object.values(ABILITIES).flatMap((a) => [a.id, creatureEngineId(a)]));
    for (const e of EMPLACEMENTS_SON) {
      expect(e.cle.startsWith("essence_")).toBe(true);
      expect(ids.has(e.cle)).toBe(false);
    }
    expect(new Set(EMPLACEMENTS_SON.map((e) => e.cle)).size).toBe(EMPLACEMENTS_SON.length);
  });
});
