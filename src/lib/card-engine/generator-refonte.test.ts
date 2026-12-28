// Refonte alliances & factions (Phase A) : cohérence des données, précédence
// faction > race > alliance, race persistée par le mana, interdits assouplis,
// faction bonus inerte et race libre.
import { describe, expect, it } from "vitest";
import {
  ALLIANCES,
  KEYWORDS,
  deriveRaceForFaction,
  getAllFactionNames,
  getFactionNamesForRace,
  getAllianceForRace,
  getRacesForFaction,
} from "./constants";
import { generateCardStats } from "./generator";
import { RACE_FORMS_FR } from "./race-forms";

const ALIGNMENTS = new Set(["bon", "neutre", "maléfique", "spéciale"]);
const KEYWORD_KEYS = new Set(Object.keys(KEYWORDS));

describe("cohérence des données ALLIANCES", () => {
  it("chaque faction déclarée dans factions[] possède un profil (factionProfiles)", () => {
    for (const [fid, def] of Object.entries(ALLIANCES)) {
      const declared = getAllFactionNames(fid);
      for (const faction of declared) {
        expect(def.factionProfiles?.[faction], `${fid} / ${faction}`).toBeDefined();
      }
    }
  });

  it("chaque mot-clé cité (likely/forbidden, race/alliance) existe dans KEYWORDS", () => {
    for (const [fid, def] of Object.entries(ALLIANCES)) {
      const maps: Record<string, number>[] = [def.likelyKeywords];
      for (const rp of Object.values(def.raceProfiles ?? {})) if (rp.likelyKeywords) maps.push(rp.likelyKeywords);
      for (const cp of Object.values(def.factionProfiles ?? {})) if (cp.likelyKeywords) maps.push(cp.likelyKeywords);
      for (const m of maps) {
        for (const kw of Object.keys(m)) expect(KEYWORD_KEYS.has(kw), `${fid} likely "${kw}"`).toBe(true);
      }
      for (const kw of def.forbiddenKeywords) expect(KEYWORD_KEYS.has(kw), `${fid} forbidden "${kw}"`).toBe(true);
    }
  });

  it("chaque race d'une alliance est rattachée à une alliance (RACE_TO_ALLIANCE)", () => {
    for (const [fid, def] of Object.entries(ALLIANCES)) {
      for (const race of def.races) expect(getAllianceForRace(race), `${fid} / ${race}`).not.toBeNull();
    }
  });

  it("chaque alliance a un alignement valide", () => {
    for (const [fid, def] of Object.entries(ALLIANCES)) {
      expect(ALIGNMENTS.has(def.alignment), `${fid}`).toBe(true);
    }
  });

  it("compte 10 alliances, plus le réservoir Universel", () => {
    expect(Object.keys(ALLIANCES)).toHaveLength(11);
  });
});

describe("deriveRaceForFaction — race persistée par le mana", () => {
  it("Cohortes Sanglantes : Gobelins < 3, Trolls >= 6", () => {
    expect(deriveRaceForFaction("LegionsDechues", "Les Cohortes Sanglantes", 1)).toBe("Gobelins");
    expect(deriveRaceForFaction("LegionsDechues", "Les Cohortes Sanglantes", 2)).toBe("Gobelins");
    expect(deriveRaceForFaction("LegionsDechues", "Les Cohortes Sanglantes", 6)).toBe("Trolls");
    expect(deriveRaceForFaction("LegionsDechues", "Les Cohortes Sanglantes", 9)).toBe("Trolls");
  });

  it("Cohortes 3–5 mana : Orcs OU Wargs, pondéré (~70/30 sur un échantillon)", () => {
    const counts: Record<string, number> = { Orcs: 0, Wargs: 0 };
    for (let i = 0; i < 400; i++) {
      const r = deriveRaceForFaction("LegionsDechues", "Les Cohortes Sanglantes", 4)!;
      expect(["Orcs", "Wargs"]).toContain(r);
      counts[r]++;
    }
    // Les deux races apparaissent ; Orcs est majoritaire.
    expect(counts.Orcs).toBeGreaterThan(0);
    expect(counts.Wargs).toBeGreaterThan(0);
    expect(counts.Orcs).toBeGreaterThan(counts.Wargs);
  });

  it("alliance Hobbits : Hobbits <= 5, Hommes-Arbres >= 6", () => {
    expect(deriveRaceForFaction("Elfes", "La Combe Verte", 3)).toBe("Hobbits");
    expect(deriveRaceForFaction("Elfes", "La Combe Verte", 5)).toBe("Hobbits");
    expect(deriveRaceForFaction("Elfes", "La Combe Verte", 6)).toBe("Hommes-Arbres");
  });

  it("renvoie null pour une faction sans bandes", () => {
    expect(deriveRaceForFaction("Elfes", "Les Sylvains", 4)).toBeNull();
    expect(deriveRaceForFaction("Nains", "La Forge Ardente", 4)).toBeNull();
  });

  it("le générateur persiste la race dérivée du mana", () => {
    const troll = generateCardStats("LegionsDechues", "Unité", "Commune", 7, undefined, "Les Cohortes Sanglantes");
    expect(troll.race).toBe("Trolls");
    const gob = generateCardStats("LegionsDechues", "Unité", "Commune", 2, undefined, "Les Cohortes Sanglantes");
    expect(gob.race).toBe("Gobelins");
    // Hors faction à bandes : la race passée est conservée.
    const elfe = generateCardStats("Elfes", "Unité", "Commune", 3, "Elfes", "Les Sylvains");
    expect(elfe.race).toBe("Elfes");
  });
});

