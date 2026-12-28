// Race « Ghoules », ajoutée aux **Rangs Silencieux** (alliance d'id `Morts-Vivants`,
// « La Nécropole ») le 2026-08-27 — la faction passe de deux à trois races.
//
// Arbitrage INVERSE de celui de La Cour Écarlate, prise le même jour, et
// identique à celui des Nagas : la faction GARDE ses `statWeights`, la race n'en
// déclare aucun. Raison : Squelettes et Zombies n'ont aucun profil de race, et
// leur céder le gabarit de la faction les aurait renvoyés à l'ombrelle d'alliance.
// C'est donc la table de pouvoirs — qui se comble pouvoir par pouvoir — qui
// porte toute la différence.
import { describe, expect, it } from "vitest";
import {
  ALLIANCES,
  getFactionNamesForRace,
  getAllianceForRace,
  getRacesForFaction,
} from "@/lib/card-engine/constants";
import { generateCardStats } from "@/lib/card-engine/generator";
import { RACE_FORMS_FR } from "@/lib/card-engine/race-forms";
import { validateRace } from "./alliance-faction";

const def = () => ALLIANCES["Morts-Vivants"];
const faction = () => def().factionProfiles?.["Les Rangs Silencieux"] ?? {};
const ghoules = () => def().raceProfiles?.["Ghoules"] ?? {};

describe("rattachement", () => {
  it("appartient à la Nécropole, sans ambiguïté", () => {
    expect(def().races).toContain("Ghoules");
    expect(getAllianceForRace("Ghoules")).toBe("Morts-Vivants");
  });

  it("n'ouvre QUE Les Rangs Silencieux", () => {
    // La Nécropole n'a aucun groupe `appliesTo: "all"` : sans son propre groupe,
    // la race n'aurait ouvert AUCUN faction (et non les quatre — piège inverse de
    // celui des Nagas, mais tout aussi silencieux).
    expect(getFactionNamesForRace("Morts-Vivants", "Ghoules")).toEqual(["Les Rangs Silencieux"]);
  });

  it("porte la faction à trois races, rangée avec ses voisines", () => {
    expect(getRacesForFaction("Les Rangs Silencieux")).toEqual(["Squelettes", "Zombies", "Ghoules"]);
  });

  it("passe la validation serveur, et seulement dans son alliance", () => {
    expect(validateRace("Ghoules", "Morts-Vivants")).toEqual({ ok: true, race: "Ghoules" });
    expect(validateRace("Ghoules", "Elfes").ok).toBe(false);
  });
});

describe("la faction GARDE ses stats — la race n'en déclare aucune", () => {
  it("les Ghoules ne déclarent AUCUN statWeights", () => {
    // La cascade est `factionStatW ?? raceStatW` : un choix d'OBJET ENTIER. La faction
    // déclarant les siens, tout gabarit posé ici serait mort-né sans le moindre
    // avertissement. L'omission est la façon de le DIRE.
    expect(ghoules().statWeights).toBeUndefined();
  });

  it("la faction, elle, garde bien les siens", () => {
    // Les céder aurait renvoyé Squelettes et Zombies — qui n'ont aucun profil de
    // race — à l'ombrelle d'alliance (1.05/0.95 au lieu de 1.00/0.90).
    expect(faction().statWeights).toEqual({ atk: 1.00, def: 0.90 });
  });

  it("ne change donc RIEN pour les Squelettes ni les Zombies", () => {
    for (const r of ["Squelettes", "Zombies"]) {
      expect(def().raceProfiles?.[r], r).toBeUndefined();
    }
  });

  it("les trois races partagent le même corps — c'est l'arbitrage assumé", () => {
      // Mesuré à 10 manas et sur 200 tirages, PAS à 5 sur 80 : le générateur
      // écrête la dispersion (`maxRatio` 2.5), et sur un petit total de stats
      // cet écrêtage comprime l'écart voulu sous le bruit — ces comparaisons
      // devenaient instables (deux d'entre elles ont échoué au hasard des
      // exécutions). Plus le total est grand, plus le ratio s'exprime.
    const moy = (race: string, champ: "attack" | "defense") => {
      let t = 0;
      for (let i = 0; i < 200; i++) {
        t += generateCardStats("Morts-Vivants", "Unité", "Rare", 10, race, "Les Rangs Silencieux")[champ] ?? 0;
      }
      return t / 200;
    };
    const zom = moy("Zombies", "attack") + moy("Zombies", "defense");
    const gho = moy("Ghoules", "attack") + moy("Ghoules", "defense");
    expect(Math.abs(gho - zom)).toBeLessThan(1.5);
  });
});

