import type { NextConfig } from "next";

/** Prevent Vercel CDN from serving stale HTML that references outdated /_next/static chunks. */
const noStoreHtmlHeaders = [
  { key: "Cache-Control", value: "no-store, must-revalidate" },
  { key: "CDN-Cache-Control", value: "no-store" },
  { key: "Vercel-CDN-Cache-Control", value: "no-store" },
];

/**
 * Headers de segurança / anti-cópia (PSCS).
 * CSP vai em report-only nesta primeira etapa: o app usa Supabase, Asaas,
 * Google Vision/QualP/CIOT e OCR no browser; uma CSP bloqueante sem período
 * de observação pode quebrar integrações em produção. Depois de observar os
 * relatórios, promover para Content-Security-Policy bloqueante.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(), geolocation=(self), payment=(self)",
  },
  { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
  {
    key: "Content-Security-Policy-Report-Only",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self' https: wss:",
      "worker-src 'self' blob:",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self' https:",
      "object-src 'none'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  // Nunca publicar source maps de produção: eles entregam o código-fonte
  // original (estrutura, nomes, comentários) a qualquer visitante.
  productionBrowserSourceMaps: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        source: "/((?!_next/static|_next/image|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico)$).*)",
        headers: noStoreHtmlHeaders,
      },
    ];
  },
};

export default nextConfig;
