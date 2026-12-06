/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type QuestionId =
  | 'business_profile'
  | 'sales_revenue'
  | 'cogs_pricing'
  | 'operating_expenses'
  | 'operations_management'
  | 'budget_capacity';

export type BusinessSector =
  | 'fashion_apparel'
  | 'electronics'
  | 'beauty_care'
  | 'food_beverage'
  | 'digital_products'
  | 'home_lifestyle'
  | 'services'
  | 'other';

export type SalesChannel =
  | 'social_dm'
  | 'marketplace'
  | 'standalone_store'
  | 'omnichannel';

export type PricingMethod =
  | 'cost_plus_margin'
  | 'value_and_margin'
  | 'competitor_matching'
  | 'intuitive_guess'
  | 'unknown';

export type OperationsSystem =
  | 'manual_chat'
  | 'spreadsheets'
  | 'ecommerce_platform'
  | 'integrated_erp';

export type AccountingLevel =
  | 'none'
  | 'basic_notes'
  | 'structured_sheets'
  | 'accounting_software';

export type AutomationLevel = 'manual' | 'semi_automated' | 'automated';

export type PrimaryGoal =
  | 'increase_net_profit'
  | 'fix_pricing_and_costs'
  | 'grow_sales'
  | 'automate_operations';

export type TeamSizeOption = 'solo' | 'two_to_three' | 'four_plus';

export type TrackingMethod =
  | 'paper_notebook'
  | 'mobile_notes'
  | 'excel_sheets'
  | 'accounting_system';

export type CostInclusionScope =
  | 'goods_and_packaging_only'
  | 'includes_delivery'
  | 'includes_all_ads_and_waste'
  | 'unknown';

export type CashflowClarity =
  | 'knows_exact_net_profit'
  | 'rough_estimate'
  | 'good_sales_disappearing_cash';

export type GrowthBarrier =
  | 'lack_of_marketing_knowledge'
  | 'high_ad_costs'
  | 'no_time_manual_replies'
  | 'insufficient_working_capital';

export type DigitalBudgetTier =
  | 'free_only'
  | 'under_30_usd'
  | 'between_30_100_usd'
  | 'over_100_usd';

export type SupportedCurrencyCode =
  | 'SAR'
  | 'USD'
  | 'AED'
  | 'KWD'
  | 'QAR'
  | 'BHD'
  | 'OMR'
  | 'EGP';

export interface UnitPricingExample {
  productNameAr?: string;
  currencyCode?: string;
  productCostSar: number | null;
  packagingCostSar: number | null;
  deliveryCostSar: number | null;
  sellingPriceSar: number | null;
}

/**
 * Structured client answers covering the 6 interconnected diagnostic questions.
 * Nullable numeric fields explicitly represent "not known / not provided" so the engine never fabricates values.
 */
