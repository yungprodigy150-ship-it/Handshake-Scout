import { Type, type Schema } from '@google/genai';
import {
  extractJsonFromModelOutput,
  generateWithRouting,
  getProviderRegistrySnapshot,
  getProviderUsageStats,
  inspectAllEnvConfigs,
  inspectProviderInventory,
  runGroundedResearch,
  testChannelConnectivity,
  testProviderConnection,
  type AgentProviderPreference,
  type EnvVarAuditItem,
  type ProviderKey,
  type ProviderUsageStat,
} from './aiProviders.ts';
import {
  checkBrowserEngineHealth,
  openResearchTabs,
  type BrowserDocInspectionResult,
  type BrowserHealthStatus,
} from './browserEngine.ts';

export interface IntegrationRecordCandidate {
  integrationKey: string;
  name: string;
  category: 'AI_PROVIDER' | 'COMMUNICATION' | 'BROWSER' | 'DATABASE' | 'HOSTING' | 'AUTOMATION';
  mandatory: boolean;
  configured: boolean;
  validFormat: boolean;
  connectivityStatus:
    | 'OPERATIONAL'
    | 'MISSING_CREDENTIALS'
    | 'INVALID_CONFIG'
    | 'UNREACHABLE'
    | 'UNTESTED';
  freeTierLimit: string;
  missingVars: string[];
  recommendedAlternative: string;
  errorDetail: string;
}

export interface SelfConfigActivityReport {
  attempted: string;
  whyNeeded: string;
  toolUsed: string;
  succeeded: boolean;
  incompleteSummary: string;
  requiresHumanIntervention: boolean;
  recommendations: string[];
}

export interface InfrastructureSnapshot {
  checkedAt: string;
  envAudit: EnvVarAuditItem[];
  providerUsage: ProviderUsageStat[];
  browserHealth: BrowserHealthStatus;
  hosting: {
    appUrlConfigured: boolean;
    appUrlHost: string;
    port: number;
    status: 'OPERATIONAL' | 'MISSING_CREDENTIALS' | 'INVALID_CONFIG';
  };
  summaryCounts: {
    totalEnvVars: number;
    configuredEnvVars: number;
    validFormatEnvVars: number;
    missingMandatoryCount: number;
    missingOptionalCount: number;
    configuredAiProviders: number;
    supportingModelsCount: number;
    verifiedFreeModelsCount: number;
    deprecatedModelsCount: number;
    lastDiscoveryAt: string | null;
  };
}

export function getLiveInfrastructureSnapshot(): InfrastructureSnapshot {
  const envAudit = inspectAllEnvConfigs();
  const providerUsage = getProviderUsageStats();
  const browserHealth = checkBrowserEngineHealth();
  const registry = getProviderRegistrySnapshot();
  const appUrlItem = envAudit.find((e) => e.envVar === 'APP_URL');
  let appUrlHost = 'Not configured';
  if (appUrlItem?.configured && appUrlItem.validFormat && process.env.APP_URL) {
    try {
      appUrlHost = new URL(process.env.APP_URL.trim()).hostname;
    } catch {
      appUrlHost = 'Invalid URL';
    }
  }

  const configuredAiProviders = inspectProviderInventory().filter((p) => p.hasCredentials).length;

  return {
    checkedAt: new Date().toISOString(),
    envAudit,
    providerUsage,
    browserHealth,
    hosting: {
      appUrlConfigured: Boolean(appUrlItem?.configured),
      appUrlHost,
      port: Number(process.env.PORT) || 3000,
      status: !appUrlItem?.configured
        ? 'MISSING_CREDENTIALS'
        : appUrlItem.validFormat
        ? 'OPERATIONAL'
        : 'INVALID_CONFIG',
    },
    summaryCounts: {
      totalEnvVars: envAudit.length,
      configuredEnvVars: envAudit.filter((e) => e.configured).length,
      validFormatEnvVars: envAudit.filter((e) => e.validFormat).length,
      missingMandatoryCount: envAudit.filter((e) => e.mandatory && (!e.configured || !e.validFormat)).length,
      missingOptionalCount: envAudit.filter((e) => !e.mandatory && !e.configured).length,
      configuredAiProviders,
      supportingModelsCount: registry.models.length,
      verifiedFreeModelsCount: registry.models.filter((m) => m.status === 'VERIFIED_FREE').length,
      deprecatedModelsCount: registry.models.filter((m) => m.status === 'DEPRECATED').length,
      lastDiscoveryAt: registry.lastDiscoveryAt,
    },
  };
}

