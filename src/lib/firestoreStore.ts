import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  AdminDoc,
  AgentConfigDoc,
  AgentProviderPreference,
  AgentRoleKey,
  AIProviderDoc,
  BrandAccountDoc,
  BusinessProfileDoc,
  CampaignDoc,
  ContentAssetDoc,
  DiscoveredToolDoc,
  ExecutionLogDoc,
  IntegrationRecordDoc,
  LeadDoc,
  LeadStatus,
  MemoryEntryDoc,
  MissionDoc,
  MissionStatus,
  MissionTaskStep,
  OrgSettingsDoc,
  OutreachMessageDoc,
  ProviderDiscoveryEvent,
  ProviderKey,
  SelfConfigReportDoc,
  SupportingModelEntry,
} from '../types';

export function isProviderHealthy(status?: string): boolean {
  return status === 'HEALTHY' || status === 'OPERATIONAL';
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function clampStr(val: string | undefined, maxLen: number): string {
  return (val ?? '').trim().slice(0, maxLen);
}

export function normalizeDedupeKey(businessName: string, website?: string): string {
  if (website && website.trim()) {
    try {
      const normalized = website.match(/^https?:\/\//i) ? website.trim() : `https://${website.trim()}`;
      const u = new URL(normalized);
      return u.hostname.replace(/^www\./i, '').toLowerCase().slice(0, 250);
    } catch {
      // Fallback to cleaned string
    }
  }
  return businessName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 250) || `lead-${Date.now()}`;
}

export const DEFAULT_PROVIDER_PRIORITIES: ProviderKey[] = [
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

export const DEFAULT_AGENTS: Array<{
  roleKey: AgentRoleKey;
  name: string;
  mandate: string;
  preferredProvider: AgentProviderPreference;
  preferredModel: string;
  fallbackProvider: AgentProviderPreference;
  capabilities: string[];
  tools: string[];
}> = [
  {
    roleKey: 'EXECUTIVE',
    name: 'Executive Agent',
    mandate: 'Coordinates the organization, decomposes objectives, assigns agents, and enforces approval & budget gates.',
    preferredProvider: 'auto',
    preferredModel: 'auto',
    fallbackProvider: 'openrouter',
    capabilities: ['Objective Decomposition', 'Dependency Scheduling', 'Budget & Approval Governance', 'Multi-Agent Coordination'],
    tools: ['Mission Planner', 'Background Runner', 'Approval Gate'],
  },
  {
    roleKey: 'RESEARCH',
    name: 'Research Agent',
    mandate: 'Investigates markets, competitors, communities, and growth opportunities using live grounded search.',
    preferredProvider: 'auto',
    preferredModel: 'auto',
    fallbackProvider: 'openrouter',
    capabilities: ['Live Web Search Grounding', 'Chromium Search Fallback', 'Market & Competitor Intelligence', 'Source Confidence Scoring'],
    tools: ['Google Search Grounding', 'DuckDuckGo Chromium Fallback', 'Memory Store'],
  },
  {
    roleKey: 'BROWSER',
    name: 'Browser Agent',
    mandate: 'Operates isolated Chromium sessions via Playwright to inspect pages, extract public data, and verify profiles.',
    preferredProvider: 'auto',
    preferredModel: 'auto',
    fallbackProvider: 'cerebras',
    capabilities: ['Headless Chromium Control', 'DOM & Contact Extraction', 'Screenshot Capture', 'CAPTCHA/Wall Safe Pause'],
    tools: ['Playwright Chromium', 'SSRF URL Guard', 'Tab Session Manager'],
  },
  {
    roleKey: 'LEAD_HUNTER',
    name: 'Lead Hunter',
    mandate: 'Discovers, deduplicates, and qualifies businesses or communities that benefit from the promoted product.',
    preferredProvider: 'auto',
    preferredModel: 'auto',
    fallbackProvider: 'groq',
    capabilities: ['Worker & Employer Prospect Discovery', 'Domain Deduplication', 'Contact Verification', 'Relevance Scoring'],
    tools: ['Web Research', 'Playwright Verifier', 'Lead Dedupe Engine'],
  },
  {
    roleKey: 'OUTREACH',
    name: 'Outreach Agent',
    mandate: 'Drafts natural, transparent, personalized introductions and tracks responses and opt-outs.',
    preferredProvider: 'auto',
    preferredModel: 'auto',
    fallbackProvider: 'openrouter',
    capabilities: ['Personalized Intro Drafting', 'Transparent AI Disclosure', 'SMTP & Webhook Dispatch', 'Conversation Tracking'],
    tools: ['SMTP Transport', 'Outreach Webhook', 'Mailto Handoff'],
  },
  {
    roleKey: 'CONTENT',
    name: 'Content Agent',
    mandate: 'Produces ad copy, social media posts, video scripts, visual concepts, and promotional calendars.',
    preferredProvider: 'auto',
    preferredModel: 'auto',
    fallbackProvider: 'groq',
    capabilities: ['Social & Ad Copywriting', 'Video Scripts', 'Graphic Concepting', 'Dynamic Business URL Embedding'],
    tools: ['Routed AI Generation', 'Content Asset Store'],
  },
  {
    roleKey: 'CAMPAIGN',
    name: 'Campaign Agent',
    mandate: 'Architects multi-step zero-budget campaigns balanced for two-sided marketplaces and coordinates authorized channels.',
    preferredProvider: 'auto',
    preferredModel: 'auto',
    fallbackProvider: 'openrouter',
    capabilities: ['Two-Sided Marketplace Campaigns', 'Nationwide Regional Targeting', 'Organic Zero-Budget Strategy'],
    tools: ['Campaign Planner', 'Business Profile Reader'],
  },
  {
    roleKey: 'GROWTH_STRATEGIST',
    name: 'Growth Strategist',
    mandate: 'Evaluates two-sided marketplace balance (workers vs. employers), underserved Ghana & expansion regions, and conversion bottlenecks.',
    preferredProvider: 'auto',
    preferredModel: 'auto',
    fallbackProvider: 'groq',
    capabilities: ['Worker vs Employer Balance Analysis', 'Regional Expansion Strategy', 'Conversion Bottleneck Audits'],
    tools: ['Analytics Context', 'Routed Strategy Synthesis'],
  },
  {
    roleKey: 'AI_SYSTEMS',
    name: 'AI Systems Agent',
    mandate: 'Monitors model providers, tests live endpoints, manages fallback routing, and enforces zero-budget limits.',
    preferredProvider: 'auto',
    preferredModel: 'auto',
    fallbackProvider: 'cerebras',
    capabilities: ['Multi-Provider Health Probing', 'Circuit Breaker Monitoring', 'Failover Routing', 'Zero-Budget Guardrails'],
    tools: ['Provider Probes', 'Env Config Inspector', 'Self-Config Engine'],
  },
  {
    roleKey: 'TOOL_DISCOVERY',
    name: 'Tool Discovery Agent',
    mandate: 'Identifies capability gaps, evaluates free and open-source software, and prepares safe integrations.',
    preferredProvider: 'auto',
    preferredModel: 'auto',
    fallbackProvider: 'openrouter',
    capabilities: ['Open-Source Tool Research', 'Free-Tier Evaluation', 'Pricing & Limit Verification'],
    tools: ['Web Research', 'Browser Doc Reader', 'Tool Registry'],
  },
  {
    roleKey: 'ANALYTICS',
    name: 'Analytics Agent',
    mandate: 'Measures verified pipeline throughput, worker/employer reach, outreach replies, and campaign effectiveness.',
    preferredProvider: 'auto',
    preferredModel: 'auto',
    fallbackProvider: 'groq',
    capabilities: ['Verified Pipeline Metrics', 'Outreach Reply Tracking', 'Grounded Next-Action Audits'],
    tools: ['Firestore Telemetry', 'Routed Analysis'],
  },
];

export const HANDSHAKE_DIGITAL_REPRESENTATIVE_STYLE =
  'Friendly, intelligent, conversational, helpful, professional, approachable, and persuasive without being aggressive or spammy. Always transparently discloses that Handshake Scout is an AI-operated digital representative.';

export function formatBusinessContext(biz?: BusinessProfileDoc | null): string {
  if (!biz) {
    return 'Business Name: Handshake\nDescription: Two-sided marketplace connecting people looking for temporary jobs/services with individuals and small businesses needing help.';
  }
  const lines = [
    `Business Name: ${biz.name}`,
    biz.websiteUrl ? `Active Official Website URL (use verbatim in CTAs): ${biz.websiteUrl}` : 'Website URL: Not configured yet',
    biz.tagline ? `Tagline: ${biz.tagline}` : '',
    `Description: ${biz.description}`,
    biz.productsAndServices ? `Products & Services / Opportunities: ${biz.productsAndServices}` : '',
    biz.targetAudience ? `Target Audience: ${biz.targetAudience}` : '',
    biz.geographicMarkets ? `Geographic Markets: ${biz.geographicMarkets}` : '',
    biz.valueProposition ? `Value Proposition: ${biz.valueProposition}` : '',
    biz.brandIdentity ? `Brand Identity: ${biz.brandIdentity}` : '',
    biz.marketingObjectives ? `Marketing Objectives: ${biz.marketingObjectives}` : '',
    biz.communicationGuidelines ? `Communication Guidelines: ${biz.communicationGuidelines}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

export async function bootstrapOrganization(uid: string): Promise<void> {
  // 1. OrgSettings
  const settingsRef = doc(db, 'orgSettings', uid);
  try {
    const snap = await getDoc(settingsRef);
    if (!snap.exists()) {
      await setDoc(settingsRef, {
        ownerId: uid,
        orgName: 'Handshake Scout',
        officialEmail: 'obsidianfang.dev@gmail.com',
        websiteUrl: '',
        socialAccounts: [],
        contactInfo: 'Primary email: obsidianfang.dev@gmail.com',
        missionStatement:
          'Independently research opportunities, build authentic digital presence, acquire both workers and employers, and grow Handshake and partner businesses using zero-budget and open-source operations.',
        communicationStyle: HANDSHAKE_DIGITAL_REPRESENTATIVE_STYLE,
        transparencyDisclosure:
          'Sent by Handshake Scout, an autonomous AI digital representative operating on behalf of our promoted business.',
        providerPriorities: DEFAULT_PROVIDER_PRIORITIES,
        allowAutoFailover: true,
        monthlyBudgetUsd: 0,
        requireApprovalAccountCreation: true,
        requireApprovalOutreach: true,
        requireApprovalPaidServices: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data();
      const backfill: Record<string, unknown> = {};
      if (!existing?.officialEmail) backfill.officialEmail = 'obsidianfang.dev@gmail.com';
      if (!Array.isArray(existing?.providerPriorities) || existing.providerPriorities.length === 0) {
        backfill.providerPriorities = DEFAULT_PROVIDER_PRIORITIES;
      } else if (existing.providerPriorities.length < DEFAULT_PROVIDER_PRIORITIES.length) {
        const merged = [...existing.providerPriorities];
        for (const key of DEFAULT_PROVIDER_PRIORITIES) {
          if (!merged.includes(key)) merged.push(key);
        }
        backfill.providerPriorities = merged.slice(0, 10);
      }
      if (existing?.allowAutoFailover === undefined) backfill.allowAutoFailover = true;
      if (Object.keys(backfill).length > 0) {
        await updateDoc(settingsRef, { ...backfill, updatedAt: serverTimestamp() });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `orgSettings/${uid}`);
  }

  // 2. Primary Handshake Business Profile (central editable configuration — never hardcoded in agents)
  const bizId = `${uid}_handshake`;
  const bizRef = doc(db, 'businesses', bizId);
  const handshakeDefaults = {
    name: 'Handshake',
    tagline: 'Two-sided marketplace connecting people seeking temporary work with people and businesses needing reliable help',
    description:
      'Handshake is a two-sided marketplace connecting people who need work done with people willing to provide services or undertake legitimate temporary jobs. Handshake Scout operates independently to attract both sides of the marketplace.',
    websiteUrl: 'https://handshakefind.base44.app',
    productsAndServices:
      'Deliveries, moving assistance, cleaning, errands, gardening, temporary business assistance, event help, and other legitimate short-term jobs and local services.',
    targetAudience:
      'TWO-SIDED MARKETPLACE — (1) Workers: Individuals and young people looking for legitimate temporary work and service opportunities; (2) Employers/Clients: Small businesses requiring temporary workers, individuals seeking everyday task help, and local service seekers.',
    geographicMarkets:
      'Ghana (Nationwide across Kumasi, Accra, Takoradi, Tamale, Tema, Cape Coast, Sunyani, Ho — expandable geographically)',
    valueProposition:
      'Makes finding legitimate short-term work and finding reliable local temporary help fast, accessible, and mutually trustworthy.',
    brandIdentity: 'Trustworthy, welcoming, practical community marketplace empowering everyday work and small business agility.',
    marketingObjectives:
      'Balance two-sided adoption across Ghana by onboarding both job seekers/service providers and local businesses/individuals needing temporary assistance.',
    communicationGuidelines:
      'Friendly, intelligent, conversational, helpful, approachable, persuasive without aggression; always direct users to the active Business Profile Website URL.',
  };

  try {
    const snap = await getDoc(bizRef);
    if (!snap.exists()) {
      await setDoc(bizRef, {
        ownerId: uid,
        ...handshakeDefaults,
        isPrimary: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data()?.websiteUrl === 'https://joinhandshake.example') {
      // Safe one-time migration from initial placeholder URL without touching user-customized edits
      await updateDoc(bizRef, {
        ...handshakeDefaults,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `businesses/${bizId}`);
  }

  // 3. Seed 11 Specialized Agents if missing (including Growth Strategist)
  for (const agent of DEFAULT_AGENTS) {
    const agentDocId = `${uid}_${agent.roleKey}`;
    const ref = doc(db, 'agentConfigs', agentDocId);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          ownerId: uid,
          roleKey: agent.roleKey,
          name: agent.name,
          mandate: agent.mandate,
          preferredProvider: agent.preferredProvider,
          preferredModel: agent.preferredModel,
          fallbackProvider: agent.fallbackProvider,
          capabilities: agent.capabilities,
          tools: agent.tools,
          lastStatus: 'READY',
          enabled: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const existing = snap.data();
        const agentPatch: Record<string, unknown> = {};
        if (!Array.isArray(existing?.capabilities) || !Array.isArray(existing?.tools)) {
          agentPatch.capabilities = agent.capabilities;
          agentPatch.tools = agent.tools;
        }
        const hasUntouchedGeminiDefault =
          !existing?.lastRunAt &&
          existing?.preferredProvider === 'gemini' &&
          (existing?.preferredModel === 'gemini-4-hydrogen' ||
            existing?.preferredModel === 'gemini-3.1-flash-lite');
        if (hasUntouchedGeminiDefault) {
          agentPatch.preferredProvider = 'auto';
          agentPatch.preferredModel = 'auto';
          if (!existing?.fallbackProvider || existing?.fallbackProvider === 'groq') {
            agentPatch.fallbackProvider = agent.fallbackProvider;
          }
        }
        if (Object.keys(agentPatch).length > 0) {
          await updateDoc(ref, {
            ...agentPatch,
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `agentConfigs/${agentDocId}`);
    }
  }
}

export function subscribeOwnerCollection<T extends { id: string }>(
  collectionName: string,
  uid: string,
  onData: (items: T[]) => void
): Unsubscribe {
  const q = query(collection(db, collectionName), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<T, 'id'>),
      })) as T[];
      rows.sort((a, b) => {
        const ta = (a as unknown as { createdAt?: { toMillis?: () => number } }).createdAt?.toMillis?.() || 0;
        const tb = (b as unknown as { createdAt?: { toMillis?: () => number } }).createdAt?.toMillis?.() || 0;
        return tb - ta;
      });
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, collectionName);
    }
  );
}

export function subscribeOrgSettings(
  uid: string,
  onData: (settings: OrgSettingsDoc | null) => void
): Unsubscribe {
  const ref = doc(db, 'orgSettings', uid);
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<OrgSettingsDoc, 'id'>) }) : null);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, `orgSettings/${uid}`);
    }
  );
}

export async function updateOrgSettings(
  uid: string,
  patch: Partial<
    Pick<
      OrgSettingsDoc,
      | 'orgName'
      | 'officialEmail'
      | 'websiteUrl'
      | 'socialAccounts'
      | 'contactInfo'
      | 'missionStatement'
      | 'communicationStyle'
      | 'transparencyDisclosure'
      | 'providerPriorities'
      | 'allowAutoFailover'
      | 'monthlyBudgetUsd'
      | 'requireApprovalAccountCreation'
      | 'requireApprovalOutreach'
      | 'requireApprovalPaidServices'
    >
  >
): Promise<void> {
  const ref = doc(db, 'orgSettings', uid);
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.orgName !== undefined) clean.orgName = clampStr(patch.orgName, 120) || 'Handshake Scout';
    if (patch.officialEmail !== undefined) clean.officialEmail = clampStr(patch.officialEmail, 200);
    if (patch.websiteUrl !== undefined) clean.websiteUrl = clampStr(patch.websiteUrl, 500);
    if (patch.socialAccounts !== undefined) {
      clean.socialAccounts = patch.socialAccounts
        .slice(0, 15)
        .map((s) => clampStr(s, 240))
        .filter(Boolean);
    }
    if (patch.contactInfo !== undefined) clean.contactInfo = clampStr(patch.contactInfo, 500);
    if (patch.missionStatement !== undefined) clean.missionStatement = clampStr(patch.missionStatement, 2000);
    if (patch.communicationStyle !== undefined) clean.communicationStyle = clampStr(patch.communicationStyle, 1000);
    if (patch.transparencyDisclosure !== undefined) clean.transparencyDisclosure = clampStr(patch.transparencyDisclosure, 1000);
    if (patch.providerPriorities !== undefined) {
      clean.providerPriorities = patch.providerPriorities
        .slice(0, 10)
        .map((p) => clampStr(p, 64))
        .filter(Boolean);
    }
    if (patch.allowAutoFailover !== undefined) clean.allowAutoFailover = Boolean(patch.allowAutoFailover);
    if (patch.monthlyBudgetUsd !== undefined) clean.monthlyBudgetUsd = Math.max(0, Math.min(10000, Number(patch.monthlyBudgetUsd) || 0));
    if (patch.requireApprovalAccountCreation !== undefined) clean.requireApprovalAccountCreation = Boolean(patch.requireApprovalAccountCreation);
    if (patch.requireApprovalOutreach !== undefined) clean.requireApprovalOutreach = Boolean(patch.requireApprovalOutreach);
    if (patch.requireApprovalPaidServices !== undefined) clean.requireApprovalPaidServices = Boolean(patch.requireApprovalPaidServices);
    await updateDoc(ref, clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orgSettings/${uid}`);
  }
}

export async function createMission(
  uid: string,
  input: {
    objective: string;
    status: MissionStatus;
    priority?: 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL';
    businessId?: string;
    planSummary?: string;
    tasks?: MissionTaskStep[];
    assignedAgents?: string[];
    approvalReason?: string;
    estimatedCostUsd?: number;
  }
): Promise<string> {
  const id = makeDocId('mis');
  try {
    await setDoc(doc(db, 'missions', id), {
      ownerId: uid,
      objective: clampStr(input.objective, 2000),
      status: input.status,
      priority: input.priority || 'NORMAL',
      businessId: clampStr(input.businessId, 128),
      planSummary: clampStr(input.planSummary, 4000),
      tasks: (input.tasks || []).slice(0, 20),
      assignedAgents: (input.assignedAgents || []).slice(0, 10).map((s) => clampStr(s, 64)),
      approvalReason: clampStr(input.approvalReason, 1000),
      resultSummary: '',
      errorMessage: '',
      executionHistory: [],
      providerSwitches: [],
      estimatedCostUsd: Math.max(0, Number(input.estimatedCostUsd) || 0),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `missions/${id}`);
  }
}

export async function updateMission(
  missionId: string,
  patch: Partial<
    Pick<
      MissionDoc,
      | 'status'
      | 'planSummary'
      | 'tasks'
      | 'assignedAgents'
      | 'approvalReason'
      | 'resultSummary'
      | 'errorMessage'
      | 'executionHistory'
      | 'providerSwitches'
      | 'estimatedCostUsd'
    >
  >
): Promise<void> {
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.status !== undefined) clean.status = patch.status;
    if (patch.planSummary !== undefined) clean.planSummary = clampStr(patch.planSummary, 4000);
    if (patch.tasks !== undefined) clean.tasks = patch.tasks.slice(0, 20);
    if (patch.assignedAgents !== undefined) clean.assignedAgents = patch.assignedAgents.slice(0, 10).map((s) => clampStr(s, 64));
    if (patch.approvalReason !== undefined) clean.approvalReason = clampStr(patch.approvalReason, 1000);
    if (patch.resultSummary !== undefined) clean.resultSummary = clampStr(patch.resultSummary, 8000);
    if (patch.errorMessage !== undefined) clean.errorMessage = clampStr(patch.errorMessage, 2000);
    if (patch.executionHistory !== undefined) {
      clean.executionHistory = patch.executionHistory.slice(-40).map((s) => clampStr(s, 400));
    }
    if (patch.providerSwitches !== undefined) {
      clean.providerSwitches = patch.providerSwitches.slice(-20).map((s) => clampStr(s, 300));
    }
    if (patch.estimatedCostUsd !== undefined) clean.estimatedCostUsd = Math.max(0, Number(patch.estimatedCostUsd) || 0);
    await updateDoc(doc(db, 'missions', missionId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `missions/${missionId}`);
  }
}

export async function createBusinessProfile(
  uid: string,
  input: Omit<BusinessProfileDoc, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeDocId('biz');
  try {
    await setDoc(doc(db, 'businesses', id), {
      ownerId: uid,
      name: clampStr(input.name, 140),
      tagline: clampStr(input.tagline, 240),
      description: clampStr(input.description, 4000),
      websiteUrl: clampStr(input.websiteUrl, 500),
      productsAndServices: clampStr(input.productsAndServices, 2000),
      targetAudience: clampStr(input.targetAudience, 1000),
      geographicMarkets: clampStr(input.geographicMarkets, 500),
      valueProposition: clampStr(input.valueProposition, 2000),
      brandIdentity: clampStr(input.brandIdentity, 1000),
      marketingObjectives: clampStr(input.marketingObjectives, 1500),
      communicationGuidelines: clampStr(input.communicationGuidelines, 1500),
      isPrimary: Boolean(input.isPrimary),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `businesses/${id}`);
  }
}

export async function updateBusinessProfile(
  businessId: string,
  patch: Partial<
    Pick<
      BusinessProfileDoc,
      | 'name'
      | 'tagline'
      | 'description'
      | 'websiteUrl'
      | 'productsAndServices'
      | 'targetAudience'
      | 'geographicMarkets'
      | 'valueProposition'
      | 'brandIdentity'
      | 'marketingObjectives'
      | 'communicationGuidelines'
      | 'isPrimary'
    >
  >
): Promise<void> {
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.name !== undefined) clean.name = clampStr(patch.name, 140);
    if (patch.tagline !== undefined) clean.tagline = clampStr(patch.tagline, 240);
    if (patch.description !== undefined) clean.description = clampStr(patch.description, 4000);
    if (patch.websiteUrl !== undefined) clean.websiteUrl = clampStr(patch.websiteUrl, 500);
    if (patch.productsAndServices !== undefined) clean.productsAndServices = clampStr(patch.productsAndServices, 2000);
    if (patch.targetAudience !== undefined) clean.targetAudience = clampStr(patch.targetAudience, 1000);
    if (patch.geographicMarkets !== undefined) clean.geographicMarkets = clampStr(patch.geographicMarkets, 500);
    if (patch.valueProposition !== undefined) clean.valueProposition = clampStr(patch.valueProposition, 2000);
    if (patch.brandIdentity !== undefined) clean.brandIdentity = clampStr(patch.brandIdentity, 1000);
    if (patch.marketingObjectives !== undefined) clean.marketingObjectives = clampStr(patch.marketingObjectives, 1500);
    if (patch.communicationGuidelines !== undefined) {
      clean.communicationGuidelines = clampStr(patch.communicationGuidelines, 1500);
    }
    if (patch.isPrimary !== undefined) clean.isPrimary = Boolean(patch.isPrimary);
    await updateDoc(doc(db, 'businesses', businessId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `businesses/${businessId}`);
  }
}

export async function upsertLeadWithDedupe(
  uid: string,
  existingLeads: LeadDoc[],
  input: {
    businessId?: string;
    prospectType?: LeadDoc['prospectType'];
    prospectName?: string;
    businessName: string;
    publicProfile?: string;
    website?: string;
    location?: string;
    businessCategory?: string;
    potentialNeeds?: string;
    researchFindings?: string;
    relevanceScore?: number;
    contactChannel?: string;
    status?: LeadStatus;
    sourceUrl?: string;
    discoveryDate?: string;
  }
): Promise<{ id: string; deduplicated: boolean }> {
  const dedupeKey = normalizeDedupeKey(input.businessName, input.website);
  const existing = existingLeads.find(
    (l) => l.dedupeKey === dedupeKey && (!input.businessId || !l.businessId || l.businessId === input.businessId)
  );

  if (existing) {
    try {
      await updateDoc(doc(db, 'leads', existing.id), {
        businessId: clampStr(input.businessId || existing.businessId, 128),
        prospectType: input.prospectType || existing.prospectType || 'EMPLOYER',
        prospectName: clampStr(input.prospectName || existing.prospectName, 160),
        website: clampStr(input.website || existing.website, 500),
        location: clampStr(input.location || existing.location, 200),
        businessCategory: clampStr(input.businessCategory || existing.businessCategory, 120),
        potentialNeeds: clampStr(input.potentialNeeds || existing.potentialNeeds, 2000),
        researchFindings: clampStr(input.researchFindings || existing.researchFindings, 4000),
        relevanceScore: Math.max(0, Math.min(100, Math.round(Number(input.relevanceScore ?? existing.relevanceScore) || 70))),
        contactChannel: clampStr(input.contactChannel || existing.contactChannel, 300),
        discoveryDate: clampStr(input.discoveryDate || existing.discoveryDate, 64),
        updatedAt: serverTimestamp(),
      });
      return { id: existing.id, deduplicated: true };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `leads/${existing.id}`);
    }
  }

  const id = makeDocId('lead');
  try {
    await setDoc(doc(db, 'leads', id), {
      ownerId: uid,
      businessId: clampStr(input.businessId, 128),
      prospectType: input.prospectType || 'EMPLOYER',
      dedupeKey,
      prospectName: clampStr(input.prospectName, 160),
      businessName: clampStr(input.businessName, 200) || 'Unnamed Prospect',
      publicProfile: clampStr(input.publicProfile, 500),
      website: clampStr(input.website, 500),
      location: clampStr(input.location, 200),
      businessCategory: clampStr(input.businessCategory, 120),
      potentialNeeds: clampStr(input.potentialNeeds, 2000),
      researchFindings: clampStr(input.researchFindings, 4000),
      relevanceScore: Math.max(0, Math.min(100, Math.round(Number(input.relevanceScore) || 70))),
      contactChannel: clampStr(input.contactChannel, 300),
      status: input.status || 'DISCOVERED',
      sourceUrl: clampStr(input.sourceUrl, 500),
      discoveryDate: clampStr(input.discoveryDate || new Date().toISOString(), 64),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id, deduplicated: false };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `leads/${id}`);
  }
}

