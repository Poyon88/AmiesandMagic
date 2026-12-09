// « Pour quel effet je choisis ? » — ce que le bandeau du haut doit annoncer
// pour chaque choix demandé pendant une pose.
//
// Arbitrages de l'auteur (2026-12-09) : nom de l'effet + sa phrase ; quand un
// seul choix sert plusieurs effets d'une unité, tous sont nommés, celui qui
// reçoit le choix en premier.
import { describe, expect, it } from "vitest";
import { cleDuChoix, effetsDuChoixEnCours, pileApres, type EtatDuChoix } from "./choix-en-cours";
import { effetsDeLaCibleDUnite, effetsDuChoixCimetiere } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Capability, Card, KeywordInstance, SpellKeywordInstance } from "./types";

const unite = (over: Partial<Card>) => mkInstance(mkCard({ name: "Unité", mana_cost: 1, attack: 1, health: 1, ...over }));
const action = (over: Partial<Card>) => mkInstance(mkCard({ name: "Action", card_type: "spell", mana_cost: 1, attack: null, health: null, ...over }));

/** État de ciblage minimal, la carte donnée étant en cours de pose. */
function etat(carte: ReturnType<typeof unite>, over: Partial<EtatDuChoix>): EtatDuChoix {
  const gs = mkState();
  gs.players[0].hand.push(carte);
  return {
    gameState: gs, targetingMode: "none", selectedCardInstanceId: carte.instanceId,
    spellTargetSlots: [], currentTargetSlotIndex: 0, pendingComposedGraveyard: null,
    deckPickerKeyword: null, learnPickerFor: null, selectionPickerKeyword: null,
    pendingHeroPowerSelection: false, pendingEpargneSelection: false, pendingFoiSelection: false, pendingConqueteSelection: false,
    pouvoirEnCours: null, pendingTapSourceId: null, pendingTapInstanceIdx: null, pendingTapComposedUid: null, pendingEquipItemId: null,
    ...over,
  };
}
const noms = (e: EtatDuChoix) => effetsDuChoixEnCours(e).map(x => x.nom);

describe("cimetière — unité", () => {
  it("Exhumation seule : son nom avec X, et sa phrase", () => {
    const c = unite({ keywords: ["exhumation"] as never, keyword_instances: [{ id: "exhumation", x: 3 } as KeywordInstance] });
    const effets = effetsDuChoixEnCours(etat(c, { targetingMode: "graveyard" }));
    expect(effets.map(e => e.nom)).toEqual(["Exhumation 3"]);
    expect(effets[0].phrase).toBeTruthy();
    expect(effets[0].phrase).not.toContain("{");
  });

  it("Exhumation + Rappel : les deux sont nommés, dans l'ordre où le moteur les sert", () => {
    // Rappel écrit en premier sur la carte : c'est pourtant l'Exhumation qui
    // reçoit la carte choisie (cf. playCard).
    const c = unite({
      keywords: ["rappel", "exhumation"] as never,
      keyword_instances: [{ id: "rappel", x: 2 }, { id: "exhumation", x: 3 }] as KeywordInstance[],
    });
    expect(effetsDuChoixCimetiere(c.card)).toEqual(["exhumation", "rappel"]);
    expect(noms(etat(c, { targetingMode: "graveyard" }))).toEqual(["Exhumation 3", "Rappel 2"]);
  });

  it("un Rappel réglé sur un autre déclencheur n'est pas servi par le choix d'entrée", () => {
    const c = unite({
      keywords: ["rappel", "exhumation"] as never,
      keyword_instances: [{ id: "rappel", x: 2, mode: "death" }, { id: "exhumation", x: 3 }] as KeywordInstance[],
    });
    expect(noms(etat(c, { targetingMode: "graveyard" }))).toEqual(["Exhumation 3"]);
  });

  it("effet composé « au choix » : la capacité désignée par son uid", () => {
    const caps: Capability[] = [{
      uid: "cx_0", trigger: "on_play", effectKind: "immediate", abilityId: "_composed", targets: [],
      composed: { content: "exhumation", target: { entity: "unit", count: 1, side: "ally", location: "graveyard", designation: "choice" } },
    } as never];
    const c = unite({ capabilities: caps as never });
    const effets = effetsDuChoixEnCours(etat(c, {
      targetingMode: "graveyard",
      pendingComposedGraveyard: { caps: [{ uid: "cx_0", count: 1 }], capIndex: 0, context: "creature" },
    }));
    expect(effets).toHaveLength(1);
    expect(effets[0].phrase).toBeTruthy();
  });
});

