-- ============================================================================
-- NISAB (Al-Nisab AI) — Additive Migration 002
-- Adds official diagnostic experience columns without modifying or removing
-- any existing tables, constraints, rows, or RLS policies.
-- ============================================================================

-- 1. Extend public.stores with team size, tracking method, and digital tools budget
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS team_size TEXT CHECK (team_size IS NULL OR team_size IN ('solo', 'two_to_three', 'four_plus')),
  ADD COLUMN IF NOT EXISTS tracking_method TEXT CHECK (tracking_method IS NULL OR tracking_method IN ('paper_notebook', 'mobile_notes', 'excel_sheets', 'accounting_system')),
  ADD COLUMN IF NOT EXISTS monthly_tools_budget_tier TEXT CHECK (monthly_tools_budget_tier IS NULL OR monthly_tools_budget_tier IN ('free_only', 'under_30_usd', 'between_30_100_usd', 'over_100_usd')),
  ADD COLUMN IF NOT EXISTS monthly_tools_budget_usd NUMERIC(10, 2) CHECK (monthly_tools_budget_usd IS NULL OR monthly_tools_budget_usd >= 0);

-- 2. Extend public.diagnostic_sessions with official Smart Read, Maturity Breakdown,
-- BEFORE/AFTER Unit Economics comparison, and Top 3 Actionable Steps snapshots
ALTER TABLE public.diagnostic_sessions
  ADD COLUMN IF NOT EXISTS unit_example_json JSONB,
  ADD COLUMN IF NOT EXISTS before_after_json JSONB,
  ADD COLUMN IF NOT EXISTS smart_read_json JSONB,
  ADD COLUMN IF NOT EXISTS top_actions_json JSONB,
  ADD COLUMN IF NOT EXISTS maturity_breakdown_json JSONB;
