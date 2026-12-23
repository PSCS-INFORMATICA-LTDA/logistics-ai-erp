-- GRX Management — Auditoria de acesso anômalo (anti-cópia / leitura em massa)
-- Migration: 086_security_access_events.sql
-- Somente aditiva. O app degrada para log estruturado enquanto ela não
-- estiver aplicada neste ambiente; nenhuma rota depende dela para funcionar.

CREATE TABLE IF NOT EXISTS public.security_access_events (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    occurred_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    user_id         UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    company_id      UUID REFERENCES public.companies(id) ON DELETE SET NULL,
    event_type      TEXT NOT NULL CHECK (event_type IN ('throttled', 'automation_ua')),
    path            TEXT,
    reasons         JSONB,
    request_count   INTEGER,
    distinct_paths  INTEGER,
    watermark       TEXT,
    user_agent      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.security_access_events IS
  'Rastro de leitura em massa/automacao por usuario/empresa. Insert do proprio usuario; leitura admin da empresa ou do proprio usuario. Sem update/delete.';

CREATE INDEX IF NOT EXISTS idx_security_access_events_user_occurred
  ON public.security_access_events (user_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_security_access_events_company_occurred
  ON public.security_access_events (company_id, occurred_at DESC);

ALTER TABLE public.security_access_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS security_access_events_insert ON public.security_access_events;
CREATE POLICY security_access_events_insert ON public.security_access_events
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS security_access_events_select ON public.security_access_events;
CREATE POLICY security_access_events_select ON public.security_access_events
  FOR SELECT
  USING (
    auth.uid() = user_id
    OR (company_id IS NOT NULL AND public.auth_user_is_company_admin(company_id))
  );

-- Sem UPDATE/DELETE — log imutavel via RLS (nenhuma policy).
