// Races ajoutées à l'alliance d'id `Nains` — affichée « Les Armées des Montagnes ».
// Le fichier est nommé d'après l'ID, stable, et non d'après le nom affiché, qui
// a déjà changé deux fois (Nains → Confrérie de la Forge → Armées des Montagnes).
//
// · Machines — rattachées à la faction existant des Gnomes (La Guilde des
//   Ingénieurs) pour que les deux races restent mélangeables en deck.
// · Kobolds  — rattachés aux Gardiens de la Montagne, pour répartir les races
//   entre les factions plutôt que d'en surcharger un seul.
import { describe, expect, it } from "vitest";
import { ALLIANCES, getFactionNamesForRace, getAllFactionNames } from "@/lib/card-engine/constants";
import { validateRace, validateAllianceFaction } from "./alliance-faction";
import { RACE_FORMS_FR, ALLIANCE_FORMS_FR } from "@/lib/card-engine/race-forms";

describe("alliance Nains — nom affiché", () => {
  it("s'affiche « Les Armées des Montagnes »", () => {
    expect(ALLIANCES.Nains.displayName).toBe("Les Armées des Montagnes");
  });

  it("porte la forme génitive accordée au nom affiché", () => {
    // Se désynchronise sans bruit à chaque renommage : « de la Confrérie… »
    // resterait grammaticalement valide mais nommerait l'ancienne alliance.
    expect(ALLIANCE_FORMS_FR["Nains"]).toBe("des Armées des Montagnes");
  });
});

describe("race Machines — rattachement", () => {
  it("appartient aux Armées des Montagnes", () => {
    expect(ALLIANCES.Nains.displayName).toBe("Les Armées des Montagnes");
    expect(ALLIANCES.Nains.races).toContain("Machines");
  });

  it("n'appartient à AUCUNE autre alliance", () => {
    const autres = Object.entries(ALLIANCES)
      .filter(([id, f]) => id !== "Nains" && f.races.includes("Machines"))
      .map(([id]) => id);
    expect(autres).toEqual([]);
  });

  it("est acceptée par la validation, seule ou avec son alliance", () => {
    expect(validateRace("Machines", "Nains")).toEqual({ ok: true, race: "Machines" });
    expect(validateRace("Machines", null)).toEqual({ ok: true, race: "Machines" });
  });

  it("est refusée sous une autre alliance", () => {
    expect(validateRace("Machines", "Elfes").ok).toBe(false);
  });
});

describe("race Machines — alliance (race libre)", () => {
  it("est déclarée race libre de l'alliance", () => {
    expect(ALLIANCES.Nains.freeRaces).toContain("Machines");
  });

  it("accède à Toutes les factions de l'alliance", () => {
    expect(getFactionNamesForRace("Nains", "Machines")).toEqual(getAllFactionNames("Nains"));
  });

  it("n'a pas de faction propre : elle n'apparaît dans aucun groupe `appliesTo`", () => {
    const cible = (ALLIANCES.Nains.factions ?? []).filter((g) => g.appliesTo === "Machines");
    expect(cible).toEqual([]);
  });
});

describe("race Machines — profil et rendu", () => {
  it("porte un profil de race dédié", () => {
    const p = ALLIANCES.Nains.raceProfiles?.["Machines"];
    expect(p).toBeDefined();
    // Plus offensive que les Golems (murs de l'alliance), plus solide qu'un Gnome.
    const golems = ALLIANCES.Nains.raceProfiles!["Golems"]!;
    expect(p!.statWeights!.atk!).toBeGreaterThan(golems.statWeights!.atk!);
    expect(p!.statWeights!.def!).toBeLessThan(golems.statWeights!.def!);
  });

  it("ne sollicite aucun mot-clé interdit de l'alliance", () => {
    const interdits = new Set(ALLIANCES.Nains.forbiddenKeywords ?? []);
    const proposes = Object.keys(ALLIANCES.Nains.raceProfiles!["Machines"]!.likelyKeywords ?? {});
    expect(proposes.filter((k) => interdits.has(k))).toEqual([]);
  });

  it("dispose de ses formes grammaticales françaises", () => {
    expect(RACE_FORMS_FR["Machines"]).toMatchObject({
      def: "la Machine", bare: "Machine", de: "de la Machine",
    });
  });
});

