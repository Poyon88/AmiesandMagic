// ORDRE D'AUTEUR entre mots-clés et effets composés (composed-position.ts).
import { describe, expect, it } from "vitest";
import { applyAction, initRNG } from "./engine";
import { getCapabilities } from "./capability-adapter";
import { orderCapabilitiesByAuthor, composedDisplayOrder, keywordDisplayOrder, spellKeywordDisplayOrder, POWER_ORDER_LAST } from "./composed-position";
import { sanitizeComposed } from "../cards/composedCapabilities";
import { movePowerUnified, unifiedPowerList } from "../card-forge/power-order";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Capability, Card, GameState, Keyword, SpellKeywordInstance } from "./types";

const compose = (uid: string, position: number | undefined, trigger: Capability["trigger"] = "on_play", content = "draw_cards"): Capability => ({
  uid, trigger, effectKind: "immediate", abilityId: "_composed",
  composed: { content: content as never, magnitude: { x: 1 } },
  ...(position != null ? { position } : {}),
});
const ids = (caps: Capability[]) => caps.map((c) => (c.composed ? c.uid : c.abilityId));

describe("orderCapabilitiesByAuthor", () => {
  it("sans position, un composé reste en queue (aucune carte existante ne bouge)", () => {
    const card = mkCard({ keywords: ["divination", "inspiration"] as never, capabilities: null });
    const caps = [compose("cx_0", undefined), ...getCapabilities(card)];
    expect(ids(orderCapabilitiesByAuthor(card, caps))).toEqual(["divination", "inspiration", "cx_0"]);
  });
  it("position 0 : devant tous les mots-clés ; position 1 : entre le 1er et le 2e", () => {
    const card = mkCard({ keywords: ["divination", "inspiration"] as never, capabilities: null });
    const base = getCapabilities(card);
    expect(ids(orderCapabilitiesByAuthor(card, [...base, compose("cx_0", 0)]))).toEqual(["cx_0", "divination", "inspiration"]);
    expect(ids(orderCapabilitiesByAuthor(card, [...base, compose("cx_0", 1)]))).toEqual(["divination", "cx_0", "inspiration"]);
    expect(ids(orderCapabilitiesByAuthor(card, [...base, compose("cx_0", 7)]))).toEqual(["divination", "inspiration", "cx_0"]);
  });
  it("deux composés de même position gardent leur ordre relatif", () => {
    const card = mkCard({ keywords: ["divination"] as never, capabilities: null });
    const out = orderCapabilitiesByAuthor(card, [...getCapabilities(card), compose("cx_0", 0), compose("cx_1", 0)]);
    expect(ids(out)).toEqual(["cx_0", "cx_1", "divination"]);
  });
  it("sort : positionné devant la mécanique `p` (index de spell_keywords)", () => {
    const card = mkCard({
      card_type: "spell", attack: null, health: null,
      spell_keywords: [{ id: "impact", amount: 1 }, { id: "guerison", amount: 1 }] as SpellKeywordInstance[],
      capabilities: null,
    });
    const base = getCapabilities(card);
    expect(ids(orderCapabilitiesByAuthor(card, [...base, compose("cx_0", 1, "spell_resolution")]))).toEqual(["impact", "cx_0", "guerison"]);
  });
  it("getCapabilities applique l'ordre d'auteur aux capacités PERSISTÉES", () => {
    const card = mkCard({ keywords: ["divination"] as never });
    const persisted = [...getCapabilities({ ...card, capabilities: null } as Card), compose("cx_0", 0)];
    const carte = mkCard({ keywords: ["divination"] as never, capabilities: persisted });
    expect(ids(getCapabilities(carte))).toEqual(["cx_0", "divination"]);
  });
  it("`order` CSS : composé positionné en p AVANT le mot-clé p, tout sous POWER_ORDER_LAST", () => {
    const card = { keywords: ["divination", "inspiration"] as unknown as Keyword[] };
    expect(composedDisplayOrder(compose("c", 1), 2)).toBeLessThan(keywordDisplayOrder(card, "inspiration"));
    expect(composedDisplayOrder(compose("c", 1), 2)).toBeGreaterThan(keywordDisplayOrder(card, "divination"));
    expect(composedDisplayOrder(compose("c", undefined), 2)).toBeGreaterThan(keywordDisplayOrder(card, "inspiration"));
    expect(composedDisplayOrder(compose("c", undefined), 2)).toBeLessThan(POWER_ORDER_LAST);
    expect(spellKeywordDisplayOrder(0)).toBeLessThan(spellKeywordDisplayOrder(1));
  });
});

