// POSITIONNEMENT +X/+Y : l'unité gagne +X ATK / +Y PV tant qu'elle tient SA
// PLACE sur le plateau de son contrôleur — gauche, droite ou centre.
//
// Quatrième aura conditionnelle (après Force des ancêtres, Pureté et Seuil
// Sacrificiel), et la première dont la condition porte sur la SOURCE plutôt
// que sur le joueur : elle se relit à chaque recalcul, parce qu'une arrivée,
// une mort ou un vol suffisent à déplacer tout le monde.
import { describe, expect, it } from "vitest";
import { applyAction, positionExigee, recalculateAuras } from "./engine";
import { tientPosition, type Position } from "./position";
import { mkCard, mkInstance, mkState } from "./test-harness";
import { activeThresholdGlows } from "./threshold-glow";
import type { Capability, CardInstance, GameState } from "./types";
import { scoreCarte } from "@/lib/card-engine/card-points";
import { BAREME_CALIBRE } from "@/lib/card-engine/bareme";
import { getCapabilities } from "./capability-adapter";
import { placeDePose } from "@/lib/sim/random-bot";

const garde = (position: Position, x = 2, y = 3, extra: Record<string, unknown> = {}, nom = "Garde") =>
  mkInstance(mkCard({
    name: nom, mana_cost: 3, attack: 2, health: 2,
    keywords: ["positionnement"] as never,
    keyword_instances: [{ id: "positionnement", x, y, position, ...extra }] as never,
  }));
const pion = (nom = "Pion") => mkInstance(mkCard({ name: nom, attack: 1, health: 1 }));

function stats(s: GameState, c: CardInstance, joueur = 0) {
  recalculateAuras(s.players[0], s.players[1]);
  const u = s.players[joueur].board.find((b) => b.instanceId === c.instanceId)!;
  return [u.currentAttack, u.currentHealth, u.maxHealth];
}

describe("la définition des places", () => {
  it("gauche = la première, droite = la dernière", () => {
    for (let n = 1; n <= 7; n++) {
      for (let i = 0; i < n; i++) {
        expect(tientPosition(n, i, "gauche")).toBe(i === 0);
        expect(tientPosition(n, i, "droite")).toBe(i === n - 1);
      }
    }
  });

  it("centre : la place du milieu ; en nombre pair, PERSONNE au centre", () => {
    const centres = (n: number) => Array.from({ length: n }, (_, i) => i).filter((i) => tientPosition(n, i, "centre"));
    expect(centres(1)).toEqual([0]);
    expect(centres(2)).toEqual([]);
    expect(centres(3)).toEqual([1]);
    expect(centres(4)).toEqual([]);
    expect(centres(5)).toEqual([2]);
    expect(centres(6)).toEqual([]);
    expect(centres(7)).toEqual([3]);
  });

  it("hors plateau, aucune place n'est tenue", () => {
    expect(tientPosition(3, -1, "gauche")).toBe(false);
    expect(tientPosition(0, 0, "centre")).toBe(false);
  });
});

describe("le bonus suit la place", () => {
  it("une unité SEULE est active quelle que soit la place exigée", () => {
    for (const p of ["gauche", "droite", "centre"] as const) {
      const s = mkState();
      const g = garde(p);
      s.players[0].board.push(g);
      expect(stats(s, g)).toEqual([4, 5, 5]); // 2/2 + 2/3
    }
  });

  it("droite : un jeton arrivé à sa droite éteint le bonus, sa mort le rallume", () => {
    const s = mkState();
    const g = garde("droite");
    s.players[0].board.push(pion(), g);
    expect(stats(s, g)).toEqual([4, 5, 5]);

    const jeton = pion("Jeton");
    s.players[0].board.push(jeton); // toute arrivée automatique se range à droite
    expect(stats(s, g)).toEqual([2, 2, 2]);

    s.players[0].board = s.players[0].board.filter((c) => c !== jeton);
    expect(stats(s, g)).toEqual([4, 5, 5]);
  });

  it("gauche : rien ne la déloge tant qu'on ne pose rien devant", () => {
    const s = mkState();
    const g = garde("gauche");
    s.players[0].board.push(g, pion(), pion());
    expect(stats(s, g)).toEqual([4, 5, 5]);
    s.players[0].board.push(pion());
    expect(stats(s, g)).toEqual([4, 5, 5]);
    s.players[0].board.unshift(pion());
    expect(stats(s, g)).toEqual([2, 2, 2]);
  });

  it("centre : tenue à 3, perdue dès que le plateau devient pair", () => {
    const s = mkState();
    const g = garde("centre");
    s.players[0].board.push(pion(), g, pion());
    expect(stats(s, g)).toEqual([4, 5, 5]);
    s.players[0].board.push(pion()); // 4 unités : plus de centre
    expect(stats(s, g)).toEqual([2, 2, 2]);
    s.players[0].board.push(pion()); // 5 unités : seul l'indice 2, elle est en 1
    expect(stats(s, g)).toEqual([2, 2, 2]);
    s.players[0].board.splice(3, 2); // retour à 3 unités : de nouveau au milieu
    expect(stats(s, g)).toEqual([4, 5, 5]);
    s.players[0].board.splice(0, 1); // 2 unités : pair, pas de centre
    expect(stats(s, g)).toEqual([2, 2, 2]);
    s.players[0].board.splice(1, 1); // seule : elle tient toutes les places
    expect(stats(s, g)).toEqual([4, 5, 5]);
  });

  it("poser une carte depuis la main à gauche déloge la porteuse de gauche", () => {
    const s = mkState();
    const g = garde("gauche");
    s.players[0].board.push(g);
    const carte = pion("Nouvelle");
    s.players[0].hand.push(carte);
    const apres = applyAction(s, { type: "play_card", cardInstanceId: carte.instanceId, boardPosition: 0 });
    const u = apres.players[0].board.find((c) => c.instanceId === g.instanceId)!;
    expect(apres.players[0].board[0].instanceId).toBe(carte.instanceId);
    expect([u.currentAttack, u.currentHealth, u.maxHealth]).toEqual([2, 2, 2]);
  });

  it("sans place écrite, la capacité exige la gauche", () => {
    const g = mkInstance(mkCard({ keywords: ["positionnement"] as never, keyword_instances: [{ id: "positionnement", x: 1, y: 1 }] as never }));
    expect(positionExigee(g)).toBe("gauche");
  });
});