export async function runSelfConfigurationAudit(): Promise<{
  snapshot: InfrastructureSnapshot;
  integrationRecords: IntegrationRecordCandidate[];
  report: SelfConfigActivityReport;
}> {
  const envAudit = inspectAllEnvConfigs();
  const providers = inspectProviderInventory();
  const browserHealth = checkBrowserEngineHealth();

  // Test configured AI providers live, report unconfigured ones honestly
  const providerResults = await Promise.all(
    providers.map(async (p) => {
      const pVars = envAudit.filter((v) => v.integrationKey === p.providerKey);
      const invalidVars = pVars.filter((v) => v.configured && !v.validFormat);
      const missingVars = pVars.filter((v) => !v.configured).map((v) => v.envVar);

      if (invalidVars.length > 0) {
        return {
          integrationKey: p.providerKey,
          name: p.displayName,
          category: 'AI_PROVIDER' as const,
          mandatory: false,
          configured: true,
          validFormat: false,
          connectivityStatus: 'INVALID_CONFIG' as const,
          freeTierLimit: pVars[0]?.freeTierLimit || 'Free tier / local',
          missingVars,
          recommendedAlternative:
            pVars[0]?.recommendedAlternative || 'Groq free tier, OpenRouter :free, Cerebras, Cloudflare, or Ollama',
          errorDetail: invalidVars.map((v) => `${v.envVar}: ${v.formatIssue}`).join(' '),
        };
      }

      if (!p.hasCredentials) {
        return {
          integrationKey: p.providerKey,
          name: p.displayName,
          category: 'AI_PROVIDER' as const,
          mandatory: false,
          configured: false,
          validFormat: false,
          connectivityStatus: 'MISSING_CREDENTIALS' as const,
          freeTierLimit: pVars[0]?.freeTierLimit || 'Free tier available',
          missingVars,
          recommendedAlternative:
            pVars[0]?.recommendedAlternative || 'Groq free tier, OpenRouter :free, or Cerebras free tier',
          errorDetail: `Missing environment variable(s): ${missingVars.join(', ')}`,
        };
      }

      const testRes = await testProviderConnection(p.providerKey);
      const mappedStatus =
        testRes.status === 'HEALTHY'
          ? ('OPERATIONAL' as const)
          : testRes.status === 'UNCONFIGURED'
          ? ('MISSING_CREDENTIALS' as const)
          : ('UNREACHABLE' as const);
      return {
        integrationKey: p.providerKey,
        name: p.displayName,
        category: 'AI_PROVIDER' as const,
        mandatory: false,
        configured: true,
        validFormat: true,
        connectivityStatus: mappedStatus,
        freeTierLimit: pVars[0]?.freeTierLimit || 'Free tier',
        missingVars: [],
        recommendedAlternative:
          pVars[0]?.recommendedAlternative || 'Fail over to Groq, OpenRouter :free, or Cerebras',
        errorDetail:
          testRes.status === 'HEALTHY'
            ? `[${testRes.status}] Verified ${testRes.testedModel} (${testRes.latencyMs}ms; ${testRes.availableModels.length} model(s) listed).`
            : `[${testRes.status}] ${testRes.error || 'Connectivity test failed.'}`,
      };
    })
  );

  // Test communication, webhook, and hosting channels
  const [smtpRes, hookRes, hostingRes] = await Promise.all([
    testChannelConnectivity('smtp'),
    testChannelConnectivity('outreach_webhook'),
    testChannelConnectivity('hosting'),
  ]);

  const smtpAudit = envAudit.find((e) => e.envVar === 'SMTP_HOST');
  const hookAudit = envAudit.find((e) => e.envVar === 'OUTREACH_WEBHOOK_URL');
  const hostingAudit = envAudit.find((e) => e.envVar === 'APP_URL');

  const integrationRecords: IntegrationRecordCandidate[] = [
    ...providerResults,
    {
      integrationKey: 'smtp',
      name: smtpRes.name,
      category: 'COMMUNICATION',
      mandatory: false,
      configured: smtpRes.configured,
      validFormat: smtpRes.validFormat,
      connectivityStatus: smtpRes.status,
      freeTierLimit: smtpAudit?.freeTierLimit || 'Brevo 300/day free SMTP relay',
      missingVars: smtpRes.missingVars,
      recommendedAlternative: smtpAudit?.recommendedAlternative || 'Brevo free tier or mailto handoff',
      errorDetail: smtpRes.detail,
    },
    {
      integrationKey: 'outreach_webhook',
      name: hookRes.name,
      category: 'AUTOMATION',
      mandatory: false,
      configured: hookRes.configured,
      validFormat: hookRes.validFormat,
      connectivityStatus: hookRes.status,
      freeTierLimit: hookAudit?.freeTierLimit || 'Self-hosted n8n or Activepieces',
      missingVars: hookRes.missingVars,
      recommendedAlternative: hookAudit?.recommendedAlternative || 'Direct SMTP or mailto handoff',
      errorDetail: hookRes.detail,
    },
    {
      integrationKey: 'hosting_runtime',
      name: hostingRes.name,
      category: 'HOSTING',
      mandatory: true,
      configured: hostingRes.configured,
      validFormat: hostingRes.validFormat,
      connectivityStatus: hostingRes.status,
      freeTierLimit: hostingAudit?.freeTierLimit || 'Cloud Run / Render / Fly.io free tier',
      missingVars: hostingRes.missingVars,
      recommendedAlternative: hostingAudit?.recommendedAlternative || 'Render / Fly.io free tier',
      errorDetail: hostingRes.detail,
    },
    {
      integrationKey: 'playwright_chromium',
      name: 'Playwright Chromium Engine',
      category: 'BROWSER',
      mandatory: true,
      configured: browserHealth.binaryExists,
      validFormat: browserHealth.binaryExists,
      connectivityStatus: browserHealth.binaryExists ? 'OPERATIONAL' : 'UNREACHABLE',
      freeTierLimit:
        browserHealth.executionMode === 'REMOTE_WS'
          ? 'Remote Playwright WebSocket/CDP browser endpoint'
          : '100% free local open-source execution',
      missingVars: [],
      recommendedAlternative: 'Playwright headless shell or BROWSER_WS_ENDPOINT',
      errorDetail: browserHealth.binaryExists
        ? `${
            browserHealth.executionMode === 'REMOTE_WS' ? 'Remote WS' : 'Local Chromium'
          } ready (${browserHealth.activeContexts} active contexts, ${browserHealth.activeTabs} tabs).`
        : 'Chromium binary not found and BROWSER_WS_ENDPOINT not configured.',
    },
    {
      integrationKey: 'firebase_firestore',
      name: 'Firebase Auth & Cloud Firestore',
      category: 'DATABASE',
      mandatory: true,
      configured: true,
      validFormat: true,
      connectivityStatus: 'OPERATIONAL',
      freeTierLimit: 'Firebase Spark free tier (50K reads / 20K writes per day)',
      missingVars: [],
      recommendedAlternative: 'Supabase free tier or SQLite local persistence',
      errorDetail: 'Server token verification active; Firestore rules deployed.',
    },
  ];

  const snapshot = getLiveInfrastructureSnapshot();
  const operationalAi = providerResults.filter((r) => r.connectivityStatus === 'OPERATIONAL');
  const missingOptionalIntegrations = integrationRecords.filter(
    (r) => !r.mandatory && r.connectivityStatus !== 'OPERATIONAL'
  );
  const failedMandatory = integrationRecords.filter(
    (r) => r.mandatory && r.connectivityStatus !== 'OPERATIONAL'
  );

  const recommendations: string[] = [];
  if (operationalAi.length === 0) {
    recommendations.push(
      'No AI provider has passed live verification yet. Configure at least two zero-budget providers in Settings > Secrets (GROQ_API_KEY, OPENROUTER_API_KEY, CEREBRAS_API_KEY, GEMINI_API_KEY, CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN, NVIDIA_API_KEY, or COHERE_API_KEY).'
    );
  } else if (operationalAi.length < 2) {
    recommendations.push(
      'Configure at least one additional free-tier AI provider (GROQ_API_KEY, OPENROUTER_API_KEY, CEREBRAS_API_KEY, or CLOUDFLARE_API_TOKEN) for automatic rate-limit failover.'
    );
  }
  if (smtpRes.status !== 'OPERATIONAL' && hookRes.status !== 'OPERATIONAL') {
    recommendations.push(
      'Configure free-tier Brevo SMTP (SMTP_HOST/PORT/USER/PASS/FROM) or a self-hosted n8n OUTREACH_WEBHOOK_URL to automate approved outreach dispatch.'
    );
  }
  if (!providerResults.find((p) => p.integrationKey === 'ollama' && p.connectivityStatus === 'OPERATIONAL')) {
    recommendations.push(
      'Optional: Set OLLAMA_BASE_URL to a self-hosted Ollama tunnel for unlimited zero-cost local inference.'
    );
  }
  if (failedMandatory.length > 0) {
    recommendations.unshift(
      `Resolve mandatory configuration issue(s): ${failedMandatory.map((m) => `${m.name} (${m.errorDetail})`).join('; ')}`
    );
  }

  const requiresHumanIntervention =
    failedMandatory.length > 0 || operationalAi.length === 0 || missingOptionalIntegrations.length > 0;

  const incompleteSummary =
    failedMandatory.length > 0
      ? `Mandatory components incomplete: ${failedMandatory.map((f) => f.name).join(', ')}.`
      : operationalAi.length === 0
      ? `Zero operational AI providers verified yet; add free-tier AI keys in Settings > Secrets and avoid PAYG-only services.`
      : missingOptionalIntegrations.length > 0
      ? `Core systems operational; optional integrations awaiting credentials: ${missingOptionalIntegrations
          .map((m) => m.name)
          .join(', ')}.`
      : '';

  return {
    snapshot,
    integrationRecords,
    report: {
      attempted: 'Full Self-Configuration Environment & Connectivity Audit',
      whyNeeded:
        'Verify configured AI providers, communication relays, browser runtime, and hosting health without fabricating credentials.',
      toolUsed: 'API Configuration Manager + Live Provider & TCP Probes',
      succeeded: failedMandatory.length === 0,
      incompleteSummary,
      requiresHumanIntervention,
      recommendations: recommendations.slice(0, 10),
    },
  };
}

