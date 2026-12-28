// Dévoration — détruit une unité et la SOURCE absorbe définitivement ses stats.
//
// Constaté en partie avec « L'Ancêtre aux Mille Dents » : la capacité dévorait
// une créature AU HASARD, et cette fois-ci un allié du joueur qui venait de la
// jouer. Deux défauts distincts derrière ce seul symptôme :
//
//   1. `getCreatureTargets` savait déjà bâtir la liste de cibles de Dévoration,
//      mais l'ability manquait à `CREATURE_TARGETING_KEYWORDS` — donc
//      `creatureNeedsTarget` rendait faux, le picker ne s'ouvrait jamais et le
//      moteur retombait systématiquement sur le tirage au sort. Deux listes à
//      tenir d'accord, une seule tenue à jour.
//   2. Ce tirage puisait dans les DEUX plateaux. Choisir de dévorer son propre
//      allié reste une option légitime (sacrifier une grosse unité pour en
//      gonfler une autre) ; le faire AU HASARD ne l'est jamais.
import { describe, expect, it } from "vitest";
import { applyAction, creatureNeedsTarget, getCreatureTargets } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Capability, GameState } from "./types";

const ancetre = () => mkInstance(mkCard({
  name: "Ancêtre", mana_cost: 8, attack: 4, health: 4,
  keywords: ["devoration", "charge"] as never,
  capabilities: [
    { uid: "cw_0", targets: [], trigger: "on_play", effectKind: "immediate", abilityId: "devoration" },
    { uid: "cw_1", targets: [], trigger: "automatic", effectKind: "immediate", abilityId: "charge" },
  ] as unknown as Capability[],
}));

function table() {
  const s = mkState();
  s.players[0].id = "MOI";
  s.players[1].id = "LUI";
  s.players[0].board.push(mkInstance(mkCard({ name: "Allié", attack: 2, health: 3 })));
  s.players[1].board.push(mkInstance(mkCard({ name: "Ennemi", attack: 3, health: 5 })));
  return s;
}

const sur = (s: GameState) => s.players[0].board.find((c) => c.card.name === "Ancêtre")!;

describe("Dévoration — le joueur CHOISIT sa victime", () => {
  it("la carte réclame une cible à l'entrée en jeu", () => {
    expect(creatureNeedsTarget(ancetre().card)).toBe(true);
  });

  it("les deux plateaux sont proposés : dévorer son propre allié reste un choix", () => {
    const s = table();
    const ids = getCreatureTargets(s, ancetre().card);
    expect(ids).toContain(s.players[0].board[0].instanceId);
    expect(ids).toContain(s.players[1].board[0].instanceId);
  });
});

describe("Dévoration — absorption des stats", () => {
  it("la victime meurt et la source gagne SES stats, de façon suivie", () => {
    const s = table();
    const a = ancetre();
    s.players[0].hand.push(a);
    const victime = s.players[1].board[0];

    const st = applyAction(s, {
      type: "play_card", cardInstanceId: a.instanceId, targetInstanceId: victime.instanceId,
    });

    const src = sur(st);
    expect([src.currentAttack, src.currentHealth, src.maxHealth]).toEqual([7, 9, 9]); // 4/4 + 3/5
    // Les bonus vivent dans des champs DÉDIÉS : recalculateAuras rebâtit
    // currentAttack depuis la base et effacerait un simple `+=`.
    expect([src.devorationATKBonus, src.devorationPVBonus]).toEqual([3, 5]);
    // Dévorée : elle quitte le plateau ET la partie, sans passer au cimetière.
    expect(st.players[1].board).toHaveLength(0);
    expect(st.players[1].graveyard).toHaveLength(0);
  });

  it("dévorer un ALLIÉ désigné fonctionne aussi (sacrifice assumé)", () => {
    const s = table();
    const a = ancetre();
    s.players[0].hand.push(a);
    const allie = s.players[0].board[0];

    const st = applyAction(s, {
      type: "play_card", cardInstanceId: a.instanceId, targetInstanceId: allie.instanceId,
    });

    expect(sur(st).currentAttack).toBe(6); // 4 + 2
    expect(st.players[0].board.map((c) => c.card.name)).toEqual(["Ancêtre"]);
    expect(st.players[0].graveyard).toHaveLength(0);
  });
});

