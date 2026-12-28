import { describe, it, expect } from "vitest";
import { ALLIANCES, getAllFactionNames } from "./constants";
import { CLANS_PAR_FACTION, getClansForFaction, getClanDisplayName, getClanPresentation, getFactionOfClan, isClanOfFaction, validateClan } from "./clans";
import fr from "../../../messages/fr.json";

const FACTIONS = [...new Set(Object.keys(ALLIANCES).flatMap((id) => getAllFactionNames(id)))];

describe("registre des clans", () => {
  it("chaque faction du jeu a exactement dix clans", () => {
    for (const f of FACTIONS) expect(getClansForFaction(f), f).toHaveLength(10);
  });

  it("le registre ne connaît aucune faction que le jeu n'a pas", () => {
    for (const f of Object.keys(CLANS_PAR_FACTION)) expect(FACTIONS, f).toContain(f);
  });

  it("un nom de clan est unique dans tout le jeu", () => {
    const noms = Object.values(CLANS_PAR_FACTION).flat().map((c) => c.nom);
    expect(new Set(noms).size).toBe(noms.length);
  });

  it("chaque clan a une présentation et ses cinq transcriptions", () => {
    for (const c of Object.values(CLANS_PAR_FACTION).flat()) {
      expect(c.presentation.length, c.nom).toBeGreaterThan(10);
      for (const loc of ["zh", "zh-TW", "ja", "ko", "ar"]) expect(c.transcriptions[loc], `${c.nom} ${loc}`).toBeTruthy();
    }
  });

  it("le catalogue français porte la présentation de chaque clan", () => {
    const vocab = (fr as { vocab: { clans: Record<string, string> } }).vocab.clans;
    for (const c of Object.values(CLANS_PAR_FACTION).flat()) expect(vocab[c.nom], c.nom).toBe(c.presentation);
  });
});

describe("nom et appartenance d'un clan", () => {
  it("le nom ne se traduit pas : identique en alphabet latin et en russe, transcrit ailleurs", () => {
    expect(getClanDisplayName("Tianheng", "fr")).toBe("Tianheng");
    expect(getClanDisplayName("Tianheng", "en")).toBe("Tianheng");
    expect(getClanDisplayName("Tianheng", "ru")).toBe("Tianheng");
    expect(getClanDisplayName("Tianheng", "ja")).toBe("天衡");
    expect(getClanDisplayName("Clan inconnu", "ja")).toBe("Clan inconnu");
    expect(getClanDisplayName(null)).toBe("");
  });

  it("retrouve la faction d'un clan, et la présentation en repli français", () => {
    expect(getFactionOfClan("Tianheng")).toBe("La Dynastie du Lotus");
    expect(getClanPresentation("Tianheng")).toContain("état-major");
    expect(getClanPresentation("Tianheng", () => "traduit")).toBe("traduit");
  });

  it("un clan n'est accepté que dans sa faction", () => {
    expect(isClanOfFaction("La Dynastie du Lotus", "Tianheng")).toBe(true);
    expect(validateClan("La Dynastie du Lotus", "Tianheng")).toEqual({ ok: true, clan: "Tianheng" });
    expect(validateClan("Le Royaume du Nord", "Tianheng").ok).toBe(false);
    expect(validateClan(null, "Tianheng").ok).toBe(false);
    expect(validateClan("La Dynastie du Lotus", "")).toEqual({ ok: true, clan: null });
    expect(validateClan(null, null)).toEqual({ ok: true, clan: null });
  });
});
