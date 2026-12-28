// OBJETS, LOT 1 — le socle.
//
// Le contrat de ce lot tient en une phrase : un objet se pose, dans une des
// places d'OBJET (à part des places d'unité, règle du 2026-12-13), et RIEN
// D'AUTRE DU JEU NE CHANGE. Ces tests vérifient
// donc surtout des absences — un objet qu'aucune aura ne voit, qu'aucun
// comptage ne compte, qu'aucune attaque ne peut viser.
//
// L'inertie n'est pas obtenue par une liste de gardes (il aurait fallu en poser
// ~135 dans engine.ts, et en manquer un se serait vu en partie, pas ici) mais
// par la STRUCTURE : les objets vivent hors de `board`, que tout le moteur
// balaie. Le dernier test de ce fichier est là pour que cette propriété ne se
// perde pas au prochain plafond écrit à la main.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { applyAction } from "./engine";
import { estUnObjet, estUneUnite, objetsDe, placeLibreObjet, placeLibrePour, placeLibreUnite } from "./items";
import { MAX_BOARD_SIZE, MAX_OBJETS_EN_JEU } from "./constants";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Card, CardInstance, GameAction, GameState } from "./types";

/** Un objet : type `item`, et ses stats portent le bonus qu'il conférera. */
const objet = (name: string, over: Partial<Card> = {}): CardInstance =>
  mkInstance(mkCard({ name, card_type: "item", mana_cost: 0, attack: 2, health: 1, alliance: "Humains", ...over }));

const creature = (name: string, over: Partial<Card> = {}): CardInstance =>
  mkInstance(mkCard({ name, mana_cost: 0, attack: 1, health: 1, alliance: "Humains", ...over }));

const poser = (s: GameState, inst: CardInstance): GameState => {
  s.players[0].hand.push(inst);
  return applyAction(s, { type: "play_card", cardInstanceId: inst.instanceId } as GameAction);
};

describe("Objets — la pose", () => {
  it("un objet joué rejoint la zone des objets, PAS le plateau", () => {
    const next = poser(mkState(), objet("Épée de Fer"));
    expect(next.players[0].board).toHaveLength(0);
    expect(objetsDe(next.players[0]).map(o => o.card.name)).toEqual(["Épée de Fer"]);
  });

  it("il ne part pas au cimetière comme le ferait un sort", () => {
    // Le défaut exact qu'il fallait éviter : sans branche dédiée dans playCard,
    // un objet tombait entre « créature » et « sort » — mana débité, carte
    // partie de la main, et rien nulle part.
    const next = poser(mkState(), objet("Épée de Fer"));
    expect(next.players[0].graveyard).toHaveLength(0);
    expect(next.players[0].hand).toHaveLength(0);
  });
});

describe("Objets — les places : 7 unités, et 2 objets À PART", () => {
  it("les plafonds valent 7 unités et 2 objets", () => {
    expect(MAX_BOARD_SIZE).toBe(7);
    expect(MAX_OBJETS_EN_JEU).toBe(2);
  });

  it("un objet ne prend PAS une place d'unité", () => {
    const s = mkState();
    s.players[0].board = Array.from({ length: MAX_BOARD_SIZE - 1 }, (_, i) => creature(`Soldat${i}`));
    const apres = poser(poser(s, objet("Épée")), objet("Bouclier"));
    expect(objetsDe(apres.players[0])).toHaveLength(2);
    // Deux objets en jeu, et la 7e unité se pose quand même.
    const plein = poser(apres, creature("Septième"));
    expect(plein.players[0].board).toHaveLength(MAX_BOARD_SIZE);
  });

  it("la 8e unité est refusée, même sans aucun objet", () => {
    const s = mkState();
    s.players[0].board = Array.from({ length: MAX_BOARD_SIZE }, (_, i) => creature(`Soldat${i}`));
    const soldat = creature("Huitième");

    const next = poser(s, soldat);
    expect(next.players[0].board).toHaveLength(MAX_BOARD_SIZE);
    // Action refusée ⇒ l'état d'origine est rendu tel quel, carte encore en main.
    expect(next.players[0].hand.some(c => c.instanceId === soldat.instanceId)).toBe(true);
  });

  it("un plateau plein d'unités accepte encore un objet", () => {
    const s = mkState();
    s.players[0].board = Array.from({ length: MAX_BOARD_SIZE }, (_, i) => creature(`Soldat${i}`));
    const next = poser(s, objet("Épée"));
    expect(objetsDe(next.players[0]).map(o => o.card.name)).toEqual(["Épée"]);
  });

  it("le 3e objet est refusé, équipés et libres comptant pareil", () => {
    const s = mkState();
    const porteur = creature("Porteur");
    s.players[0].board.push(porteur);
    const equipe = objet("Épée");
    equipe.equippedToInstanceId = porteur.instanceId;
    s.players[0].items = [equipe, objet("Bouclier")];
    const troisieme = objet("Heaume");

    const next = poser(s, troisieme);
    expect(objetsDe(next.players[0])).toHaveLength(MAX_OBJETS_EN_JEU);
    expect(next.players[0].hand.some(c => c.instanceId === troisieme.instanceId)).toBe(true);
  });

  it("deux objets en jeu n'empêchent pas de poser une unité", () => {
    const s = mkState();
    s.players[0].items = [objet("Épée"), objet("Bouclier")];
    const next = poser(s, creature("Soldat"));
    expect(next.players[0].board).toHaveLength(1);
  });

  it("sacrifice et repli ne libèrent que des places d'unité", () => {
    const s = mkState();
    s.players[0].board = Array.from({ length: MAX_BOARD_SIZE }, (_, i) => creature(`Soldat${i}`));
    s.players[0].items = [objet("Épée"), objet("Bouclier")];
    const p = s.players[0];
    expect(placeLibrePour(p, creature("X").card)).toBe(false);
    expect(placeLibrePour(p, creature("X").card, 1)).toBe(true);
    expect(placeLibrePour(p, objet("Y").card, 1)).toBe(false);
    expect(placeLibrePour(p, mkCard({ name: "Sort", card_type: "spell" }))).toBe(true);
  });

  it("`items` absent (partie en cours d'avant les objets) ne casse pas le comptage", () => {
    const s = mkState();
    s.players[0].board.push(creature("Soldat"));
    expect(s.players[0].items).toBeUndefined();
    expect(placeLibreObjet(s.players[0])).toBe(true);
    expect(placeLibreUnite(s.players[0])).toBe(true);
    expect(objetsDe(s.players[0])).toEqual([]);
  });
});

