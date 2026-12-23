/**
 * Proteção anti-cópia / anti-leitura-em-massa (PSCS).
 *
 * Objetivo honesto: usuário autorizado sempre consegue ver a tela e descrever
 * conceitos. Isto NÃO impede cópia manual. Eleva o custo da leitura rápida
 * automatizada (IA/headless varrendo telas e APIs) e deixa rastro auditável
 * por usuário/empresa (marca d'água + eventos de acesso anômalo).
 *
 * Limites generosos para não quebrar uso legítimo. Estado em memória por
 * instância (serverless): é uma primeira barreira, não um WAF distribuído.
 */

export const SENSITIVE_PREFIXES = [
  "/dashboard",
  "/operacional",
  "/dre",
  "/financeiro",
  "/cadastros",
  "/configuracoes",
  "/api/company",
  "/api/integrations",
  "/api/billing",
  "/api/core-ar",
  "/api/service-orders",
  "/api/freight",
  "/api/ocr",
  "/api/audit",
] as const;

export function isSensitivePath(pathname: string): boolean {
  return SENSITIVE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

const AUTOMATION_UA_PATTERNS = [
  "headlesschrome",
  "phantomjs",
  "selenium",
  "puppeteer",
  "playwright",
  "python-requests",
  "python-urllib",
  "scrapy",
  "curl/",
  "wget/",
  "go-http-client",
  "okhttp",
  "bot",
  "crawler",
  "spider",
] as const;

/** Sinal fraco isolado (nunca bloqueia sozinho): entra na auditoria. */
export function detectAutomation(userAgent: string | null | undefined): boolean {
  if (!userAgent) return true;
  const ua = userAgent.toLowerCase();
  return AUTOMATION_UA_PATTERNS.some((pattern) => ua.includes(pattern));
}

/** Hash estável (FNV-1a) — identificador rastreável, não é segredo. */
export function stableHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Marca d'água por sessão: liga tela/exportação a usuário + empresa + dia,
 * sem expor UUIDs. Quem vaza screenshot/arquivo carrega o token junto.
 */
export function watermarkToken(
  userId: string | null | undefined,
  companyId: string | null | undefined,
  day: string = new Date().toISOString().slice(0, 10)
): string {
  const a = stableHash(`${userId ?? "anon"}:${companyId ?? "-"}`).slice(0, 6);
  const b = stableHash(`${companyId ?? "-"}:${userId ?? "anon"}:${day}`).slice(0, 6);
  return `PSCS-${a}-${b}`;
}

export const PROPRIETARY_NOTICE =
  "Sistema proprietário PSCS. Uso autorizado não permite copiar, replicar ou reconstruir sua estrutura, telas ou regras.";

type Bucket = { timestamps: number[]; paths: Map<string, number> };

export type AccessEvaluation = {
  action: "allow" | "throttle";
  reasons: string[];
  retryAfterSec: number;
  requestCount: number;
  distinctPaths: number;
  automation: boolean;
};

export const ANTI_COPY_LIMITS = {
  /** Páginas sensíveis por usuário+IP por minuto (humano fica muito abaixo). */
  pagePerMinute: 90,
  /** Chamadas de API sensível por usuário+IP por minuto. */
  apiPerMinute: 240,
  /** Telas sensíveis distintas em 2 min = varredura do menu inteiro. */
  distinctPathsPer2Min: 24,
} as const;

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 5000;

function bucketFor(key: string): Bucket {
  let bucket = buckets.get(key);
  if (!bucket) {
    if (buckets.size >= MAX_BUCKETS) {
      const oldest = buckets.keys().next().value;
      if (oldest) buckets.delete(oldest);
    }
    bucket = { timestamps: [], paths: new Map() };
    buckets.set(key, bucket);
  }
  return bucket;
}

export function evaluateAccess(input: {
  userId: string;
  ip: string;
  pathname: string;
  userAgent: string | null | undefined;
  isPrefetch?: boolean;
  now?: number;
}): AccessEvaluation {
  const now = input.now ?? Date.now();
  const automation = detectAutomation(input.userAgent);
  const isApi = input.pathname.startsWith("/api/");
  const limit = isApi ? ANTI_COPY_LIMITS.apiPerMinute : ANTI_COPY_LIMITS.pagePerMinute;

  // Prefetch do Next (links do menu) não é navegação: não conta, senão todo
  // usuário legítimo pareceria estar varrendo o sistema ao abrir uma tela.
  if (input.isPrefetch) {
    return {
      action: "allow",
      reasons: automation ? ["automation-ua-prefetch"] : [],
      retryAfterSec: 0,
      requestCount: 0,
      distinctPaths: 0,
      automation,
    };
  }

  const bucket = bucketFor(`${input.userId}:${input.ip}:${isApi ? "api" : "page"}`);
  bucket.timestamps = bucket.timestamps.filter((t) => now - t < 60_000);
  bucket.timestamps.push(now);

  for (const [path, seenAt] of bucket.paths) {
    if (now - seenAt >= 120_000) bucket.paths.delete(path);
  }
  if (!isApi) bucket.paths.set(input.pathname, now);

  const reasons: string[] = [];
  if (automation) reasons.push("automation-ua");
  if (bucket.timestamps.length > limit) reasons.push("rate-limit");
  if (!isApi && bucket.paths.size > ANTI_COPY_LIMITS.distinctPathsPer2Min) {
    reasons.push("bulk-screen-scan");
  }

  const throttled = reasons.includes("rate-limit") || reasons.includes("bulk-screen-scan");
  return {
    action: throttled ? "throttle" : "allow",
    reasons,
    retryAfterSec: throttled ? 60 : 0,
    requestCount: bucket.timestamps.length,
    distinctPaths: bucket.paths.size,
    automation,
  };
}

/** Somente para testes. */
export function resetAntiCopyState(): void {
  buckets.clear();
}
