// Les quatre races ajoutées à « La Cour Écarlate » (alliance d'id `Morts-Vivants`,
// affichée « La Nécropole ») le 2026-08-27 : Homuncules de Sang, Gargouilles,
// Dhampirs, Chiroptères. La faction passe de UNE à CINQ races — le plus peuplé du
// jeu — et devient le second à céder ses `statWeights` à ses races.
//
// Le fichier est nommé d'après le FACTION, pas l'alliance : c'est la faction qui porte
// l'arbitrage, et les six autres races de la Nécropole n'y touchent pas.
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

const NOUVELLES = ["Homuncules de Sang", "Gargouilles", "Dhampirs", "Chiroptères"] as const;
const TOUTES = ["Vampires", ...NOUVELLES] as const;
const def = () => ALLIANCES["Morts-Vivants"];
const cour = () => def().factionProfiles?.["La Cour Écarlate"] ?? {};
const prof = (r: string) => def().raceProfiles?.[r] ?? {};

describe("rattachement des quatre races", () => {
  it("chacune appartient à la Nécropole", () => {
    for (const r of NOUVELLES) {
      expect(def().races, r).toContain(r);
      expect(getAllianceForRace(r), r).toBe("Morts-Vivants");
    }
  });

  it("chacune n'ouvre QUE La Cour Écarlate", () => {
    // La Nécropole n'a aucun groupe `appliesTo: "all"` : sans ce contrôle, une
    // race pourrait s'ouvrir en silence aux quatre factions (le piège des Nagas).
    for (const r of NOUVELLES) {
      expect(getFactionNamesForRace("Morts-Vivants", r), r).toEqual(["La Cour Écarlate"]);
    }
  });

  it("La Cour Écarlate compte désormais cinq races, Vampires en tête", () => {
    expect(getRacesForFaction("La Cour Écarlate")).toEqual([...TOUTES]);
  });

  it("n'ouvre aucune faction supplémentaire à l'alliance", () => {
    expect(getAllFactionNames("Morts-Vivants")).toEqual([
      "Les Rangs Silencieux",
      "Le Voile Hurlant",
      "La Cour Écarlate",
      "Le Cénacle Nécromant",
    ]);
  });

  it("passe la validation serveur, race et faction", () => {
    for (const r of NOUVELLES) {
      expect(validateRace(r, "Morts-Vivants"), r).toEqual({ ok: true, race: r });
      // La validation de la faction reste au niveau de la ALLIANCE (getAllFactionNames) :
      // comportement préexistant, déjà signalé pour les Nagas.
      expect(validateAllianceFaction("Morts-Vivants", "La Cour Écarlate").ok, r).toBe(true);
    }
  });

  it("n'est assignable dans aucune autre alliance", () => {
    for (const r of NOUVELLES) {
      expect(validateRace(r, "Elfes").ok, r).toBe(false);
    }
  });
});

describe("La Cour Écarlate CÈDE ses stats à ses cinq races", () => {
  // La cascade du générateur est `factionStatW ?? raceStatW ?? alliance` : un choix
  // d'OBJET ENTIER. Tant que la faction déclarait des `statWeights`, les quatre
  // nouvelles races auraient reçu le corps du Vampire — sans le moindre
  // avertissement. L'omission est donc load-bearing.
  it("ne déclare AUCUN statWeights", () => {
    expect(cour().statWeights).toBeUndefined();
  });

  it("chacune des cinq races porte le sien", () => {
    for (const r of TOUTES) expect(prof(r).statWeights, r).toBeDefined();
  });

  it("les cinq gabarits sont réellement distincts", () => {
    const vus = TOUTES.map((r) => `${prof(r).statWeights!.atk}/${prof(r).statWeights!.def}`);
    expect(new Set(vus).size).toBe(TOUTES.length);
  });

  it("les Vampires gardent EXACTEMENT le corps que la faction portait", () => {
    // 1.25/0.90 : la reprise est le prix de l'arbitrage. Le changer ici
    // déplacerait toutes les cartes Vampire à venir sans que rien ne le dise.
    expect(prof("Vampires").statWeights).toEqual({ atk: 1.25, def: 0.90 });
  });

  it("la Gargouille est le mur, le Chiroptère le corps le plus fragile", () => {
    const g = prof("Gargouilles").statWeights!;
    const c = prof("Chiroptères").statWeights!;
    expect(g.def).toBeGreaterThan(prof("Vampires").statWeights!.def);
    expect(g.atk).toBeLessThan(c.atk);
    for (const r of TOUTES) expect(c.def, r).toBeLessThanOrEqual(prof(r).statWeights!.def);
  });
});