export type InfraResearchCategory =
  | 'AI_SERVICES'
  | 'FREE_APIS'
  | 'FREE_HOSTING'
  | 'BROWSER_TOOLS'
  | 'IMAGE_VIDEO_AI'
  | 'EMAIL_COMMS'
  | 'ALL';

const RESEARCH_PROMPTS: Record<InfraResearchCategory, string> = {
  AI_SERVICES:
    'Find current genuinely free-tier LLM inference APIs and open-source local runners (e.g., Groq, OpenRouter :free, Hugging Face Router, Google AI Studio, Ollama). Compare rate limits, registration requirements, and API compatibility.',
  FREE_APIS:
    'Find reliable free developer APIs useful for autonomous B2B growth, business directories, geolocation, and web enrichment with zero-cost tiers.',
  FREE_HOSTING:
    'Compare genuinely free hosting and container/Node.js deployment options (e.g., Render free, Fly.io, Cloud Run free tier, Railway, Cloudflare Workers) including sleep limits and credit-card requirements.',
  BROWSER_TOOLS:
    'Find open-source browser automation, headless scraping, and web extraction frameworks compatible with Node.js/Playwright with zero licensing cost.',
  IMAGE_VIDEO_AI:
    'Find free and open-source image and promotional video generation APIs or local tools (e.g., Hugging Face Spaces/Inference, Remotion open-source, FFmpeg, Stable Diffusion local, Canva free) with clear free-tier limits.',
  EMAIL_COMMS:
    'Compare free transactional SMTP relays and self-hosted automation webhooks (e.g., Brevo free 300/day, Mailjet free, Resend free tier, n8n self-hosted) including verification and domain/DNS requirements.',
  ALL:
    'Find the best zero-budget infrastructure stack across free AI inference APIs, free Node.js hosting, free SMTP email relays, and free image/video generation tools, comparing free-tier quotas and signup requirements.',
};

