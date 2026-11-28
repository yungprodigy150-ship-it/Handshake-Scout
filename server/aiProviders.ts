import net from 'node:net';
import { GoogleGenAI, ThinkingLevel, Type, type Schema } from '@google/genai';
import { assertSafePublicUrl } from './security.ts';

export type ProviderKey =
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'huggingface'
  | 'ollama'
  | 'openai_compatible';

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
  notes: string;
}

export interface ProviderTestResult {
  providerKey: ProviderKey;
  status: 'OPERATIONAL' | 'MISSING_CREDENTIALS' | 'UNREACHABLE';
  latencyMs: number;
  testedModel: string;
  availableModels: string[];
  error?: string;
}

export interface GenerationOptions {
  prompt: string;
  systemInstruction?: string;
  preferredProvider?: ProviderKey;
  preferredModel?: string;
  fallbackProvider?: ProviderKey;
  responseSchema?: Schema;
  monthlyBudgetUsd?: number;
  allowPaidProviders?: boolean;
}

export interface GenerationResult {
  text: string;
  providerUsed: ProviderKey;
  modelUsed: string;
  latencyMs: number;
  estimatedCostUsd: number;
  usedFallback: boolean;
}

export interface GroundedResearchResult {
  summary: string;
  sources: Array<{ title: string; uri: string }>;
  latencyMs: number;
  modelUsed: string;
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
  lastStatus: 'OPERATIONAL' | 'MISSING_CREDENTIALS' | 'UNREACHABLE' | 'UNTESTED';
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

const providerUsageMap = new Map<
  ProviderKey,
  {
    calls: number;
    failures: number;
    fallbackCount: number;
    totalLatencyMs: number;
    lastLatencyMs: number | null;
    lastStatus: 'OPERATIONAL' | 'MISSING_CREDENTIALS' | 'UNREACHABLE' | 'UNTESTED';
    lastUsedAt: string | null;
    lastError: string | null;
  }
>();

const ALL_PROVIDER_KEYS: ProviderKey[] = [
  'gemini',
  'groq',
  'openrouter',
  'huggingface',
  'ollama',
  'openai_compatible',
];

function recordProviderMetric(
  providerKey: ProviderKey,
  opts: {
    succeeded: boolean;
    latencyMs: number;
    usedFallback?: boolean;
    status?: 'OPERATIONAL' | 'MISSING_CREDENTIALS' | 'UNREACHABLE' | 'UNTESTED';
    error?: string;
  }
): void {
  const existing = providerUsageMap.get(providerKey) || {
    calls: 0,
    failures: 0,
    fallbackCount: 0,
    totalLatencyMs: 0,
    lastLatencyMs: null,
    lastStatus: 'UNTESTED' as const,
    lastUsedAt: null,
    lastError: null,
  };

  existing.calls += 1;
  if (!opts.succeeded) existing.failures += 1;
  if (opts.usedFallback) existing.fallbackCount += 1;
  existing.totalLatencyMs += Math.max(0, opts.latencyMs);
  existing.lastLatencyMs = Math.max(0, opts.latencyMs);
  existing.lastStatus = opts.status || (opts.succeeded ? 'OPERATIONAL' : 'UNREACHABLE');
  existing.lastUsedAt = new Date().toISOString();
  existing.lastError = opts.succeeded ? null : opts.error ? opts.error.slice(0, 300) : existing.lastError;
  providerUsageMap.set(providerKey, existing);
}

export function getProviderUsageStats(): ProviderUsageStat[] {
  return ALL_PROVIDER_KEYS.map((providerKey) => {
    const stat = providerUsageMap.get(providerKey);
    if (!stat) {
      return {
        providerKey,
        calls: 0,
        failures: 0,
        fallbackCount: 0,
        avgLatencyMs: 0,
        lastLatencyMs: null,
        lastStatus: 'UNTESTED',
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
      mandatory: true,
      kind: 'api_key',
      freeTierLimit: 'Google AI Studio free tier (rate-limited RPM/RPD)',
      recommendedAlternative: 'Groq free tier, OpenRouter :free models, or Ollama local runtime',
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
      freeTierLimit: 'Free developer tier (RPM/TPD quota on Llama & Mixtral)',
      recommendedAlternative: 'Google Gemini API or OpenRouter :free models',
    },
    {
      envVar: 'OPENROUTER_API_KEY',
      integrationKey: 'openrouter',
      integrationName: 'OpenRouter',
      category: 'AI_PROVIDER',
      mandatory: false,
      kind: 'api_key',
      freeTierLimit: 'Free :free model endpoints (20 RPM / daily cap)',
      recommendedAlternative: 'Groq free tier or Hugging Face Router',
    },
    {
      envVar: 'HUGGINGFACE_API_KEY',
      integrationKey: 'huggingface',
      integrationName: 'Hugging Face Inference',
      category: 'AI_PROVIDER',
      mandatory: false,
      kind: 'api_key',
      freeTierLimit: 'Free monthly serverless inference allowance',
      recommendedAlternative: 'OpenRouter :free or Ollama self-hosted',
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
      freeTierLimit: 'Local headless Chromium is active by default (100% free); optional remote WS/CDP',
      recommendedAlternative: 'Built-in local headless Chromium 155',
    },
  ];

  return specs.map((spec) => {
    const raw = process.env[spec.envVar];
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
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Missing server environment variable GEMINI_API_KEY.');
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
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasGroq = Boolean(process.env.GROQ_API_KEY?.trim());
  const hasOpenRouter = Boolean(process.env.OPENROUTER_API_KEY?.trim());
  const hasHuggingFace = Boolean(process.env.HUGGINGFACE_API_KEY?.trim());
  const hasOllama = Boolean(process.env.OLLAMA_BASE_URL?.trim());
  const hasOpenAICompatUrl = Boolean(process.env.OPENAI_COMPATIBLE_BASE_URL?.trim());
  const hasOpenAICompatKey = Boolean(process.env.OPENAI_COMPATIBLE_API_KEY?.trim());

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
      recommendedFreeModels: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'],
      notes: 'Primary orchestration, structured JSON planning, and Google Search grounding.',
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
      recommendedFreeModels: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
      notes: 'High-speed open-weight inference with free-tier rate limits.',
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
      recommendedFreeModels: ['meta-llama/llama-3.3-70b-instruct:free', 'google/gemma-3-27b-it:free'],
      notes: 'Unified model router supporting explicit :free community endpoints.',
    },
    {
      providerKey: 'huggingface',
      displayName: 'Hugging Face Inference',
      envVarsRequired: ['HUGGINGFACE_API_KEY'],
      envVarsConfigured: hasHuggingFace ? ['HUGGINGFACE_API_KEY'] : [],
      missingEnvVars: hasHuggingFace ? [] : ['HUGGINGFACE_API_KEY'],
      hasCredentials: hasHuggingFace,
      defaultEndpoint: 'https://router.huggingface.co/v1',
      costTier: 'FREE_TIER',
      recommendedFreeModels: ['Qwen/Qwen2.5-72B-Instruct', 'mistralai/Mistral-7B-Instruct-v0.3'],
      notes: 'Open-source model hub with serverless inference credits.',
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
      hasCredentials: hasOpenAICompatUrl && hasOpenAICompatKey,
      defaultEndpoint: process.env.OPENAI_COMPATIBLE_BASE_URL?.trim() || 'Not configured',
      costTier: 'UNVERIFIED',
      recommendedFreeModels: ['custom-model'],
      notes: 'Supports Together, Fireworks, DeepSeek, or vLLM OpenAI-compatible servers.',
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
          : 'Local headless Chromium 155 engine running on the Node.js backend with isolated user contexts.',
      },
    ],
  };
}

async function callOpenAICompatible(
  baseUrl: string,
  apiKey: string | undefined,
  model: string,
  prompt: string,
  systemInstruction?: string
): Promise<string> {
  await assertSafePublicUrl(baseUrl);
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  const messages: Array<{ role: string; content: string }> = [];
  if (systemInstruction) {
    messages.push({ role: 'system', content: systemInstruction });
  }
  messages.push({ role: 'user', content: prompt });

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.4,
    }),
    signal: AbortSignal.timeout(30000),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Provider HTTP ${resp.status}: ${errText.slice(0, 300)}`);
  }

  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('Provider returned empty completion payload.');
  }
  return content;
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
      status: 'UNREACHABLE',
      latencyMs: Date.now() - started,
      testedModel: selectedModel || '',
      availableModels: [],
      error: `Unknown provider "${providerKey}".`,
    };
  }

  const modelToTest = selectedModel?.trim() || item.recommendedFreeModels[0] || 'gemini-4-hydrogen';

  if (providerKey === 'gemini') {
    if (!process.env.GEMINI_API_KEY?.trim() || isPlaceholderValue(process.env.GEMINI_API_KEY)) {
      const latencyMs = Date.now() - started;
      recordProviderMetric('gemini', {
        succeeded: false,
        latencyMs,
        status: 'MISSING_CREDENTIALS',
        error: 'Missing or placeholder GEMINI_API_KEY in server environment.',
      });
      return {
        providerKey,
        status: 'MISSING_CREDENTIALS',
        latencyMs,
        testedModel: modelToTest,
        availableModels: item.recommendedFreeModels,
        error: 'Missing GEMINI_API_KEY in server environment.',
      };
    }
    try {
      const ai = createGeminiClient();
      const resp = await ai.models.generateContent({
        model: modelToTest,
        contents: 'Respond with exactly: OK',
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      if (!resp.text) {
        throw new Error('Empty response from Gemini API.');
      }
      const latencyMs = Date.now() - started;
      recordProviderMetric('gemini', { succeeded: true, latencyMs, status: 'OPERATIONAL' });
      return {
        providerKey,
        status: 'OPERATIONAL',
        latencyMs,
        testedModel: modelToTest,
        availableModels: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'],
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const errMsg = err instanceof Error ? err.message : String(err);
      recordProviderMetric('gemini', { succeeded: false, latencyMs, status: 'UNREACHABLE', error: errMsg });
      return {
        providerKey,
        status: 'UNREACHABLE',
        latencyMs,
        testedModel: modelToTest,
        availableModels: item.recommendedFreeModels,
        error: errMsg,
      };
    }
  }

  if (!item.hasCredentials && !(providerKey === 'ollama' && customEndpoint?.trim())) {
    const latencyMs = Date.now() - started;
    recordProviderMetric(providerKey, {
      succeeded: false,
      latencyMs,
      status: 'MISSING_CREDENTIALS',
      error: `Missing environment variable(s): ${item.missingEnvVars.join(', ')}`,
    });
    return {
      providerKey,
      status: 'MISSING_CREDENTIALS',
      latencyMs,
      testedModel: modelToTest,
      availableModels: item.recommendedFreeModels,
      error: `Missing environment variable(s): ${item.missingEnvVars.join(', ')}`,
    };
  }

  const baseUrl = customEndpoint?.trim() || item.defaultEndpoint;
  let apiKey: string | undefined;
  if (providerKey === 'groq') apiKey = process.env.GROQ_API_KEY;
  if (providerKey === 'openrouter') apiKey = process.env.OPENROUTER_API_KEY;
  if (providerKey === 'huggingface') apiKey = process.env.HUGGINGFACE_API_KEY;
  if (providerKey === 'openai_compatible') apiKey = process.env.OPENAI_COMPATIBLE_API_KEY;

  try {
    await assertSafePublicUrl(baseUrl);
    if (providerKey === 'ollama') {
      const tagsUrl = `${baseUrl.replace(/\/+$/, '')}/api/tags`;
      const resp = await fetch(tagsUrl, { signal: AbortSignal.timeout(10000) });
      if (!resp.ok) throw new Error(`Ollama HTTP ${resp.status}`);
      const json = (await resp.json()) as { models?: Array<{ name: string }> };
      const models = (json.models || []).map((m) => m.name);
      const latencyMs = Date.now() - started;
      recordProviderMetric('ollama', { succeeded: true, latencyMs, status: 'OPERATIONAL' });
      return {
        providerKey,
        status: 'OPERATIONAL',
        latencyMs,
        testedModel: models[0] || modelToTest,
        availableModels: models.length ? models : item.recommendedFreeModels,
      };
    }

    const modelsUrl = `${baseUrl.replace(/\/+$/, '')}/models`;
    const resp = await fetch(modelsUrl, {
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
      signal: AbortSignal.timeout(12000),
    });

    if (!resp.ok) {
      await callOpenAICompatible(baseUrl, apiKey, modelToTest, 'Reply with OK');
      const latencyMs = Date.now() - started;
      recordProviderMetric(providerKey, { succeeded: true, latencyMs, status: 'OPERATIONAL' });
      return {
        providerKey,
        status: 'OPERATIONAL',
        latencyMs,
        testedModel: modelToTest,
        availableModels: item.recommendedFreeModels,
      };
    }

    const payload = (await resp.json()) as { data?: Array<{ id: string }> };
    const discovered = (payload.data || []).slice(0, 20).map((m) => m.id);
    const latencyMs = Date.now() - started;
    recordProviderMetric(providerKey, { succeeded: true, latencyMs, status: 'OPERATIONAL' });
    return {
      providerKey,
      status: 'OPERATIONAL',
      latencyMs,
      testedModel: modelToTest,
      availableModels: discovered.length ? discovered : item.recommendedFreeModels,
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const errMsg = err instanceof Error ? err.message : String(err);
    recordProviderMetric(providerKey, { succeeded: false, latencyMs, status: 'UNREACHABLE', error: errMsg });
    return {
      providerKey,
      status: 'UNREACHABLE',
      latencyMs,
      testedModel: modelToTest,
      availableModels: item.recommendedFreeModels,
      error: errMsg,
    };
  }
}

async function executeSingleProvider(
  providerKey: ProviderKey,
  model: string,
  options: GenerationOptions
): Promise<{ text: string; modelUsed: string }> {
  if (providerKey === 'gemini') {
    const ai = createGeminiClient();
    const safeModel =
      model === 'gemini-3.1-flash-lite' || model === 'gemini-4-hydrogen'
        ? model
        : 'gemini-4-hydrogen';

    const config: Record<string, unknown> = {};
    if (options.systemInstruction) {
      config.systemInstruction = options.systemInstruction;
    }
    if (options.responseSchema) {
      config.responseMimeType = 'application/json';
      config.responseSchema = options.responseSchema;
    }

    const response = await ai.models.generateContent({
      model: safeModel,
      contents: options.prompt,
      config,
    });
    const text = (response.text ?? '').trim();
    if (!text) {
      throw new Error('Gemini returned an empty response.');
    }
    return { text, modelUsed: safeModel };
  }

  const inventory = inspectProviderInventory().find((p) => p.providerKey === providerKey);
  if (!inventory || !inventory.hasCredentials) {
    throw new Error(`Provider "${providerKey}" is missing required credentials.`);
  }

  if (
    inventory.costTier === 'PAYG' &&
    (options.monthlyBudgetUsd === 0 || options.allowPaidProviders === false)
  ) {
    throw new Error(`Zero-budget guardrail blocked pay-as-you-go provider "${providerKey}".`);
  }

  let apiKey: string | undefined;
  if (providerKey === 'groq') apiKey = process.env.GROQ_API_KEY;
  if (providerKey === 'openrouter') apiKey = process.env.OPENROUTER_API_KEY;
  if (providerKey === 'huggingface') apiKey = process.env.HUGGINGFACE_API_KEY;
  if (providerKey === 'openai_compatible') apiKey = process.env.OPENAI_COMPATIBLE_API_KEY;

  const baseUrl =
    providerKey === 'ollama'
      ? `${inventory.defaultEndpoint.replace(/\/+$/, '')}/v1`
      : inventory.defaultEndpoint;

  const text = await callOpenAICompatible(
    baseUrl,
    apiKey,
    model || inventory.recommendedFreeModels[0],
    options.prompt,
    options.systemInstruction
  );
  return { text, modelUsed: model || inventory.recommendedFreeModels[0] };
}

export async function generateWithRouting(options: GenerationOptions): Promise<GenerationResult> {
  const started = Date.now();
  const primaryProvider: ProviderKey = options.preferredProvider || 'gemini';
  const primaryModel = options.preferredModel || 'gemini-4-hydrogen';

  try {
    const out = await executeSingleProvider(primaryProvider, primaryModel, options);
    const latencyMs = Date.now() - started;
    recordProviderMetric(primaryProvider, { succeeded: true, latencyMs, status: 'OPERATIONAL' });
    return {
      text: out.text,
      providerUsed: primaryProvider,
      modelUsed: out.modelUsed,
      latencyMs,
      estimatedCostUsd: 0,
      usedFallback: false,
    };
  } catch (primaryErr) {
    const primaryLatency = Date.now() - started;
    recordProviderMetric(primaryProvider, {
      succeeded: false,
      latencyMs: primaryLatency,
      status: 'UNREACHABLE',
      error: primaryErr instanceof Error ? primaryErr.message : String(primaryErr),
    });

    const fallback = options.fallbackProvider || (primaryProvider !== 'gemini' ? 'gemini' : undefined);
    if (fallback && fallback !== primaryProvider) {
      const fbStarted = Date.now();
      const fallbackModel = fallback === 'gemini' ? 'gemini-4-hydrogen' : '';
      try {
        const out = await executeSingleProvider(fallback, fallbackModel, options);
        const fbLatency = Date.now() - fbStarted;
        recordProviderMetric(fallback, {
          succeeded: true,
          latencyMs: fbLatency,
          usedFallback: true,
          status: 'OPERATIONAL',
        });
        return {
          text: out.text,
          providerUsed: fallback,
          modelUsed: out.modelUsed,
          latencyMs: Date.now() - started,
          estimatedCostUsd: 0,
          usedFallback: true,
        };
      } catch (fbErr) {
        recordProviderMetric(fallback, {
          succeeded: false,
          latencyMs: Date.now() - fbStarted,
          usedFallback: true,
          status: 'UNREACHABLE',
          error: fbErr instanceof Error ? fbErr.message : String(fbErr),
        });
        throw fbErr;
      }
    }
    throw primaryErr;
  }
}

export async function runGroundedResearch(
  query: string,
  systemInstruction?: string
): Promise<GroundedResearchResult> {
  const started = Date.now();
  const ai = createGeminiClient();
  try {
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
    recordProviderMetric('gemini', { succeeded: true, latencyMs, status: 'OPERATIONAL' });

    return {
      summary: (response.text ?? '').trim(),
      sources,
      latencyMs,
      modelUsed: 'gemini-4-hydrogen',
    };
  } catch (err) {
    recordProviderMetric('gemini', {
      succeeded: false,
      latencyMs: Date.now() - started,
      status: 'UNREACHABLE',
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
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
  systemInstruction?: string
): Promise<StructuredResearchResult> {
  const grounded = await runGroundedResearch(query, systemInstruction);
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
      preferredProvider: 'gemini',
      preferredModel: 'gemini-4-hydrogen',
      responseSchema: FINDINGS_SCHEMA,
    });

    const parsed = JSON.parse(structured.text) as Array<Record<string, string>>;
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
        confidenceRationale: 'Directly returned from grounded web search sources.',
      })),
    };
  }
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
      // Note: many webhook endpoints return 405 Method Not Allowed on HEAD, which still proves live network reachability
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

  // Hosting check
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
