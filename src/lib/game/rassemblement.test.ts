// RASSEMBLEMENT X — seules les UNITÉS de la race vont en main ; les actions
// rattachées à cette race sont défaussées (arbitrage de l'auteur, 2027-01-01 :
// le comportement est voulu, c'est le texte qui a été précisé).
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import { MAX_HAND_SIZE } from "./constants";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { GameAction, Keyword, KeywordInstance } from "./types";

function scene() {
  const s = mkState();
  const pisteuse = mkInstance(mkCard({
    name: "Pisteuse", mana_cost: 0, race: "Centaures",
    keywords: ["rassemblement"] as Keyword[],
    keyword_instances: [{ id: "rassemblement", x: 3 } as KeywordInstance],
    effect_text: "[Rassemblement 3]",
  }));
  const unite = mkInstance(mkCard({ name: "Unité centaure", race: "Centaures" }));
  const action = mkInstance(mkCard({ name: "Action centaure", race: "Centaures", card_type: "spell", attack: null, health: null }));
  const autre = mkInstance(mkCard({ name: "Unité d'une autre race", race: "Elfes" }));
  s.players[0].hand = [pisteuse];
  s.players[0].deck = [unite, action, autre, mkInstance(mkCard({ name: "Reste du deck" }))];
  return { s, pisteuse };
}
const jouer = (s: ReturnType<typeof mkState>, id: string) =>
  applyAction(s, { type: "play_card", cardInstanceId: id } as GameAction);
const noms = (l: { card: { name: string } }[]) => l.map((c) => c.card.name);

describe("Rassemblement X", () => {
  it("l'unité de la race va en main ; l'action de la race et l'autre race sont défaussées", () => {
    const { s, pisteuse } = scene();
    const apres = jouer(s, pisteuse.instanceId);
    expect(noms(apres.players[0].hand)).toEqual(["Unité centaure"]);
    expect(noms(apres.players[0].graveyard)).toEqual(["Action centaure", "Unité d'une autre race"]);
    expect(noms(apres.players[0].deck)).toEqual(["Reste du deck"]);
  });

  it("main pleine : l'unité de la race est défaussée elle aussi", () => {
    const { s, pisteuse } = scene();
    while (s.players[0].hand.length < MAX_HAND_SIZE + 1) s.players[0].hand.push(mkInstance(mkCard({ name: "Main" })));
    const apres = jouer(s, pisteuse.instanceId);
    expect(noms(apres.players[0].graveyard)).toContain("Unité centaure");
  });
});