describe("interdits assouplis", () => {
  it("Elfes autorise désormais Ancré et Provocation", () => {
    expect(ALLIANCES["Elfes"].forbiddenKeywords).not.toContain("Ancré");
    expect(ALLIANCES["Elfes"].forbiddenKeywords).not.toContain("Provocation");
  });

  it("Légions Déchues autorise désormais Provocation et Régénération", () => {
    expect(ALLIANCES["LegionsDechues"].forbiddenKeywords).not.toContain("Provocation");
    expect(ALLIANCES["LegionsDechues"].forbiddenKeywords).not.toContain("Régénération X");
    // Interdits finaux inchangés.
    expect(ALLIANCES["LegionsDechues"].forbiddenKeywords).toEqual(
      expect.arrayContaining(["Loyauté", "Commandement X", "Bouclier", "Bénédiction", "Bravoure"]),
    );
  });
});

describe("faction des Mimis + race libre", () => {
  // Ex-« Les Mignons », faction bonus inerte depuis la refonte : réactivé comme
  // faction normal et renommé « La Forêt Enchantée ».
  it("La Forêt Enchantée est une faction jouable, réservée aux Mimis", () => {
    expect(ALLIANCES["Hommes-Bêtes"].factionProfiles?.["La Forêt Enchantée"]).toBeDefined();
    expect(getAllFactionNames("Hommes-Bêtes")).toContain("La Forêt Enchantée");
    expect(getFactionNamesForRace("Hommes-Bêtes", "Mimis")).toContain("La Forêt Enchantée");
    // Réservé aux Mimis : une autre race de l'alliance n'y a pas accès.
    expect(getFactionNamesForRace("Hommes-Bêtes", "Hommes-Ours")).not.toContain("La Forêt Enchantée");
    // L'ancien nom ne subsiste nulle part.
    expect(getAllFactionNames("Hommes-Bêtes")).not.toContain("Les Mignons");
  });

  it("Aigles Géants (race libre) accède à toutes les factions elfes", () => {
    const all = getAllFactionNames("Elfes");
    expect(getFactionNamesForRace("Elfes", "Aigles Géants").sort()).toEqual(all.sort());
    // Une race non-libre reste restreinte à ses factions.
    expect(getFactionNamesForRace("Elfes", "Fées")).toEqual(["La Forêt d'Émeraude"]);
  });
});

describe("races ailées des Royaumes Libres (Griffons / Faucons)", () => {
  it("appartiennent à l'alliance Humains et accèdent à ses quatre factions (transversales)", () => {
    expect(getAllianceForRace("Griffons")).toBe("Humains");
    expect(getAllianceForRace("Faucons")).toBe("Humains");
    const all = getAllFactionNames("Humains");
    expect(getFactionNamesForRace("Humains", "Griffons").sort()).toEqual(all.sort());
    expect(getFactionNamesForRace("Humains", "Faucons").sort()).toEqual(all.sort());
  });

  it("le générateur leur garantit Vol, comme aux Dragons et Aigles Géants", () => {
    const griffon = generateCardStats("Humains", "Unité", "Commune", 4, "Griffons");
    expect(griffon.race).toBe("Griffons");
    expect(griffon.keywords).toContain("Vol");
    const faucon = generateCardStats("Humains", "Unité", "Commune", 2, "Faucons");
    expect(faucon.race).toBe("Faucons");
    expect(faucon.keywords).toContain("Vol");
  });
});