describe("cible sur le plateau — unité", () => {
  it("deux mots-clés ciblés : la même cible les sert tous les deux", () => {
    const c = unite({
      keywords: ["affaiblissement", "malediction"] as never,
      keyword_instances: [{ id: "affaiblissement", x: 2, y: 1 }, { id: "malediction", x: 3 }] as KeywordInstance[],
    });
    expect(effetsDeLaCibleDUnite(c.card).motsCles).toEqual(["affaiblissement", "malediction"]);
    const n = noms(etat(c, { targetingMode: "creature" }));
    expect(n).toHaveLength(2);
    expect(n[1]).toBe("Malédiction 3");
  });

  it("un mot-clé non ciblé de la même carte n'est pas annoncé", () => {
    const c = unite({ keywords: ["vol", "malediction"] as never, keyword_instances: [{ id: "malediction", x: 2 } as KeywordInstance] });
    expect(noms(etat(c, { targetingMode: "creature" }))).toEqual(["Malédiction 2"]);
  });
});

describe("action — créneaux", () => {
  const c = action({ spell_keywords: [{ id: "impact", amount: 3 }, { id: "renforcement", attack: 2, health: 2 }] as SpellKeywordInstance[] });
  const creneaux = [{ slot: "kw_0", type: "any" as never, label: "Impact X" }, { slot: "kw_1", type: "friendly_creature" as never, label: "Renforcement +X/+Y" }];

  it("chaque créneau annonce SON mot-clé, X compris — pas le libellé brut du registre", () => {
    expect(noms(etat(c, { targetingMode: "spell_multi", spellTargetSlots: creneaux, currentTargetSlotIndex: 0 }))).toEqual(["Impact 3"]);
    expect(noms(etat(c, { targetingMode: "spell_multi", spellTargetSlots: creneaux, currentTargetSlotIndex: 1 }))).toEqual(["Renforcement +2/+2"]);
  });

  it("cible unique : même lecture", () => {
    const e = effetsDuChoixEnCours(etat(c, { targetingMode: "spell", spellTargetSlots: [creneaux[0]] }));
    expect(e[0].nom).toBe("Impact 3");
    expect(e[0].phrase).toContain("3");
  });

  it("créneau d'un effet composé : la capacité de cet uid", () => {
    const caps: Capability[] = [{
      uid: "cx_7", trigger: "spell_resolution", effectKind: "immediate", abilityId: "_composed", targets: [],
      composed: { content: "deal_damage", magnitude: { x: 2 }, target: { entity: "unit", count: 1, side: "enemy", location: "board", designation: "choice" } },
    } as never];
    const a = action({ capabilities: caps as never });
    const e = effetsDuChoixEnCours(etat(a, { targetingMode: "spell", spellTargetSlots: [{ slot: "cx_7#0", type: "enemy_creature" as never }] }));
    expect(e).toHaveLength(1);
    expect(e[0].phrase).toBeTruthy();
  });
});

describe("fenêtres de deck et Sélections", () => {
  it("Creuser se nomme Creuser, pas Divination", () => {
    const c = unite({ keywords: ["creuser"] as never, keyword_instances: [{ id: "creuser", x: 3 } as KeywordInstance] });
    expect(noms(etat(c, { targetingMode: "divination", deckPickerKeyword: "creuser" }))).toEqual(["Creuser 3"]);
  });

  it("Divination d'une unité qui porte aussi Traque du destin reste une Divination", () => {
    const c = unite({ keywords: ["divination", "traque_du_destin"] as never });
    expect(noms(etat(c, { targetingMode: "divination", deckPickerKeyword: "divination" }))).toEqual(["Divination"]);
  });

  it("sans mot-clé de fenêtre : Traque du destin", () => {
    const c = unite({ keywords: ["traque_du_destin"] as never, keyword_instances: [{ id: "traque_du_destin", x: 4 } as KeywordInstance] });
    expect(noms(etat(c, { targetingMode: "divination" }))).toEqual(["Traque du destin 4"]);
  });

  it("Apprentissage", () => {
    const c = unite({ keywords: ["apprentissage"] as never, keyword_instances: [{ id: "apprentissage", x: 2 } as KeywordInstance] });
    expect(noms(etat(c, { targetingMode: "divination", learnPickerFor: c.instanceId }))).toEqual(["Apprentissage 2"]);
  });

  it("Sélection magique d'une action se nomme par son mot-clé", () => {
    const a = action({ spell_keywords: [{ id: "selection_magique", amount: 2 }] as SpellKeywordInstance[] });
    const n = noms(etat(a, { targetingMode: "selection", selectionPickerKeyword: "selection_magique" }));
    expect(n).toHaveLength(1);
    expect(n[0]).toContain("magique");
  });
});

