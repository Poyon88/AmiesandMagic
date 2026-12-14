// APPRENTISSAGE — la créature retire un sort de la main et le MÉMORISE. Le sort
// devient un pouvoir activable : elle peut le relancer autant de fois qu'elle
// peut s'engager, SANS MANA mais en payant ses coûts additionnels. Depuis
// Apprentissage X (2026-10-20), seul un sort de coût ≤ X s'apprend ; depuis le
// 2026-12-14 ce coût est celui AFFICHÉ en main (réductions comprises).
//
// C'est la première capacité qui rend une carte RÉPÉTABLE. Quatre choses à
// verrouiller, par ordre d'importance :
//
//   1. **Le sort ne quitte JAMAIS la créature en se lançant.** S'il partait au
//      cimetière comme un sort ordinaire, la capacité n'aurait plus d'objet —
//      c'est le seul point qui la distingue d'une pioche déguisée.
//   2. **Le sort n'existe que sur le plateau.** Mort, retour en main, Silence ⇒
//      oubli. C'est le garde-fou qui paie la répétabilité : tuer la créature
//      détruit DEUX cartes.
//   3. **Le mana est offert, les coûts additionnels restent dus.** Et le piège est le test
//      de défausse : `canPlayCard` retranche 1 à la main pour la carte jouée,
//      or un sort mémorisé n'y est pas. Sans cette différence, un sort à
//      « défausser 1 » serait refusé alors qu'une carte attend en main.
//   4. **L'interface et le moteur doivent dire la MÊME chose.** Un bouton actif
//      sur une activation que le moteur refuse est indiscernable d'un bug.
import { describe, expect, it } from "vitest";
import { applyAction, apprentissageMaxCost, creatureCanCastLearnedSpell, handSpellsFor } from "./engine";
import { syncHash } from "./stateHash";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Card, GameState, KeywordInstance, SpellKeywordInstance } from "./types";

type Mode = "tap" | "end_of_turn" | "attack" | "low_hp";

/** Une créature porteuse d'Apprentissage. `mode` absent ⇒ entrée en jeu ;
 *  `x` absent ⇒ X vide, n'importe quel coût. */
function apprenante(opts: { name?: string; mode?: Mode; x?: number } = {}) {
  const { name = "Élève", mode, x } = opts;
  return mkInstance(mkCard({
    name, mana_cost: 1, attack: 2, health: 3,
    keywords: ["apprentissage"] as never,
    keyword_instances: [{ id: "apprentissage", ...(mode ? { mode } : {}), ...(x != null ? { x } : {}) }] as KeywordInstance[],
  } as Partial<Card>));
}

/** Un sort qui inflige 3 dégâts à une cible — observable sans ambiguïté. */
function trait(name = "Trait", extra: Partial<Card> = {}) {
  return mkInstance(mkCard({
    name, card_type: "spell", mana_cost: 2, attack: null, health: null,
    spell_keywords: [{ id: "impact", amount: 3 }] as SpellKeywordInstance[],
    ...extra,
  } as Partial<Card>));
}

const memorise = (s: GameState, nom = "Élève") =>
  s.players[0].board.find(c => c.card.name === nom)?.apprentissageSpell ?? null;

/** Pose l'apprenante et lui fait apprendre `sort`, déjà en main. */
function poserEtApprendre(s: GameState, sort: ReturnType<typeof mkInstance>, nom = "Élève") {
  const src = apprenante({ name: nom });
  s.players[0].hand.push(sort);
  s.players[0].hand.push(src);
  return applyAction(s, {
    type: "play_card", cardInstanceId: src.instanceId,
    learnSpellInstanceId: sort.instanceId,
  });
}

/** Lance le sort mémorisé par `nom`, sur `cible`. */
function lancer(s: GameState, cible: string, nom = "Élève") {
  const src = s.players[0].board.find(c => c.card.name === nom)!;
  return applyAction(s, {
    type: "play_card",
    cardInstanceId: src.apprentissageSpell!.instanceId,
    learnedFromInstanceId: src.instanceId,
    targetInstanceId: cible,
  });
}

/** Toutes les cartes de la partie, quelle que soit leur zone — sert à prouver
 *  qu'aucune n'est perdue ni dupliquée. */
