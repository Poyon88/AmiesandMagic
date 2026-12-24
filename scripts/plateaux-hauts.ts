// Génère et ENREGISTRE la version 4:3 de plateaux donnés (stockage + base).
//   npx vite-node --config vitest.config.ts scripts/plateaux-hauts.ts <fichier .env> <dossier d'aperçus> <id> [<id>…]
import { readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { generateImage } from "@/lib/ai/generate-image";
import { CONSIGNE_HAUTE, preparerCanevasHaut, recomposerHaut } from "@/lib/boards/tall";

const [env, apercus, ...ids] = process.argv.slice(2);
for (const l of readFileSync(env, "utf8").split("\n")) {
  const m = l.match(/^([A-Z_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

(async () => {
  for (const id of ids.map(Number)) {
    try {
      const { data: board, error } = await sb.from("game_boards").select("id, name, image_url").eq("id", id).maybeSingle();
      if (error || !board?.image_url) throw new Error(error?.message ?? "plateau introuvable");
      const original = Buffer.from(await (await fetch(board.image_url)).arrayBuffer());
      const { canevas } = await preparerCanevasHaut(original);
      const genere = await generateImage({
        prompt: CONSIGNE_HAUTE, aspectRatio: "4:3", imageSize: "4K",
        referenceImageBase64: canevas.toString("base64"), referenceImageMimeType: "image/jpeg",
      });
      const { image, gabarit } = await recomposerHaut(original, Buffer.from(genere.imageBase64, "base64"));
      const chemin = `tall/board_${id}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.webp`;
      const envoi = await sb.storage.from("board-images").upload(chemin, image, { contentType: "image/webp", cacheControl: "31536000" });
      if (envoi.error) throw new Error(`stockage : ${envoi.error.message}`);
      const url = sb.storage.from("board-images").getPublicUrl(chemin).data.publicUrl;
      const maj = await sb.from("game_boards").update({ image_url_tall: url }).eq("id", id);
      if (maj.error) throw new Error(maj.error.message);
      writeFileSync(`${apercus}/${id}.jpg`, await sharp(image).resize(700).jpeg({ quality: 78 }).toBuffer());
      console.log(`OK ${id} ${board.name} — ${gabarit.largeur}×${gabarit.hauteur}, ${Math.round(image.length / 1024)} Ko`);
    } catch (e) {
      console.log(`ÉCHEC ${id} — ${e instanceof Error ? e.message : e}`);
    }
  }
})();
