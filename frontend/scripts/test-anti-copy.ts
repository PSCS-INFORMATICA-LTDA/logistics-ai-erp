/**
 * Testes da protecao anti-copia (logica pura, sem rede/banco).
 * Run: npx tsx --test scripts/test-anti-copy.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  ANTI_COPY_LIMITS,
  detectAutomation,
  evaluateAccess,
  isSensitivePath,
  resetAntiCopyState,
  watermarkToken,
} from "../src/lib/anti-copy";

test("rotas sensiveis x publicas", () => {
  assert.equal(isSensitivePath("/dashboard"), true);
  assert.equal(isSensitivePath("/configuracoes/usuarios"), true);
  assert.equal(isSensitivePath("/api/company/members/invite"), true);
  assert.equal(isSensitivePath("/login"), false);
  assert.equal(isSensitivePath("/proposta/abc"), false);
  assert.equal(isSensitivePath("/ticket/abc"), false);
});

test("deteccao de automacao por user-agent", () => {
  assert.equal(detectAutomation("Mozilla/5.0 HeadlessChrome/120"), true);
  assert.equal(detectAutomation("python-requests/2.31"), true);
  assert.equal(detectAutomation(null), true);
  assert.equal(
    detectAutomation("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/605.1"),
    false
  );
});

test("marca dagua estavel por sessao e diferente entre usuarios", () => {
  const a = watermarkToken("user-1", "company-1", "2026-12-23");
  assert.equal(a, watermarkToken("user-1", "company-1", "2026-12-23"));
  assert.notEqual(a, watermarkToken("user-2", "company-1", "2026-12-23"));
  assert.match(a, /^PSCS-[0-9a-f]{6}-[0-9a-f]{6}$/);
});

test("uso legitimo nao e limitado; prefetch nao conta", () => {
  resetAntiCopyState();
  const now = 1_000_000;
  for (let i = 0; i < 30; i += 1) {
    const r = evaluateAccess({
      userId: "u1",
      ip: "1.2.3.4",
      pathname: "/dashboard",
      userAgent: "Mozilla/5.0 Safari",
      isPrefetch: true,
      now: now + i,
    });
    assert.equal(r.action, "allow");
  }
  const normal = evaluateAccess({
    userId: "u1",
    ip: "1.2.3.4",
    pathname: "/dashboard",
    userAgent: "Mozilla/5.0 Safari",
    now,
  });
  assert.equal(normal.action, "allow");
  assert.equal(normal.requestCount, 1);
});

test("varredura de muitas telas distintas e limitada", () => {
  resetAntiCopyState();
  const now = 2_000_000;
  let last = evaluateAccess({
    userId: "scanner",
    ip: "5.6.7.8",
    pathname: "/dashboard",
    userAgent: "Mozilla/5.0 HeadlessChrome",
    now,
  });
  for (let i = 0; i <= ANTI_COPY_LIMITS.distinctPathsPer2Min; i += 1) {
    last = evaluateAccess({
      userId: "scanner",
      ip: "5.6.7.8",
      pathname: `/cadastros/tela-${i}`,
      userAgent: "Mozilla/5.0 HeadlessChrome",
      now: now + i * 1000,
    });
  }
  assert.equal(last.action, "throttle");
  assert.ok(last.reasons.includes("bulk-screen-scan"));
  assert.ok(last.reasons.includes("automation-ua"));
  assert.equal(last.retryAfterSec, 60);
});

test("rajada de API acima do limite e limitada", () => {
  resetAntiCopyState();
  const now = 3_000_000;
  let last = evaluateAccess({
    userId: "u2",
    ip: "9.9.9.9",
    pathname: "/api/integrations/status",
    userAgent: "Mozilla/5.0 Safari",
    now,
  });
  for (let i = 0; i < ANTI_COPY_LIMITS.apiPerMinute; i += 1) {
    last = evaluateAccess({
      userId: "u2",
      ip: "9.9.9.9",
      pathname: "/api/integrations/status",
      userAgent: "Mozilla/5.0 Safari",
      now: now + i,
    });
  }
  assert.equal(last.action, "throttle");
  assert.ok(last.reasons.includes("rate-limit"));
});
