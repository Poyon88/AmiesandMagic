import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { requireAdmin } from '@/lib/admin/requireAdmin';

export const dynamic = "force-dynamic";
export const revalidate = 0;

async function getAuthUser() {
  const cookieStore = await cookies();
  const supabaseAuth = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll() {
          /* read-only */
        },
      },
    }
  );
  const {
    data: { user },
  } = await supabaseAuth.auth.getUser();
  return user;
}

const ALLOWED_CATEGORIES = ["menu", "board", "tense", "victory", "defeat"];

function getAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

export async function GET(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const supabase = getAdminClient();
  const url = new URL(request.url);
  const category = url.searchParams.get("category");

  let query = supabase.from("music_tracks").select("*").order("created_at", { ascending: false });

  if (category) {
    const categories = category.split(",");
    query = query.in("category", categories);
  }

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

const CHEMIN_PISTE = /^track_\d+_[a-z0-9]{1,6}\.[a-z0-9]{2,5}$/;

// Ajout d'une piste, en DEUX appels : le fichier ne passe jamais par cette
// route. Envoyé ici en base64, il dépassait la limite de corps d'une fonction
// Vercel (4,5 Mo) dès ~3,3 Mo de MP3 — « Request Entity Too Large ».
//   1. { name, category, audioMimeType } → { signedUrl, path } : URL d'envoi
//      signée ; le navigateur y dépose le fichier (PUT) directement.
//   2. { name, category, path } → la piste est inscrite, une fois le fichier
//      constaté dans le bucket.
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const supabase = auth.supabase;

  try {
    const { name, category, audioMimeType, path } = await request.json();
    if (!name || !category || (!audioMimeType && !path)) {
      return NextResponse.json({ error: "Nom, catégorie et fichier audio requis" }, { status: 400 });
    }
    if (!ALLOWED_CATEGORIES.includes(category)) {
      return NextResponse.json({ error: "Catégorie invalide" }, { status: 400 });
    }

    const bucket = supabase.storage.from("music-tracks");

    if (!path) {
      if (typeof audioMimeType !== "string" || !audioMimeType.startsWith("audio/")) {
        return NextResponse.json({ error: "Fichier audio attendu" }, { status: 400 });
      }
      // M4A (AAC) : macOS l'annonce en `audio/x-m4a`, type non standard — servi
      // sous le type officiel `audio/mp4`, avec l'extension usuelle `.m4a`.
      const m4a = audioMimeType === "audio/x-m4a" || audioMimeType === "audio/m4a" || audioMimeType === "audio/mp4";
      const contentType = m4a ? "audio/mp4" : audioMimeType;
      const brut = m4a ? "m4a" : audioMimeType.split("/")[1]?.replace("mpeg", "mp3") || "mp3";
      const ext = /^[a-z0-9]{2,5}$/.test(brut) ? brut : "mp3";
      const filePath = `track_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
      const { data, error } = await bucket.createSignedUploadUrl(filePath);
      if (error || !data) throw new Error(`Upload: ${error?.message ?? "URL signée indisponible"}`);
      return NextResponse.json({ signedUrl: data.signedUrl, path: filePath, contentType });
    }

    if (typeof path !== "string" || !CHEMIN_PISTE.test(path)) {
      return NextResponse.json({ error: "Chemin de fichier refusé" }, { status: 400 });
    }
    const { data: trouves, error: listErr } = await bucket.list("", { search: path, limit: 10 });
    if (listErr) throw new Error(`Upload: ${listErr.message}`);
    if (!trouves?.some((f) => f.name === path)) {
      return NextResponse.json({ error: "Fichier introuvable : l'envoi n'a pas abouti" }, { status: 400 });
    }

    const file_url = bucket.getPublicUrl(path).data.publicUrl;
    const { error } = await supabase.from("music_tracks").insert({ name, category, file_url });
    if (error) throw new Error(error.message);

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erreur inconnue" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const supabase = auth.supabase;

  try {
    const { id } = await request.json();
    if (!id) return NextResponse.json({ error: "ID requis" }, { status: 400 });

    // Get track to find the file path
    const { data: track } = await supabase.from("music_tracks").select("file_url").eq("id", id).single();
    if (track?.file_url) {
      const url = new URL(track.file_url);
      const storagePath = url.pathname.split("/music-tracks/")[1];
      if (storagePath) {
        await supabase.storage.from("music-tracks").remove([storagePath]);
      }
    }

    const { error } = await supabase.from("music_tracks").delete().eq("id", id);
    if (error) throw new Error(error.message);

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erreur inconnue" },
      { status: 500 }
    );
  }
}

// Update an existing track's category (recategorize without re-uploading).
export async function PATCH(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  try {
    const { id, category } = await request.json();
    if (!id) return NextResponse.json({ error: "ID requis" }, { status: 400 });
    if (!ALLOWED_CATEGORIES.includes(category)) {
      return NextResponse.json({ error: "Catégorie invalide" }, { status: 400 });
    }

    const { error } = await auth.supabase
      .from("music_tracks")
      .update({ category })
      .eq("id", id);
    if (error) throw new Error(error.message);

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erreur inconnue" },
      { status: 500 }
    );
  }
}
