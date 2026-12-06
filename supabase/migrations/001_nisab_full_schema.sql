-- ============================================================================
-- NISAB (Al-Nisab AI) — Additive, Non-Destructive Supabase PostgreSQL Schema
-- Covers: Stores, Diagnostic Sessions, Financial Periods, Financial Analyses,
-- Evaluation Results, AI Diagnostic Findings, Detected Problems, Chat & Plans.
-- All tables enforce Row Level Security (RLS) scoped to authenticated user_id.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Stores
CREATE TABLE IF NOT EXISTS public.stores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  store_name TEXT NOT NULL DEFAULT 'متجر بدون اسم محدد',
  sector TEXT NOT NULL CHECK (
    sector IN (
      'fashion_apparel',
      'electronics',
      'beauty_care',
      'food_beverage',
      'digital_products',
      'home_lifestyle',
      'services',
      'other'
    )
  ),
  primary_channel TEXT NOT NULL CHECK (
    primary_channel IN ('social_dm', 'marketplace', 'standalone_store', 'omnichannel')
  ),
  currency_code TEXT NOT NULL DEFAULT 'SAR',
  tax_rate_percent NUMERIC(5, 2) CHECK (tax_rate_percent IS NULL OR (tax_rate_percent >= 0 AND tax_rate_percent <= 100)),
  accounting_method TEXT NOT NULL DEFAULT 'unspecified' CHECK (
    accounting_method IN ('cash', 'accrual', 'unspecified')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id)
);

CREATE INDEX IF NOT EXISTS idx_stores_user_id ON public.stores(user_id);
CREATE INDEX IF NOT EXISTS idx_stores_session_id ON public.stores(session_id);