describe("table de mots-clés — la faction garde le noyau, les races le reste", () => {
  it("la faction ne garde que le registre du sang", () => {
    expect(Object.keys(cour().likelyKeywords ?? {}).sort()).toEqual(
      ["Drain de vie", "Pacte de sang", "Vampirisme X"].sort(),
    );
  });

  it("les Vampires récupèrent à l'identique ce que la faction a lâché", () => {
    expect(prof("Vampires").likelyKeywords).toEqual({
      "Double Attaque": 0.45, "Régénération X": 0.45, "Terreur X": 0.35, "Vol": 0.30,
    });
  });

  it("aucune race ne double un mot-clé de la faction", () => {
    // Le poids de faction gagne mot-clé par mot-clé : un doublon serait mort-né.
    const duFaction = new Set(Object.keys(cour().likelyKeywords ?? {}));
    for (const r of TOUTES) {
      expect(Object.keys(prof(r).likelyKeywords ?? {}).filter((k) => duFaction.has(k)), r).toEqual([]);
    }
  });

  it("aucune race ne sollicite un mot-clé interdit de l'alliance", () => {
    const interdits = new Set(def().forbiddenKeywords);
    for (const r of TOUTES) {
      expect(Object.keys(prof(r).likelyKeywords ?? {}).filter((k) => interdits.has(k)), r).toEqual([]);
    }
  });

  it("Vol : la faction ne le plafonne plus, les volants le portent vraiment", () => {
    // C'est la raison d'être du dégraissage de la faction : à 0.30 côté faction, la
    // Gargouille et le Chiroptère n'auraient jamais pu voler plus souvent que
    // le Vampire.
    expect(cour().likelyKeywords?.["Vol"]).toBeUndefined();
    expect(prof("Chiroptères").likelyKeywords!["Vol"]).toBeGreaterThan(0.80);
    expect(prof("Gargouilles").likelyKeywords!["Vol"]).toBeGreaterThan(
      prof("Vampires").likelyKeywords!["Vol"],
    );
  });

  it("chaque race joue un registre que les quatre autres ne jouent pas", () => {
    const signatures: Record<string, string> = {
      "Gargouilles": "Armure",
      "Dhampirs": "Première Frappe",
      "Chiroptères": "Instinct de meute X",
      "Homuncules de Sang": "Sacrifice",
      // Pas « Double Attaque » : le Chiroptère la partage, et c'est voulu — deux
      // corps rapides. La signature doit être un registre RÉELLEMENT exclusif.
      "Vampires": "Régénération X",
    };
    for (const [race, kw] of Object.entries(signatures)) {
      expect(Object.keys(prof(race).likelyKeywords ?? {}), race).toContain(kw);
      for (const autre of TOUTES) {
        if (autre === race) continue;
        expect(Object.keys(prof(autre).likelyKeywords ?? {}), `${autre} / ${kw}`).not.toContain(kw);
      }
    }
  });
});

describe("génération", () => {
  it("renvoie bien la race demandée et des stats non nulles", () => {
    for (const r of TOUTES) {
      const c = generateCardStats("Morts-Vivants", "Unité", "Rare", 10, r, "La Cour Écarlate");
      expect(c.race, r).toBe(r);
      expect((c.attack ?? 0) + (c.defense ?? 0), r).toBeGreaterThan(0);
    }
  });

  it("la Gargouille sort plus défensive que le Chiroptère, à coût égal", () => {
    // Vérifié sur une moyenne : la répartition atk/def est bruitée carte à carte.
      // Mesuré à 10 manas et sur 200 tirages, PAS à 5 sur 80 : le générateur
      // écrête la dispersion (`maxRatio` 2.5), et sur un petit total de stats
      // cet écrêtage comprime l'écart voulu sous le bruit — ces comparaisons
      // devenaient instables (deux d'entre elles ont échoué au hasard des
      // exécutions). Plus le total est grand, plus le ratio s'exprime.
    const moy = (race: string, champ: "attack" | "defense") => {
      let t = 0;
      for (let i = 0; i < 60; i++) {
        t += generateCardStats("Morts-Vivants", "Unité", "Rare", 10, race, "La Cour Écarlate")[champ] ?? 0;
      }
      return t / 60;
    };
    expect(moy("Gargouilles", "defense")).toBeGreaterThan(moy("Chiroptères", "defense"));
    expect(moy("Chiroptères", "attack")).toBeGreaterThan(moy("Gargouilles", "attack"));
  });

  it("le Chiroptère vole TOUJOURS, même en Commune", () => {
    // Vol a minTier 1 : seul le passage garanti du générateur peut le poser sur
    // une Commune (même chemin que Faucons et Griffons).
    for (let i = 0; i < 20; i++) {
      const c = generateCardStats("Morts-Vivants", "Unité", "Commune", 3, "Chiroptères", "La Cour Écarlate");
      expect(c.keywords).toContain("Vol");
    }
  });

  it("la Gargouille vole TOUJOURS — race ailée (règle du 2026-10-17)", () => {
    // Auparavant « perchée n'est pas volante » ; arbitrage de l'auteur : toute
    // race dessinée avec des ailes reçoit Vol d'office.
    for (let i = 0; i < 60; i++) {
      const c = generateCardStats("Morts-Vivants", "Unité", "Rare", 10, "Gargouilles", "La Cour Écarlate");
      expect(c.keywords).toContain("Vol");
    }
  });
});

describe("formes fléchies françaises", () => {
  it("les quatre races sont déclinées", () => {
    expect(RACE_FORMS_FR["Homuncules de Sang"]).toMatchObject({
      def: "l'Homuncule de Sang", bare: "Homuncule de Sang", de: "de l'Homuncule de Sang",
    });
    expect(RACE_FORMS_FR["Gargouilles"]).toMatchObject({
      def: "la Gargouille", bare: "Gargouille", de: "de la Gargouille",
    });
    expect(RACE_FORMS_FR["Dhampirs"]).toMatchObject({
      def: "le Dhampir", bare: "Dhampir", de: "du Dhampir",
    });
    expect(RACE_FORMS_FR["Chiroptères"]).toMatchObject({
      def: "le Chiroptère", bare: "Chiroptère", de: "du Chiroptère",
    });
  });
});