describe("sanitizeComposed conserve la position", () => {
  it("entier ≥ 0 conservé, le reste écarté", () => {
    const base = { trigger: "spell_resolution", effectKind: "immediate", abilityId: "_composed", composed: { content: "draw_cards", magnitude: { x: 1 } } };
    expect(sanitizeComposed([{ ...base, uid: "a", position: 2 }])[0].position).toBe(2);
    expect(sanitizeComposed([{ ...base, uid: "a", position: -1 }])[0].position).toBeUndefined();
    expect(sanitizeComposed([{ ...base, uid: "a", position: 1.5 }])[0].position).toBeUndefined();
    expect(sanitizeComposed([{ ...base, uid: "a" }])[0].position).toBeUndefined();
  });
});

// Deck [A, B, C, D]. Divination (index 2) garde C sur le dessus et renvoie A, B
// au fond ; l'effet composé pioche 1. Composé APRÈS : la pioche prend C.
// Composé AVANT : la pioche prend A, puis Divination voit [B, C, D].
describe("moteur — créature : composé avant ou après la cascade des mots-clés", () => {
  function jouer(position: number | undefined): GameState {
    const s = mkState();
    s.players[0].deck = ["A", "B", "C", "D"].map((n) => mkInstance(mkCard({ name: n })));
    const ci = mkInstance(mkCard({
      name: "Devin", attack: 1, health: 1,
      keywords: ["divination"] as never,
      capabilities: [...getCapabilities(mkCard({ keywords: ["divination"] as never, capabilities: null })), compose("cx_0", position)],
    }));
    s.players[0].hand.push(ci);
    initRNG(3);
    return applyAction(s, { type: "play_card", cardInstanceId: ci.instanceId, deckChoiceIndices: { divination: 2 } });
  }
  const main = (st: GameState) => st.players[0].hand.map((c) => c.card.name);
  it("sans position : après la cascade (ancien comportement)", () => {
    expect(main(jouer(undefined))).toEqual(["C"]);
  });
  it("position 0 : avant la cascade", () => {
    const st = jouer(0);
    expect(main(st)).toEqual(["A"]);
    expect(st.players[0].deck.map((c) => c.card.name)).toEqual(["D", "B", "C"]);
  });
});

describe("moteur — sort : composé intercalé entre les mécaniques", () => {
  function lancer(position: number | undefined): GameState {
    const s = mkState();
    s.players[0].deck = ["A", "B", "C", "D"].map((n) => mkInstance(mkCard({ name: n })));
    const base = mkCard({
      name: "Lecture", card_type: "spell", attack: null, health: null, mana_cost: 1,
      spell_keywords: [{ id: "divination" }] as SpellKeywordInstance[], capabilities: null,
    });
    const ci = mkInstance({ ...base, capabilities: [...getCapabilities(base), compose("cx_0", position, "spell_resolution")] });
    s.players[0].hand.push(ci);
    initRNG(3);
    return applyAction(s, { type: "play_card", cardInstanceId: ci.instanceId, deckChoiceIndices: { divination: 2 } });
  }
  const main = (st: GameState) => st.players[0].hand.filter((c) => c.card.card_type !== "spell").map((c) => c.card.name);
  it("sans position : après les mécaniques", () => expect(main(lancer(undefined))).toEqual(["C"]));
  it("position 0 : avant Divination", () => expect(main(lancer(0))).toEqual(["A"]));
  it("position ≥ nombre de mécaniques : après", () => expect(main(lancer(5))).toEqual(["C"]));
});

