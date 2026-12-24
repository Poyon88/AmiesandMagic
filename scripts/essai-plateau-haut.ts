// Essai LOCAL de la version 4:3 d'un plateau : génère l'image et l'écrit sur
// disque, sans rien enregistrer en base ni dans le stockage.
//   npx vite-node --config vitest.config.ts scripts/essai-plateau-haut.ts <url de l'illustration 16:9> <dossier de sortie> [fichier .env]
import { readFileSync, writeFileSync } from "node:fs";
import { generateImage } from "@/lib/ai/generate-image";
import { CONSIGNE_HAUTE, preparerCanevasHaut, recomposerHaut } from "@/lib/boards/tall";

const [url, sortie, env = ".env.local"] = process.argv.slice(2);
for (const l of readFileSync(env, "utf8").split("\n")) {
  const m = l.match(/^([A-Z_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

(async () => {
  const original = Buffer.from(await (await fetch(url)).arrayBuffer());
  const { canevas, gabarit } = await preparerCanevasHaut(original);
  writeFileSync(`${sortie}/canevas.jpg`, canevas);
  const genere = await generateImage({
    prompt: CONSIGNE_HAUTE, aspectRatio: "4:3", imageSize: "4K",
    referenceImageBase64: canevas.toString("base64"), referenceImageMimeType: "image/jpeg",
  });
  const { image, gabarit: final } = await recomposerHaut(original, Buffer.from(genere.imageBase64, "base64"));
  writeFileSync(`${sortie}/haute.webp`, image);
  console.log("canevas", gabarit, "| final", final, "| poids", image.length, "| modèle", genere.model);
})();