function inventaire(s: GameState): string[] {
  const noms: string[] = [];
  for (const p of s.players) {
    for (const zone of [p.hand, p.board, p.deck, p.graveyard]) {
      for (const c of zone) {
        noms.push(c.card.name);
        if (c.apprentissageSpell) noms.push(c.apprentissageSpell.card.name);
      }
    }
  }
  return noms.sort();
}

// ───────────────────────────────────────────────────────────────────────────

describe("apprendre", () => {
  it("le sort désigné quitte la main et rejoint la créature", () => {
    const s = mkState();
    const sort = trait();
    const st = poserEtApprendre(s, sort);
    expect(memorise(st)?.card.name).toBe("Trait");
    expect(st.players[0].hand.some(c => c.card.name === "Trait")).toBe(false);
  });

  it("main SANS sort ⇒ no-op, et aucun tirage consommé", () => {
    const s = mkState();
    s.rngState = 4242;
    s.players[0].hand.push(mkInstance(mkCard({ name: "Bête", mana_cost: 1 })));
    const src = apprenante();
    s.players[0].hand.push(src);
    const st = applyAction(s, { type: "play_card", cardInstanceId: src.instanceId });
    expect(memorise(st)).toBeNull();
    expect(st.rngState).toBe(4242);
  });

  it("UN SEUL sort, définitif : un second déclenchement ne réapprend rien", () => {
    const s = mkState();
    const src = apprenante({ mode: "end_of_turn" });
    src.apprentissageSpell = trait("Premier");
    s.players[0].board.push(src);
    s.players[0].hand.push(trait("Second"));

    const st = applyAction(s, { type: "end_turn" });
    expect(memorise(st)?.card.name).toBe("Premier");
    expect(st.players[0].hand.some(c => c.card.name === "Second")).toBe(true);
  });

  it("une désignation introuvable n'apprend rien ET ne consomme aucun tirage", () => {
    // Le repli au hasard serait pire que l'inaction : il ne partirait que chez
    // le client dont la main diverge, et décalerait son flux aléatoire pour
    // tout le reste de la partie.
    const s = mkState();
    s.rngState = 999;
    s.players[0].hand.push(trait());
    const src = apprenante();
    s.players[0].hand.push(src);
    const st = applyAction(s, {
      type: "play_card", cardInstanceId: src.instanceId,
      learnSpellInstanceId: "instance-qui-n-existe-pas",
    });
    expect(memorise(st)).toBeNull();
    expect(st.rngState).toBe(999);
  });
});

describe("lancer le sort mémorisé", () => {
  function prete(): { s: GameState; cible: string } {
    const s = mkState();
    const victime = mkInstance(mkCard({ name: "Victime", attack: 1, health: 20 }));
    s.players[1].board.push(victime);
    const st = poserEtApprendre(s, trait());
    st.players[0].board.find(c => c.card.name === "Élève")!.hasSummoningSickness = false;
    return { s: st, cible: victime.instanceId };
  }

  it("le sort résout, et la créature s'engage", () => {
    const { s, cible } = prete();
    const st = lancer(s, cible);
    expect(st.players[1].board[0].currentHealth).toBe(17);
    expect(st.players[0].board.find(c => c.card.name === "Élève")!.tapped).toBe(true);
  });

  it("le sort RESTE mémorisé — c'est tout le propos", () => {
    const { s, cible } = prete();
    const st = lancer(s, cible);
    expect(memorise(st)?.card.name).toBe("Trait");
  });

  it("il ne va JAMAIS au cimetière, et rien n'est perdu ni dupliqué", () => {
    const { s, cible } = prete();
    const avant = inventaire(s);
    const st = lancer(s, cible);
    expect(st.players[0].graveyard.some(c => c.card.name === "Trait")).toBe(false);
    expect(inventaire(st)).toEqual(avant);
  });

  it("relançable au tour suivant, une fois la créature désengagée", () => {
    const { s, cible } = prete();
    let st = lancer(s, cible);
    expect(st.players[1].board[0].currentHealth).toBe(17);
    // Désengagement, comme au début du tour du contrôleur.
    st.players[0].board.find(c => c.card.name === "Élève")!.tapped = false;
    st.players[0].mana = 10;
    st = lancer(st, cible);
    expect(st.players[1].board[0].currentHealth).toBe(14);
    expect(memorise(st)?.card.name).toBe("Trait");
  });

  it("une créature ENGAGÉE, PARALYSÉE ou avec le mal d'invocation ne peut pas lancer", () => {
    for (const abimer of [
      (c: ReturnType<typeof mkInstance>) => { c.tapped = true; },
      (c: ReturnType<typeof mkInstance>) => { c.isParalyzed = true; },
      (c: ReturnType<typeof mkInstance>) => { c.hasSummoningSickness = true; },
    ]) {
      const { s, cible } = prete();
      abimer(s.players[0].board.find(c => c.card.name === "Élève")!);
      const st = lancer(s, cible);
      expect(st).toBe(s); // action refusée, état inchangé
    }
  });

  it("une action forgée sur un sort qui n'est pas celui mémorisé est refusée", () => {
    const { s, cible } = prete();
    const src = s.players[0].board.find(c => c.card.name === "Élève")!;
    const st = applyAction(s, {
      type: "play_card", cardInstanceId: "autre-instance",
      learnedFromInstanceId: src.instanceId, targetInstanceId: cible,
    });
    expect(st).toBe(s);
  });
});

