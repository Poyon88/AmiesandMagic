// RÈGLE D'INACTIVITÉ — trois tours consécutifs terminés par le chrono sans la
// moindre action font perdre la partie. Un joueur parti imposait jusque-là
// 90 secondes d'attente par tour à son adversaire, sans fin.
import { describe, expect, it } from "vitest";
import { TOURS_INACTIFS_FORFAIT } from "./constants";
import { applyAction } from "./engine";
import { expectedAuthor, replayMatch, type ActionRow } from "./replay";
import { mkCard, mkInstance, mkState } from "./test-harness";
import { actionALExpiration, dureeDuTour, TURN_FALLBACK_GRACE_SECONDS } from "./choice-timer";
import { lireRegles, reglesInitiales } from "./decouverte";
import type { GameAction, GameState } from "./types";

const CHRONO: GameAction = { type: "end_turn", chrono: true };
const CLIC: GameAction = { type: "end_turn" };

function partie(regle = true): GameState {
  const s = mkState();
  s.players[0].id = "MOI";
  s.players[1].id = "LUI";
  if (regle) s.regles = { forfaitInactivite: true };
  return s;
}
/** Joue les fins de tour dans l'ordre : MOI, LUI, MOI, LUI… */
const enchainer = (s: GameState, actions: GameAction[]) => actions.reduce((st, a) => applyAction(st, a), s);

describe("défaite par inactivité", () => {
  it("trois tours au chrono sans rien jouer : la partie est perdue au troisième", () => {
    // MOI laisse filer ; LUI termine ses tours à la main.
    let s = enchainer(partie(), [CHRONO, CLIC, CHRONO, CLIC]);
    expect(s.phase).toBe("playing");
    expect(s.players[0].toursInactifs).toBe(2);
    s = applyAction(s, CHRONO);
    expect(s.phase).toBe("finished");
    expect(s.winner).toBe("LUI");
    expect(s.finPar).toBe("inactivite");
    expect(TOURS_INACTIFS_FORFAIT).toBe(3);
  });

  it("terminer soi-même son tour remet le compte à zéro", () => {
    const s = enchainer(partie(), [CHRONO, CLIC, CHRONO, CLIC, CLIC, CLIC, CHRONO, CLIC, CHRONO, CLIC]);
    expect(s.phase).toBe("playing");
    expect(s.players[0].toursInactifs).toBe(2);
  });

  it("un joueur LENT n'est pas un joueur absent : une action dans le tour, et le chrono ne compte pas", () => {
    let s = enchainer(partie(), [CHRONO, CLIC, CHRONO, CLIC]);
    const carte = mkInstance(mkCard({ name: "Recrue", attack: 1, health: 1, mana_cost: 0 }));
    s.players[0].hand.push(carte);
    s = applyAction(s, { type: "play_card", cardInstanceId: carte.instanceId });
    expect(s.players[0].board.some((c) => c.instanceId === carte.instanceId)).toBe(true);
    expect(s.players[0].toursInactifs ?? 0).toBe(0);
    s = applyAction(s, CHRONO);
    expect(s.phase).toBe("playing");
    expect(s.players[0].toursInactifs ?? 0).toBe(0);
  });

  it("chaque joueur a son propre compte", () => {
    const s = enchainer(partie(), [CHRONO, CHRONO, CHRONO, CHRONO]);
    expect(s.phase).toBe("playing");
    expect(s.players.map((p) => p.toursInactifs)).toEqual([2, 2]);
    // MOI atteint trois le premier.
    expect(applyAction(s, CHRONO).winner).toBe("LUI");
  });

  it("une fin de tour au chrono répétée dans le même tour n'est comptée qu'une fois", () => {
    const un = applyAction(partie(), CHRONO);
    expect(un.players[0].toursInactifs).toBe(1);
    // Le tour a basculé : la répétition termine le tour de LUI, pas un second tour de MOI.
    expect(un.players[un.currentPlayerIndex].id).toBe("LUI");
  });

  it("sans la règle (partie lancée avant, ou contre l'ordinateur), rien ne change", () => {
    const s = enchainer(partie(false), [CHRONO, CLIC, CHRONO, CLIC, CHRONO, CLIC, CHRONO]);
    expect(s.phase).toBe("playing");
    expect(s.players[0].toursInactifs).toBeUndefined();
    expect(s.tourAgi).toBeUndefined();
  });
});

