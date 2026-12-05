import { ImageResponse } from "next/og";

// Icône de l'application installée (écran d'accueil du téléphone), dessinée à
// la volée : le projet n'a pas encore d'icône d'illustrateur. Monogramme doré
// sur le fond du site — à remplacer par un vrai fichier le jour où il existe.
//
// L'adresse se termine par `.png` (/icone-app/192.png) : le proxy
// d'authentification laisse passer les images, et le manifeste comme l'écran
// d'accueil les demandent SANS session.
const TAILLES = new Set([180, 192, 512]);

export async function GET(_req: Request, { params }: { params: Promise<{ fichier: string }> }) {
  const { fichier } = await params;
  const taille = Number(fichier.replace(/\.png$/, ""));
  if (!fichier.endsWith(".png") || !TAILLES.has(taille)) return new Response("Not found", { status: 404 });
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
          background: "radial-gradient(circle at 50% 35%, #2a2145 0%, #08070f 72%)",
        }}
      >
        <div
          style={{
            display: "flex", alignItems: "center", justifyContent: "center",
            width: "74%", height: "74%", borderRadius: "50%",
            border: `${Math.max(2, Math.round(taille * 0.025))}px solid #c8a84e`,
            color: "#f4e09a", fontSize: taille * 0.36, fontWeight: 700, letterSpacing: -taille * 0.01,
            fontFamily: "serif",
          }}
        >
          AL
        </div>
      </div>
    ),
    { width: taille, height: taille, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}
