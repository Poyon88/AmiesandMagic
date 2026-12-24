// Version HAUTE (4:3) d'une illustration de plateau dessinée en 16:9 — pour les
// écrans plus hauts que le 16:9 (iPad), où le canevas du plateau laissait une
// bande floutée en haut et en bas.
//
// Même règle que la version large (cf. wide.ts) : la bande CENTRALE de la
// version haute est IDENTIQUE à l'illustration d'origine. Le décor reste donc
// en face des zones de jeu, et un écran 16:9 ne voit aucune différence.
//
// On ne fait pas confiance au générateur d'images pour préserver le centre :
//   1. `preparerCanevasHaut` pose l'original au milieu d'un canevas 4:3 dont
//      les marges du haut et du bas sont remplies par son reflet flouté ;
//   2. le modèle redessine ce canevas en prolongeant le décor dans les marges ;
//   3. `recomposerHaut` remet l'original au milieu du résultat, avec un fondu
//      aux deux raccords.
import sharp from "sharp";
import { estEtendable, LARGEUR_MAX } from "./wide";

/** Rapport de la version haute : celui d'un iPad. */
export const RATIO_HAUT = 4 / 3;
/** Hauteur du fondu à chaque raccord, en fraction de la hauteur de l'original. */
const FONDU = 0.06;
const WEBP = { quality: 88, effort: 4 } as const;

export interface GabaritHaut {
  largeur: number;
  hauteur: number;
  /** Hauteur de l'illustration d'origine dans la version haute, et son bord supérieur. */
  centre: number;
  marge: number;
}

/** Dimensions de la version haute d'une illustration `w × h`. La largeur est
 *  conservée : l'original n'est jamais rééchantillonné. */
export function gabaritHaut(w: number, h: number): GabaritHaut {
  const hauteur = Math.round(w / RATIO_HAUT);
  // Marges entières et égales : une marge à demi-pixel décalerait le centre.
  const marge = Math.max(0, Math.floor((hauteur - h) / 2));
  return { largeur: w, hauteur: h + 2 * marge, centre: h, marge };
}

async function dimensions(image: Buffer): Promise<{ w: number; h: number }> {
  const meta = await sharp(image).rotate().metadata();
  if (!meta.width || !meta.height) throw new Error("image illisible");
  return { w: meta.width, h: meta.height };
}

/** Canevas 4:3 à soumettre au générateur : l'original au milieu, ses reflets
 *  floutés dans les marges du haut et du bas (JPEG : un modèle à lire). */
export async function preparerCanevasHaut(original: Buffer): Promise<{ canevas: Buffer; gabarit: GabaritHaut }> {
  const { w, h } = await dimensions(original);
  if (!estEtendable(w, h)) throw new Error(`illustration ${w}×${h} : seul un format proche du 16:9 peut être étendu`);
  const g = gabaritHaut(w, h);
  const net = await sharp(original).rotate().toBuffer();

  // Reflet de chaque bord : la marge du haut prolonge ce qui touche le bord
  // supérieur, retourné, pour que les couleurs se raccordent sans rupture.
  const bande = async (haut: boolean) =>
    sharp(net)
      .extract({ left: 0, top: haut ? 0 : h - g.marge, width: w, height: g.marge })
      .flip()
      .blur(Math.max(8, Math.round(h * 0.03)))
      .toBuffer();

  const canevas = await sharp({
    create: { width: g.largeur, height: g.hauteur, channels: 3, background: { r: 0, g: 0, b: 0 } },
  })
    .composite([
      ...(g.marge > 0
        ? [
            { input: await bande(true), left: 0, top: 0 },
            { input: await bande(false), left: 0, top: g.marge + h },
          ]
        : []),
      { input: net, left: 0, top: g.marge },
    ])
    .jpeg({ quality: 92 })
    .toBuffer();
  return { canevas, gabarit: g };
}

/** Masque de l'original : opaque au milieu, fondu vers la transparence sur
 *  `fondu` pixels en haut et en bas. */
function masque(w: number, h: number, fondu: number): Buffer {
  const f = Math.max(1, Math.min(fondu, Math.floor(h / 4)));
  const pct = ((f / h) * 100).toFixed(4);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1">
      <stop offset="0%" stop-color="#fff" stop-opacity="0"/>
      <stop offset="${pct}%" stop-color="#fff" stop-opacity="1"/>
      <stop offset="${(100 - Number(pct)).toFixed(4)}%" stop-color="#fff" stop-opacity="1"/>
      <stop offset="100%" stop-color="#fff" stop-opacity="0"/>
    </linearGradient></defs>
    <rect width="${w}" height="${h}" fill="url(#g)"/>
  </svg>`;
  return Buffer.from(svg);
}

/**
 * Version haute définitive : l'image rendue par le générateur, ramenée au
 * gabarit, avec l'illustration d'origine recollée au milieu. Hors des deux
 * zones de fondu, la bande centrale est celle de l'original (à la compression
 * webp près).
 */
export async function recomposerHaut(original: Buffer, genere: Buffer): Promise<{ image: Buffer; gabarit: GabaritHaut }> {
  const { w, h } = await dimensions(original);
  const g = gabaritHaut(w, h);
  const net = await sharp(original).rotate().ensureAlpha().toBuffer();
  const fond = await sharp(genere).rotate().resize(g.largeur, g.hauteur, { fit: "fill" }).removeAlpha().toBuffer();
  const centre = await sharp(net)
    .composite([{ input: masque(w, h, Math.round(h * FONDU)), blend: "dest-in" }])
    .png()
    .toBuffer();
  const colle = await sharp(fond).composite([{ input: centre, left: 0, top: g.marge }]).png().toBuffer();

  const echelle = Math.min(1, LARGEUR_MAX / g.largeur);
  const largeur = Math.round(g.largeur * echelle);
  const hauteur = Math.round(g.hauteur * echelle);
  const image = await sharp(colle).resize(largeur, hauteur, { fit: "fill" }).webp(WEBP).toBuffer();
  const centreH = Math.round((largeur * 9) / 16);
  return { image, gabarit: { largeur, hauteur, centre: centreH, marge: Math.floor((hauteur - centreH) / 2) } };
}

/** Consigne donnée au générateur avec le canevas préparé. */
export const CONSIGNE_HAUTE = `This is a game board illustration for a fantasy card game, placed in the MIDDLE of a taller 4:3 canvas. The top and bottom margins of the canvas currently contain only a blurred, mirrored placeholder.
Redraw the whole canvas at 4:3 so that the two blurred margins become a sharp, natural, seamless CONTINUATION of the central scene: same environment, same lighting, same colour palette, same painting style, same level of detail. Extend upward what touches the top edge (sky, canopy, ceiling, walls, mountains) and downward what touches the bottom edge (ground, floor, foreground vegetation, rocks, water).
Keep the central band of the image exactly as it is: do not move, redraw, recolour or crop it.
The margins are background scenery only: no characters, no creatures, no cards, no frames, no interface elements, no logos, no text, no new focal point, no symmetry line or visible seam where the margins meet the centre.`;
