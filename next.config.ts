import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { withSentryConfig } from "@sentry/nextjs/config";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  images: {
    formats: ["image/avif", "image/webp"],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384, 512, 750, 1024],
    qualities: [75, 90, 100],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "hndskftqdudknsvdunjc.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
  serverExternalPackages: [],
  experimental: {
    serverActions: {
      bodySizeLimit: "20mb",
    },
  },
  // Durcissement HTTP de base (hors CSP, laissée à part car elle nécessite des
  // tests sur les origines Supabase/3D/framer). Ces en-têtes sont sûrs par
  // défaut : anti-clickjacking, anti-MIME-sniffing, HSTS, politique de referrer.
  // Anciennes adresses d'avant le renommage faction → alliance (2026-12) :
  // liens partagés, favoris et e-mails continuent d'aboutir.
  async redirects() {
    return [
      // L'alliance d'id `LegionsDechues` s'appelait `Elfes Noirs` jusqu'au 2026-12-28.
      { source: "/alliances/elfes-noirs", destination: "/alliances/legions-dechues", permanent: true },
      { source: "/factions/elfes-noirs", destination: "/alliances/legions-dechues", permanent: true },
      { source: "/factions/:slug*", destination: "/alliances/:slug*", permanent: true },
      { source: "/onboarding/faction", destination: "/onboarding/alliance", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
        ],
      },
    ];
  },
};

// Suivi d'erreurs Sentry. L'envoi des source maps (traces lisibles) n'a lieu
// que si SENTRY_AUTH_TOKEN, SENTRY_ORG et SENTRY_PROJECT sont définis au build
// (variables Vercel) ; sans eux, le build passe et les traces restent minifiées.
export default withSentryConfig(withNextIntl(nextConfig), {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  telemetry: false,
});