// ─── Race « Esprits » (Royaumes du Soleil) ──────────────────────────────────
// Une race rattachée à DEUX factions : le Royaume des Masques et les Fils du
// Volcan. Le modèle l'exprime par un second groupe `factions` ciblant la race,
// comme les Elfes — les deux autres factions de l'alliance lui restent fermés.
describe("race Esprits — rattachement au Royaume des Masques et aux Fils du Volcan", () => {
  it("les Esprits n'ouvrent que leurs deux factions", () => {
    expect(getFactionNamesForRace("RoyaumesDuSoleil", "Esprits")).toEqual([
      "Le Royaume des Masques",
      "Les Fils du Volcan",
    ]);
  });

  it("les Humains de l'alliance gardent bien leurs quatre factions", () => {
    // Le passage de `appliesTo: "all"` à `appliesTo: "Humains"` ne doit rien
    // retirer à la race historique de l'alliance.
    expect(getFactionNamesForRace("RoyaumesDuSoleil", "Humains")).toEqual([
      "Les Enfants du Soleil",
      "Les Seigneurs des Dunes",
      "Le Royaume des Masques",
      "Les Fils du Volcan",
    ]);
  });

  it("les deux factions d'Esprits acceptent les deux races, les autres factions non", () => {
    expect(getRacesForFaction("Le Royaume des Masques").sort()).toEqual(["Esprits", "Humains"]);
    expect(getRacesForFaction("Les Fils du Volcan").sort()).toEqual(["Esprits", "Humains"]);
    // Les deux factions restés purement humains verrouillent la contrepartie :
    // ouvrir la race ne doit pas l'ouvrir partout.
    expect(getRacesForFaction("Les Enfants du Soleil")).toEqual(["Humains"]);
    expect(getRacesForFaction("Les Seigneurs des Dunes")).toEqual(["Humains"]);
  });

  it("la race est rattachée sans ambiguïté à son alliance", () => {
    // « Humains » est déclarée par plusieurs alliances ; « Esprits » par une
    // seule, donc getAllianceForRace est déterministe pour elle.
    expect(getAllianceForRace("Esprits")).toBe("RoyaumesDuSoleil");
  });

  it("le profil de race COMPLÈTE celui de la faction sans l'écraser", () => {
    // Cascade faction > race > alliance, comblée mot-clé par mot-clé : la faction
    // garde la main sur Convocation, la race ajoute l'incorporel.
    const def = ALLIANCES["RoyaumesDuSoleil"];
    const factionKws = def.factionProfiles?.["Le Royaume des Masques"]?.likelyKeywords ?? {};
    const raceKws = def.raceProfiles?.["Esprits"]?.likelyKeywords ?? {};
    expect(factionKws["Convocation X"]).toBeGreaterThan(0);
    expect(raceKws["Convocation X"]).toBeUndefined(); // pas de doublon concurrent
    expect(raceKws["Invisible"]).toBeGreaterThan(0);
  });
});

// ─── Race « Nagas » (Empire du Milieu) ──────────────────────────────────────
// Les serpents gardiens des temples khmers, rattachés aux SEULS Défenseurs
// d'Ivoire — le second faction du jeu à héberger deux races. Ce qui distingue ce
// cas des Mammouths : ici la faction GARDE ses statWeights, si bien que la race ne
// pèse que sur les mots-clés. Ces tests verrouillent les deux faits, et surtout
// la contrepartie du rattachement — les trois autres factions restent fermés.
describe("race Nagas — rattachement aux seuls Défenseurs d'Ivoire", () => {
  it("les Nagas n'ouvrent que leur faction", () => {
    expect(getFactionNamesForRace("EmpireDuMilieu", "Nagas")).toEqual([
      "Les Défenseurs d'Ivoire",
    ]);
  });

  it("les Humains de l'alliance gardent bien leurs quatre factions", () => {
    // Le passage de `appliesTo: "all"` à `appliesTo: "Humains"` ne doit rien
    // retirer à la race historique de l'alliance.
    expect(getFactionNamesForRace("EmpireDuMilieu", "Humains")).toEqual([
      "Les Hordes des Steppes",
      "La Dynastie du Lotus",
      "Les Lames de l'Ombre",
      "Les Défenseurs d'Ivoire",
    ]);
  });

  it("la faction accueille les deux races, aucun autre ne s'ouvre aux Nagas", () => {
    expect(getRacesForFaction("Les Défenseurs d'Ivoire").sort()).toEqual(["Humains", "Nagas"]);
    // La contrepartie du rattachement : ouvrir la race ne l'ouvre pas partout.
    expect(getRacesForFaction("Les Hordes des Steppes")).toEqual(["Humains"]);
    // La Dynastie du Lotus a reçu depuis ses Qilins (2026-09-20) — même remarque
    // que pour les Lames de l'Ombre juste en dessous.
    expect(getRacesForFaction("La Dynastie du Lotus")).toEqual(["Humains", "Qilins"]);
    // Les Lames de l'Ombre ont reçu depuis leurs deux yōkai (2026-09-20) — ce
    // que ce test protège, c'est qu'aucun Naga ne s'y glisse.
    expect(getRacesForFaction("Les Lames de l'Ombre")).toEqual(["Humains", "Tengu", "Oni"]);
    expect(getRacesForFaction("Les Lames de l'Ombre")).not.toContain("Nagas");
  });

  it("l'alliance ne déclare plus AUCUN groupe transversal", () => {
    // C'est ce qui rend le rattachement effectif : un seul `appliesTo: "all"`
    // résiduel rouvrirait les quatre factions aux Nagas, en silence.
    const groupes = ALLIANCES["EmpireDuMilieu"].factions ?? [];
    expect(groupes.filter((g) => g.appliesTo === "all")).toEqual([]);
  });

  it("la race est rattachée sans ambiguïté à son alliance", () => {
    // « Humains » est déclarée par plusieurs alliances ; « Nagas » par une seule.
    expect(getAllianceForRace("Nagas")).toBe("EmpireDuMilieu");
  });
});

