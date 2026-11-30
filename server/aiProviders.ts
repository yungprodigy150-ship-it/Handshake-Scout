import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel, Type, type Schema } from '@google/genai';
import { searchWithBrowser } from './browserEngine.ts';
import { assertSafePublicUrl } from './security.ts';

export type ProviderKey =
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'cerebras'
  | 'nvidia'
  | 'cloudflare'
  | 'cohere'
  | 'huggingface'
  | 'ollama'
  | 'openai_compatible';

export type AgentProviderPreference = ProviderKey | 'auto';

export type TaskCategory =
  | 'EXECUTIVE_PLANNING'
  | 'RESEARCH_GROUNDED'
  | 'BROWSER_EXTRACTION'
  | 'LEAD_DISCOVERY'
  | 'OUTREACH_WRITING'
  | 'CONTENT_WRITING'
  | 'CAMPAIGN_STRATEGY'
  | 'CODE_TECH_SYSTEMS'
  | 'ANALYTICS_REASONING';

export type ProviderStatus =
  | 'UNCONFIGURED'
  | 'CONFIGURED'
  | 'UNTESTED'
  | 'HEALTHY'
  | 'DEGRADED'
  | 'RATE_LIMITED'
  | 'QUOTA_EXHAUSTED'
  | 'AUTH_FAILED'
  | 'UNAVAILABLE';

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface ProviderInventoryItem {
  providerKey: ProviderKey;
  displayName: string;
  envVarsRequired: string[];
  envVarsConfigured: string[];
  missingEnvVars: string[];
  hasCredentials: boolean;
  defaultEndpoint: string;
  costTier: 'FREE_TIER' | 'LOCAL_FREE' | 'PAYG' | 'UNVERIFIED';
  recommendedFreeModels: string[];
  status: ProviderStatus;
  circuitState: CircuitState;
  rateLimitInfo: string | null;
  usageInfo: string | null;
  notes: string;
}

export interface ProviderTestResult {
  providerKey: ProviderKey;
  status: ProviderStatus;
  latencyMs: number;
  testedModel: string;
  availableModels: string[];
  rateLimitInfo?: string;
  usageInfo?: string;
  circuitState: CircuitState;
  error?: string;
}

export interface ProviderSwitchEvent {
  fromProvider: ProviderKey;
  toProvider: ProviderKey | 'NONE';
  reason: string;
  status: ProviderStatus;
  timestamp: string;
}

export interface ProviderExecutionInput {
  providerKey: ProviderKey;
  model: string;
  prompt: string;
  systemInstruction?: string;
  responseSchema?: Schema;
  monthlyBudgetUsd?: number;
  allowPaidProviders?: boolean;
}

export interface ProviderExecutionOutput {
  text: string;
  modelUsed: string;
  rateLimitInfo?: string;
  usageInfo?: string;
}

export type ProviderExecutor = (input: ProviderExecutionInput) => Promise<ProviderExecutionOutput>;

export interface GenerationOptions {
  prompt: string;
  systemInstruction?: string;
  preferredProvider?: AgentProviderPreference;
  preferredModel?: string;
  fallbackProvider?: ProviderKey;
  providerPriorities?: ProviderKey[];
  taskCategory?: TaskCategory;
  allowAutoFailover?: boolean;
  responseSchema?: Schema;
  monthlyBudgetUsd?: number;
  allowPaidProviders?: boolean;
  providerExecutor?: ProviderExecutor;
}

export interface GenerationResult {
  text: string;
  providerUsed: ProviderKey;
  modelUsed: string;
  latencyMs: number;
  estimatedCostUsd: number;
  usedFallback: boolean;
  providerSwitches: ProviderSwitchEvent[];
  attempts: Array<{
    providerKey: ProviderKey;
    model: string;
    succeeded: boolean;
    status: ProviderStatus;
    latencyMs: number;
    error?: string;
  }>;
  rateLimitInfo?: string;
}

export interface GroundedResearchResult {
  summary: string;
  sources: Array<{ title: string; uri: string }>;
  latencyMs: number;
  modelUsed: string;
  providerUsed?: ProviderKey;
  groundingMode?: 'GEMINI_GOOGLE_SEARCH' | 'CHROMIUM_SEARCH_FALLBACK';
}

export interface StructuredResearchFinding {
  sourceUrl: string;
  discoveryDate: string;
  relevantInfo: string;
  summary: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  confidenceRationale: string;
}

export interface StructuredResearchResult extends GroundedResearchResult {
  findings: StructuredResearchFinding[];
}

export interface ProviderUsageStat {
  providerKey: ProviderKey;
  calls: number;
  failures: number;
  fallbackCount: number;
  avgLatencyMs: number;
  lastLatencyMs: number | null;
  lastStatus: ProviderStatus;
  circuitState: CircuitState;
  rateLimitInfo: string | null;
  usageInfo: string | null;
  lastUsedAt: string | null;
  lastError: string | null;
}

export interface EnvVarAuditItem {
  envVar: string;
  integrationKey: string;
  integrationName: string;
  category: 'AI_PROVIDER' | 'COMMUNICATION' | 'HOSTING' | 'AUTOMATION';
  mandatory: boolean;
  configured: boolean;
  validFormat: boolean;
  formatIssue?: string;
  freeTierLimit: string;
  recommendedAlternative: string;
}

export interface ChannelConnectivityResult {
  channelKey: 'smtp' | 'outreach_webhook' | 'hosting';
  name: string;
  configured: boolean;
  validFormat: boolean;
  status: 'OPERATIONAL' | 'MISSING_CREDENTIALS' | 'INVALID_CONFIG' | 'UNREACHABLE';
  latencyMs: number;
  missingVars: string[];
  detail: string;
}

export interface AIDiscoveryCandidate {
  id: string;
  name: string;
  providerKey: ProviderKey | 'external_openai_compatible';
  pricingClassification: 'FREE' | 'FREE_TIER_LIMITED' | 'TRIAL' | 'PAID' | 'SELF_HOSTED';
  endpointUrl: string;
  envVarsNeeded: string[];
  alreadyConfigured: boolean;
  freeModels: string[];
  limitsSummary: string;
  compatibleAgents: string[];
  signupChecklist: string[];
}

export type SupportingModelStatus =
  | 'VERIFIED_FREE'
  | 'AVAILABLE_UNVERIFIED'
  | 'RATE_LIMITED'
  | 'DEPRECATED'
  | 'PAYG_BLOCKED';

export interface SupportingModelEntry {
  id: string;
  providerKey: ProviderKey;
  modelId: string;
  displayName: string;
  status: SupportingModelStatus;
  capabilities: TaskCategory[];
  contextWindow: number | null;
  costTier: 'FREE_TIER' | 'LOCAL_FREE' | 'PAYG' | 'UNVERIFIED';
  supportsJsonSchema: boolean;
  reliabilityScore: number;
  avgLatencyMs: number;
  calls: number;
  failures: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  lastUsedAt: string | null;
  lastVerifiedAt: string | null;
  deprecatedAt: string | null;
  replacementModelId: string | null;
  notes: string;
}

export interface ProviderDiscoveryEvent {
  id: string;
  timestamp: string;
  source: string;
  providerKey?: ProviderKey;
  newModels: string[];
  deprecatedModels: string[];
  replacements: Array<{ oldModel: string; replacementModel: string }>;
  summary: string;
}

export interface ProviderRegistrySnapshot {
  updatedAt: string | null;
  lastDiscoveryAt: string | null;
  models: SupportingModelEntry[];
  discoveries: ProviderDiscoveryEvent[];
  circuitBreakers: Record<ProviderKey, CircuitBreakerRecord>;
  usageStats: ProviderUsageStat[];
}

interface CircuitBreakerRecord {
  state: CircuitState;
  consecutiveFailures: number;
  openedAt: number | null;
  cooldownUntil: number | null;
  tripReason: ProviderStatus | null;
}

export class ProviderRequestError extends Error {
  statusCode: number | null;
  classification: ProviderStatus;
  retryable: boolean;
  retryAfterMs?: number;
  rateLimitInfo?: string;

  constructor(
    message: string,
    opts: {
      statusCode: number | null;
      classification: ProviderStatus;
      retryable: boolean;
      retryAfterMs?: number;
      rateLimitInfo?: string;
    }
  ) {
    super(message);
    this.name = 'ProviderRequestError';
    this.statusCode = opts.statusCode;
    this.classification = opts.classification;
    this.retryable = opts.retryable;
    this.retryAfterMs = opts.retryAfterMs;
    this.rateLimitInfo = opts.rateLimitInfo;
  }
}

interface ProviderMetricState {
  calls: number;
  failures: number;
  fallbackCount: number;
  totalLatencyMs: number;
  lastLatencyMs: number | null;
  lastStatus: ProviderStatus;
  rateLimitInfo: string | null;
  usageInfo: string | null;
  lastUsedAt: string | null;
  lastError: string | null;
}

const providerUsageMap = new Map<ProviderKey, ProviderMetricState>();
const circuitBreakers = new Map<ProviderKey, CircuitBreakerRecord>();
const supportingModelsMap = new Map<string, SupportingModelEntry>();
let providerDiscoveries: ProviderDiscoveryEvent[] = [];
let registryUpdatedAt: string | null = null;
let lastDiscoveryAt: string | null = null;
let customRegistryFilePath: string | null = null;

export const ALL_PROVIDER_KEYS: ProviderKey[] = [
  'gemini',
  'groq',
  'openrouter',
  'cerebras',
  'nvidia',
  'cloudflare',
  'cohere',
  'huggingface',
  'ollama',
  'openai_compatible',
];

export const DEFAULT_FAILOVER_PRIORITIES: ProviderKey[] = [
  'groq',
  'openrouter',
  'cerebras',
  'gemini',
  'cloudflare',
  'nvidia',
  'cohere',
  'ollama',
  'huggingface',
  'openai_compatible',
];

function getProviderRegistryPath(): string {
  return (
    customRegistryFilePath ||
    path.resolve(process.cwd(), '.scout-data', 'provider-registry.json')
  );
}

function sanitizeModelDocId(providerKey: ProviderKey, modelId: string): string {
  const safeModel = modelId.replace(/[^a-zA-Z0-9._:-]+/g, '_');
  return `${providerKey}__${safeModel}`;
}

