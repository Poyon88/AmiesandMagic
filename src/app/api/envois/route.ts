// Les mots reçus par le joueur connecté.
//
// GET            → ceux qu'il n'a pas encore vus (le plus ancien d'abord)
// GET ?id=…      → un mot précis, vu ou non (clic sur la cloche)
// PATCH { id }   → marque un mot comme vu
//
// Le mot est rendu dans la langue de l'interface (`?locale=`), repli sur
// l'anglais puis le français, `{pseudo}` remplacé. La récompense affichée est
// celle qui a RÉELLEMENT été remise à ce joueur.
import { NextResponse } from "next/server";
import { getAdminClient, getAuthUser } from "@/lib/admin/requireAdmin";
import { normalizeLocale } from "@/i18n/config";
import { motPourJoueur } from "@/lib/envois/message";
import { OBJETS } from "@/lib/envois/recompenses";
import type { ItemKind, Mot } from "@/lib/envois/types";

const UUID = /^[0-9a-f-]{36}$/i;

interface Detail {
  gold?: number; essence?: number; tickets?: number;
  items?: { kind: ItemKind; id: number; outcome: string }[];
}

export async function GET(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
  const db = getAdminClient();
  const { searchParams } = new URL(request.url);
  const locale = normalizeLocale(searchParams.get("locale"));
  const id = searchParams.get("id");
  if (id && !UUID.test(id)) return NextResponse.json({ error: "id invalide" }, { status: 400 });

  let req = db.from("reward_send_recipients")
    .select("send_id, delivered_at, seen_at, detail")
    .eq("user_id", user.id).eq("status", "delivered");
  req = id ? req.eq("send_id", id) : req.is("seen_at", null);
  const { data: lignes, error } = await req.order("delivered_at", { ascending: true }).limit(10);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!lignes || lignes.length === 0) return NextResponse.json({ mots: [] });

  const [{ data: envois }, { data: profil }] = await Promise.all([
    db.from("reward_sends").select("id, message").in("id", lignes.map((l) => l.send_id)),
    db.from("profiles").select("username").eq("id", user.id).maybeSingle(),
  ]);
  const messages = new Map((envois ?? []).map((e) => [e.id as string, (e.message ?? {}) as Mot]));

  // Noms et images des objets remis, en une lecture par nature d'objet.
  const remis = lignes.flatMap((l) => ((l.detail as Detail)?.items ?? []).filter((i) => i.outcome === "given"));
  const fiches = new Map<string, { name: string; image: string | null }>();
  for (const kind of Object.keys(OBJETS) as ItemKind[]) {
    const ids = [...new Set(remis.filter((i) => i.kind === kind).map((i) => i.id))];
    if (ids.length === 0) continue;
    const def = OBJETS[kind];
    const { data } = await db.from(def.table).select(`id, name, ${def.image}`).in("id", ids);
    for (const o of (data as unknown as Record<string, unknown>[] | null) ?? []) {
      fiches.set(`${kind}:${o.id}`, { name: String(o.name ?? ""), image: (o[def.image] as string | null) ?? null });
    }
  }

  return NextResponse.json({
    mots: lignes.map((l) => {
      const d = (l.detail ?? {}) as Detail;
      return {
        id: l.send_id,
        date: l.delivered_at,
        vu: l.seen_at !== null,
        texte: motPourJoueur(messages.get(l.send_id) ?? {}, locale, profil?.username ?? ""),
        gold: d.gold ?? 0, essence: d.essence ?? 0, tickets: d.tickets ?? 0,
        items: (d.items ?? []).filter((i) => i.outcome === "given")
          .map((i) => ({ kind: i.kind, id: i.id, ...(fiches.get(`${i.kind}:${i.id}`) ?? { name: "", image: null }) })),
      };
    }),
  });
}

export async function PATCH(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
  const body = await request.json().catch(() => null) as { id?: unknown } | null;
  if (typeof body?.id !== "string" || !UUID.test(body.id)) return NextResponse.json({ error: "id invalide" }, { status: 400 });
  const { error } = await getAdminClient().from("reward_send_recipients")
    .update({ seen_at: new Date().toISOString() })
    .eq("send_id", body.id).eq("user_id", user.id).is("seen_at", null);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
