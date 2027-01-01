// ÉCHANGES ET COURSE — le bot ne frappe plus le héros par défaut.
//
// Avant le 2026-12-25, un PV de héros valait autant qu'un point de créature,
// toujours : frapper le héros l'emportait sur presque tout échange, même à
// 30 PV. Ces cas fixent ce qui a changé, et `POIDS_ANCIENS` montre l'écart.
import { describe, expect, it } from "vitest";
import { mkCard, mkInstance, mkState } from "@/lib/game/test-harness";
import type { CardInstance, GameAction, GameState } from "@/lib/game/types";
import { POIDS_ANCIENS, coupsHeuristiques, type Poids } from "./heuristic-bot";
import { seededRand } from "./random-bot";

const unite = (nom: string, atk: number, pv: number, kw: string[] = []): CardInstance =>
  mkInstance(mkCard({ name: nom, attack: atk, health: pv, keywords: kw as never }));

function partie(miennes: CardInstance[], adverses: CardInstance[], pvAdverse: number): GameState {
  const s = mkState();
  s.players[0].board = miennes;
  s.players[1].board = adverses;
  s.players[1].hero.hp = pvAdverse;
  s.players[0].mana = 0;
  return s;
}

const premier = (s: GameState, w?: Poids): GameAction => coupsHeuristiques(s, seededRand(1), w, 8)[0];
const cibleDe = (a: GameAction) => (a.type === "attack" ? a.targetInstanceId : a.type);

describe("le bot échange quand le héros adverse est loin de la mort", () => {
  it("tue une unité dangereuse plutôt que de frapper un héros à 30 PV", () => {
    const menace = unite("Menace", 5, 3);
    const s = partie([unite("Lame", 3, 4)], [menace], 30);
    expect(cibleDe(premier(s))).toBe(menace.instanceId);
    // L'ancien bot, lui, allait au visage.
    expect(cibleDe(premier(s, POIDS_ANCIENS))).toBe("enemy_hero");
  });

  it("engage un échange à deux : la première attaque ne tue pas, la seconde achève", () => {
    const grosse = unite("Grosse", 4, 5);
    const s = partie([unite("A", 3, 5), unite("B", 2, 5)], [grosse], 30);
    expect(cibleDe(premier(s))).toBe(grosse.instanceId);
    // Sans le regard sur la suite d'attaques, ce premier coup paraît perdant.
    expect(cibleDe(premier(s, POIDS_ANCIENS))).toBe("enemy_hero");
  });
});

describe("le bot finit la partie quand il le peut", () => {
  it("ne gâche pas un coup fatal dans un échange", () => {
    const menace = unite("Menace", 5, 3);
    const s = partie([unite("A", 4, 4), unite("B", 4, 4)], [menace], 8);
    expect(cibleDe(premier(s))).toBe("enemy_hero");
  });

  it("préfère le héros à un échange à égalité quand il est proche de la mort", () => {
    const egale = unite("Égale", 3, 3);
    const s = partie([unite("A", 3, 3)], [egale], 5);
    expect(cibleDe(premier(s))).toBe("enemy_hero");
  });
});

describe("le bot défend quand il perd la course", () => {
  // Partie réelle du 2026-12-26 : l'ordinateur à 13 PV, deux unités (5/2 et
  // 4/3), face à quatre 3/3 et un héros à 22 PV. Douze dégâts l'attendent au
  // tour suivant : il lui en faudrait trois pour tuer, il lui en reste deux.
  function course(pvBot: number, pvAdverse = 22) {
    const adverses = [1, 2, 3, 4].map((i) => unite(`Démon ${i}`, 3, 3));
    const s = partie([unite("Viking A", 5, 2), unite("Viking B", 4, 3)], adverses, pvAdverse);
    s.players[0].hero.hp = pvBot;
    return { s, adverses: new Set(adverses.map((c) => c.instanceId)) };
  }

  it("échange ses unités contre celles qui le menacent plutôt que de frapper le héros", () => {
    const { s, adverses } = course(13);
    expect(adverses.has(cibleDe(premier(s)))).toBe(true);
  });

  it("loin du danger, le même plateau ne le fait pas renoncer au héros", () => {
    const { s } = course(30);
    expect(cibleDe(premier(s))).toBe("enemy_hero");
  });
});

describe("le bot compte le Poison", () => {
  // Partie du 2027-01-01 : un 1/1 Poison (qui meurt dans les deux cas) s'est
  // jeté sur une 2/1 au lieu d'empoisonner une 7/2, morte au tour suivant.
  it("empoisonne la grosse unité à 2 PV plutôt que de tuer la petite", () => {
    const grosse = unite("Grand Veneur", 7, 2);
    const petite = unite("Rabatteuse", 2, 1);
    const chaton = unite("Chaton", 1, 1, ["poison"]);
    const s = partie([chaton], [grosse, petite], 26);
    expect(cibleDe(premier(s))).toBe(grosse.instanceId);
  });

  it("une unité déjà condamnée par le Poison n'est plus une cible prioritaire", () => {
    const condamnee = unite("Condamnée", 7, 1);
    condamnee.isPoisoned = true;
    const saine = unite("Saine", 3, 2);
    const s = partie([unite("Lame", 3, 4)], [condamnee, saine], 30);
    expect(cibleDe(premier(s))).toBe(saine.instanceId);
  });
});
