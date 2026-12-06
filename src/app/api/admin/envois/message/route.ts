// Le mot d'un envoi : aide à la rédaction et traduction.
//
// POST { action: "rediger", indications, brouillon, recompense } → { texte }
// POST { action: "traduire", texte }                             → { mot }
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/requireAdmin";
import { enforceAiQuota } from "@/lib/ai/rate-limit";
import { LOCALES_CIBLES, MOT_MAX, redigerMot, traduireMot } from "@/lib/envois/message";

export const maxDuration = 120;

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const chaine = (v: unknown) => (typeof v === "string" ? v.trim() : "");

  const quota = await enforceAiQuota(auth.user.id, "prompt_compose");
  if (!quota.ok) return quota.response;

  try {
    if (body?.action === "rediger") {
      const indications = chaine(body.indications);
      const brouillon = chaine(body.brouillon);
      if (!indications && !brouillon) return NextResponse.json({ error: "Donne une indication ou un brouillon" }, { status: 400 });
      return NextResponse.json({ texte: await redigerMot(indications, brouillon, chaine(body.recompense).slice(0, 400)) });
    }
    if (body?.action === "traduire") {
      const texte = chaine(body.texte).slice(0, MOT_MAX);
      if (!texte) return NextResponse.json({ error: "Texte requis" }, { status: 400 });
      const mot = await traduireMot(texte);
      return NextResponse.json({ mot, manquantes: LOCALES_CIBLES.filter((l) => !mot[l]) });
    }
    return NextResponse.json({ error: "Action inconnue" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erreur" }, { status: 502 });
  }
}
