// Compléter une faction : le brief calculé depuis les cartes existantes, et le
// tirage qui en respecte les proportions.
import { describe, expect, it } from "vitest";
import { briefDeComplement, briefDeRemplissage, casesManquantes, CIBLE_COMMUNES, type CarteDuFaction } from "./completer-faction";
import { echanger, estMorte, reaffecter, signatureDe, tirerRemplissage, tiragesPermis } from "@/lib/card-forge/remplir-brouillons";
import { planBatch, seededRng } from "./brief-generator";
import { sanitizeBrief, signatureMecanique } from "./brief";

const carte = (p: Partial<CarteDuFaction>): CarteDuFaction => ({
  card_type: "creature", mana_cost: 1, rarity: "Commune", status: "playable", race: "Humains", gender: "homme",
  set_type: "base", capabilities: [{ abilityId: "raid", trigger: "automatic" }], ...p,
});
const base = { alliance: "EmpireDuMilieu", faction: "Les Hordes des Steppes", setId: 1 };

describe("cases manquantes", () => {
  it("compte les Communes du Set de Base, brouillons compris, et ignore le reste", () => {
    const cartes = [
      ...Array.from({ length: 7 }, () => carte({ mana_cost: 1 })),
      carte({ mana_cost: 2, status: "draft", capabilities: [] }),
      carte({ mana_cost: 2, set_type: "special" }),
      carte({ mana_cost: 2, rarity: "Rare" }),
      carte({ mana_cost: 2, status: "retired" }),
      ...Array.from({ length: 9 }, () => carte({ mana_cost: 3 })),
    ];
    const m = casesManquantes(cartes, "Unité");
    expect(m["1"]).toBeUndefined();
    expect(m["2"]).toBe(7);
    expect(m["3"]).toBeUndefined(); // un surplus ne compense rien
    expect(m["10"]).toBe(2);
    expect(Object.values(casesManquantes([], "Action")).reduce((s, v) => s + v, 0)).toBe(CIBLE_COMMUNES.Action.reduce((s, v) => s + v, 0));
  });

  it("faction complète : aucun brief", () => {
    const cartes = CIBLE_COMMUNES["Unité"].flatMap((n, i) => Array.from({ length: n }, () => carte({ mana_cost: i + 1 })));
    expect(briefDeComplement({ ...base, type: "Unité", cartes })).toBeNull();
  });
});