export interface NisabDiagnosticAnswers {
  currencyCode?: string;
  q1BusinessProfile: {
    storeName?: string;
    sector: BusinessSector;
    sectors?: BusinessSector[];
    primaryChannel: SalesChannel;
    salesChannels?: SalesChannel[];
    averageOrderValueSar?: number | null;
    averageSellingPriceSar: number | null;
    currencyCode?: string;
    businessModelNoteAr?: string;
    notes?: string;
  };
  q2SalesRevenue: {
    monthlyRevenueSar: number | null;
    monthlyOrdersCount: number | null;
    revenueStability: 'volatile' | 'seasonal' | 'steady' | 'unknown';
    revenueStabilities?: Array<'volatile' | 'seasonal' | 'steady' | 'unknown'>;
    teamSize?: TeamSizeOption;
    teamSizes?: TeamSizeOption[];
    trackingMethod?: TrackingMethod;
    trackingMethods?: TrackingMethod[];
    notes?: string;
  };
  q3CogsPricing: {
    monthlyCogsSar: number | null;
    /** Optional direct percentage (0-100) only if monthlyCogsSar is unknown but unit cost % is known */
    estimatedCogsPercent: number | null;
    includesPackagingAndShippingInCost: 'yes' | 'partial' | 'no' | 'unknown';
    pricingMethod: PricingMethod;
    pricingMethods?: PricingMethod[];
    unitExample?: UnitPricingExample;
    costInclusionScope?: CostInclusionScope;
    costInclusionScopes?: CostInclusionScope[];
    notes?: string;
  };
  q4OperatingExpenses: {
    monthlyFixedOpexSar: number | null;
    monthlyMarketingSpendSar: number | null;
    tracksMarketingRoi: 'yes' | 'partial' | 'no';
    tracksMarketingRoiOptions?: Array<'yes' | 'partial' | 'no'>;
    cashflowClarity?: CashflowClarity;
    cashflowClarities?: CashflowClarity[];
    notes?: string;
  };
  q5OperationsManagement: {
    operationsSystem: OperationsSystem;
    operationsSystems?: OperationsSystem[];
    accountingLevel: AccountingLevel;
    accountingLevels?: AccountingLevel[];
    paymentAndShippingAutomation: AutomationLevel;
    paymentAndShippingAutomations?: AutomationLevel[];
    growthBarrier?: GrowthBarrier;
    secondaryGrowthBarriers?: GrowthBarrier[];
    notes?: string;
  };
  q6BudgetCapacity: {
    available90DayBudgetSar: number | null;
    cashRunwayMonths: number | null;
    primaryGoal: PrimaryGoal;
    primaryGoals?: PrimaryGoal[];
    monthlyToolsBudgetTier?: DigitalBudgetTier;
    monthlyToolsBudgetTiers?: DigitalBudgetTier[];
    monthlyToolsBudgetUsd?: number | null;
    notes?: string;
  };
}

export interface DiagnosticQuestionDefinition {
  id: QuestionId;
  order: number;
  titleAr: string;
  questionAr: string;
  helperAr: string;
  linkedDimensions: string[];
  requiredSignals: string[];
}

export interface CalculatedFact {
  key: string;
  labelAr: string;
  value: number;
  unit: 'SAR' | '%' | 'orders' | 'months';
  formulaAr: string;
  sourceFields: string[];
}

export interface EstimateItem {
  key: string;
  labelAr: string;
  estimatedValue: number;
  unit: 'SAR' | '%';
  confidence: 'low' | 'medium';
  basisAr: string;
  disclaimerAr: string;
}

export interface MissingDataField {
  field: string;
  questionId: QuestionId;
  labelAr: string;
  impactAr: string;
  requiredFor: string[];
}

export interface FinancialAnalysisSnapshot {
  calculatedFacts: CalculatedFact[];
  estimates: EstimateItem[];
  missingData: MissingDataField[];
  dataCompletenessPercent: number;
  hasSufficientFinancialData: boolean;
}

export type DimensionStatus = 'evaluated' | 'partial_data' | 'insufficient_data';

export interface CriterionScore {
  key: string;
  labelAr: string;
  earned: number;
  max: number;
  reasonAr: string;
}

export interface DimensionScore {
  id:
    | 'pricing_and_unit_economics'
    | 'financial_health_and_margins'
    | 'digital_operations_maturity'
    | 'accounting_and_data_discipline'
    | 'budget_and_growth_readiness';
  titleAr: string;
  weightPercent: number;
  score: number;
  maxScore: number;
  status: DimensionStatus;
  criteria: CriterionScore[];
}

export type MaturityTierId =
  | 'critical_chaotic'
  | 'developing_vulnerable'
  | 'stable_operational'
  | 'mature_scalable';

export interface MaturityScoreResult {
  totalScore: number;
  maxTotalScore: 100;
  tierId: MaturityTierId;
  tierLabelAr: string;
  tierSummaryAr: string;
  dimensions: DimensionScore[];
}

export type ProblemImpactArea =
  | 'data_blindness'
  | 'pricing'
  | 'profitability'
  | 'operations'
  | 'accounting'
  | 'cashflow';

export interface IdentifiedProblem {
  id: string;
  rank: 1 | 2;
  impactArea: ProblemImpactArea;
  titleAr: string;
  severityScore: number;
  evidenceAr: string[];
  businessImpactAr: string;
  solutionSummaryAr: string;
  solutionStepsAr: string[];
  expectedFixOutcomeAr: string;
}

