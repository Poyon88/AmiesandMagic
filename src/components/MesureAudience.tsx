import Script from "next/script";

// Mesure d'audience Vercel Web Analytics, SANS cookie ni stockage sur
// l'appareil : pages vues, provenance, pays, type d'appareil, en agrégé.
//
// Chargée par balise plutôt que par le paquet `@vercel/analytics` : ses
// dépendances optionnelles (SvelteKit) entrent en conflit avec le Vite du
// projet et feraient échouer `npm install`.
//
// `/_vercel/insights/script.js` n'existe que sur un déploiement Vercel où
// Web Analytics est ACTIVÉ (tableau de bord du projet → Analytics). D'où la
// garde : rien n'est chargé en local ni sur les déploiements de prévisualisation.
//
// ⚠️ La page Cookies (`src/content/legal/cookies.ts`) décrit cet outil. Le
// remplacer par un outil qui dépose un cookie oblige à recueillir le
// consentement AVANT, donc à ajouter un bandeau.
export default function MesureAudience() {
  if (process.env.VERCEL_ENV !== "production") return null;
  return (
    <>
      <Script id="vercel-analytics-file" strategy="afterInteractive">
        {`window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };`}
      </Script>
      <Script src="/_vercel/insights/script.js" strategy="afterInteractive" />
    </>
  );
}
