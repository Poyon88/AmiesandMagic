// Sélection des destinataires d'un envoi.
//
// POST { action: "interpreter", phrase }   → critères proposés par l'IA + joueurs
// POST { action: "resoudre", selection }   → joueurs d'une sélection
// POST { action: "enregistrer", name, selection } · { action: "supprimer", id }
// GET                                      → sélections enregistrées
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/requireAdmin";
import { enforceAiQuota } from "@/lib/ai/rate-limit";
import { assainirSelection, libelleCondition, resoudreSelection } from "@/lib/envois/criteres";
import { interpreterPhrase } from "@/lib/envois/ia";
import { sourceSupabase } from "@/lib/envois/source-supabase";
import type { Selection } from "@/lib/envois/types";

export const maxDuration = 120;

async function resoudre(db: Parameters<typeof sourceSupabase>[0], selection: Selection) {
  const { joueurs, ecartes } = await resoudreSelection(selection, sourceSupabase(db));
  return {
    selection,
    libelles: selection.conditions.map(libelleCondition),
    joueurs: joueurs.map((j) => ({ id: j.id, username: j.username, role: j.role })),
    ecartes: ecartes.length,
  };
}

export async function GET() {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const { data, error } = await auth.supabase.from("saved_player_selections")
    .select("id, name, phrase, selection, created_at").order("created_at", { ascending: false }).limit(200);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({
    selections: (data ?? []).map((s) => {
      const selection = assainirSelection(s.selection);
      return { id: s.id, name: s.name, selection, libelles: selection.conditions.map(libelleCondition) };
    }),
  });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const db = auth.supabase;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;

  try {
    switch (body?.action) {
      case "interpreter": {
        const phrase = typeof body.phrase === "string" ? body.phrase.trim().slice(0, 1000) : "";
        if (!phrase) return NextResponse.json({ error: "Phrase requise" }, { status: 400 });
        const quota = await enforceAiQuota(auth.user.id, "prompt_compose");
        if (!quota.ok) return quota.response;
        const lu = await interpreterPhrase(phrase);
        if (!lu.comprise) return NextResponse.json({ comprise: false, horsCatalogue: lu.horsCatalogue });
        const selection = assainirSelection({ phrase, mode: lu.mode, conditions: lu.conditions });
        return NextResponse.json({ comprise: true, explication: lu.explication, ...(await resoudre(db, selection)) });
      }
      case "resoudre":
        return NextResponse.json(await resoudre(db, assainirSelection(body.selection)));
      case "enregistrer": {
        const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
        const selection = assainirSelection(body.selection);
        if (!name) return NextResponse.json({ error: "Nom requis" }, { status: 400 });
        if (selection.conditions.length === 0 && selection.ajoutes.length === 0) {
          return NextResponse.json({ error: "La sélection est vide" }, { status: 400 });
        }
        const { data, error } = await db.from("saved_player_selections")
          .insert({ name, phrase: selection.phrase, selection, created_by: auth.user.id }).select("id").single();
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        return NextResponse.json({ id: data.id });
      }
      case "supprimer": {
        if (typeof body.id !== "string") return NextResponse.json({ error: "id requis" }, { status: 400 });
        const { error } = await db.from("saved_player_selections").delete().eq("id", body.id);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json({ error: "Action inconnue" }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erreur" }, { status: 502 });
  }
}
