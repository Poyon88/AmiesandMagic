// Le mot (langue, pseudo), la lecture de la sortie de l'IA, la récompense.
import { describe, expect, it } from "vitest";
import { lireInterpretation, SCHEMA_SELECTION } from "../ia";
import { assainirMot, motPourJoueur, pseudoAbime } from "../message";
import { assainirRecompense, libelleRecompense, recompenseVide } from "../recompenses";
import { CRITERES, PLAFONDS } from "../types";

describe("le mot", () => {
  const mot = { fr: "Merci {pseudo} !", en: "Thank you {pseudo}!", de: "Danke {pseudo}!" };
  it("se lit dans la langue du joueur, sinon en anglais, sinon en français", () => {
    expect(motPourJoueur(mot, "de", "Alba")).toBe("Danke Alba!");
    expect(motPourJoueur(mot, "ja", "Alba")).toBe("Thank you Alba!");
    expect(motPourJoueur({ fr: "Merci {pseudo} !" }, "ja", "Alba")).toBe("Merci Alba !");
    expect(motPourJoueur({}, "fr", "Alba")).toBe("");
  });
  it("remplace chaque {pseudo}, et le pseudo n'est pas réinterprété", () => {
    expect(motPourJoueur({ fr: "{pseudo}, oui {pseudo}" }, "fr", "$&{pseudo}")).toBe("$&{pseudo}, oui $&{pseudo}");
  });
  it("ne garde que les langues du jeu, bornées en longueur", () => {
    const m = assainirMot({ fr: " Bonjour ", xx: "pirate", en: 12, de: "x".repeat(5000) });
    expect(Object.keys(m).sort()).toEqual(["de", "fr"]);
    expect(m.fr).toBe("Bonjour");
    expect(m.de).toHaveLength(1200);
  });
  it("repère une traduction qui a perdu ou doublé {pseudo}", () => {
    expect(pseudoAbime({ fr: "Merci {pseudo}", en: "Thanks {pseudo}", de: "Danke", it: "{pseudo} {pseudo}" }).sort()).toEqual(["de", "it"]);
    expect(pseudoAbime({ fr: "Merci", en: "Thanks" })).toEqual([]);
  });
});

describe("lecture de la sortie de l'IA", () => {
  const cond = (c: Record<string, unknown>) =>
    ({ critere: "matchs_joues", periode: "semaine_en_cours", jours: 0, debut: "", fin: "", min: -1, max: -1, valeur: "", inverse: false, ...c });

  it("le schéma propose exactement le catalogue", () => {
    expect(SCHEMA_SELECTION.properties.conditions.items.properties.critere.enum).toEqual([...CRITERES]);
  });
  it("-1 et \"\" veulent dire « sans objet »", () => {
    const r = lireInterpretation({ comprise: true, hors_catalogue: "", explication: "Ceux qui ont joué.", mode: "tous", conditions: [cond({ min: 2 })] });
    expect(r).toMatchObject({ comprise: true, explication: "Ceux qui ont joué.", mode: "tous" });
    expect(r.conditions).toEqual([{ critere: "matchs_joues", periode: { type: "semaine_en_cours" }, min: 2, max: null, valeur: null, inverse: false }]);
  });
  it("une demande hors catalogue ne rend aucune condition", () => {
    const r = lireInterpretation({ comprise: false, hors_catalogue: "Le pays n'est pas enregistré.", explication: "", mode: "tous", conditions: [cond({})] });
    expect(r).toMatchObject({ comprise: false, horsCatalogue: "Le pays n'est pas enregistré.", conditions: [] });
  });
  it("une seule condition illisible invalide toute la demande, plutôt que d'élargir le groupe", () => {
    const r = lireInterpretation({ comprise: true, hors_catalogue: "", explication: "x", mode: "tous",
      conditions: [cond({}), cond({ critere: "alliance_depart", valeur: "Atlantes" })] });
    expect(r.comprise).toBe(false);
    expect(r.conditions).toEqual([]);
    expect(r.horsCatalogue).not.toBe("");
  });
  it("« comprise » sans condition, ou une réponse vide, n'est pas comprise", () => {
    expect(lireInterpretation({ comprise: true, conditions: [] }).comprise).toBe(false);
    expect(lireInterpretation(null).comprise).toBe(false);
  });
});

describe("la récompense", () => {
  it("borne les montants et refuse les négatifs", () => {
    expect(assainirRecompense({ gold: 9e9, essence: -5, tickets: 2.9 })).toEqual({ gold: PLAFONDS.gold, essence: 0, tickets: 2, items: [] });
    expect(assainirRecompense({ gold: "100" }).gold).toBe(0);
  });
  it("dédoublonne les objets, ignore les natures inconnues, et une carte n'a pas de mode", () => {
    const r = assainirRecompense({ items: [
      { kind: "hero", id: 3, mode: "print" }, { kind: "hero", id: 3, mode: "extra" },
      { kind: "card", id: 7, mode: "print" }, { kind: "wallet", id: 1 }, { kind: "board", id: -2 }, { kind: "board", id: 4 },
    ] });
    expect(r.items).toEqual([{ kind: "hero", id: 3, mode: "print" }, { kind: "card", id: 7, mode: "extra" }, { kind: "board", id: 4, mode: "extra" }]);
  });
  it("vide ou non, et sa lecture en une ligne", () => {
    expect(recompenseVide(assainirRecompense({}))).toBe(true);
    const r = assainirRecompense({ gold: 50, tickets: 1, items: [{ kind: "hero", id: 3 }] });
    expect(recompenseVide(r)).toBe(false);
    expect(libelleRecompense(r, new Map([["hero:3", "Lioraë"]]))).toBe("50 or + 1 ticket + héros « Lioraë »");
  });
});