describe("capacité activée", () => {
  it("annonce l'instance activée de l'unité en jeu", () => {
    const source = unite({ keywords: ["impact"] as never, keyword_instances: [{ id: "impact", x: 2, mode: "tap" } as KeywordInstance] });
    const e = etat(source, { targetingMode: "tap", selectedCardInstanceId: null, pendingTapSourceId: source.instanceId, pendingTapInstanceIdx: 0 });
    e.gameState!.players[0].hand = [];
    e.gameState!.players[0].board.push(source);
    expect(noms(e)).toEqual(["Impact 2"]);
  });
});

describe("rien à annoncer", () => {
  it("hors choix, ou carte introuvable", () => {
    const c = unite({ keywords: ["exhumation"] as never });
    expect(effetsDuChoixEnCours(etat(c, { targetingMode: "none" }))).toEqual([]);
    expect(effetsDuChoixEnCours(etat(c, { targetingMode: "graveyard", selectedCardInstanceId: "absente" }))).toEqual([]);
  });
});

describe("rang de l'étape", () => {
  const base = { currentTargetSlotIndex: 0, spellTargetSlots: [], pendingComposedGraveyard: null, deckPickerKeyword: null, learnPickerFor: null, selectionPickerKeyword: null };
  const cle = (over: Partial<EtatDuChoix>) => cleDuChoix({ ...base, targetingMode: "none", ...over });

  it("coût puis cible : deux étapes", () => {
    let pile = pileApres([], cle({ targetingMode: "cost_payment" }));
    pile = pileApres(pile, cle({ targetingMode: "none" }), true); // coût validé, cible à venir
    pile = pileApres(pile, cle({ targetingMode: "spell", spellTargetSlots: [{ slot: "kw_0", type: "any" as never }] }));
    expect(pile).toHaveLength(2);
  });

  it("« Retour » ramène au rang du choix déjà fait au lieu d'en créer un", () => {
    const cible = cle({ targetingMode: "spell", spellTargetSlots: [{ slot: "kw_0", type: "any" as never }] });
    let pile = pileApres(pileApres([], "cout"), cible);
    pile = pileApres(pile, "cout");
    expect(pile).toEqual(["cout"]);
    expect(pileApres(pile, cible)).toHaveLength(2);
  });

  it("deux fenêtres enchaînées : Divination puis Présage", () => {
    let pile = pileApres([], cle({ targetingMode: "divination", deckPickerKeyword: "divination" }));
    pile = pileApres(pile, cle({ targetingMode: "divination", deckPickerKeyword: "presage" }));
    expect(pile).toHaveLength(2);
  });

  it("deux créneaux d'une même action sont deux étapes", () => {
    const slots = [{ slot: "kw_0", type: "any" as never }, { slot: "kw_1", type: "any" as never }];
    let pile = pileApres([], cle({ targetingMode: "spell_multi", spellTargetSlots: slots, currentTargetSlotIndex: 0 }));
    pile = pileApres(pile, cle({ targetingMode: "spell_multi", spellTargetSlots: slots, currentTargetSlotIndex: 1 }));
    expect(pile).toHaveLength(2);
  });

  it("pose terminée ou abandonnée : la pile se vide", () => {
    expect(pileApres(["cout", "cible:kw_0"], cle({ targetingMode: "none" }))).toEqual([]);
  });
});