describe("les coûts", () => {
  function avecSort(sort: ReturnType<typeof mkInstance>, mana = 10) {
    const s = mkState();
    const victime = mkInstance(mkCard({ name: "Victime", attack: 1, health: 20 }));
    s.players[1].board.push(victime);
    const st = poserEtApprendre(s, sort);
    const src = st.players[0].board.find(c => c.card.name === "Élève")!;
    src.hasSummoningSickness = false;
    st.players[0].mana = mana;
    return { s: st, cible: victime.instanceId, src };
  }

  it("SANS MANA : lancé à 0 mana, l'interface comme le moteur l'acceptent", () => {
    const { s, cible, src } = avecSort(trait(), 0); // le Trait coûte 2
    expect(creatureCanCastLearnedSpell(s, src.instanceId)).toBe(true);
    const st = lancer(s, cible);
    expect(st).not.toBe(s);
    expect(st.players[1].board[0].currentHealth).toBe(17);
  });

  it("le mana n'est JAMAIS débité", () => {
    const { s, cible } = avecSort(trait(), 10);
    const st = lancer(s, cible);
    expect(st.players[0].mana).toBe(10);
  });

  it("LE PIÈGE : « défausser 1 » passe avec EXACTEMENT une carte en main", () => {
    // `canPlayCard` retranche 1 à la main pour la carte jouée — or un sort
    // mémorisé n'y est pas. Reprendre ce `-1` refuserait l'activation alors
    // qu'une carte attend bel et bien en main.
    const { s, cible, src } = avecSort(trait("Trait", { discard_cost: 1 } as Partial<Card>));
    const rebut = mkInstance(mkCard({ name: "Rebut", mana_cost: 0 }));
    s.players[0].hand = [rebut];

    expect(creatureCanCastLearnedSpell(s, src.instanceId)).toBe(true);
    const st = applyAction(s, {
      type: "play_card", cardInstanceId: src.apprentissageSpell!.instanceId,
      learnedFromInstanceId: src.instanceId, targetInstanceId: cible,
      discardInstanceIds: [rebut.instanceId],
    });
    expect(st.players[1].board[0].currentHealth).toBe(17);
    expect(st.players[0].hand).toHaveLength(0);
    expect(st.players[0].graveyard.some(c => c.card.name === "Rebut")).toBe(true);
  });

  it("main VIDE et « défausser 1 » ⇒ refusé", () => {
    const { s, src } = avecSort(trait("Trait", { discard_cost: 1 } as Partial<Card>));
    s.players[0].hand = [];
    expect(creatureCanCastLearnedSpell(s, src.instanceId)).toBe(false);
  });

  it("coût en PV : débité, et refusé s'il serait mortel", () => {
    const { s, cible, src } = avecSort(trait("Saignée", { life_cost: 3 } as Partial<Card>));
    const st = lancer(s, cible);
    expect(st.players[0].hero.hp).toBe(s.players[0].hero.hp - 3);

    const mourant = avecSort(trait("Saignée", { life_cost: 3 } as Partial<Card>));
    mourant.s.players[0].hero.hp = 3;
    expect(creatureCanCastLearnedSpell(mourant.s, mourant.src.instanceId)).toBe(false);
  });

  it("coût d'exil : refusé si le deck est trop court", () => {
    const { s, src } = avecSort(trait("Trait", { exile_cost: 2 } as Partial<Card>));
    s.players[0].deck = [mkInstance(mkCard({ name: "Seule" }))];
    expect(creatureCanCastLearnedSpell(s, src.instanceId)).toBe(false);
  });
});