export interface DigitalToolRecommendation {
  id: string;
  nameAr: string;
  categoryAr: string;
  budgetFitAr: string;
  estimatedCostAr: string;
  whyRecommendedAr: string;
  expectedImpactAr: string;
}

export type RecommendationPriority = 'P1_عاجل' | 'P2_مهم' | 'P3_تحسيني';

export interface RecommendationItem {
  id: string;
  priority: RecommendationPriority;
  targetArea: string;
  titleAr: string;
  rationaleAr: string;
  actionStepsAr: string[];
  expectedOutcomeAr: string;
  timeframeDays: number;
}

export interface BeforeAfterAssumptions {
  adCostPerOrderSar: number | null;
  wasteAndReturnPerOrderSar: number | null;
  paymentFeePercent: number | null;
  platformOrFixedFeePerOrderSar: number | null;
  taxPercent: number | null;
  laborCostPerOrderSar: number | null;
}

export interface BeforeAfterCalculationResult {
  status:
    | 'calculated'
    | 'insufficient_unit_data'
    | 'invalid_target_margin'
    | 'paused_pending_confirmation'
    | 'invalid_input';
  missingRequiredUnitFieldsAr: string[];
  integrityWarningsAr?: string[];
  pausedReasonAr?: string | null;
  clarificationRequired?: ClarificationRequestItem | null;
  currencyCode?: string;
  beforeNisab: {
    productNameAr: string;
    productCostSar: number | null;
    packagingCostSar: number | null;
    deliveryCostSar: number | null;
    totalKnownDirectCostSar: number | null;
    sellingPriceSar: number | null;
    apparentProfitBeforeUnrecordedSar: number | null;
    apparentMarginPercent: number | null;
    unrecordedCostItemsAr: string[];
    clarityLabelAr: string;
  };
  afterNisab: {
    targetNetMarginPercent: number;
    assumptionsUsed: BeforeAfterAssumptions;
    modeledAdditionalFixedCostPerOrderSar: number;
    modeledPercentageFeesPercent: number;
    modeledTotalUnitCostAtSuggestedPriceSar: number | null;
    suggestedSellingPriceSar: number | null;
    projectedNetProfitPerUnitSar: number | null;
    priceAdjustmentDeltaSar: number | null;
    includedAssumptionsAr: string[];
    unmodeledCostsMissingAr: string[];
    projectionBasisNoteAr: string;
  };
  comparisonSummaryAr: string;
  disclaimerAr: string;
}

export interface MaturitySummaryBreakdown {
  strongAreasAr: string[];
  weakAreasAr: string[];
  missingInfoAr: string[];
  scoreMethodologySummaryAr: string;
}

export interface NisabSmartRead {
  headlineAr: string;
  summaryAr: string;
  primaryBottleneckTitleAr: string;
  primaryBottleneckReasonAr: string;
  connectedSignalsAr: string[];
  financialIntegrityNoteAr: string;
}

export interface TopActionableStep {
  rank: 1 | 2 | 3;
  priority: RecommendationPriority;
  titleAr: string;
  problemAddressedAr: string;
  whyItMattersAr: string;
  ownerActionAr: string;
  expectedOutcomeAr: string;
  estimatedCostAr: string | null;
  budgetConstraintNoteAr: string;
}

export interface NisabAnalysisResult {
  schemaVersion: '1.0.0' | '2.0.0';
  evaluatedAt: string;
  financialSnapshot: FinancialAnalysisSnapshot;
  maturityScore: MaturityScoreResult;
  topTwoProblems: IdentifiedProblem[];
  recommendations: RecommendationItem[];
  recommendedTools: DigitalToolRecommendation[];
  beforeAfterSummary?: BeforeAfterCalculationResult;
  maturityBreakdown?: MaturitySummaryBreakdown;
  smartRead?: NisabSmartRead;
  topThreeActions?: TopActionableStep[];
  financialReport?: FinancialAnalysisReport;
  evaluationResult?: NisabEvaluationResult;
  problemDetectionReport?: ProblemDetectionReport;
  integrityReport?: DataIntegrityReport;
}

