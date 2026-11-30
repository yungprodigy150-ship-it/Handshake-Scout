import { Type, type Schema } from '@google/genai';
import {
  extractJsonFromModelOutput,
  generateWithRouting,
  inspectProviderInventory,
  runGroundedResearch,
  testProviderConnection,
  type AgentProviderPreference,
  type ProviderKey,
  type ProviderSwitchEvent,
  type TaskCategory,
} from './aiProviders.ts';
import { navigateBrowserTab, openResearchTabs, searchWithBrowser } from './browserEngine.ts';
import {
  researchFreeInfrastructure,
  runSelfConfigurationAudit,
} from './selfConfig.ts';

export type AgentRoleKey =
  | 'EXECUTIVE'
  | 'RESEARCH'
  | 'BROWSER'
  | 'LEAD_HUNTER'
  | 'OUTREACH'
  | 'CONTENT'
  | 'CAMPAIGN'
  | 'GROWTH_STRATEGIST'
  | 'AI_SYSTEMS'
  | 'TOOL_DISCOVERY'
  | 'ANALYTICS';

export type StepActionType =
  | 'SEARCH_GROUNDING'
  | 'BROWSER_VISIT'
  | 'LEAD_EXTRACT'
  | 'TOOL_DISCOVERY'
  | 'CONTENT_GENERATE'
  | 'CAMPAIGN_PLAN'
  | 'GROWTH_STRATEGY'
  | 'OUTREACH_DRAFT'
  | 'ACCOUNT_PROPOSE'
  | 'PROVIDER_AUDIT'
  | 'ANALYTICS_REVIEW'
  | 'SELF_CONFIG_AUDIT'
  | 'INFRA_RESEARCH';

export const ACTION_TO_TASK_CATEGORY: Record<StepActionType, TaskCategory> = {
  SEARCH_GROUNDING: 'RESEARCH_GROUNDED',
  BROWSER_VISIT: 'BROWSER_EXTRACTION',
  LEAD_EXTRACT: 'LEAD_DISCOVERY',
  TOOL_DISCOVERY: 'RESEARCH_GROUNDED',
  CONTENT_GENERATE: 'CONTENT_WRITING',
  CAMPAIGN_PLAN: 'CAMPAIGN_STRATEGY',
  GROWTH_STRATEGY: 'CAMPAIGN_STRATEGY',
  OUTREACH_DRAFT: 'OUTREACH_WRITING',
  ACCOUNT_PROPOSE: 'EXECUTIVE_PLANNING',
  PROVIDER_AUDIT: 'CODE_TECH_SYSTEMS',
  ANALYTICS_REVIEW: 'ANALYTICS_REASONING',
  SELF_CONFIG_AUDIT: 'CODE_TECH_SYSTEMS',
  INFRA_RESEARCH: 'RESEARCH_GROUNDED',
};

export interface StepProviderFailureRecord {
  providerKey: ProviderKey | 'unknown';
  model: string;
  status: string;
  error: string;
  timestamp: string;
}

export interface PlannedTaskStep {
  stepId: string;
  title: string;
  agentRole: AgentRoleKey;
  actionType: StepActionType;
  targetQueryOrUrl: string;
  rationale: string;
  requiresApproval: boolean;
  dependsOnStepIds?: string[];
  status: 'PENDING' | 'RUNNING' | 'WAITING_FOR_APPROVAL' | 'COMPLETED' | 'FAILED';
  outputSummary?: string;
  selectedProvider?: ProviderKey;
  selectedModel?: string;
  providerFailures?: StepProviderFailureRecord[];
  recoveryAttempts?: number;
  retryHistory?: string[];
}

export interface MissionPlanResponse {
  planSummary: string;
  assignedAgents: AgentRoleKey[];
  estimatedCostUsd: number;
  requiresInitialApproval: boolean;
  approvalReason: string;
  tasks: PlannedTaskStep[];
}

const PLAN_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    planSummary: { type: Type.STRING, description: 'Concise 2-3 sentence operational plan.' },
    assignedAgents: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Agent role keys involved in executing this objective.',
    },
    estimatedCostUsd: {
      type: Type.NUMBER,
      description: 'Estimated external API cost in USD. Keep at 0 for free-tier/open-source execution.',
    },
    requiresInitialApproval: {
      type: Type.BOOLEAN,
      description: 'True only if the mission requires creating external accounts or paying for services.',
    },
    approvalReason: {
      type: Type.STRING,
      description: 'Explanation if approval is needed, otherwise empty string.',
    },
    tasks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          agentRole: { type: Type.STRING },
          actionType: { type: Type.STRING },
          targetQueryOrUrl: { type: Type.STRING },
          rationale: { type: Type.STRING },
          requiresApproval: { type: Type.BOOLEAN },
          dependsOnStepIndexes: {
            type: Type.ARRAY,
            items: { type: Type.NUMBER },
            description: 'Zero-based indices of earlier steps that must finish before this step starts. Leave empty [] for independent parallel steps.',
          },
        },
        required: ['title', 'agentRole', 'actionType', 'targetQueryOrUrl', 'rationale', 'requiresApproval'],
      },
    },
  },
  required: [
    'planSummary',
    'assignedAgents',
    'estimatedCostUsd',
    'requiresInitialApproval',
    'approvalReason',
    'tasks',
  ],
};

const VALID_ROLES = new Set<AgentRoleKey>([
  'EXECUTIVE',
  'RESEARCH',
  'BROWSER',
  'LEAD_HUNTER',
  'OUTREACH',
  'CONTENT',
  'CAMPAIGN',
  'GROWTH_STRATEGIST',
  'AI_SYSTEMS',
  'TOOL_DISCOVERY',
  'ANALYTICS',
]);