// Arbitrage du 2026-11-30 : une unité dévorée MEURT (ses effets « à la mort »
// jouent, elle compte comme morte ce tour) mais son corps est RETIRÉ DE LA
// PARTIE — il n'entre pas au cimetière et rien ne l'en ramène.
describe("Dévoration — la victime quitte la partie", () => {
  const devorer = (victime: ReturnType<typeof mkInstance>, camp: 0 | 1 = 1) => {
    const s = mkState();
    s.players[camp].board.push(victime);
    const a = ancetre();
    s.players[0].hand.push(a);
    return applyAction(s, { type: "play_card", cardInstanceId: a.instanceId, targetInstanceId: victime.instanceId });
  };
  const partout = (st: GameState, nom: string) => st.players.flatMap((p) =>
    [...p.board, ...p.hand, ...p.deck, ...p.graveyard]).filter((c) => c.card.name === nom);

  it("ses effets « à la mort » se déclenchent quand même", () => {
    const st = devorer(mkInstance(mkCard({ name: "Bombe", attack: 2, health: 2, keywords: ["malefice"] as never })));
    // Maléfice à la mort (dégâts = son ATK, 2) : l'Ancêtre (4/4 + 2/2 = 6 PV) en prend 2.
    expect(sur(st).currentHealth).toBe(4);
    expect(partout(st, "Bombe")).toHaveLength(0);
  });

  it("Résurrection ne la ramène pas", () => {
    const st = devorer(mkInstance(mkCard({ name: "Phénix", attack: 2, health: 2, keywords: ["resurrection"] as never })));
    expect(partout(st, "Phénix")).toHaveLength(0);
  });

  it("Cycle éternel ne la remet pas dans le deck", () => {
    const st = devorer(mkInstance(mkCard({ name: "Cyclique", attack: 2, health: 2, keywords: ["cycle_eternel"] as never })));
    expect(partout(st, "Cyclique")).toHaveLength(0);
  });

  it("un allié dévoré compte comme mort ce tour (Instinct de meute)", () => {
    const s = mkState();
    const allie = mkInstance(mkCard({ name: "Allié", attack: 2, health: 3, alliance: "Meute" as never }));
    s.players[0].board.push(allie);
    const a = ancetre();
    const loup = mkInstance(mkCard({ name: "Loup", mana_cost: 1, attack: 1, health: 1, alliance: "Meute" as never,
      keywords: ["instinct_de_meute"] as never, effect_text: "Instinct de meute 2" }));
    s.players[0].hand.push(a, loup);
    s.players[0].mana = 20;
    let st = applyAction(s, { type: "play_card", cardInstanceId: a.instanceId, targetInstanceId: allie.instanceId });
    st = applyAction(st, { type: "play_card", cardInstanceId: loup.instanceId });
    const l = st.players[0].board.find((c) => c.card.name === "Loup")!;
    expect(l.currentAttack).toBeGreaterThan(1);
  });
});

describe("Dévoration — le repli AU HASARD ne mange jamais son camp", () => {
  it("sans cible désignée, la victime est toujours ennemie", () => {
    for (let seed = 1; seed <= 8; seed++) {
      const s = table();
      s.rngState = seed;
      // Plusieurs alliés : avant le correctif, le tirage les incluait.
      s.players[0].board.push(mkInstance(mkCard({ name: "Allié2", attack: 5, health: 6 })));
      const a = ancetre();
      s.players[0].hand.push(a);

      const st = applyAction(s, { type: "play_card", cardInstanceId: a.instanceId });

      expect(st.players[0].graveyard, `graine ${seed}`).toHaveLength(0);
      expect(st.players[1].graveyard).toHaveLength(0);
      expect(st.players[1].board, `graine ${seed}`).toHaveLength(0); // l'ennemie a été dévorée
    }
  });

  it("aucun ennemi en jeu ⇒ personne n'est dévoré (et surtout pas un allié)", () => {
    const s = mkState();
    s.players[0].board.push(
      mkInstance(mkCard({ name: "AllieA", attack: 2, health: 3 })),
      mkInstance(mkCard({ name: "AllieB", attack: 5, health: 6 })),
    );
    const a = ancetre();
    s.players[0].hand.push(a);

    const st = applyAction(s, { type: "play_card", cardInstanceId: a.instanceId });

    expect(st.players[0].graveyard).toHaveLength(0);
    expect(sur(st).currentAttack).toBe(4); // aucun gain
  });
});

// « Rabatteuse du Charnier » : Dévoration COMPOSÉE visant la MAIN adverse. La
// victime n'est sur aucun plateau — le résolveur ne la trouvait pas et l'effet
// ne faisait rien, en silence.
describe("Dévoration composée — une unité de la main adverse", () => {
  const rabatteuse = () => mkInstance(mkCard({
    name: "Rabatteuse", mana_cost: 4, attack: 1, health: 1,
    capabilities: [{
      uid: "cx_0", trigger: "on_play", effectKind: "immediate", abilityId: "_composed",
      composed: { content: "devoration", target: { entity: "unit", count: 1, side: "enemy", location: "hand", designation: "random" } },
    }] as unknown as Capability[],
  }));

  it("la victime quitte la main et la partie (pas de cimetière), la source absorbe ses stats", () => {
    const s0 = mkState();
    const proie = mkInstance(mkCard({ name: "Proie", attack: 3, health: 5 }));
    s0.players[1].hand = [proie, mkInstance(mkCard({ name: "Sort", card_type: "spell", attack: null, health: null }))];
    const carte = rabatteuse();
    s0.players[0].hand.push(carte);
    s0.players[0].mana = 10;

    const s = applyAction(s0, { type: "play_card", cardInstanceId: carte.instanceId });

    expect(s.players[1].hand.map((c) => c.card.name)).toEqual(["Sort"]);
    expect(s.players[1].graveyard).toHaveLength(0);
    const source = s.players[0].board.find((c) => c.card.name === "Rabatteuse")!;
    expect([source.currentAttack, source.currentHealth, source.maxHealth]).toEqual([4, 6, 6]);
    // La victime est signalée pour être MONTRÉE : elle sort d'une zone cachée.
    expect(s.devorationEvents).toEqual([
      expect.objectContaining({ zone: "hand", ownerId: s.players[1].id, card: expect.objectContaining({ name: "Proie" }) }),
    ]);
  });

  it("main adverse sans unité : rien ne se passe", () => {
    const s0 = mkState();
    s0.players[1].hand = [mkInstance(mkCard({ name: "Sort", card_type: "spell", attack: null, health: null }))];
    const carte = rabatteuse();
    s0.players[0].hand.push(carte);
    s0.players[0].mana = 10;

    const s = applyAction(s0, { type: "play_card", cardInstanceId: carte.instanceId });
    expect(s.players[1].hand).toHaveLength(1);
    const source = s.players[0].board.find((c) => c.card.name === "Rabatteuse")!;
    expect([source.currentAttack, source.currentHealth]).toEqual([1, 1]);
  });
});