describe("race Kobolds — rattachement", () => {
  it("appartient aux Armées des Montagnes, et à elles seules", () => {
    expect(ALLIANCES.Nains.races).toContain("Kobolds");
    const autres = Object.entries(ALLIANCES)
      .filter(([id, f]) => id !== "Nains" && f.races.includes("Kobolds"))
      .map(([id]) => id);
    expect(autres).toEqual([]);
  });

  it("est acceptée par la validation, et refusée ailleurs", () => {
    expect(validateRace("Kobolds", "Nains")).toEqual({ ok: true, race: "Kobolds" });
    expect(validateRace("Kobolds", null)).toEqual({ ok: true, race: "Kobolds" });
    expect(validateRace("Kobolds", "Nains2").ok).toBe(false);
  });

  it("relève de sa faction dédiée, et d'elle seule", () => {
    expect(getFactionNamesForRace("Nains", "Kobolds")).toEqual(["Les Mille Tunnels"]);
  });
});

describe("race Kobolds — profil", () => {
  const kob = () => ALLIANCES.Nains.raceProfiles!["Kobolds"]!;

  it("est la race FRAGILE de l'alliance", () => {
    // L'alliance est bâtie sur la défense (def 1.40) : les Kobolds l'inversent.
    expect(kob().statWeights!.def!).toBeLessThan(ALLIANCES.Nains.statWeights!.def!);
    expect(kob().statWeights!.def!).toBeLessThan(ALLIANCES.Nains.raceProfiles!["Machines"]!.statWeights!.def!);
  });

  it("mise sur le nombre plutôt que sur le blindage", () => {
    const kws = Object.keys(kob().likelyKeywords ?? {});
    expect(kws).toContain("Rassemblement X");
    expect(kws).toContain("Solidarité X");
    expect(kws).not.toContain("Armure");
  });

  it("ne sollicite aucun mot-clé interdit de l'alliance", () => {
    const interdits = new Set(ALLIANCES.Nains.forbiddenKeywords ?? []);
    const proposes = Object.keys(kob().likelyKeywords ?? {});
    expect(proposes.filter((k) => interdits.has(k))).toEqual([]);
  });

  it("dispose de ses formes grammaticales françaises", () => {
    expect(RACE_FORMS_FR["Kobolds"]).toMatchObject({
      def: "le Kobold", bare: "Kobold", de: "du Kobold",
    });
  });
});

describe("structure des factions — une faction par race « peuple »", () => {
  it("expose exactement les quatre factions voulues", () => {
    expect(getAllFactionNames("Nains").sort()).toEqual([
      "La Forge Ardente",
      "Les Inventeurs du Sous-Monde",
      "Les Mille Tunnels",
      "Les Premiers Géants",
    ]);
  });

  it("ne conserve AUCUNE des deux factions supprimées", () => {
    const factions = getAllFactionNames("Nains");
    expect(factions).not.toContain("Les Gardiens de la Montagne");
    expect(factions).not.toContain("Les Sentinelles d'Airain");
  });

  it("donne à chaque race « peuple » sa faction unique", () => {
    expect(getFactionNamesForRace("Nains", "Nains")).toEqual(["La Forge Ardente"]);
    expect(getFactionNamesForRace("Nains", "Gnomes")).toEqual(["Les Inventeurs du Sous-Monde"]);
    expect(getFactionNamesForRace("Nains", "Kobolds")).toEqual(["Les Mille Tunnels"]);
    expect(getFactionNamesForRace("Nains", "Géants")).toEqual(["Les Premiers Géants"]);
  });

  it("ouvre toutes les factions aux deux races de constructs", () => {
    for (const race of ["Golems", "Machines"]) {
      expect(getFactionNamesForRace("Nains", race)).toEqual(getAllFactionNames("Nains"));
    }
  });

  it("dote les deux nouvelles factions d'un profil", () => {
    for (const faction of ["Les Mille Tunnels", "Les Premiers Géants"]) {
      expect(ALLIANCES.Nains.factionProfiles?.[faction]).toBeDefined();
    }
  });

  it("ne laisse aucun profil orphelin d'une faction supprimée", () => {
    const factions = new Set(getAllFactionNames("Nains"));
    const orphelins = Object.keys(ALLIANCES.Nains.factionProfiles ?? {}).filter((c) => !factions.has(c));
    expect(orphelins).toEqual([]);
  });
});