describe("Objets — l'inertie", () => {
  /** Plateau : un capitaine Commandement 2, un soldat, et un objet. */
  function table(): GameState {
    const s = mkState();
    s.players[0].board.push(creature("Soldat"));
    s.players[0].hand.push(mkInstance(mkCard({
      name: "Capitaine", mana_cost: 0, attack: 2, health: 3, alliance: "Humains",
      keywords: ["commandement"] as never,
      capabilities: [{ uid: "cw_0", targets: [], trigger: "automatic", effectKind: "immediate", abilityId: "commandement", params: { x: 2 } }] as never,
    })));
    return s;
  }

  it("aucune aura ne buffe un objet", () => {
    const s = table();
    s.players[0].items = [objet("Épée")];
    const cap = s.players[0].hand[0];
    const next = applyAction(s, { type: "play_card", cardInstanceId: cap.instanceId } as GameAction);

    const epee = objetsDe(next.players[0])[0];
    // Les stats de l'objet sont son BONUS futur, pas des stats de combat :
    // Commandement 2 ne doit pas les gonfler.
    expect(epee.currentAttack).toBe(2);
    expect(epee.maxHealth).toBe(1);
    // Le soldat, lui, reçoit bien son +2/+2 — l'aura fonctionne toujours.
    const soldat = next.players[0].board.find(c => c.card.name === "Soldat")!;
    expect(soldat.currentAttack).toBe(3);
  });

  it("un objet n'est pas une cible d'attaque", () => {
    const s = mkState();
    s.players[0].board.push(creature("Attaquant"));
    s.players[1].items = [objet("Bouclier adverse")];
    const attaquant = s.players[0].board[0];
    attaquant.hasSummoningSickness = false;

    // Viser l'objet : le moteur ne le trouve nulle part sur le plateau adverse,
    // l'action est donc sans effet.
    const cible = objetsDe(s.players[1])[0];
    const next = applyAction(s, {
      type: "attack", attackerInstanceId: attaquant.instanceId, targetInstanceId: cible.instanceId,
    } as GameAction);

    expect(objetsDe(next.players[1])[0].currentHealth).toBe(1);
  });

  it("les prédicats disent la même chose que la structure", () => {
    const epee = objet("Épée").card;
    const soldat = creature("Soldat").card;
    const sort = mkCard({ card_type: "spell", attack: null, health: null });

    expect(estUnObjet(epee)).toBe(true);
    expect(estUneUnite(epee)).toBe(false);

    expect(estUneUnite(soldat)).toBe(true);

    expect(estUneUnite(sort)).toBe(false);
    expect(estUnObjet(sort)).toBe(false);
  });
});

describe("Objets — garde-fou de structure", () => {
  it("aucun plafond n'est comparé à la main hors de items.ts", () => {
    // Les deux plafonds (unités, objets) ne se testent QUE par
    // `placeLibreUnite` / `placeLibreObjet` / `placeLibrePour`. Un
    // `board.length` ou un `items.length` comparé à la main ailleurs finirait
    // par regarder le mauvais plafond — et le ferait EN SILENCE : un objet
    // refusé faute de place d'unité, ou une 3e épée sur la table.
    const racine = path.join(__dirname, "..", "..", "..", "src");
    const fautifs: string[] = [];

    const visiter = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { visiter(p); continue; }
        if (!/\.tsx?$/.test(e.name) || e.name.includes(".test.")) continue;
        if (p.endsWith(path.join("game", "items.ts"))) continue;
        fs.readFileSync(p, "utf8").split("\n").forEach((ligne, i) => {
          if (!/MAX_BOARD_SIZE|MAX_OBJETS_EN_JEU/.test(ligne)) return;
          // `opponent.board.length === 0` (« y a-t-il un ennemi ? ») peut
          // légitimement cohabiter sur la même ligne : on ne s'alarme que
          // d'une longueur COMPARÉE au plafond.
          if (/(\.board|\.items|objetsDe\([^)]*\))\.length\s*(>=|<=|>|<|-)[^=]/.test(ligne)) {
            fautifs.push(`${path.relative(racine, p)}:${i + 1}`);
          }
        });
      }
    };
    visiter(racine);

    // Si ce test tombe : passez par les prédicats de items.ts.
    expect(fautifs).toEqual([]);
  });
});