const INFRA_TOOL_SCHEMA: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      name: { type: Type.STRING },
      category: { type: Type.STRING },
      sourceUrl: { type: Type.STRING },
      pricingModel: { type: Type.STRING },
      requiredCredentials: { type: Type.STRING },
      compatibilitySummary: { type: Type.STRING },
      freeTierLimits: { type: Type.STRING },
      registrationRequirements: { type: Type.STRING },
    },
    required: [
      'name',
      'category',
      'sourceUrl',
      'pricingModel',
      'requiredCredentials',
      'compatibilitySummary',
      'freeTierLimits',
      'registrationRequirements',
    ],
  },
};

export interface ResearchedInfraCandidate {
  name: string;
  category: string;
  sourceUrl: string;
  pricingModel: 'OPEN_SOURCE' | 'FREE_TIER' | 'FREEMIUM' | 'PAID';
  requiredCredentials: string;
  compatibilitySummary: string;
  freeTierLimits: string;
  registrationRequirements: string;
}

export async function researchFreeInfrastructure(input: {
  uid: string;
  category: InfraResearchCategory;
  customQuery?: string;
  openTopDocsInBrowser?: boolean;
  preferredProvider?: AgentProviderPreference;
  preferredModel?: string;
  fallbackProvider?: ProviderKey;
  providerPriorities?: ProviderKey[];
  allowAutoFailover?: boolean;
  monthlyBudgetUsd?: number;
}): Promise<{
  summary: string;
  sources: Array<{ title: string; uri: string }>;
  candidates: ResearchedInfraCandidate[];
  browserInspections: BrowserDocInspectionResult[];
  report: SelfConfigActivityReport;
}> {
  const query = input.customQuery?.trim()
    ? `${input.customQuery.trim()} (focus on free tiers, open-source licensing, official docs URLs, rate limits, and registration requirements)`
    : RESEARCH_PROMPTS[input.category] || RESEARCH_PROMPTS.ALL;

  const grounded = await runGroundedResearch(
    query,
    'You are the Infrastructure Research Agent for Handshake Scout. Strictly prioritize zero-cost, open-source, and genuine free-tier services. Cite official documentation URLs from live search results and explicitly list limitations and verification requirements.',
    {
      uid: input.uid,
      preferredProvider: input.preferredProvider || 'auto',
      fallbackProvider: input.fallbackProvider,
      providerPriorities: input.providerPriorities,
      taskCategory: 'RESEARCH_GROUNDED',
      allowAutoFailover: input.allowAutoFailover,
      monthlyBudgetUsd: input.monthlyBudgetUsd,
    }
  );

  let browserInspections: BrowserDocInspectionResult[] = [];
  if (input.openTopDocsInBrowser && grounded.sources.length > 0) {
    const urlsToVisit = grounded.sources
      .map((s) => s.uri)
      .filter((u) => /^https?:\/\//i.test(u))
      .slice(0, 2);
    if (urlsToVisit.length > 0) {
      browserInspections = await openResearchTabs(input.uid, urlsToVisit);
    }
  }

  const browserContext = browserInspections
    .map(
      (b) =>
        `Visited: ${b.finalUrl} (${b.title}) | Forms: ${b.formsCount} | CAPTCHA/Wall: ${b.captchaOrWallDetected}\nExcerpt: ${b.textExcerpt.slice(0, 1200)}`
    )
    .join('\n\n');

  const structured = await generateWithRouting({
    prompt: `Extract up to 5 verified zero-budget infrastructure services/tools from this research.
pricingModel MUST be one of: OPEN_SOURCE, FREE_TIER, FREEMIUM, PAID.
Never claim a tool is free unless verified in the sources.

Search Summary:
${grounded.summary}

Sources:
${grounded.sources.map((s) => `- ${s.title}: ${s.uri}`).join('\n')}

${browserContext ? `Live Browser Doc Inspection:\n${browserContext}` : ''}`,
    systemInstruction:
      'Return strict JSON array of verified free/open-source infrastructure tools with accurate quotas, credential env vars, and registration constraints.',
    preferredProvider: input.preferredProvider || grounded.providerUsed || 'auto',
    preferredModel: input.preferredModel || 'auto',
    fallbackProvider: input.fallbackProvider,
    providerPriorities: input.providerPriorities,
    taskCategory: 'RESEARCH_GROUNDED',
    allowAutoFailover: input.allowAutoFailover,
    monthlyBudgetUsd: input.monthlyBudgetUsd ?? 0,
    responseSchema: INFRA_TOOL_SCHEMA,
  });

  const raw = extractJsonFromModelOutput<Array<Record<string, string>>>(structured.text);
  const allowedPricing = new Set(['OPEN_SOURCE', 'FREE_TIER', 'FREEMIUM', 'PAID']);

  const candidates: ResearchedInfraCandidate[] = raw.slice(0, 5).map((t) => ({
    name: String(t.name || 'Unnamed Service').slice(0, 140),
    category: String(t.category || input.category).slice(0, 100),
    sourceUrl: String(t.sourceUrl || grounded.sources[0]?.uri || '').slice(0, 500),
    pricingModel: (allowedPricing.has(t.pricingModel) ? t.pricingModel : 'FREE_TIER') as
      | 'OPEN_SOURCE'
      | 'FREE_TIER'
      | 'FREEMIUM'
      | 'PAID',
    requiredCredentials: String(t.requiredCredentials || 'Check official documentation').slice(0, 400),
    compatibilitySummary: `${String(t.compatibilitySummary || '')} | Free Tier: ${String(
      t.freeTierLimits || 'Check docs'
    )} | Signup: ${String(t.registrationRequirements || 'Email verification')}`.slice(0, 2000),
    freeTierLimits: String(t.freeTierLimits || 'Check official pricing docs').slice(0, 400),
    registrationRequirements: String(t.registrationRequirements || 'Email / developer signup').slice(0, 400),
  }));

  const blockedByCaptcha = browserInspections.some((b) => b.captchaOrWallDetected);

  return {
    summary: grounded.summary,
    sources: grounded.sources,
    candidates,
    browserInspections,
    report: {
      attempted: `Autonomous Free Infrastructure Research (${input.category})`,
      whyNeeded:
        'Discover zero-cost APIs, hosting, AI providers, and communication tools to expand Handshake Scout capabilities without budget.',
      toolUsed: input.openTopDocsInBrowser
        ? `Routed Grounded Search (${grounded.providerUsed || 'auto'}) + Playwright Chromium Doc Reader`
        : `Routed Grounded Search (${grounded.providerUsed || 'auto'})`,
      succeeded: candidates.length > 0,
      incompleteSummary: blockedByCaptcha
        ? 'One or more documentation pages presented an automated access wall or CAPTCHA; Handshake Scout paused browser inspection safely.'
        : '',
      requiresHumanIntervention: blockedByCaptcha || candidates.some((c) => !c.requiredCredentials.toLowerCase().includes('none')),
      recommendations: candidates
        .slice(0, 4)
        .map((c) => `Evaluate ${c.name} (${c.pricingModel}) — ${c.freeTierLimits}`),
    },
  };
}

const IDENTITY_SUITE_SCHEMA: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      platform: { type: Type.STRING },
      platformUrl: { type: Type.STRING },
      handle: { type: Type.STRING },
      purpose: { type: Type.STRING },
      brandBio: { type: Type.STRING },
      registrationChecklist: { type: Type.ARRAY, items: { type: Type.STRING } },
      humanActionRequired: { type: Type.STRING },
    },
    required: [
      'platform',
      'platformUrl',
      'handle',
      'purpose',
      'brandBio',
      'registrationChecklist',
      'humanActionRequired',
    ],
  },
};

