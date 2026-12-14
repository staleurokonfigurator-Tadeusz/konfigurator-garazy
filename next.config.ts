import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Polityka prywatności i cookies są podstronami WordPressa – stary adres na Vercelu przekierowuje tam.
  async redirects() {
    return [
      { source: "/polityka-prywatnosci", destination: "https://konfigurator.staleuro.pl/polityka-prywatnosci/", permanent: true },
      { source: "/polityka-cookies", destination: "https://konfigurator.staleuro.pl/polityka-cookies/", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: "/textures/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=604800, stale-while-revalidate=2592000",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
