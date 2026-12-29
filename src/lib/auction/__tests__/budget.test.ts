// ENCHÈRES À BUDGET MAXIMUM — la règle du duel.
//
// Ce que ce fichier garde en priorité :
//   · le premier arrivé garde la tête tant qu'on ne le bat pas d'un incrément ;
//   · le gagnant ne paie jamais plus que « juste au-dessus du perdant » ;
//   · le prix ne dépasse jamais le plafond de celui qui mène ;
//   · un plafond n'atteint jamais le prix d'achat immédiat.
import { describe, expect, it } from "vitest";
import { budgetMaximum, budgetMinimum, resoudreBudget, type EtatEnchere } from "../budget";

const vierge: EtatEnchere = {
  startingBid: 100,
  currentBid: null,
  increment: 10,
  buyoutPrice: null,
  leader: null,
};

/** A a déposé 300 le premier ; le prix affiché est `prix`. */
const aMene = (prix: number, max = 300): EtatEnchere => ({
  ...vierge,
  currentBid: prix,
  leader: { id: "A", max },
});

describe("premier budget", () => {
  it("mène à la mise de départ, pas à son plafond", () => {
    expect(resoudreBudget(vierge, "A", 500)).toEqual({ issue: { kind: "first", price: 100 } });
  });

  it("est accepté pile à la mise de départ", () => {
    expect(resoudreBudget(vierge, "A", 100)).toEqual({ issue: { kind: "first", price: 100 } });
  });

  it("est refusé sous la mise de départ", () => {
    expect(resoudreBudget(vierge, "A", 99)).toEqual({ refus: { code: "below_start", minimum: 100 } });
  });
});

describe("duel de budgets", () => {
  it("le rival bat le meneur d'un incrément : il mène juste au-dessus", () => {
    expect(resoudreBudget(aMene(100), "B", 500)).toEqual({
      issue: { kind: "leads", price: 310, beatenLeaderId: "A" },
    });
  });

  it("pile un incrément au-dessus suffit, et le rival paie alors son plafond", () => {
    expect(resoudreBudget(aMene(100), "B", 310)).toEqual({
      issue: { kind: "leads", price: 310, beatenLeaderId: "A" },
    });
  });

  it("budget inférieur : le meneur tient, juste au-dessus du rival", () => {
    expect(resoudreBudget(aMene(100), "B", 250)).toEqual({
      issue: { kind: "beaten", price: 260, leaderId: "A" },
    });
  });

  it("égalité : le premier arrivé garde la tête, à son plafond", () => {
    expect(resoudreBudget(aMene(100), "B", 300)).toEqual({
      issue: { kind: "beaten", price: 300, leaderId: "A" },
    });
  });

  it("au-dessus mais de moins d'un incrément : le meneur tient encore", () => {
    expect(resoudreBudget(aMene(100), "B", 305)).toEqual({
      issue: { kind: "beaten", price: 300, leaderId: "A" },
    });
  });

  it("juste sous le plafond : le prix ne dépasse pas le plafond du meneur", () => {
    expect(resoudreBudget(aMene(100), "B", 295)).toEqual({
      issue: { kind: "beaten", price: 300, leaderId: "A" },
    });
  });

  it("le rival doit dépasser le prix affiché d'un incrément", () => {
    expect(resoudreBudget(aMene(260), "B", 269)).toEqual({ refus: { code: "too_low", minimum: 270 } });
    expect(resoudreBudget(aMene(260), "B", 270)).toEqual({
      issue: { kind: "beaten", price: 280, leaderId: "A" },
    });
  });

  it("meneur au plafond : aucun budget sous plafond + incrément n'est recevable", () => {
    // Prix 300 = plafond de A. Le minimum recevable (310) est aussi le seuil
    // qui fait passer devant : un dépôt accepté gagne forcément.
    expect(resoudreBudget(aMene(300), "B", 309)).toEqual({ refus: { code: "too_low", minimum: 310 } });
    expect(resoudreBudget(aMene(300), "B", 310)).toEqual({
      issue: { kind: "leads", price: 310, beatenLeaderId: "A" },
    });
  });
});

describe("le meneur relève son plafond", () => {
  it("le prix ne bouge pas, seul le complément est dû", () => {
    expect(resoudreBudget(aMene(260), "A", 450)).toEqual({
      issue: { kind: "raised", price: 260, complement: 150 },
    });
  });

  it("ne peut ni baisser ni redéposer le même plafond", () => {
    expect(resoudreBudget(aMene(260), "A", 300)).toEqual({ refus: { code: "not_raised", minimum: 301 } });
    expect(resoudreBudget(aMene(260), "A", 280)).toEqual({ refus: { code: "not_raised", minimum: 301 } });
  });
});

describe("achat immédiat", () => {
  const avecAchat: EtatEnchere = { ...aMene(100), buyoutPrice: 400 };

  it("un plafond reste strictement sous le prix d'achat immédiat", () => {
    expect(resoudreBudget(avecAchat, "B", 400)).toEqual({ refus: { code: "reaches_buyout", maximum: 399 } });
    expect(resoudreBudget(avecAchat, "B", 399)).toEqual({
      issue: { kind: "leads", price: 310, beatenLeaderId: "A" },
    });
  });

  it("vaut aussi pour le premier budget et pour le relèvement", () => {
    expect(resoudreBudget({ ...vierge, buyoutPrice: 400 }, "A", 400)).toEqual({
      refus: { code: "reaches_buyout", maximum: 399 },
    });
    expect(resoudreBudget(avecAchat, "A", 400)).toEqual({ refus: { code: "reaches_buyout", maximum: 399 } });
  });
});

describe("bornes de saisie", () => {
  it("minimum : départ, prix + incrément, ou plafond + 1 pour le meneur", () => {
    expect(budgetMinimum(vierge, "A")).toBe(100);
    expect(budgetMinimum(aMene(260), "B")).toBe(270);
    expect(budgetMinimum(aMene(260), "A")).toBe(301);
  });

  it("maximum : un cran sous l'achat immédiat, sinon aucun", () => {
    expect(budgetMaximum(vierge)).toBeNull();
    expect(budgetMaximum({ ...vierge, buyoutPrice: 400 })).toBe(399);
  });
});

describe("invariants, sur une grille de cas", () => {
  it("le prix ne dépasse ni le plafond du meneur final, ni l'achat immédiat", () => {
    for (const inc of [1, 5, 10]) {
      for (let max = 100; max <= 140; max += 3) {
        for (let prix = 100; prix <= max; prix += 4) {
          for (let b = prix; b <= 170; b += 1) {
            const etat: EtatEnchere = {
              startingBid: 100, currentBid: prix, increment: inc, buyoutPrice: 160,
              leader: { id: "A", max },
            };
            const r = resoudreBudget(etat, "B", b);
            if ("refus" in r) continue;
            const plafondGagnant = r.issue.kind === "leads" ? b : max;
            expect(r.issue.price).toBeLessThanOrEqual(plafondGagnant);
            expect(r.issue.price).toBeLessThan(160);
            // Le prix ne redescend jamais.
            expect(r.issue.price).toBeGreaterThanOrEqual(prix);
          }
        }
      }
    }
  });
});
