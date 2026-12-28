// Les trois races ajoutées au « Cénacle Nécromant » (alliance d'id `Morts-Vivants`,
// affichée « La Nécropole ») le 2026-08-27 : Momies, Chimères nécrotiques,
// Vermines mortuaires. La faction passe de UNE à QUATRE races et devient le
// TROISIÈME du jeu à céder ses `statWeights`, après les Premiers Géants
// et La Cour Écarlate.
//
// Le fichier est nommé d'après le FACTION, pas l'alliance : c'est lui qui porte
// l'arbitrage, et les dix autres races de la Nécropole n'y touchent pas.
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

const NOUVELLES = ["Momies", "Chimères nécrotiques", "Vermines mortuaires"] as const;
const TOUTES = ["Lich", ...NOUVELLES] as const;
const def = () => ALLIANCES["Morts-Vivants"];
const faction = () => def().factionProfiles?.["Le Cénacle Nécromant"] ?? {};
const prof = (r: string) => def().raceProfiles?.[r] ?? {};

describe("rattachement des trois races", () => {
  it("chacune appartient à la Nécropole", () => {
    for (const r of NOUVELLES) {
      expect(def().races, r).toContain(r);
      expect(getAllianceForRace(r), r).toBe("Morts-Vivants");
    }
  });

  it("chacune n'ouvre QUE Le Cénacle Nécromant", () => {
    // La Nécropole n'a aucun groupe `appliesTo: "all"` : sans ce contrôle, une
    // race pourrait s'ouvrir en silence aux quatre factions (le piège des Nagas).
    for (const r of NOUVELLES) {
      expect(getFactionNamesForRace("Morts-Vivants", r), r).toEqual(["Le Cénacle Nécromant"]);
    }
  });

  it("la faction compte désormais quatre races, Lich en tête", () => {
    expect(getRacesForFaction("Le Cénacle Nécromant")).toEqual([...TOUTES]);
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
      // La validation de la faction reste au niveau de la ALLIANCE (getAllFactionNames) :
      // comportement préexistant, déjà signalé pour les Nagas.
      expect(validateAllianceFaction("Morts-Vivants", "Le Cénacle Nécromant").ok, r).toBe(true);
    }
  });

  it("chacune se décline au féminin en français", () => {
    for (const r of NOUVELLES) expect(RACE_FORMS_FR[r], r).toBeDefined();
    expect(RACE_FORMS_FR["Momies"].def).toBe("la Momie");
    expect(RACE_FORMS_FR["Chimères nécrotiques"].def).toBe("la Chimère nécrotique");
    expect(RACE_FORMS_FR["Vermines mortuaires"].def).toBe("la Vermine mortuaire");
  });
});

describe("la faction CÈDE ses stats — chaque race porte son corps", () => {
  it("la faction ne déclare plus AUCUN statWeights", () => {
    // La cascade est `factionStatW ?? raceStatW` : un choix d'OBJET ENTIER. Tant
    // que la faction en déclarait, les trois nouvelles auraient été mort-nées.
    expect(faction().statWeights).toBeUndefined();
  });

  it("les quatre races en déclarent chacune un, et tous distincts", () => {
    for (const r of TOUTES) expect(prof(r).statWeights, r).toBeDefined();
    const vus = TOUTES.map((r) => `${prof(r).statWeights!.atk}/${prof(r).statWeights!.def}`);
    expect(new Set(vus).size).toBe(TOUTES.length);
  });

  it("Lich reprend au bit près ce que la faction portait", () => {
    // C'est la contrepartie du don : sans ce report, la liche serait retombée
    // sur l'ombrelle d'alliance (1.05/0.95) — la régression silencieuse que le
    // critère des Ghoules cherche à éviter.
    expect(prof("Lich").statWeights).toEqual({ atk: 0.85, def: 1.00 });
    expect(prof("Lich").likelyKeywords).toEqual({
      "Savant": 0.45, "Canalisation": 0.45, "Divination": 0.35,
    });
  });

  it("la momie tient, la chimère frappe, la vermine ne fait ni l'un ni l'autre", () => {
    const m = prof("Momies").statWeights!;
    const c = prof("Chimères nécrotiques").statWeights!;
    const v = prof("Vermines mortuaires").statWeights!;
    expect(m.def).toBeGreaterThan(c.def);
    expect(c.atk).toBeGreaterThan(m.atk);
    for (const r of TOUTES) expect(v.def, r).toBeLessThanOrEqual(prof(r).statWeights!.def);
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
        t += generateCardStats("Morts-Vivants", "Unité", "Rare", 10, race, "Le Cénacle Nécromant")[champ] ?? 0;
      }
      return t / 200;
    };
    expect(moy("Chimères nécrotiques", "attack")).toBeGreaterThan(moy("Momies", "attack"));
    expect(moy("Momies", "defense")).toBeGreaterThan(moy("Vermines mortuaires", "defense"));
  });
});

describe("tables de pouvoirs — ce qui distingue les trois", () => {
  it("la faction est ramené au noyau nécromantique commun aux quatre", () => {
    // Savant / Canalisation / Divination n'appartenaient qu'à la liche : les
    // laisser à la faction aurait fait de la vermine une érudite, le poids de faction
    // gagnant pouvoir par pouvoir.
    expect(Object.keys(faction().likelyKeywords ?? {}).sort()).toEqual([
      "Domination X", "Héritage du cimetière", "Ombre du passé", "Résurrection",
    ]);
  });

  it("chacune joue son propre registre", () => {
    expect(Object.keys(prof("Momies").likelyKeywords ?? {})).toContain("Armure");
    expect(Object.keys(prof("Momies").likelyKeywords ?? {})).toContain("Malédiction X");
    expect(Object.keys(prof("Chimères nécrotiques").likelyKeywords ?? {})).toContain("Dégâts doublés");
    expect(Object.keys(prof("Vermines mortuaires").likelyKeywords ?? {})).toContain("Instinct de meute X");
  });

  it("aucune ne double un pouvoir de la faction", () => {
    const duFaction = new Set(Object.keys(faction().likelyKeywords ?? {}));
    for (const r of TOUTES) {
      expect(Object.keys(prof(r).likelyKeywords ?? {}).filter((k) => duFaction.has(k)), r).toEqual([]);
    }
  });

  it("dépasse l'ombrelle d'alliance partout où elle la recoupe", () => {
    // Un poids égal à celui de l'alliance n'ajouterait rien : la ligne serait
    // morte. C'est ce qui monte Poison à 0.70, Nécrophagie à 0.60,
    // Convocation X à 0.55 et Régénération à 0.55.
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
