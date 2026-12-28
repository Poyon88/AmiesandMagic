// DÉCOUVERTE — VARIANTE 2 (essai du 2026-11-02, arbitrages de l'auteur) :
//   • 1 Commune de la faction à C, 1 d'un AUTRE faction de l'alliance à C, 1 d'une
//     AUTRE ALLIANCE à C+1 ;
//   • autre alliance : même alignement que le deck ou neutre (deck neutre :
//     autres neutres seulement), panier tiré à pile ou face ; jamais de
//     Mercenaires, jamais l'alliance du deck ;
//   • alliance à une seule faction : la case « autre faction » devient une 2e carte du
//     faction ;
//   • la variante 1 reste inchangée tant que `decouverteVariante` est absent.
import { describe, expect, it } from "vitest";
import { coutDeDecouverte, offreDecouverte } from "./engine";
import { coutAutreAlliance } from "./decouverte";
import { ALLIANCES } from "@/lib/card-engine/constants";
import { mkCard, mkState } from "./test-harness";
import type { Card, GameState } from "./types";

let id = 40000;
const commune = (alliance: string, faction: string | null, cout: number) =>
  mkCard({ id: id++, name: `${alliance}-${faction}-${cout}-${id}`, alliance, faction, rarity: "Commune", mana_cost: cout, attack: 1, health: 1 } as Partial<Card>);

/** 3 Communes par coût 1-10 pour chaque (alliance, faction) donné. */
function vivier(groupes: Array<[string, string | null]>): Card[] {
  const out: Card[] = [];
  for (const [f, faction] of groupes) for (let c = 1; c <= 10; c++) out.push(commune(f, faction, c), commune(f, faction, c), commune(f, faction, c));
  return out;
}

// Deck BON (Elfes) : autre bonne = Nains ; neutres = Humains, Hommes-Bêtes ;
// présents mais interdits : Morts-Vivants (maléfique), Mercenaires.
const POOL_BON = vivier([
  ["Elfes", "Sylve"], ["Elfes", "Lune"],
  ["Nains", "Forge"],
  ["Humains", "Aube"], ["Hommes-Bêtes", "Meute"],
  ["Morts-Vivants", "Crypte"], ["Mercenaires", null],
]);

function etat(pool: Card[], identites: Array<{ alliance: string; faction: string | null }>, turnNumber = 4, graine = 7, variante2 = true): GameState {
  const s = mkState();
  s.turnNumber = turnNumber;
  s.regles = { decouverteAlternee: true, graineDecouverte: graine, ...(variante2 ? { decouverteVariante: 2 as const } : {}) };
  s.allianceCardPool = pool;
  s.players[0].identite = identites[0];
  s.players[1].identite = identites[1] ?? identites[0];
  return s;
}

