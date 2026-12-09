// Recherche pour composer un envoi : un joueur à ajouter à la main, ou un
// objet à offrir.
//
// GET ?type=joueur|card|hero|board|card_back&q=…
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/requireAdmin";
import { OBJETS, detaillerObjets } from "@/lib/envois/recompenses";
import type { ItemKind } from "@/lib/envois/types";

/** `%`, `_` et `\` sont des jokers pour ILIKE : on les neutralise. */
const motif = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const db = auth.supabase;
  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type") ?? "";
  const q = (searchParams.get("q") ?? "").trim().slice(0, 60);

  if (type === "joueur") {
    if (q.length < 2) return NextResponse.json({ resultats: [] });
    const { data, error } = await db.from("profiles").select("id, username, role")
      .ilike("username", motif(q)).order("username").limit(20);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ resultats: data ?? [] });
  }

  if (!Object.hasOwn(OBJETS, type)) return NextResponse.json({ error: "Type inconnu" }, { status: 400 });
  const kind = type as ItemKind;
  const def = OBJETS[kind];
  let req = db.from(def.table).select("id").order("name").limit(30);
  if (q) req = req.ilike("name", motif(q));
  // Héros, plateaux et dos Communs sont déjà à tout le monde : rien à offrir.
  if (kind !== "card") req = req.neq("rarity", "Commune");
  // Une carte hors deck ne se possède pas : rien à offrir non plus.
  else req = req.eq("deckable", true);
  const { data, error } = await req;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const { objets } = await detaillerObjets(db, (data ?? []).map((l) => ({ kind, id: l.id as number, mode: "extra" as const })));
  return NextResponse.json({ resultats: objets });
}