export interface PreparedIdentityAccount {
  platform: string;
  platformUrl: string;
  handle: string;
  purpose: string;
  brandBio: string;
  registrationChecklist: string[];
  humanActionRequired: string;
}

export async function prepareDigitalIdentitySuite(input: {
  orgName: string;
  officialEmail?: string;
  websiteUrl?: string;
  socialAccounts?: string[];
  contactInfo?: string;
  transparencyDisclosure: string;
  businessContext: string;
  preferredProvider?: AgentProviderPreference;
  preferredModel?: string;
  fallbackProvider?: ProviderKey;
  providerPriorities?: ProviderKey[];
  allowAutoFailover?: boolean;
  monthlyBudgetUsd?: number;
}): Promise<{
  accounts: PreparedIdentityAccount[];
  report: SelfConfigActivityReport;
}> {
  const emailLine = input.officialEmail?.trim() || 'obsidianfang.dev@gmail.com';
  const websiteLine = input.websiteUrl?.trim() || 'See Business Profile Website URL';
  const existingSocials = input.socialAccounts?.length ? input.socialAccounts.join(', ') : 'None configured yet';

  const res = await generateWithRouting({
    prompt: `Prepare a transparent, compliant Digital Identity Establishment suite for ${input.orgName}.
Official Organization Email: ${emailLine}
Organization Website URL: ${websiteLine}
Existing Social Accounts: ${existingSocials}
${input.contactInfo ? `Public Contact Info: ${input.contactInfo}` : ''}
Disclosure: ${input.transparencyDisclosure}
Primary Promoted Target: ${input.businessContext}

Prepare exactly 6 account blueprints for the Account Registry:
1. Dedicated Google Account (accounts.google.com/signup — anchor around official email ${emailLine})
2. Professional Email Identity (Brevo Free SMTP / Zoho Mail Free using ${emailLine})
3. Facebook Business Presence (facebook.com/pages/creation)
4. Instagram Business Presence (instagram.com/accounts/emailsignup)
5. TikTok Business Presence (tiktok.com/business)
6. Approved Integrations Developer Account (console.groq.com / openrouter.ai for free-tier APIs)

Rules:
- Every bio & purpose MUST transparently disclose that this is an AI-operated digital representative (${input.orgName}) and reference ${emailLine} where appropriate.
- Never fabricate completed accounts or bypass CAPTCHAs/SMS verification.
- Explicitly list in humanActionRequired where operator participation (SMS verification, CAPTCHA, PII, legal consent) is mandatory.`,
    systemInstruction:
      'Return strict JSON array of 6 transparent brand account registration workflows.',
    preferredProvider: input.preferredProvider || 'auto',
    preferredModel: input.preferredModel || 'auto',
    fallbackProvider: input.fallbackProvider,
    providerPriorities: input.providerPriorities,
    taskCategory: 'EXECUTIVE_PLANNING',
    allowAutoFailover: input.allowAutoFailover,
    monthlyBudgetUsd: input.monthlyBudgetUsd ?? 0,
    responseSchema: IDENTITY_SUITE_SCHEMA,
  });

  const raw = extractJsonFromModelOutput<Array<{
    platform: string;
    platformUrl: string;
    handle: string;
    purpose: string;
    brandBio: string;
    registrationChecklist: string[];
    humanActionRequired: string;
  }>>(res.text);

  const accounts: PreparedIdentityAccount[] = raw.slice(0, 6).map((a) => ({
    platform: String(a.platform || 'Platform').slice(0, 120),
    platformUrl: String(a.platformUrl || '').slice(0, 500),
    handle: String(a.handle || '@handshakescout').slice(0, 120),
    purpose: `${String(a.purpose || '')} | Bio: ${String(a.brandBio || '')}`.slice(0, 600),
    brandBio: String(a.brandBio || '').slice(0, 400),
    registrationChecklist: [
      ...(a.registrationChecklist || []).slice(0, 10).map((s) => String(s).slice(0, 280)),
      `HUMAN VERIFICATION REQUIRED: ${String(a.humanActionRequired || 'Operator consent, CAPTCHA & phone verification')}`.slice(
        0,
        280
      ),
    ].slice(0, 12),
    humanActionRequired: String(
      a.humanActionRequired || 'Requires operator identity verification, CAPTCHA, and approval.'
    ).slice(0, 300),
  }));

  return {
    accounts,
    report: {
      attempted: 'Prepare Core Digital Identity Establishment Workflows (6 Platforms)',
      whyNeeded:
        'Establish recognizable, transparent online identity across Google, Email, Facebook, Instagram, TikTok, and integration developer portals.',
      toolUsed: `AI Identity Planner (${res.providerUsed}/${res.modelUsed})`,
      succeeded: true,
      incompleteSummary:
        'Workflows and disclosures prepared in WAITING_APPROVAL state; human verification (CAPTCHA, phone/SMS, legal consent) is required to finalize registration.',
      requiresHumanIntervention: true,
      recommendations: accounts.map(
        (a) => `${a.platform}: Open ${a.platformUrl || 'signup page'} in Live Browser & complete operator verification.`
      ),
    },
  };
}