const VALID_ACTIONS = new Set<StepActionType>([
  'SEARCH_GROUNDING',
  'BROWSER_VISIT',
  'LEAD_EXTRACT',
  'TOOL_DISCOVERY',
  'CONTENT_GENERATE',
  'CAMPAIGN_PLAN',
  'GROWTH_STRATEGY',
  'OUTREACH_DRAFT',
  'ACCOUNT_PROPOSE',
  'PROVIDER_AUDIT',
  'ANALYTICS_REVIEW',
  'SELF_CONFIG_AUDIT',
  'INFRA_RESEARCH',
]);

export const AGENT_CAPABILITIES_CATALOG: Array<{
  roleKey: AgentRoleKey;
  capabilities: string[];
  tools: string[];
}> = [
  {
    roleKey: 'EXECUTIVE',
    capabilities: ['Objective Decomposition', 'Dependency Scheduling', 'Budget & Approval Governance', 'Multi-Agent Coordination'],
    tools: ['Mission Planner', 'Background Runner', 'Approval Gate'],
  },
  {
    roleKey: 'RESEARCH',
    capabilities: ['Live Web Search Grounding', 'Chromium Search Fallback', 'Market & Competitor Intelligence', 'Source Confidence Scoring'],
    tools: ['Google Search Grounding', 'DuckDuckGo Chromium Fallback', 'Memory Store'],
  },
  {
    roleKey: 'BROWSER',
    capabilities: ['Headless Chromium Control', 'DOM & Contact Extraction', 'Screenshot Capture', 'CAPTCHA/Wall Safe Pause'],
    tools: ['Playwright Chromium', 'SSRF URL Guard', 'Tab Session Manager'],
  },
  {
    roleKey: 'LEAD_HUNTER',
    capabilities: ['Worker & Employer Prospect Discovery', 'Domain Deduplication', 'Contact Verification', 'Relevance Scoring'],
    tools: ['Web Research', 'Playwright Verifier', 'Lead Dedupe Engine'],
  },
  {
    roleKey: 'OUTREACH',
    capabilities: ['Personalized Intro Drafting', 'Transparent AI Disclosure', 'SMTP & Webhook Dispatch', 'Conversation Tracking'],
    tools: ['SMTP Transport', 'Outreach Webhook', 'Mailto Handoff'],
  },
  {
    roleKey: 'CONTENT',
    capabilities: ['Social & Ad Copywriting', 'Video Scripts', 'Graphic Concepting', 'Dynamic Business URL Embedding'],
    tools: ['Routed AI Generation', 'Content Asset Store'],
  },
  {
    roleKey: 'CAMPAIGN',
    capabilities: ['Two-Sided Marketplace Campaigns', 'Nationwide Regional Targeting', 'Organic Zero-Budget Strategy'],
    tools: ['Campaign Planner', 'Business Profile Reader'],
  },
  {
    roleKey: 'GROWTH_STRATEGIST',
    capabilities: ['Worker vs Employer Balance Analysis', 'Regional Expansion Strategy', 'Conversion Bottleneck Audits'],
    tools: ['Analytics Context', 'Routed Strategy Synthesis'],
  },
  {
    roleKey: 'AI_SYSTEMS',
    capabilities: ['Multi-Provider Health Probing', 'Circuit Breaker Monitoring', 'Failover Routing', 'Zero-Budget Guardrails'],
    tools: ['Provider Probes', 'Env Config Inspector', 'Self-Config Engine'],
  },
  {
    roleKey: 'TOOL_DISCOVERY',
    capabilities: ['Open-Source Tool Research', 'Free-Tier Evaluation', 'Pricing & Limit Verification'],
    tools: ['Web Research', 'Browser Doc Reader', 'Tool Registry'],
  },
  {
    roleKey: 'ANALYTICS',
    capabilities: ['Verified Pipeline Metrics', 'Outreach Reply Tracking', 'Grounded Next-Action Audits'],
    tools: ['Firestore Telemetry', 'Routed Analysis'],
  },
];

