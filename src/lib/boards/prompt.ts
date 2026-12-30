// Prompt d'illustration d'un PLATEAU de jeu (forge, onglet Plateaux).
//
// Un seul gabarit : vue plongeante à 45°, perspective à un point de fuite,
// surface de jeu vide au centre et décor sur les quatre bords. Le prompt
// s'assemble dans cet ordre, du plus intouchable au plus libre :
//   1. caméra et cadrage — fixes ;
//   2. surface de jeu et gabarit des bords — fixes, mesurés dans la zone 16:9 ;
//   3. lieu : le décor choisi, ou « au générateur de choisir » d'après la faction ;
//   4. charte de la faction, relue pour un plateau (pas de costume, pas de cadrage) ;
//   5. instructions supplémentaires : elles COMPLÈTENT le reste et l'emportent sur
//      le lieu et la charte, jamais sur la caméra ni sur la surface vide ;
//   6. interdits.
import type { StyleGuide, StyleGuideField } from "@/lib/ai/style-guide";
import { RACE_VISUALS } from "@/lib/ai/race-visuals";

export type ChartePlateau = Pick<StyleGuide, "faction" | StyleGuideField>;

export interface OptionsPromptPlateau {
  /** Décor choisi dans la liste ; `null` = le générateur choisit un lieu cohérent
   *  avec la faction. */
  decor: { hints: string } | null;
  alliance?: string | null;
  /** Alignement de l'alliance (`bon`, `neutre`, `maléfique`, `spéciale`). */
  alignement?: string | null;
  race?: string | null;
  faction?: string | null;
  /** Charte par défaut de la faction, si elle en a une. */
  charte?: ChartePlateau | null;
  instructions?: string | null;
  /** Une image de référence accompagne le prompt. */
  reference?: boolean;
}

/** Ambiance par alignement : ne sert que pour un plateau SANS faction (la charte
 *  de faction est plus précise et la remplace). */
const AMBIANCE_ALIGNEMENT: Record<string, string> = {
  bon: "luminous, noble, heroic atmosphere, warm gold and ivory accents",
  neutre: "balanced mystical atmosphere, silver and azure accents",
  "maléfique": "dark, ominous, corrupted atmosphere, crimson, black and purple accents, gothic motifs",
  "spéciale": "opulent treasure-hunter aesthetic, deep gold and emerald accents",
};

const CAMERA = [
  "Wide 21:9 landscape fantasy game board background.",
  "CAMERA — High-angle three-quarter view, camera pitched about 45° downward, centered and facing the board directly. Use a clear, symmetrical one-point perspective, with the vanishing point near the top center. The front edge of the rectangular play area runs parallel to the bottom of the image; the sides converge toward the top so the play area appears as a trapezoid, wider at the bottom and narrower at the top. Horizon near the top of the image. Not top-down, not isometric, no diagonal camera angle.",
  "GENTLE PERSPECTIVE — the convergence is mild: the far (top) edge of the play area is still at least 80% as wide as its front (bottom) edge. The trapezoid is perfectly centered, its left and right sides mirror each other.",
].join("\n");

/** Rendu : celui des illustrations de cartes (peinture numérique réaliste, fine
 *  et détaillée). Sans cette consigne, « illustré, non photoréaliste » donnait un
 *  dessin animé à contours encrés et aplats, étranger aux cartes posées dessus. */
const RENDU =
  "RENDERING — the same finish as the game's card illustrations: a realistic, highly detailed fantasy digital painting, painterly and refined, like premium trading-card art or a matte painting. Fine brushwork, subtle colour gradations, rich believable material textures (weathered stone, patina, moss, wet surfaces), intricate carved ornament, natural light with soft shadows and atmospheric perspective toward the horizon. NOT a cartoon, NOT a comic or line-art drawing: no ink outlines, no black contour lines, no cel shading, no flat colours, no simplified or chunky shapes, no mobile-game look. Not a photograph either.";