export async function updateLeadStatus(leadId: string, status: LeadStatus): Promise<void> {
  try {
    await updateDoc(doc(db, 'leads', leadId), { status, updatedAt: serverTimestamp() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `leads/${leadId}`);
  }
}

export async function deleteLead(leadId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'leads', leadId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `leads/${leadId}`);
  }
}

export async function createOutreachMessage(
  uid: string,
  input: Omit<OutreachMessageDoc, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeDocId('msg');
  try {
    await setDoc(doc(db, 'outreachMessages', id), {
      ownerId: uid,
      businessId: clampStr(input.businessId, 128),
      leadId: input.leadId,
      leadBusinessName: clampStr(input.leadBusinessName, 200),
      campaignId: clampStr(input.campaignId, 128),
      channel: input.channel,
      recipient: clampStr(input.recipient, 300),
      subject: clampStr(input.subject, 240) || 'Introduction from Handshake Scout',
      body: clampStr(input.body, 6000),
      status: input.status,
      followUpDate: clampStr(input.followUpDate, 64),
      replyNotes: clampStr(input.replyNotes, 2000),
      conversationHistory: (input.conversationHistory || []).slice(0, 30),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `outreachMessages/${id}`);
  }
}

export async function updateOutreachMessage(
  messageId: string,
  patch: Partial<
    Pick<
      OutreachMessageDoc,
      'subject' | 'body' | 'recipient' | 'channel' | 'status' | 'followUpDate' | 'replyNotes' | 'conversationHistory'
    >
  >
): Promise<void> {
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.subject !== undefined) clean.subject = clampStr(patch.subject, 240);
    if (patch.body !== undefined) clean.body = clampStr(patch.body, 6000);
    if (patch.recipient !== undefined) clean.recipient = clampStr(patch.recipient, 300);
    if (patch.channel !== undefined) clean.channel = patch.channel;
    if (patch.status !== undefined) clean.status = patch.status;
    if (patch.followUpDate !== undefined) clean.followUpDate = clampStr(patch.followUpDate, 64);
    if (patch.replyNotes !== undefined) clean.replyNotes = clampStr(patch.replyNotes, 2000);
    if (patch.conversationHistory !== undefined) {
      clean.conversationHistory = patch.conversationHistory.slice(0, 30);
    }
    await updateDoc(doc(db, 'outreachMessages', messageId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `outreachMessages/${messageId}`);
  }
}