describe("oublier — le sort n'existe que sur le plateau", () => {
  it("à la MORT, le sort disparaît avec elle", () => {
    const s = mkState();
    const st = poserEtApprendre(s, trait());
    const src = st.players[0].board.find(c => c.card.name === "Élève")!;
    const bourreau = mkInstance(mkCard({ name: "Bourreau", attack: 9, health: 9 }));
    st.players[1].board.push(bourreau);
    st.currentPlayerIndex = 1;

    const apres = applyAction(st, {
      type: "attack", attackerInstanceId: bourreau.instanceId, targetInstanceId: src.instanceId,
    });
    const depouille = apres.players[0].graveyard.find(c => c.card.name === "Élève")!;
    expect(depouille.apprentissageSpell).toBeUndefined();
    expect(apres.players[0].graveyard.some(c => c.card.name === "Trait")).toBe(false);
  });

  it("REJOUÉE après un retour en main, elle ne connaît plus rien", () => {
    const s = mkState();
    const src = apprenante();
    src.apprentissageSpell = trait("Ancien");
    s.players[0].hand.push(src);
    // Rejouée sans rien désigner : elle ne doit pas retrouver « Ancien ».
    const st = applyAction(s, { type: "play_card", cardInstanceId: src.instanceId });
    expect(memorise(st)).toBeNull();
  });

  it("le SILENCE le lui fait oublier", () => {
    const s = mkState();
    const st = poserEtApprendre(s, trait());
    const src = st.players[0].board.find(c => c.card.name === "Élève")!;
    const silence = mkInstance(mkCard({
      name: "Silence", card_type: "spell", mana_cost: 1, attack: null, health: null,
      spell_keywords: [{ id: "silence" }] as SpellKeywordInstance[],
    } as Partial<Card>));
    st.players[0].hand.push(silence);

    const apres = applyAction(st, {
      type: "play_card", cardInstanceId: silence.instanceId, targetInstanceId: src.instanceId,
    });
    expect(memorise(apres)).toBeNull();
  });
});

describe("sans fenêtre de choix, le moteur désigne au hasard", () => {
  function enFinDeTour(seed: number) {
    const s = mkState();
    s.rngState = seed;
    const src = apprenante({ mode: "end_of_turn" });
    s.players[0].board.push(src);
    for (const n of ["Alpha", "Beta", "Gamma"]) s.players[0].hand.push(trait(n));
    return applyAction(s, { type: "end_turn" });
  }

  it("apprend bel et bien quelque chose", () => {
    expect(memorise(enFinDeTour(7))).not.toBeNull();
  });

  it("est DÉTERMINISTE : même graine, même sort appris", () => {
    expect(memorise(enFinDeTour(123))?.card.name).toBe(memorise(enFinDeTour(123))?.card.name);
  });

  it("des graines différentes finissent par apprendre autre chose", () => {
    const vus = new Set([1, 2, 3, 4, 5, 6, 7, 8].map(g => memorise(enFinDeTour(g))?.card.name));
    expect(vus.size).toBeGreaterThan(1);
  });
});

describe("le sort mémorisé est une VÉRITÉ DE JEU", () => {
  it("il entre dans le hash de synchro", () => {
    // Contrairement aux indices d'animation : deux états qui ne diffèrent que
    // par le sort appris DOIVENT se distinguer, sinon un client resterait sur
    // une créature sans pouvoir sans que rien ne le signale.
    const a = poserEtApprendre(mkState(), trait());
    const b = poserEtApprendre(mkState(), trait());
    b.players[0].board.find(c => c.card.name === "Élève")!.apprentissageSpell = undefined;
    expect(syncHash(a)).not.toBe(syncHash(b));
  });
});