-- 2. Diagnostic Sessions (Preserves historical submissions)
CREATE TABLE IF NOT EXISTS public.diagnostic_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  answers_json JSONB NOT NULL,
  conversational_state_json JSONB,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('in_progress', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_diagnostic_sessions_store_id ON public.diagnostic_sessions(store_id);
CREATE INDEX IF NOT EXISTS idx_diagnostic_sessions_user_id ON public.diagnostic_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_diagnostic_sessions_session_id ON public.diagnostic_sessions(session_id);

-- 3. Financial Periods (Historical Revenue, COGS, OPEX, Orders for cross-period comparison)
CREATE TABLE IF NOT EXISTS public.financial_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  diagnostic_session_id UUID REFERENCES public.diagnostic_sessions(id) ON DELETE SET NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  period_label TEXT NOT NULL,
  period_start DATE,
  period_end DATE,
  revenue NUMERIC(14, 2) CHECK (revenue IS NULL OR revenue >= 0),
  cogs NUMERIC(14, 2) CHECK (cogs IS NULL OR cogs >= 0),
  estimated_cogs_percent NUMERIC(5, 2) CHECK (estimated_cogs_percent IS NULL OR (estimated_cogs_percent >= 0 AND estimated_cogs_percent <= 100)),
  fixed_opex NUMERIC(14, 2) CHECK (fixed_opex IS NULL OR fixed_opex >= 0),
  marketing_spend NUMERIC(14, 2) CHECK (marketing_spend IS NULL OR marketing_spend >= 0),
  orders_count INTEGER CHECK (orders_count IS NULL OR orders_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_financial_periods_store_created ON public.financial_periods(store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_financial_periods_user_id ON public.financial_periods(user_id);

-- 4. Financial Analyses (Verified calculations, margins, break-even, period comparisons, risks)
CREATE TABLE IF NOT EXISTS public.financial_analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  diagnostic_session_id UUID NOT NULL REFERENCES public.diagnostic_sessions(id) ON DELETE CASCADE,
  financial_period_id UUID REFERENCES public.financial_periods(id) ON DELETE SET NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  data_completeness_percent INTEGER NOT NULL CHECK (data_completeness_percent >= 0 AND data_completeness_percent <= 100),
  has_sufficient_financial_data BOOLEAN NOT NULL DEFAULT FALSE,
  metrics_json JSONB NOT NULL,
  period_comparison_json JSONB,
  risks_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  missing_information_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  insights_ar JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_financial_analyses_store_id ON public.financial_analyses(store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_financial_analyses_session ON public.financial_analyses(diagnostic_session_id);

-- 5. Evaluation Results (7 Weighted Pillars + Insufficient Data Gate)
CREATE TABLE IF NOT EXISTS public.evaluation_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  diagnostic_session_id UUID NOT NULL REFERENCES public.diagnostic_sessions(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  evaluation_status TEXT NOT NULL CHECK (evaluation_status IN ('complete', 'provisional', 'insufficient_data')),
  final_score INTEGER CHECK (final_score IS NULL OR (final_score >= 0 AND final_score <= 100)),
  coverage_percent INTEGER NOT NULL CHECK (coverage_percent >= 0 AND coverage_percent <= 100),
  overall_confidence TEXT NOT NULL CHECK (overall_confidence IN ('high', 'medium', 'low')),
  rating_label_ar TEXT NOT NULL,
  pillars_json JSONB NOT NULL,
  blocking_missing_data_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_evaluation_results_store_id ON public.evaluation_results(store_id, created_at DESC);

-- 6. AI Diagnostic Findings (8 Conversational Categories with Evidence & Confidence)
CREATE TABLE IF NOT EXISTS public.ai_diagnostic_findings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE,
  diagnostic_session_id UUID REFERENCES public.diagnostic_sessions(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  finding_key TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN (
      'declining_sales',
      'low_profitability',
      'high_operating_expenses',
      'poor_inventory_management',
      'weak_customer_retention',
      'ineffective_marketing',
      'pricing_problems',
      'operational_inefficiencies'
    )
  ),
  title_ar TEXT NOT NULL,
  evidence_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  explanation_ar TEXT NOT NULL,
  confidence_level TEXT NOT NULL CHECK (confidence_level IN ('high', 'medium', 'low')),
  is_fact_verified BOOLEAN NOT NULL DEFAULT FALSE,
  missing_information_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  follow_up_questions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, finding_key)
);

CREATE INDEX IF NOT EXISTS idx_ai_findings_session_id ON public.ai_diagnostic_findings(session_id);

-- 7. Detected Business Problems (9 Domains + Root Causes + Relationships)
CREATE TABLE IF NOT EXISTS public.detected_problems (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  diagnostic_session_id UUID NOT NULL REFERENCES public.diagnostic_sessions(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  problem_code TEXT NOT NULL,
  domain TEXT NOT NULL CHECK (
    domain IN (
      'sales_revenue',
      'profitability_financial',
      'expenses_cashflow',
      'inventory_management',
      'customer_retention',
      'marketing_effectiveness',
      'pricing_strategy',
      'operational_efficiency',
      'growth_sustainability'
    )
  ),
  title_ar TEXT NOT NULL,
  symptom_summary_ar TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low')),
  severity_score INTEGER NOT NULL CHECK (severity_score >= 0 AND severity_score <= 100),
  confidence_level TEXT NOT NULL CHECK (confidence_level IN ('high', 'medium', 'low')),
  business_impact_ar TEXT NOT NULL,
  root_causes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  supporting_evidence_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  missing_information_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  relationships_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_detected_problems_store_id ON public.detected_problems(store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_detected_problems_diagnostic_session ON public.detected_problems(diagnostic_session_id);

-- ============================================================================
-- Row Level Security (RLS) Policies — Strict Per-User Data Isolation
-- Backend uses SUPABASE_SERVICE_ROLE_KEY strictly server-side when persisting
-- scoped by authenticated user_id or verified session_id.
-- ============================================================================

ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diagnostic_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evaluation_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_diagnostic_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.detected_problems ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "stores_owner_select" ON public.stores;
CREATE POLICY "stores_owner_select" ON public.stores FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "stores_owner_insert" ON public.stores;
CREATE POLICY "stores_owner_insert" ON public.stores FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "stores_owner_update" ON public.stores;
CREATE POLICY "stores_owner_update" ON public.stores FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "diagnostic_sessions_owner_all" ON public.diagnostic_sessions;
CREATE POLICY "diagnostic_sessions_owner_all" ON public.diagnostic_sessions FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "financial_periods_owner_all" ON public.financial_periods;
CREATE POLICY "financial_periods_owner_all" ON public.financial_periods FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "financial_analyses_owner_all" ON public.financial_analyses;
CREATE POLICY "financial_analyses_owner_all" ON public.financial_analyses FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "evaluation_results_owner_all" ON public.evaluation_results;
CREATE POLICY "evaluation_results_owner_all" ON public.evaluation_results FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "ai_findings_owner_all" ON public.ai_diagnostic_findings;
CREATE POLICY "ai_findings_owner_all" ON public.ai_diagnostic_findings FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "detected_problems_owner_all" ON public.detected_problems;
CREATE POLICY "detected_problems_owner_all" ON public.detected_problems FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
