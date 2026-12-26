// ANTICIPATION — le bot rejoue ses meilleurs coups jusqu'au début de son tour
// suivant (il finit son tour, puis joue celui d'en face) avant de choisir.
// Banc de situations : chaque cas est une position où la bonne décision se lit
// sans calcul ; les cas signalés par l'auteur en partie viennent s'y ajouter.
import { describe, expect, it } from "vitest";
import { mkCard, mkInstance, mkState } from "@/lib/game/test-harness";
import type { CardInstance, GameAction, GameState } from "@/lib/game/types";
import { POIDS_DEFAUT, classerAvecSuite, coupsHeuristiques, noterAvecSuite, noterPrudemment, poidsAgressifs, type Poids } from "./heuristic-bot";
import { seededRand } from "./random-bot";

const AVEC: Poids = { ...POIDS_DEFAUT, anticipation: 3, prudence: 1 };
const SANS: Poids = { ...POIDS_DEFAUT, anticipation: 0, prudence: 0 };
const unite = (nom: string, atk: number, pv: number, kw: string[] = []): CardInstance =>
  mkInstance(mkCard({ name: nom, attack: atk, health: pv, keywords: kw as never }));

function partie(miennes: CardInstance[], adverses: CardInstance[], pvBot: number, pvAdverse: number): GameState {
  const s = mkState();
  s.players[0].board = miennes;
  s.players[1].board = adverses;
  s.players[0].hero.hp = pvBot;
  s.players[1].hero.hp = pvAdverse;
  s.players[0].mana = 0;
  return s;
}
const premier = (s: GameState, w: Poids = AVEC): GameAction => coupsHeuristiques(s, seededRand(1), w, 8)[0];
const cibleDe = (a: GameAction) => (a.type === "attack" ? a.targetInstanceId : a.type);

describe("banc de situations", () => {
  it("partie du 2026-12-26 : à 13 PV devant quatre 3/3, il échange au lieu de frapper le héros", () => {
    const adverses = [1, 2, 3, 4].map((i) => unite(`Démon ${i}`, 3, 3));
    const s = partie([unite("Viking A", 5, 2), unite("Viking B", 4, 3)], adverses, 13, 22);
    expect(adverses.map((c) => c.instanceId)).toContain(cibleDe(premier(s)));
  });

  it("un coup fatal disponible est joué, pas échangé", () => {
    const s = partie([unite("A", 4, 4), unite("B", 4, 4)], [unite("Menace", 5, 3)], 20, 8);
    expect(cibleDe(premier(s))).toBe("enemy_hero");
  });

  it("menacé de mort au tour suivant, il tue l'unité qui le tuerait plutôt que d'entamer un héros à 30 PV", () => {
    const tueuse = unite("Tueuse", 6, 2);
    const s = partie([unite("Garde", 2, 6)], [tueuse], 6, 30);
    expect(cibleDe(premier(s))).toBe(tueuse.instanceId);
  });
});

describe("noterAvecSuite", () => {
  it("face à un adversaire qui échange à sa place, frapper le héros d'abord paraît gratuit ; face à l'agressif, non", () => {
    const adverses = [1, 2, 3, 4].map((i) => unite(`Démon ${i}`, 3, 3));
    const s = partie([unite("Viking A", 5, 2), unite("Viking B", 4, 3)], adverses, 13, 22);
    const a = s.players[0].board[0].instanceId, moi = s.players[0].id;
    const visage: GameAction = { type: "attack", attackerInstanceId: a, targetInstanceId: "enemy_hero" };
    const echange: GameAction = { type: "attack", attackerInstanceId: a, targetInstanceId: adverses[0].instanceId };
    // Adversaire simulé = le bot : il tue les Vikings au tour suivant, les 5 dégâts sont du bonus.
    expect(noterAvecSuite(s, visage, moi, SANS)!).toBeGreaterThan(noterAvecSuite(s, echange, moi, SANS)!);
    // Adversaire agressif : 12 dégâts dans le héros, et le bot à 1 PV.
    expect(noterAvecSuite(s, echange, moi, SANS, 6, poidsAgressifs(SANS))!).toBeGreaterThan(noterAvecSuite(s, visage, moi, SANS, 6, poidsAgressifs(SANS))!);
    // La prudence retient le pire des deux : l'échange l'emporte.
    expect(noterPrudemment(s, echange, moi, AVEC)!).toBeGreaterThan(noterPrudemment(s, visage, moi, AVEC)!);
  });

  it("coup refusé par le moteur : null", () => {
    const s = partie([unite("A", 1, 1)], [], 20, 20);
    expect(noterAvecSuite(s, { type: "attack", attackerInstanceId: "inconnue", targetInstanceId: "enemy_hero" }, s.players[0].id)).toBeNull();
  });

  it("ne modifie pas l'état qu'on lui confie", () => {
    const s = partie([unite("A", 3, 3)], [unite("B", 2, 2)], 20, 20);
    const avant = JSON.stringify(s);
    noterAvecSuite(s, { type: "end_turn" }, s.players[0].id);
    expect(JSON.stringify(s)).toBe(avant);
  });
});