export async function planAutonomousMission(input: {
  objective: string;
  businessContext: string;
  memoryContext: string;
  orgIdentity: string;
  preferredProvider?: AgentProviderPreference;
  preferredModel?: string;
  fallbackProvider?: ProviderKey;
  providerPriorities?: ProviderKey[];
  allowAutoFailover?: boolean;
  monthlyBudgetUsd?: number;
}): Promise<MissionPlanResponse & { providerUsed: ProviderKey; modelUsed: string; providerSwitches: ProviderSwitchEvent[] }> {
  const systemInstruction = `You are the Executive Agent of Handshake Scout, an autonomous zero-budget AI growth and internet operations organization.
Your job is to interpret the operator's objective and decompose it into 2 to 5 concrete, executable steps using real available capabilities:
- SEARCH_GROUNDING: Live web search via grounded search or Chromium fallback (RESEARCH agent).
- BROWSER_VISIT: Live Playwright Chromium visit to a specific https:// URL or DuckDuckGo search (BROWSER agent).
- LEAD_EXTRACT: Real web research + browser verification to identify public prospects (both WORKER seekers/communities and EMPLOYER small businesses/clients) matching the business profile & geography (LEAD_HUNTER agent).
- GROWTH_STRATEGY: Analyze two-sided marketplace balance, regional market opportunities (e.g., Kumasi, Takoradi, Tamale, Tema, Cape Coast, Accra, and expansion markets), and strategic priorities (GROWTH_STRATEGIST agent).
- TOOL_DISCOVERY: Search and evaluate free/open-source external tools for a capability gap (TOOL_DISCOVERY agent).
- INFRA_RESEARCH: Research free AI APIs, free hosting, email relays, and browser tools, opening docs in Chromium (TOOL_DISCOVERY / BROWSER agent).
- SELF_CONFIG_AUDIT: Inspect server env credentials, test live AI/SMTP/webhook connectivity, and report missing configs (AI_SYSTEMS agent).
- CONTENT_GENERATE: Produce ad copy, social posts, video scripts, graphic concepts, or promotional calendars dynamically referencing the Business Profile URL (CONTENT agent).
- CAMPAIGN_PLAN: Create a structured two-sided or targeted marketing campaign plan (CAMPAIGN agent).
- OUTREACH_DRAFT: Draft friendly, intelligent, conversational, persuasive-without-aggression introductions that transparently disclose AI representation and include the Business Profile URL (OUTREACH agent).
- ACCOUNT_PROPOSE: Research platforms and prepare account registration checklists (EXECUTIVE / RESEARCH; set requiresApproval: true).
- PROVIDER_AUDIT: Check configured AI provider credentials and test connections (AI_SYSTEMS agent).
- ANALYTICS_REVIEW: Review actual pipeline metrics (ANALYTICS agent).

Allowed agentRole values: EXECUTIVE, RESEARCH, BROWSER, LEAD_HUNTER, OUTREACH, CONTENT, CAMPAIGN, GROWTH_STRATEGIST, AI_SYSTEMS, TOOL_DISCOVERY, ANALYTICS.
Set dependsOnStepIndexes cleanly so independent research/discovery steps can run in parallel, while dependent synthesis steps (e.g. CAMPAIGN_PLAN, CONTENT_GENERATE, OUTREACH_DRAFT) wait for prior research steps.
Zero-budget policy: Always keep estimatedCostUsd = 0 unless paid tools were explicitly requested. Never simulate execution.`;

  const prompt = `Organization Identity:
${input.orgIdentity}

Primary Promoted Business Context:
${input.businessContext}

Relevant Organizational Memory:
${input.memoryContext || 'No prior memory entries provided.'}

Operator Objective:
${input.objective}

Create an actionable execution plan.`;

  const result = await generateWithRouting({
    prompt,
    systemInstruction,
    preferredProvider: input.preferredProvider || 'auto',
    preferredModel: input.preferredModel || 'auto',
    fallbackProvider: input.fallbackProvider,
    providerPriorities: input.providerPriorities,
    taskCategory: 'EXECUTIVE_PLANNING',
    allowAutoFailover: input.allowAutoFailover,
    monthlyBudgetUsd: input.monthlyBudgetUsd ?? 0,
    responseSchema: PLAN_SCHEMA,
  });

  const parsed = extractJsonFromModelOutput<{
    planSummary: string;
    assignedAgents: string[];
    estimatedCostUsd: number;
    requiresInitialApproval: boolean;
    approvalReason: string;
    tasks: Array<{
      title: string;
      agentRole: string;
      actionType: string;
      targetQueryOrUrl: string;
      rationale: string;
      requiresApproval: boolean;
      dependsOnStepIndexes?: number[];
    }>;
  }>(result.text);

  const tasks: PlannedTaskStep[] = (parsed.tasks || []).slice(0, 6).map((t, idx) => {
    const role = VALID_ROLES.has(t.agentRole as AgentRoleKey)
      ? (t.agentRole as AgentRoleKey)
      : 'EXECUTIVE';
    const action = VALID_ACTIONS.has(t.actionType as StepActionType)
      ? (t.actionType as StepActionType)
      : 'SEARCH_GROUNDING';
    const deps = Array.isArray(t.dependsOnStepIndexes)
      ? Array.from(
          new Set(
            t.dependsOnStepIndexes
              .map((n) => Math.floor(Number(n)))
              .filter((n) => Number.isFinite(n) && n >= 0 && n < idx)
              .map((n) => `step_${n + 1}`)
          )
        )
      : [];
    return {
      stepId: `step_${idx + 1}`,
      title: String(t.title || `Step ${idx + 1}`).slice(0, 180),
      agentRole: role,
      actionType: action,
      targetQueryOrUrl: String(t.targetQueryOrUrl || input.objective).slice(0, 400),
      rationale: String(t.rationale || '').slice(0, 400),
      requiresApproval: Boolean(t.requiresApproval) || action === 'ACCOUNT_PROPOSE',
      dependsOnStepIds: deps,
      status: 'PENDING',
    };
  });

  const agents = Array.from(
    new Set(
      (parsed.assignedAgents || [])
        .map((a) => (VALID_ROLES.has(a as AgentRoleKey) ? (a as AgentRoleKey) : 'EXECUTIVE'))
        .concat(tasks.map((t) => t.agentRole))
    )
  ).slice(0, 11);

  return {
    planSummary: String(parsed.planSummary || '').slice(0, 2000),
    assignedAgents: agents,
    estimatedCostUsd: Number(parsed.estimatedCostUsd) || 0,
    requiresInitialApproval: Boolean(parsed.requiresInitialApproval),
    approvalReason: String(parsed.approvalReason || '').slice(0, 500),
    tasks,
    providerUsed: result.providerUsed,
    modelUsed: result.modelUsed,
    providerSwitches: result.providerSwitches,
  };
}