function buildSeedSupportingModels(): SupportingModelEntry[] {
  const seeds: Array<Omit<SupportingModelEntry, 'id' | 'calls' | 'failures' | 'promptTokens' | 'completionTokens' | 'totalTokens' | 'avgLatencyMs' | 'lastUsedAt' | 'lastVerifiedAt' | 'deprecatedAt' | 'replacementModelId'>> = [
    {
      providerKey: 'groq',
      modelId: 'openai/gpt-oss-120b',
      displayName: 'GPT-OSS 120B (Groq)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['EXECUTIVE_PLANNING', 'CAMPAIGN_STRATEGY', 'ANALYTICS_REASONING', 'CODE_TECH_SYSTEMS', 'CONTENT_WRITING'],
      contextWindow: 131072,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 90,
      notes: 'High-capability open-weight model on Groq free developer tier.',
    },
    {
      providerKey: 'groq',
      modelId: 'llama-3.3-70b-versatile',
      displayName: 'Llama 3.3 70B Versatile (Groq)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['EXECUTIVE_PLANNING', 'RESEARCH_GROUNDED', 'CONTENT_WRITING', 'OUTREACH_WRITING', 'CAMPAIGN_STRATEGY'],
      contextWindow: 131072,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 92,
      notes: 'Fast general-purpose 70B model on Groq free tier (RPM/TPD limited).',
    },
    {
      providerKey: 'groq',
      modelId: 'llama-3.1-8b-instant',
      displayName: 'Llama 3.1 8B Instant (Groq)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['BROWSER_EXTRACTION', 'LEAD_DISCOVERY', 'OUTREACH_WRITING'],
      contextWindow: 131072,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 88,
      notes: 'Ultra-low-latency 8B model with higher free RPM/TPD ceiling on Groq.',
    },
    {
      providerKey: 'groq',
      modelId: 'openai/gpt-oss-20b',
      displayName: 'GPT-OSS 20B (Groq)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['BROWSER_EXTRACTION', 'LEAD_DISCOVERY', 'CODE_TECH_SYSTEMS'],
      contextWindow: 131072,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 86,
      notes: 'Compact fast reasoning/extraction model on Groq.',
    },
    {
      providerKey: 'openrouter',
      modelId: 'google/gemma-4-31b-it:free',
      displayName: 'Google Gemma 4 31B (:free)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['EXECUTIVE_PLANNING', 'CAMPAIGN_STRATEGY', 'CONTENT_WRITING', 'ANALYTICS_REASONING', 'CODE_TECH_SYSTEMS'],
      contextWindow: 262144,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 89,
      notes: 'Zero-cost :free community route on OpenRouter with 262k context.',
    },
    {
      providerKey: 'openrouter',
      modelId: 'google/gemma-4-26b-a4b-it:free',
      displayName: 'Google Gemma 4 26B A4B (:free)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['RESEARCH_GROUNDED', 'BROWSER_EXTRACTION', 'LEAD_DISCOVERY', 'OUTREACH_WRITING'],
      contextWindow: 262144,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 87,
      notes: 'MoE :free route on OpenRouter with 262k context.',
    },
    {
      providerKey: 'openrouter',
      modelId: 'nvidia/nemotron-3.5-super-vl:free',
      displayName: 'NVIDIA Nemotron 3.5 Super VL (:free)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['EXECUTIVE_PLANNING', 'RESEARCH_GROUNDED', 'ANALYTICS_REASONING', 'BROWSER_EXTRACTION'],
      contextWindow: 1048576,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 86,
      notes: '1M-context :free model on OpenRouter.',
    },
    {
      providerKey: 'openrouter',
      modelId: 'nvidia/nemotron-3.5-lightning:free',
      displayName: 'NVIDIA Nemotron 3.5 Lightning (:free)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['LEAD_DISCOVERY', 'BROWSER_EXTRACTION', 'OUTREACH_WRITING', 'CONTENT_WRITING'],
      contextWindow: 1048576,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 85,
      notes: 'Fast 1M-context :free route on OpenRouter.',
    },
    {
      providerKey: 'openrouter',
      modelId: 'nvidia/nemotron-3-ultra-550b-a55b:free',
      displayName: 'NVIDIA Nemotron 3 Ultra 550B (:free)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['EXECUTIVE_PLANNING', 'CAMPAIGN_STRATEGY', 'ANALYTICS_REASONING'],
      contextWindow: 1048576,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 85,
      notes: 'Large MoE :free model on OpenRouter.',
    },
    {
      providerKey: 'openrouter',
      modelId: 'baidu/ernie-5.5-flash-preview:free',
      displayName: 'Baidu ERNIE 5.5 Flash (:free)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['BROWSER_EXTRACTION', 'CONTENT_WRITING', 'OUTREACH_WRITING'],
      contextWindow: 1048576,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 82,
      notes: '1M-context :free preview model on OpenRouter.',
    },
    {
      providerKey: 'cerebras',
      modelId: 'gpt-oss-120b',
      displayName: 'GPT-OSS 120B (Cerebras)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['EXECUTIVE_PLANNING', 'CAMPAIGN_STRATEGY', 'ANALYTICS_REASONING', 'CODE_TECH_SYSTEMS', 'CONTENT_WRITING'],
      contextWindow: 65536,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 88,
      notes: 'Cerebras free tier (~1M tokens/day, 65k max free context).',
    },
    {
      providerKey: 'cerebras',
      modelId: 'qwen-3.8-27b',
      displayName: 'Qwen 3.8 27B (Cerebras)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['BROWSER_EXTRACTION', 'LEAD_DISCOVERY', 'OUTREACH_WRITING', 'RESEARCH_GROUNDED'],
      contextWindow: 65536,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 86,
      notes: 'Cerebras free tier mid-size reasoning & extraction model.',
    },
    {
      providerKey: 'gemini',
      modelId: 'gemini-4-hydrogen',
      displayName: 'Gemini 4 Hydrogen',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['EXECUTIVE_PLANNING', 'RESEARCH_GROUNDED', 'CAMPAIGN_STRATEGY', 'ANALYTICS_REASONING', 'CODE_TECH_SYSTEMS'],
      contextWindow: null,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 90,
      notes: 'Gemini free tier model with native Google Search grounding support.',
    },
    {
      providerKey: 'gemini',
      modelId: 'gemini-3.1-flash-lite',
      displayName: 'Gemini 3.1 Flash Lite',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['BROWSER_EXTRACTION', 'LEAD_DISCOVERY', 'OUTREACH_WRITING', 'CONTENT_WRITING'],
      contextWindow: null,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 88,
      notes: 'Lightweight Gemini free tier model for rapid extraction/drafting.',
    },
    {
      providerKey: 'gemini',
      modelId: 'gemini-2.5-flash',
      displayName: 'Gemini 2.5 Flash',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['RESEARCH_GROUNDED', 'CONTENT_WRITING', 'BROWSER_EXTRACTION'],
      contextWindow: null,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 86,
      notes: 'Gemini 2.5 Flash fallback route.',
    },
    {
      providerKey: 'cloudflare',
      modelId: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      displayName: 'Llama 3.3 70B FP8 Fast (Cloudflare)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['EXECUTIVE_PLANNING', 'CONTENT_WRITING', 'OUTREACH_WRITING', 'CAMPAIGN_STRATEGY'],
      contextWindow: null,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 84,
      notes: 'Cloudflare Workers AI OpenAI-compatible model (10,000 Neurons/day free).',
    },
    {
      providerKey: 'cloudflare',
      modelId: '@cf/meta/llama-3.1-8b-instruct-fast',
      displayName: 'Llama 3.1 8B Instruct Fast (Cloudflare)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['BROWSER_EXTRACTION', 'LEAD_DISCOVERY'],
      contextWindow: null,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 83,
      notes: 'Low-neuron Cloudflare Workers AI model for classification/extraction.',
    },
    {
      providerKey: 'nvidia',
      modelId: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
      displayName: 'Nemotron 3.5 Super VL 120B (NVIDIA NIM)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['EXECUTIVE_PLANNING', 'ANALYTICS_REASONING', 'CAMPAIGN_STRATEGY', 'CODE_TECH_SYSTEMS'],
      contextWindow: null,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 82,
      notes: 'NVIDIA NIM developer endpoint (rate-limited free evaluation tier).',
    },
    {
      providerKey: 'nvidia',
      modelId: 'nvidia/nemotron-3.5-lightning-30b-a3b',
      displayName: 'Nemotron 3.5 Lightning 30B (NVIDIA NIM)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['BROWSER_EXTRACTION', 'LEAD_DISCOVERY', 'OUTREACH_WRITING', 'CONTENT_WRITING'],
      contextWindow: null,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 81,
      notes: 'Fast NVIDIA NIM model.',
    },
    {
      providerKey: 'cohere',
      modelId: 'command-a-plus-05-2026',
      displayName: 'Command A+ 05-2026 (Cohere Trial)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['CONTENT_WRITING', 'OUTREACH_WRITING', 'CAMPAIGN_STRATEGY', 'RESEARCH_GROUNDED'],
      contextWindow: null,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 80,
      notes: 'Cohere Trial key (1,000 calls/month, 20 RPM, non-commercial evaluation).',
    },
    {
      providerKey: 'cohere',
      modelId: 'command-a-reasoning',
      displayName: 'Command A Reasoning (Cohere Trial)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['EXECUTIVE_PLANNING', 'ANALYTICS_REASONING', 'CODE_TECH_SYSTEMS'],
      contextWindow: null,
      costTier: 'FREE_TIER',
      supportsJsonSchema: true,
      reliabilityScore: 79,
      notes: 'Cohere Trial reasoning model.',
    },
    {
      providerKey: 'ollama',
      modelId: 'llama3.2',
      displayName: 'Llama 3.2 (Ollama Local)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['BROWSER_EXTRACTION', 'LEAD_DISCOVERY', 'OUTREACH_WRITING', 'CONTENT_WRITING'],
      contextWindow: null,
      costTier: 'LOCAL_FREE',
      supportsJsonSchema: true,
      reliabilityScore: 84,
      notes: '100% free self-hosted/local runtime via OLLAMA_BASE_URL.',
    },
    {
      providerKey: 'ollama',
      modelId: 'qwen2.5:7b',
      displayName: 'Qwen 2.5 7B (Ollama Local)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['CODE_TECH_SYSTEMS', 'BROWSER_EXTRACTION', 'ANALYTICS_REASONING'],
      contextWindow: null,
      costTier: 'LOCAL_FREE',
      supportsJsonSchema: true,
      reliabilityScore: 83,
      notes: '100% free local coding & structured extraction model.',
    },
    {
      providerKey: 'ollama',
      modelId: 'mistral',
      displayName: 'Mistral 7B (Ollama Local)',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['CONTENT_WRITING', 'OUTREACH_WRITING'],
      contextWindow: null,
      costTier: 'LOCAL_FREE',
      supportsJsonSchema: true,
      reliabilityScore: 80,
      notes: '100% free local writing model.',
    },
    {
      providerKey: 'huggingface',
      modelId: 'Qwen/Qwen2.5-72B-Instruct',
      displayName: 'Qwen 2.5 72B (HF Router — PAYG)',
      status: 'PAYG_BLOCKED',
      capabilities: ['CONTENT_WRITING', 'CAMPAIGN_STRATEGY'],
      contextWindow: null,
      costTier: 'PAYG',
      supportsJsonSchema: true,
      reliabilityScore: 50,
      notes: 'Hugging Face discontinued free monthly inference credits; requires PAYG credits and is blocked at $0 budget.',
    },
    {
      providerKey: 'openai_compatible',
      modelId: 'custom-model',
      displayName: 'Custom OpenAI-Compatible Model',
      status: 'AVAILABLE_UNVERIFIED',
      capabilities: ['CONTENT_WRITING', 'OUTREACH_WRITING', 'BROWSER_EXTRACTION'],
      contextWindow: null,
      costTier: 'UNVERIFIED',
      supportsJsonSchema: true,
      reliabilityScore: 60,
      notes: 'Operator-supplied OpenAI-compatible endpoint; verify zero-cost terms before enabling.',
    },
  ];

  return seeds.map((s) => ({
    ...s,
    id: sanitizeModelDocId(s.providerKey, s.modelId),
    calls: 0,
    failures: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    avgLatencyMs: 0,
    lastUsedAt: null,
    lastVerifiedAt: null,
    deprecatedAt: null,
    replacementModelId: null,
  }));
}

function ensureSeedSupportingModels(): void {
  for (const seed of buildSeedSupportingModels()) {
    if (!supportingModelsMap.has(seed.id)) {
      supportingModelsMap.set(seed.id, seed);
    }
  }
}

export function setProviderRegistryPath(filePath: string): void {
  customRegistryFilePath = filePath;
}

export function persistProviderRegistrySync(): void {
  try {
    ensureSeedSupportingModels();
    const targetPath = getProviderRegistryPath();
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    registryUpdatedAt = new Date().toISOString();
    const payload = {
      updatedAt: registryUpdatedAt,
      lastDiscoveryAt,
      models: Array.from(supportingModelsMap.values()),
      discoveries: providerDiscoveries.slice(0, 60),
      providerUsage: Array.from(providerUsageMap.entries()),
      circuitBreakers: Array.from(circuitBreakers.entries()),
    };
    const tmpPath = `${targetPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    console.warn('[aiProviders] Failed to persist provider registry:', err);
  }
}

export function loadProviderRegistryFromDisk(): void {
  supportingModelsMap.clear();
  providerDiscoveries = [];
  providerUsageMap.clear();
  circuitBreakers.clear();
  registryUpdatedAt = null;
  lastDiscoveryAt = null;

  const targetPath = getProviderRegistryPath();
  if (fs.existsSync(targetPath)) {
    try {
      const raw = fs.readFileSync(targetPath, 'utf8');
      const parsed = JSON.parse(raw) as {
        updatedAt?: string | null;
        lastDiscoveryAt?: string | null;
        models?: SupportingModelEntry[];
        discoveries?: ProviderDiscoveryEvent[];
        providerUsage?: Array<[ProviderKey, ProviderMetricState]>;
        circuitBreakers?: Array<[ProviderKey, CircuitBreakerRecord]>;
      };
      registryUpdatedAt = parsed.updatedAt || null;
      lastDiscoveryAt = parsed.lastDiscoveryAt || null;
      if (Array.isArray(parsed.models)) {
        for (const m of parsed.models) {
          if (m?.providerKey && m?.modelId) {
            const id = m.id || sanitizeModelDocId(m.providerKey, m.modelId);
            supportingModelsMap.set(id, { ...m, id });
          }
        }
      }
      if (Array.isArray(parsed.discoveries)) {
        providerDiscoveries = parsed.discoveries.slice(0, 60);
      }
      if (Array.isArray(parsed.providerUsage)) {
        for (const [k, v] of parsed.providerUsage) {
          if (ALL_PROVIDER_KEYS.includes(k) && v) {
            providerUsageMap.set(k, v);
          }
        }
      }
      if (Array.isArray(parsed.circuitBreakers)) {
        for (const [k, v] of parsed.circuitBreakers) {
          if (ALL_PROVIDER_KEYS.includes(k) && v) {
            circuitBreakers.set(k, v);
          }
        }
      }
    } catch (err) {
      console.warn('[aiProviders] Failed to parse provider registry JSON; re-seeding:', err);
    }
  }
  ensureSeedSupportingModels();
}

export function resetProviderRegistryForTesting(wipeDiskFile = false): void {
  supportingModelsMap.clear();
  providerDiscoveries = [];
  providerUsageMap.clear();
  circuitBreakers.clear();
  registryUpdatedAt = null;
  lastDiscoveryAt = null;
  if (wipeDiskFile) {
    const targetPath = getProviderRegistryPath();
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
  }
  ensureSeedSupportingModels();
}

export function getSupportingModels(providerKey?: ProviderKey): SupportingModelEntry[] {
  ensureSeedSupportingModels();
  const all = Array.from(supportingModelsMap.values());
  return providerKey ? all.filter((m) => m.providerKey === providerKey) : all;
}

export function upsertSupportingModels(
  entries: Array<
    Partial<SupportingModelEntry> & {
      providerKey: ProviderKey;
      modelId: string;
    }
  >,
  persist = true
): SupportingModelEntry[] {
  ensureSeedSupportingModels();
  const updated: SupportingModelEntry[] = [];
  for (const item of entries) {
    const id = sanitizeModelDocId(item.providerKey, item.modelId);
    const existing = supportingModelsMap.get(id);
    const invCostTier =
      item.costTier ||
      existing?.costTier ||
      (item.providerKey === 'huggingface'
        ? 'PAYG'
        : item.providerKey === 'ollama'
        ? 'LOCAL_FREE'
        : item.providerKey === 'openai_compatible'
        ? 'UNVERIFIED'
        : 'FREE_TIER');

    const merged: SupportingModelEntry = {
      id,
      providerKey: item.providerKey,
      modelId: item.modelId,
      displayName: item.displayName || existing?.displayName || item.modelId,
      status:
        invCostTier === 'PAYG'
          ? 'PAYG_BLOCKED'
          : item.status || existing?.status || 'AVAILABLE_UNVERIFIED',
      capabilities:
        item.capabilities && item.capabilities.length > 0
          ? item.capabilities
          : existing?.capabilities || ['CONTENT_WRITING', 'BROWSER_EXTRACTION'],
      contextWindow:
        item.contextWindow !== undefined
          ? item.contextWindow
          : existing?.contextWindow ?? null,
      costTier: invCostTier,
      supportsJsonSchema:
        item.supportsJsonSchema !== undefined
          ? item.supportsJsonSchema
          : existing?.supportsJsonSchema ?? true,
      reliabilityScore:
        item.reliabilityScore !== undefined
          ? item.reliabilityScore
          : existing?.reliabilityScore ?? 80,
      avgLatencyMs:
        item.avgLatencyMs !== undefined
          ? item.avgLatencyMs
          : existing?.avgLatencyMs ?? 0,
      calls: item.calls !== undefined ? item.calls : existing?.calls ?? 0,
      failures: item.failures !== undefined ? item.failures : existing?.failures ?? 0,
      promptTokens:
        item.promptTokens !== undefined
          ? item.promptTokens
          : existing?.promptTokens ?? 0,
      completionTokens:
        item.completionTokens !== undefined
          ? item.completionTokens
          : existing?.completionTokens ?? 0,
      totalTokens:
        item.totalTokens !== undefined ? item.totalTokens : existing?.totalTokens ?? 0,
      lastUsedAt: item.lastUsedAt !== undefined ? item.lastUsedAt : existing?.lastUsedAt ?? null,
      lastVerifiedAt:
        item.lastVerifiedAt !== undefined
          ? item.lastVerifiedAt
          : existing?.lastVerifiedAt ?? null,
      deprecatedAt:
        item.deprecatedAt !== undefined ? item.deprecatedAt : existing?.deprecatedAt ?? null,
      replacementModelId:
        item.replacementModelId !== undefined
          ? item.replacementModelId
          : existing?.replacementModelId ?? null,
      notes: item.notes || existing?.notes || '',
    };
    supportingModelsMap.set(id, merged);
    updated.push(merged);
  }
  if (persist) {
    persistProviderRegistrySync();
  }
  return updated;
}

export function markModelsDeprecated(
  providerKey: ProviderKey,
  deprecatedModelIds: string[],
  replacementModelId: string | null,
  persist = true
): SupportingModelEntry[] {
  ensureSeedSupportingModels();
  const now = new Date().toISOString();
  const changed: SupportingModelEntry[] = [];
  for (const modelId of deprecatedModelIds) {
    const id = sanitizeModelDocId(providerKey, modelId);
    const existing = supportingModelsMap.get(id);
    if (!existing || existing.status === 'DEPRECATED') continue;
    const next: SupportingModelEntry = {
      ...existing,
      status: 'DEPRECATED',
      deprecatedAt: now,
      replacementModelId: replacementModelId || existing.replacementModelId,
      notes: replacementModelId
        ? `${existing.notes ? `${existing.notes} ` : ''}Deprecated; suggested replacement: ${replacementModelId}.`.trim()
        : existing.notes,
    };
    supportingModelsMap.set(id, next);
    changed.push(next);
  }
  if (persist && changed.length > 0) {
    persistProviderRegistrySync();
  }
  return changed;
}

export function getProviderDiscoveries(): ProviderDiscoveryEvent[] {
  return [...providerDiscoveries];
}

export function appendProviderDiscovery(
  event: Omit<ProviderDiscoveryEvent, 'id' | 'timestamp'> & { timestamp?: string },
  persist = true
): ProviderDiscoveryEvent {
  const full: ProviderDiscoveryEvent = {
    id: `disc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    timestamp: event.timestamp || new Date().toISOString(),
    source: event.source,
    providerKey: event.providerKey,
    newModels: event.newModels,
    deprecatedModels: event.deprecatedModels,
    replacements: event.replacements,
    summary: event.summary,
  };
  providerDiscoveries = [full, ...providerDiscoveries].slice(0, 60);
  lastDiscoveryAt = full.timestamp;
  if (persist) {
    persistProviderRegistrySync();
  }
  return full;
}

function recordModelTelemetry(
  providerKey: ProviderKey,
  modelId: string,
  opts: {
    succeeded: boolean;
    latencyMs: number;
    status: ProviderStatus;
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  }
): void {
  ensureSeedSupportingModels();
  const id = sanitizeModelDocId(providerKey, modelId);
  const existing = supportingModelsMap.get(id);
  const now = new Date().toISOString();
  const prevCalls = existing?.calls ?? 0;
  const prevTotalLatency = (existing?.avgLatencyMs ?? 0) * prevCalls;
  const nextCalls = prevCalls + 1;
  const nextAvgLatency = Math.round((prevTotalLatency + Math.max(0, opts.latencyMs)) / nextCalls);
  const nextFailures = (existing?.failures ?? 0) + (opts.succeeded ? 0 : 1);
  const baseReliability = existing?.reliabilityScore ?? 80;
  const nextReliability = opts.succeeded
    ? Math.min(100, Math.max(baseReliability, Math.round(((nextCalls - nextFailures) / nextCalls) * 100)))
    : Math.max(10, baseReliability - (opts.status === 'AUTH_FAILED' ? 35 : opts.status === 'RATE_LIMITED' ? 12 : 18));

  let nextStatus: SupportingModelStatus = existing?.status || 'AVAILABLE_UNVERIFIED';
  if (existing?.costTier === 'PAYG' || providerKey === 'huggingface') {
    nextStatus = 'PAYG_BLOCKED';
  } else if (opts.succeeded) {
    nextStatus = 'VERIFIED_FREE';
  } else if (opts.status === 'RATE_LIMITED' || opts.status === 'QUOTA_EXHAUSTED') {
    nextStatus = 'RATE_LIMITED';
  }

  upsertSupportingModels(
    [
      {
        ...(existing || {}),
        providerKey,
        modelId,
        status: nextStatus,
        calls: nextCalls,
        failures: nextFailures,
        avgLatencyMs: nextAvgLatency,
        reliabilityScore: nextReliability,
        promptTokens: (existing?.promptTokens ?? 0) + (opts.promptTokens || 0),
        completionTokens: (existing?.completionTokens ?? 0) + (opts.completionTokens || 0),
        totalTokens: (existing?.totalTokens ?? 0) + (opts.totalTokens || 0),
        lastUsedAt: now,
        lastVerifiedAt: opts.succeeded ? now : existing?.lastVerifiedAt ?? null,
      },
    ],
    false
  );
}