describe("race Nagas — profil « gardiens des temples »", () => {
  const def = () => ALLIANCES["EmpireDuMilieu"];
  const nagas = () => def().raceProfiles?.["Nagas"] ?? {};
  const ivoire = () => def().factionProfiles?.["Les Défenseurs d'Ivoire"] ?? {};

  it("ne déclare AUCUN statWeights — la faction garde les siens", () => {
    // La cascade est `factionStatW ?? raceStatW` : un choix d'objet ENTIER. La faction
    // déclarant les siens, tout gabarit posé sur la race serait mort-né sans le
    // moindre avertissement (leçon des Mammouths). L'omission le DIT.
    expect(nagas().statWeights).toBeUndefined();
    expect(ivoire().statWeights).toEqual({ atk: 1.15, def: 1.15 });
  });

  it("joue le registre que la faction ne joue jamais", () => {
    const kws = Object.keys(nagas().likelyKeywords ?? {});
    expect(kws).toContain("Contresort X");
    expect(kws).toContain("Régénération X");
    expect(kws).toContain("Esquive");
    // La faction enfonce et tient ; la race ne double aucun de ces registres.
    expect(kws).not.toContain("Piétinement");
    expect(kws).not.toContain("Provocation");
    expect(kws).not.toContain("Armure");
  });

  it("n'entre en concurrence sur AUCUN mot-clé de la faction", () => {
    // La faction gagne mot-clé par mot-clé : un doublon serait une ligne morte.
    const duFaction = new Set(Object.keys(ivoire().likelyKeywords ?? {}));
    expect(Object.keys(nagas().likelyKeywords ?? {}).filter((k) => duFaction.has(k))).toEqual([]);
  });

  it("dépasse l'ombrelle d'alliance là où il la recoupe", () => {
    // Même raison : un poids égal à celui de l'alliance n'ajouterait rien.
    const alliance = def().likelyKeywords;
    for (const [kw, poids] of Object.entries(nagas().likelyKeywords ?? {})) {
      if (alliance[kw] !== undefined) expect(poids, kw).toBeGreaterThan(alliance[kw]);
    }
  });

  it("ne sollicite aucun mot-clé interdit de l'alliance", () => {
    // Poison, l'évidence pour un serpent, en fait partie : la magie des eaux en
    // tient lieu.
    const interdits = new Set(def().forbiddenKeywords);
    expect(interdits.has("Poison")).toBe(true);
    expect(Object.keys(nagas().likelyKeywords ?? {}).filter((k) => interdits.has(k))).toEqual([]);
  });

  it("la génération renvoie bien la race et le corps de la faction", () => {
    const carte = generateCardStats("EmpireDuMilieu", "Unité", "Commune", 4, "Nagas", "Les Défenseurs d'Ivoire");
    expect(carte.race).toBe("Nagas");
    // Même gabarit que les Humains de la faction : c'est l'arbitrage assumé.
    const humain = generateCardStats("EmpireDuMilieu", "Unité", "Commune", 4, "Humains", "Les Défenseurs d'Ivoire");
    expect(carte.attack! + carte.defense!).toBeGreaterThan(0);
    expect(humain.attack! + humain.defense!).toBeGreaterThan(0);
  });

  it("dispose de ses formes grammaticales françaises", () => {
    expect(RACE_FORMS_FR["Nagas"]).toEqual({
      def: "le Naga", bare: "Naga", de: "du Naga",
      one: "un Naga", all: "tous les Nagas", upto: "jusqu'à {n} Nagas",
    });
  });
});
