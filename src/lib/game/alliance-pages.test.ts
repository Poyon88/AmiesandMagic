// Les pages de ALLIANCE : adresses, factions présentés, et accès public.
//
// Trois choses que rien d'autre ne tient :
//   1. le slug d'une alliance doit rester STABLE et unique — c'est une URL
//      publique, partagée et indexée ;
//   2. le portrait d'une faction est dérivé du moteur, donc il doit rester en
//      phase avec ce que le générateur produit vraiment ;
//   3. la route doit être publique, sinon le premier clic depuis la vitrine
//      renvoie vers /login — la boucle déjà vécue avec /landing.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ALLIANCES } from "@/lib/card-engine/constants";
import { allianceSlug, allianceFromSlug, showcaseAllianceSlugs } from "./alliance-slug";
import { factionsOfAlliance } from "./faction-profile";

const PRESENTEES = Object.entries(ALLIANCES)
  .filter(([, d]) => d.alignment !== "spéciale")
  .map(([id]) => id);

describe("Adresses", () => {
  it("sont celles attendues, mot pour mot", () => {
    // Figées EXPRÈS : ces URL seront partagées et indexées. Les changer devra
    // être un choix, pas un effet de bord d'un renommage d'id.
    expect(Object.keys(ALLIANCES).map(allianceSlug)).toEqual([
      "elfes", "nains", "empire-du-milieu", "royaumes-du-soleil", "humains",
      "hommes-betes", "elementaires", "mercenaires", "universel", "morts-vivants", "legions-dechues",
    ]);
    // « legions-dechues » remplace « elfes-noirs » depuis le 2026-12-28 (choix de
    // Fab, avec l'id de l'alliance) ; l'ancienne adresse redirige (next.config.ts).
  });

  it("sont uniques — deux alliances ne peuvent pas partager une page", () => {
    const slugs = Object.keys(ALLIANCES).map(allianceSlug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("font l'aller-retour", () => {
    for (const id of Object.keys(ALLIANCES)) {
      expect(allianceFromSlug(allianceSlug(id))).toBe(id);
    }
  });

  it("n'ont ni accent, ni majuscule, ni espace", () => {
    for (const id of Object.keys(ALLIANCES)) expect(allianceSlug(id)).toMatch(/^[a-z0-9-]+$/);
  });

  it("ne proposent PAS Mercenaires — un vivier, pas une armée", () => {
    expect(showcaseAllianceSlugs()).not.toContain("mercenaires");
    expect(showcaseAllianceSlugs()).toHaveLength(PRESENTEES.length);
  });
});

describe("Portrait de faction", () => {
  it.each(PRESENTEES)("%s déclare des factions", (id) => {
    expect(factionsOfAlliance(id).length).toBeGreaterThan(0);
  });

  it("rend UN bloc par faction, même déclaré pour plusieurs races", () => {
    // La Combe Verte est déclarée pour les Hobbits ET les Hommes-Arbres. Deux
    // sections identiques sur la page seraient une régression visible.
    const combe = factionsOfAlliance("Elfes").filter((c) => c.nom === "La Combe Verte");
    expect(combe).toHaveLength(1);
    expect(combe[0].races).toEqual(["Hobbits", "Hommes-Arbres"]);
  });

  it("donne toute l'alliance à une faction transversale", () => {
    // Le Pacte des Griffes est le dernier groupe `appliesTo: "all"` du jeu : les
    // Royaumes Libres ont scindé le leur le 2026-09-20, à l'arrivée des Pégases
    // et des Sphinx (cf. races-guerrieres-du-vent.test.ts).
    const pacte = factionsOfAlliance("Hommes-Bêtes").find((c) => c.nom === "Le Pacte des Griffes")!;
    expect(pacte.races).toEqual(ALLIANCES["Hommes-Bêtes"].races);
  });

  it("une faction des Royaumes Libres ne rend que les races qui s'y rattachent", () => {
    const nord = factionsOfAlliance("Humains").find((c) => c.nom === "Le Royaume du Nord")!;
    expect(nord.races).toEqual(["Humains", "Griffons", "Faucons", "Yétis"]);
    const vent = factionsOfAlliance("Humains").find((c) => c.nom === "Les Guerrières du Vent")!;
    expect(vent.races).toEqual(["Humains", "Griffons", "Faucons", "Pégases", "Sphinx"]);
  });

  it("ne rend QUE le rattachement — plus aucun jugement de jeu", () => {
    // Le penchant offensif/défensif se lisait ici, dans `statWeights`. Il se
    // mesure désormais sur les cartes : jusqu'à 11,6 points d'écart avec
    // l'intention déclarée, et toujours dans le même sens.
    for (const id of PRESENTEES)
      for (const c of factionsOfAlliance(id)) {
        expect(Object.keys(c).sort()).toEqual(["nom", "races"]);
      }
  });

  it("rend un tableau vide pour une alliance inconnue, sans jeter", () => {
    expect(factionsOfAlliance("Gnomes de l'espace")).toEqual([]);
  });
});

describe("Descriptifs des capacités emblématiques", () => {
  const LOCALES = ["fr", "en", "es", "de", "it", "pt", "ja", "zh"];
  const catalogue = (loc: string) =>
    JSON.parse(fs.readFileSync(path.join(process.cwd(), `messages/${loc}.json`), "utf8"));

  // Le classement se fait sur les cartes : N'IMPORTE QUELLE capacité peut y
  // apparaître. Le catalogue doit donc être complet des deux côtés, pas
  // seulement sur une liste choisie d'avance.
  it.each(LOCALES)("%s nomme ET décrit chaque capacité de créature", (loc) => {
    const kw = catalogue(loc).vocab.keywords;
    const attendu = Object.keys(catalogue("fr").vocab.keywords);
    expect(attendu.length).toBeGreaterThan(40);
    for (const id of attendu) {
      expect(kw[id]?.label?.trim(), `${loc} / ${id} — libellé`).toBeTruthy();
      expect(kw[id]?.desc?.trim(), `${loc} / ${id} — descriptif`).toBeTruthy();
    }
  });

  it.each(LOCALES)("%s en fait autant pour les capacités de sort", (loc) => {
    // Un quart des cartes de faction sont des sorts : leurs capacités entrent dans
    // le classement et ont leur PROPRE espace de traduction.
    const sk = catalogue(loc).vocab.spell_keywords;
    for (const id of Object.keys(catalogue("fr").vocab.spell_keywords)) {
      expect(sk[id]?.label?.trim(), `${loc} / ${id} — libellé`).toBeTruthy();
      expect(sk[id]?.desc?.trim(), `${loc} / ${id} — descriptif`).toBeTruthy();
    }
  });

  it("le nom porte la couleur de son déclencheur, et le mot qui va avec", () => {
    // Même convention qu'au dos des cartes. La signature en a besoin autant :
    // « Renforcement » à l'attaque et « Renforcement » à l'entrée ne racontent
    // pas la même chose, et seule la couleur + le mot le disent.
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/components/alliances/AllianceFactionsPage.tsx"), "utf8");
    expect(src).toContain('couleur: d?.color ?? "#fff"');
    // Une ÉGALITÉ n'affirme rien : pas de mot du tout, surtout pas « Permanent ».
    expect(src).toContain('e.dominant === null ? null : vocab.triggerBadge(modeDe(e))');
  });

  it("le MOT du déclencheur n'apparaît qu'au survol, pas dans la liste", () => {
    // La liste doit rester parcourable d'un coup d'œil : six noms suivis de
    // « (Permanent) » la noient. La couleur y suffit ; le mot attend l'encart.
    //
    // Les deux vivent maintenant sur la même entrée : `libelle` est ce que la
    // liste peint, `titre` ce que l'encart affiche.
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/components/alliances/AllianceFactionsPage.tsx"), "utf8");
    expect(src).toContain("libelle: nomCap(e),");
    expect(src).toContain("titre: d ? `${nomCap(e)} (${d.label})` : nomCap(e),");
    // Et la liste elle-même ne peint QUE le libellé.
    const liste = src.slice(src.indexOf("{e.icone}"), src.indexOf("×{e.compte}"));
    expect(liste).not.toContain("titre");
  });

  it("l'encart lit les DEUX registres", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/components/alliances/AllianceFactionsPage.tsx"), "utf8");
    expect(src).toContain("vocab.vocab?.spell_keywords?.[e.id]?.desc");
    expect(src).toContain("vocab.vocab?.keywords?.[e.id]?.desc");
    // En portail : les blocs de portrait vivent dans une grille, un survol en
    // bord de colonne se ferait rogner.
    expect(src).toContain("createPortal");
    // Clavier et tactile, pas seulement la souris.
    expect(src).toContain("onFocus=");
    expect(src).toContain("onClick=");
  });
});

describe("Profil de jeu", () => {
  const VUE__ = fs.readFileSync(
    path.join(process.cwd(), "src/components/alliances/AllianceFactionsPage.tsx"), "utf8");
  const PAGE__ = fs.readFileSync(
    path.join(process.cwd(), "src/app/alliances/[slug]/page.tsx"), "utf8");

  it("se mesure sur les cartes, pas sur les statWeights déclarés", () => {
    expect(PAGE__).toContain("statProfileFromCards(aCompter.get(profil.nom) ?? [])");
    // Les statistiques doivent être ramenées de la base, sinon le profil est
    // toujours nul et la section disparaît partout en silence.
    expect(PAGE__).toContain("card_type, attack, health");
  });

  it("la barre est DILATÉE mais le pourcentage exact est écrit", () => {
    // C'est le chiffre qui empêche la barre d'exagérer l'écart qu'elle rend
    // lisible : sans lui, une barre à 15 % face à une à 69 % ferait croire à
    // un gouffre entre 39,6 % et 55,8 %.
    expect(VUE__).toContain("jaugeDilatee(part)");
    expect(VUE__).toContain("{Math.round(part * 100)}");
  });

  it("la section disparaît quand la faction a trop peu de créatures", () => {
    expect(VUE__).toContain("{section.stats && (");
  });
});

describe("Coûts additionnels", () => {
  const LOC = ["fr", "en", "es", "de", "it", "pt", "ja", "zh"];
  const VUE = fs.readFileSync(
    path.join(process.cwd(), "src/components/alliances/AllianceFactionsPage.tsx"), "utf8");
  const PAGE_ = fs.readFileSync(
    path.join(process.cwd(), "src/app/alliances/[slug]/page.tsx"), "utf8");

  it("se comptent sur le pool COMMUN, pas sur toutes les raretés", () => {
    // La signature décrit la faction et lit donc toutes ses cartes ; les coûts,
    // eux, portent sur ce que le joueur reçoit — les communes que la page
    // montre. Les lire ailleurs promettrait autre chose que ce qui est affiché.
    expect(PAGE_).toContain("additionalCostsFromCards(parFaction.get(profil.nom) ?? [])");
  });

  it("la section disparaît quand la faction n'en a pas l'habitude", () => {
    // Sans cette garde, chaque faction afficherait une rubrique vide.
    expect(VUE).toContain("{section.couts.length > 0 && (");
  });

  it.each(LOC)("%s nomme la section et les quatre coûts", (loc) => {
    const p = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), `messages/${loc}.json`), "utf8"),
    ).alliances_page;
    expect(p.costs?.trim(), `${loc} / costs`).toBeTruthy();
    for (const k of ["cost_life", "cost_discard", "cost_sacrifice", "cost_exile"]) {
      expect(p[k]?.trim(), `${loc} / ${k}`).toBeTruthy();
      // Et son descriptif, affiché au survol — le titre de section n'en a pas.
      expect(p[`${k}_desc`]?.trim(), `${loc} / ${k}_desc`).toBeTruthy();
    }
  });
});