describe("race Géants — transfert depuis les Mercenaires", () => {
  it("appartient désormais aux Armées des Montagnes", () => {
    expect(ALLIANCES.Nains.races).toContain("Géants");
    expect(validateRace("Géants", "Nains").ok).toBe(true);
  });

  it("a bien QUITTÉ les Mercenaires", () => {
    expect(ALLIANCES.Mercenaires.races).not.toContain("Géants");
    expect(validateRace("Géants", "Mercenaires").ok).toBe(false);
    // Le profil de race a suivi : plus de résidu côté Mercenaires.
    expect(ALLIANCES.Mercenaires.raceProfiles?.["Géants"]).toBeUndefined();
  });

  it("a emporté son profil de race dans l'alliance d'accueil", () => {
    const p = ALLIANCES.Nains.raceProfiles?.["Géants"];
    expect(p).toBeDefined();
    const interdits = new Set(ALLIANCES.Nains.forbiddenKeywords ?? []);
    expect(Object.keys(p!.likelyKeywords ?? {}).filter((k) => interdits.has(k))).toEqual([]);
  });

  it("accepte le couple alliance/alliance correspondant", () => {
    expect(validateAllianceFaction("Nains", "Les Premiers Géants").ok).toBe(true);
  });
});

// ─── Mammouths : la SECONDE race de la faction des Géants ─────────────────────────
//
// Premier faction de l'alliance à héberger DEUX races. Ce qui est verrouillé ici,
// c'est qu'elles restent distinctes : même faction, mêmes mots-clés d'identité,
// mais des corps opposés — les Géants tiennent le terrain, les Mammouths le
// traversent. Deux races d'une même faction qui généreraient les mêmes stats
// n'auraient été qu'un habillage.
describe("race Mammouths — rattachement", () => {
  it("appartient aux Armées des Montagnes, et à elles seules", () => {
    expect(ALLIANCES.Nains.races).toContain("Mammouths");
    const autres = Object.entries(ALLIANCES)
      .filter(([id, f]) => id !== "Nains" && f.races.includes("Mammouths"))
      .map(([id]) => id);
    expect(autres).toEqual([]);
  });

  it("est acceptée par la validation, et refusée ailleurs", () => {
    expect(validateRace("Mammouths", "Nains")).toEqual({ ok: true, race: "Mammouths" });
    expect(validateRace("Mammouths", null)).toEqual({ ok: true, race: "Mammouths" });
    expect(validateRace("Mammouths", "Elfes").ok).toBe(false);
  });

  it("relève de la faction des Géants, et d'elle seule", () => {
    expect(getFactionNamesForRace("Nains", "Mammouths")).toEqual(["Les Premiers Géants"]);
  });

  it("n'est PAS une race libre : elle n'a rien à faire dans une forge naine", () => {
    expect(ALLIANCES.Nains.freeRaces ?? []).not.toContain("Mammouths");
    expect(getFactionNamesForRace("Nains", "Mammouths")).not.toEqual(getAllFactionNames("Nains"));
  });

  it("n'introduit AUCUNE faction supplémentaire malgré son entrée `appliesTo` jumelle", () => {
    // Deux groupes `factions` portent le même nom (un par race). `getAllFactionNames`
    // dédoublonne : le joueur ne doit jamais voir « Les Premiers Géants »
    // deux fois dans une liste déroulante.
    expect(getAllFactionNames("Nains")).toHaveLength(4);
    expect(validateAllianceFaction("Nains", "Les Premiers Géants").ok).toBe(true);
  });

  it("partage exactement la même faction que les Géants", () => {
    expect(getFactionNamesForRace("Nains", "Mammouths"))
      .toEqual(getFactionNamesForRace("Nains", "Géants"));
  });
});

