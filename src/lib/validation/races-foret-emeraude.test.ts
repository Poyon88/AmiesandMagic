// Les trois races du petit peuple ajoutées à « La Forêt d'Émeraude » (alliance
// Elfes, « L'Alliance Céleste ») le 2026-08-29 : Farfadets, Korrigans, Faunes.
//
// Particularité de ce lot : le critère des Ghoules était satisfait SANS RIEN
// INVENTER. Les Fées déclaraient déjà leur propre gabarit, jusque-là mort-né
// dans cette faction — le don le rend simplement effectif.
import { describe, expect, it } from "vitest";
import {
  ALLIANCES,
  getAllFactionNames,
  getFactionNamesForRace,
  getAllianceForRace,
  getRacesForFaction,
} from "@/lib/card-engine/constants";
import { generateCardStats } from "@/lib/card-engine/generator";
import { RACE_FORMS_FR } from "@/lib/card-engine/race-forms";
import { validateRace } from "./alliance-faction";

const NOUVELLES = ["Farfadets", "Korrigans", "Faunes", "Dryades"] as const;
const TOUTES = ["Fées", ...NOUVELLES] as const;
const def = () => ALLIANCES["Elfes"];
const faction = () => def().factionProfiles?.["La Forêt d'Émeraude"] ?? {};
const prof = (r: string) => def().raceProfiles?.[r] ?? {};

describe("rattachement des trois races", () => {
  it("chacune appartient à l'Alliance Céleste", () => {
    for (const r of NOUVELLES) {
      expect(def().races, r).toContain(r);
      expect(getAllianceForRace(r), r).toBe("Elfes");
    }
  });

  it("chacune n'ouvre QUE La Forêt d'Émeraude", () => {
    for (const r of NOUVELLES) {
      expect(getFactionNamesForRace("Elfes", r), r).toEqual(["La Forêt d'Émeraude"]);
    }
  });

  it("la faction compte désormais cinq races, Fées en tête", () => {
    expect(getRacesForFaction("La Forêt d'Émeraude")).toEqual([...TOUTES]);
  });

  it("aucune ne fuit vers les autres factions elfes", () => {
    for (const c of ["Les Sylvains", "Les Elfes de Lumière", "La Combe Verte"]) {
      for (const r of NOUVELLES) expect(getRacesForFaction(c), `${c} / ${r}`).not.toContain(r);
    }
  });

  it("n'ouvre aucune faction supplémentaire à l'alliance", () => {
    expect(getAllFactionNames("Elfes")).toEqual([
      "Les Sylvains", "Les Elfes de Lumière", "La Forêt d'Émeraude", "La Combe Verte",
    ]);
  });

  it("passe la validation serveur, et seulement dans son alliance", () => {
    for (const r of NOUVELLES) {
      expect(validateRace(r, "Elfes"), r).toEqual({ ok: true, race: r });
      expect(validateRace(r, "Nains").ok, r).toBe(false);
    }
  });

  it("trois masculines, la Dryade féminine", () => {
    expect(RACE_FORMS_FR["Farfadets"].def).toBe("le Farfadet");
    expect(RACE_FORMS_FR["Korrigans"].def).toBe("le Korrigan");
    expect(RACE_FORMS_FR["Faunes"].def).toBe("le Faune");
    expect(RACE_FORMS_FR["Dryades"].def).toBe("la Dryade");
  });
});

