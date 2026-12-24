// Version haute (4:3) d'un plateau : gabarit, canevas soumis au générateur et
// recollage de l'original au milieu.
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { gabaritHaut, preparerCanevasHaut, recomposerHaut } from "./tall";

const uni = (w: number, h: number, c: { r: number; g: number; b: number }) =>
  sharp({ create: { width: w, height: h, channels: 3, background: c } }).png().toBuffer();
const pixel = async (img: Buffer, x: number, y: number) => {
  const { data } = await sharp(img).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return [data[0], data[1], data[2]];
};

describe("version haute d'un plateau", () => {
  it("gabarit : même largeur, 4:3, marges égales en haut et en bas", () => {
    expect(gabaritHaut(1920, 1080)).toEqual({ largeur: 1920, hauteur: 1440, centre: 1080, marge: 180 });
    const g = gabaritHaut(1376, 768);
    expect(g.largeur).toBe(1376);
    expect(g.hauteur).toBe(768 + 2 * g.marge);
    expect(g.largeur / g.hauteur).toBeCloseTo(4 / 3, 2);
  });

  it("canevas : l'original au milieu, des marges remplies en haut et en bas", async () => {
    const rouge = await uni(320, 180, { r: 200, g: 20, b: 20 });
    const { canevas, gabarit } = await preparerCanevasHaut(rouge);
    const meta = await sharp(canevas).metadata();
    expect([meta.width, meta.height]).toEqual([320, 240]);
    expect(gabarit.marge).toBe(30);
    const [r] = await pixel(canevas, 160, 5); // marge : reflet de l'original, pas du noir
    expect(r).toBeGreaterThan(150);
  });

  it("refuse une illustration qui n'est pas proche du 16:9", async () => {
    await expect(preparerCanevasHaut(await uni(300, 300, { r: 0, g: 0, b: 0 }))).rejects.toThrow(/16:9/);
  });

  it("recollage : le milieu vient de l'original, les marges du générateur", async () => {
    const rouge = await uni(320, 180, { r: 200, g: 20, b: 20 });
    const bleu = await uni(640, 480, { r: 20, g: 20, b: 200 });
    const { image, gabarit } = await recomposerHaut(rouge, bleu);
    const meta = await sharp(image).metadata();
    expect([meta.width, meta.height]).toEqual([320, 240]);
    expect(gabarit).toEqual({ largeur: 320, hauteur: 240, centre: 180, marge: 30 });
    const milieu = await pixel(image, 160, 120);
    expect(milieu[0]).toBeGreaterThan(170); expect(milieu[2]).toBeLessThan(60);
    const haut = await pixel(image, 160, 4);
    expect(haut[2]).toBeGreaterThan(170); expect(haut[0]).toBeLessThan(60);
    const bas = await pixel(image, 160, 235);
    expect(bas[2]).toBeGreaterThan(170);
  });
});