describe("éditeurs — liste unifiée et déplacement", () => {
  const kws = ["armure", "divination", "inspiration"]; // armure = passif, hors panneau
  const visible = ["divination", "inspiration"];
  it("liste : composé sans position en queue, positionné à sa place", () => {
    expect(unifiedPowerList(kws, visible, [compose("c", undefined)]).map((p) => p.kind === "keyword" ? p.id : p.uid)).toEqual(["divination", "inspiration", "c"]);
    expect(unifiedPowerList(kws, visible, [compose("c", 1)]).map((p) => p.kind === "keyword" ? p.id : p.uid)).toEqual(["c", "divination", "inspiration"]);
    expect(unifiedPowerList(kws, visible, [compose("c", 2)]).map((p) => p.kind === "keyword" ? p.id : p.uid)).toEqual(["divination", "c", "inspiration"]);
  });
  it("monter un composé au-dessus d'un mot-clé → position = index du mot-clé (passifs comptés)", () => {
    const r = movePowerUnified(kws, visible, [compose("c", undefined)], { kind: "composed", uid: "c" }, -1);
    expect(r.composed[0].position).toBe(2); // devant inspiration (index 2 dans keywords)
    const r2 = movePowerUnified(kws, visible, r.composed.length ? [r.composed[0]] : [], { kind: "composed", uid: "c" }, -1);
    expect(r2.composed[0].position).toBe(1); // devant divination
    expect(r2.keywords).toEqual(kws); // les mots-clés ne bougent pas
  });
  it("descendre un mot-clé sous un composé = le composé remonte devant lui", () => {
    const r = movePowerUnified(kws, visible, [compose("c", 2)], { kind: "keyword", id: "divination" }, 1);
    expect(r.composed[0].position).toBe(1);
    expect(r.keywords).toEqual(kws);
  });
  it("mot-clé ↔ mot-clé : échange dans keywords, passif préservé", () => {
    const r = movePowerUnified(kws, visible, [], { kind: "keyword", id: "inspiration" }, -1);
    expect(r.keywords).toEqual(["armure", "inspiration", "divination"]);
  });
  it("composé ↔ composé : échange d'ordre et de position", () => {
    const r = movePowerUnified(kws, visible, [compose("a", 0), compose("b", 0)], { kind: "composed", uid: "b" }, -1);
    expect(r.composed.map((c) => c.uid)).toEqual(["b", "a"]);
  });
  it("en bout de liste : inchangé", () => {
    const r = movePowerUnified(kws, visible, [compose("c", undefined)], { kind: "composed", uid: "c" }, 1);
    expect(r.composed[0].position).toBeUndefined();
  });
});