describe("L'ancrage des encarts est PARTAGÉ", () => {
  const VUE_ = fs.readFileSync(
    path.join(process.cwd(), "src/components/alliances/AllianceFactionsPage.tsx"), "utf8");
  const HOOK = fs.readFileSync(
    path.join(process.cwd(), "src/components/alliances/useEncartSurvol.ts"), "utf8");

  it("capacités et coûts passent par la même liste", () => {
    expect(VUE_.match(/<ListeSurvolable/g)).toHaveLength(2);
  });

  it("la MÉCANIQUE de placement n'existe qu'en un exemplaire", () => {
    // Ce qui se partage, c'est la bascule au-dessus/en dessous, le recadrage
    // horizontal et le portail — pas le contenu : une pastille de capacité et
    // une fiche de héros n'ont ni la même forme ni les mêmes champs. Les forcer
    // dans un composant unique aurait demandé une poignée de champs optionnels
    // servant chacun un seul appelant.
    expect(HOOK).toContain("dessous");
    expect(HOOK).toContain("Math.min(Math.max(");
    // Aucun encart ne recalcule son ancrage dans son coin.
    expect(VUE_).not.toContain("overlayRect(");
    expect(VUE_.match(/encart\.stylePosition\(/g)!.length).toBeGreaterThanOrEqual(2);
  });

  it("chaque encart reste un portail — la grille rognerait sinon", () => {
    expect(VUE_.match(/createPortal\(/g)).toHaveLength(2);
    expect(VUE_.match(/role="tooltip"/g)).toHaveLength(2);
  });
});

describe("Le visage d'une faction", () => {
  const VUE__ = fs.readFileSync(
    path.join(process.cwd(), "src/components/alliances/AllianceFactionsPage.tsx"), "utf8");
  const PAGE___ = fs.readFileSync(
    path.join(process.cwd(), "src/app/alliances/[slug]/page.tsx"), "utf8");

  it("préfère le héros DÉSIGNÉ, puis se rabat", () => {
    // Cinq factions seulement ont la case cochée : sans repli, la vignette
    // manquerait partout ailleurs.
    expect(PAGE___).toContain("is_default_faction");
    expect(PAGE___).toContain("for (const prefere of [true, false])");
  });

  it("ramène de quoi peindre le pouvoir, illustration comprise", () => {
    for (const c of ["power_name", "power_cost", "power_description", "power_image_url"]) {
      expect(PAGE___, c).toContain(c);
    }
  });

  it("ordonne les héros — plusieurs peuvent partager une faction", () => {
    // Sans tri, celui qui s'affiche dépend de l'ordre que rend la base, et la
    // page changerait de visage sans qu'on y touche.
    const bloc = PAGE___.slice(PAGE___.indexOf('.from("heroes")'));
    expect(bloc.slice(0, 700)).toContain('.order("name")');
  });

  it("montre l'illustration du pouvoir EN ENTIER", () => {
    // `cover` sur une hauteur fixe la rognait haut et bas. Elle est là pour
    // être vue : c'est celle que le jeu peint à l'activation.
    const bloc = VUE__.slice(VUE__.indexOf("hero.power_image_url && ("));
    expect(bloc.slice(0, 400)).toContain('height: "auto"');
    expect(bloc.slice(0, 400)).not.toContain("objectFit");
  });

  it("annonce la limite d'activations quand il y en a une", () => {
    // « une fois par partie » n'est pas « à volonté » : sans ce nombre, la
    // fiche laisse croire au second.
    expect(VUE__).toContain("power_usage_limit");
    // Libellé REPRIS du jeu, pour que le joueur lise la même phrase ici et en
    // partie — et qu'il n'y ait pas deux textes à tenir à jour.
    expect(VUE__).toContain('tJeu("power_usage_limit"');
    const PAGE = fs.readFileSync(
      path.join(process.cwd(), "src/app/alliances/[slug]/page.tsx"), "utf8");
    expect(PAGE).toContain("power_usage_limit");
  });

  it("localise le nom et le pouvoir", () => {
    // Le contenu des héros est traduit par `useHeroText`, pas affiché brut.
    expect(VUE__).toContain("useHeroText()");
    expect(VUE__).toContain("heroName(hero)");
  });

  it("n'affiche rien quand aucun héros ne représente la faction", () => {
    expect(VUE__).toContain("{section.hero && <PortraitHero");
  });
});

describe("Les communes SANS faction", () => {
  const LOCALES_ = ["fr", "en", "es", "de", "it", "pt", "ja", "zh"];
  const PAGE = fs.readFileSync(
    path.join(process.cwd(), "src/app/alliances/[slug]/page.tsx"), "utf8");
  const VUE = fs.readFileSync(
    path.join(process.cwd(), "src/components/alliances/AllianceFactionsPage.tsx"), "utf8");

  it("sont bien récupérées — la requête d'AFFICHAGE ne les écarte plus", () => {
    // Elles représentent 23 à 40 communes par alliance : les filtrer revenait à
    // cacher un tiers à la moitié du commun.
    //
    // On ne vise que la requête d'affichage : celle du COMPTAGE, elle, écarte
    // légitimement les cartes sans faction — on y classe les capacités par faction.
    // Ancré sur la SECONDE lecture de `cards`, pas sur le texte de son
    // `select` : celui-ci change à chaque colonne ajoutée, et le test cassait
    // alors pour une raison sans rapport avec ce qu'il vérifie.
    const debutComptage = PAGE.indexOf('.from("cards")', PAGE.indexOf('.from("cards")') + 1);
    expect(debutComptage).toBeGreaterThan(-1);
    const affichage = PAGE.slice(PAGE.indexOf(".select(COLONNES_CARTE)"), debutComptage);
    expect(affichage).not.toContain('.not("faction", "is", null)');
    expect(PAGE).toContain("const sansFaction: Card[] = []");
  });

  it("ne sont pas mêlées aux factions", () => {
    expect(VUE).toContain("sansFaction: Card[]");
    expect(VUE).toContain("<SansFactionSection");
  });

  it("comptent dans le total annoncé en tête de page", () => {
    expect(VUE).toContain("+ sansFaction.length");
  });

  it.each(LOCALES_)("%s annonce la règle qui les rend universelles", (loc) => {
    const p = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), `messages/${loc}.json`), "utf8"),
    ).alliances_page;
    expect(p.no_faction_title?.trim(), `${loc} — titre`).toBeTruthy();
    expect(p.no_faction_desc?.trim(), `${loc} — explication`).toBeTruthy();
  });

  it("la règle annoncée est bien celle du constructeur de deck", () => {
    // La page promet qu'une carte sans faction entre dans n'importe quel deck.
    // C'est vrai parce que la limite d'une faction est gardée par `card.faction &&` :
    // une carte sans faction n'y entre jamais. Si cette garde changeait, la page
    // mentirait — d'où ce test au contact du vrai code.
    const builder = fs.readFileSync(
      path.join(process.cwd(), "src/components/deck/DeckBuilder.tsx"), "utf8");
    const regle = builder.split("\n").find((l) => l.includes("one_faction_only"))!;
    expect(regle).toContain("card.faction &&");
  });
});