describe("c'est le plateau du CONTRÔLEUR qui compte", () => {
  it("le plateau adverse ne change rien", () => {
    const s = mkState();
    const g = garde("droite");
    s.players[0].board.push(g);
    s.players[1].board.push(pion(), pion(), pion());
    expect(stats(s, g)).toEqual([4, 5, 5]);
  });

  it("une unité passée chez l'adversaire est jugée sur son nouveau plateau", () => {
    const s = mkState();
    const g = garde("droite");
    s.players[0].board.push(g, pion());
    expect(stats(s, g)).toEqual([2, 2, 2]);
    s.players[0].board = s.players[0].board.filter((c) => c !== g);
    s.players[1].board.push(pion(), g); // un vol range l'unité à droite
    expect(stats(s, g, 1)).toEqual([4, 5, 5]);
  });
});

describe("retrait du bonus", () => {
  it("perdre la place ne TUE pas une unité blessée : elle garde 1 PV", () => {
    const s = mkState();
    const g = garde("droite");
    s.players[0].board.push(g);
    expect(stats(s, g)).toEqual([4, 5, 5]);
    g.currentHealth = 2; // 3 dégâts subis
    s.players[0].board.push(pion());
    expect(stats(s, g)).toEqual([2, 1, 2]);
  });
});

describe("portée « toutes »", () => {
  it("les AUTRES unités alliées gagnent le bonus, pas la porteuse", () => {
    const s = mkState();
    const g = garde("gauche", 2, 3, { targetScope: "all_allies" });
    const a = pion("A");
    s.players[0].board.push(g, a);
    expect(stats(s, g)).toEqual([2, 2, 2]);
    expect(stats(s, a)).toEqual([3, 4, 4]);
  });

  it("deux sources s'additionnent", () => {
    const s = mkState();
    const g = garde("gauche", 1, 1, { targetScope: "all_allies" }, "G");
    const d = garde("droite", 2, 2, { targetScope: "all_allies" }, "D");
    const a = pion("A");
    s.players[0].board.push(g, a, d);
    expect(stats(s, a)).toEqual([4, 4, 4]);   // 1/1 + 1/1 + 2/2
    expect(stats(s, g)).toEqual([4, 4, 4]);   // 2/2 + le 2/2 de D
    expect(stats(s, d)).toEqual([3, 3, 3]);   // 2/2 + le 1/1 de G
  });
});

describe("transmission : la place voyage avec le don", () => {
  const don = (grantPosition: Position | undefined): Capability => ({
    uid: "don", trigger: "on_play", effectKind: "immediate", abilityId: "_composed",
    composed: {
      content: "grant_keyword", grantAbilityId: "positionnement", magnitude: { x: 2, y: 1 },
      ...(grantPosition ? { grantPosition } : {}),
      target: { entity: "unit", count: "all", side: "ally", location: "board", designation: "automatic" },
    },
  } as Capability);

  it("la receveuse doit elle-même tenir la place conférée", () => {
    const s = mkState();
    const gauche = pion("Gauche");
    const droite = pion("Droite");
    s.players[0].board.push(gauche, droite);
    const donneuse = mkInstance(mkCard({ name: "Donneuse", attack: 1, health: 1, capabilities: [don("droite")] }));
    s.players[0].hand.push(donneuse);
    // Posée au milieu : « Droite » reste la plus à droite.
    const apres = applyAction(s, { type: "play_card", cardInstanceId: donneuse.instanceId, boardPosition: 1 });
    const lire = (c: CardInstance) => {
      const u = apres.players[0].board.find((b) => b.instanceId === c.instanceId)!;
      return { pos: positionExigee(u), stats: [u.currentAttack, u.currentHealth] };
    };
    expect(lire(gauche)).toEqual({ pos: "droite", stats: [1, 1] });
    expect(lire(droite)).toEqual({ pos: "droite", stats: [3, 2] });
  });

  it("la carte qui écrit sa propre place la garde", () => {
    const g = garde("centre");
    g.grantedKeywordPosition = { positionnement: "droite" };
    expect(positionExigee(g)).toBe("centre");
  });
});

