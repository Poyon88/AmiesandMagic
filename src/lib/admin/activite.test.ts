import { describe, expect, it } from "vitest";
import { calculerActivite, type CompteAuth, type PartieLue, type ProfilLu } from "./activite";

const maintenant = new Date("2026-12-04T12:00:00Z");
const compte = (id: string, jour: string, confirme = true, provider = "email"): CompteAuth => ({
  id,
  created_at: `${jour}T10:00:00Z`,
  email_confirmed_at: confirme ? `${jour}T10:05:00Z` : null,
  provider,
});
const profil = (id: string, o: Partial<ProfilLu> = {}): ProfilLu => ({
  id,
  role: "player",
  username_confirmed: true,
  starter_alliance: "Elfes",
  ...o,
});
const partie = (a: string, b: string, jour: string, status = "finished"): PartieLue => ({
  player1_id: a,
  player2_id: b,
  status,
  created_at: `${jour}T15:00:00Z`,
});

describe("calculerActivite", () => {
  const comptes = [
    compte("admin", "2026-01-01"),
    compte("a", "2026-12-01"),
    compte("b", "2026-12-02", true, "google"),
    compte("c", "2026-12-03"),
    compte("d", "2026-12-04", false),
    compte("orphelin", "2026-12-04"),
  ];
  const profils = [
    profil("admin", { role: "admin" }),
    profil("a"),
    profil("b"),
    profil("c", { starter_alliance: null }),
    profil("d"),
  ];
  const parties = [
    partie("a", "b", "2026-12-03"),
    partie("a", "admin", "2026-12-04", "abandoned"),
    partie("admin", "admin", "2026-12-04"),
    partie("a", "b", "2026-10-01"),
  ];
  const r = calculerActivite({
    comptes,
    profils,
    proprietairesDeDeck: ["a", "a", "b", "c", "admin"],
    parties,
    maintenant,
  });

  it("exclut le personnel de tous les chiffres", () => {
    expect(r.resume.comptes).toBe(5);
    expect(r.resume.personnelExclu).toBe(1);
    // La partie admin contre admin disparaît ; celle contre « a » reste.
    expect(r.resume.parties7).toBe(2);
  });

  it("l'entonnoir est cumulatif et ne remonte jamais", () => {
    expect(r.entonnoir.map((e) => e.n)).toEqual([5, 4, 3, 3, 2, 2, 2]);
    // « c » a un deck mais pas d'alliance : il ne réapparaît pas à l'étape deck.
    expect(r.entonnoir.find((e) => e.cle === "deck")?.n).toBe(2);
  });

  it("signale les comptes sans profil", () => {
    expect(r.resume.comptesSansProfil).toBe(1);
  });

  it("compte par jour UTC sur la fenêtre, aujourd'hui compris", () => {
    expect(r.parJour).toHaveLength(30);
    expect(r.parJour.at(-1)).toEqual({ jour: "2026-12-04", inscriptions: 2, parties: 1, joueursActifs: 1 });
    expect(r.parJour.at(-2)).toEqual({ jour: "2026-12-03", inscriptions: 1, parties: 1, joueursActifs: 2 });
  });

  it("joueurs actifs et abandon sur 30 jours", () => {
    expect(r.resume.actifs7).toBe(2);
    expect(r.resume.actifs30).toBe(2);
    expect(r.resume.parties30).toBe(2);
    expect(r.resume.tauxAbandon30).toBe(0.5);
  });

  it("répartit par fournisseur de connexion", () => {
    expect(r.parFournisseur).toEqual([
      { fournisseur: "email", n: 4 },
      { fournisseur: "google", n: 1 },
    ]);
  });

  it("sans partie close, le taux d'abandon est inconnu, pas nul", () => {
    const vide = calculerActivite({ comptes: [], profils: [], proprietairesDeDeck: [], parties: [], maintenant });
    expect(vide.resume.tauxAbandon30).toBeNull();
    expect(vide.entonnoir.every((e) => e.n === 0)).toBe(true);
  });
});
