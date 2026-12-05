import type { MetadataRoute } from "next";

// Manifeste d'application : « Sur l'écran d'accueil » (iPhone) ou « Installer »
// (Android) ouvre alors le jeu SANS la barre du navigateur. Sur un téléphone en
// paysage, cette barre mange une part sensible des ~390 px de haut du plateau.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Armies of Legends",
    short_name: "Armies",
    description: "A fantasy collectible card game",
    start_url: "/",
    scope: "/",
    // Android : plein écran véritable. iOS ne connaît que « standalone » et s'y
    // replie de lui-même.
    display: "fullscreen",
    background_color: "#08070f",
    theme_color: "#08070f",
    icons: [
      { src: "/icone-app/192.png", sizes: "192x192", type: "image/png" },
      { src: "/icone-app/512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