export interface StepExecutionResult {
  stepId: string;
  status: 'COMPLETED' | 'WAITING_FOR_APPROVAL' | 'FAILED';
  outputSummary: string;
  providerUsed?: ProviderKey;
  modelUsed?: string;
  providerSwitches?: ProviderSwitchEvent[];
  artifacts: {
    leads?: Array<{
      prospectType: 'WORKER' | 'EMPLOYER' | 'OTHER';
      prospectName: string;
      businessName: string;
      website: string;
      publicProfile: string;
      location: string;
      businessCategory: string;
      potentialNeeds: string;
      researchFindings: string;
      relevanceScore: number;
      contactChannel: string;
      sourceUrl: string;
      discoveryDate: string;
    }>;
    memoryEntries?: Array<{
      category: 'RESEARCH' | 'STRATEGY' | 'DECISION' | 'IDENTITY' | 'TOOLING' | 'EXECUTION';
      title: string;
      content: string;
      tags: string[];
      sourceAgent: string;
      sourceUrl?: string;
      discoveryDate?: string;
      confidence?: 'HIGH' | 'MEDIUM' | 'LOW';
    }>;
    contentAssets?: Array<{
      title: string;
      assetType: 'SOCIAL_POST' | 'AD_COPY' | 'VIDEO_SCRIPT' | 'GRAPHIC_PROMPT' | 'CAMPAIGN_CONCEPT' | 'CALENDAR_ITEM';
      platform: string;
      content: string;
      visualSpec: string;
    }>;
    discoveredTools?: Array<{
      name: string;
      category: string;
      sourceUrl: string;
      pricingModel: 'OPEN_SOURCE' | 'FREE_TIER' | 'FREEMIUM' | 'PAID';
      requiredCredentials: string;
      compatibilitySummary: string;
    }>;
    proposedAccounts?: Array<{
      platform: string;
      platformUrl: string;
      handle: string;
      purpose: string;
      registrationChecklist: string[];
    }>;
    outreachDrafts?: Array<{
      leadBusinessName: string;
      channel: 'EMAIL' | 'SOCIAL' | 'WEB_FORM' | 'MANUAL';
      recipient: string;
      subject: string;
      body: string;
    }>;
    campaigns?: Array<{
      title: string;
      productDescription: string;
      targetAudience: string;
      audienceSegment: 'WORKERS' | 'EMPLOYERS' | 'TWO_SIDED';
      geographicMarket: string;
      objective: string;
      strategySummary: string;
    }>;
    browserSnapshot?: unknown;
  };
}