export async function createCampaign(
  uid: string,
  input: Omit<CampaignDoc, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeDocId('camp');
  try {
    await setDoc(doc(db, 'campaigns', id), {
      ownerId: uid,
      businessId: clampStr(input.businessId, 128),
      title: clampStr(input.title, 180),
      productDescription: clampStr(input.productDescription, 2000),
      targetAudience: clampStr(input.targetAudience, 1000),
      audienceSegment: input.audienceSegment || 'TWO_SIDED',
      geographicMarket: clampStr(input.geographicMarket, 200),
      objective: clampStr(input.objective, 1000),
      strategySummary: clampStr(input.strategySummary, 6000),
      status: input.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `campaigns/${id}`);
  }
}

export async function updateCampaign(
  campaignId: string,
  patch: Partial<Pick<CampaignDoc, 'title' | 'strategySummary' | 'status'>>
): Promise<void> {
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.title !== undefined) clean.title = clampStr(patch.title, 180);
    if (patch.strategySummary !== undefined) clean.strategySummary = clampStr(patch.strategySummary, 6000);
    if (patch.status !== undefined) clean.status = patch.status;
    await updateDoc(doc(db, 'campaigns', campaignId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `campaigns/${campaignId}`);
  }
}

export async function createContentAsset(
  uid: string,
  input: Omit<ContentAssetDoc, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeDocId('asset');
  try {
    await setDoc(doc(db, 'contentAssets', id), {
      ownerId: uid,
      businessId: clampStr(input.businessId, 128),
      title: clampStr(input.title, 200),
      assetType: input.assetType,
      campaignId: clampStr(input.campaignId, 128),
      platform: clampStr(input.platform, 100),
      content: clampStr(input.content, 12000),
      visualSpec: clampStr(input.visualSpec, 4000),
      status: input.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `contentAssets/${id}`);
  }
}

export async function updateContentAssetStatus(
  assetId: string,
  status: ContentAssetDoc['status']
): Promise<void> {
  try {
    await updateDoc(doc(db, 'contentAssets', assetId), { status, updatedAt: serverTimestamp() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `contentAssets/${assetId}`);
  }
}

export async function createBrandAccount(
  uid: string,
  input: Omit<BrandAccountDoc, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeDocId('acct');
  try {
    await setDoc(doc(db, 'brandAccounts', id), {
      ownerId: uid,
      platform: clampStr(input.platform, 120),
      platformUrl: clampStr(input.platformUrl, 500),
      handle: clampStr(input.handle, 120),
      purpose: clampStr(input.purpose, 600),
      status: input.status,
      registrationChecklist: (input.registrationChecklist || []).slice(0, 15).map((s) => clampStr(s, 300)),
      lastActivity: clampStr(input.lastActivity, 500),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `brandAccounts/${id}`);
  }
}

export async function updateBrandAccount(
  accountId: string,
  patch: Partial<Pick<BrandAccountDoc, 'status' | 'handle' | 'lastActivity' | 'registrationChecklist'>>
): Promise<void> {
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.status !== undefined) clean.status = patch.status;
    if (patch.handle !== undefined) clean.handle = clampStr(patch.handle, 120);
    if (patch.lastActivity !== undefined) clean.lastActivity = clampStr(patch.lastActivity, 500);
    if (patch.registrationChecklist !== undefined) {
      clean.registrationChecklist = patch.registrationChecklist.slice(0, 15).map((s) => clampStr(s, 300));
    }
    await updateDoc(doc(db, 'brandAccounts', accountId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `brandAccounts/${accountId}`);
  }
}

export async function upsertAIProvider(
  uid: string,
  input: Omit<AIProviderDoc, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = `${uid}_${input.providerKey}`.replace(/[^a-zA-Z0-9_-]/g, '');
  const ref = doc(db, 'aiProviders', id);
  const cleanPayload: Record<string, unknown> = {
    displayName: clampStr(input.displayName, 120),
    endpointUrl: clampStr(input.endpointUrl, 500),
    selectedModel: clampStr(input.selectedModel, 160),
    costTier: input.costTier,
    status: input.status,
    lastError: clampStr(input.lastError, 1000),
    lastLatencyMs: Math.max(0, Math.min(120000, Number(input.lastLatencyMs) || 0)),
    updatedAt: serverTimestamp(),
  };
  if (input.availableModels !== undefined) {
    cleanPayload.availableModels = input.availableModels
      .slice(0, 40)
      .map((m) => clampStr(m, 160))
      .filter(Boolean);
  }
  if (input.assignedAgents !== undefined) {
    cleanPayload.assignedAgents = input.assignedAgents
      .slice(0, 15)
      .map((a) => clampStr(a, 64))
      .filter(Boolean);
  }
  if (input.lastTestedAt !== undefined) cleanPayload.lastTestedAt = clampStr(input.lastTestedAt, 64);
  if (input.rateLimitInfo !== undefined) cleanPayload.rateLimitInfo = clampStr(input.rateLimitInfo, 500);
  if (input.usageInfo !== undefined) cleanPayload.usageInfo = clampStr(input.usageInfo, 500);
  if (input.circuitState !== undefined) cleanPayload.circuitState = input.circuitState;
  if (input.priority !== undefined) cleanPayload.priority = Math.max(0, Math.min(100, Number(input.priority) || 0));

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, cleanPayload);
    } else {
      await setDoc(ref, {
        ownerId: uid,
        providerKey: input.providerKey,
        ...cleanPayload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `aiProviders/${id}`);
  }
}

export async function updateAgentConfig(
  agentId: string,
  patch: Partial<
    Pick<
      AgentConfigDoc,
      | 'preferredProvider'
      | 'preferredModel'
      | 'fallbackProvider'
      | 'capabilities'
      | 'tools'
      | 'lastStatus'
      | 'lastRunAt'
      | 'lastError'
      | 'enabled'
    >
  >
): Promise<void> {
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.preferredProvider !== undefined) clean.preferredProvider = clampStr(patch.preferredProvider, 64);
    if (patch.preferredModel !== undefined) clean.preferredModel = clampStr(patch.preferredModel, 160);
    if (patch.fallbackProvider !== undefined) clean.fallbackProvider = clampStr(patch.fallbackProvider, 64);
    if (patch.capabilities !== undefined) {
      clean.capabilities = patch.capabilities
        .slice(0, 12)
        .map((c) => clampStr(c, 160))
        .filter(Boolean);
    }
    if (patch.tools !== undefined) {
      clean.tools = patch.tools
        .slice(0, 12)
        .map((t) => clampStr(t, 120))
        .filter(Boolean);
    }
    if (patch.lastStatus !== undefined) clean.lastStatus = clampStr(patch.lastStatus, 64);
    if (patch.lastRunAt !== undefined) clean.lastRunAt = clampStr(patch.lastRunAt, 64);
    if (patch.lastError !== undefined) clean.lastError = clampStr(patch.lastError, 1000);
    if (patch.enabled !== undefined) clean.enabled = Boolean(patch.enabled);
    await updateDoc(doc(db, 'agentConfigs', agentId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `agentConfigs/${agentId}`);
  }
}

