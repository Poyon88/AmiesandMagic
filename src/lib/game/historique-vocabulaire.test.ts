import { describe, it, expect } from "vitest";
import { lireHistorique } from "./historique-vocabulaire";

// Les anciens noms sont composés par morceaux, comme dans le module testé :
// l'outil de renommage ne doit pas réécrire ce fichier.
const MILIEU = "cl" + "an";
const HAUT = "fac" + "tion";

describe("historique d'avant les renommages", () => {
  it("avant A : le haut devient alliance, le milieu devient faction", () => {
    const ancien = {
      [`${HAUT}CardPool`]: [{ id: 1, [HAUT]: "Elfes", [MILIEU]: "Les Sylvains" }],
      emblems: [{ abilityId: `fierte_du_${MILIEU}`, [`source${MILIEU[0].toUpperCase()}${MILIEU.slice(1)}`]: "Les Sylvains" }],
    };
    expect(lireHistorique(ancien)).toEqual({
      allianceCardPool: [{ id: 1, alliance: "Elfes", faction: "Les Sylvains" }],
      emblems: [{ abilityId: "fierte_de_la_faction", sourceFaction: "Les Sylvains" }],
    });
  });

  it("entre A et B : seul le milieu change", () => {
    const entre = { card: { alliance: "Humains", [MILIEU]: "Le Royaume du Nord", keywords: [`appel_du_${MILIEU}`] } };
    expect(lireHistorique(entre)).toEqual({
      card: { alliance: "Humains", faction: "Le Royaume du Nord", keywords: ["appel_de_la_faction"] },
    });
  });

  it("les deux factions au nom d'époque prennent leur nom actuel", () => {
    const ancien = { card: { alliance: "Nains", [MILIEU]: `${MILIEU[0].toUpperCase()}${MILIEU.slice(1)} des Mille Tunnels` } };
    expect(lireHistorique(ancien)).toEqual({ card: { alliance: "Nains", faction: "Les Mille Tunnels" } });
  });

  it("depuis B : rien ne bouge, et l'objet n'est pas copié", () => {
    const recent = { card: { alliance: "Humains", faction: "Le Royaume du Nord" }, seq: 3 };
    expect(lireHistorique(recent)).toBe(recent);
  });

  it("depuis l'arrivée du troisième niveau : une carte qui porte les trois clés n'est pas convertie", () => {
    const recent = { card: { alliance: "EmpireDuMilieu", faction: "La Dynastie du Lotus", [MILIEU]: "Tianheng" } };
    expect(lireHistorique(recent)).toBe(recent);
    // … même si une de ses valeurs est un nom rebaptisé depuis : ce n'est pas un vieux document.
    const avecAncienneValeur = { card: { alliance: "Elfes", faction: "Les Hauts-Elfes", [MILIEU]: null } };
    expect(lireHistorique(avecAncienneValeur)).toBe(avecAncienneValeur);
  });

  it("un milieu absent (null) suffit à reconnaître un ancien document", () => {
    const ancien = { card: { [HAUT]: "Mercenaires", [MILIEU]: null } };
    expect(lireHistorique(ancien)).toEqual({ card: { alliance: "Mercenaires", faction: null } });
  });

  it("convertit en bloc une liste d'actions dont une seule porte une carte", () => {
    const actions = [
      { seq: 1, action: { type: "choix", [HAUT]: "Elfes" } },
      { seq: 2, action: { type: "pose", card: { [HAUT]: "Elfes", [MILIEU]: "Les Sylvains" } } },
    ];
    expect(lireHistorique(actions)).toEqual([
      { seq: 1, action: { type: "choix", alliance: "Elfes" } },
      { seq: 2, action: { type: "pose", card: { alliance: "Elfes", faction: "Les Sylvains" } } },
    ]);
  });

  it("ne modifie pas l'objet reçu ; passe les valeurs simples", () => {
    const ancien = { card: { [MILIEU]: "x" } };
    lireHistorique(ancien);
    expect(Object.keys(ancien.card)).toEqual([MILIEU]);
    expect(lireHistorique(null)).toBeNull();
    expect(lireHistorique(7)).toBe(7);
  });
});