describe("l'interface et le moteur disent la même chose", () => {
  it("le prédicat refuse exactement ce que le moteur refuse", () => {
    // La garde qui empêche un bouton actif sur une activation impossible.
    const cas: Array<(s: GameState) => void> = [
      (s) => { s.players[0].board[0].tapped = true; },
      (s) => { s.players[0].board[0].isParalyzed = true; },
      (s) => { s.players[0].board[0].hasSummoningSickness = true; },
      // Coût en PV mortel : un coût additionnel reste dû même sans mana.
      (s) => { s.players[0].board[0].apprentissageSpell!.card = { ...s.players[0].board[0].apprentissageSpell!.card, life_cost: 99 }; },
      (s) => { s.players[0].board[0].apprentissageSpell = undefined; },
    ];
    for (const abimer of cas) {
      const base = mkState();
      const victime = mkInstance(mkCard({ name: "Victime", attack: 1, health: 20 }));
      base.players[1].board.push(victime);
      const s = poserEtApprendre(base, trait());
      s.players[0].board[0].hasSummoningSickness = false;
      abimer(s);
      const src = s.players[0].board[0];
      expect(creatureCanCastLearnedSpell(s, src.instanceId)).toBe(false);
      const st = applyAction(s, {
        type: "play_card",
        cardInstanceId: src.apprentissageSpell?.instanceId ?? "néant",
        learnedFromInstanceId: src.instanceId,
        targetInstanceId: victime.instanceId,
      });
      expect(st).toBe(s);
    }
  });

  it("…et l'autorise quand tout est réuni", () => {
    const base = mkState();
    base.players[1].board.push(mkInstance(mkCard({ name: "Victime", attack: 1, health: 20 })));
    const s = poserEtApprendre(base, trait());
    s.players[0].board[0].hasSummoningSickness = false;
    expect(creatureCanCastLearnedSpell(s, s.players[0].board[0].instanceId)).toBe(true);
  });
});

describe("lancer le sort appris est une ACTIVATION", () => {
  /** Une apprenante TAPIE dans l'Ombre, sort déjà mémorisé, prête à lancer. */
  function tapie(mana = 10) {
    const s = mkState();
    const victime = mkInstance(mkCard({ name: "Victime", attack: 1, health: 20 }));
    s.players[1].board.push(victime);
    const src = mkInstance(mkCard({
      name: "Chamanesse", mana_cost: 1, attack: 2, health: 4,
      keywords: ["apprentissage", "ombre"] as never,
      keyword_instances: [{ id: "apprentissage" }] as KeywordInstance[],
    } as Partial<Card>));
    src.apprentissageSpell = trait();
    src.hasSummoningSickness = false;
    s.players[0].board.push(src);
    s.players[0].mana = mana;
    return { s, src, cible: victime.instanceId };
  }

  it("elle RÉVÈLE l'Ombre — sinon elle relancerait son sort en restant intouchable", () => {
    // Le mot-clé promet « tant qu'elle n'a pas effectué une action (attaque OU
    // capacité) ». Le sort appris passe par playCard et non par tapActivate,
    // qui est le seul endroit où la révélation était écrite : ce chemin
    // réintroduisait le défaut déjà corrigé sur les pouvoirs au tap.
    const { s, src, cible } = tapie();
    expect(src.ombreRevealed).toBe(false);
    const st = lancer(s, cible, "Chamanesse");
    expect(st.players[0].board.find(c => c.card.name === "Chamanesse")!.ombreRevealed).toBe(true);
  });

  it("une activation REFUSÉE ne révèle rien", () => {
    // Coût en PV mortel : l'action est rejetée, l'état d'origine est rendu tel
    // quel. Révéler une Ombre pour une activation qui n'a pas eu lieu la
    // rendrait attaquable sans qu'elle ait rien fait.
    const { s, src, cible } = tapie();
    src.apprentissageSpell = trait("Saignée", { life_cost: 99 } as Partial<Card>);
    const st = lancer(s, cible, "Chamanesse");
    expect(st).toBe(s);
    expect(s.players[0].board[0].ombreRevealed).toBe(false);
  });

  it("elle s'engage, et ne peut donc pas relancer dans le même tour", () => {
    const { s, cible } = tapie();
    const st = lancer(s, cible, "Chamanesse");
    const apres = st.players[0].board.find(c => c.card.name === "Chamanesse")!;
    expect(apres.tapped).toBe(true);
    expect(creatureCanCastLearnedSpell(st, apres.instanceId)).toBe(false);
  });
});

