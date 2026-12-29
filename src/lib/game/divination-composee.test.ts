// DIVINATION en effet COMPOSÉ — pour pouvoir la porter par un EMBLÈME.
//
// Demande de l'auteur (2026-12-29) : « je ne vois pas comment utiliser
// Divination comme effet permanent ». Elle n'existait que comme mot-clé du
// registre ; or un emblème ne parle à une cadence que s'il porte un effet
// composé (un emblème de registre est une aura permanente).
//
// Ce que ce fichier garde :
//   · le joueur CHOISIT la carte gardée, au début comme à la fin de son tour
//     — tirer au sort vide la capacité de son intérêt ;
//   · la phase reste en pause tant qu'il n'a pas choisi ;
//   · le deck obtenu est celui de la Divination du registre (une dessus, les
//     deux autres dessous, dans leur ordre) ;
//   · au passage, la Divination du REGISTRE posée en début / fin de tour sur
//     une unité ouvre la même fenêtre au lieu de tirer au sort.
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import { describeComposedCap } from "./composed-display";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Capability, CardInstance, GameState } from "./types";

type Cadence = "on_end_of_turn" | "on_start_of_turn";

const capDivination = (trigger: Cadence, emblem: boolean, extra: Record<string, unknown> = {}): Capability => ({
  uid: "cx_0", trigger, effectKind: emblem ? "emblem" : "immediate", abilityId: "_composed",
  composed: { content: "divination", ...extra },
} as unknown as Capability);

const sortEmbleme = (trigger: Cadence, extra: Record<string, unknown> = {}): CardInstance => mkInstance(mkCard({
  name: "Miroir des présages", card_type: "spell", attack: null, health: null, mana_cost: 0,
  capabilities: [capDivination(trigger, true, extra)] as never,
}));

/** État où le deck du joueur 0 est Deck1..DeckN, de haut en bas. */
function etat(n = 6): GameState {
  const s = mkState();
  for (let i = 1; i <= n; i++) s.players[0].deck.push(mkInstance(mkCard({ id: 100 + i, name: `Deck${i}` })));
  for (let i = 1; i <= 6; i++) s.players[1].deck.push(mkInstance(mkCard({ id: 200 + i, name: `Adv${i}` })));
  return s;
}
const noms = (s: GameState, i: 0 | 1 = 0) => s.players[i].deck.map(c => c.card.name);
const fenetre = (s: GameState) => (s.pendingTriggers ?? []).find(t => t.deckPick === "divination");

function poser(s: GameState, carte: CardInstance): GameState {
  s.players[0].hand.push(carte);
  return applyAction(s, { type: "play_card", cardInstanceId: carte.instanceId });
}

describe("emblème de Divination — fin de tour", () => {
  it("ouvre la fenêtre de choix et retient la fin du tour", () => {
    let s = poser(etat(), sortEmbleme("on_end_of_turn"));
    expect(s.players[0].emblems).toHaveLength(1);
    // La pose seule ne fait rien : l'emblème parle à sa cadence.
    expect(fenetre(s)).toBeUndefined();

    s = applyAction(s, { type: "end_turn" });

    const t = fenetre(s);
    expect(t, "aucune fenêtre de Divination").toBeDefined();
    expect(t).toMatchObject({ controllerId: s.players[0].id, x: 3, sourceInstanceId: null });
    expect(s.endTurnPending).toBe(true);
    expect(s.currentPlayerIndex).toBe(0);
    // Le deck ne bouge pas tant que le choix est en attente.
    expect(noms(s).slice(0, 3)).toEqual(["Deck1", "Deck2", "Deck3"]);
  });

  it("la carte désignée reste dessus, les deux autres passent dessous, puis le tour passe", () => {
    let s = poser(etat(), sortEmbleme("on_end_of_turn"));
    s = applyAction(s, { type: "end_turn" });
    s = applyAction(s, { type: "resolve_pending_trigger", triggerId: fenetre(s)!.id, deckChoiceIndex: 1 });

    expect(noms(s)).toEqual(["Deck2", "Deck4", "Deck5", "Deck6", "Deck1", "Deck3"]);
    expect(fenetre(s)).toBeUndefined();
    expect(s.currentPlayerIndex).toBe(1);
  });

  it("revient à chaque fin de tour : c'est un effet permanent", () => {
    let s = poser(etat(), sortEmbleme("on_end_of_turn"));
    for (let tour = 0; tour < 3; tour++) {
      s = applyAction(s, { type: "end_turn" });
      expect(fenetre(s), `tour ${tour}`).toBeDefined();
      s = applyAction(s, { type: "resolve_pending_trigger", triggerId: fenetre(s)!.id, deckChoiceIndex: 0 });
      expect(s.currentPlayerIndex).toBe(1);
      s = applyAction(s, { type: "end_turn" }); // l'adversaire passe : pas de fenêtre pour lui
      expect(fenetre(s)).toBeUndefined();
      expect(s.currentPlayerIndex).toBe(0);
    }
  });

  it("sans réponse du joueur, une des trois cartes du dessus est gardée au sort", () => {
    let s = poser(etat(), sortEmbleme("on_end_of_turn"));
    s = applyAction(s, { type: "end_turn" });
    s = applyAction(s, { type: "auto_resolve_pending_triggers", headTriggerId: fenetre(s)!.id });

    expect(fenetre(s)).toBeUndefined();
    expect(["Deck1", "Deck2", "Deck3"]).toContain(noms(s)[0]);
    expect(noms(s).slice().sort()).toEqual(["Deck1", "Deck2", "Deck3", "Deck4", "Deck5", "Deck6"]);
    expect(s.currentPlayerIndex).toBe(1);
  });

  it("deck vide : aucune fenêtre, le tour passe", () => {
    let s = poser(etat(0), sortEmbleme("on_end_of_turn"));
    s = applyAction(s, { type: "end_turn" });
    expect(fenetre(s)).toBeUndefined();
    expect(s.currentPlayerIndex).toBe(1);
  });

  it("« 2 fois » : deux fenêtres successives, la seconde sur le deck déjà remonté", () => {
    let s = poser(etat(), sortEmbleme("on_end_of_turn", { occurrences: 2 }));
    s = applyAction(s, { type: "end_turn" });
    expect((s.pendingTriggers ?? []).filter(t => t.deckPick === "divination")).toHaveLength(2);

    s = applyAction(s, { type: "resolve_pending_trigger", triggerId: fenetre(s)!.id, deckChoiceIndex: 2 });
    expect(noms(s).slice(0, 3)).toEqual(["Deck3", "Deck4", "Deck5"]);
    expect(s.currentPlayerIndex).toBe(0);
    s = applyAction(s, { type: "resolve_pending_trigger", triggerId: fenetre(s)!.id, deckChoiceIndex: 1 });
    expect(noms(s)[0]).toBe("Deck4");
    expect(s.currentPlayerIndex).toBe(1);
  });
});

