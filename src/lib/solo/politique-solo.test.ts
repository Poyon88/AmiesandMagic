import { describe, expect, it } from "vitest";
import type { Card, CardInstance, GameState } from "@/lib/game/types";
import { applyAction, initializeGame } from "@/lib/game/engine";
import { mkInstance } from "@/lib/game/test-harness";
import { coupsHeuristiques } from "@/lib/sim/heuristic-bot";
import { seededRand } from "@/lib/sim/random-bot";
import { simulerPartie, type DeckSim, type Politique } from "@/lib/sim/simulate";
import { auBotDeJouer, coupsSolo } from "./politique-solo";
import { vueDuBot } from "./vue-du-bot";

let id = 1;
const creature = (mana: number, attack: number, health: number, keywords: string[] = []): Card => ({
  id: id++, name: `C${id}`, mana_cost: mana, card_type: "creature", attack, health, effect_text: "",
  keywords, keyword_instances: null, spell_keywords: null, spell_effects: null, image_url: null, faction: "neutre",
} as unknown as Card);

const lib = [creature(1, 1, 2), creature(2, 2, 3), creature(3, 3, 3, ["taunt"]), creature(4, 4, 5), creature(5, 5, 5, ["charge"]), creature(2, 3, 1), creature(6, 6, 6), creature(1, 2, 1)];
const deck = (label: string): DeckSim => ({ label, hero: null, cards: lib.map((card) => ({ card, quantity: 6 })) });
const pools = { factionCardPool: lib, allSpellsPool: [], tokens: [] };

/** Politique de simulation : le bot équitable, pour le joueur qui doit décider. */
const solo: Politique = (s, r) => {
  const qui = s.phase === "mulligan"
    ? s.players[s.mulliganReady[0] ? 1 : 0].id
    : s.pendingTriggers?.[0]?.controllerId ?? s.players[s.currentPlayerIndex].id;
  return coupsSolo(s, qui, Math.floor(r() * 2 ** 31));
};
const heur: Politique = (s, r) => coupsHeuristiques(s, r);

/** Même partie vue du bot, mais avec une AUTRE information cachée : les cartes
 *  cachées de l'adversaire sont redistribuées, le deck du bot remélangé et la
 *  RNG du moteur changée. Tout ce qui est public est identique. */
function autreMondeCache(state: GameState, botId: string, graine: number): GameState {
  const rand = seededRand(graine);
  const iBot = state.players[0].id === botId ? 0 : 1;
  const bot = state.players[iBot], adv = state.players[1 - iBot];
  const cachees = [...adv.hand.filter((c) => !c.revelee), ...adv.deck];
  const cartes = cachees.map((c) => c.card).sort(() => rand() - 0.5);
  let k = 0;
  const autre = (c: CardInstance): CardInstance => ({ ...mkInstance(cartes[k++]), instanceId: c.instanceId });
  const advB = { ...adv, hand: adv.hand.map((c) => (c.revelee ? c : autre(c))), deck: adv.deck.map(autre) };
  const botB = { ...bot, deck: [...bot.deck].sort(() => rand() - 0.5) };
  return {
    ...state,
    players: (iBot === 0 ? [botB, advB] : [advB, botB]) as GameState["players"],
    rngState: (state.rngState ^ 0x5bd1e995) | 0,
  };
}

describe("bot équitable (solo)", () => {
  it("la vue ne contient plus aucune carte cachée de l'adversaire, ni l'ordre des decks, ni la RNG", () => {
    let s = initializeGame("humain", "bot", deck("a").cards, deck("b").cards, 0, 11, null, null, lib, [], null);
    s = applyAction(s, { type: "mulligan", playerId: "humain", replacedInstanceIds: [] });
    s = applyAction(s, { type: "mulligan", playerId: "bot", replacedInstanceIds: [] });
    s.players[0].hand[0].revelee = true;
    const a = vueDuBot(s, "bot", seededRand(5));
    const b = vueDuBot(autreMondeCache(s, "bot", 99), "bot", seededRand(5));
    expect(a).toEqual(b);
    // La carte espionnée, elle, reste ce qu'elle est.
    expect(a.players[0].hand[0].card).toBe(s.players[0].hand[0].card);
    // Le bot garde sa main et le contenu de son deck.
    expect(a.players[1].hand).toEqual(s.players[1].hand);
    expect(a.players[1].deck.map((c) => c.instanceId).sort()).toEqual(s.players[1].deck.map((c) => c.instanceId).sort());
    expect(a.rngState).not.toBe(s.rngState);
  });

  it("non-ingérence : la décision ne dépend pas de l'information cachée", () => {
    let s = initializeGame("humain", "bot", deck("a").cards, deck("b").cards, 1, 21, null, null, lib, [], null);
    const rand = seededRand(3);
    let decisions = 0;
    for (let n = 0; n < 400 && s.phase !== "finished"; n++) {
      let ordre: ReturnType<typeof coupsSolo>;
      if (auBotDeJouer(s, "bot")) {
        ordre = coupsSolo(s, "bot", 1000 + n);
        expect(coupsSolo(autreMondeCache(s, "bot", 7 + n), "bot", 1000 + n)).toEqual(ordre);
        decisions++;
      } else {
        ordre = coupsHeuristiques(s, rand).filter((x) => x.type !== "mulligan" || x.playerId === "humain");
      }
      const suivant = ordre.map((a) => { try { return applyAction(s, a); } catch { return s; } }).find((x) => x !== s);
      if (!suivant) break;
      s = suivant;
      if (s.onAttackWave) s.onAttackWave = undefined;
    }
    expect(decisions).toBeGreaterThan(20);
  });

  it("deux bots équitables vont au bout de la partie, sans blocage ni exception", () => {
    for (let seed = 1; seed <= 4; seed++) {
      const r = simulerPartie(deck("a"), deck("b"), seed, pools, [solo, solo]);
      expect(r.fin).toBe("victoire");
      expect(r.incidents.filter((i) => i.kind !== "refus")).toEqual([]);
    }
  });

  it("le bot équitable reste un adversaire sérieux face au bot omniscient", () => {
    let gains = 0;
    const parties = 12;
    for (let seed = 1; seed <= parties; seed++) {
      const soloEn = seed % 2;
      const r = simulerPartie(deck("a"), deck("b"), 300 + seed, pools, soloEn === 0 ? [solo, heur] : [heur, solo]);
      if (r.winner === soloEn) gains++;
    }
    // Decks miroirs : un bot qui jouerait au hasard tomberait sous 2 sur 12.
    expect(gains).toBeGreaterThanOrEqual(3);
  });
});