describe("brief de complément", () => {
  // 40 unités dotées : 30 Raid (dont 10 à la mort… non : Raid est passif), 10 Impact à l'entrée,
  // 8 avec un effet composé de dégâts en fin de tour, 4 payées en PV.
  const cartes: CarteDuFaction[] = [
    ...Array.from({ length: 30 }, (_, i) => carte({ mana_cost: 1 + (i % 3), race: i < 24 ? "Humains" : "Esprits", gender: i < 24 ? "homme" : "neutre", life_cost: i < 4 ? 2 : 0 })),
    ...Array.from({ length: 10 }, (_, i) => carte({
      mana_cost: 3, capabilities: [
        { abilityId: "impact", trigger: "on_death" },
        ...(i < 8 ? [{ abilityId: "_composed", trigger: "on_end_of_turn", composed: { content: "deal_damage" } }] : []),
      ],
    })),
  ];
  const r = briefDeComplement({ ...base, type: "Unité", cartes })!;

  it("reprend la moitié des capacités de la faction, dans ses proportions", () => {
    expect(r.resume.modeleCapacites).toBe(true);
    const pct = Object.fromEntries(r.brief.abilities.map((a) => [a.id, a.pct]));
    expect(pct.raid).toBeCloseTo(37.5); // 30 sur 40 capacités nommées, × 50 %
    expect(pct.impact).toBeCloseTo(12.5);
    expect(r.brief.abilities.reduce((s, a) => s + a.pct, 0)).toBeCloseTo(50);
  });

  it("reprend races, déclencheurs, coûts additionnels et effets composés de la faction", () => {
    const m = r.brief.modele!;
    expect(Object.keys(m.races!).sort()).toEqual(["Esprits", "Humains"]);
    expect(m.triggers).toEqual({ death: 10 });
    expect(m.costs!.life).toBeCloseTo(0.1);
    expect(m.composed!.part).toBeCloseTo(0.2);
    expect(m.composed!.contenus).toEqual({ deal_damage: 8 });
    expect(m.genres!.Humains).toEqual({ M: 70, F: 30, O: 0 });
    expect(m.genres!.Esprits.O).toBe(100); // race jouée « neutre » dans la faction
  });

  it("le modèle survit à l'assainissement du brief", () => {
    expect(sanitizeBrief(JSON.parse(JSON.stringify(r.brief))).brief.modele).toEqual(r.brief.modele);
  });

  it("le lot tiré comble exactement les cases et suit les proportions", () => {
    const plan = planBatch(r.brief, seededRng(7));
    expect(plan.cards.length).toBe(r.resume.aCreer);
    const parCout: Record<string, number> = {};
    for (const c of plan.cards) parCout[c.mana] = (parCout[c.mana] ?? 0) + 1;
    expect(parCout).toEqual(Object.fromEntries(Object.entries(r.brief.manaCurve).map(([k, v]) => [Number(k), v])));
    expect(plan.cards.every((c) => c.type === "Unité" && c.rarity === "Commune" && c.faction === base.faction)).toBe(true);
    // Races : 34 Humains pour 6 Esprits ⇒ 85 % / 15 % des unités du lot.
    const esprits = plan.cards.filter((c) => c.race === "Esprits");
    expect(esprits.length).toBe(Math.round(plan.cards.length * 0.15));
    expect(esprits.every((c) => c.gender === "neutre")).toBe(true);
    const humains = plan.cards.filter((c) => c.race === "Humains");
    expect(humains.filter((c) => c.gender === "femme").length).toBe(Math.round(humains.length * 0.3));
    // Effets composés : 20 % des cartes, contenu de la faction.
    const composees = plan.cards.filter((c) => c.composes.length);
    expect(composees.length).toBe(Math.round(plan.cards.length * 0.2));
    expect(composees.every((c) => c.composes[0].composed?.content === "deal_damage" && c.composes[0].trigger === "on_end_of_turn")).toBe(true);
    // Coût additionnel : 10 % des cartes, en PV.
    expect(plan.cards.filter((c) => c.cost?.kind === "life").length).toBe(Math.round(plan.cards.length * 0.1));
    expect(plan.cards.some((c) => c.cost && c.cost.kind !== "life")).toBe(false);
    // Une Impact du lot ne part qu'à la mort, seul déclencheur de la faction.
    for (const c of plan.cards) if (c.abilities.includes("impact")) expect(c.modes["Impact X"]).toBe("death");
  });

  it("anti-doublon : jamais deux cartes de même coût aux mêmes capacités, ni une copie de la faction", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const plan = planBatch(r.brief, seededRng(seed));
      const sigs = plan.cards.map((c) => signatureMecanique(c.type, c.mana, c.abilities, c.composes.map((k) => ({ content: k.composed?.content, trigger: k.trigger }))));
      expect(new Set(sigs).size).toBe(sigs.length);
      expect(sigs.filter((x) => r.brief.modele!.signatures!.includes(x))).toEqual([]);
      expect(plan.warnings.filter((w) => w.startsWith("Doublons"))).toEqual([]);
    }
  });

  it("faction féminine : la race reste féminine", () => {
    const guerrieres = cartes.map((c) => ({ ...c, gender: c.race === "Humains" ? "femme" : c.gender }));
    expect(briefDeComplement({ ...base, type: "Unité", cartes: guerrieres })!.brief.modele!.genres!.Humains).toEqual({ M: 0, F: 100, O: 0 });
  });

  it("faction peu dotée : pas de modèle de capacités, le profil de la forge décide", () => {
    const peu = [...cartes.slice(0, 5), ...Array.from({ length: 20 }, () => carte({ status: "draft", capabilities: [] }))];
    const b = briefDeComplement({ ...base, type: "Unité", cartes: peu })!;
    expect(b.resume.modeleCapacites).toBe(false);
    expect(b.brief.abilities).toEqual([]);
    expect(b.brief.modele?.composed).toBeUndefined();
    expect(b.brief.modele?.races).toBeDefined(); // les races, elles, se lisent sur les brouillons
  });
});

