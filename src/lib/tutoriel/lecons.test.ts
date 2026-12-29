// Chaque leçon se déroule de bout en bout SANS ÉCRAN : on joue les gestes
// attendus, l'ordinateur joue ses coups écrits, et l'objectif doit pouvoir
// être atteint. Cartes factices ici ; le vérificateur rejoue la même chose
// contre le catalogue réel.
import { describe, expect, it } from "vitest";
import { mkCard } from "@/lib/game/test-harness";
import type { Card } from "@/lib/game/types";
import { etatDeDepart } from "./etat";
import { rejouer } from "./rejeu";
import { LECONS } from "./lecons";
import { MENTORS, ADVERSAIRE } from "./mentors";
import { choisirCartes } from "./selection";
import type { Lecon } from "./types";

const MOI = "joueur";

/** Un catalogue factice : pour chaque alliance, une commune sans capacité à
 *  chaque coût et pour quelques gabarits. */
function catalogue(alliance: string, base: number): Card[] {
  const cartes: Card[] = [];
  let id = base;
  for (let cout = 1; cout <= 6; cout++) {
    for (const [atk, pv] of [[cout, cout], [cout + 1, cout], [cout, cout + 1], [1, cout + 2]]) {
      cartes.push(mkCard({ id: id++, name: `${alliance} ${cout} ${atk}/${pv}`, alliance, mana_cost: cout, attack: atk, health: pv, card_type: "creature", rarity: "Commune", image_url: "x" }));
    }
  }
  return cartes;
}

function installer(lecon: Lecon) {
  const alliance = "Humains", adverse = ADVERSAIRE[alliance];
  const cartes = choisirCartes(lecon, { joueur: alliance, ordinateur: adverse }, { [alliance]: catalogue(alliance, 1000), [adverse]: catalogue(adverse, 2000) }, new Map());
  const viviers = { allianceCards: [], allSpells: [], mutationPool: [], linkedCards: [], tokenTemplates: [], machineTemplates: [] };
  return { cartes, etat: etatDeDepart(lecon, { cartes, heros: { joueur: null, ordinateur: null }, viviers }, MOI) };
}

describe("mentors", () => {
  it("chaque alliance a un mentor et un adversaire qui en a un", () => {
    for (const a of Object.keys(MENTORS)) expect(MENTORS[ADVERSAIRE[a]], a).toBeDefined();
  });
});

describe.each(LECONS.map((l) => [l.id, l] as const))("leçon %s", (_id, lecon) => {
  it("a des étapes aux identifiants uniques et se termine par un exercice", () => {
    const ids = lecon.etapes.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Une leçon sans plateau n'a que des bulles ; les autres finissent par un exercice.
    if (lecon.sansPartie) expect(lecon.etapes.every((e) => e.type === "bulle")).toBe(true);
    else expect(lecon.etapes.at(-1)?.type).toBe("exercice");
  });

  // Les leçons à cartes désignées ou à pouvoir de héros ne se rejouent que
  // contre le vrai catalogue : c'est le travail de `npm run tutoriel:verifier`.
  const factice = Object.values(lecon.cartes).every((c) => !("id" in c)) && !lecon.decouverte && !lecon.sansPartie
    && !lecon.etapes.some((e) => e.type === "geste" && e.geste.action === "pouvoir");
  it.runIf(factice)("pose le plateau demandé", () => {
    const { cartes, etat } = installer(lecon);
    const [moi, lui] = etat.players;
    expect(etat.phase).toBe("playing");
    expect(etat.currentPlayerIndex).toBe(0);
    expect(moi.hand.map((c) => c.card.id)).toEqual(lecon.joueur.main.map((r) => cartes[r].id));
    expect(moi.board.map((c) => c.card.id)).toEqual((lecon.joueur.plateau ?? []).map((r) => cartes[r].id));
    expect(moi.deck.map((c) => c.card.id)).toEqual(lecon.joueur.pioche.map((r) => cartes[r].id));
    expect(lui.hand.map((c) => c.card.id)).toEqual(lecon.ordinateur.main.map((r) => cartes[r].id));
    expect(moi.mana).toBe(lecon.mana ?? 1);
  });

  it.runIf(factice)("se déroule sur ses rails, et sa solution atteint l'objectif", () => {
    const { cartes } = installer(lecon);
    const viviers = { allianceCards: [], allSpells: [], mutationPool: [], linkedCards: [], tokenTemplates: [], machineTemplates: [] };
    expect(rejouer(lecon, { cartes, heros: { joueur: null, ordinateur: null }, viviers }, MOI)).toEqual([]);
  });
});
