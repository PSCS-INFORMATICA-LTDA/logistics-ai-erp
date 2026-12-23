"use client";

import { useEffect, useState } from "react";
import { useCompany } from "@/lib/company-context";
import { createClient } from "@/lib/supabase/client";
import { PROPRIETARY_NOTICE, watermarkToken } from "@/lib/anti-copy";

/**
 * Marca d'água invisível/discreta por sessão (usuário + empresa + dia).
 * Não polui o visual; screenshot, HTML copiado ou exportação carregam o
 * token que identifica a sessão de origem.
 */
export function SessionWatermark() {
  const { companyId } = useCompany();
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      if (!cancelled && data.user) {
        setToken(watermarkToken(data.user.id, companyId));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [companyId]);

  if (!token) return null;

  return (
    <>
      <div
        aria-hidden="true"
        data-pscs-watermark={token}
        className="pointer-events-none fixed inset-0 z-50 overflow-hidden select-none"
      >
        <div
          className="absolute inset-0 flex flex-wrap content-around justify-around gap-24 p-10 text-[11px] font-medium tracking-widest text-slate-900"
          style={{ opacity: 0.035, transform: "rotate(-18deg) scale(1.4)" }}
        >
          {Array.from({ length: 12 }).map((_, i) => (
            <span key={i}>{token}</span>
          ))}
        </div>
      </div>
      <p className="mt-6 text-center text-[11px] text-slate-400">
        © PSCS Informática LTDA — {PROPRIETARY_NOTICE} Sessão {token}.
      </p>
    </>
  );
}