describe("race Mammouths — profil « charge lourde »", () => {
  const mam = () => ALLIANCES.Nains.raceProfiles!["Mammouths"]!;
  const gea = () => ALLIANCES.Nains.raceProfiles!["Géants"]!;

  it("frappe plus fort et encaisse moins que les Géants", () => {
    expect(mam().statWeights!.atk!).toBeGreaterThan(gea().statWeights!.atk!);
    expect(mam().statWeights!.def!).toBeLessThan(gea().statWeights!.def!);
  });

  it("joue la percée là où les Géants jouent l'ancrage", () => {
    const kws = Object.keys(mam().likelyKeywords ?? {});
    expect(kws).toContain("Piétinement");
    expect(kws).toContain("Carnage X");
    // Ancré immobilise : c'est l'exact contraire d'une charge.
    expect(kws).not.toContain("Ancré");
    expect(kws).not.toContain("Provocation");
  });

  it("ne sollicite aucun mot-clé interdit de l'alliance", () => {
    const interdits = new Set(ALLIANCES.Nains.forbiddenKeywords ?? []);
    expect(Object.keys(mam().likelyKeywords ?? {}).filter((k) => interdits.has(k))).toEqual([]);
  });

  it("dispose de ses formes grammaticales françaises", () => {
    expect(RACE_FORMS_FR["Mammouths"]).toMatchObject({
      def: "le Mammouth", bare: "Mammouth", de: "du Mammouth",
    });
  });
});

describe("faction des Premiers Géants — il CÈDE ses stats à ses races", () => {
  // La cascade du générateur est `factionStatW ?? raceStatW ?? alliance` : un choix
  // d'objet ENTIER, pas champ par champ. Tant que cette faction déclarait des
  // `statWeights`, ses deux races recevaient le même gabarit et le profil des
  // Mammouths était mort-né — sans le moindre avertissement. L'omission est donc
  // load-bearing : la remettre reviendrait à annuler la race en silence.
  it("ne déclare AUCUN statWeights", () => {
    expect(ALLIANCES.Nains.factionProfiles?.["Les Premiers Géants"]?.statWeights).toBeUndefined();
  });

  it("garde en revanche son profil de mots-clés, commun aux deux races", () => {
    const kws = ALLIANCES.Nains.factionProfiles?.["Les Premiers Géants"]?.likelyKeywords ?? {};
    expect(Object.keys(kws).length).toBeGreaterThan(0);
    expect(kws["Provocation"]).toBeGreaterThan(0);
  });

  it("les factions qui cèdent leurs stats sont EXACTEMENT les cinq factions multi-races", () => {
    // Liste close, volontairement : y ajouter une faction sans lui donner des races
    // qui portent chacune leur gabarit revient à le renvoyer à l'ombrelle de
    // alliance. La Cour Écarlate a rejoint la liste le 2026-08-27, en passant de
    // une à cinq races ; Le Cénacle Nécromant le même jour, en passant de une à
    // quatre — et en DONNANT au passage un profil à Lich, qui n'en avait pas.
    // Le Voile Hurlant a suivi, en passant de deux à cinq : c'est le Dullahan,
    // seul corps solide d'une faction d'intangibles, qui a rendu le partage
    // impossible. Puis La Forêt d'Émeraude le 2026-08-29, pour le Faune — avec
    // cette particularité que le critère y était satisfait d'avance : les Fées
    // déclaraient DÉJÀ leur gabarit, jusque-là mort-né dans la faction.
    const sansStats: string[] = [];
    for (const [fid, f] of Object.entries(ALLIANCES)) {
      for (const [faction, prof] of Object.entries(f.factionProfiles ?? {})) {
        if (!prof.statWeights) sansStats.push(`${fid}/${faction}`);
      }
    }
    expect(sansStats.sort()).toEqual(
      [
        "Morts-Vivants/La Cour Écarlate",
        "Morts-Vivants/Le Cénacle Nécromant",
        "Morts-Vivants/Le Voile Hurlant",
        "Elfes/La Forêt d'Émeraude",
        "Nains/Les Premiers Géants",
      ].sort(),
    );
  });
});
