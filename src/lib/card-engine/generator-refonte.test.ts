// Refonte alliances & clans (Phase A) : cohérence des données, précédence
// clan > race > alliance, race persistée par le mana, interdits assouplis,
// clan bonus inerte et race libre.
import { describe, expect, it } from "vitest";
import {
  ALLIANCES,
  KEYWORDS,
  deriveRaceForClan,
  getAllClanNames,
  getClanNamesForRace,
  getAllianceForRace,
  getRacesForClan,
} from "./constants";
import { generateCardStats } from "./generator";
import { RACE_FORMS_FR } from "./race-forms";

const ALIGNMENTS = new Set(["bon", "neutre", "maléfique", "spéciale"]);
const KEYWORD_KEYS = new Set(Object.keys(KEYWORDS));

describe("cohérence des données ALLIANCES", () => {
  it("chaque clan déclaré dans clans[] possède un profil (clanProfiles)", () => {
    for (const [fid, def] of Object.entries(ALLIANCES)) {
      const declared = getAllClanNames(fid);
      for (const clan of declared) {
        expect(def.clanProfiles?.[clan], `${fid} / ${clan}`).toBeDefined();
      }
    }
  });

  it("chaque mot-clé cité (likely/forbidden, race/clan) existe dans KEYWORDS", () => {
    for (const [fid, def] of Object.entries(ALLIANCES)) {
      const maps: Record<string, number>[] = [def.likelyKeywords];
      for (const rp of Object.values(def.raceProfiles ?? {})) if (rp.likelyKeywords) maps.push(rp.likelyKeywords);
      for (const cp of Object.values(def.clanProfiles ?? {})) if (cp.likelyKeywords) maps.push(cp.likelyKeywords);
      for (const m of maps) {
        for (const kw of Object.keys(m)) expect(KEYWORD_KEYS.has(kw), `${fid} likely "${kw}"`).toBe(true);
      }
      for (const kw of def.forbiddenKeywords) expect(KEYWORD_KEYS.has(kw), `${fid} forbidden "${kw}"`).toBe(true);
    }
  });

  it("chaque race d'une faction est rattachée à une faction (RACE_TO_ALLIANCE)", () => {
    for (const [fid, def] of Object.entries(ALLIANCES)) {
      for (const race of def.races) expect(getAllianceForRace(race), `${fid} / ${race}`).not.toBeNull();
    }
  });

  it("chaque faction a un alignement valide", () => {
    for (const [fid, def] of Object.entries(ALLIANCES)) {
      expect(ALIGNMENTS.has(def.alignment), `${fid}`).toBe(true);
    }
  });

  it("compte 10 factions, plus le réservoir Universel", () => {
    expect(Object.keys(ALLIANCES)).toHaveLength(11);
  });
});

describe("deriveRaceForClan — race persistée par le mana", () => {
  it("Cohortes Sanglantes : Gobelins < 3, Trolls >= 6", () => {
    expect(deriveRaceForClan("Elfes Noirs", "Les Cohortes Sanglantes", 1)).toBe("Gobelins");
    expect(deriveRaceForClan("Elfes Noirs", "Les Cohortes Sanglantes", 2)).toBe("Gobelins");
    expect(deriveRaceForClan("Elfes Noirs", "Les Cohortes Sanglantes", 6)).toBe("Trolls");
    expect(deriveRaceForClan("Elfes Noirs", "Les Cohortes Sanglantes", 9)).toBe("Trolls");
  });

  it("Cohortes 3–5 mana : Orcs OU Wargs, pondéré (~70/30 sur un échantillon)", () => {
    const counts: Record<string, number> = { Orcs: 0, Wargs: 0 };
    for (let i = 0; i < 400; i++) {
      const r = deriveRaceForClan("Elfes Noirs", "Les Cohortes Sanglantes", 4)!;
      expect(["Orcs", "Wargs"]).toContain(r);
      counts[r]++;
    }
    // Les deux races apparaissent ; Orcs est majoritaire.
    expect(counts.Orcs).toBeGreaterThan(0);
    expect(counts.Wargs).toBeGreaterThan(0);
    expect(counts.Orcs).toBeGreaterThan(counts.Wargs);
  });

  it("clan Hobbits : Hobbits <= 5, Hommes-Arbres >= 6", () => {
    expect(deriveRaceForClan("Elfes", "La Combe Verte", 3)).toBe("Hobbits");
    expect(deriveRaceForClan("Elfes", "La Combe Verte", 5)).toBe("Hobbits");
    expect(deriveRaceForClan("Elfes", "La Combe Verte", 6)).toBe("Hommes-Arbres");
  });

  it("renvoie null pour un clan sans bandes", () => {
    expect(deriveRaceForClan("Elfes", "Les Sylvains", 4)).toBeNull();
    expect(deriveRaceForClan("Nains", "La Forge Ardente", 4)).toBeNull();
  });

  it("le générateur persiste la race dérivée du mana", () => {
    const troll = generateCardStats("Elfes Noirs", "Unité", "Commune", 7, undefined, "Les Cohortes Sanglantes");
    expect(troll.race).toBe("Trolls");
    const gob = generateCardStats("Elfes Noirs", "Unité", "Commune", 2, undefined, "Les Cohortes Sanglantes");
    expect(gob.race).toBe("Gobelins");
    // Hors clan à bandes : la race passée est conservée.
    const elfe = generateCardStats("Elfes", "Unité", "Commune", 3, "Elfes", "Les Sylvains");
    expect(elfe.race).toBe("Elfes");
  });
});

