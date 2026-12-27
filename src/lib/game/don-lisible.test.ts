// DON LISIBLE — une unité qui confère une capacité à une alliée se lit sur
// l'icône seule (capacité, couleur du déclencheur, valeur, lettre) : pas
// d'étincelle ✦. Tout réglage invisible sur l'icône la fait revenir.
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import { donLisible } from "./target-scope";
import { composedValueText } from "./composed-display";
import type { Capability, ComposedEffect, TargetSpec } from "./types";

const cible: TargetSpec = { entity: "unit", count: 1, side: "ally", location: "board", designation: "choice" };
const don = (eff: Partial<ComposedEffect> = {}, cap: Partial<Capability> = {}): Capability => ({
  uid: "c_1", trigger: "on_play", effectKind: "immediate", abilityId: "_composed",
  composed: { content: "grant_keyword", grantAbilityId: "armure", target: cible, ...eff }, ...cap,
} as Capability);

describe("donLisible", () => {
  it("une alliée désignée → « C » ; toutes les alliées → « A » ; la porteuse → « S »", () => {
    expect(donLisible(don())).toBe("cible");
    expect(donLisible(don({ target: { ...cible, count: "all", designation: "automatic" } }))).toBe("toutes");
    expect(donLisible(don({ target: { ...cible, entity: "self" } }))).toBe("soi");
  });

  it("les valeurs et la place d'un Positionnement conféré restent lisibles", () => {
    expect(donLisible(don({ grantAbilityId: "positionnement", magnitude: { x: 1, y: 2 }, grantPosition: "droite" }))).toBe("cible");
  });

  it.each([
    ["un autre contenu", don({ content: "buff" })],
    ["le don d'un effet composé", don({ grantAbilityId: "_composed" })],
    ["un déclencheur propre au don", don({ grantTrigger: "on_death" })],
    ["un retard", don({ grantDelay: 2 })],
    ["une répétition", don({ occurrences: 2 })],
    ["une cible ennemie", don({ target: { ...cible, side: "enemy" } })],
    ["une cible au hasard", don({ target: { ...cible, designation: "random" } })],
    ["plusieurs cibles", don({ target: { ...cible, count: 2 } })],
    ["une zone hors plateau", don({ target: { ...cible, location: "hand" } })],
    ["une zone supplémentaire", don({ target: { ...cible, count: "all", extraLocations: ["hand"] } })],
    ["un filtre de race", don({ target: { ...cible, membership: { race: ["Nains"] } } })],
    ["un plafond de coût", don({ target: { ...cible, maxCost: 3 } })],
    ["un emblème", don({}, { effectKind: "emblem" })],
    ["une branche « OU »", don({}, { alternative: true })],
  ])("%s garde l'étincelle", (_nom, cap) => {
    expect(donLisible(cap)).toBeNull();
  });

  it("le don lisible fait bien ce que l'icône annonce : l'alliée désignée reçoit la capacité", () => {
    const s = mkState();
    const alliee = mkInstance(mkCard({ name: "Alliée", attack: 1, health: 1 }));
    s.players[0].board.push(alliee);
    const donneuse = mkInstance(mkCard({ name: "Donneuse", attack: 1, health: 1, capabilities: [don({ grantAbilityId: "taunt" })] }));
    s.players[0].hand.push(donneuse);
    const apres = applyAction(s, { type: "play_card", cardInstanceId: donneuse.instanceId, targetInstanceId: alliee.instanceId });
    const recue = apres.players[0].board.find((c) => c.instanceId === alliee.instanceId)!;
    expect(recue.card.keywords).toContain("taunt");
    expect(apres.players[0].board.find((c) => c.card.name === "Donneuse")!.card.keywords).not.toContain("taunt");
  });
});

describe("chiffre affiché à côté d'une capacité conférée", () => {
  it("capacité sans valeur : rien pour une seule unité, le nombre d'unités au-delà", () => {
    expect(composedValueText(don({ grantAbilityId: "transcendance", magnitude: { x: 1 } }))).toBeNull();
    expect(composedValueText(don({ grantAbilityId: "transcendance", magnitude: { x: 1 }, target: { ...cible, count: 2 } }))).toBe(composedValueText(don({ grantAbilityId: "resistance", magnitude: { x: 2 } })));
    expect(composedValueText(don({ grantAbilityId: "transcendance", magnitude: { x: 1 }, target: { ...cible, count: "all", designation: "automatic" } }))).toBeNull();
  });

  it("capacité à valeur : son X, quel que soit le nombre d'unités", () => {
    expect(composedValueText(don({ grantAbilityId: "resistance", magnitude: { x: 3 } }))).not.toBeNull();
    expect(composedValueText(don({ grantAbilityId: "force_des_ancetres", magnitude: { x: 1, y: 2 } }))).toBe("1/2");
  });
});