const CADRAGE =
  "FRAMING — ultra-wide 21:9, rendered at the highest available resolution: in sharp focus everywhere, finely detailed, no blur, no depth-of-field haze. Full-bleed: the scene fills every pixel, with no letterbox, no padding, no border, no vignette. SAFE ZONE — on a standard 16:9 screen only the CENTRAL 76% of the width is shown (about 12% is cropped off on each side). Every measurement below is taken INSIDE that central zone. The outer 12% on each side is a rich, seamless continuation of the same scenery — nothing essential, no second frame, no visible boundary where it begins.";

const SURFACE =
  "PLAY SURFACE — a large, empty, flat, unobstructed play surface fills the center: ONE continuous material from its front edge to its far edge, with no horizontal line, seam, groove, glowing midline or change of material across the middle. Its material belongs to the setting and to the faction (their stone, wood, earth, ice, sand, metal…), but TONED DOWN so that cards laid on it stay readable: desaturated hue, medium-to-dark value, low contrast, no pattern, no rune, no emblem, no object, no creature. It is painted with the same finesse as the scenery — a real material with subtle wear, joints and grain — never a flat, empty fill of colour. Evenly lit, no harsh shadow and no spotlight on it. Vivid colours belong to the scenery, never to the play surface.";

const BORDS = [
  "SCENERY — place it around the four edges to frame the play area without intruding into it:",
  "- TOP: a horizon band, at most 8% of the image height, showing the real landscape or architecture of the place (skyline, mountains, canopy, walls).",
  "- LEFT and RIGHT: two wedges of scenery that follow the converging sides of the play area — about 4% of the width at the bottom, widening to about 10% at the top. Real elements of the place, standing on the ground and receding in perspective.",
  "- BOTTOM: a thin foreground lip, at most 4% of the image height (edge of the slab, rubble, low growth).",
  "- No rectangular frame, no gold trim, no bezel, no filigree border, no UI-like side panel: the play area is bounded by the scenery itself.",
  "VARIETY — the scenery must show at least four DIFFERENT kinds of elements taken from the place: architecture or ruins, rock and terrain, objects of the place's craft, worship or daily life, light sources (fire, lanterns, crystals), water, banners or carved motifs, vegetation. Vegetation is at most one of them: do not fall back on flowers, leaves and tufts of grass, and paint no flowers at all unless the setting itself is floral.",
  "BALANCE — the perspective is symmetrical, the scenery is NOT a mirror image: left and right carry different elements of equal visual weight, like a real place.",
].join("\n");

const INTERDITS =
  "NEVER — no living characters, no living creatures, no portraits (statues and carvings that belong to the architecture are allowed), no playing cards, no UI elements, no game overlays. Absolutely no text, letters, words, numbers, watermark, logo or signature.";

/** Race du plateau : aucun être vivant n'y figure, mais le lieu doit se lire
 *  comme bâti PAR et POUR elle. L'apparence de la race (RACE_VISUALS, celle des
 *  cartes) est donnée au modèle pour qu'il en tire échelle, effigies et habitat. */
function blocRace(race: string): string {
  const apparence = RACE_VISUALS[race];
  return [
    `RACE — this board is the home ground of the ${race}${apparence ? ` (${apparence})` : ""}. No living ${race} is shown, but the whole place must read at first glance as built BY and FOR them:`,
    "- architecture and objects shaped and scaled for their body and way of moving (doorways, seats, perches, ramps, pools, tools);",
    "- their likeness in the stone and metal of the place: statues, bas-reliefs, column capitals, railings, fountain spouts, carved heads;",
    "- traces of their presence and their habitat: what they leave behind, what they tend, the natural elements they live among.",
    `The ${race} must be felt in at least three different scenery elements, on both sides of the play area. This shapes the forms and the subject of the scenery; colours, light and materials still come from the faction's art direction or the setting.`,
  ].join("\n");
}

/** Lieu d'un décor de la liste : quand une faction fixe déjà les couleurs, la
 *  palette qui termine le texte du décor est retirée. */
function lieuDuDecor(hints: string, sansCouleurs: boolean): string {
  if (!sansCouleurs) return hints;
  return hints.split(",").map((s) => s.trim()).filter((s) => s && !/\bpalette$/i.test(s)).join(", ");
}