describe("Apprentissage X — X plafonne le coût du sort apprenable", () => {
  const gros = (name = "Gros") => trait(name, { mana_cost: 5 } as Partial<Card>);

  it("le picker (handSpellsFor) ne propose que les sorts de coût ≤ X", () => {
    const s = mkState();
    const src = apprenante({ x: 2 });
    s.players[0].hand.push(trait("Petit"), gros());
    expect(apprentissageMaxCost(src)).toBe(2);
    expect(handSpellsFor(s.players[0], apprentissageMaxCost(src)).map(c => c.card.name)).toEqual(["Petit"]);
  });

  it("un sort désigné AU-DELÀ de X n'est pas appris, et rien n'est tiré", () => {
    const s = mkState();
    s.rngState = 777;
    const g = gros();
    const src = apprenante({ x: 2 });
    s.players[0].hand.push(g, src);
    const st = applyAction(s, { type: "play_card", cardInstanceId: src.instanceId, learnSpellInstanceId: g.instanceId });
    expect(memorise(st)).toBeNull();
    expect(st.players[0].hand.some(c => c.card.name === "Gros")).toBe(true);
    expect(st.rngState).toBe(777);
  });

  it("aucun sort ≤ X en main ⇒ rien appris, aucun tirage consommé", () => {
    const s = mkState();
    s.rngState = 4242;
    s.players[0].board.push(apprenante({ mode: "end_of_turn", x: 2 }));
    s.players[0].hand.push(gros("A"), gros("B"));
    const st = applyAction(s, { type: "end_turn" });
    expect(memorise(st)).toBeNull();
    expect(st.players[0].hand.filter(c => c.card.name === "A" || c.card.name === "B")).toHaveLength(2);
  });

  it("le tirage au hasard ne retient QUE les sorts ≤ X", () => {
    for (const seed of [1, 2, 3, 17, 99, 12345]) {
      const s = mkState();
      s.rngState = seed;
      s.players[0].board.push(apprenante({ mode: "end_of_turn", x: 2 }));
      s.players[0].hand.push(gros("A"), trait("Petit"), gros("B"));
      const st = applyAction(s, { type: "end_turn" });
      expect(memorise(st)?.card.name).toBe("Petit");
    }
  });

  // RÈGLE DU COÛT AFFICHÉ (2026-12-14) : en main, X se compare au coût réduit.
  const canaliseuse = () => mkInstance(mkCard({ name: "Canaliseuse", attack: 1, health: 1, keywords: ["canalisation"] as never }));

  it("Canalisation ramène un sort sous X : il devient apprenable", () => {
    const s = mkState();
    const moyen = trait("Moyen", { mana_cost: 3 } as Partial<Card>);
    const src = apprenante({ x: 2 });
    s.players[0].hand.push(moyen, src);
    expect(handSpellsFor(s.players[0], 2)).toHaveLength(0);
    s.players[0].board.push(canaliseuse());
    expect(handSpellsFor(s.players[0], 2).map(c => c.card.name)).toEqual(["Moyen"]);
    const st = applyAction(s, { type: "play_card", cardInstanceId: src.instanceId, learnSpellInstanceId: moyen.instanceId });
    expect(memorise(st)?.card.name).toBe("Moyen");
  });

  it("jugé une seule fois : le sort reste appris quand la Canalisation disparaît", () => {
    const s = mkState();
    const moyen = trait("Moyen", { mana_cost: 3 } as Partial<Card>);
    const src = apprenante({ x: 2 });
    s.players[0].hand.push(moyen, src);
    s.players[0].board.push(canaliseuse());
    const st = applyAction(s, { type: "play_card", cardInstanceId: src.instanceId, learnSpellInstanceId: moyen.instanceId });
    st.players[0].board = st.players[0].board.filter(c => c.card.name !== "Canaliseuse");
    const apres = applyAction(applyAction(st, { type: "end_turn" }), { type: "end_turn" });
    expect(memorise(apres)?.card.name).toBe("Moyen");
  });

  it("Canalisation ne descend pas sous 1 : Apprentissage 1 n'apprend pas tout", () => {
    const s = mkState();
    s.players[0].board.push(canaliseuse(), canaliseuse(), canaliseuse(), canaliseuse());
    s.players[0].hand.push(trait("Deux"), gros());
    // 2 → 1 et 5 → 1 : le plancher de Canalisation est 1, les deux passent.
    expect(handSpellsFor(s.players[0], 1).map(c => c.card.name)).toEqual(["Deux", "Gros"]);
    s.players[0].board = s.players[0].board.slice(0, 1);
    // Une seule : 2 → 1 passe, 5 → 4 non.
    expect(handSpellsFor(s.players[0], 1).map(c => c.card.name)).toEqual(["Deux"]);
  });

  it("une réduction gravée sur la carte (Concentration) compte aussi", () => {
    const s = mkState();
    const moyen = trait("Moyen", { mana_cost: 3 } as Partial<Card>);
    moyen.manaCostReduction = 1;
    s.players[0].hand.push(moyen);
    expect(handSpellsFor(s.players[0], 2).map(c => c.card.name)).toEqual(["Moyen"]);
  });

  it("l'apprenante encore en main compte sa propre Canalisation dans l'offre", () => {
    const s = mkState();
    const moyen = trait("Moyen", { mana_cost: 3 } as Partial<Card>);
    const src = mkInstance(mkCard({
      name: "Élève", mana_cost: 1, attack: 2, health: 3,
      keywords: ["apprentissage", "canalisation"] as never,
      keyword_instances: [{ id: "apprentissage", x: 2 }] as KeywordInstance[],
    } as Partial<Card>));
    s.players[0].hand.push(moyen, src);
    expect(handSpellsFor(s.players[0], 2)).toHaveLength(0);
    expect(handSpellsFor(s.players[0], 2, src).map(c => c.card.name)).toEqual(["Moyen"]);
    // Le moteur dit la même chose : posée, elle apprend bien ce sort.
    const st = applyAction(s, { type: "play_card", cardInstanceId: src.instanceId, learnSpellInstanceId: moyen.instanceId });
    expect(memorise(st)?.card.name).toBe("Moyen");
  });

  it("GRATUIT n'est pas « de coût 0 » : Discipline lit la parité du coût du sort", () => {
    // Bug vu en partie : le sort appris se lance sans mana, et la résolution
    // recevait le coût PAYÉ (0, pair) — un sort impair ne disciplinait jamais
    // un plateau impair.
    const s = mkState();
    const cible = mkInstance(mkCard({ name: "Cible", mana_cost: 3, attack: 2, health: 3 }));
    const src = apprenante(); // coût 1 : plateau entièrement impair
    src.apprentissageSpell = mkInstance(mkCard({
      name: "Rite", card_type: "spell", mana_cost: 3, attack: null, health: null,
      spell_keywords: [{ id: "discipline", attack: 3, health: 3 }] as SpellKeywordInstance[],
    } as Partial<Card>));
    src.hasSummoningSickness = false;
    s.players[0].board.push(src, cible);
    const st = lancer(s, cible.instanceId);
    expect(st).not.toBe(s);
    const t = st.players[0].board.find(c => c.card.name === "Cible")!;
    expect([t.currentAttack, t.currentHealth]).toEqual([5, 6]);
    expect(st.players[0].mana).toBe(s.players[0].mana);
  });

  it("X VIDE ⇒ n'importe quel coût", () => {
    const s = mkState();
    const st = poserEtApprendre(s, trait("Cher", { mana_cost: 9 } as Partial<Card>));
    expect(memorise(st)?.card.name).toBe("Cher");
  });
});