/**
 * Persistent record model for storing client answers together with the structured diagnostic outcome.
 */
export interface DiagnosticSessionRecord {
  sessionId: string;
  createdAt: string;
  updatedAt: string;
  answers: NisabDiagnosticAnswers;
  originalAnswersSnapshot?: NisabDiagnosticAnswers;
  confirmedClarifications?: ResolvedClarificationRecord[];
  analysis: NisabAnalysisResult;
}

// ============================================================================
// 1. AI DIAGNOSTIC ENGINE TYPES (8 Mandated Business Problem Categories)
// ============================================================================

export type AiDiagnosticProblemCategory =
  | 'declining_sales'
  | 'low_profitability'
  | 'high_operating_expenses'
  | 'poor_inventory_management'
  | 'weak_customer_retention'
  | 'ineffective_marketing'
  | 'pricing_problems'
  | 'operational_inefficiencies';

export type DiagnosticConfidenceLevel = 'high' | 'medium' | 'low';

export type ConversationalDiagnosticStage =
  | 'greeting'
  | 'business_profile'
  | 'sales_revenue'
  | 'cogs_pricing'
  | 'operating_expenses'
  | 'operations_management'
  | 'budget_capacity'
  | 'deep_dive'
  | 'completed';

export interface AiDiagnosticFinding {
  id: string;
  category: AiDiagnosticProblemCategory;
  titleAr: string;
  evidence: string[];
  explanation: string;
  confidenceLevel: DiagnosticConfidenceLevel;
  isFactVerified: boolean;
  missingInformation: string[];
  followUpQuestions: string[];
  detectedAt: string;
}

export interface ConversationalExtractedSignals {
  storeName?: string;
  sector?: BusinessSector;
  primaryChannel?: SalesChannel;
  salesChannels?: SalesChannel[];
  averageOrderValueSar?: number | null;
  averageSellingPriceSar?: number | null;
  monthlyRevenueSar?: number | null;
  monthlyOrdersCount?: number | null;
  revenueStability?: NisabDiagnosticAnswers['q2SalesRevenue']['revenueStability'];
  monthlyCogsSar?: number | null;
  estimatedCogsPercent?: number | null;
  includesPackagingAndShippingInCost?: 'yes' | 'partial' | 'no' | 'unknown';
  pricingMethod?: PricingMethod;
  monthlyFixedOpexSar?: number | null;
  monthlyMarketingSpendSar?: number | null;
  tracksMarketingRoi?: 'yes' | 'partial' | 'no';
  operationsSystem?: OperationsSystem;
  accountingLevel?: AccountingLevel;
  paymentAndShippingAutomation?: AutomationLevel;
  available90DayBudgetSar?: number | null;
  cashRunwayMonths?: number | null;
  primaryGoal?: PrimaryGoal;
  inventorySignalAr?: string;
  customerRetentionSignalAr?: string;
  salesTrendSignalAr?: string;
}

export interface WizardStepAiAnalysisResult {
  status: 'ready' | 'error' | 'quota_exceeded';
  stepIndex: number;
  questionId: QuestionId;
  observationAr?: string;
  nextRelevantQuestionAr?: string | null;
  clarificationNeededAr?: string | null;
  extractedSignals?: ConversationalExtractedSignals;
  modelUsed?: string;
  analyzedAt: string;
  errorMessageAr?: string;
  errorCode?: string;
  retryable?: boolean;
  retryAfterSeconds?: number;
}

export interface ConversationalDiagnosticState {
  sessionId: string;
  stage: ConversationalDiagnosticStage;
  coveredTopics: QuestionId[];
  askedFollowUpQuestions: string[];
  collectedSignals: ConversationalExtractedSignals;
  findings: AiDiagnosticFinding[];
  preliminaryObservationsAr: string[];
  missingInformationAr: string[];
  pendingClarifications?: ClarificationRequestItem[];
  resolvedClarifications?: ResolvedClarificationRecord[];
  askedClarificationIds?: string[];
  isDiagnosticComplete: boolean;
  lastUserMessageNormalized?: string;
  updatedAt: string;
}

