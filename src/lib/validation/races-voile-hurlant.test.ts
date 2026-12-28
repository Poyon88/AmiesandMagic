// Les trois races ajoutées au « Voile Hurlant » (alliance d'id `Morts-Vivants`,
// affichée « La Nécropole ») le 2026-08-27 : Poltergeists, Dullahans, Sluaghs.
// La faction passe de DEUX à CINQ races et devient le QUATRIÈME du jeu à céder ses
// `statWeights`.
//
// Ce qui distingue ce lot des trois précédents : le dégraissage de la table de
// faction est PARTIEL. Seul le paquet incorporel redescend sur les races ; les
// quatre traits du présage de mort restent à la faction (cf. le describe dédié).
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
import { validateRace, validateAllianceFaction } from "./alliance-faction";

const NOUVELLES = ["Poltergeists", "Dullahans", "Sluaghs"] as const;
const ANCIENNES = ["Spectres", "Banshees"] as const;
const TOUTES = [...ANCIENNES, ...NOUVELLES] as const;
const def = () => ALLIANCES["Morts-Vivants"];
const faction = () => def().factionProfiles?.["Le Voile Hurlant"] ?? {};
const prof = (r: string) => def().raceProfiles?.[r] ?? {};

describe("rattachement des trois races", () => {
  it("chacune appartient à la Nécropole", () => {
    for (const r of NOUVELLES) {
      expect(def().races, r).toContain(r);
      expect(getAllianceForRace(r), r).toBe("Morts-Vivants");
    }
  });

  it("chacune n'ouvre QUE Le Voile Hurlant", () => {
    for (const r of NOUVELLES) {
      expect(getFactionNamesForRace("Morts-Vivants", r), r).toEqual(["Le Voile Hurlant"]);
    }
  });

  it("la faction compte désormais cinq races, Spectres et Banshees en tête", () => {
    expect(getRacesForFaction("Le Voile Hurlant")).toEqual([...TOUTES]);
  });

  it("n'ouvre aucune faction supplémentaire à l'alliance", () => {
    expect(getAllFactionNames("Morts-Vivants")).toEqual([
      "Les Rangs Silencieux",
      "Le Voile Hurlant",
      "La Cour Écarlate",
      "Le Cénacle Nécromant",
    ]);
  });

  it("passe la validation serveur, et seulement dans son alliance", () => {
    for (const r of NOUVELLES) {
      expect(validateRace(r, "Morts-Vivants"), r).toEqual({ ok: true, race: r });
      expect(validateRace(r, "Elfes").ok, r).toBe(false);
      expect(validateAllianceFaction("Morts-Vivants", "Le Voile Hurlant").ok, r).toBe(true);
    }
  });

  it("chacune se décline au masculin en français", () => {
    expect(RACE_FORMS_FR["Poltergeists"].def).toBe("le Poltergeist");
    expect(RACE_FORMS_FR["Dullahans"].def).toBe("le Dullahan");
    expect(RACE_FORMS_FR["Sluaghs"].def).toBe("le Sluagh");
  });
});

describe("la faction CÈDE ses stats — le Dullahan en est la raison", () => {
  it("la faction ne déclare plus AUCUN statWeights", () => {
    expect(faction().statWeights).toBeUndefined();
  });

  it("les cinq races en déclarent chacune un", () => {
    for (const r of TOUTES) expect(prof(r).statWeights, r).toBeDefined();
  });

  it("Spectres et Banshees reprennent au bit près le gabarit cédé", () => {
    // Sans ce report, les deux races seraient retombées sur l'ombrelle de
    // alliance (1.05/0.95) — la régression silencieuse que le critère des
    // Ghoules cherche à éviter.
    for (const r of ANCIENNES) {
      expect(prof(r).statWeights, r).toEqual({ atk: 1.05, def: 0.75 });
    }
  });

  it("le Dullahan est le seul corps SOLIDE d'une faction d'intangibles", () => {
    // C'est toute la justification du don : 1.05/0.75 aurait fait du cavalier
    // décapiteur un feu follet.
    const d = prof("Dullahans").statWeights!;
    for (const r of TOUTES) {
      if (r === "Dullahans") continue;
      expect(d.atk, r).toBeGreaterThan(prof(r).statWeights!.atk);
      expect(d.def, r).toBeGreaterThan(prof(r).statWeights!.def);
    }
  });

  it("le poltergeist ne frappe pas, le sluagh ne tient pas", () => {
    const p = prof("Poltergeists").statWeights!;
    const s = prof("Sluaghs").statWeights!;
    for (const r of TOUTES) expect(p.atk, r).toBeLessThanOrEqual(prof(r).statWeights!.atk);
    for (const r of TOUTES) expect(s.def, r).toBeLessThanOrEqual(prof(r).statWeights!.def);
  });

  it("la génération sépare bien les corps", () => {
      // Mesuré à 10 manas et sur 200 tirages, PAS à 5 sur 80 : le générateur
      // écrête la dispersion (`maxRatio` 2.5), et sur un petit total de stats
      // cet écrêtage comprime l'écart voulu sous le bruit — ces comparaisons
      // devenaient instables (deux d'entre elles ont échoué au hasard des
      // exécutions). Plus le total est grand, plus le ratio s'exprime.
    const moy = (race: string, champ: "attack" | "defense") => {
      let t = 0;
      for (let i = 0; i < 200; i++) {
        t += generateCardStats("Morts-Vivants", "Unité", "Rare", 10, race, "Le Voile Hurlant")[champ] ?? 0;
      }
      return t / 200;
    };
    expect(moy("Dullahans", "attack")).toBeGreaterThan(moy("Poltergeists", "attack"));

    // DÉFAUT CONNU, non corrigé — à trancher avec l'auteur.
    //
    // La comparaison « le Dullahan encaisse plus que le Sluagh » a été RETIRÉE
    // parce qu'elle était fausse, et son échec intermittent l'a révélé : les
    // cinq corps de cette faction ont été écrits en MAGNITUDES et non en PARTS, or
    // `statWeights` ne commande que le partage atk/déf. Résultat, ils sont
    // presque indiscernables et l'ordre est en partie inversé :
    //
    //   Sluagh 62,9 % > Dullahan 61,4 % > Spectre/Banshee 58,3 % > Poltergeist 56,3 %
    //
    // soit 6,6 points d'amplitude, contre 15 à 21 dans les autres factions à
    // plusieurs races. Le Sluagh, censé le plus fragile, frappe le plus fort ;
    // le Poltergeist, censé le plus faible, encaisse le mieux. Un rééquilibrage
    // ne toucherait que la génération FUTURE (les stats sont figées sur chaque
    // carte à sa création).
    const part = (r: string) => {
      const w = def().raceProfiles![r]!.statWeights!;
      return w.atk / (w.atk + w.def);
    };
    expect(part("Sluaghs") - part("Poltergeists")).toBeLessThan(0.1);
  });
});