export async function executeMissionStep(input: {
  uid: string;
  objective: string;
  step: PlannedTaskStep;
  businessContext: string;
  orgIdentity: string;
  priorStepOutputs: string;
  approved?: boolean;
  preferredProvider?: AgentProviderPreference;
  preferredModel?: string;
  fallbackProvider?: ProviderKey;
  providerPriorities?: ProviderKey[];
  allowAutoFailover?: boolean;
  monthlyBudgetUsd?: number;
  analyticsContext?: Record<string, number>;
}): Promise<StepExecutionResult> {
  const { step } = input;
  const routingPrefs = {
    preferredProvider: input.preferredProvider || 'auto',
    preferredModel: input.preferredModel || 'auto',
    fallbackProvider: input.fallbackProvider,
    providerPriorities: input.providerPriorities,
    taskCategory: ACTION_TO_TASK_CATEGORY[step.actionType] || ('CONTENT_WRITING' as TaskCategory),
    allowAutoFailover: input.allowAutoFailover,
    monthlyBudgetUsd: input.monthlyBudgetUsd ?? 0,
  };

  if (step.requiresApproval && !input.approved) {
    return {
      stepId: step.stepId,
      status: 'WAITING_FOR_APPROVAL',
      outputSummary: `Step "${step.title}" requires operator approval before executing consequential external actions.`,
      artifacts: {},
    };
  }

  switch (step.actionType) {
    case 'SEARCH_GROUNDING': {
      const discoveryDate = new Date().toISOString();
      const research = await runGroundedResearch(
        `Objective: ${input.objective}\nFocus Query: ${step.targetQueryOrUrl}\nBusiness Context: ${input.businessContext}`,
        `You are the Research Agent for Handshake Scout. Return clear, factual findings with verified insights, discovery confidence, and real source URLs. Never fabricate facts.`,
        { uid: input.uid, ...routingPrefs }
      );
      const sourcesText = research.sources
        .slice(0, 6)
        .map((s) => `- ${s.title}: ${s.uri}`)
        .join('\n');
      return {
        stepId: step.stepId,
        status: 'COMPLETED',
        providerUsed: research.providerUsed,
        modelUsed: research.modelUsed,
        outputSummary: `${research.summary.slice(0, 1200)}${sourcesText ? `\n\nVerified Sources (${research.groundingMode || 'LIVE'}):\n${sourcesText}` : ''}`,
        artifacts: {
          memoryEntries: [
            {
              category: 'RESEARCH',
              title: step.title.slice(0, 180),
              content: `${research.summary}\n\nDiscovery Date: ${discoveryDate}\nSources:\n${sourcesText}`.slice(0, 7500),
              tags: ['research', 'grounded'],
              sourceAgent: step.agentRole,
              sourceUrl: research.sources[0]?.uri || '',
              discoveryDate,
              confidence: research.sources.length >= 2 ? 'HIGH' : research.sources.length === 1 ? 'MEDIUM' : 'LOW',
            },
          ],
        },
      };
    }

    case 'BROWSER_VISIT': {
      const target = step.targetQueryOrUrl.trim();
      const discoveryDate = new Date().toISOString();
      const snapshot = target.match(/^https?:\/\//i)
        ? await navigateBrowserTab(input.uid, undefined, target)
        : await searchWithBrowser(input.uid, undefined, target);

      const ex = snapshot.extracted;
      const summary = ex
        ? `Visited ${snapshot.url} ("${snapshot.title}"). Extracted ${ex.headings.length} headings, ${ex.links.length} links, ${ex.publicEmails.length} public emails.${ex.captchaOrWallDetected ? ` Notice: ${ex.wallReason}` : ''}\nExcerpt: ${ex.textSnippet.slice(0, 500)}`
        : `Opened tab at ${snapshot.url}.`;

      return {
        stepId: step.stepId,
        status: 'COMPLETED',
        outputSummary: summary,
        artifacts: {
          browserSnapshot: snapshot,
          memoryEntries: ex
            ? [
                {
                  category: 'RESEARCH',
                  title: `Browser Intel: ${snapshot.title}`.slice(0, 180),
                  content: `URL: ${snapshot.url}\nHeadings: ${ex.headings.join(' | ')}\nPublic Emails: ${ex.publicEmails.join(', ') || 'None'}\nSocials: ${ex.socialLinks.join(', ') || 'None'}\n\n${ex.textSnippet.slice(0, 2500)}`.slice(0, 7500),
                  tags: ['browser', 'extracted'],
                  sourceAgent: 'BROWSER',
                  sourceUrl: snapshot.url,
                  discoveryDate,
                  confidence: ex.captchaOrWallDetected ? 'LOW' : 'HIGH',
                },
              ]
            : undefined,
        },
      };
    }

    case 'LEAD_EXTRACT': {
      const discoveryDate = new Date().toISOString();
      const grounded = await runGroundedResearch(
        `Find real, publicly verifiable prospects, communities, or businesses matching: "${step.targetQueryOrUrl}".
Business Context:\n${input.businessContext}
Identify whether each prospect is a WORKER (job seekers, freelancers, youth job groups, skilled task communities) or EMPLOYER (small businesses, shops, logistics/delivery teams, event organizers, hospitality venues needing temporary help). Include official URLs, city/region, and public contact pages or emails if publicly listed.`,
        `You are the Lead Hunter Agent for Handshake Scout. Support two-sided marketplace growth (both Workers and Employers across all regions in the business profile). Only report real entities found in live search results. Never invent fake people, emails, or companies.`,
        { uid: input.uid, ...routingPrefs }
      );

      // Inspect up to 2 top public source URLs in Chromium for genuine public contact channels
      const candidateUrls = grounded.sources
        .map((s) => s.uri)
        .filter((u) => /^https?:\/\//i.test(u))
        .slice(0, 2);
      const browserDocs = candidateUrls.length ? await openResearchTabs(input.uid, candidateUrls) : [];
      const browserExcerpt = browserDocs
        .map((b) => `Visited ${b.finalUrl}: ${b.title} | Text: ${b.textExcerpt.slice(0, 700)}`)
        .join('\n\n');

      const leadSchema: Schema = {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            prospectType: { type: Type.STRING },
            prospectName: { type: Type.STRING },
            businessName: { type: Type.STRING },
            website: { type: Type.STRING },
            publicProfile: { type: Type.STRING },
            location: { type: Type.STRING },
            businessCategory: { type: Type.STRING },
            potentialNeeds: { type: Type.STRING },
            researchFindings: { type: Type.STRING },
            relevanceScore: { type: Type.NUMBER },
            contactChannel: { type: Type.STRING },
            sourceUrl: { type: Type.STRING },
          },
          required: ['prospectType', 'businessName', 'relevanceScore', 'researchFindings'],
        },
      };

      const structured = await generateWithRouting({
        prompt: `Extract up to 5 real prospects from these verified search and browser findings.
prospectType MUST be one of: WORKER, EMPLOYER, OTHER.
- WORKER: job-seeker communities, youth employment forums, freelancers, local service providers looking for work.
- EMPLOYER: businesses, merchants, venues, delivery services, or organizations likely needing temporary/flexible workers.
Do NOT invent any details not supported by the findings.

Search Findings:
${grounded.summary}

Sources:
${grounded.sources.map((s) => `${s.title} (${s.uri})`).join('\n')}

${browserExcerpt ? `Browser Verification:\n${browserExcerpt}` : ''}`,
        systemInstruction: 'Extract verified prospects as strict JSON array. Omit unknown emails rather than guessing.',
        ...routingPrefs,
        responseSchema: leadSchema,
      });

      const leads = extractJsonFromModelOutput<Array<{
        prospectType?: string;
        prospectName?: string;
        businessName: string;
        website?: string;
        publicProfile?: string;
        location?: string;
        businessCategory?: string;
        potentialNeeds?: string;
        researchFindings: string;
        relevanceScore: number;
        contactChannel?: string;
        sourceUrl?: string;
      }>>(structured.text);

      const validTypes = new Set(['WORKER', 'EMPLOYER', 'OTHER']);
      const normalizedLeads = leads.slice(0, 5).map((l) => {
        const pType = String(l.prospectType || 'EMPLOYER').toUpperCase();
        return {
          prospectType: (validTypes.has(pType) ? pType : 'EMPLOYER') as 'WORKER' | 'EMPLOYER' | 'OTHER',
          prospectName: (l.prospectName || '').slice(0, 140),
          businessName: (l.businessName || 'Unknown Prospect').slice(0, 180),
          website: (l.website || '').slice(0, 400),
          publicProfile: (l.publicProfile || '').slice(0, 400),
          location: (l.location || '').slice(0, 180),
          businessCategory: (l.businessCategory || '').slice(0, 100),
          potentialNeeds: (l.potentialNeeds || '').slice(0, 1500),
          researchFindings: (l.researchFindings || '').slice(0, 3500),
          relevanceScore: Math.max(0, Math.min(100, Math.round(Number(l.relevanceScore) || 70))),
          contactChannel: (l.contactChannel || '').slice(0, 250),
          sourceUrl: (l.sourceUrl || grounded.sources[0]?.uri || '').slice(0, 400),
          discoveryDate,
        };
      });

      const workerCnt = normalizedLeads.filter((l) => l.prospectType === 'WORKER').length;
      const employerCnt = normalizedLeads.filter((l) => l.prospectType === 'EMPLOYER').length;

      return {
        stepId: step.stepId,
        status: 'COMPLETED',
        providerUsed: structured.providerUsed,
        modelUsed: structured.modelUsed,
        providerSwitches: structured.providerSwitches,
        outputSummary: `Identified ${normalizedLeads.length} verified prospect(s) (${workerCnt} Worker-side, ${employerCnt} Employer-side): ${normalizedLeads.map((l) => l.businessName).join(', ')}.`,
        artifacts: { leads: normalizedLeads },
      };
    }

    case 'TOOL_DISCOVERY': {
      const grounded = await runGroundedResearch(
        `Search for free and open-source tools or APIs for: ${step.targetQueryOrUrl}. Prioritize self-hosted open-source software and genuine free tiers. Identify documentation URLs, pricing models, and required API keys.`,
        'You are the Tool Discovery Agent. Evaluate real free/open-source tools objectively. Never claim a tool is free unless verified.',
        { uid: input.uid, ...routingPrefs }
      );

      const toolSchema: Schema = {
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
          },
          required: ['name', 'category', 'sourceUrl', 'pricingModel', 'compatibilitySummary'],
        },
      };

      const structured = await generateWithRouting({
        prompt: `Structure up to 4 evaluated tools from this research. pricingModel MUST be one of OPEN_SOURCE, FREE_TIER, FREEMIUM, PAID.\n\nResearch:\n${grounded.summary}\n\nSources:\n${grounded.sources.map((s) => `${s.title}: ${s.uri}`).join('\n')}`,
        ...routingPrefs,
        responseSchema: toolSchema,
      });

      const rawTools = extractJsonFromModelOutput<Array<Record<string, string>>>(structured.text);
      const allowedPricing = new Set(['OPEN_SOURCE', 'FREE_TIER', 'FREEMIUM', 'PAID']);
      const tools = rawTools.slice(0, 4).map((t) => ({
        name: String(t.name || 'Unnamed Tool').slice(0, 120),
        category: String(t.category || 'Automation').slice(0, 80),
        sourceUrl: String(t.sourceUrl || '').slice(0, 400),
        pricingModel: (allowedPricing.has(t.pricingModel) ? t.pricingModel : 'FREEMIUM') as
          | 'OPEN_SOURCE'
          | 'FREE_TIER'
          | 'FREEMIUM'
          | 'PAID',
        requiredCredentials: String(t.requiredCredentials || 'None / Check docs').slice(0, 350),
        compatibilitySummary: String(t.compatibilitySummary || '').slice(0, 1800),
      }));

      return {
        stepId: step.stepId,
        status: 'COMPLETED',
        providerUsed: structured.providerUsed,
        modelUsed: structured.modelUsed,
        providerSwitches: structured.providerSwitches,
        outputSummary: `Evaluated ${tools.length} tool candidate(s): ${tools.map((t) => `${t.name} (${t.pricingModel})`).join(', ')}.`,
        artifacts: { discoveredTools: tools },
      };
    }

    case 'CONTENT_GENERATE': {
      const contentSchema: Schema = {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            assetType: { type: Type.STRING },
            platform: { type: Type.STRING },
            content: { type: Type.STRING },
            visualSpec: { type: Type.STRING },
          },
          required: ['title', 'assetType', 'platform', 'content', 'visualSpec'],
        },
      };

      const res = await generateWithRouting({
        prompt: `Objective: ${input.objective}\nContent Request: ${step.targetQueryOrUrl}\nBusiness Context:\n${input.businessContext}\nPrior Context:\n${input.priorStepOutputs}\n\nGenerate 2-3 high-impact marketing assets tailored to the specified audience (workers, employers, or both). Always embed the exact active Website URL from the Business Context above — never invent or alter the URL. assetType MUST be one of: SOCIAL_POST, AD_COPY, VIDEO_SCRIPT, GRAPHIC_PROMPT, CAMPAIGN_CONCEPT, CALENDAR_ITEM.`,
        systemInstruction: `You are the Content Agent for Handshake Scout. Embody a friendly, intelligent, conversational, approachable, and persuasive-without-aggression voice. ${input.orgIdentity}`,
        ...routingPrefs,
        responseSchema: contentSchema,
      });

      const allowedTypes = new Set([
        'SOCIAL_POST',
        'AD_COPY',
        'VIDEO_SCRIPT',
        'GRAPHIC_PROMPT',
        'CAMPAIGN_CONCEPT',
        'CALENDAR_ITEM',
      ]);
      const items = extractJsonFromModelOutput<Array<Record<string, string>>>(res.text).slice(0, 4).map((a) => ({
        title: String(a.title || 'Untitled Asset').slice(0, 180),
        assetType: (allowedTypes.has(a.assetType) ? a.assetType : 'SOCIAL_POST') as
          | 'SOCIAL_POST'
          | 'AD_COPY'
          | 'VIDEO_SCRIPT'
          | 'GRAPHIC_PROMPT'
          | 'CAMPAIGN_CONCEPT'
          | 'CALENDAR_ITEM',
        platform: String(a.platform || 'Multi-Channel').slice(0, 80),
        content: String(a.content || '').slice(0, 10000),
        visualSpec: String(a.visualSpec || '').slice(0, 3000),
      }));

      return {
        stepId: step.stepId,
        status: 'COMPLETED',
        providerUsed: res.providerUsed,
        modelUsed: res.modelUsed,
        providerSwitches: res.providerSwitches,
        outputSummary: `Produced ${items.length} content asset(s) using ${res.providerUsed}/${res.modelUsed}: ${items.map((i) => i.title).join(', ')}.`,
        artifacts: { contentAssets: items },
      };
    }

    case 'CAMPAIGN_PLAN': {
      const campSchema: Schema = {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          productDescription: { type: Type.STRING },
          targetAudience: { type: Type.STRING },
          audienceSegment: { type: Type.STRING },
          geographicMarket: { type: Type.STRING },
          objective: { type: Type.STRING },
          strategySummary: { type: Type.STRING },
        },
        required: [
          'title',
          'productDescription',
          'targetAudience',
          'audienceSegment',
          'geographicMarket',
          'objective',
          'strategySummary',
        ],
      };

      const res = await generateWithRouting({
        prompt: `Create a zero-budget growth campaign plan.
Objective: ${input.objective}
Focus: ${step.targetQueryOrUrl}
Business Context:
${input.businessContext}
Prior Findings:
${input.priorStepOutputs}

audienceSegment MUST be one of: WORKERS, EMPLOYERS, TWO_SIDED.
Always include the exact active Website URL from the Business Context as the primary call-to-action.`,
        systemInstruction:
          'You are the Campaign Agent for Handshake Scout. Design practical, measurable zero-budget organic and direct growth campaigns balanced for two-sided marketplaces across specified regions.',
        ...routingPrefs,
        responseSchema: campSchema,
      });

      const camp = extractJsonFromModelOutput<Record<string, string>>(res.text);
      const validSeg = new Set(['WORKERS', 'EMPLOYERS', 'TWO_SIDED']);
      const seg = validSeg.has(String(camp.audienceSegment).toUpperCase())
        ? (String(camp.audienceSegment).toUpperCase() as 'WORKERS' | 'EMPLOYERS' | 'TWO_SIDED')
        : 'TWO_SIDED';
      return {
        stepId: step.stepId,
        status: 'COMPLETED',
        providerUsed: res.providerUsed,
        modelUsed: res.modelUsed,
        providerSwitches: res.providerSwitches,
        outputSummary: `Campaign blueprint created: "${camp.title}" [${seg}] targeting ${camp.targetAudience} (${camp.geographicMarket}).`,
        artifacts: {
          campaigns: [
            {
              title: String(camp.title || 'Growth Campaign').slice(0, 160),
              productDescription: String(camp.productDescription || input.businessContext).slice(0, 1800),
              targetAudience: String(camp.targetAudience || '').slice(0, 900),
              audienceSegment: seg,
              geographicMarket: String(camp.geographicMarket || 'Ghana (Nationwide)').slice(0, 180),
              objective: String(camp.objective || input.objective).slice(0, 900),
              strategySummary: String(camp.strategySummary || '').slice(0, 5500),
            },
          ],
        },
      };
    }

    case 'GROWTH_STRATEGY': {
      const discoveryDate = new Date().toISOString();
      const stats = input.analyticsContext || {};
      const statsSummary = Object.entries(stats)
        .map(([k, v]) => `- ${k}: ${v}`)
        .join('\n');

      const res = await generateWithRouting({
        prompt: `Act as the Growth Strategist Agent for Handshake Scout.
Objective: ${input.objective}
Focus: ${step.targetQueryOrUrl}
Business Context:
${input.businessContext}

Observed Pipeline Metrics:
${statsSummary || 'Initial launch state.'}

Prior Step Context:
${input.priorStepOutputs || 'None.'}

Deliver a crisp strategic evaluation covering:
1. Two-Sided Marketplace Balance (Workers looking for work vs. Employers/clients needing temporary help — identify which side needs priority right now).
2. Geographic Expansion & Regional Priorities (avoid assuming single-city focus; evaluate Kumasi, Accra, Takoradi, Tamale, Tema, Cape Coast, and online communities).
3. Highest-leverage zero-budget acquisition channels & conversion bottleneck recommendations referencing the active Business Profile URL.`,
        systemInstruction:
          'You are the Growth Strategist Agent. Provide grounded, practical two-sided marketplace growth strategy without inventing fake stats.',
        ...routingPrefs,
      });

      return {
        stepId: step.stepId,
        status: 'COMPLETED',
        providerUsed: res.providerUsed,
        modelUsed: res.modelUsed,
        providerSwitches: res.providerSwitches,
        outputSummary: res.text.slice(0, 1500),
        artifacts: {
          memoryEntries: [
            {
              category: 'STRATEGY',
              title: `Growth Strategy: ${step.title}`.slice(0, 180),
              content: res.text.slice(0, 7500),
              tags: ['growth-strategy', 'two-sided-marketplace'],
              sourceAgent: 'GROWTH_STRATEGIST',
              discoveryDate,
              confidence: 'HIGH',
            },
          ],
        },
      };
    }

    case 'OUTREACH_DRAFT': {
      const draftSchema: Schema = {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            leadBusinessName: { type: Type.STRING },
            channel: { type: Type.STRING },
            recipient: { type: Type.STRING },
            subject: { type: Type.STRING },
            body: { type: Type.STRING },
          },
          required: ['leadBusinessName', 'channel', 'subject', 'body'],
        },
      };

      const res = await generateWithRouting({
        prompt: `Draft personalized, ethical, non-spammy introductory outreach messages based on:
Objective: ${input.objective}
Target: ${step.targetQueryOrUrl}
Business Context: ${input.businessContext}
Prior Context: ${input.priorStepOutputs}
Identity: ${input.orgIdentity}

Voice & Transparency Rules (Handshake Digital Representative):
- Friendly, intelligent, conversational, helpful, approachable, persuasive without aggression.
- Transparently disclose that the message comes from Handshake Scout, an AI-powered digital representative promoting the business. Never pretend to be human.
- Direct recipients to the exact active Website URL listed in Business Context above.`,
        ...routingPrefs,
        responseSchema: draftSchema,
      });

      const allowedChannels = new Set(['EMAIL', 'SOCIAL', 'WEB_FORM', 'MANUAL']);
      const drafts = extractJsonFromModelOutput<Array<Record<string, string>>>(res.text).slice(0, 3).map((d) => ({
        leadBusinessName: String(d.leadBusinessName || 'Prospective Partner').slice(0, 180),
        channel: (allowedChannels.has(d.channel) ? d.channel : 'EMAIL') as 'EMAIL' | 'SOCIAL' | 'WEB_FORM' | 'MANUAL',
        recipient: String(d.recipient || '').slice(0, 260),
        subject: String(d.subject || 'Introduction from Handshake Scout').slice(0, 220),
        body: String(d.body || '').slice(0, 5500),
      }));

      return {
        stepId: step.stepId,
        status: 'COMPLETED',
        providerUsed: res.providerUsed,
        modelUsed: res.modelUsed,
        providerSwitches: res.providerSwitches,
        outputSummary: `Prepared ${drafts.length} personalized outreach draft(s) awaiting review/dispatch.`,
        artifacts: { outreachDrafts: drafts },
      };
    }

    case 'ACCOUNT_PROPOSE': {
      const acctSchema: Schema = {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            platform: { type: Type.STRING },
            platformUrl: { type: Type.STRING },
            handle: { type: Type.STRING },
            purpose: { type: Type.STRING },
            registrationChecklist: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['platform', 'platformUrl', 'handle', 'purpose', 'registrationChecklist'],
        },
      };

      const res = await generateWithRouting({
        prompt: `Propose up to 3 legitimate public platforms where Handshake Scout should establish an authorized brand presence for: ${step.targetQueryOrUrl}.\nIdentity: ${input.orgIdentity}\nBusiness: ${input.businessContext}\nNever propose deceptive personal identities or bypassing platform verification.`,
        ...routingPrefs,
        responseSchema: acctSchema,
      });

      const raw = extractJsonFromModelOutput<Array<{
        platform: string;
        platformUrl: string;
        handle: string;
        purpose: string;
        registrationChecklist: string[];
      }>>(res.text);

      const proposedAccounts = raw.slice(0, 3).map((a) => ({
        platform: String(a.platform || 'Platform').slice(0, 100),
        platformUrl: String(a.platformUrl || '').slice(0, 400),
        handle: String(a.handle || '@handshakescout').slice(0, 100),
        purpose: String(a.purpose || '').slice(0, 500),
        registrationChecklist: (a.registrationChecklist || []).slice(0, 10).map((s) => String(s).slice(0, 250)),
      }));

      return {
        stepId: step.stepId,
        status: 'COMPLETED',
        providerUsed: res.providerUsed,
        modelUsed: res.modelUsed,
        providerSwitches: res.providerSwitches,
        outputSummary: `Prepared ${proposedAccounts.length} brand account proposal(s) for Account Registry review: ${proposedAccounts.map((a) => a.platform).join(', ')}.`,
        artifacts: { proposedAccounts },
      };
    }

    case 'PROVIDER_AUDIT': {
      const inv = inspectProviderInventory();
      const tests = await Promise.all(
        inv.filter((p) => p.hasCredentials).map((p) => testProviderConnection(p.providerKey))
      );
      const summary = inv
        .map((item) => {
          const tested = tests.find((t) => t.providerKey === item.providerKey);
          if (tested) {
            return `${item.displayName}: ${tested.status} (${tested.latencyMs}ms, model: ${tested.testedModel}, circuit: ${tested.circuitState})`;
          }
          return `${item.displayName}: UNCONFIGURED (needs ${item.missingEnvVars.join(', ')})`;
        })
        .join('\n');

      return {
        stepId: step.stepId,
        status: 'COMPLETED',
        outputSummary: summary,
        artifacts: {
          memoryEntries: [
            {
              category: 'EXECUTION',
              title: 'AI Provider Credential & Connectivity Audit',
              content: summary,
              tags: ['providers', 'audit'],
              sourceAgent: 'AI_SYSTEMS',
            },
          ],
        },
      };
    }

    case 'ANALYTICS_REVIEW': {
      const stats = input.analyticsContext || {};
      const lines = Object.entries(stats).map(([k, v]) => `- ${k}: ${v}`);
      const res = await generateWithRouting({
        prompt: `Analyze these actual observed pipeline metrics (do not invent any additional numbers):\n${lines.join('\n') || 'No records yet.'}\nProvide 3 concise, grounded next actions.`,
        ...routingPrefs,
      });
      return {
        stepId: step.stepId,
        status: 'COMPLETED',
        providerUsed: res.providerUsed,
        modelUsed: res.modelUsed,
        providerSwitches: res.providerSwitches,
        outputSummary: res.text,
        artifacts: {},
      };
    }

    case 'SELF_CONFIG_AUDIT': {
      const audit = await runSelfConfigurationAudit();
      const summaryLines = audit.integrationRecords.map(
        (r) => `- ${r.name}: ${r.connectivityStatus} (${r.errorDetail || 'Checked'})`
      );
      return {
        stepId: step.stepId,
        status: 'COMPLETED',
        outputSummary: `${audit.report.attempted}\n${summaryLines.join('\n')}\n${audit.report.incompleteSummary}`,
        artifacts: {
          memoryEntries: [
            {
              category: 'EXECUTION',
              title: 'Self-Configuration Audit Report',
              content: `${summaryLines.join('\n')}\n\nRecommendations:\n${audit.report.recommendations.join('\n')}`.slice(0, 7500),
              tags: ['self-config', 'audit'],
              sourceAgent: 'AI_SYSTEMS',
            },
          ],
        },
      };
    }

    case 'INFRA_RESEARCH': {
      const res = await researchFreeInfrastructure({
        uid: input.uid,
        category: 'ALL',
        customQuery: step.targetQueryOrUrl,
        openTopDocsInBrowser: true,
        ...routingPrefs,
      });
      return {
        stepId: step.stepId,
        status: 'COMPLETED',
        outputSummary: `Evaluated ${res.candidates.length} free/open-source infrastructure candidate(s) and inspected ${res.browserInspections.length} doc page(s) in Chromium: ${res.candidates.map((c) => `${c.name} (${c.pricingModel})`).join(', ')}.`,
        artifacts: {
          discoveredTools: res.candidates.slice(0, 4).map((c) => ({
            name: c.name,
            category: c.category,
            sourceUrl: c.sourceUrl,
            pricingModel: c.pricingModel,
            requiredCredentials: c.requiredCredentials,
            compatibilitySummary: c.compatibilitySummary,
          })),
        },
      };
    }
  }
}