describe("Accès", () => {
  const PROXY = fs.readFileSync(path.join(process.cwd(), "src/proxy.ts"), "utf8");

  it("/alliances est public — sinon le clic depuis la vitrine rebondit", () => {
    const ligne = PROXY.match(/const PUBLIC_PATH_PREFIXES = .*/)![0];
    expect(ligne).toContain('"/alliances"');
    expect(ligne).toContain('"/landing"');
  });

  it("le pied de page ramène à la GRILLE des alliances, pas en haut", () => {
    const vue = fs.readFileSync(
      path.join(process.cwd(), "src/components/alliances/AllianceFactionsPage.tsx"), "utf8");
    const landing = fs.readFileSync(
      path.join(process.cwd(), "src/components/landing/LandingPage.tsx"), "utf8");
    expect(vue).toContain('href="/landing#alliances"');
    // Sans cette ancre, le lien retomberait silencieusement en haut de
    // l'accueil : le visiteur devrait re-parcourir toute la page.
    expect(landing).toContain('id="alliances"');
  });

  it.each(["fr", "en", "es", "de", "it", "pt", "ja", "zh"])(
    "%s nomme le bouton vers les autres alliances",
    (loc) => {
      const p = JSON.parse(
        fs.readFileSync(path.join(process.cwd(), `messages/${loc}.json`), "utf8"),
      ).alliances_page;
      expect(p.other_alliances?.trim(), `${loc}`).toBeTruthy();
    },
  );

  it("la vitrine pointe vers ces pages", () => {
    const landing = fs.readFileSync(
      path.join(process.cwd(), "src/components/landing/LandingPage.tsx"), "utf8");
    expect(landing).toContain("href={`/alliances/${allianceSlug(allianceId)}`}");
  });

  it("la page n'expose que des cartes obtenables", () => {
    // Une commune écartée des tirages ne s'obtient pas : l'afficher sur la page
    // qui promet « tout le commun de l'alliance » serait mentir.
    const page = fs.readFileSync(
      path.join(process.cwd(), "src/app/alliances/[slug]/page.tsx"), "utf8");
    expect(page).toContain('.eq("discoverable", true)');
    expect(page).toContain('.eq("rarity", "Commune")');
  });
});
