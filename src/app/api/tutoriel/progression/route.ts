// GET /api/tutoriel/progression — les étapes du tutoriel déjà franchies.
import { NextResponse } from "next/server";
import { getAdminClient, getAuthUser } from "@/lib/admin/requireAdmin";
import { etapesFaites } from "@/lib/tutoriel/progression";

export async function GET() {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  try {
    return NextResponse.json({ faites: [...(await etapesFaites(getAdminClient(), user.id))] });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "erreur" }, { status: 500 });
  }
}