describe("la faction CÈDE ses stats — et les Fées y gagnent leur propre corps", () => {
  it("la faction ne déclare plus AUCUN statWeights", () => {
    expect(faction().statWeights).toBeUndefined();
  });

  it("les quatre races en déclarent chacune un", () => {
    for (const r of TOUTES) expect(prof(r).statWeights, r).toBeDefined();
  });

  it("le gabarit des Fées était DÉJÀ là — le don le rend effectif", () => {
    // C'est ce qui rendait le critère des Ghoules satisfait d'avance : aucune
    // race de la faction ne retombe sur l'ombrelle d'alliance.
    expect(prof("Fées").statWeights).toEqual({ atk: 0.75, def: 0.65 });
  });

  it("le Faune est le seul FRAPPEUR — mesuré en PART d'attaque", () => {
    // Piège déjà rencontré avec le Léviathan : `statWeights` ne décide que du
    // PARTAGE atk/déf, jamais de la taille. Comparer les `atk` bruts ne dit
    // rien — c'est le RATIO qu'il faut lire. Un premier jet à 1.20/0.80 avait
    // été écrit 1.10/0.95, ce qui donnait au satyre moins d'attaque qu'au
    // farfadet.
    const part = (r: string) => {
      const w = prof(r).statWeights!;
      return w.atk / (w.atk + w.def);
    };
    for (const r of TOUTES) {
      if (r === "Faunes") continue;
      expect(part("Faunes"), r).toBeGreaterThan(part(r));
    }
  });

  it("la Dryade est le corps le plus DÉFENSIF, devant le Korrigan", () => {
    // Lu en PART d'attaque, seule grandeur que `statWeights` commande :
    // Faune 60 % > Fée 53,6 % > Farfadet 48,5 % > Korrigan 45,7 % > Dryade 41,7 %.
    const part = (r: string) => {
      const w = prof(r).statWeights!;
      return w.atk / (w.atk + w.def);
    };
    for (const r of TOUTES) {
      if (r === "Dryades") continue;
      expect(part("Dryades"), r).toBeLessThan(part(r));
    }
    expect(part("Korrigans")).toBeLessThan(part("Farfadets"));
  });

  it("la génération sépare bien les corps", () => {
    // Mesuré à 10 manas, PAS à 5 : le générateur écrête la dispersion
    // (`maxRatio` 2.5), et sur un petit total de stats cet écrêtage rogne les
    // hauts tirages du Faune au point de comprimer l'écart sous le bruit — le
    // test devenait instable. Plus le total est grand, plus le ratio voulu
    // s'exprime.
    const moy = (race: string, champ: "attack" | "defense") => {
      let t = 0;
      for (let i = 0; i < 200; i++) {
        t += generateCardStats("Elfes", "Unité", "Rare", 10, race, "La Forêt d'Émeraude")[champ] ?? 0;
      }
      return t / 200;
    };
    expect(moy("Faunes", "attack")).toBeGreaterThan(moy("Farfadets", "attack"));
    expect(moy("Korrigans", "defense")).toBeGreaterThan(moy("Faunes", "defense"));
    expect(moy("Dryades", "defense")).toBeGreaterThan(moy("Korrigans", "defense"));
  });
});

describe("tables de pouvoirs", () => {
  it("chacune joue son propre registre", () => {
    expect(Object.keys(prof("Farfadets").likelyKeywords ?? {})).toContain("Richesse X");
    expect(Object.keys(prof("Korrigans").likelyKeywords ?? {})).toContain("Malédiction X");
    expect(Object.keys(prof("Faunes").likelyKeywords ?? {})).toContain("Inspiration X");
    expect(Object.keys(prof("Dryades").likelyKeywords ?? {})).toContain("Régénération X");
  });

  it("aucune ne double un pouvoir de la faction", () => {
    const duFaction = new Set(Object.keys(faction().likelyKeywords ?? {}));
    expect(duFaction.has("Vol")).toBe(true);
    for (const r of NOUVELLES) {
      expect(Object.keys(prof(r).likelyKeywords ?? {}).filter((k) => duFaction.has(k)), r).toEqual([]);
    }
  });

  it("dépasse l'ombrelle d'alliance partout où elle la recoupe", () => {
    const alliance = def().likelyKeywords;
    for (const r of NOUVELLES) {
      for (const [kw, poids] of Object.entries(prof(r).likelyKeywords ?? {})) {
        if (alliance[kw] !== undefined) expect(poids, `${r} / ${kw}`).toBeGreaterThan(alliance[kw]);
      }
    }
  });

  it("aucune ne sollicite un pouvoir interdit — Pillage X en fait partie", () => {
    // Le registre évident du farfadet voleur d'or est INTERDIT dans cette
    // alliance : Richesse X en tient lieu.
    const interdits = new Set(def().forbiddenKeywords);
    expect(interdits.has("Pillage X")).toBe(true);
    // Armure, la lecture évidente de l'écorce d'une dryade, l'est aussi.
    expect(interdits.has("Armure")).toBe(true);
    for (const r of NOUVELLES) {
      expect(Object.keys(prof(r).likelyKeywords ?? {}).filter((k) => interdits.has(k)), r).toEqual([]);
    }
  });
});