describe("le halo dit la même chose que le moteur", () => {
  it("luit quand la place est tenue, s'éteint sinon, jamais en main", () => {
    const s = mkState();
    const g = garde("droite");
    s.players[0].board.push(g);
    const halos = () => activeThresholdGlows(g.card, s, "P1", 0, g.instanceId).map((h) => h.abilityId);
    expect(halos()).toEqual(["positionnement"]);
    s.players[0].board.push(pion());
    expect(halos()).toEqual([]);
    expect(activeThresholdGlows(g.card, s, "P1").map((h) => h.abilityId)).toEqual([]);
  });
});

describe("barème : le prix dépend de la place", () => {
  const points = (position: Position) => {
    const carte = mkCard({
      mana_cost: 3, attack: 2, health: 2, keywords: ["positionnement"] as never,
      keyword_instances: [{ id: "positionnement", x: 2, y: 2, position }] as never,
    });
    const lignes = scoreCarte(BAREME_CALIBRE, { ...carte, capabilities: getCapabilities(carte) } as never).lignes;
    return lignes.find((l) => /positionnement/i.test(l.libelle))!.points;
  };
  it("gauche × 1,3 / centre × 1 / droite × 0,8", () => {
    const centre = points("centre");
    expect(centre).toBeGreaterThan(0);
    expect(points("gauche") / centre).toBeCloseTo(1.3, 2);
    expect(points("droite") / centre).toBeCloseTo(0.8, 2);
  });
});

describe("l'ordinateur pose en tenant compte des places", () => {
  it("sans Positionnement en jeu : tout à droite, comme avant", () => {
    expect(placeDePose([pion(), pion()], pion())).toBe(2);
  });
  it("une porteuse se pose à sa place", () => {
    const plateau = [pion(), pion(), pion()];
    expect(placeDePose(plateau, garde("gauche"))).toBe(0);
    expect(placeDePose(plateau, garde("droite"))).toBe(3);
    // Le centre n'existe qu'en nombre impair : sur 2 unités, elle se glisse au milieu.
    expect(tientPosition(3, placeDePose(plateau.slice(0, 2), garde("centre")), "centre")).toBe(true);
  });
  it("une autre unité se pose sans déloger la porteuse de droite", () => {
    const d = garde("droite");
    const k = placeDePose([pion(), d], pion());
    expect(k).toBeLessThanOrEqual(1);
  });
  it("…ni celle de gauche", () => {
    expect(placeDePose([garde("gauche"), pion()], pion())).toBe(2);
  });
});

describe("Positionnement conféré par une ACTION", () => {
  const action = (position?: Position) => mkInstance(mkCard({
    name: "Ordre de marche", card_type: "spell", attack: null, health: null, mana_cost: 0,
    keywords: ["positionnement"] as never,
    keyword_instances: [{ id: "positionnement", x: 2, y: 3, ...(position ? { position } : {}) }] as never,
  }));
  function jouer(position: Position | undefined, cible: "gauche" | "droite") {
    const s = mkState();
    const g = pion("Gauche"), d = pion("Droite");
    s.players[0].board.push(g, d);
    const a = action(position);
    s.players[0].hand.push(a);
    const visee = cible === "gauche" ? g : d;
    const apres = applyAction(s, { type: "play_card", cardInstanceId: a.instanceId, targetInstanceId: visee.instanceId, targetMap: { grant_target: visee.instanceId } } as never);
    const u = apres.players[0].board.find((b) => b.instanceId === visee.instanceId)!;
    return { pos: positionExigee(u), stats: [u.currentAttack, u.currentHealth], kw: u.card.keywords };
  }

  it("la capacité dérivée porte la place saisie", () => {
    const don = getCapabilities(action("droite").card).find((c) => c.effectKind === "grant")!;
    expect([don.abilityId, don.place, don.params]).toEqual(["positionnement", "droite", { x: 2, y: 3 }]);
  });

  it("la receveuse exige la place conférée et en tire +X/+Y quand elle la tient", () => {
    const r = jouer("droite", "droite");
    expect(r.kw).toContain("positionnement");
    expect(r.pos).toBe("droite");
    expect(r.stats).toEqual([3, 4]); // 1/1 + 2/3
  });

  it("conférée « droite » à l'unité de gauche : la capacité est là, le bonus non", () => {
    const r = jouer("droite", "gauche");
    expect(r.pos).toBe("droite");
    expect(r.stats).toEqual([1, 1]);
  });

  it("sans place saisie : gauche, comme une carte qui ne dit rien", () => {
    expect(jouer(undefined, "gauche").pos).toBe("gauche");
  });
});