export function getProviderRegistrySnapshot(): ProviderRegistrySnapshot {
  ensureSeedSupportingModels();
  return {
    updatedAt: registryUpdatedAt,
    lastDiscoveryAt,
    models: getSupportingModels(),
    discoveries: getProviderDiscoveries(),
    circuitBreakers: getCircuitBreakerSnapshot(),
    usageStats: getProviderUsageStats(),
  };
}

ensureSeedSupportingModels();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getHuggingFaceKey(): string | undefined {
  const k1 = process.env.HUGGINGFACE_API_KEY?.trim();
  if (k1 && !isPlaceholderValue(k1)) return k1;
  const k2 = process.env.HF_TOKEN?.trim();
  if (k2 && !isPlaceholderValue(k2)) return k2;
  return undefined;
}

function isUsableSecret(val: string | undefined): boolean {
  const trimmed = val?.trim() || '';
  return Boolean(trimmed) && !isPlaceholderValue(trimmed);
}

export function extractJsonFromModelOutput<T = unknown>(rawText: string): T {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Model returned empty output when JSON was expected.');
  }

  // Try direct parse first
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // Strip markdown code fences
  }

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim()) as T;
    } catch {
      // Fall through to bracket scan
    }
  }

  const firstObj = trimmed.indexOf('{');
  const firstArr = trimmed.indexOf('[');
  let startIdx = -1;
  let openChar = '{';
  let closeChar = '}';
  if (firstArr !== -1 && (firstObj === -1 || firstArr < firstObj)) {
    startIdx = firstArr;
    openChar = '[';
    closeChar = ']';
  } else if (firstObj !== -1) {
    startIdx = firstObj;
  }

  if (startIdx !== -1) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = startIdx; i < trimmed.length; i += 1) {
      const ch = trimmed[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString) {
        if (ch === openChar) depth += 1;
        else if (ch === closeChar) {
          depth -= 1;
          if (depth === 0) {
            const candidate = trimmed.slice(startIdx, i + 1);
            return JSON.parse(candidate) as T;
          }
        }
      }
    }
  }

  throw new Error(`Unable to parse structured JSON from model output: ${trimmed.slice(0, 160)}`);
}

function getHeaderVal(headers: Headers | Record<string, string> | undefined, key: string): string | null {
  if (!headers) return null;
  if (typeof (headers as Headers).get === 'function') {
    return (headers as Headers).get(key);
  }
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v;
  }
  return null;
}

export function extractRateLimitInfo(headers?: Headers | Record<string, string>): {
  rateLimitInfo?: string;
  retryAfterMs?: number;
} {
  if (!headers) return {};
  const retryAfterRaw = getHeaderVal(headers, 'retry-after');
  const remReq =
    getHeaderVal(headers, 'x-ratelimit-remaining-requests') ||
    getHeaderVal(headers, 'x-ratelimit-remaining');
  const limitReq =
    getHeaderVal(headers, 'x-ratelimit-limit-requests') ||
    getHeaderVal(headers, 'x-ratelimit-limit');
  const remTok = getHeaderVal(headers, 'x-ratelimit-remaining-tokens');
  const resetReq = getHeaderVal(headers, 'x-ratelimit-reset-requests');

  let retryAfterMs: number | undefined;
  if (retryAfterRaw) {
    const num = Number(retryAfterRaw);
    if (Number.isFinite(num) && num >= 0) {
      retryAfterMs = Math.min(300_000, Math.max(1000, Math.round(num * 1000)));
    }
  }

  const parts: string[] = [];
  if (remReq !== null) {
    parts.push(`Requests remaining: ${remReq}${limitReq ? `/${limitReq}` : ''}`);
  }
  if (remTok !== null) {
    parts.push(`Tokens remaining: ${remTok}`);
  }
  if (resetReq) {
    parts.push(`Resets in: ${resetReq}`);
  }
  if (retryAfterRaw) {
    parts.push(`Retry-After: ${retryAfterRaw}s`);
  }

  return {
    rateLimitInfo: parts.length ? parts.join(' | ') : undefined,
    retryAfterMs,
  };
}

export function classifyProviderError(
  statusCode: number | null,
  rawMessage: string,
  headers?: Headers | Record<string, string>
): {
  classification: ProviderStatus;
  retryable: boolean;
  retryAfterMs?: number;
  rateLimitInfo?: string;
} {
  const msg = (rawMessage || '').toLowerCase();
  const { rateLimitInfo, retryAfterMs } = extractRateLimitInfo(headers);

  if (
    msg.includes('missing server environment') ||
    msg.includes('missing required credentials') ||
    msg.includes('missing api key')
  ) {
    return { classification: 'UNCONFIGURED', retryable: false };
  }

  if (
    statusCode === 401 ||
    statusCode === 403 ||
    msg.includes('api_key_invalid') ||
    msg.includes('invalid api key') ||
    msg.includes('invalid_api_key') ||
    msg.includes('unauthorized') ||
    msg.includes('authentication failed') ||
    msg.includes('incorrect api key') ||
    msg.includes('permission_denied')
  ) {
    return { classification: 'AUTH_FAILED', retryable: false, rateLimitInfo };
  }

  if (
    msg.includes('insufficient_quota') ||
    msg.includes('exceeded your current quota') ||
    msg.includes('quota exceeded') ||
    msg.includes('billing') ||
    msg.includes('credits exhausted') ||
    msg.includes('daily limit') ||
    (statusCode === 429 && (msg.includes('quota') || msg.includes('credit')))
  ) {
    return {
      classification: 'QUOTA_EXHAUSTED',
      retryable: false,
      retryAfterMs: retryAfterMs || 900_000,
      rateLimitInfo,
    };
  }

  if (
    statusCode === 429 ||
    msg.includes('rate limit') ||
    msg.includes('too many requests') ||
    msg.includes('resource_exhausted') ||
    msg.includes('tokens per minute') ||
    msg.includes('requests per minute')
  ) {
    return {
      classification: 'RATE_LIMITED',
      retryable: false, // failover immediately rather than blocking the request queue
      retryAfterMs: retryAfterMs || 60_000,
      rateLimitInfo,
    };
  }

  if (
    (statusCode !== null && statusCode >= 500) ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('aborted') ||
    msg.includes('overloaded') ||
    msg.includes('bad gateway') ||
    msg.includes('service unavailable') ||
    msg.includes('empty response') ||
    msg.includes('empty completion')
  ) {
    return { classification: 'DEGRADED', retryable: true, rateLimitInfo };
  }

  if (
    msg.includes('econnrefused') ||
    msg.includes('enotfound') ||
    msg.includes('eai_again') ||
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('dns lookup failed') ||
    msg.includes('blocked')
  ) {
    return { classification: 'UNAVAILABLE', retryable: false, rateLimitInfo };
  }

  if (statusCode === 400 || statusCode === 404) {
    return { classification: 'DEGRADED', retryable: false, rateLimitInfo };
  }

  return { classification: 'UNAVAILABLE', retryable: false, rateLimitInfo };
}

function getCircuitRecord(providerKey: ProviderKey): CircuitBreakerRecord {
  const existing = circuitBreakers.get(providerKey);
  if (existing) {
    if (existing.state === 'OPEN' && existing.cooldownUntil && Date.now() >= existing.cooldownUntil) {
      existing.state = 'HALF_OPEN';
    }
    return existing;
  }
  const init: CircuitBreakerRecord = {
    state: 'CLOSED',
    consecutiveFailures: 0,
    openedAt: null,
    cooldownUntil: null,
    tripReason: null,
  };
  circuitBreakers.set(providerKey, init);
  return init;
}

function recordCircuitSuccess(providerKey: ProviderKey): void {
  circuitBreakers.set(providerKey, {
    state: 'CLOSED',
    consecutiveFailures: 0,
    openedAt: null,
    cooldownUntil: null,
    tripReason: null,
  });
}

function recordCircuitFailure(
  providerKey: ProviderKey,
  status: ProviderStatus,
  retryAfterMs?: number
): CircuitBreakerRecord {
  const current = getCircuitRecord(providerKey);
  const consecutive = current.consecutiveFailures + 1;
  const now = Date.now();

  let shouldOpen = false;
  let cooldownMs = 60_000;

  if (status === 'AUTH_FAILED' || status === 'QUOTA_EXHAUSTED') {
    shouldOpen = true;
    cooldownMs = retryAfterMs || 900_000; // 15 minutes
  } else if (status === 'RATE_LIMITED') {
    shouldOpen = true;
    cooldownMs = retryAfterMs || 60_000;
  } else if (consecutive >= 2 || status === 'UNAVAILABLE') {
    shouldOpen = true;
    cooldownMs = 60_000;
  }

  const updated: CircuitBreakerRecord = {
    state: shouldOpen ? 'OPEN' : current.state,
    consecutiveFailures: consecutive,
    openedAt: shouldOpen ? now : current.openedAt,
    cooldownUntil: shouldOpen ? now + cooldownMs : current.cooldownUntil,
    tripReason: shouldOpen ? status : current.tripReason,
  };
  circuitBreakers.set(providerKey, updated);
  return updated;
}

export function resetProviderCircuitBreaker(providerKey?: ProviderKey): void {
  if (providerKey) {
    circuitBreakers.delete(providerKey);
    return;
  }
  circuitBreakers.clear();
}

export function getCircuitBreakerSnapshot(): Record<ProviderKey, CircuitBreakerRecord> {
  const out = {} as Record<ProviderKey, CircuitBreakerRecord>;
  for (const key of ALL_PROVIDER_KEYS) {
    out[key] = { ...getCircuitRecord(key) };
  }
  return out;
}

function recordProviderMetric(
  providerKey: ProviderKey,
  opts: {
    succeeded: boolean;
    latencyMs: number;
    usedFallback?: boolean;
    status: ProviderStatus;
    rateLimitInfo?: string;
    usageInfo?: string;
    error?: string;
  }
): void {
  const existing = providerUsageMap.get(providerKey) || {
    calls: 0,
    failures: 0,
    fallbackCount: 0,
    totalLatencyMs: 0,
    lastLatencyMs: null,
    lastStatus: 'UNTESTED' as ProviderStatus,
    rateLimitInfo: null,
    usageInfo: null,
    lastUsedAt: null,
    lastError: null,
  };

  existing.calls += 1;
  if (!opts.succeeded) existing.failures += 1;
  if (opts.usedFallback) existing.fallbackCount += 1;
  existing.totalLatencyMs += Math.max(0, opts.latencyMs);
  existing.lastLatencyMs = Math.max(0, opts.latencyMs);
  existing.lastStatus = opts.status;
  if (opts.rateLimitInfo) existing.rateLimitInfo = opts.rateLimitInfo;
  if (opts.usageInfo) existing.usageInfo = opts.usageInfo;
  existing.lastUsedAt = new Date().toISOString();
  existing.lastError = opts.succeeded ? null : opts.error ? opts.error.slice(0, 300) : existing.lastError;
  providerUsageMap.set(providerKey, existing);
}

export function getProviderUsageStats(): ProviderUsageStat[] {
  return ALL_PROVIDER_KEYS.map((providerKey) => {
    const stat = providerUsageMap.get(providerKey);
    const circuit = getCircuitRecord(providerKey);
    if (!stat) {
      return {
        providerKey,
        calls: 0,
        failures: 0,
        fallbackCount: 0,
        avgLatencyMs: 0,
        lastLatencyMs: null,
        lastStatus: hasEnvCredentialsFor(providerKey) ? 'CONFIGURED' : 'UNCONFIGURED',
        circuitState: circuit.state,
        rateLimitInfo: null,
        usageInfo: null,
        lastUsedAt: null,
        lastError: null,
      };
    }
    return {
      providerKey,
      calls: stat.calls,
      failures: stat.failures,
      fallbackCount: stat.fallbackCount,
      avgLatencyMs: stat.calls > 0 ? Math.round(stat.totalLatencyMs / stat.calls) : 0,
      lastLatencyMs: stat.lastLatencyMs,
      lastStatus: stat.lastStatus,
      circuitState: circuit.state,
      rateLimitInfo: stat.rateLimitInfo,
      usageInfo: stat.usageInfo,
      lastUsedAt: stat.lastUsedAt,
      lastError: stat.lastError,
    };
  });
}

function isPlaceholderValue(val: string): boolean {
  const upper = val.trim().toUpperCase();
  return (
    upper.startsWith('MY_') ||
    upper.startsWith('YOUR_') ||
    upper.includes('REPLACE_ME') ||
    upper === 'CHANGEME' ||
    upper === 'EXAMPLE' ||
    upper === 'PLACEHOLDER'
  );
}

function getCloudflareAccountId(): string | undefined {
  const raw = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  if (!raw || isPlaceholderValue(raw)) return undefined;
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(raw)) return undefined;
  return raw;
}

function getCloudflareBaseUrl(): string {
  const acct = getCloudflareAccountId();
  return acct
    ? `https://api.cloudflare.com/client/v4/accounts/${acct}/ai/v1`
    : 'https://api.cloudflare.com/client/v4/accounts/{CLOUDFLARE_ACCOUNT_ID}/ai/v1';
}

function hasEnvCredentialsFor(providerKey: ProviderKey): boolean {
  switch (providerKey) {
    case 'gemini':
      return isUsableSecret(process.env.GEMINI_API_KEY);
    case 'groq':
      return isUsableSecret(process.env.GROQ_API_KEY);
    case 'openrouter':
      return isUsableSecret(process.env.OPENROUTER_API_KEY);
    case 'cerebras':
      return isUsableSecret(process.env.CEREBRAS_API_KEY);
    case 'nvidia':
      return isUsableSecret(process.env.NVIDIA_API_KEY);
    case 'cloudflare':
      return Boolean(getCloudflareAccountId()) && isUsableSecret(process.env.CLOUDFLARE_API_TOKEN);
    case 'cohere':
      return isUsableSecret(process.env.COHERE_API_KEY);
    case 'huggingface':
      return Boolean(getHuggingFaceKey());
    case 'ollama':
      return isUsableSecret(process.env.OLLAMA_BASE_URL);
    case 'openai_compatible':
      return (
        isUsableSecret(process.env.OPENAI_COMPATIBLE_BASE_URL) &&
        isUsableSecret(process.env.OPENAI_COMPATIBLE_API_KEY)
      );
  }
}