describe("découverte variante 2 — composition de l'offre", () => {
  it("faction à C, autre faction de l'alliance à C, autre alliance à C+1 — dans cet ordre", () => {
    for (let g = 0; g < 60; g++) {
      const s = etat(POOL_BON, [{ alliance: "Elfes", faction: "Sylve" }, { alliance: "Elfes", faction: "Lune" }], 4 + 2 * (g % 5), g * 7919);
      const p = s.players[0];
      const c = coutDeDecouverte(s, p)!;
      const offre = offreDecouverte(s, p);

      expect(offre).toHaveLength(3);
      expect(offre[0]).toMatchObject({ alliance: "Elfes", faction: "Sylve", mana_cost: c });
      expect(offre[1]).toMatchObject({ alliance: "Elfes", faction: "Lune", mana_cost: c });
      expect(offre[2].alliance).not.toBe("Elfes");
      expect(offre[2].mana_cost).toBe(coutAutreAlliance(c));
    }
  });

  it("deck bon : la carte d'ailleurs est bonne ou neutre — jamais maléfique, jamais Mercenaire", () => {
    for (let g = 0; g < 200; g++) {
      const s = etat(POOL_BON, [{ alliance: "Elfes", faction: "Sylve" }], 4 + 2 * (g % 5), g * 104729);
      const autre = offreDecouverte(s, s.players[0])[2];
      expect(autre.alliance).not.toBe("Mercenaires");
      expect(["bon", "neutre"]).toContain(ALLIANCES[autre.alliance!].alignment);
    }
  });

  it("deck neutre : seulement d'AUTRES alliances neutres", () => {
    const pool = vivier([
      ["Humains", "Aube"], ["Humains", "Nord"],
      ["EmpireDuMilieu", "Jade"], ["Élémentaires", "Flamme"],
      ["Elfes", "Sylve"], ["Morts-Vivants", "Crypte"], ["Mercenaires", null],
    ]);
    for (let g = 0; g < 200; g++) {
      const s = etat(pool, [{ alliance: "Humains", faction: "Aube" }], 4 + 2 * (g % 5), g * 15485863);
      const autre = offreDecouverte(s, s.players[0])[2];
      expect(autre.alliance).not.toBe("Humains");
      expect(ALLIANCES[autre.alliance!].alignment).toBe("neutre");
    }
  });

  it("pile ou face : environ la moitié des offres puisent dans le même alignement", () => {
    let meme = 0;
    const N = 400;
    for (let g = 0; g < N; g++) {
      // Le germe de l'offre dépend du TOUR (et du siège, de la RNG de partie),
      // pas de la graine des coûts : c'est le tour qu'on fait varier.
      const s = etat(POOL_BON, [{ alliance: "Elfes", faction: "Sylve" }], 4 + 2 * g, 7);
      if (offreDecouverte(s, s.players[0])[2].alliance === "Nains") meme++;
    }
    expect(meme / N).toBeGreaterThan(0.4);
    expect(meme / N).toBeLessThan(0.6);
  });

  it("alliance à une seule faction : 2 cartes de la faction à C, puis l'autre alliance à C+1", () => {
    const pool = vivier([["Nains", "Forge"], ["Elfes", "Sylve"], ["Humains", "Aube"]]);
    const s = etat(pool, [{ alliance: "Nains", faction: "Forge" }]);
    const c = coutDeDecouverte(s, s.players[0])!;
    const offre = offreDecouverte(s, s.players[0]);

    expect(offre).toHaveLength(3);
    expect(offre.slice(0, 2).every((x) => x.alliance === "Nains" && x.faction === "Forge" && x.mana_cost === c)).toBe(true);
    expect(offre[2].alliance).not.toBe("Nains");
    expect(offre[2].mana_cost).toBe(coutAutreAlliance(c));
  });
});

describe("découverte variante 2 — coût et compatibilité", () => {
  it("même C pour les deux joueurs à la même découverte", () => {
    for (let g = 0; g < 50; g++) {
      const s = etat(POOL_BON, [{ alliance: "Elfes", faction: "Sylve" }, { alliance: "Elfes", faction: "Lune" }], 4, g * 31);
      expect(coutDeDecouverte(s, s.players[0])).toBe(coutDeDecouverte(s, s.players[1]));
    }
  });

  it("repli : un coût sans carte d'ailleurs à C+1 est écarté au profit du plus proche", () => {
    // Plus aucune carte hors Elfes au coût 6 : C = 5 ne tient plus.
    const pool = POOL_BON.filter((c) => c.alliance === "Elfes" || c.mana_cost !== 6);
    for (let g = 0; g < 200; g++) {
      const s = etat(pool, [{ alliance: "Elfes", faction: "Sylve" }], 4 + 2 * (g % 5), g * 7);
      expect(coutDeDecouverte(s, s.players[0])).not.toBe(5);
    }
  });

  it("variante 1 inchangée : sans `decouverteVariante`, aucune carte d'une autre alliance", () => {
    for (let g = 0; g < 50; g++) {
      const s = etat(POOL_BON, [{ alliance: "Elfes", faction: "Sylve" }], 4, g * 13, false);
      const offre = offreDecouverte(s, s.players[0]);
      expect(offre.every((x) => x.alliance === "Elfes")).toBe(true);
      expect(offre.filter((x) => x.faction === "Sylve")).toHaveLength(2);
    }
  });
});