export async function createDiscoveredTool(
  uid: string,
  input: Omit<DiscoveredToolDoc, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeDocId('tool');
  try {
    await setDoc(doc(db, 'discoveredTools', id), {
      ownerId: uid,
      name: clampStr(input.name, 140),
      category: clampStr(input.category, 100),
      sourceUrl: clampStr(input.sourceUrl, 500),
      pricingModel: input.pricingModel,
      requiredCredentials: clampStr(input.requiredCredentials, 400),
      compatibilitySummary: clampStr(input.compatibilitySummary, 2000),
      status: input.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `discoveredTools/${id}`);
  }
}

export async function updateDiscoveredToolStatus(
  toolId: string,
  status: DiscoveredToolDoc['status']
): Promise<void> {
  try {
    await updateDoc(doc(db, 'discoveredTools', toolId), { status, updatedAt: serverTimestamp() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `discoveredTools/${toolId}`);
  }
}

export async function createMemoryEntry(
  uid: string,
  input: Omit<MemoryEntryDoc, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeDocId('mem');
  try {
    await setDoc(doc(db, 'memoryEntries', id), {
      ownerId: uid,
      businessId: clampStr(input.businessId, 128),
      category: input.category,
      title: clampStr(input.title, 200),
      content: clampStr(input.content, 8000),
      tags: (input.tags || []).slice(0, 10).map((t) => clampStr(t, 48)).filter(Boolean),
      sourceAgent: clampStr(input.sourceAgent || 'EXECUTIVE', 64),
      sourceUrl: clampStr(input.sourceUrl, 500),
      discoveryDate: clampStr(input.discoveryDate, 64),
      confidence: input.confidence || 'MEDIUM',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `memoryEntries/${id}`);
  }
}

export async function appendExecutionLog(
  uid: string,
  input: Omit<ExecutionLogDoc, 'id' | 'ownerId' | 'createdAt'>
): Promise<void> {
  const id = makeDocId('log');
  try {
    await setDoc(doc(db, 'executionLogs', id), {
      ownerId: uid,
      missionId: clampStr(input.missionId, 128),
      agentRole: clampStr(input.agentRole, 64) || 'EXECUTIVE',
      action: clampStr(input.action, 200),
      outcome: input.outcome,
      detail: clampStr(input.detail, 4000),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `executionLogs/${id}`);
  }
}

export async function upsertIntegrationRecord(
  uid: string,
  input: Omit<IntegrationRecordDoc, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const safeKey = input.integrationKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'integration';
  const id = `${uid}_${safeKey}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const ref = doc(db, 'integrationRegistry', id);
  const cleanMissing = (input.missingVars || [])
    .slice(0, 10)
    .map((v) => clampStr(v, 80))
    .filter(Boolean);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        name: clampStr(input.name, 140) || safeKey,
        category: input.category,
        mandatory: Boolean(input.mandatory),
        configured: Boolean(input.configured),
        validFormat: Boolean(input.validFormat),
        connectivityStatus: input.connectivityStatus,
        freeTierLimit: clampStr(input.freeTierLimit, 500),
        missingVars: cleanMissing,
        recommendedAlternative: clampStr(input.recommendedAlternative, 500),
        errorDetail: clampStr(input.errorDetail, 1000),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        integrationKey: safeKey,
        name: clampStr(input.name, 140) || safeKey,
        category: input.category,
        mandatory: Boolean(input.mandatory),
        configured: Boolean(input.configured),
        validFormat: Boolean(input.validFormat),
        connectivityStatus: input.connectivityStatus,
        freeTierLimit: clampStr(input.freeTierLimit, 500),
        missingVars: cleanMissing,
        recommendedAlternative: clampStr(input.recommendedAlternative, 500),
        errorDetail: clampStr(input.errorDetail, 1000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `integrationRegistry/${id}`);
  }
}

export async function createSelfConfigReport(
  uid: string,
  input: Omit<SelfConfigReportDoc, 'id' | 'ownerId' | 'createdAt'>
): Promise<string> {
  const id = makeDocId('scfg');
  const cleanRecs = (input.recommendations || [])
    .slice(0, 10)
    .map((r) => clampStr(r, 500))
    .filter(Boolean);

  try {
    await setDoc(doc(db, 'selfConfigReports', id), {
      ownerId: uid,
      attempted: clampStr(input.attempted, 300) || 'Self-configuration action',
      whyNeeded: clampStr(input.whyNeeded, 1000) || 'Verify infrastructure readiness',
      toolUsed: clampStr(input.toolUsed, 200) || 'Self-Configuration Engine',
      succeeded: Boolean(input.succeeded),
      incompleteSummary: clampStr(input.incompleteSummary, 4000),
      requiresHumanIntervention: Boolean(input.requiresHumanIntervention),
      recommendations: cleanRecs,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `selfConfigReports/${id}`);
  }
}

export function subscribeAdmins(
  onData: (admins: AdminDoc[]) => void,
  onPermissionDenied?: () => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'admins'),
    (snapshot) => {
      const rows = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AdminDoc, 'id'>),
      }));
      onData(rows);
    },
    (error) => {
      const code = (error as { code?: string })?.code;
      if (code === 'permission-denied') {
        onPermissionDenied?.();
        return;
      }
      handleFirestoreError(error, OperationType.LIST, 'admins');
    }
  );
}

export async function addVerifiedAdmin(
  currentUid: string,
  targetUid: string,
  email: string
): Promise<void> {
  const cleanTargetUid = clampStr(targetUid, 128).replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanEmail = clampStr(email, 200);
  if (!cleanTargetUid || !cleanEmail.includes('@')) {
    throw new Error('A valid target UID and verified email address are required.');
  }
  try {
    await setDoc(doc(db, 'admins', cleanTargetUid), {
      uid: cleanTargetUid,
      email: cleanEmail,
      grantedBy: currentUid,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `admins/${cleanTargetUid}`);
  }
}

export async function removeVerifiedAdmin(targetUid: string): Promise<void> {
  const cleanTargetUid = clampStr(targetUid, 128).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanTargetUid) {
    throw new Error('Target UID is required.');
  }
  try {
    await deleteDoc(doc(db, 'admins', cleanTargetUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `admins/${cleanTargetUid}`);
  }
}

export async function upsertSupportingModelDoc(
  uid: string,
  entry: SupportingModelEntry
): Promise<void> {
  const safeSuffix = entry.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 96) || 'model';
  const docId = `${uid}_${safeSuffix}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const safeProviderKey = entry.providerKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const ref = doc(db, 'supportingModels', docId);
  const cleanCapabilities = (entry.capabilities || [])
    .slice(0, 12)
    .map((c) => clampStr(c, 64))
    .filter(Boolean);

  const mutableFields = {
    displayName: clampStr(entry.displayName, 200) || entry.modelId.slice(0, 200),
    status: entry.status,
    capabilities: cleanCapabilities,
    contextWindow:
      entry.contextWindow === null || entry.contextWindow === undefined
        ? null
        : Math.max(0, Math.min(10_000_000, Math.round(Number(entry.contextWindow) || 0))),
    costTier: entry.costTier,
    supportsJsonSchema: Boolean(entry.supportsJsonSchema),
    reliabilityScore: Math.max(0, Math.min(100, Number(entry.reliabilityScore) || 0)),
    avgLatencyMs: Math.max(0, Math.min(120_000, Math.round(Number(entry.avgLatencyMs) || 0))),
    calls: Math.max(0, Math.round(Number(entry.calls) || 0)),
    failures: Math.max(0, Math.round(Number(entry.failures) || 0)),
    totalTokens: Math.max(0, Math.round(Number(entry.totalTokens) || 0)),
    lastUsedAt: entry.lastUsedAt ? clampStr(entry.lastUsedAt, 64) : null,
    lastVerifiedAt: entry.lastVerifiedAt ? clampStr(entry.lastVerifiedAt, 64) : null,
    deprecatedAt: entry.deprecatedAt ? clampStr(entry.deprecatedAt, 64) : null,
    replacementModelId: entry.replacementModelId ? clampStr(entry.replacementModelId, 200) : null,
    notes: clampStr(entry.notes, 1000),
    updatedAt: serverTimestamp(),
  };

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, mutableFields);
    } else {
      await setDoc(ref, {
        ownerId: uid,
        providerKey: safeProviderKey,
        modelId: clampStr(entry.modelId, 200) || safeSuffix,
        ...mutableFields,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `supportingModels/${docId}`);
  }
}

export async function recordProviderDiscoveryDoc(
  uid: string,
  evt: ProviderDiscoveryEvent
): Promise<string> {
  const cleanId = makeDocId('pdisc');
  const cleanReplacements = (evt.replacements || [])
    .slice(0, 40)
    .map((r) => clampStr(`${r.oldModel} -> ${r.replacementModel}`, 300))
    .filter(Boolean);

  try {
    await setDoc(doc(db, 'providerDiscoveries', cleanId), {
      ownerId: uid,
      source: clampStr(evt.source, 160) || 'openrouter-catalog',
      ...(evt.providerKey ? { providerKey: clampStr(evt.providerKey, 64) } : {}),
      newModels: (evt.newModels || []).slice(0, 40).map((m) => clampStr(m, 200)).filter(Boolean),
      deprecatedModels: (evt.deprecatedModels || []).slice(0, 40).map((m) => clampStr(m, 200)).filter(Boolean),
      replacements: cleanReplacements,
      summary: clampStr(evt.summary, 2000) || 'Provider catalog sync completed.',
      createdAt: serverTimestamp(),
    });
    return cleanId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `providerDiscoveries/${cleanId}`);
  }
}