// UNE POSITION QUI NE DÉSIGNE AUCUN MOT-CLÉ = EN QUEUE.
//
// Vu sur « Temple en Marche » (id 2390, 2026-12-29) : une action SANS mot-clé,
// deux effets composés — l'Invocation créée d'abord, sans position, puis des
// dégâts ajoutés ensuite, en position 0 (l'éditeur unifié donne à un nouvel
// effet la position « nombre de mots-clés », soit 0). Le « 0 » passait devant
// l'effet sans position : la carte affichait et jouait les dégâts AVANT
// l'Invocation, quel que soit l'ordre de création.
describe("position fantôme : aucun mot-clé à devancer", () => {
  const sansMotCle = () => mkCard({ card_type: "spell", attack: null, health: null, keywords: [] as never, spell_keywords: null, capabilities: null });

  it("tri : les deux composés gardent leur ordre de création", () => {
    const caps = [compose("cx_0", undefined, "spell_resolution"), compose("cx_1", 0, "spell_resolution")];
    expect(ids(orderCapabilitiesByAuthor(sansMotCle(), caps))).toEqual(["cx_0", "cx_1"]);
  });

  it("affichage : même `order` pour les deux, donc ordre de création à l'écran", () => {
    expect(composedDisplayOrder(compose("cx_1", 0), 0)).toBe(composedDisplayOrder(compose("cx_0", undefined), 0));
  });

  it("éditeur : la liste unifiée montre le même ordre", () => {
    const liste = unifiedPowerList([], [], [compose("cx_0", undefined), compose("cx_1", 0)]);
    expect(liste.map((p) => p.kind === "composed" ? p.uid : p.id)).toEqual(["cx_0", "cx_1"]);
  });

  it("éditeur : ▲ sur le second l'échange bien avec le premier", () => {
    const r = movePowerUnified([], [], [compose("cx_0", undefined), compose("cx_1", 0)], { kind: "composed", uid: "cx_1" }, -1);
    const liste = unifiedPowerList(r.keywords, [], r.composed);
    expect(liste.map((p) => p.kind === "composed" ? p.uid : p.id)).toEqual(["cx_1", "cx_0"]);
  });

  it("un mot-clé EXISTANT reste devancé : la position garde tout son sens", () => {
    const card = mkCard({ keywords: ["divination"] as never, capabilities: null });
    const caps = [compose("cx_0", undefined), ...getCapabilities(card), compose("cx_1", 0)];
    expect(ids(orderCapabilitiesByAuthor(card, caps))).toEqual(["cx_1", "divination", "cx_0"]);
  });

  it("action : un DON compte comme créneau, le composé en 0 passe devant lui", () => {
    // Garde du correctif du 2026-09-19 (« Nuit de la Chasse féerique »).
    const card = mkCard({ card_type: "spell", attack: null, health: null, keywords: ["raid"] as never, spell_keywords: null, capabilities: null });
    const caps = [compose("cx_0", undefined, "spell_resolution"), compose("cx_1", 0, "spell_resolution")];
    expect(ids(orderCapabilitiesByAuthor(card, caps).filter((c) => c.composed))).toEqual(["cx_1", "cx_0"]);
  });

  it("éditeur : descendre un composé sous le dernier mot-clé le pose juste après lui", () => {
    const kws = ["divination"];
    const r = movePowerUnified(kws, kws, [compose("q", undefined), compose("c", 0)], { kind: "composed", uid: "c" }, 1);
    const liste = unifiedPowerList(r.keywords, kws, r.composed);
    expect(liste.map((p) => p.kind === "composed" ? p.uid : p.id)).toEqual(["divination", "c", "q"]);
  });

  it("moteur : le premier effet créé se résout le premier", () => {
    // Renfort +1/+1 créé d'abord, puis 1 dégât à tous les alliés (position 0).
    // Dans l'ordre de création l'allié 1/1 survit à 2/1 ; à l'envers il meurt.
    const tousLesAllies = { entity: "unit", count: "all", side: "ally", location: "board", designation: "automatic" };
    const s = mkState();
    const allie = mkInstance(mkCard({ name: "Garde", attack: 1, health: 1 }));
    s.players[0].board.push(allie);
    const sort = mkInstance(mkCard({
      name: "Temple", card_type: "spell", attack: null, health: null, mana_cost: 0, keywords: [] as never, spell_keywords: null,
      capabilities: [
        { uid: "cx_0", trigger: "spell_resolution", effectKind: "immediate", abilityId: "_composed",
          composed: { content: "buff", magnitude: { x: 1, y: 1 }, target: tousLesAllies } },
        { uid: "cx_1", trigger: "spell_resolution", effectKind: "immediate", abilityId: "_composed", position: 0,
          composed: { content: "deal_damage", magnitude: { x: 1 }, target: tousLesAllies } },
      ] as never,
    }));
    s.players[0].hand.push(sort);
    const st = applyAction(s, { type: "play_card", cardInstanceId: sort.instanceId });
    const garde = st.players[0].board.find((c) => c.card.name === "Garde");
    expect(garde, "l'allié est mort : les dégâts sont partis avant le renfort").toBeDefined();
    expect(garde!.currentHealth).toBe(1);
  });
});