describe("emblème de Divination — début de tour", () => {
  it("ouvre la fenêtre au début du tour suivant de son porteur", () => {
    let s = poser(etat(), sortEmbleme("on_start_of_turn"));
    s = applyAction(s, { type: "end_turn" });
    expect(fenetre(s)).toBeUndefined(); // tour adverse : rien
    s = applyAction(s, { type: "end_turn" });

    expect(s.currentPlayerIndex).toBe(0);
    const t = fenetre(s);
    expect(t, "aucune fenêtre de Divination au début du tour").toBeDefined();
    const avant = noms(s);
    s = applyAction(s, { type: "resolve_pending_trigger", triggerId: t!.id, deckChoiceIndex: 2 });
    expect(noms(s)[0]).toBe(avant[2]);
    expect(noms(s).slice(-2)).toEqual([avant[0], avant[1]]);
  });
});

describe("Divination composée sur une unité", () => {
  it("fin de tour : même fenêtre, tant que l'unité est en jeu", () => {
    const unite = mkInstance(mkCard({
      name: "Oracle", mana_cost: 0, attack: 1, health: 3,
      capabilities: [capDivination("on_end_of_turn", false)] as never,
    }));
    let s = poser(etat(), unite);
    s = applyAction(s, { type: "end_turn" });
    const t = fenetre(s);
    expect(t).toMatchObject({ sourceInstanceId: unite.instanceId, x: 3 });
    s = applyAction(s, { type: "resolve_pending_trigger", triggerId: t!.id, deckChoiceIndex: 1 });
    expect(noms(s)[0]).toBe("Deck2");
    expect(s.currentPlayerIndex).toBe(1);
  });
});

describe("Divination du registre en fin de tour", () => {
  it("ouvre la fenêtre au lieu de tirer au sort", () => {
    const unite = mkInstance(mkCard({
      name: "Veilleur", mana_cost: 0, attack: 1, health: 3,
      keywords: ["divination"], keyword_instances: [{ id: "divination", mode: "end_of_turn" }] as never,
    }));
    let s = poser(etat(), unite);
    expect(fenetre(s)).toBeUndefined();
    s = applyAction(s, { type: "end_turn" });
    const t = fenetre(s);
    expect(t, "la Divination de fin de tour n'a pas demandé de choix").toBeDefined();
    s = applyAction(s, { type: "resolve_pending_trigger", triggerId: t!.id, deckChoiceIndex: 2 });
    expect(noms(s)[0]).toBe("Deck3");
  });
});

describe("texte de la carte", () => {
  it("dit ce que fait la Divination composée", () => {
    const phrase = describeComposedCap(capDivination("on_end_of_turn", true));
    expect(phrase).toContain("3 premières cartes de votre deck");
  });
});
