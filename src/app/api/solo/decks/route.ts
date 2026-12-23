// GET /api/solo/decks — adversaires proposés au joueur : les decks marqués
// « ordinateur » dans l'admin et jouables.
import { NextResponse } from "next/server";
import { contexteSolo, decksOrdinateur } from "@/lib/solo/server";

export async function GET() {
  const ctx = await contexteSolo();
  if ("error" in ctx) return NextResponse.json({ error: ctx.error }, { status: ctx.status });
  try {
    return NextResponse.json({ decks: await decksOrdinateur(ctx.db) });
  } catch (e) {
    console.error("[solo] decks", e);
    return NextResponse.json({ error: "erreur" }, { status: 500 });
  }
}