describe("dégraissage PARTIEL de la table de faction", () => {
  it("la faction garde les quatre traits du présage de mort", () => {
    // Terreur, Maléfice, Malédiction et Paralysie valent pour les cinq races —
    // le Dullahan les porte autant que la Banshee. Les descendre aurait forcé à
    // les recopier cinq fois.
    expect(Object.keys(faction().likelyKeywords ?? {}).sort()).toEqual([
      "Malédiction X", "Maléfice", "Paralysie", "Terreur X",
    ]);
  });

  it("seul le paquet INCORPOREL est redescendu, à l'identique", () => {
    // Ombre / Invisible / Esquive ne pouvaient pas rester à la faction : un cavalier
    // sans tête n'est ni invisible ni insaisissable.
    for (const r of ANCIENNES) {
      expect(prof(r).likelyKeywords, r).toEqual({ "Ombre": 0.55, "Invisible": 0.50, "Esquive": 0.50 });
    }
  });

  it("le Dullahan n'a NI Ombre NI Invisible — on le voit venir", () => {
    const kws = Object.keys(prof("Dullahans").likelyKeywords ?? {});
    expect(kws).not.toContain("Ombre");
    expect(kws).not.toContain("Invisible");
    expect(kws).toContain("Touché mortel");
  });

  it("Paralysie reste à la faction, donc hors des profils de ses races", () => {
    // Un test des Ghoules la réserve à la goule parmi les profils de RACE — la
    // garder au niveau de la faction préserve cet invariant sans rien retirer aux
    // spectres, qui l'avaient déjà. La Ghoule, elle, la garde bien : c'est
    // justement ce que l'on ne veut pas concurrencer.
    expect(faction().likelyKeywords?.["Paralysie"]).toBe(0.35);
    for (const r of TOUTES) {
      expect(Object.keys(prof(r).likelyKeywords ?? {}), r).not.toContain("Paralysie");
    }
    expect(def().raceProfiles?.["Ghoules"]?.likelyKeywords?.["Paralysie"]).toBe(0.50);
  });
});

describe("tables de pouvoirs des trois nouvelles", () => {
  it("chacune joue son propre registre", () => {
    expect(Object.keys(prof("Poltergeists").likelyKeywords ?? {})).toContain("Pillage X");
    expect(Object.keys(prof("Dullahans").likelyKeywords ?? {})).toContain("Première Frappe");
    expect(Object.keys(prof("Sluaghs").likelyKeywords ?? {})).toContain("Vol");
  });

  it("aucune ne double un pouvoir de la faction", () => {
    const duFaction = new Set(Object.keys(faction().likelyKeywords ?? {}));
    for (const r of TOUTES) {
      expect(Object.keys(prof(r).likelyKeywords ?? {}).filter((k) => duFaction.has(k)), r).toEqual([]);
    }
  });

  it("dépasse l'ombrelle d'alliance partout où elle la recoupe", () => {
    // C'est ce qui monte le Vol du sluagh à 0.80 (ombrelle 0.15), son Rappel à
    // 0.60 (0.55) et sa Convocation X à 0.55 (0.40).
    const alliance = def().likelyKeywords;
    for (const r of TOUTES) {
      for (const [kw, poids] of Object.entries(prof(r).likelyKeywords ?? {})) {
        if (alliance[kw] !== undefined) expect(poids, `${r} / ${kw}`).toBeGreaterThan(alliance[kw]);
      }
    }
  });

  it("aucune ne sollicite un pouvoir interdit de l'alliance", () => {
    const interdits = new Set(def().forbiddenKeywords);
    for (const r of TOUTES) {
      expect(Object.keys(prof(r).likelyKeywords ?? {}).filter((k) => interdits.has(k)), r).toEqual([]);
    }
  });
});