/** Charte de faction relue pour un plateau : tout sert au décor, rien au
 *  cadrage ni à des personnages. Les chartes sont écrites pour des CARTES : la
 *  lumière et les décors y sont des répertoires (une option par carte), les
 *  matériaux décrivent surtout des tenues. `avecLieux: false` écarte les décors
 *  quand le lieu est déjà fixé par la liste. `null` si la charte est vide. */
export function chartePourPlateau(charte: ChartePlateau | null | undefined, { avecLieux = true }: { avecLieux?: boolean } = {}): string | null {
  if (!charte) return null;
  const champs: [StyleGuideField, string][] = [
    ["palette", "Palette (vivid on the scenery, desaturated on the play surface)"],
    ["lighting", "Lighting & mood — a list of options: pick ONE and light the whole scene with it"],
    ["art_style", "Art style — follow its rendering and level of realism; ignore the framing, format and character instructions it contains"],
    ["environments", "Places of this faction — a list of options: pick ONE"],
    ["materials", "Materials — read as ground, stone, wood, metal and architecture only; ignore costume, armour and anything worn"],
    ["motifs", "Motifs & emblems (carved or painted on the scenery, never on the play surface)"],
    ["avoid", "Avoid"],
    ["notes", "Notes"],
  ];
  const lignes = champs
    .filter(([cle]) => avecLieux || cle !== "environments")
    .map(([cle, etiquette]) => {
      const v = charte[cle]?.trim();
      return v ? `- ${etiquette}: ${v}` : null;
    })
    .filter((l): l is string => l !== null);
  if (lignes.length === 0) return null;
  return `ART DIRECTION — faction "${charte.faction}" (house style guide, written in French for character cards; do not quote it). Keep only what describes places, ground, architecture, objects, colours and light, and apply it to the scenery and the ground. Ignore everything about people, clothing, animals and framing:\n${lignes.join("\n")}`;
}

export function construirePromptPlateau(o: OptionsPromptPlateau): string {
  const faction = o.faction?.trim() || null;
  const race = o.race?.trim() || null;
  const alliance = o.alliance?.trim() || null;
  const charte = faction ? chartePourPlateau(o.charte, { avecLieux: !o.decor }) : null;
  const instructions = o.instructions?.trim() || null;

  const sections: string[] = [CAMERA, RENDU, CADRAGE, SURFACE, BORDS];

  // Lieu.
  if (o.decor) {
    sections.push(faction
      ? `SETTING — ${lieuDuDecor(o.decor.hints, true)}. Take only the PLACE from this description: colours and light come from the faction's art direction below.`
      : `SETTING — ${o.decor.hints}.`);
  } else if (faction) {
    sections.push(charte
      ? `SETTING — choose it yourself: pick ONE specific, recognisable place that belongs to the world of the "${faction}" faction (draw on the "Places of this faction" line of the art direction below — for example an ancient temple for a faction of temple guardians), and build all the scenery from that single place.`
      : `SETTING — choose it yourself: pick ONE specific, recognisable place that belongs to the world of the "${faction}" faction, as its name suggests, and build all the scenery from that single place.`);
  } else {
    sections.push("SETTING — choose it yourself: pick ONE specific, recognisable fantasy place and build all the scenery from that single place.");
  }

  // Alliance : son ambiance ne vaut que sans faction.
  if (alliance && !faction) {
    const ambiance = o.alignement ? AMBIANCE_ALIGNEMENT[o.alignement] : null;
    sections.push(`Thematic alliance: ${alliance}${ambiance ? `, ${ambiance}` : ""}.`);
  }
  if (race) {
    sections.push(blocRace(race));
  }
  if (faction) {
    sections.push(charte ?? `Faction "${faction}": dress the scenery in this faction's colours, materials and motifs.`);
  }

  if (instructions) {
    sections.push(`ADDITIONAL INSTRUCTIONS — they complete everything above. Where they contradict the setting or the faction's art direction, they WIN. They never override the camera, the framing or the empty play surface:\n${instructions}`);
  }

  if (o.reference) {
    sections.push("A reference image is attached. Use ONLY its subject, mood and palette as inspiration. Do NOT copy its composition: the output must still follow the camera, play surface and scenery rules above.");
  }

  sections.push(INTERDITS);
  return sections.join("\n\n");
}
