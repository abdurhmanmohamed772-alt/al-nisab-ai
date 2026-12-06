-- ============================================================================
-- NISAB (Al-Nisab AI) — Additive Migration 003
-- Full User Ownership, Auth Profiles, Chat/Draft/Plan Tables, Guest Claim
-- Tracking, and Strict Row Level Security (RLS) Policies.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Align diagnostic_sessions columns & status constraint with application pipeline
ALTER TABLE public.diagnostic_sessions
  ADD COLUMN IF NOT EXISTS original_answers_json JSONB,
  ADD COLUMN IF NOT EXISTS integrity_report_json JSONB;

DO $$
DECLARE
  constraint_rec RECORD;
BEGIN
  FOR constraint_rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.diagnostic_sessions'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.diagnostic_sessions DROP CONSTRAINT %I', constraint_rec.conname);
  END LOOP;
END $$;

ALTER TABLE public.diagnostic_sessions
  ADD CONSTRAINT diagnostic_sessions_status_check
  CHECK (status IN ('in_progress', 'completed', 'paused_pending_confirmation'));

-- 2. User Profiles (1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  store_name TEXT NOT NULL DEFAULT '',
  auth_provider TEXT NOT NULL DEFAULT 'email' CHECK (auth_provider IN ('email', 'google')),
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_profiles_email ON public.user_profiles(LOWER(email));

-- 3. Diagnostic Drafts (In-progress wizard persistence scoped by user_id / session_id)
CREATE TABLE IF NOT EXISTS public.diagnostic_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL UNIQUE,
  step_index INTEGER NOT NULL CHECK (step_index >= 0 AND step_index <= 5),
  answers_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_diagnostic_drafts_user_id ON public.diagnostic_drafts(user_id);

-- 4. Persisted Advisor Chat Messages (Strictly isolated per authenticated user_id)
CREATE TABLE IF NOT EXISTS public.chat_messages (
  id TEXT PRIMARY KEY,
  store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  model TEXT,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  client_request_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_user_created ON public.chat_messages(user_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_session_created ON public.chat_messages(session_id, created_at ASC);

-- 5. 7-Day Execution Plan Progress
CREATE TABLE IF NOT EXISTS public.plan_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL UNIQUE,
  completed_days JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_plan_progress_user_id ON public.plan_progress(user_id);

-- 6. Guest Session Ownership Claim Ledger (prevents cross-user hijacking or duplicate claim)
CREATE TABLE IF NOT EXISTS public.guest_session_claims (
  session_id TEXT PRIMARY KEY,
  claimed_by_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_guest_session_claims_user ON public.guest_session_claims(claimed_by_user_id);

-- ============================================================================
-- Strict Row Level Security (RLS) across ALL user-owned tables
-- Anonymous clients have zero direct read/write policies.
-- Authenticated clients can ONLY access rows where auth.uid() = user_id.
-- Server-side endpoints use SUPABASE_SERVICE_ROLE_KEY ONLY after verifying the
-- caller's Supabase JWT or guest session secret.
-- ============================================================================

ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diagnostic_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evaluation_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_diagnostic_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.detected_problems ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diagnostic_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_session_claims ENABLE ROW LEVEL SECURITY;

-- Stores (add missing DELETE + tighten to TO authenticated + auth.uid() IS NOT NULL)
DROP POLICY IF EXISTS "stores_owner_select" ON public.stores;
CREATE POLICY "stores_owner_select" ON public.stores
  FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.uid() = user_id);

DROP POLICY IF EXISTS "stores_owner_insert" ON public.stores;
CREATE POLICY "stores_owner_insert" ON public.stores
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

DROP POLICY IF EXISTS "stores_owner_update" ON public.stores;
CREATE POLICY "stores_owner_update" ON public.stores
  FOR UPDATE TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

DROP POLICY IF EXISTS "stores_owner_delete" ON public.stores;
CREATE POLICY "stores_owner_delete" ON public.stores
  FOR DELETE TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.uid() = user_id);

-- Diagnostic Sessions
DROP POLICY IF EXISTS "diagnostic_sessions_owner_all" ON public.diagnostic_sessions;
CREATE POLICY "diagnostic_sessions_owner_all" ON public.diagnostic_sessions
  FOR ALL TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

-- Financial Periods
DROP POLICY IF EXISTS "financial_periods_owner_all" ON public.financial_periods;
CREATE POLICY "financial_periods_owner_all" ON public.financial_periods
  FOR ALL TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

-- Financial Analyses
DROP POLICY IF EXISTS "financial_analyses_owner_all" ON public.financial_analyses;
CREATE POLICY "financial_analyses_owner_all" ON public.financial_analyses
  FOR ALL TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

-- Evaluation Results
DROP POLICY IF EXISTS "evaluation_results_owner_all" ON public.evaluation_results;
CREATE POLICY "evaluation_results_owner_all" ON public.evaluation_results
  FOR ALL TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

-- AI Diagnostic Findings
DROP POLICY IF EXISTS "ai_findings_owner_all" ON public.ai_diagnostic_findings;
CREATE POLICY "ai_findings_owner_all" ON public.ai_diagnostic_findings
  FOR ALL TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

-- Detected Problems
DROP POLICY IF EXISTS "detected_problems_owner_all" ON public.detected_problems;
CREATE POLICY "detected_problems_owner_all" ON public.detected_problems
  FOR ALL TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

-- User Profiles
DROP POLICY IF EXISTS "user_profiles_owner_select" ON public.user_profiles;
CREATE POLICY "user_profiles_owner_select" ON public.user_profiles
  FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.uid() = id);

DROP POLICY IF EXISTS "user_profiles_owner_insert" ON public.user_profiles;
CREATE POLICY "user_profiles_owner_insert" ON public.user_profiles
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = id);

DROP POLICY IF EXISTS "user_profiles_owner_update" ON public.user_profiles;
CREATE POLICY "user_profiles_owner_update" ON public.user_profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.uid() = id)
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = id);

-- Diagnostic Drafts
DROP POLICY IF EXISTS "diagnostic_drafts_owner_all" ON public.diagnostic_drafts;
CREATE POLICY "diagnostic_drafts_owner_all" ON public.diagnostic_drafts
  FOR ALL TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

-- Chat Messages
DROP POLICY IF EXISTS "chat_messages_owner_all" ON public.chat_messages;
CREATE POLICY "chat_messages_owner_all" ON public.chat_messages
  FOR ALL TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

-- Plan Progress
DROP POLICY IF EXISTS "plan_progress_owner_all" ON public.plan_progress;
CREATE POLICY "plan_progress_owner_all" ON public.plan_progress
  FOR ALL TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

-- Guest Session Claims (read-only for the user who claimed it; writes done server-side only)
DROP POLICY IF EXISTS "guest_claims_owner_select" ON public.guest_session_claims;
CREATE POLICY "guest_claims_owner_select" ON public.guest_session_claims
  FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.uid() = claimed_by_user_id);
