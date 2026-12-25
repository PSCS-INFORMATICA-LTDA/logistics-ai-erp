import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { resolveAuthEntryRedirect } from "@/lib/auth/recovery-redirect";
import {
  resolveApiAccess,
  resolveForbiddenRedirect,
  resolvePostLoginPath,
} from "@/lib/access-server";
import { evaluateAccess, isSensitivePath, watermarkToken } from "@/lib/anti-copy";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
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

  // Anti-cópia: leitura em massa/automação em rotas autenticadas sensíveis.
  // Limites generosos; prefetch do menu não conta. Anomalia gera auditoria
  // (log estruturado + tabela security_access_events quando a migration 086
  // estiver aplicada — sem ela, degrada só para o log, sem quebrar a rota).
  if (user && isSensitivePath(request.nextUrl.pathname)) {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const evaluation = evaluateAccess({
      userId: user.id,
      ip,
      pathname: request.nextUrl.pathname,
      userAgent: request.headers.get("user-agent"),
      isPrefetch:
        request.headers.get("next-router-prefetch") === "1" ||
        request.headers.get("purpose") === "prefetch",
    });

    if (evaluation.reasons.length > 0) {
      const companyId = request.cookies.get("pscs_one_mapped_company_id")?.value ?? null;
      const event = {
        type: "pscs.anti_copy",
        user_id: user.id,
        company_id: companyId,
        watermark: watermarkToken(user.id, companyId),
        path: request.nextUrl.pathname,
        reasons: evaluation.reasons,
        request_count: evaluation.requestCount,
        distinct_paths: evaluation.distinctPaths,
        automation: evaluation.automation,
        user_agent: request.headers.get("user-agent"),
      };
      console.warn(JSON.stringify(event));
      if (evaluation.action === "throttle" || evaluation.automation) {
        try {
          await supabase.from("security_access_events").insert({
            user_id: user.id,
            company_id: companyId,
            event_type: evaluation.action === "throttle" ? "throttled" : "automation_ua",
            path: request.nextUrl.pathname,
            reasons: evaluation.reasons,
            request_count: evaluation.requestCount,
            distinct_paths: evaluation.distinctPaths,
            watermark: event.watermark,
            user_agent: event.user_agent,
          });
        } catch {
          // Migration 086 ainda não aplicada neste ambiente: segue só com log.
        }
      }
    }

    if (evaluation.action === "throttle") {
      return NextResponse.json(
        {
          error:
            "Muitas leituras em pouco tempo. Aguarde um minuto e continue usando o sistema normalmente.",
        },
        {
          status: 429,
          headers: { "Retry-After": String(evaluation.retryAfterSec) },
        }
      );
    }
  }

  const authEntry = resolveAuthEntryRedirect({
    requestUrl: request.url,
    existingSession: Boolean(user),
  });
  if (authEntry) {
    return NextResponse.redirect(authEntry.location);
  }

  const isAuthPage = request.nextUrl.pathname.startsWith("/login");
  const isPasswordLoginApi = request.nextUrl.pathname === "/api/auth/password";
  const isAuthFlowPage =
    request.nextUrl.pathname.startsWith("/auth/callback") ||
    request.nextUrl.pathname.startsWith("/auth/pscs-one") ||
    request.nextUrl.pathname.startsWith("/auth/redefinir-senha");
  const isSetupPage = request.nextUrl.pathname.startsWith("/setup");
  const isPublicProposal = request.nextUrl.pathname.startsWith("/proposta/");
  const isPublicDriverAssignment = request.nextUrl.pathname.startsWith("/designacao/");
  const isPublicPatioTicket = request.nextUrl.pathname.startsWith("/ticket/");
  const isBillingWebhook = request.nextUrl.pathname.startsWith("/api/billing/webhook");

  if (
    !user &&
    !isAuthPage &&
    !isPasswordLoginApi &&
    !isAuthFlowPage &&
    !isPublicProposal &&
    !isPublicDriverAssignment &&
    !isPublicPatioTicket &&
    !isBillingWebhook
  ) {
    const url = request.nextUrl.clone();
    const next = `${request.nextUrl.pathname}${request.nextUrl.search}`;
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", next);
    return NextResponse.redirect(url);
  }

  const mappedCompanyId = request.cookies.get("pscs_one_mapped_company_id")?.value ?? null;

  const keepRecoveryLogin = request.nextUrl.searchParams.get("recovery") === "1";

  if (user && isAuthPage && !keepRecoveryLogin) {
    const next = request.nextUrl.searchParams.get("next");
    if (next?.startsWith("/")) {
      const forbidden = await resolveForbiddenRedirect(supabase, user.id, next, mappedCompanyId);
      const dest = forbidden ?? next;
      return NextResponse.redirect(new URL(dest, request.nextUrl.origin));
    }
    const url = request.nextUrl.clone();
    url.pathname = await resolvePostLoginPath(supabase, user.id, mappedCompanyId);
    url.search = "";
    return NextResponse.redirect(url);
  }

  // Em /auth/redefinir-senha o usuário chega autenticado pelo link de e-mail — não redirecionar.
  if (user && !isSetupPage && !isAuthPage && !isAuthFlowPage) {
    const { count } = await supabase
      .from("company_members")
      .select("*", { count: "exact", head: true })
      .eq("user_id", user.id);

    if (count === 0) {
      const url = request.nextUrl.clone();
      url.pathname = "/setup";
      return NextResponse.redirect(url);
    }

    const pathname = request.nextUrl.pathname;
    if (pathname.startsWith("/api/") && !isBillingWebhook) {
      const apiAccess = await resolveApiAccess(supabase, user.id, pathname, mappedCompanyId);
      if (apiAccess === "deny") {
        return NextResponse.json(
          { error: "Sem permissão para esta operação." },
          { status: 403 },
        );
      }
    }

    if (
      !pathname.startsWith("/api/") &&
      !isPublicProposal &&
      !isPublicDriverAssignment
    ) {
      const forbiddenTo = await resolveForbiddenRedirect(
        supabase,
        user.id,
        pathname,
        mappedCompanyId,
      );
      if (forbiddenTo && forbiddenTo !== pathname) {
        const url = request.nextUrl.clone();
        url.pathname = forbiddenTo;
        url.search = "";
        return NextResponse.redirect(url);
      }
    }
  }

  return supabaseResponse;
}
