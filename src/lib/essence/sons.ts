// Sons de la révélation de la forge d'essence.
//
// Six emplacements IMPORTABLES depuis l'admin (/admin/sfx) :
//   • le jingle du TYPE tiré au premier tirage — un pour « carte », un pour
//     « héros » ;
//   • le jingle de l'objet révélé, un par RARETÉ, le même pour une carte et
//     pour un héros.
//
// Stockage : la table `keyword_sfx` (clé → URL), déjà chargée au démarrage par
// AudioProvider et déjà servie par /api/keyword-sfx. Les clés portent le
// préfixe `essence_`, qu'aucune capacité du registre ABILITIES n'utilise : le
// moteur de jeu ne les lit jamais. Pas de table ni de migration de plus.
//
// Tant qu'un emplacement n'a pas de son importé, le fichier fixe de
// `public/sfx/essence/` sert de repli : la révélation n'est jamais muette.

const FIXE = "/sfx/essence";

export interface EmplacementSon {
  /** Clé dans `keyword_sfx`. */
  cle: string;
  libelle: string;
  /** Fichier fixe joué tant que rien n'est importé. */
  defaut: string;
}

export const SONS_TYPE: Readonly<Record<"card" | "hero", EmplacementSon>> = {
  card: { cle: "essence_type_carte", libelle: "Premier tirage — carte", defaut: `${FIXE}/tirage-carte.mp3` },
  hero: { cle: "essence_type_heros", libelle: "Premier tirage — héros", defaut: `${FIXE}/tirage-heros.mp3` },
};

/** Indexé par l'id de rareté des données (« Légendaire » s'affiche « Unique »). */
export const SONS_RARETE: Readonly<Record<string, EmplacementSon>> = {
  "Peu Commune": { cle: "essence_jingle_peu_commune", libelle: "Révélation — Peu Commune", defaut: `${FIXE}/jingle-peu-commune.mp3` },
  "Rare": { cle: "essence_jingle_rare", libelle: "Révélation — Rare", defaut: `${FIXE}/jingle-rare.mp3` },
  "Épique": { cle: "essence_jingle_epique", libelle: "Révélation — Épique", defaut: `${FIXE}/jingle-epique.mp3` },
  "Légendaire": { cle: "essence_jingle_unique", libelle: "Révélation — Unique", defaut: `${FIXE}/jingle-unique.mp3` },
};

/** Ordre d'affichage dans l'admin. */
export const EMPLACEMENTS_SON: ReadonlyArray<EmplacementSon> = [
  SONS_TYPE.card, SONS_TYPE.hero,
  SONS_RARETE["Peu Commune"], SONS_RARETE["Rare"], SONS_RARETE["Épique"], SONS_RARETE["Légendaire"],
];

type Urls = Readonly<Record<string, string>>;

const resoudre = (e: EmplacementSon, importes: Urls) => importes[e.cle] || e.defaut;

/** Jingle du type tiré (1re étape). */
export function sonDuType(kind: "card" | "hero", importes: Urls): string {
  return resoudre(SONS_TYPE[kind], importes);
}

/** Jingle de l'objet révélé (dernière étape). Rareté inconnue ⇒ Peu Commune. */
export function sonDeRarete(rarity: string, importes: Urls): string {
  return resoudre(SONS_RARETE[rarity] ?? SONS_RARETE["Peu Commune"], importes);
}