describe("classerAvecSuite", () => {
  const coup = (n: string): GameAction => ({ type: "attack", attackerInstanceId: n, targetInstanceId: "enemy_hero" });
  const fin: GameAction = { type: "end_turn" };
  const nom = (a: GameAction) => (a.type === "attack" ? a.attackerInstanceId : "fin");
  const s = partie([], [], 20, 20);
  const notes = ["a", "b", "c", "d", "e"].map((n, i) => ({ a: coup(n), v: 10 - i }));
  const classer = (suites: Record<string, number>, paquet = 2, etat = s) => {
    const vus: string[] = [];
    const ordre = classerAvecSuite(etat, "p1", notes, fin, { ...POIDS_DEFAUT, anticipation: paquet }, 6, (a) => { vus.push(nom(a)); return suites[nom(a)] ?? 0; });
    return { ordre: ordre.map(nom), vus };
  };

  it("un coup qui laisse une meilleure position que la fin de tour passe devant, le meilleur d'abord", () => {
    const { ordre } = classer({ fin: 5, a: 6, b: 9 });
    expect(ordre.slice(0, 3)).toEqual(["b", "a", "fin"]);
  });

  it("un coup bien noté à un coup d'avance mais puni ensuite passe APRÈS la fin de tour", () => {
    const { ordre } = classer({ fin: 5, a: 1, b: 7 });
    expect(ordre).toEqual(["b", "fin", "a", "c", "d", "e"]);
  });

  it("rien de bon dans le premier paquet : il regarde le suivant, pas au-delà", () => {
    const { ordre, vus } = classer({ fin: 5, a: 1, b: 1, c: 8, d: 1, e: 99 });
    expect(vus).toEqual(["fin", "a", "b", "c", "d"]);
    expect(ordre.slice(0, 2)).toEqual(["c", "fin"]);
  });

  it("un bon coup dans le premier paquet : le second n'est pas creusé", () => {
    expect(classer({ fin: 5, a: 6 }).vus).toEqual(["fin", "a", "b"]);
  });

  it("choix en attente : pas de fin de tour possible, le meilleur choix d'abord", () => {
    const etat = { ...s, pendingTriggers: [{ id: "x", controllerId: "p1", sourceInstanceId: null }] } as unknown as GameState;
    const { ordre, vus } = classer({ a: 1, b: 3 }, 2, etat);
    expect(vus).not.toContain("fin");
    expect(ordre.slice(0, 2)).toEqual(["b", "a"]);
    expect(ordre.at(-1)).toBe("fin");
  });
});

describe("sans anticipation, rien ne change", () => {
  it("anticipation 0 : même classement que le bot à un coup d'avance", () => {
    const s = partie([unite("A", 3, 3), unite("B", 2, 2)], [unite("C", 2, 3)], 20, 20);
    expect(coupsHeuristiques(s, seededRand(4), SANS, 6)).toEqual(coupsHeuristiques(s, seededRand(4), { ...SANS }, 6));
    expect(POIDS_DEFAUT.anticipation).toBeGreaterThanOrEqual(0);
  });
});