function validateUrlString(val: string): { ok: boolean; reason?: string } {
  try {
    const parsed = new URL(val.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, reason: 'URL must use http:// or https://.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: 'Malformed URL syntax.' };
  }
}

export function inspectAllEnvConfigs(): EnvVarAuditItem[] {
  const specs: Array<{
    envVar: string;
    integrationKey: string;
    integrationName: string;
    category: EnvVarAuditItem['category'];
    mandatory: boolean;
    kind: 'api_key' | 'url' | 'ws_or_url' | 'host' | 'port' | 'email_or_id' | 'secret';
    freeTierLimit: string;
    recommendedAlternative: string;
  }> = [
    {
      envVar: 'GEMINI_API_KEY',
      integrationKey: 'gemini',
      integrationName: 'Google Gemini API',
      category: 'AI_PROVIDER',
      mandatory: false,
      kind: 'api_key',
      freeTierLimit: 'Google AI Studio free tier (rate-limited RPM/RPD)',
      recommendedAlternative: 'Groq free tier, OpenRouter :free models, Cerebras, Cloudflare, or Ollama',
    },
    {
      envVar: 'APP_URL',
      integrationKey: 'hosting',
      integrationName: 'Hosting Runtime URL',
      category: 'HOSTING',
      mandatory: true,
      kind: 'url',
      freeTierLimit: 'Runtime container URL (injected by host)',
      recommendedAlternative: 'Render / Fly.io / Cloud Run free tier or localhost:3000',
    },
    {
      envVar: 'GROQ_API_KEY',
      integrationKey: 'groq',
      integrationName: 'Groq Cloud Inference',
      category: 'AI_PROVIDER',
      mandatory: false,
      kind: 'api_key',
      freeTierLimit: 'Free developer tier (approx 30 RPM, model-specific RPD/TPM)',
      recommendedAlternative: 'OpenRouter :free models, Cerebras free tier, or Gemini free tier',
    },
    {
      envVar: 'OPENROUTER_API_KEY',
      integrationKey: 'openrouter',
      integrationName: 'OpenRouter (:free Routes)',
      category: 'AI_PROVIDER',
      mandatory: false,
      kind: 'api_key',
      freeTierLimit: 'Free :free endpoints (~20 RPM, 50 RPD without purchased credits)',
      recommendedAlternative: 'Groq free tier, Cerebras, or Cloudflare Workers AI',
    },
    {
      envVar: 'CEREBRAS_API_KEY',
      integrationKey: 'cerebras',
      integrationName: 'Cerebras Cloud Inference',
      category: 'AI_PROVIDER',
      mandatory: false,
      kind: 'api_key',
      freeTierLimit: 'Free tier (~30 RPM, 1M tokens/day, 65k free max context)',
      recommendedAlternative: 'Groq free tier or OpenRouter :free endpoints',
    },
    {
      envVar: 'NVIDIA_API_KEY',
      integrationKey: 'nvidia',
      integrationName: 'NVIDIA NIM API',
      category: 'AI_PROVIDER',
      mandatory: false,
      kind: 'api_key',
      freeTierLimit: 'Free developer prototyping tier (rate-limited; account setup required)',
      recommendedAlternative: 'OpenRouter :free NVIDIA Nemotron models or Groq',
    },
    {
      envVar: 'CLOUDFLARE_ACCOUNT_ID',
      integrationKey: 'cloudflare',
      integrationName: 'Cloudflare Workers AI',
      category: 'AI_PROVIDER',
      mandatory: false,
      kind: 'email_or_id',
      freeTierLimit: '10,000 Neurons/day free (resets 00:00 UTC)',
      recommendedAlternative: 'Groq free tier or Cerebras free tier',
    },
    {
      envVar: 'CLOUDFLARE_API_TOKEN',
      integrationKey: 'cloudflare',
      integrationName: 'Cloudflare Workers AI',
      category: 'AI_PROVIDER',
      mandatory: false,
      kind: 'api_key',
      freeTierLimit: 'Scoped Workers AI Read/Run token for 10,000 free daily Neurons',
      recommendedAlternative: 'Groq free tier or OpenRouter :free endpoints',
    },
    {
      envVar: 'COHERE_API_KEY',
      integrationKey: 'cohere',
      integrationName: 'Cohere Trial API',
      category: 'AI_PROVIDER',
      mandatory: false,
      kind: 'api_key',
      freeTierLimit: 'Free Trial keys: 1,000 calls/month, 20 RPM (non-commercial evaluation)',
      recommendedAlternative: 'OpenRouter :free, Groq, or Cerebras',
    },
    {
      envVar: 'HUGGINGFACE_API_KEY',
      integrationKey: 'huggingface',
      integrationName: 'Hugging Face Inference (PAYG)',
      category: 'AI_PROVIDER',
      mandatory: false,
      kind: 'api_key',
      freeTierLimit: 'PAYG — free monthly credits discontinued; blocked under $0 budget guardrail',
      recommendedAlternative: 'OpenRouter :free, Groq, Cerebras, or Ollama self-hosted',
    },
    {
      envVar: 'OLLAMA_BASE_URL',
      integrationKey: 'ollama',
      integrationName: 'Ollama (Self-Hosted)',
      category: 'AI_PROVIDER',
      mandatory: false,
      kind: 'url',
      freeTierLimit: '100% free local/tunneled execution (hardware-bound)',
      recommendedAlternative: 'Groq free tier or Google Gemini free tier',
    },
    {
      envVar: 'OPENAI_COMPATIBLE_API_KEY',
      integrationKey: 'openai_compatible',
      integrationName: 'OpenAI-Compatible Endpoint',
      category: 'AI_PROVIDER',
      mandatory: false,
      kind: 'api_key',
      freeTierLimit: 'Depends on target provider (verify zero-cost quota)',
      recommendedAlternative: 'OpenRouter :free or Groq free tier',
    },
    {
      envVar: 'OPENAI_COMPATIBLE_BASE_URL',
      integrationKey: 'openai_compatible',
      integrationName: 'OpenAI-Compatible Endpoint',
      category: 'AI_PROVIDER',
      mandatory: false,
      kind: 'url',
      freeTierLimit: 'Depends on target provider endpoint',
      recommendedAlternative: 'OpenRouter https://openrouter.ai/api/v1',
    },
    {
      envVar: 'SMTP_HOST',
      integrationKey: 'smtp',
      integrationName: 'SMTP Direct Email',
      category: 'COMMUNICATION',
      mandatory: false,
      kind: 'host',
      freeTierLimit: 'Brevo (300/day free), Mailjet (200/day free), or Gmail App SMTP',
      recommendedAlternative: 'Brevo free SMTP relay or OUTREACH_WEBHOOK_URL with n8n',
    },
    {
      envVar: 'SMTP_PORT',
      integrationKey: 'smtp',
      integrationName: 'SMTP Direct Email',
      category: 'COMMUNICATION',
      mandatory: false,
      kind: 'port',
      freeTierLimit: 'Standard TLS/STARTTLS ports 465 or 587',
      recommendedAlternative: 'Port 587 (STARTTLS) or webhook delivery',
    },
    {
      envVar: 'SMTP_USER',
      integrationKey: 'smtp',
      integrationName: 'SMTP Direct Email',
      category: 'COMMUNICATION',
      mandatory: false,
      kind: 'email_or_id',
      freeTierLimit: 'Sender authentication username',
      recommendedAlternative: 'Free SMTP relay login or mailto handoff',
    },
    {
      envVar: 'SMTP_PASS',
      integrationKey: 'smtp',
      integrationName: 'SMTP Direct Email',
      category: 'COMMUNICATION',
      mandatory: false,
      kind: 'secret',
      freeTierLimit: 'App password / SMTP relay token',
      recommendedAlternative: 'Generate scoped SMTP key on Brevo free tier',
    },
    {
      envVar: 'SMTP_FROM',
      integrationKey: 'smtp',
      integrationName: 'SMTP Direct Email',
      category: 'COMMUNICATION',
      mandatory: false,
      kind: 'email_or_id',
      freeTierLimit: 'Verified sender address',
      recommendedAlternative: 'Dedicated Google/professional sender address',
    },
    {
      envVar: 'OUTREACH_WEBHOOK_URL',
      integrationKey: 'outreach_webhook',
      integrationName: 'Outreach Webhook Dispatch',
      category: 'AUTOMATION',
      mandatory: false,
      kind: 'url',
      freeTierLimit: 'Self-hosted n8n, Activepieces Community, or Make free plan',
      recommendedAlternative: 'Mailto operator handoff or free Brevo SMTP',
    },
    {
      envVar: 'BROWSER_WS_ENDPOINT',
      integrationKey: 'playwright_chromium',
      integrationName: 'Playwright Chromium Runtime',
      category: 'AUTOMATION',
      mandatory: false,
      kind: 'ws_or_url',
      freeTierLimit: 'Local headless Chromium or optional remote WS/CDP',
      recommendedAlternative: 'Built-in local headless Chromium',
    },
  ];

  return specs.map((spec) => {
    const raw =
      spec.envVar === 'HUGGINGFACE_API_KEY'
        ? process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN
        : process.env[spec.envVar];
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    const configured = Boolean(trimmed);

    if (!configured) {
      return {
        envVar: spec.envVar,
        integrationKey: spec.integrationKey,
        integrationName: spec.integrationName,
        category: spec.category,
        mandatory: spec.mandatory,
        configured: false,
        validFormat: false,
        freeTierLimit: spec.freeTierLimit,
        recommendedAlternative: spec.recommendedAlternative,
      };
    }

    if (isPlaceholderValue(trimmed)) {
      return {
        envVar: spec.envVar,
        integrationKey: spec.integrationKey,
        integrationName: spec.integrationName,
        category: spec.category,
        mandatory: spec.mandatory,
        configured: true,
        validFormat: false,
        formatIssue: 'Placeholder template value detected; set a real value in environment secrets.',
        freeTierLimit: spec.freeTierLimit,
        recommendedAlternative: spec.recommendedAlternative,
      };
    }

    let validFormat = true;
    let formatIssue: string | undefined;

    if (spec.kind === 'url') {
      const check = validateUrlString(trimmed);
      validFormat = check.ok;
      formatIssue = check.reason;
    } else if (spec.kind === 'ws_or_url') {
      try {
        const parsed = new URL(trimmed);
        if (!['ws:', 'wss:', 'http:', 'https:'].includes(parsed.protocol)) {
          validFormat = false;
          formatIssue = 'Must use ws://, wss://, http://, or https://.';
        }
      } catch {
        validFormat = false;
        formatIssue = 'Malformed WebSocket/CDP URL syntax.';
      }
    } else if (spec.kind === 'port') {
      const port = Number(trimmed);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        validFormat = false;
        formatIssue = 'Port must be an integer between 1 and 65535.';
      }
    } else if (spec.kind === 'api_key' || spec.kind === 'secret') {
      if (trimmed.length < 8 || /\s/.test(trimmed)) {
        validFormat = false;
        formatIssue = 'Credential appears malformed (too short or contains whitespace).';
      }
    } else if (spec.kind === 'host') {
      if (/\s/.test(trimmed) || !trimmed.includes('.')) {
        validFormat = false;
        formatIssue = 'Hostname appears malformed.';
      }
    } else if (spec.kind === 'email_or_id') {
      if (spec.envVar === 'SMTP_FROM' && !trimmed.includes('@')) {
        validFormat = false;
        formatIssue = 'SMTP_FROM should be a valid email address or display-name <email>.';
      }
    }

    return {
      envVar: spec.envVar,
      integrationKey: spec.integrationKey,
      integrationName: spec.integrationName,
      category: spec.category,
      mandatory: spec.mandatory,
      configured: true,
      validFormat,
      formatIssue,
      freeTierLimit: spec.freeTierLimit,
      recommendedAlternative: spec.recommendedAlternative,
    };
  });
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || isPlaceholderValue(apiKey)) {
    throw new ProviderRequestError('Missing server environment variable GEMINI_API_KEY.', {
      statusCode: null,
      classification: 'UNCONFIGURED',
      retryable: false,
    });
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function inspectProviderInventory(): ProviderInventoryItem[] {
  const hasGemini = hasEnvCredentialsFor('gemini');
  const hasGroq = hasEnvCredentialsFor('groq');
  const hasOpenRouter = hasEnvCredentialsFor('openrouter');
  const hasCerebras = hasEnvCredentialsFor('cerebras');
  const hasNvidia = hasEnvCredentialsFor('nvidia');
  const hasCloudflareAcct = Boolean(getCloudflareAccountId());
  const hasCloudflareToken = isUsableSecret(process.env.CLOUDFLARE_API_TOKEN);
  const hasCloudflare = hasCloudflareAcct && hasCloudflareToken;
  const hasCohere = hasEnvCredentialsFor('cohere');
  const hasHuggingFace = hasEnvCredentialsFor('huggingface');
  const hasOllama = hasEnvCredentialsFor('ollama');
  const hasOpenAICompatUrl = isUsableSecret(process.env.OPENAI_COMPATIBLE_BASE_URL);
  const hasOpenAICompatKey = isUsableSecret(process.env.OPENAI_COMPATIBLE_API_KEY);
  const hasOpenAICompat = hasOpenAICompatUrl && hasOpenAICompatKey;

  const statusFor = (key: ProviderKey, configured: boolean): ProviderStatus => {
    if (!configured) return 'UNCONFIGURED';
    const stat = providerUsageMap.get(key);
    return stat?.lastStatus || 'CONFIGURED';
  };

  const circuitFor = (key: ProviderKey): CircuitState => getCircuitRecord(key).state;
  const usageFor = (key: ProviderKey) => providerUsageMap.get(key);

  return [
    {
      providerKey: 'gemini',
      displayName: 'Google Gemini API',
      envVarsRequired: ['GEMINI_API_KEY'],
      envVarsConfigured: hasGemini ? ['GEMINI_API_KEY'] : [],
      missingEnvVars: hasGemini ? [] : ['GEMINI_API_KEY'],
      hasCredentials: hasGemini,
      defaultEndpoint: 'https://generativelanguage.googleapis.com',
      costTier: 'FREE_TIER',
      recommendedFreeModels: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'],
      status: statusFor('gemini', hasGemini),
      circuitState: circuitFor('gemini'),
      rateLimitInfo: usageFor('gemini')?.rateLimitInfo || null,
      usageInfo: usageFor('gemini')?.usageInfo || null,
      notes: 'Google AI Studio free tier with optional native Google Search grounding.',
    },
    {
      providerKey: 'groq',
      displayName: 'Groq Cloud Inference',
      envVarsRequired: ['GROQ_API_KEY'],
      envVarsConfigured: hasGroq ? ['GROQ_API_KEY'] : [],
      missingEnvVars: hasGroq ? [] : ['GROQ_API_KEY'],
      hasCredentials: hasGroq,
      defaultEndpoint: 'https://api.groq.com/openai/v1',
      costTier: 'FREE_TIER',
      recommendedFreeModels: ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-20b'],
      status: statusFor('groq', hasGroq),
      circuitState: circuitFor('groq'),
      rateLimitInfo: usageFor('groq')?.rateLimitInfo || null,
      usageInfo: usageFor('groq')?.usageInfo || null,
      notes: 'High-speed LPU inference (~30 RPM, model-specific RPD/TPM on free tier).',
    },
    {
      providerKey: 'openrouter',
      displayName: 'OpenRouter',
      envVarsRequired: ['OPENROUTER_API_KEY'],
      envVarsConfigured: hasOpenRouter ? ['OPENROUTER_API_KEY'] : [],
      missingEnvVars: hasOpenRouter ? [] : ['OPENROUTER_API_KEY'],
      hasCredentials: hasOpenRouter,
      defaultEndpoint: 'https://openrouter.ai/api/v1',
      costTier: 'FREE_TIER',
      recommendedFreeModels: [
        'google/gemma-4-31b-it:free',
        'google/gemma-4-26b-a4b-it:free',
        'nvidia/nemotron-3.5-super-vl:free',
        'nvidia/nemotron-3.5-lightning:free',
      ],
      status: statusFor('openrouter', hasOpenRouter),
      circuitState: circuitFor('openrouter'),
      rateLimitInfo: usageFor('openrouter')?.rateLimitInfo || null,
      usageInfo: usageFor('openrouter')?.usageInfo || null,
      notes: 'Enforces :free routes at $0 budget (~20 RPM / 50 RPD without purchased credits).',
    },
    {
      providerKey: 'cerebras',
      displayName: 'Cerebras Cloud Inference',
      envVarsRequired: ['CEREBRAS_API_KEY'],
      envVarsConfigured: hasCerebras ? ['CEREBRAS_API_KEY'] : [],
      missingEnvVars: hasCerebras ? [] : ['CEREBRAS_API_KEY'],
      hasCredentials: hasCerebras,
      defaultEndpoint: 'https://api.cerebras.ai/v1',
      costTier: 'FREE_TIER',
      recommendedFreeModels: ['gpt-oss-120b', 'qwen-3.8-27b'],
      status: statusFor('cerebras', hasCerebras),
      circuitState: circuitFor('cerebras'),
      rateLimitInfo: usageFor('cerebras')?.rateLimitInfo || null,
      usageInfo: usageFor('cerebras')?.usageInfo || null,
      notes: 'Ultra-fast inference free tier (~30 RPM / 1M tokens/day, 65,536 free max context).',
    },
    {
      providerKey: 'nvidia',
      displayName: 'NVIDIA NIM API',
      envVarsRequired: ['NVIDIA_API_KEY'],
      envVarsConfigured: hasNvidia ? ['NVIDIA_API_KEY'] : [],
      missingEnvVars: hasNvidia ? [] : ['NVIDIA_API_KEY'],
      hasCredentials: hasNvidia,
      defaultEndpoint: 'https://integrate.api.nvidia.com/v1',
      costTier: 'FREE_TIER',
      recommendedFreeModels: ['nvidia/nemotron-3.5-super-vl-120b-a12b', 'nvidia/nemotron-3.5-lightning-30b-a3b'],
      status: statusFor('nvidia', hasNvidia),
      circuitState: circuitFor('nvidia'),
      rateLimitInfo: usageFor('nvidia')?.rateLimitInfo || null,
      usageInfo: usageFor('nvidia')?.usageInfo || null,
      notes: 'OpenAI-compatible developer prototyping endpoint (rate-limited free tier).',
    },
    {
      providerKey: 'cloudflare',
      displayName: 'Cloudflare Workers AI',
      envVarsRequired: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'],
      envVarsConfigured: [
        ...(hasCloudflareAcct ? ['CLOUDFLARE_ACCOUNT_ID'] : []),
        ...(hasCloudflareToken ? ['CLOUDFLARE_API_TOKEN'] : []),
      ],
      missingEnvVars: [
        ...(!hasCloudflareAcct ? ['CLOUDFLARE_ACCOUNT_ID'] : []),
        ...(!hasCloudflareToken ? ['CLOUDFLARE_API_TOKEN'] : []),
      ],
      hasCredentials: hasCloudflare,
      defaultEndpoint: getCloudflareBaseUrl(),
      costTier: 'FREE_TIER',
      recommendedFreeModels: ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/meta/llama-3.1-8b-instruct-fast'],
      status: statusFor('cloudflare', hasCloudflare),
      circuitState: circuitFor('cloudflare'),
      rateLimitInfo: usageFor('cloudflare')?.rateLimitInfo || null,
      usageInfo: usageFor('cloudflare')?.usageInfo || null,
      notes: '10,000 free Neurons/day resetting at 00:00 UTC via Workers AI OpenAI endpoint.',
    },
    {
      providerKey: 'cohere',
      displayName: 'Cohere Trial API',
      envVarsRequired: ['COHERE_API_KEY'],
      envVarsConfigured: hasCohere ? ['COHERE_API_KEY'] : [],
      missingEnvVars: hasCohere ? [] : ['COHERE_API_KEY'],
      hasCredentials: hasCohere,
      defaultEndpoint: 'https://api.cohere.ai/compatibility/v1',
      costTier: 'FREE_TIER',
      recommendedFreeModels: ['command-a-plus-05-2026', 'command-a-reasoning'],
      status: statusFor('cohere', hasCohere),
      circuitState: circuitFor('cohere'),
      rateLimitInfo: usageFor('cohere')?.rateLimitInfo || null,
      usageInfo: usageFor('cohere')?.usageInfo || null,
      notes: 'Free Trial keys limited to 1,000 API calls/month and 20 RPM (non-commercial).',
    },
    {
      providerKey: 'huggingface',
      displayName: 'Hugging Face Inference (PAYG)',
      envVarsRequired: ['HUGGINGFACE_API_KEY'],
      envVarsConfigured: hasHuggingFace ? ['HUGGINGFACE_API_KEY'] : [],
      missingEnvVars: hasHuggingFace ? [] : ['HUGGINGFACE_API_KEY'],
      hasCredentials: hasHuggingFace,
      defaultEndpoint: 'https://router.huggingface.co/v1',
      costTier: 'PAYG',
      recommendedFreeModels: ['Qwen/Qwen2.5-72B-Instruct', 'mistralai/Mistral-7B-Instruct-v0.3'],
      status: statusFor('huggingface', hasHuggingFace),
      circuitState: circuitFor('huggingface'),
      rateLimitInfo: usageFor('huggingface')?.rateLimitInfo || null,
      usageInfo: usageFor('huggingface')?.usageInfo || null,
      notes: 'Reclassified PAYG: Hugging Face discontinued free monthly inference credits; blocked at $0 budget.',
    },
    {
      providerKey: 'ollama',
      displayName: 'Ollama (Self-Hosted)',
      envVarsRequired: ['OLLAMA_BASE_URL'],
      envVarsConfigured: hasOllama ? ['OLLAMA_BASE_URL'] : [],
      missingEnvVars: hasOllama ? [] : ['OLLAMA_BASE_URL'],
      hasCredentials: hasOllama,
      defaultEndpoint: process.env.OLLAMA_BASE_URL?.trim() || 'Not configured',
      costTier: 'LOCAL_FREE',
      recommendedFreeModels: ['llama3.2', 'qwen2.5:7b', 'mistral'],
      status: statusFor('ollama', hasOllama),
      circuitState: circuitFor('ollama'),
      rateLimitInfo: usageFor('ollama')?.rateLimitInfo || null,
      usageInfo: usageFor('ollama')?.usageInfo || null,
      notes: 'Zero-cost local or tunneled open-weight models via OLLAMA_BASE_URL.',
    },
    {
      providerKey: 'openai_compatible',
      displayName: 'OpenAI-Compatible Endpoint',
      envVarsRequired: ['OPENAI_COMPATIBLE_BASE_URL', 'OPENAI_COMPATIBLE_API_KEY'],
      envVarsConfigured: [
        ...(hasOpenAICompatUrl ? ['OPENAI_COMPATIBLE_BASE_URL'] : []),
        ...(hasOpenAICompatKey ? ['OPENAI_COMPATIBLE_API_KEY'] : []),
      ],
      missingEnvVars: [
        ...(!hasOpenAICompatUrl ? ['OPENAI_COMPATIBLE_BASE_URL'] : []),
        ...(!hasOpenAICompatKey ? ['OPENAI_COMPATIBLE_API_KEY'] : []),
      ],
      hasCredentials: hasOpenAICompat,
      defaultEndpoint: process.env.OPENAI_COMPATIBLE_BASE_URL?.trim() || 'Not configured',
      costTier: 'UNVERIFIED',
      recommendedFreeModels: ['custom-model'],
      status: statusFor('openai_compatible', hasOpenAICompat),
      circuitState: circuitFor('openai_compatible'),
      rateLimitInfo: usageFor('openai_compatible')?.rateLimitInfo || null,
      usageInfo: usageFor('openai_compatible')?.usageInfo || null,
      notes: 'Custom OpenAI-compatible runtime (vLLM, LM Studio, DeepSeek, Mistral); blocked at $0 unless verified free.',
    },
  ];
}

export function inspectIntegrationStatus() {
  const providers = inspectProviderInventory();
  const hasSmtp = Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
  const hasOutreachWebhook = Boolean(process.env.OUTREACH_WEBHOOK_URL?.trim());

  return {
    providers,
    channels: [
      {
        key: 'outreach_webhook',
        name: 'Outreach Webhook Dispatch',
        configured: hasOutreachWebhook,
        requiredEnvVars: ['OUTREACH_WEBHOOK_URL'],
        missingEnvVars: hasOutreachWebhook ? [] : ['OUTREACH_WEBHOOK_URL'],
        description: 'Dispatches approved outreach payloads to an external automation webhook (n8n, Make, or custom mailer).',
      },
      {
        key: 'smtp',
        name: 'SMTP Direct Email',
        configured: hasSmtp,
        requiredEnvVars: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM'],
        missingEnvVars: [
          ...(!process.env.SMTP_HOST?.trim() ? ['SMTP_HOST'] : []),
          ...(!process.env.SMTP_PORT?.trim() ? ['SMTP_PORT'] : []),
          ...(!process.env.SMTP_USER?.trim() ? ['SMTP_USER'] : []),
          ...(!process.env.SMTP_PASS?.trim() ? ['SMTP_PASS'] : []),
          ...(!process.env.SMTP_FROM?.trim() ? ['SMTP_FROM'] : []),
        ],
        description: 'Sends approved personalized emails directly when SMTP credentials are configured in environment secrets.',
      },
      {
        key: 'playwright_chromium',
        name: 'Playwright Chromium Runtime',
        configured: true,
        requiredEnvVars: [],
        missingEnvVars: [],
        description: process.env.BROWSER_WS_ENDPOINT?.trim()
          ? 'Configured to connect to remote Playwright WebSocket/CDP browser endpoint.'
          : 'Local headless Chromium engine running on the Node.js backend with isolated user contexts.',
      },
    ],
  };
}

function describeSchemaForPrompt(schema: Schema, depth = 0): string {
  if (!schema || depth > 3) return 'valid JSON';
  if (schema.type === Type.ARRAY && schema.items) {
    return `JSON array of ${describeSchemaForPrompt(schema.items, depth + 1)}`;
  }
  if (schema.type === Type.OBJECT && schema.properties) {
    const fields = Object.entries(schema.properties)
      .map(([k, v]) => `"${k}": ${v.type === Type.ARRAY ? 'array' : v.type === Type.NUMBER ? 'number' : v.type === Type.BOOLEAN ? 'boolean' : 'string'}`)
      .join(', ');
    return `JSON object with keys { ${fields} }`;
  }
  return 'valid JSON';
}

async function callOpenAICompatible(
  baseUrl: string,
  apiKey: string | undefined,
  model: string,
  prompt: string,
  systemInstruction?: string,
  opts?: {
    allowLoopback?: boolean;
    maxTokens?: number;
    expectsJson?: boolean;
    extraHeaders?: Record<string, string>;
  }
): Promise<{
  content: string;
  rateLimitInfo?: string;
  usageInfo?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}> {
  await assertSafePublicUrl(baseUrl, { allowLoopback: opts?.allowLoopback });
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts?.extraHeaders || {}),
  };
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  const messages: Array<{ role: string; content: string }> = [];
  if (systemInstruction) {
    messages.push({ role: 'system', content: systemInstruction });
  }
  messages.push({ role: 'user', content: prompt });

  let resp: Response;
  try {
    resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages,
        temperature: opts?.expectsJson ? 0.2 : 0.4,
        ...(opts?.maxTokens ? { max_tokens: opts.maxTokens } : {}),
      }),
      signal: AbortSignal.timeout(30000),
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const classified = classifyProviderError(null, rawMsg);
    throw new ProviderRequestError(`Provider request error: ${rawMsg.slice(0, 260)}`, {
      statusCode: null,
      classification: classified.classification,
      retryable: classified.retryable,
    });
  }

  const headerMeta = extractRateLimitInfo(resp.headers);
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    const fullMsg = `Provider HTTP ${resp.status}: ${errText.slice(0, 300)}`;
    const classified = classifyProviderError(resp.status, fullMsg, resp.headers);
    throw new ProviderRequestError(fullMsg, {
      statusCode: resp.status,
      classification: classified.classification,
      retryable: classified.retryable,
      retryAfterMs: classified.retryAfterMs,
      rateLimitInfo: classified.rateLimitInfo,
    });
  }

  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new ProviderRequestError('Provider returned empty completion payload.', {
      statusCode: 200,
      classification: 'DEGRADED',
      retryable: true,
      rateLimitInfo: headerMeta.rateLimitInfo,
    });
  }

  const promptTokens = data.usage?.prompt_tokens || 0;
  const completionTokens = data.usage?.completion_tokens || 0;
  const totalTokens = data.usage?.total_tokens || promptTokens + completionTokens;
  const usageInfo = totalTokens
    ? `Last call: ${totalTokens} tokens (${promptTokens} in / ${completionTokens} out)`
    : undefined;

  return {
    content,
    rateLimitInfo: headerMeta.rateLimitInfo,
    usageInfo,
    promptTokens,
    completionTokens,
    totalTokens,
  };
}

