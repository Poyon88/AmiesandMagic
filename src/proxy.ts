import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Chemins accessibles SANS être connecté. Tout le reste est renvoyé vers
// /login par la garde plus bas.
//
// `/landing` en faisait partie par nature — c'est la page de présentation
// publique — mais était absent de la liste : un visiteur non connecté se
// retrouvait renvoyé vers /login, dont le pied de page propose pourtant
// « ← Retour au site » vers /landing. La vitrine du jeu était donc invisible
// pour exactement le public qu'elle vise, et le lien rebondissait en boucle.
//
// Toute nouvelle page publique (mentions légales, CGU…) doit être ajoutée ici.
// `/alliances` prolonge `/landing` : on y arrive en cliquant une alliance de la
// vitrine. L'oublier ici renverrait vers /login au premier clic — précisément
// le rebond décrit plus haut.
const PUBLIC_PATH_PREFIXES = ["/login", "/auth", "/api", "/landing", "/legal", "/news", "/alliances"];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATH_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
}

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({
            request,
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Redirect unauthenticated users to login (except on public pages). La
  // RACINE fait exception : c'est l'adresse que tape un visiteur, et elle doit
  // lui montrer la vitrine du jeu, pas un formulaire de connexion. `/` reste le
  // menu du joueur une fois connecté.
  if (!user && !isPublicPath(request.nextUrl.pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = request.nextUrl.pathname === "/" ? "/landing" : "/login";
    return NextResponse.redirect(url);
  }

  // Redirect authenticated users away from login page
  if (user && request.nextUrl.pathname.startsWith("/login")) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  // `_vercel` : script et collecte de Vercel Web Analytics
  // (/_vercel/insights/*). Sans cette exclusion, un visiteur NON connecté —
  // précisément celui que la mesure d'audience doit compter — était renvoyé
  // vers /login au chargement du script.
  matcher: [
    "/((?!_next/static|_next/image|_vercel|favicon.ico|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mp4|mp3)$).*)",
  ],
};