// ============================================================================
// 2. FINANCIAL ANALYSIS ENGINE TYPES
// ============================================================================

export interface FinancialEngineConfig {
  currencyCode: string | null;
  currencyLabelAr: string;
  taxRatePercent: number | null;
  pricesIncludeTax: boolean | null;
  accountingMethod: 'cash' | 'accrual' | 'unspecified';
}

export interface FinancialPeriodInput {
  periodId?: string;
  periodLabel: string;
  periodStart?: string | null;
  periodEnd?: string | null;
  monthlyRevenueSar: number | null;
  monthlyOrdersCount: number | null;
  monthlyCogsSar: number | null;
  estimatedCogsPercent: number | null;
  monthlyFixedOpexSar: number | null;
  monthlyMarketingSpendSar: number | null;
  averageSellingPriceSar?: number | null;
}

export type FinancialMetricStatus =
  | 'verified'
  | 'estimated'
  | 'partial'
  | 'missing'
  | 'not_applicable';

export interface FinancialMetricValue {
  key: string;
  labelAr: string;
  value: number | null;
  unit: 'SAR' | '%' | 'orders' | 'currency';
  status: FinancialMetricStatus;
  formulaAr: string;
  explanationAr: string;
}

export interface FinancialPeriodSummary {
  periodLabel: string;
  totalRevenue: FinancialMetricValue;
  cogs: FinancialMetricValue;
  operatingExpenses: FinancialMetricValue;
  totalExpenses: FinancialMetricValue;
  grossProfit: FinancialMetricValue;
  grossProfitMarginPercent: FinancialMetricValue;
  netProfit: FinancialMetricValue;
  netProfitMarginPercent: FinancialMetricValue;
  averageOrderValue: FinancialMetricValue;
  breakEven: {
    status: 'calculated' | 'unreachable_negative_margin' | 'zero_revenue' | 'insufficient_data';
    breakEvenRevenueSar: number | null;
    breakEvenOrders: number | null;
    formulaAr: string;
    explanationAr: string;
  };
}

export interface FinancialPeriodComparison {
  hasPreviousPeriod: boolean;
  previousPeriodLabel: string | null;
  currentPeriodLabel: string;
  revenueDeltaSar: number | null;
  revenueDeltaPercent: number | null;
  expensesDeltaSar: number | null;
  expensesDeltaPercent: number | null;
  netProfitDeltaSar: number | null;
  grossMarginDeltaPoints: number | null;
  netMarginDeltaPoints: number | null;
  revenueDeclineDetected: boolean;
  unusualExpenseSpikeDetected: boolean;
  summaryAr: string;
}

export interface FinancialRiskAlert {
  id: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  category:
    | 'profitability'
    | 'expenses'
    | 'revenue_decline'
    | 'zero_revenue'
    | 'break_even'
    | 'liquidity'
    | 'missing_data';
  titleAr: string;
  explanationAr: string;
  supportingDataAr: string[];
  isConfirmedFact: boolean;
}

export interface FinancialAnalysisReport {
  engineVersion: '1.0.0';
  analyzedAt: string;
  config: FinancialEngineConfig;
  configWarningsAr: string[];
  currentPeriod: FinancialPeriodSummary;
  periodComparison: FinancialPeriodComparison;
  risks: FinancialRiskAlert[];
  missingInformationAr: string[];
  insightsAr: string[];
  dataCompletenessPercent: number;
  hasSufficientFinancialData: boolean;
}

// ============================================================================
// 3. NISAB EVALUATION ENGINE TYPES (7 Weighted Pillars + Sufficiency Gate)
// ============================================================================

export type EvaluationPillarId =
  | 'profitability_pricing'
  | 'sales_revenue'
  | 'expenses_cashflow'
  | 'marketing_effectiveness'
  | 'inventory_management'
  | 'customer_retention'
  | 'operations_automation';

export type EvaluationStatus = 'complete' | 'provisional' | 'insufficient_data';