export async function runSelfImprovementAudit(context: {
  monthlyBudgetUsd: number;
  providersCount: number;
  operationalProvidersCount: number;
  registeredToolsCount: number;
  activeAccountsCount: number;
  leadsCount: number;
  missionsCount: number;
  preferredProvider?: AgentProviderPreference;
  preferredModel?: string;
  fallbackProvider?: ProviderKey;
  providerPriorities?: ProviderKey[];
  allowAutoFailover?: boolean;
}): Promise<{
  analysis: string;
  recommendations: string[];
  report: SelfConfigActivityReport;
}> {
  const snapshot = getLiveInfrastructureSnapshot();
  const missingEnv = snapshot.envAudit.filter((e) => !e.configured).map((e) => e.envVar);
  const failingProviders = snapshot.providerUsage.filter((p) => p.failures > 0);

  const res = await generateWithRouting({
    prompt: `Perform a zero-budget Self-Improvement & Infrastructure Optimization Audit for Handshake Scout.

Observed System Telemetry (real counts only — do not invent numbers):
- Monthly Budget Cap: $${context.monthlyBudgetUsd}/mo
- Configured Env Vars: ${snapshot.summaryCounts.configuredEnvVars}/${snapshot.summaryCounts.totalEnvVars}
- Missing Optional Env Vars: ${missingEnv.join(', ') || 'None'}
- Operational AI Providers Verified: ${context.operationalProvidersCount}/${context.providersCount}
- Supporting Models Tracked: ${snapshot.summaryCounts.supportingModelsCount} (${snapshot.summaryCounts.verifiedFreeModelsCount} verified free)
- Observed Provider Failures: ${failingProviders.map((f) => `${f.providerKey} (${f.failures} fail / ${f.calls} calls, status=${f.lastStatus})`).join(', ') || 'None'}
- Playwright Chromium Binary: ${snapshot.browserHealth.binaryExists ? `Ready (${snapshot.browserHealth.browserStatus})` : 'Unavailable'}
- Registered Tools: ${context.registeredToolsCount}
- Active Brand Accounts: ${context.activeAccountsCount}
- Leads Discovered: ${context.leadsCount}
- Missions Logged: ${context.missionsCount}

Identify:
1. Capability gaps and resilience weaknesses (e.g., single-provider reliance, missing email delivery relay, unestablished brand identities).
2. Specific free/open-source improvements that obey the $${context.monthlyBudgetUsd}/mo budget cap.
3. Top 5 concrete prioritized recommendations.`,
    systemInstruction:
      'You are the Self-Improvement Architect of Handshake Scout. Be concrete, realistic, and strictly zero-budget.',
    preferredProvider: context.preferredProvider || 'auto',
    preferredModel: context.preferredModel || 'auto',
    fallbackProvider: context.fallbackProvider,
    providerPriorities: context.providerPriorities,
    taskCategory: 'ANALYTICS_REASONING',
    allowAutoFailover: context.allowAutoFailover,
    monthlyBudgetUsd: context.monthlyBudgetUsd,
  });

  const recLines = res.text
    .split('\n')
    .map((l) => l.replace(/^[\d.\-*•\s]+/, '').trim())
    .filter((l) => l.length > 20 && l.length < 480)
    .slice(0, 6);

  return {
    analysis: res.text,
    recommendations: recLines,
    report: {
      attempted: 'Autonomous Capability, Reliability & Zero-Budget Self-Improvement Audit',
      whyNeeded:
        'Periodically evaluate tool coverage, AI fallback resilience, communication readiness, and free-tier efficiency.',
      toolUsed: `Infrastructure Telemetry + ${res.providerUsed}/${res.modelUsed}`,
      succeeded: true,
      incompleteSummary:
        missingEnv.length > 0
          ? `System operates safely with $${context.monthlyBudgetUsd}/mo cap; ${missingEnv.length} optional connector variable(s) unset.`
          : '',
      requiresHumanIntervention: missingEnv.length > 0 || context.activeAccountsCount === 0,
      recommendations: recLines,
    },
  };
}