function getApiKeyForProvider(providerKey: ProviderKey): string | undefined {
  switch (providerKey) {
    case 'gemini':
      return process.env.GEMINI_API_KEY?.trim();
    case 'groq':
      return process.env.GROQ_API_KEY?.trim();
    case 'openrouter':
      return process.env.OPENROUTER_API_KEY?.trim();
    case 'cerebras':
      return process.env.CEREBRAS_API_KEY?.trim();
    case 'nvidia':
      return process.env.NVIDIA_API_KEY?.trim();
    case 'cloudflare':
      return process.env.CLOUDFLARE_API_TOKEN?.trim();
    case 'cohere':
      return process.env.COHERE_API_KEY?.trim();
    case 'huggingface':
      return getHuggingFaceKey();
    case 'openai_compatible':
      return process.env.OPENAI_COMPATIBLE_API_KEY?.trim();
    case 'ollama':
      return undefined;
  }
}

function getExtraHeadersForProvider(providerKey: ProviderKey): Record<string, string> | undefined {
  if (providerKey === 'openrouter') {
    return {
      'HTTP-Referer': process.env.APP_URL?.trim() || 'https://handshake-scout.local',
      'X-Title': 'Handshake Scout',
    };
  }
  return undefined;
}

export async function testProviderConnection(
  providerKey: ProviderKey,
  customEndpoint?: string,
  selectedModel?: string
): Promise<ProviderTestResult> {
  const started = Date.now();
  const item = inspectProviderInventory().find((p) => p.providerKey === providerKey);
  if (!item) {
    return {
      providerKey,
      status: 'UNAVAILABLE',
      latencyMs: Date.now() - started,
      testedModel: selectedModel || '',
      availableModels: [],
      circuitState: 'OPEN',
      error: `Unknown provider "${providerKey}".`,
    };
  }

  const modelToTest = selectedModel?.trim() || item.recommendedFreeModels[0] || '';

  if (providerKey === 'gemini') {
    if (!item.hasCredentials) {
      const latencyMs = Date.now() - started;
      recordProviderMetric('gemini', {
        succeeded: false,
        latencyMs,
        status: 'UNCONFIGURED',
        error: 'Missing or placeholder GEMINI_API_KEY in server environment.',
      });
      return {
        providerKey,
        status: 'UNCONFIGURED',
        latencyMs,
        testedModel: modelToTest,
        availableModels: item.recommendedFreeModels,
        circuitState: getCircuitRecord('gemini').state,
        error: 'Missing GEMINI_API_KEY in server environment.',
      };
    }

    let discoveredModels: string[] = [...item.recommendedFreeModels];
    try {
      const ai = createGeminiClient();
      try {
        const pager = await ai.models.list({ config: { pageSize: 20 } });
        const found: string[] = [];
        for await (const m of pager) {
          const cleanName = (m.name || '').replace(/^models\//, '');
          if (cleanName && cleanName.includes('gemini')) {
            found.push(cleanName);
          }
          if (found.length >= 16) break;
        }
        if (found.length > 0) {
          discoveredModels = Array.from(new Set([...item.recommendedFreeModels, ...found])).slice(0, 20);
        }
      } catch {
        // Proceed with generation check
      }

      const resp = await ai.models.generateContent({
        model: modelToTest,
        contents: 'Respond with exactly: OK',
        config: {
          maxOutputTokens: 16,
          ...(modelToTest.startsWith('gemini-4') || modelToTest.startsWith('gemini-3')
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      });
      if (!resp.text || !resp.text.trim()) {
        throw new ProviderRequestError('Empty response from Gemini API.', {
          statusCode: 200,
          classification: 'DEGRADED',
          retryable: true,
        });
      }
      const latencyMs = Date.now() - started;
      recordCircuitSuccess('gemini');
      recordProviderMetric('gemini', {
        succeeded: true,
        latencyMs,
        status: 'HEALTHY',
        usageInfo: `Verified generation on ${modelToTest}`,
      });
      recordModelTelemetry('gemini', modelToTest, {
        succeeded: true,
        latencyMs,
        status: 'HEALTHY',
        promptTokens: resp.usageMetadata?.promptTokenCount || 0,
        completionTokens: resp.usageMetadata?.candidatesTokenCount || 0,
        totalTokens: resp.usageMetadata?.totalTokenCount || 0,
      });
      persistProviderRegistrySync();
      return {
        providerKey,
        status: 'HEALTHY',
        latencyMs,
        testedModel: modelToTest,
        availableModels: discoveredModels,
        usageInfo: `Verified generation on ${modelToTest}`,
        circuitState: 'CLOSED',
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const errMsg = err instanceof Error ? err.message : String(err);
      const classified =
        err instanceof ProviderRequestError
          ? { classification: err.classification, retryAfterMs: err.retryAfterMs, rateLimitInfo: err.rateLimitInfo }
          : classifyProviderError(null, errMsg);
      const circuit = recordCircuitFailure('gemini', classified.classification, classified.retryAfterMs);
      recordProviderMetric('gemini', {
        succeeded: false,
        latencyMs,
        status: classified.classification,
        rateLimitInfo: classified.rateLimitInfo,
        error: errMsg,
      });
      recordModelTelemetry('gemini', modelToTest, {
        succeeded: false,
        latencyMs,
        status: classified.classification,
      });
      persistProviderRegistrySync();
      return {
        providerKey,
        status: classified.classification,
        latencyMs,
        testedModel: modelToTest,
        availableModels: discoveredModels,
        rateLimitInfo: classified.rateLimitInfo,
        circuitState: circuit.state,
        error: errMsg,
      };
    }
  }

  // Non-Gemini providers
  if (!item.hasCredentials) {
    const latencyMs = Date.now() - started;
    recordProviderMetric(providerKey, {
      succeeded: false,
      latencyMs,
      status: 'UNCONFIGURED',
      error: `Missing environment variable(s): ${item.missingEnvVars.join(', ')}`,
    });
    return {
      providerKey,
      status: 'UNCONFIGURED',
      latencyMs,
      testedModel: modelToTest,
      availableModels: item.recommendedFreeModels,
      circuitState: getCircuitRecord(providerKey).state,
      error: `Missing environment variable(s): ${item.missingEnvVars.join(', ')}`,
    };
  }

  const usingServerOllamaEnv = providerKey === 'ollama' && !customEndpoint?.trim();
  const baseUrl = customEndpoint?.trim() || item.defaultEndpoint;
  const apiKey = getApiKeyForProvider(providerKey);
  const extraHeaders = getExtraHeadersForProvider(providerKey);

  let discoveredModels = [...item.recommendedFreeModels];

  try {
    await assertSafePublicUrl(baseUrl, { allowLoopback: usingServerOllamaEnv });

    if (providerKey === 'ollama') {
      const tagsUrl = `${baseUrl.replace(/\/+$/, '')}/api/tags`;
      const resp = await fetch(tagsUrl, { signal: AbortSignal.timeout(10000) });
      if (!resp.ok) {
        const cls = classifyProviderError(resp.status, `Ollama HTTP ${resp.status}`, resp.headers);
        throw new ProviderRequestError(`Ollama HTTP ${resp.status}`, {
          statusCode: resp.status,
          classification: cls.classification,
          retryable: cls.retryable,
        });
      }
      const json = (await resp.json()) as { models?: Array<{ name: string }> };
      const models = (json.models || []).map((m) => m.name).filter(Boolean);
      if (models.length) {
        discoveredModels = models.slice(0, 20);
      }
      const actualModel = selectedModel?.trim() || discoveredModels[0] || modelToTest;

      const gen = await callOpenAICompatible(
        `${baseUrl.replace(/\/+$/, '')}/v1`,
        undefined,
        actualModel,
        'Reply with OK',
        undefined,
        { allowLoopback: usingServerOllamaEnv, maxTokens: 16 }
      );

      const latencyMs = Date.now() - started;
      recordCircuitSuccess('ollama');
      recordProviderMetric('ollama', {
        succeeded: true,
        latencyMs,
        status: 'HEALTHY',
        usageInfo: gen.usageInfo || `Verified ${actualModel}`,
      });
      recordModelTelemetry('ollama', actualModel, {
        succeeded: true,
        latencyMs,
        status: 'HEALTHY',
        promptTokens: gen.promptTokens,
        completionTokens: gen.completionTokens,
        totalTokens: gen.totalTokens,
      });
      persistProviderRegistrySync();
      return {
        providerKey,
        status: 'HEALTHY',
        latencyMs,
        testedModel: actualModel,
        availableModels: discoveredModels,
        usageInfo: gen.usageInfo || `Verified local generation on ${actualModel}`,
        circuitState: 'CLOSED',
      };
    }

    // OpenAI-compatible model discovery (skip /models on Cloudflare if unsupported cleanly; handle 404 gracefully)
    const modelsUrl = `${baseUrl.replace(/\/+$/, '')}/models`;
    const modelsResp = await fetch(modelsUrl, {
      headers: {
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        ...(extraHeaders || {}),
      },
      signal: AbortSignal.timeout(12000),
    });

    if (modelsResp.ok) {
      const payload = (await modelsResp.json()) as {
        data?: Array<{ id: string; context_length?: number }>;
      };
      const found = (payload.data || [])
        .map((m) => m.id)
        .filter((id) =>
          providerKey === 'openrouter' ? id.includes(':free') || item.recommendedFreeModels.includes(id) : true
        )
        .slice(0, 25);
      if (found.length > 0) {
        discoveredModels = Array.from(new Set([...item.recommendedFreeModels, ...found])).slice(0, 25);
      }
    } else if (modelsResp.status === 401 || modelsResp.status === 403) {
      const errText = await modelsResp.text().catch(() => '');
      throw new ProviderRequestError(`Authentication HTTP ${modelsResp.status}: ${errText.slice(0, 240)}`, {
        statusCode: modelsResp.status,
        classification: 'AUTH_FAILED',
        retryable: false,
      });
    }

    const activeModel = selectedModel?.trim() || discoveredModels[0] || modelToTest;
    const gen = await callOpenAICompatible(
      baseUrl,
      apiKey,
      activeModel,
      'Reply with OK',
      undefined,
      { maxTokens: 16, extraHeaders }
    );

    const latencyMs = Date.now() - started;
    recordCircuitSuccess(providerKey);
    recordProviderMetric(providerKey, {
      succeeded: true,
      latencyMs,
      status: 'HEALTHY',
      rateLimitInfo: gen.rateLimitInfo,
      usageInfo: gen.usageInfo || `Verified ${activeModel}`,
    });
    recordModelTelemetry(providerKey, activeModel, {
      succeeded: true,
      latencyMs,
      status: 'HEALTHY',
      promptTokens: gen.promptTokens,
      completionTokens: gen.completionTokens,
      totalTokens: gen.totalTokens,
    });
    persistProviderRegistrySync();
    return {
      providerKey,
      status: 'HEALTHY',
      latencyMs,
      testedModel: activeModel,
      availableModels: discoveredModels,
      rateLimitInfo: gen.rateLimitInfo,
      usageInfo: gen.usageInfo || `Verified live generation on ${activeModel}`,
      circuitState: 'CLOSED',
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const errMsg = err instanceof Error ? err.message : String(err);
    const classified =
      err instanceof ProviderRequestError
        ? { classification: err.classification, retryAfterMs: err.retryAfterMs, rateLimitInfo: err.rateLimitInfo }
        : classifyProviderError(null, errMsg);
    const circuit = recordCircuitFailure(providerKey, classified.classification, classified.retryAfterMs);
    recordProviderMetric(providerKey, {
      succeeded: false,
      latencyMs,
      status: classified.classification,
      rateLimitInfo: classified.rateLimitInfo,
      error: errMsg,
    });
    recordModelTelemetry(providerKey, modelToTest, {
      succeeded: false,
      latencyMs,
      status: classified.classification,
    });
    persistProviderRegistrySync();
    return {
      providerKey,
      status: classified.classification,
      latencyMs,
      testedModel: modelToTest,
      availableModels: discoveredModels,
      rateLimitInfo: classified.rateLimitInfo,
      circuitState: circuit.state,
      error: errMsg,
    };
  }
}

async function defaultExecuteSingleProvider(
  input: ProviderExecutionInput
): Promise<ProviderExecutionOutput> {
  const { providerKey, model, prompt, systemInstruction, responseSchema } = input;
  const inventory = inspectProviderInventory().find((p) => p.providerKey === providerKey);
  if (!inventory || !inventory.hasCredentials) {
    throw new ProviderRequestError(`Provider "${providerKey}" is unconfigured.`, {
      statusCode: null,
      classification: 'UNCONFIGURED',
      retryable: false,
    });
  }

  const zeroBudget = input.monthlyBudgetUsd === 0 || input.allowPaidProviders === false;
  if ((inventory.costTier === 'PAYG' || inventory.costTier === 'UNVERIFIED') && zeroBudget) {
    throw new ProviderRequestError(
      `Zero-budget guardrail blocked non-free provider "${providerKey}" (${inventory.costTier}).`,
      {
        statusCode: null,
        classification: 'UNAVAILABLE',
        retryable: false,
      }
    );
  }

  if (providerKey === 'gemini') {
    const ai = createGeminiClient();
    const safeModel = model?.trim() || 'gemini-4-hydrogen';
    const config: Record<string, unknown> = {};
    if (systemInstruction) {
      config.systemInstruction = systemInstruction;
    }
    if (responseSchema) {
      config.responseMimeType = 'application/json';
      config.responseSchema = responseSchema;
    }

    try {
      const response = await ai.models.generateContent({
        model: safeModel,
        contents: prompt,
        config,
      });
      const text = (response.text ?? '').trim();
      if (!text) {
        throw new ProviderRequestError('Gemini returned an empty response.', {
          statusCode: 200,
          classification: 'DEGRADED',
          retryable: true,
        });
      }
      const usageMeta = response.usageMetadata;
      const usageInfo = usageMeta?.totalTokenCount
        ? `Last call: ${usageMeta.totalTokenCount} tokens (${usageMeta.promptTokenCount || 0} in / ${usageMeta.candidatesTokenCount || 0} out)`
        : undefined;
      return { text, modelUsed: safeModel, usageInfo };
    } catch (err) {
      if (err instanceof ProviderRequestError) throw err;
      const errMsg = err instanceof Error ? err.message : String(err);
      const statusMatch = errMsg.match(/\b(401|403|404|429|500|502|503|504)\b/);
      const statusCode = statusMatch ? Number(statusMatch[1]) : null;
      const cls = classifyProviderError(statusCode, errMsg);
      throw new ProviderRequestError(errMsg, {
        statusCode,
        classification: cls.classification,
        retryable: cls.retryable,
        retryAfterMs: cls.retryAfterMs,
        rateLimitInfo: cls.rateLimitInfo,
      });
    }
  }

  const apiKey = getApiKeyForProvider(providerKey);
  const extraHeaders = getExtraHeadersForProvider(providerKey);
  let chosenModel = model?.trim() || inventory.recommendedFreeModels[0];

  // Zero-budget safety for OpenRouter: NEVER execute non-:free routes under $0 budget
  if (providerKey === 'openrouter' && zeroBudget && !chosenModel.endsWith(':free')) {
    chosenModel =
      inventory.recommendedFreeModels.find((m) => m.endsWith(':free')) ||
      'google/gemma-4-31b-it:free';
  }

  const baseUrl =
    providerKey === 'ollama'
      ? `${inventory.defaultEndpoint.replace(/\/+$/, '')}/v1`
      : inventory.defaultEndpoint;

  let effectivePrompt = prompt;
  let effectiveSys = systemInstruction || '';
  if (responseSchema) {
    const schemaSummary = describeSchemaForPrompt(responseSchema);
    effectiveSys = `${effectiveSys ? `${effectiveSys}\n` : ''}CRITICAL OUTPUT FORMAT: Respond strictly with raw valid JSON matching ${schemaSummary}. Do not include markdown prose outside JSON.`.trim();
    effectivePrompt = `${prompt}\n\nReturn ONLY valid JSON matching ${schemaSummary}.`;
  }

  const out = await callOpenAICompatible(
    baseUrl,
    apiKey,
    chosenModel,
    effectivePrompt,
    effectiveSys || undefined,
    {
      allowLoopback: providerKey === 'ollama',
      expectsJson: Boolean(responseSchema),
      extraHeaders,
    }
  );

  if (responseSchema) {
    extractJsonFromModelOutput(out.content);
  }

  return {
    text: out.content,
    modelUsed: chosenModel,
    rateLimitInfo: out.rateLimitInfo,
    usageInfo: out.usageInfo,
  };
}

function scoreProviderForCapability(
  providerKey: ProviderKey,
  taskCategory: TaskCategory | undefined,
  priorities: ProviderKey[],
  invMap: Map<ProviderKey, ProviderInventoryItem>,
  zeroBudget: boolean
): number {
  const inv = invMap.get(providerKey);
  let score = 0;

  // 1. Priority order score (default failover order or org priorities)
  const priIdx = priorities.indexOf(providerKey);
  score += priIdx >= 0 ? (20 - priIdx) * 3 : 0;

  // 2. Cost tier compliance
  if (zeroBudget && (inv?.costTier === 'PAYG' || inv?.costTier === 'UNVERIFIED')) {
    score -= 1000;
  } else if (inv?.costTier === 'FREE_TIER' || inv?.costTier === 'LOCAL_FREE') {
    score += 20;
  }

  // 3. Credentials & Circuit breaker state
  if (inv?.hasCredentials) score += 40;
  const circuit = getCircuitRecord(providerKey);
  if (circuit.state === 'CLOSED') score += 30;
  else if (circuit.state === 'HALF_OPEN') score += 8;
  else score -= 500;

  // 4. Capability match + historical model reliability in Supporting Model Registry
  const activeModels = getSupportingModels(providerKey).filter(
    (m) => m.status !== 'DEPRECATED' && (m.status !== 'PAYG_BLOCKED' || !zeroBudget)
  );
  if (activeModels.length > 0) {
    const matching = taskCategory
      ? activeModels.filter((m) => m.capabilities.includes(taskCategory))
      : activeModels;
    const pool = matching.length > 0 ? matching : activeModels;
    const bestRel = Math.max(...pool.map((m) => m.reliabilityScore));
    score += Math.round(bestRel * 0.4) + (matching.length > 0 && taskCategory ? 18 : 0);
  }

  return score;
}

function buildOrderedCandidateChain(
  options: GenerationOptions,
  inventory: ProviderInventoryItem[]
): ProviderKey[] {
  const ordered: ProviderKey[] = [];
  const pushUnique = (key?: ProviderKey | 'auto') => {
    if (key && key !== 'auto' && ALL_PROVIDER_KEYS.includes(key) && !ordered.includes(key)) {
      ordered.push(key);
    }
  };

  const priorities: ProviderKey[] = [];
  if (Array.isArray(options.providerPriorities)) {
    for (const p of options.providerPriorities) {
      if (ALL_PROVIDER_KEYS.includes(p) && !priorities.includes(p)) priorities.push(p);
    }
  }
  for (const p of DEFAULT_FAILOVER_PRIORITIES) {
    if (!priorities.includes(p)) priorities.push(p);
  }

  if (options.preferredProvider && options.preferredProvider !== 'auto') {
    pushUnique(options.preferredProvider);
    if (options.allowAutoFailover === false) {
      return ordered;
    }
    pushUnique(options.fallbackProvider);
    for (const p of priorities) {
      pushUnique(p);
    }
    return ordered;
  }

  // Dynamic capability-based ranking for 'auto' or omitted preferredProvider
  const invMap = new Map(inventory.map((i) => [i.providerKey, i]));
  const zeroBudget = options.monthlyBudgetUsd === 0 || options.allowPaidProviders === false;

  const ranked = [...ALL_PROVIDER_KEYS].sort((a, b) => {
    const diff =
      scoreProviderForCapability(b, options.taskCategory, priorities, invMap, zeroBudget) -
      scoreProviderForCapability(a, options.taskCategory, priorities, invMap, zeroBudget);
    if (diff !== 0) return diff;
    return priorities.indexOf(a) - priorities.indexOf(b);
  });

  if (options.fallbackProvider && ALL_PROVIDER_KEYS.includes(options.fallbackProvider)) {
    // Keep fallback in top tier if tied, but capability order stays authoritative
  }
  return options.allowAutoFailover === false ? ranked.slice(0, 1) : ranked;
}

function selectBestModelForCandidate(
  candidateKey: ProviderKey,
  isPrimaryCandidate: boolean,
  options: GenerationOptions,
  invItem: ProviderInventoryItem | undefined,
  zeroBudget: boolean
): string {
  const explicitModel = options.preferredModel?.trim();
  const hasExplicitModel = Boolean(explicitModel) && explicitModel!.toLowerCase() !== 'auto';

  if (isPrimaryCandidate && hasExplicitModel) {
    if (
      candidateKey === 'openrouter' &&
      zeroBudget &&
      !explicitModel!.endsWith(':free')
    ) {
      return (
        invItem?.recommendedFreeModels.find((m) => m.endsWith(':free')) ||
        'google/gemma-4-31b-it:free'
      );
    }
    return explicitModel!;
  }

  const registryModels = getSupportingModels(candidateKey).filter(
    (m) =>
      m.status !== 'DEPRECATED' &&
      (m.status !== 'PAYG_BLOCKED' || !zeroBudget) &&
      (candidateKey !== 'openrouter' || !zeroBudget || m.modelId.endsWith(':free'))
  );

  if (registryModels.length > 0) {
    const taskMatches = options.taskCategory
      ? registryModels.filter((m) => m.capabilities.includes(options.taskCategory!))
      : [];
    const pool = taskMatches.length > 0 ? taskMatches : registryModels;
    const statusWeight = (s: SupportingModelStatus) =>
      s === 'VERIFIED_FREE' ? 3 : s === 'AVAILABLE_UNVERIFIED' ? 2 : s === 'RATE_LIMITED' ? 1 : 0;

    const sorted = [...pool].sort((a, b) => {
      const sw = statusWeight(b.status) - statusWeight(a.status);
      if (sw !== 0) return sw;
      const rel = b.reliabilityScore - a.reliabilityScore;
      if (rel !== 0) return rel;
      if (a.avgLatencyMs > 0 && b.avgLatencyMs > 0) {
        return a.avgLatencyMs - b.avgLatencyMs;
      }
      return 0;
    });
    if (sorted[0]?.modelId) {
      return sorted[0].modelId;
    }
  }

  return invItem?.recommendedFreeModels[0] || 'llama-3.3-70b-versatile';
}

export async function generateWithRouting(options: GenerationOptions): Promise<GenerationResult> {
  const overallStarted = Date.now();
  const executor = options.providerExecutor || defaultExecuteSingleProvider;
  const inventory = inspectProviderInventory();
  const candidates = buildOrderedCandidateChain(options, inventory);
  const primary = candidates[0];

  const providerSwitches: ProviderSwitchEvent[] = [];
  const attempts: GenerationResult['attempts'] = [];
  let lastError: Error | null = null;
  let lastFailedProvider: ProviderKey | null = null;
  let lastFailureStatus: ProviderStatus = 'UNAVAILABLE';
  let lastFailureReason = '';

  const zeroBudget = options.monthlyBudgetUsd === 0 || options.allowPaidProviders === false;

  for (const candidateKey of candidates) {
    const invItem = inventory.find((p) => p.providerKey === candidateKey);
    if (!options.providerExecutor) {
      if (!invItem || !invItem.hasCredentials) {
        continue;
      }
      if ((invItem.costTier === 'PAYG' || invItem.costTier === 'UNVERIFIED') && zeroBudget) {
        continue;
      }
    }

    const circuit = getCircuitRecord(candidateKey);
    if (circuit.state === 'OPEN') {
      if (lastFailedProvider) {
        providerSwitches.push({
          fromProvider: candidateKey,
          toProvider: candidateKey,
          reason: `Circuit breaker OPEN (${circuit.tripReason || 'recent failure'}) — skipped`,
          status: circuit.tripReason || 'UNAVAILABLE',
          timestamp: new Date().toISOString(),
        });
      }
      continue;
    }

    if (lastFailedProvider) {
      providerSwitches.push({
        fromProvider: lastFailedProvider,
        toProvider: candidateKey,
        reason: lastFailureReason.slice(0, 200),
        status: lastFailureStatus,
        timestamp: new Date().toISOString(),
      });
    }

    const modelForCandidate = selectBestModelForCandidate(
      candidateKey,
      candidateKey === primary,
      options,
      invItem,
      zeroBudget
    );

    // Max 1 transient retry with jittered exponential backoff ONLY for DEGRADED 5xx/timeout errors
    let succeeded = false;
    let output: ProviderExecutionOutput | null = null;
    const maxAttemptsForCandidate = 2;

    for (let attemptNum = 1; attemptNum <= maxAttemptsForCandidate; attemptNum += 1) {
      const attemptStart = Date.now();
      try {
        output = await executor({
          providerKey: candidateKey,
          model: modelForCandidate,
          prompt: options.prompt,
          systemInstruction: options.systemInstruction,
          responseSchema: options.responseSchema,
          monthlyBudgetUsd: options.monthlyBudgetUsd,
          allowPaidProviders: options.allowPaidProviders,
        });
        const latencyMs = Date.now() - attemptStart;
        recordCircuitSuccess(candidateKey);
        recordProviderMetric(candidateKey, {
          succeeded: true,
          latencyMs,
          usedFallback: candidateKey !== primary,
          status: 'HEALTHY',
          rateLimitInfo: output.rateLimitInfo,
          usageInfo: output.usageInfo,
        });
        recordModelTelemetry(candidateKey, output.modelUsed || modelForCandidate, {
          succeeded: true,
          latencyMs,
          status: 'HEALTHY',
        });
        attempts.push({
          providerKey: candidateKey,
          model: output.modelUsed,
          succeeded: true,
          status: 'HEALTHY',
          latencyMs,
        });
        succeeded = true;
        break;
      } catch (err) {
        const latencyMs = Date.now() - attemptStart;
        const rawMsg = err instanceof Error ? err.message : String(err);
        const pErr =
          err instanceof ProviderRequestError
            ? err
            : (() => {
                const cls = classifyProviderError(null, rawMsg);
                return new ProviderRequestError(rawMsg, {
                  statusCode: null,
                  classification: cls.classification,
                  retryable: cls.retryable,
                  retryAfterMs: cls.retryAfterMs,
                  rateLimitInfo: cls.rateLimitInfo,
                });
              })();

        lastError = pErr;
        lastFailedProvider = candidateKey;
        lastFailureStatus = pErr.classification;
        lastFailureReason = pErr.message;

        recordCircuitFailure(candidateKey, pErr.classification, pErr.retryAfterMs);
        recordProviderMetric(candidateKey, {
          succeeded: false,
          latencyMs,
          usedFallback: candidateKey !== primary,
          status: pErr.classification,
          rateLimitInfo: pErr.rateLimitInfo,
          error: pErr.message,
        });
        recordModelTelemetry(candidateKey, modelForCandidate, {
          succeeded: false,
          latencyMs,
          status: pErr.classification,
        });
        attempts.push({
          providerKey: candidateKey,
          model: modelForCandidate,
          succeeded: false,
          status: pErr.classification,
          latencyMs,
          error: pErr.message.slice(0, 240),
        });

        // NEVER retry AUTH_FAILED, QUOTA_EXHAUSTED, RATE_LIMITED, UNCONFIGURED, or non-retryable errors
        if (!pErr.retryable || attemptNum >= maxAttemptsForCandidate) {
          break;
        }
        const backoffMs = 450 * Math.pow(2, attemptNum - 1) + Math.floor(Math.random() * 250);
        await sleep(backoffMs);
      }
    }

    if (succeeded && output) {
      persistProviderRegistrySync();
      return {
        text: output.text,
        providerUsed: candidateKey,
        modelUsed: output.modelUsed,
        latencyMs: Date.now() - overallStarted,
        estimatedCostUsd: 0,
        usedFallback: candidateKey !== primary,
        providerSwitches,
        attempts,
        rateLimitInfo: output.rateLimitInfo,
      };
    }
  }

  persistProviderRegistrySync();
  const configuredCount = inventory.filter((p) => p.hasCredentials).length;
  const detail =
    lastError?.message ||
    (configuredCount === 0
      ? 'No AI provider credentials configured in server environment (GROQ_API_KEY, OPENROUTER_API_KEY, CEREBRAS_API_KEY, GEMINI_API_KEY, CLOUDFLARE_API_TOKEN, NVIDIA_API_KEY, COHERE_API_KEY, or OLLAMA_BASE_URL).'
      : 'All configured free-tier AI providers failed, are blocked at $0 budget, or have OPEN circuit breakers.');

  throw new ProviderRequestError(detail, {
    statusCode: lastError instanceof ProviderRequestError ? lastError.statusCode : null,
    classification: lastFailureStatus,
    retryable: false,
  });
}

export async function runGroundedResearch(
  query: string,
  systemInstruction?: string,
  options?: {
    uid?: string;
    preferredProvider?: AgentProviderPreference;
    fallbackProvider?: ProviderKey;
    providerPriorities?: ProviderKey[];
    taskCategory?: TaskCategory;
    allowAutoFailover?: boolean;
    monthlyBudgetUsd?: number;
  }
): Promise<GroundedResearchResult> {
  const started = Date.now();
  const inventory = inspectProviderInventory();
  const geminiConfigured = hasEnvCredentialsFor('gemini');
  const geminiCircuit = getCircuitRecord('gemini');

  const orderedChain = buildOrderedCandidateChain(
    {
      prompt: query,
      preferredProvider: options?.preferredProvider || 'auto',
      fallbackProvider: options?.fallbackProvider,
      providerPriorities: options?.providerPriorities,
      taskCategory: options?.taskCategory || 'RESEARCH_GROUNDED',
      allowAutoFailover: options?.allowAutoFailover,
      monthlyBudgetUsd: options?.monthlyBudgetUsd ?? 0,
    },
    inventory
  );

  const firstHealthyConfigured = orderedChain.find((key) => {
    const inv = inventory.find((p) => p.providerKey === key);
    if (!inv || !inv.hasCredentials) return false;
    if ((inv.costTier === 'PAYG' || inv.costTier === 'UNVERIFIED') && (options?.monthlyBudgetUsd ?? 0) === 0) {
      return false;
    }
    return getCircuitRecord(key).state !== 'OPEN';
  });

  const shouldTryGeminiFirst =
    geminiConfigured &&
    geminiCircuit.state !== 'OPEN' &&
    (options?.preferredProvider === 'gemini' || firstHealthyConfigured === 'gemini');

  if (shouldTryGeminiFirst) {
    try {
      const ai = createGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: query,
        config: {
          systemInstruction:
            systemInstruction ||
            'You are the Research Agent for Handshake Scout. Provide factual, verifiable market intelligence based strictly on live search results. Never fabricate companies, URLs, emails, or statistics.',
          tools: [{ googleSearch: {} }],
        },
      });

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const sources: Array<{ title: string; uri: string }> = [];
      const seen = new Set<string>();
      for (const chunk of chunks) {
        const web = chunk.web;
        if (web?.uri && !seen.has(web.uri)) {
          seen.add(web.uri);
          sources.push({
            title: web.title || web.uri,
            uri: web.uri,
          });
        }
      }

      const latencyMs = Date.now() - started;
      recordCircuitSuccess('gemini');
      recordProviderMetric('gemini', { succeeded: true, latencyMs, status: 'HEALTHY' });
      recordModelTelemetry('gemini', 'gemini-4-hydrogen', {
        succeeded: true,
        latencyMs,
        status: 'HEALTHY',
      });

      return {
        summary: (response.text ?? '').trim(),
        sources,
        latencyMs,
        modelUsed: 'gemini-4-hydrogen',
        providerUsed: 'gemini',
        groundingMode: 'GEMINI_GOOGLE_SEARCH',
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const cls = classifyProviderError(null, errMsg);
      recordCircuitFailure('gemini', cls.classification, cls.retryAfterMs);
      recordProviderMetric('gemini', {
        succeeded: false,
        latencyMs: Date.now() - started,
        status: cls.classification,
        error: errMsg,
      });

      if (options?.allowAutoFailover === false) {
        throw err;
      }
    }
  }

  // Grounded Search via Playwright Chromium search + capability-routed LLM synthesis
  const zeroBudget = (options?.monthlyBudgetUsd ?? 0) === 0;
  const hasAnyHealthyFreeAi = inventory.some(
    (p) =>
      p.hasCredentials &&
      (!zeroBudget || (p.costTier !== 'PAYG' && p.costTier !== 'UNVERIFIED')) &&
      getCircuitRecord(p.providerKey).state !== 'OPEN'
  );
  if (!hasAnyHealthyFreeAi) {
    throw new ProviderRequestError(
      geminiConfigured
        ? 'Gemini grounded search failed and no healthy free-tier fallback AI provider is configured.'
        : 'No healthy zero-budget AI provider credentials are configured in server environment.',
      {
        statusCode: null,
        classification: geminiConfigured ? 'UNAVAILABLE' : 'UNCONFIGURED',
        retryable: false,
      }
    );
  }

  const snap = await searchWithBrowser(options?.uid || 'research_fallback', undefined, query.slice(0, 220));
  const rawLinks = (snap.extracted?.links || [])
    .filter((l) => l.href && !l.href.includes('duckduckgo.com'))
    .slice(0, 8);
  const sources = rawLinks.map((l) => ({ title: l.text || l.href, uri: l.href }));
  const excerpt = snap.extracted?.textSnippet || '';

  const synthesisPref: AgentProviderPreference =
    options?.preferredProvider && options.preferredProvider !== 'gemini'
      ? options.preferredProvider
      : options?.fallbackProvider && options.fallbackProvider !== 'gemini'
      ? options.fallbackProvider
      : 'auto';

  const synthesized = await generateWithRouting({
    prompt: `Synthesize factual research findings from these live DuckDuckGo browser search results.
Never invent URLs, statistics, or entities not present in the search text below.

Query: ${query}

Search Results Text:
${excerpt.slice(0, 3200)}

Discovered Links:
${sources.map((s) => `- ${s.title}: ${s.uri}`).join('\n') || 'None extracted'}`,
    systemInstruction:
      systemInstruction ||
      'You are the Research Agent for Handshake Scout. Synthesize factual market intelligence strictly from the provided search results.',
    preferredProvider: synthesisPref,
    fallbackProvider: options?.fallbackProvider,
    providerPriorities: options?.providerPriorities,
    taskCategory: options?.taskCategory || 'RESEARCH_GROUNDED',
    allowAutoFailover: options?.allowAutoFailover,
    monthlyBudgetUsd: options?.monthlyBudgetUsd ?? 0,
  });

  return {
    summary: synthesized.text,
    sources,
    latencyMs: Date.now() - started,
    modelUsed: synthesized.modelUsed,
    providerUsed: synthesized.providerUsed,
    groundingMode: 'CHROMIUM_SEARCH_FALLBACK',
  };
}

const FINDINGS_SCHEMA: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      sourceUrl: { type: Type.STRING },
      relevantInfo: { type: Type.STRING },
      summary: { type: Type.STRING },
      confidence: { type: Type.STRING },
      confidenceRationale: { type: Type.STRING },
    },
    required: ['sourceUrl', 'relevantInfo', 'summary', 'confidence', 'confidenceRationale'],
  },
};

export async function runStructuredInternetResearch(
  query: string,
  systemInstruction?: string,
  options?: {
    uid?: string;
    preferredProvider?: AgentProviderPreference;
    fallbackProvider?: ProviderKey;
    providerPriorities?: ProviderKey[];
    taskCategory?: TaskCategory;
    allowAutoFailover?: boolean;
    monthlyBudgetUsd?: number;
  }
): Promise<StructuredResearchResult> {
  const grounded = await runGroundedResearch(query, systemInstruction, options);
  const discoveryDate = new Date().toISOString();

  if (!grounded.summary) {
    return { ...grounded, findings: [] };
  }

  try {
    const structured = await generateWithRouting({
      prompt: `Structure up to 6 verifiable research findings from these live search results.
Rules:
- Only cite sourceUrl values that actually appear in the Sources list below (or leave sourceUrl empty if unattributed). Never invent URLs.
- confidence MUST be HIGH, MEDIUM, or LOW based on source authority, recency, and specificity.
- relevantInfo: concrete extracted facts/quotes/entities.
- summary: concise operational takeaway.

Summary:
${grounded.summary}

Sources:
${grounded.sources.map((s) => `- ${s.title}: ${s.uri}`).join('\n') || 'None returned'}`,
      systemInstruction:
        'Convert grounded search outputs into verifiable structured research discoveries. Never fabricate URLs or evidence.',
      preferredProvider: options?.preferredProvider || grounded.providerUsed || 'auto',
      fallbackProvider: options?.fallbackProvider,
      providerPriorities: options?.providerPriorities,
      taskCategory: options?.taskCategory || 'RESEARCH_GROUNDED',
      allowAutoFailover: options?.allowAutoFailover,
      monthlyBudgetUsd: options?.monthlyBudgetUsd ?? 0,
      responseSchema: FINDINGS_SCHEMA,
    });

    const parsed = extractJsonFromModelOutput<Array<Record<string, string>>>(structured.text);
    const validConf = new Set(['HIGH', 'MEDIUM', 'LOW']);
    const findings: StructuredResearchFinding[] = parsed.slice(0, 6).map((f, idx) => ({
      sourceUrl: String(f.sourceUrl || grounded.sources[idx]?.uri || grounded.sources[0]?.uri || '').slice(0, 500),
      discoveryDate,
      relevantInfo: String(f.relevantInfo || '').slice(0, 1200),
      summary: String(f.summary || '').slice(0, 800),
      confidence: (validConf.has(String(f.confidence).toUpperCase())
        ? String(f.confidence).toUpperCase()
        : 'MEDIUM') as 'HIGH' | 'MEDIUM' | 'LOW',
      confidenceRationale: String(f.confidenceRationale || 'Derived from live web search grounding.').slice(0, 400),
    }));

    return {
      ...grounded,
      findings,
    };
  } catch {
    return {
      ...grounded,
      findings: grounded.sources.slice(0, 4).map((s) => ({
        sourceUrl: s.uri,
        discoveryDate,
        relevantInfo: s.title,
        summary: grounded.summary.slice(0, 400),
        confidence: 'MEDIUM' as const,
        confidenceRationale: 'Directly returned from live web search sources.',
      })),
    };
  }
}

export function discoverAiProviderOptions(): AIDiscoveryCandidate[] {
  const inv = inspectProviderInventory();
  const isConfigured = (k: ProviderKey) => Boolean(inv.find((i) => i.providerKey === k)?.hasCredentials);

  return [
    {
      id: 'groq-cloud',
      name: 'Groq Cloud Inference',
      providerKey: 'groq',
      pricingClassification: 'FREE_TIER_LIMITED',
      endpointUrl: 'https://api.groq.com/openai/v1',
      envVarsNeeded: ['GROQ_API_KEY'],
      alreadyConfigured: isConfigured('groq'),
      freeModels: ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-20b'],
      limitsSummary: 'Free developer tier (~30 RPM, model-specific RPD/TPM). High-speed zero-card signup.',
      compatibleAgents: ['EXECUTIVE', 'LEAD_HUNTER', 'CONTENT', 'CAMPAIGN', 'OUTREACH', 'GROWTH_STRATEGIST', 'AI_SYSTEMS', 'ANALYTICS'],
      signupChecklist: [
        'Open https://console.groq.com/keys and complete email/OAuth sign-in',
        'Create an API key under API Keys (human CAPTCHA/login verification required once)',
        'Add GROQ_API_KEY in Settings > Secrets and click Test Connection',
      ],
    },
    {
      id: 'openrouter-free',
      name: 'OpenRouter (:free Endpoints)',
      providerKey: 'openrouter',
      pricingClassification: 'FREE',
      endpointUrl: 'https://openrouter.ai/api/v1',
      envVarsNeeded: ['OPENROUTER_API_KEY'],
      alreadyConfigured: isConfigured('openrouter'),
      freeModels: ['google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free', 'nvidia/nemotron-3.5-super-vl:free', 'nvidia/nemotron-3.5-lightning:free'],
      limitsSummary: 'Free :free model routes (~20 RPM, 50 RPD without credits; non-:free routes blocked at $0 budget).',
      compatibleAgents: ['EXECUTIVE', 'RESEARCH', 'BROWSER', 'CONTENT', 'CAMPAIGN', 'OUTREACH', 'GROWTH_STRATEGIST', 'TOOL_DISCOVERY', 'ANALYTICS'],
      signupChecklist: [
        'Visit https://openrouter.ai/settings/keys and sign in',
        'Create an API key (only :free routes will be called at $0 budget)',
        'Add OPENROUTER_API_KEY in Settings > Secrets',
      ],
    },
    {
      id: 'cerebras-cloud',
      name: 'Cerebras Cloud Inference',
      providerKey: 'cerebras',
      pricingClassification: 'FREE_TIER_LIMITED',
      endpointUrl: 'https://api.cerebras.ai/v1',
      envVarsNeeded: ['CEREBRAS_API_KEY'],
      alreadyConfigured: isConfigured('cerebras'),
      freeModels: ['gpt-oss-120b', 'qwen-3.8-27b'],
      limitsSummary: 'Free tier (~30 RPM, 1M tokens/day, 65,536 free max context window).',
      compatibleAgents: ['EXECUTIVE', 'LEAD_HUNTER', 'CONTENT', 'CAMPAIGN', 'OUTREACH', 'GROWTH_STRATEGIST', 'AI_SYSTEMS'],
      signupChecklist: [
        'Register at https://cloud.cerebras.ai (human Auth0/CAPTCHA verification)',
        'Create an API key and store it as CEREBRAS_API_KEY in Settings > Secrets',
      ],
    },
    {
      id: 'google-gemini',
      name: 'Google AI Studio (Gemini)',
      providerKey: 'gemini',
      pricingClassification: 'FREE_TIER_LIMITED',
      endpointUrl: 'https://generativelanguage.googleapis.com',
      envVarsNeeded: ['GEMINI_API_KEY'],
      alreadyConfigured: isConfigured('gemini'),
      freeModels: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'],
      limitsSummary: 'Free tier with RPM/RPD limits and optional native Google Search grounding.',
      compatibleAgents: ['EXECUTIVE', 'RESEARCH', 'BROWSER', 'LEAD_HUNTER', 'CONTENT', 'CAMPAIGN', 'OUTREACH', 'GROWTH_STRATEGIST', 'TOOL_DISCOVERY', 'AI_SYSTEMS', 'ANALYTICS'],
      signupChecklist: [
        'Visit https://aistudio.google.com/apikey with the organization Google account',
        'Create a Free Tier API key (verify no paid billing attached)',
        'Add GEMINI_API_KEY in Settings > Secrets',
      ],
    },
    {
      id: 'cloudflare-workers-ai',
      name: 'Cloudflare Workers AI',
      providerKey: 'cloudflare',
      pricingClassification: 'FREE_TIER_LIMITED',
      endpointUrl: 'https://api.cloudflare.com/client/v4/accounts/{CLOUDFLARE_ACCOUNT_ID}/ai/v1',
      envVarsNeeded: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'],
      alreadyConfigured: isConfigured('cloudflare'),
      freeModels: ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/meta/llama-3.1-8b-instruct-fast'],
      limitsSummary: '10,000 free Neurons/day resetting 00:00 UTC via Workers AI OpenAI endpoint.',
      compatibleAgents: ['BROWSER', 'LEAD_HUNTER', 'CONTENT', 'OUTREACH', 'CAMPAIGN'],
      signupChecklist: [
        'Sign up at https://dash.cloudflare.com/sign-up (Turnstile verification)',
        'Create a scoped Workers AI API token and copy Account ID',
        'Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in Settings > Secrets',
      ],
    },
    {
      id: 'nvidia-nim',
      name: 'NVIDIA NIM API',
      providerKey: 'nvidia',
      pricingClassification: 'FREE_TIER_LIMITED',
      endpointUrl: 'https://integrate.api.nvidia.com/v1',
      envVarsNeeded: ['NVIDIA_API_KEY'],
      alreadyConfigured: isConfigured('nvidia'),
      freeModels: ['nvidia/nemotron-3.5-super-vl-120b-a12b', 'nvidia/nemotron-3.5-lightning-30b-a3b'],
      limitsSummary: 'Free developer evaluation tier via NVIDIA NGC (rate-limited; requires developer onboarding).',
      compatibleAgents: ['EXECUTIVE', 'ANALYTICS', 'AI_SYSTEMS', 'CONTENT', 'OUTREACH'],
      signupChecklist: [
        'Sign in at https://build.nvidia.com/explore/discover (human verification)',
        'Generate an API key from Get API Key',
        'Add NVIDIA_API_KEY in Settings > Secrets',
      ],
    },
    {
      id: 'cohere-trial',
      name: 'Cohere Trial API',
      providerKey: 'cohere',
      pricingClassification: 'TRIAL',
      endpointUrl: 'https://api.cohere.ai/compatibility/v1',
      envVarsNeeded: ['COHERE_API_KEY'],
      alreadyConfigured: isConfigured('cohere'),
      freeModels: ['command-a-plus-05-2026', 'command-a-reasoning'],
      limitsSummary: 'Trial keys: 1,000 calls/month, 20 RPM, strictly non-commercial evaluation.',
      compatibleAgents: ['CONTENT', 'OUTREACH', 'CAMPAIGN', 'ANALYTICS'],
      signupChecklist: [
        'Sign in at https://dashboard.cohere.com/api-keys (human CAPTCHA/login)',
        'Copy your default Trial API key and add COHERE_API_KEY in Settings > Secrets',
      ],
    },
    {
      id: 'ollama-local',
      name: 'Ollama (Self-Hosted / Local)',
      providerKey: 'ollama',
      pricingClassification: 'SELF_HOSTED',
      endpointUrl: 'http://127.0.0.1:11434 (or tunneled HTTPS URL)',
      envVarsNeeded: ['OLLAMA_BASE_URL'],
      alreadyConfigured: isConfigured('ollama'),
      freeModels: ['llama3.2', 'qwen2.5:7b', 'mistral'],
      limitsSummary: '100% free, zero external API rate limits; bounded only by host CPU/GPU memory.',
      compatibleAgents: ['CONTENT', 'OUTREACH', 'GROWTH_STRATEGIST', 'AI_SYSTEMS', 'ANALYTICS'],
      signupChecklist: [
        'Install Ollama on local/self-hosted server (https://ollama.com)',
        'Pull open weights: ollama pull llama3.2',
        'Set OLLAMA_BASE_URL in Settings > Secrets',
      ],
    },
    {
      id: 'huggingface-router',
      name: 'Hugging Face Inference Router (PAYG — Blocked at $0)',
      providerKey: 'huggingface',
      pricingClassification: 'PAID',
      endpointUrl: 'https://router.huggingface.co/v1',
      envVarsNeeded: ['HUGGINGFACE_API_KEY'],
      alreadyConfigured: isConfigured('huggingface'),
      freeModels: ['Qwen/Qwen2.5-72B-Instruct', 'mistralai/Mistral-7B-Instruct-v0.3'],
      limitsSummary: 'PAYG ONLY: Free monthly credits discontinued; blocked by $0 budget guardrail unless budget > $0. Note: GitHub Models was retired July 30, 2026.',
      compatibleAgents: ['CONTENT', 'CAMPAIGN'],
      signupChecklist: [
        'Only enable if monthlyBudgetUsd > $0 and Inference Providers credits are funded',
        'Prefer OpenRouter :free, Groq, or Cerebras for zero-budget operation',
      ],
    },
  ];
}

function testTcpReachability(host: string, port: number, timeoutMs = 4500): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`TCP connection to ${host}:${port} timed out after ${timeoutMs}ms.`));
    }, timeoutMs);
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.end();
      resolve();
    });
    socket.once('error', (err) => {
      clearTimeout(timer);
      socket.destroy();
      reject(err);
    });
  });
}