export interface EvaluationEvidenceItem {
  source:
    | 'diagnostic_answer'
    | 'calculated_fact'
    | 'financial_estimate'
    | 'sector_benchmark'
    | 'ai_diagnostic_finding';
  descriptionAr: string;
  isConfirmedFact: boolean;
}

export interface EvaluationPillarCriterion {
  key: string;
  labelAr: string;
  earned: number | null;
  max: number;
  ruleAr: string;
  evidenceAr: string;
}

export interface EvaluationPillarResult {
  id: EvaluationPillarId;
  titleAr: string;
  weightPercent: number;
  weightRationaleAr: string;
  score: number | null;
  maxScore: number;
  normalizedPercent: number | null;
  status: DimensionStatus;
  confidenceLevel: DiagnosticConfidenceLevel;
  criteria: EvaluationPillarCriterion[];
  evidence: EvaluationEvidenceItem[];
  missingData: string[];
  aiFindingsLinked: string[];
  summaryAr: string;
}

export interface NisabEvaluationResult {
  engineVersion: '1.0.0';
  evaluatedAt: string;
  evaluationStatus: EvaluationStatus;
  finalScore: number | null;
  maxScore: 100;
  assessedWeightTotal: number;
  coveragePercent: number;
  overallConfidence: DiagnosticConfidenceLevel;
  ratingLabelAr: string;
  ratingSummaryAr: string;
  blockingMissingDataAr: string[];
  methodologyNoteAr: string;
  pillars: EvaluationPillarResult[];
}

// ============================================================================
// 4. INTELLIGENT PROBLEM DETECTION ENGINE TYPES (9 Domains + Root Causes)
// ============================================================================

export type ProblemDomainArea =
  | 'sales_revenue'
  | 'profitability_financial'
  | 'expenses_cashflow'
  | 'inventory_management'
  | 'customer_retention'
  | 'marketing_effectiveness'
  | 'pricing_strategy'
  | 'operational_efficiency'
  | 'growth_sustainability';

export type ProblemSeverityLevel = 'critical' | 'high' | 'medium' | 'low';

export interface ProblemRootCause {
  id: string;
  causeAr: string;
  status: 'confirmed' | 'possible';
  explanationAr: string;
  linkedSignals: string[];
}

export interface ProblemSupportingEvidence {
  source: 'financial_engine' | 'evaluation_engine' | 'ai_diagnostic_engine' | 'diagnostic_answer';
  labelAr: string;
  isConfirmedFact: boolean;
}

export interface ProblemRelationship {
  sourceProblemId: string;
  targetProblemId: string;
  relationshipType: 'drives' | 'amplifies' | 'constrains';
  explanationAr: string;
}

export interface DetectedProblemRecord {
  id: string;
  domain: ProblemDomainArea;
  domainLabelAr: string;
  titleAr: string;
  symptomSummaryAr: string;
  severity: ProblemSeverityLevel;
  severityScore: number;
  severityRuleAr: string;
  confidenceLevel: DiagnosticConfidenceLevel;
  confidenceRuleAr: string;
  businessImpactAr: string;
  rootCauses: ProblemRootCause[];
  supportingEvidence: ProblemSupportingEvidence[];
  missingInformationAr: string[];
  relatedProblemIds: string[];
  recommendedActionAr: string;
}

export interface ProblemDetectionReport {
  engineVersion: '1.0.0';
  analyzedAt: string;
  problemsCount: number;
  healthyStoreMessageAr: string | null;
  contradictionWarningsAr: string[];
  problems: DetectedProblemRecord[];
  relationships: ProblemRelationship[];
  globalMissingInformationAr: string[];
}

// ============================================================================
// 5. STRICT INPUT VALIDATION, DATA CONFIDENCE & CLARIFICATION LAYER
// ============================================================================

export type FieldValidationStatus =
  | 'unverified'
  | 'validated'
  | 'requires_confirmation'
  | 'missing'
  | 'conflicting';

export type FieldConfirmationStatus =
  | 'unconfirmed'
  | 'pending_confirmation'
  | 'confirmed'
  | 'corrected_and_confirmed'
  | 'rejected';