describe("la règle est figée avec la partie", () => {
  it("lue d'une capture qui la porte, ignorée d'une capture qui ne la porte pas", () => {
    expect(lireRegles({ decouverteAlternee: true, forfaitInactivite: true })).toEqual({ decouverteAlternee: true, forfaitInactivite: true });
    expect(lireRegles({ decouverteAlternee: true })).toEqual({ decouverteAlternee: true });
    expect(reglesInitiales({ decouverteAlternee: false, forfaitInactivite: true })).toEqual({ forfaitInactivite: true });
    expect(reglesInitiales({ decouverteAlternee: false })).toBeUndefined();
  });
});

describe("qui termine le tour quand le chrono est écoulé", () => {
  it("le joueur actif tout de suite, son adversaire après le délai de grâce seulement", () => {
    expect(actionALExpiration({ enChoix: false, estMonTour: true, choixAMoi: false, depassement: 0, secoursTour: true })).toBe("end_turn");
    expect(actionALExpiration({ enChoix: false, estMonTour: false, choixAMoi: false, depassement: TURN_FALLBACK_GRACE_SECONDS - 1, secoursTour: true })).toBeNull();
    expect(actionALExpiration({ enChoix: false, estMonTour: false, choixAMoi: false, depassement: TURN_FALLBACK_GRACE_SECONDS, secoursTour: true })).toBe("end_turn");
    // Sans la règle, l'adversaire ne termine jamais le tour d'un autre.
    expect(actionALExpiration({ enChoix: false, estMonTour: false, choixAMoi: false, depassement: 999 })).toBeNull();
  });

  it("le rejeu accepte une fin de tour au chrono des deux joueurs, pas une fin de tour cliquée", () => {
    const s = partie();
    expect(expectedAuthor(s, CHRONO)).toBeNull();
    expect(expectedAuthor(s, CLIC)).toBe("MOI");
  });

  it("le rejeu signale un adversaire qui coupe le tour avant la fin du chrono", () => {
    const t0 = Date.parse("2026-12-29T10:00:00Z");
    const a = (seq: number, action: GameAction, author_id: string, s: number): ActionRow => ({ seq, action, author_id, created_at: new Date(t0 + s * 1000).toISOString() });
    // Tour 1 (MOI) clos à la main ; tour 2 (LUI) coupé par MOI 20 s plus tard.
    const tricherie = replayMatch(partie(), [], [a(1, CLIC, "MOI", 0), a(2, CHRONO, "MOI", 20)]);
    expect(tricherie.anomalies.map((x) => x.kind)).toEqual(["timeout_premature"]);
    // Le même secours, 125 s plus tard : légitime.
    const secours = replayMatch(partie(), [], [a(1, CLIC, "MOI", 0), a(2, CHRONO, "MOI", 125)]);
    expect(secours.anomalies).toEqual([]);
    expect(secours.state.players[1].toursInactifs).toBe(1);
  });
});

describe("chrono court des premiers tours", () => {
  const regles = { chronoDebutCourt: true };
  it("60 secondes aux deux premiers tours de CHAQUE joueur, 90 ensuite", () => {
    expect([1, 2, 3, 4, 5, 6, 20].map((turnNumber) => dureeDuTour({ regles, turnNumber }))).toEqual([60, 60, 60, 60, 90, 90, 90]);
  });
  it("90 secondes partout dans une partie lancée avant la règle", () => {
    expect([1, 4, 5].map((turnNumber) => dureeDuTour({ regles: undefined, turnNumber }))).toEqual([90, 90, 90]);
    expect(dureeDuTour({ regles: { forfaitInactivite: true }, turnNumber: 1 })).toBe(90);
  });
  it("la règle se lit d'une capture et se fige dans l'état", () => {
    expect(lireRegles({ decouverteAlternee: false, chronoDebutCourt: true })).toEqual({ decouverteAlternee: false, chronoDebutCourt: true });
    expect(reglesInitiales({ decouverteAlternee: false, chronoDebutCourt: true, forfaitInactivite: true })).toEqual({ chronoDebutCourt: true, forfaitInactivite: true });
  });
  it("le contrôle du secours suit la durée du tour : 70 s est légitime à un tour court, pas à un tour normal", () => {
    const t0 = Date.parse("2026-12-29T10:00:00Z");
    const a = (seq: number, action: GameAction, author_id: string, s: number): ActionRow => ({ seq, action, author_id, created_at: new Date(t0 + s * 1000).toISOString() });
    const courte = partie(); courte.regles = { forfaitInactivite: true, chronoDebutCourt: true };
    expect(replayMatch(courte, [], [a(1, CLIC, "MOI", 0), a(2, CHRONO, "MOI", 70)]).anomalies).toEqual([]);
    expect(replayMatch(partie(), [], [a(1, CLIC, "MOI", 0), a(2, CHRONO, "MOI", 70)]).anomalies.map((x) => x.kind)).toEqual(["timeout_premature"]);
  });
});