describe("remplir les brouillons vides", () => {
  const dotees: CarteDuFaction[] = [
    ...Array.from({ length: 30 }, (_, i) => carte({ id: 100 + i, mana_cost: 1 + (i % 3) })),
    ...Array.from({ length: 10 }, (_, i) => carte({ id: 200 + i, mana_cost: 3, capabilities: [{ abilityId: "impact", trigger: "on_death" }] })),
  ];
  // 12 brouillons vides, deux races, donnés dans le désordre ; une Rare vide et un brouillon doté n'en sont pas.
  const vides = Array.from({ length: 12 }, (_, i) => carte({ id: 500 - i, status: "draft", capabilities: [], mana_cost: 2 + (i % 4), race: i % 3 ? "Humains" : "Esprits", gender: null }));
  const cartes = [...dotees, ...vides, carte({ id: 900, status: "draft", capabilities: [], rarity: "Rare" }), carte({ id: 901, status: "draft" })];
  const r = briefDeRemplissage({ ...base, type: "Unité", cartes })!;

  it("une carte du lot par brouillon vide, à son coût et à sa race", () => {
    expect(r.vides.map((v) => v.id).sort()).toEqual(vides.map((v) => v.id).sort());
    expect(r.brief.count).toBe(12);
    for (const seed of [1, 2, 3]) {
      const { plan, cartes: lot } = tirerRemplissage(r.brief, seed);
      expect(plan.cards).toHaveLength(12);
      lot.forEach((b, i) => {
        expect([b.plan.type, b.plan.mana, b.plan.race]).toEqual(["Unité", r.vides[i].mana_cost, r.vides[i].race]);
        expect(estMorte(b)).toBe(false);
      });
      const sigs = lot.map(signatureDe);
      expect(new Set(sigs).size).toBe(sigs.length);
      expect(sigs.filter((x) => r.brief.modele!.signatures!.includes(x))).toEqual([]);
    }
  });

  it("le modèle survit à l'assainissement du brief", () => {
    expect(sanitizeBrief(r.brief).brief.modele?.emplacements).toEqual(r.brief.modele!.emplacements);
  });

  it("aucun brouillon vide : pas de brief", () => {
    expect(briefDeRemplissage({ ...base, type: "Action", cartes })).toBeNull();
  });

  it("réaffectation : une permutation à coût égal passe, coût et race restent ceux du brouillon", () => {
    const { cartes: lot } = tirerRemplissage(r.brief, 1);
    const i = lot.findIndex((_, k) => tiragesPermis(lot, k).length > 1);
    const j = tiragesPermis(lot, i).find((k) => k !== i)!;
    expect(lot[j].plan.mana).toBe(lot[i].plan.mana);
    const res = reaffecter(lot, { [i]: j, [j]: i }, r.brief.modele!.signatures!);
    res.cartes.forEach((b, k) => expect([b.plan.mana, b.plan.race]).toEqual([lot[k].plan.mana, lot[k].plan.race]));
    if (!res.refuses.length) expect(res.cartes[i].plan.abilities).toEqual(lot[j].plan.abilities);
    const sigs = res.cartes.map(signatureDe);
    expect(new Set(sigs).size).toBe(sigs.length);
  });

  it("réaffectation invalide (coûts différents, tirage pris deux fois) : rien ne bouge", () => {
    const { cartes: lot } = tirerRemplissage(r.brief, 1);
    const autre = lot.findIndex((b) => b.plan.mana !== lot[0].plan.mana);
    expect(reaffecter(lot, { 0: autre }, []).cartes).toEqual(lot);
  });

  it("échange inconnu : ignoré", () => {
    const { cartes: lot } = tirerRemplissage(r.brief, 1);
    const res = echanger(lot, { 0: { de: "inconnue", vers: "vol" } }, []);
    expect(res.faits).toEqual([]);
    expect(res.cartes).toEqual(lot);
  });
});