describe("interdits assouplis", () => {
  it("Elfes autorise désormais Ancré et Provocation", () => {
    expect(ALLIANCES["Elfes"].forbiddenKeywords).not.toContain("Ancré");
    expect(ALLIANCES["Elfes"].forbiddenKeywords).not.toContain("Provocation");
  });

  it("Légions du Chaos autorise désormais Provocation et Régénération", () => {
    expect(ALLIANCES["Elfes Noirs"].forbiddenKeywords).not.toContain("Provocation");
    expect(ALLIANCES["Elfes Noirs"].forbiddenKeywords).not.toContain("Régénération X");
    // Interdits finaux inchangés.
    expect(ALLIANCES["Elfes Noirs"].forbiddenKeywords).toEqual(
      expect.arrayContaining(["Loyauté", "Commandement X", "Bouclier", "Bénédiction", "Bravoure"]),
    );
  });
});

describe("clan des Mimis + race libre", () => {
  // Ex-« Les Mignons », clan bonus inerte depuis la refonte : réactivé comme
  // clan normal et renommé « La Forêt Enchantée ».
  it("La Forêt Enchantée est un clan jouable, réservé aux Mimis", () => {
    expect(ALLIANCES["Hommes-Bêtes"].clanProfiles?.["La Forêt Enchantée"]).toBeDefined();
    expect(getAllClanNames("Hommes-Bêtes")).toContain("La Forêt Enchantée");
    expect(getClanNamesForRace("Hommes-Bêtes", "Mimis")).toContain("La Forêt Enchantée");
    // Réservé aux Mimis : une autre race de l'alliance n'y a pas accès.
    expect(getClanNamesForRace("Hommes-Bêtes", "Hommes-Ours")).not.toContain("La Forêt Enchantée");
    // L'ancien nom ne subsiste nulle part.
    expect(getAllClanNames("Hommes-Bêtes")).not.toContain("Les Mignons");
  });

  it("Aigles Géants (race libre) accède à tous les clans elfes", () => {
    const all = getAllClanNames("Elfes");
    expect(getClanNamesForRace("Elfes", "Aigles Géants").sort()).toEqual(all.sort());
    // Une race non-libre reste restreinte à ses clans.
    expect(getClanNamesForRace("Elfes", "Fées")).toEqual(["La Forêt d'Émeraude"]);
  });
});

