import type { NextConfig } from "next";

// En production, Nginx envoie déjà /api et /sanctum à Laravel, et /app à Reverb. Ailleurs, Next.js les relaie :
// le navigateur ne voit qu'une seule origine, ce qu'exige le cookie de session.
const api = process.env.API_ORIGIN ?? "http://localhost:8000";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
  output: "standalone", // image Docker sans node_modules complet
  async rewrites() {
    return [
      ...["/api/:path*", "/sanctum/:path*"].map((source) => ({ source, destination: `${api}${source}` })),
      { source: "/app/:path*", destination: `${process.env.REVERB_ORIGIN ?? "http://localhost:8080"}/app/:path*` }, // temps réel
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