export async function testChannelConnectivity(
  channelKey: 'smtp' | 'outreach_webhook' | 'hosting'
): Promise<ChannelConnectivityResult> {
  const started = Date.now();
  const envAudit = inspectAllEnvConfigs();

  if (channelKey === 'smtp') {
    const smtpVars = envAudit.filter((v) => v.integrationKey === 'smtp');
    const missing = smtpVars.filter((v) => !v.configured).map((v) => v.envVar);
    if (missing.length > 0) {
      return {
        channelKey,
        name: 'SMTP Direct Email',
        configured: false,
        validFormat: false,
        status: 'MISSING_CREDENTIALS',
        latencyMs: Date.now() - started,
        missingVars: missing,
        detail: `Missing SMTP settings: ${missing.join(', ')}.`,
      };
    }
    const invalid = smtpVars.filter((v) => !v.validFormat);
    if (invalid.length > 0) {
      return {
        channelKey,
        name: 'SMTP Direct Email',
        configured: true,
        validFormat: false,
        status: 'INVALID_CONFIG',
        latencyMs: Date.now() - started,
        missingVars: [],
        detail: invalid.map((v) => `${v.envVar}: ${v.formatIssue}`).join(' '),
      };
    }

    const host = process.env.SMTP_HOST!.trim();
    const port = Number(process.env.SMTP_PORT!.trim());
    try {
      await assertSafePublicUrl(`https://${host}`);
      await testTcpReachability(host, port);
      return {
        channelKey,
        name: 'SMTP Direct Email',
        configured: true,
        validFormat: true,
        status: 'OPERATIONAL',
        latencyMs: Date.now() - started,
        missingVars: [],
        detail: `TCP handshake succeeded to SMTP host ${host}:${port}.`,
      };
    } catch (err) {
      return {
        channelKey,
        name: 'SMTP Direct Email',
        configured: true,
        validFormat: true,
        status: 'UNREACHABLE',
        latencyMs: Date.now() - started,
        missingVars: [],
        detail: err instanceof Error ? err.message : String(err),
      };
    }
  }

  if (channelKey === 'outreach_webhook') {
    const hookVar = envAudit.find((v) => v.envVar === 'OUTREACH_WEBHOOK_URL')!;
    if (!hookVar.configured) {
      return {
        channelKey,
        name: 'Outreach Webhook Dispatch',
        configured: false,
        validFormat: false,
        status: 'MISSING_CREDENTIALS',
        latencyMs: Date.now() - started,
        missingVars: ['OUTREACH_WEBHOOK_URL'],
        detail: 'Missing OUTREACH_WEBHOOK_URL in server environment.',
      };
    }
    if (!hookVar.validFormat) {
      return {
        channelKey,
        name: 'Outreach Webhook Dispatch',
        configured: true,
        validFormat: false,
        status: 'INVALID_CONFIG',
        latencyMs: Date.now() - started,
        missingVars: [],
        detail: hookVar.formatIssue || 'Invalid webhook URL format.',
      };
    }
    const url = process.env.OUTREACH_WEBHOOK_URL!.trim();
    try {
      await assertSafePublicUrl(url);
      const resp = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(6000) });
      const reachable = resp.status < 500;
      return {
        channelKey,
        name: 'Outreach Webhook Dispatch',
        configured: true,
        validFormat: true,
        status: reachable ? 'OPERATIONAL' : 'UNREACHABLE',
        latencyMs: Date.now() - started,
        missingVars: [],
        detail: `Webhook endpoint responded HTTP ${resp.status}.`,
      };
    } catch (err) {
      return {
        channelKey,
        name: 'Outreach Webhook Dispatch',
        configured: true,
        validFormat: true,
        status: 'UNREACHABLE',
        latencyMs: Date.now() - started,
        missingVars: [],
        detail: err instanceof Error ? err.message : String(err),
      };
    }
  }

  const appUrlVar = envAudit.find((v) => v.envVar === 'APP_URL')!;
  const appUrl = process.env.APP_URL?.trim() || '';
  if (!appUrlVar.configured) {
    return {
      channelKey: 'hosting',
      name: 'Hosting Runtime URL',
      configured: false,
      validFormat: false,
      status: 'MISSING_CREDENTIALS',
      latencyMs: Date.now() - started,
      missingVars: ['APP_URL'],
      detail: `APP_URL is not configured. Express server is active locally on port ${process.env.PORT || 3000}.`,
    };
  }
  return {
    channelKey: 'hosting',
    name: 'Hosting Runtime URL',
    configured: true,
    validFormat: appUrlVar.validFormat,
    status: appUrlVar.validFormat ? 'OPERATIONAL' : 'INVALID_CONFIG',
    latencyMs: Date.now() - started,
    missingVars: [],
    detail: appUrlVar.validFormat
      ? `Public runtime URL configured (${new URL(appUrl).hostname}) on port ${process.env.PORT || 3000}.`
      : appUrlVar.formatIssue || 'APP_URL has invalid format.',
  };
}