describe("races ailées des Royaumes Libres (Griffons / Faucons)", () => {
  it("appartiennent à la faction Humains et accèdent à ses quatre clans (transversaux)", () => {
    expect(getAllianceForRace("Griffons")).toBe("Humains");
    expect(getAllianceForRace("Faucons")).toBe("Humains");
    const all = getAllClanNames("Humains");
    expect(getClanNamesForRace("Humains", "Griffons").sort()).toEqual(all.sort());
    expect(getClanNamesForRace("Humains", "Faucons").sort()).toEqual(all.sort());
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
// Une race rattachée à DEUX clans : le Royaume des Masques et les Fils du
// Volcan. Le modèle l'exprime par un second groupe `clans` ciblant la race,
// comme les Elfes — les deux autres clans de l'alliance lui restent fermés.
describe("race Esprits — rattachement au Royaume des Masques et aux Fils du Volcan", () => {
  it("les Esprits n'ouvrent que leurs deux clans", () => {
    expect(getClanNamesForRace("RoyaumesDuSoleil", "Esprits")).toEqual([
      "Le Royaume des Masques",
      "Les Fils du Volcan",
    ]);
  });

  it("les Humains de la faction gardent bien leurs quatre clans", () => {
    // Le passage de `appliesTo: "all"` à `appliesTo: "Humains"` ne doit rien
    // retirer à la race historique de l'alliance.
    expect(getClanNamesForRace("RoyaumesDuSoleil", "Humains")).toEqual([
      "Les Enfants du Soleil",
      "Les Seigneurs des Dunes",
      "Le Royaume des Masques",
      "Les Fils du Volcan",
    ]);
  });

  it("les deux clans d'Esprits acceptent les deux races, les autres clans non", () => {
    expect(getRacesForClan("Le Royaume des Masques").sort()).toEqual(["Esprits", "Humains"]);
    expect(getRacesForClan("Les Fils du Volcan").sort()).toEqual(["Esprits", "Humains"]);
    // Les deux clans restés purement humains verrouillent la contrepartie :
    // ouvrir la race ne doit pas l'ouvrir partout.
    expect(getRacesForClan("Les Enfants du Soleil")).toEqual(["Humains"]);
    expect(getRacesForClan("Les Seigneurs des Dunes")).toEqual(["Humains"]);
  });

  it("la race est rattachée sans ambiguïté à sa faction", () => {
    // « Humains » est déclarée par plusieurs alliances ; « Esprits » par une
    // seule, donc getAllianceForRace est déterministe pour elle.
    expect(getAllianceForRace("Esprits")).toBe("RoyaumesDuSoleil");
  });

  it("le profil de race COMPLÈTE celui du clan sans l'écraser", () => {
    // Cascade clan > race > alliance, comblée mot-clé par mot-clé : le clan
    // garde la main sur Convocation, la race ajoute l'incorporel.
    const def = ALLIANCES["RoyaumesDuSoleil"];
    const clanKws = def.clanProfiles?.["Le Royaume des Masques"]?.likelyKeywords ?? {};
    const raceKws = def.raceProfiles?.["Esprits"]?.likelyKeywords ?? {};
    expect(clanKws["Convocation X"]).toBeGreaterThan(0);
    expect(raceKws["Convocation X"]).toBeUndefined(); // pas de doublon concurrent
    expect(raceKws["Invisible"]).toBeGreaterThan(0);
  });
});

// ─── Race « Nagas » (Empire du Milieu) ──────────────────────────────────────
// Les serpents gardiens des temples khmers, rattachés aux SEULS Défenseurs
// d'Ivoire — le second clan du jeu à héberger deux races. Ce qui distingue ce
// cas des Mammouths : ici le clan GARDE ses statWeights, si bien que la race ne
// pèse que sur les mots-clés. Ces tests verrouillent les deux faits, et surtout
// la contrepartie du rattachement — les trois autres clans restent fermés.
describe("race Nagas — rattachement aux seuls Défenseurs d'Ivoire", () => {
  it("les Nagas n'ouvrent que leur clan", () => {
    expect(getClanNamesForRace("EmpireDuMilieu", "Nagas")).toEqual([
      "Les Défenseurs d'Ivoire",
    ]);
  });

  it("les Humains de la faction gardent bien leurs quatre clans", () => {
    // Le passage de `appliesTo: "all"` à `appliesTo: "Humains"` ne doit rien
    // retirer à la race historique de l'alliance.
    expect(getClanNamesForRace("EmpireDuMilieu", "Humains")).toEqual([
      "Les Hordes des Steppes",
      "L'Empire de Jade",
      "Les Lames de l'Ombre",
      "Les Défenseurs d'Ivoire",
    ]);
  });

  it("le clan accueille les deux races, aucun autre ne s'ouvre aux Nagas", () => {
    expect(getRacesForClan("Les Défenseurs d'Ivoire").sort()).toEqual(["Humains", "Nagas"]);
    // La contrepartie du rattachement : ouvrir la race ne l'ouvre pas partout.
    expect(getRacesForClan("Les Hordes des Steppes")).toEqual(["Humains"]);
    // L'Empire de Jade a reçu depuis ses Qilins (2026-09-20) — même remarque
    // que pour les Lames de l'Ombre juste en dessous.
    expect(getRacesForClan("L'Empire de Jade")).toEqual(["Humains", "Qilins"]);
    // Les Lames de l'Ombre ont reçu depuis leurs deux yōkai (2026-09-20) — ce
    // que ce test protège, c'est qu'aucun Naga ne s'y glisse.
    expect(getRacesForClan("Les Lames de l'Ombre")).toEqual(["Humains", "Tengu", "Oni"]);
    expect(getRacesForClan("Les Lames de l'Ombre")).not.toContain("Nagas");
  });

  it("la faction ne déclare plus AUCUN groupe transversal", () => {
    // C'est ce qui rend le rattachement effectif : un seul `appliesTo: "all"`
    // résiduel rouvrirait les quatre clans aux Nagas, en silence.
    const groupes = ALLIANCES["EmpireDuMilieu"].clans ?? [];
    expect(groupes.filter((g) => g.appliesTo === "all")).toEqual([]);
  });

  it("la race est rattachée sans ambiguïté à sa faction", () => {
    // « Humains » est déclarée par plusieurs alliances ; « Nagas » par une seule.
    expect(getAllianceForRace("Nagas")).toBe("EmpireDuMilieu");
  });
});

describe("race Nagas — profil « gardiens des temples »", () => {
  const def = () => ALLIANCES["EmpireDuMilieu"];
  const nagas = () => def().raceProfiles?.["Nagas"] ?? {};
  const ivoire = () => def().clanProfiles?.["Les Défenseurs d'Ivoire"] ?? {};

  it("ne déclare AUCUN statWeights — le clan garde les siens", () => {
    // La cascade est `clanStatW ?? raceStatW` : un choix d'objet ENTIER. Le clan
    // déclarant les siens, tout gabarit posé sur la race serait mort-né sans le
    // moindre avertissement (leçon des Mammouths). L'omission le DIT.
    expect(nagas().statWeights).toBeUndefined();
    expect(ivoire().statWeights).toEqual({ atk: 1.15, def: 1.15 });
  });

  it("joue le registre que le clan ne joue jamais", () => {
    const kws = Object.keys(nagas().likelyKeywords ?? {});
    expect(kws).toContain("Contresort X");
    expect(kws).toContain("Régénération X");
    expect(kws).toContain("Esquive");
    // Le clan enfonce et tient ; la race ne double aucun de ces registres.
    expect(kws).not.toContain("Piétinement");
    expect(kws).not.toContain("Provocation");
    expect(kws).not.toContain("Armure");
  });

  it("n'entre en concurrence sur AUCUN mot-clé du clan", () => {
    // Le clan gagne mot-clé par mot-clé : un doublon serait une ligne morte.
    const duClan = new Set(Object.keys(ivoire().likelyKeywords ?? {}));
    expect(Object.keys(nagas().likelyKeywords ?? {}).filter((k) => duClan.has(k))).toEqual([]);
  });

  it("dépasse l'ombrelle de faction là où il la recoupe", () => {
    // Même raison : un poids égal à celui de l'alliance n'ajouterait rien.
    const alliance = def().likelyKeywords;
    for (const [kw, poids] of Object.entries(nagas().likelyKeywords ?? {})) {
      if (alliance[kw] !== undefined) expect(poids, kw).toBeGreaterThan(alliance[kw]);
    }
  });

  it("ne sollicite aucun mot-clé interdit de la faction", () => {
    // Poison, l'évidence pour un serpent, en fait partie : la magie des eaux en
    // tient lieu.
    const interdits = new Set(def().forbiddenKeywords);
    expect(interdits.has("Poison")).toBe(true);
    expect(Object.keys(nagas().likelyKeywords ?? {}).filter((k) => interdits.has(k))).toEqual([]);
  });

  it("la génération renvoie bien la race et le corps du clan", () => {
    const carte = generateCardStats("EmpireDuMilieu", "Unité", "Commune", 4, "Nagas", "Les Défenseurs d'Ivoire");
    expect(carte.race).toBe("Nagas");
    // Même gabarit que les Humains du clan : c'est l'arbitrage assumé.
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