export type FieldSourceType =
  | 'user_form'
  | 'chat_input'
  | 'calculator_input'
  | 'smart_import'
  | 'user_correction'
  | 'derived';

export interface VerifiedFieldRecord {
  fieldKey: string;
  labelAr: string;
  originalInput: unknown;
  normalizedValue: number | string | null;
  confirmedValue: number | string | null;
  dataType: 'number' | 'integer' | 'currency' | 'enum' | 'text';
  currencyCode?: string | null;
  validationStatus: FieldValidationStatus;
  confirmationStatus: FieldConfirmationStatus;
  source: FieldSourceType;
  issueReasonAr?: string | null;
  missingIndicator?: boolean;
  updatedAt: string;
}

export type ClarificationCategory =
  | 'cost_exceeds_price'
  | 'negative_or_invalid_value'
  | 'extremely_large_value'
  | 'non_numeric_input'
  | 'missing_critical_cost'
  | 'invalid_or_ambiguous_currency'
  | 'contradictory_answers'
  | 'inconsistent_totals';

export type AffectedCalculationArea =
  | 'unit_economics'
  | 'before_after_pricing'
  | 'financial_pnl'
  | 'average_order_value'
  | 'evaluation_score';

export interface ClarificationRequestItem {
  id: string;
  category: ClarificationCategory;
  severity: 'blocking' | 'warning';
  fieldKeys: string[];
  affectedCalculations: AffectedCalculationArea[];
  originalInputs: Record<string, unknown>;
  issueExplanationAr: string;
  clarificationQuestionAr: string;
  suggestedCorrectionHintAr?: string | null;
  canConfirmAsIs: boolean;
  askedCount: number;
  status: 'pending' | 'resolved';
}

export interface ClarificationResolutionInput {
  clarificationId: string;
  action: 'confirm_as_is' | 'correct' | 'dismiss';
  corrections?: Record<string, unknown>;
  noteAr?: string;
}

export interface ResolvedClarificationRecord {
  clarificationId: string;
  category: ClarificationCategory;
  action: 'confirm_as_is' | 'correct' | 'dismiss';
  originalInputs: Record<string, unknown>;
  confirmedOrCorrectedValues: Record<string, unknown>;
  confirmationStatus: FieldConfirmationStatus;
  resolvedAt: string;
  noteAr?: string;
}

export interface IntegrityReportSections {
  confirmedFinancialResultsAr: string[];
  calculatedIndicatorsAr: string[];
  estimatesAr: string[];
  potentialProblemsAr: string[];
  unverifiedInputsAndPendingAssumptionsAr: string[];
  missingDataAr: string[];
}

export interface DataIntegrityReport {
  engineVersion: '1.0.0';
  evaluatedAt: string;
  overallStatus: 'verified' | 'partial_with_warnings' | 'paused_pending_confirmation' | 'blocked_invalid';
  currencyCode: SupportedCurrencyCode | null;
  currencyValidationStatus: FieldValidationStatus;
  currencyWarningAr: string | null;
  pausedCalculations: AffectedCalculationArea[];
  pausedReasonsAr: string[];
  fieldLedger: VerifiedFieldRecord[];
  pendingClarifications: ClarificationRequestItem[];
  resolvedClarifications: ResolvedClarificationRecord[];
  hasBlockingIssues: boolean;
  isIncompleteOrPaused: boolean;
  reportSections?: IntegrityReportSections;
}

export interface AiDiagnosticProblemItem {
  problem: string;
  impact: string;
  solution: string;
  tool: string | null;
}

export interface AiStructuredDiagnosticInterpretation {
  maturity_score: number | null;
  problems: AiDiagnosticProblemItem[];
  follow_up_question: string | null;
}

export interface LowProfitMarginAlert {
  severity: 'warning' | 'critical';
  actualMarginPercent: number;
  targetMarginPercent: number;
  marginGapPercent: number;
  actualNetProfitPerUnit: number;
  sellingPrice: number;
  totalCostPerUnit: number;
  recommendedSellingPrice: number | null;
  currencyCode: string;
  titleAr: string;
  explanationAr: string;
  recommendedActionAr: string;
}

