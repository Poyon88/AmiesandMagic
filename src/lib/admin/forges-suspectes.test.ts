import { describe, expect, it } from "vitest";
import { classer, grappes, signaux, type CompteForge } from "./forges-suspectes";

const compte = (c: Partial<CompteForge>): CompteForge => ({
  user_id: "u", username: "joueur", role: "player", cree_le: "2026-12-01T10:00:00Z", email_confirme: true,
  forges: 0, premiere_forge: null, derniere_forge: null, forges_par_rarete: {},
  essence_tutoriel: 0, essence_victoires: 0, essence_offerte: 0,
  parties_finies: 0, victoires: 0, victoires_verifiees: 0, adversaires_distincts: 0,
  comptes_meme_connexion: 0, grappe: null, ...c,
});
const cles = (c: Partial<CompteForge>) => signaux(compte(c)).map((s) => s.cle);

describe("forges suspectes — indices", () => {
  it("un joueur qui a joué, gagné et forgé plus tard ne lève rien", () => {
    expect(cles({ forges: 1, premiere_forge: "2026-12-10T10:00:00Z", parties_finies: 12, victoires: 6, victoires_verifiees: 6, adversaires_distincts: 9 })).toEqual([]);
  });
  it("forger sans aucune partie, dans l'heure : deux indices, le plus grave d'abord", () => {
    expect(cles({ forges: 1, premiere_forge: "2026-12-01T10:20:00Z" })).toEqual(["sans-partie", "forge-rapide"]);
  });
  it("de l'essence offerte par l'équipe explique une forge sans partie", () => {
    expect(cles({ forges: 1, premiere_forge: "2026-12-01T10:20:00Z", essence_offerte: 2000 })).toEqual([]);
    expect(cles({ forges: 2, premiere_forge: "2026-12-01T10:20:00Z", essence_offerte: 2000 })).toContain("sans-partie");
  });
  it("des parties mais aucune victoire vérifiée", () => {
    expect(cles({ forges: 1, premiere_forge: "2026-12-09T10:00:00Z", parties_finies: 4, victoires: 4, adversaires_distincts: 3 })).toEqual(["sans-victoire"]);
  });
  it("toutes les parties contre le même adversaire", () => {
    expect(cles({ parties_finies: 5, victoires: 5, victoires_verifiees: 5, adversaires_distincts: 1 })).toEqual(["adversaire-unique"]);
  });
  it("la grappe pèse selon sa taille", () => {
    expect(signaux(compte({ comptes_meme_connexion: 2 }))[0]).toMatchObject({ cle: "grappe", gravite: "moyenne" });
    expect(signaux(compte({ comptes_meme_connexion: 6 }))[0]).toMatchObject({ cle: "grappe", gravite: "forte" });
    expect(cles({ comptes_meme_connexion: 1 })).toEqual([]);
  });
});

describe("forges suspectes — classement", () => {
  it("écarte le personnel et met les plus suspects d'abord", () => {
    const juges = classer([
      compte({ user_id: "sage", forges: 1, premiere_forge: "2026-12-10T10:00:00Z", parties_finies: 9, victoires_verifiees: 4, adversaires_distincts: 7 }),
      compte({ user_id: "bot", forges: 1, premiere_forge: "2026-12-01T10:05:00Z", comptes_meme_connexion: 5, grappe: "abc123", email_confirme: false }),
      compte({ user_id: "admin", role: "admin", forges: 30, premiere_forge: "2026-12-01T10:05:00Z" }),
    ]);
    expect(juges.map((j) => j.user_id)).toEqual(["bot", "sage"]);
    expect(juges[0].score).toBeGreaterThan(juges[1].score);
  });
  it("regroupe les comptes d'une même connexion", () => {
    const juges = classer([
      compte({ user_id: "a", grappe: "g1", comptes_meme_connexion: 2, forges: 1 }),
      compte({ user_id: "b", grappe: "g1", comptes_meme_connexion: 2, forges: 2 }),
      compte({ user_id: "c", grappe: "g1", comptes_meme_connexion: 2 }),
      compte({ user_id: "d" }),
    ]);
    expect(grappes(juges)).toEqual([{ grappe: "g1", comptes: 3, forges: 3 }]);
  });
});