describe("table de pouvoirs — c'est elle qui distingue la goule", () => {
  it("court, fige et dévore", () => {
    const kws = Object.keys(ghoules().likelyKeywords ?? {});
    expect(kws).toContain("Double Attaque");
    expect(kws).toContain("Paralysie");
    expect(kws).toContain("Dévoration X");
  });

  it("ne double AUCUN pouvoir de la faction", () => {
    // Le poids de faction gagne pouvoir par pouvoir : un doublon serait une ligne
    // morte. Nécrophagie en est l'exemple — signature évidente de la goule, mais
    // déjà premier poids de la faction (0.55), d'où elle lui vient.
    const duFaction = new Set(Object.keys(faction().likelyKeywords ?? {}));
    expect(duFaction.has("Nécrophagie")).toBe(true);
    expect(Object.keys(ghoules().likelyKeywords ?? {}).filter((k) => duFaction.has(k))).toEqual([]);
  });

  it("ne recoupe l'ombrelle d'alliance sur aucun pouvoir", () => {
    // Là où elle la recouperait, le poids devrait la DÉPASSER pour valoir
    // quelque chose ; ici le registre est entièrement neuf, donc la question ne
    // se pose pas — et ce test le verrouille.
    const alliance = def().likelyKeywords;
    for (const [kw, poids] of Object.entries(ghoules().likelyKeywords ?? {})) {
      if (alliance[kw] !== undefined) expect(poids, kw).toBeGreaterThan(alliance[kw]);
    }
  });

  it("ne sollicite aucun pouvoir interdit de l'alliance", () => {
    const interdits = new Set(def().forbiddenKeywords);
    expect(Object.keys(ghoules().likelyKeywords ?? {}).filter((k) => interdits.has(k))).toEqual([]);
  });

  it("joue un registre que ni les Rangs Silencieux ni la Cour Écarlate ne jouent", () => {
    // Double Attaque appartient aussi aux Vampires et aux Chiroptères : c'est le seul
    // recoupement, et il est voulu (trois corps rapides). Paralysie et Dévoration
    // n'appartiennent qu'à elle dans toute la Nécropole.
    const ailleurs = new Set(
      Object.entries(def().raceProfiles ?? {})
        .filter(([r]) => r !== "Ghoules")
        .flatMap(([, p]) => Object.keys(p.likelyKeywords ?? {})),
    );
    expect(ailleurs.has("Paralysie")).toBe(false);
    expect(ailleurs.has("Dévoration X")).toBe(false);
  });
});

describe("génération et formes", () => {
  it("renvoie bien la race et des stats non nulles", () => {
    const c = generateCardStats("Morts-Vivants", "Unité", "Rare", 4, "Ghoules", "Les Rangs Silencieux");
    expect(c.race).toBe("Ghoules");
    expect((c.attack ?? 0) + (c.defense ?? 0)).toBeGreaterThan(0);
  });

  it("ne vole jamais par construction — rien ne la met dans la liste garantie", () => {
    // Le contraire du Chiroptère, ajouté ce jour-là à la liste en dur.
    let volantes = 0;
    for (let i = 0; i < 60; i++) {
      const c = generateCardStats("Morts-Vivants", "Unité", "Commune", 3, "Ghoules", "Les Rangs Silencieux");
      if (c.keywords?.includes("Vol")) volantes++;
    }
    expect(volantes).toBe(0);
  });

  it("est déclinée en français — féminine, sans élision", () => {
    // « la Ghoule », pas « l'Ghoule » : l'élision ne se dérive pas de la
    // première lettre, d'où des formes explicites.
    expect(RACE_FORMS_FR["Ghoules"]).toMatchObject({
      def: "la Ghoule", bare: "Ghoule", de: "de la Ghoule",
    });
  });
});
