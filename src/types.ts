import type { Timestamp } from 'firebase/firestore';

export type NavSection =
  | 'operations-dashboard'
  | 'command-center'
  | 'business-manager'
  | 'ai-workforce'
  | 'browser'
  | 'intelligence'
  | 'lead-database'
  | 'outreach-center'
  | 'campaigns'
  | 'content-studio'
  | 'internet-identity'
  | 'account-manager'
  | 'ai-provider-manager'
  | 'tool-discovery'
  | 'self-config'
  | 'infrastructure'
  | 'memory'
  | 'analytics'
  | 'integrations'
  | 'settings';

export type MissionStatus =
  | 'PENDING'
  | 'PLANNING'
  | 'RUNNING'
  | 'WAITING_FOR_APPROVAL'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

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

export type ProviderKey =
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'huggingface'
  | 'ollama'
  | 'openai_compatible';

export interface MissionTaskStep {
  stepId: string;
  title: string;
  agentRole: AgentRoleKey;
  actionType: string;
  targetQueryOrUrl: string;
  rationale: string;
  requiresApproval: boolean;
  dependsOnStepIds?: string[];
  status: 'PENDING' | 'RUNNING' | 'WAITING_FOR_APPROVAL' | 'COMPLETED' | 'FAILED';
  outputSummary?: string;
}

export interface MissionDoc {
  id: string;
  ownerId: string;
  objective: string;
  status: MissionStatus;
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL';
  businessId?: string;
  planSummary?: string;
  tasks: MissionTaskStep[];
  assignedAgents: string[];
  approvalReason?: string;
  resultSummary?: string;
  errorMessage?: string;
  estimatedCostUsd: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BusinessProfileDoc {
  id: string;
  ownerId: string;
  name: string;
  tagline?: string;
  description: string;
  websiteUrl?: string;
  productsAndServices?: string;
  targetAudience?: string;
  geographicMarkets?: string;
  valueProposition?: string;
  brandIdentity?: string;
  marketingObjectives?: string;
  communicationGuidelines?: string;
  isPrimary: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type LeadStatus =
  | 'DISCOVERED'
  | 'QUALIFIED'
  | 'OUTREACH_PREPARED'
  | 'CONTACTED'
  | 'RESPONDED'
  | 'INTERESTED'
  | 'CONVERTED'
  | 'OPTED_OUT';

export type LeadProspectType = 'WORKER' | 'EMPLOYER' | 'OTHER';

export interface LeadDoc {
  id: string;
  ownerId: string;
  businessId?: string;
  prospectType?: LeadProspectType;
  dedupeKey: string;
  prospectName?: string;
  businessName: string;
  publicProfile?: string;
  website?: string;
  location?: string;
  businessCategory?: string;
  potentialNeeds?: string;
  researchFindings?: string;
  relevanceScore: number;
  contactChannel?: string;
  status: LeadStatus;
  sourceUrl?: string;
  discoveryDate?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface OutreachConversationTurn {
  role: 'SCOUT' | 'PROSPECT';
  timestamp: string;
  channel: string;
  note: string;
}

export interface OutreachMessageDoc {
  id: string;
  ownerId: string;
  businessId?: string;
  leadId: string;
  leadBusinessName?: string;
  campaignId?: string;
  channel: 'EMAIL' | 'SOCIAL' | 'WEB_FORM' | 'MANUAL';
  recipient?: string;
  subject: string;
  body: string;
  status: 'DRAFT' | 'WAITING_APPROVAL' | 'APPROVED' | 'SENT' | 'REPLIED' | 'OPTED_OUT' | 'FAILED';
  followUpDate?: string;
  replyNotes?: string;
  conversationHistory?: OutreachConversationTurn[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CampaignDoc {
  id: string;
  ownerId: string;
  businessId?: string;
  title: string;
  productDescription: string;
  targetAudience: string;
  audienceSegment?: 'WORKERS' | 'EMPLOYERS' | 'TWO_SIDED';
  geographicMarket?: string;
  objective: string;
  strategySummary?: string;
  status: 'DRAFT' | 'PLANNED' | 'WAITING_APPROVAL' | 'ACTIVE' | 'PAUSED' | 'COMPLETED';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ContentAssetDoc {
  id: string;
  ownerId: string;
  businessId?: string;
  title: string;
  assetType:
    | 'SOCIAL_POST'
    | 'AD_COPY'
    | 'VIDEO_SCRIPT'
    | 'GRAPHIC_PROMPT'
    | 'CAMPAIGN_CONCEPT'
    | 'CALENDAR_ITEM';
  campaignId?: string;
  platform?: string;
  content: string;
  visualSpec?: string;
  status: 'DRAFT' | 'APPROVED' | 'PUBLISHED';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BrandAccountDoc {
  id: string;
  ownerId: string;
  platform: string;
  platformUrl?: string;
  handle?: string;
  purpose?: string;
  status: 'PROPOSED' | 'WAITING_APPROVAL' | 'ACTIVE' | 'SUSPENDED' | 'DISCONNECTED';
  registrationChecklist: string[];
  lastActivity?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AIProviderDoc {
  id: string;
  ownerId: string;
  providerKey: ProviderKey;
  displayName: string;
  endpointUrl?: string;
  selectedModel?: string;
  costTier: 'FREE_TIER' | 'LOCAL_FREE' | 'PAYG' | 'UNVERIFIED';
  status: 'OPERATIONAL' | 'MISSING_CREDENTIALS' | 'UNREACHABLE' | 'UNTESTED';
  lastError?: string;
  lastLatencyMs?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AgentConfigDoc {
  id: string;
  ownerId: string;
  roleKey: AgentRoleKey;
  name: string;
  mandate?: string;
  preferredProvider: string;
  preferredModel: string;
  fallbackProvider?: string;
  enabled: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DiscoveredToolDoc {
  id: string;
  ownerId: string;
  name: string;
  category?: string;
  sourceUrl?: string;
  pricingModel: 'OPEN_SOURCE' | 'FREE_TIER' | 'FREEMIUM' | 'PAID';
  requiredCredentials?: string;
  compatibilitySummary?: string;
  status: 'EVALUATED' | 'WAITING_APPROVAL' | 'REGISTERED' | 'REJECTED';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MemoryEntryDoc {
  id: string;
  ownerId: string;
  businessId?: string;
  category: 'RESEARCH' | 'STRATEGY' | 'DECISION' | 'IDENTITY' | 'TOOLING' | 'EXECUTION';
  title: string;
  content: string;
  tags: string[];
  sourceAgent?: string;
  sourceUrl?: string;
  discoveryDate?: string;
  confidence?: 'HIGH' | 'MEDIUM' | 'LOW';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface OrgSettingsDoc {
  id: string;
  ownerId: string;
  orgName: string;
  missionStatement?: string;
  communicationStyle?: string;
  transparencyDisclosure?: string;
  monthlyBudgetUsd: number;
  requireApprovalAccountCreation: boolean;
  requireApprovalOutreach: boolean;
  requireApprovalPaidServices: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ExecutionLogDoc {
  id: string;
  ownerId: string;
  missionId?: string;
  agentRole: string;
  action: string;
  outcome: 'SUCCESS' | 'FAILED' | 'WAITING_APPROVAL' | 'INFO';
  detail?: string;
  createdAt?: Timestamp;
}

export interface BrowserTabSnapshot {
  tabId: string;
  url: string;
  title: string;
  canGoBack: boolean;
  canGoForward: boolean;
  history: string[];
  screenshotDataUrl: string | null;
  extracted: {
    url: string;
    title: string;
    metaDescription: string;
    headings: string[];
    publicEmails: string[];
    socialLinks: string[];
    links: Array<{ text: string; href: string }>;
    textSnippet: string;
    formsCount: number;
    captchaOrWallDetected: boolean;
    wallReason?: string;
  } | null;
  accessibilityNodes: Array<{
    role: string;
    name: string;
    selectorHint: string;
  }>;
  activityLogs: Array<{ timestamp: string; action: string; detail: string }>;
}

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

export interface ChannelInventoryItem {
  key: string;
  name: string;
  configured: boolean;
  requiredEnvVars: string[];
  missingEnvVars: string[];
  description: string;
}

export interface IntegrationRecordDoc {
  id: string;
  ownerId: string;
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
  freeTierLimit?: string;
  missingVars: string[];
  recommendedAlternative?: string;
  errorDetail?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SelfConfigReportDoc {
  id: string;
  ownerId: string;
  attempted: string;
  whyNeeded: string;
  toolUsed: string;
  succeeded: boolean;
  incompleteSummary?: string;
  requiresHumanIntervention: boolean;
  recommendations: string[];
  createdAt?: Timestamp;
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

export interface InfrastructureSnapshot {
  checkedAt: string;
  envAudit: EnvVarAuditItem[];
  providerUsage: ProviderUsageStat[];
  browserHealth: {
    binaryExists: boolean;
    executablePath: string;
    browserConnected: boolean;
    activeContexts: number;
    activeTabs: number;
    executionMode?: 'LOCAL_CHROMIUM' | 'REMOTE_WS';
    remoteConfigured?: boolean;
  };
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
  };
}

export interface StructuredResearchFinding {
  sourceUrl: string;
  discoveryDate: string;
  relevantInfo: string;
  summary: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  confidenceRationale: string;
}

export interface BrowserActivitySummary {
  health: InfrastructureSnapshot['browserHealth'];
  openTabs: Array<{ tabId: string; title: string; url: string }>;
  recentLogs: Array<{ tabId: string; title: string; timestamp: string; action: string; detail: string }>;
}

export interface BackgroundJobArtifactBatch {
  batchId: string;
  stepId: string;
  agentRole: string;
  outputSummary: string;
  createdAt: string;
  artifacts: {
    leads?: Array<{
      prospectType?: LeadProspectType;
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
      discoveryDate?: string;
    }>;
    memoryEntries?: Array<{
      category: MemoryEntryDoc['category'];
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
      assetType: ContentAssetDoc['assetType'];
      platform: string;
      content: string;
      visualSpec: string;
    }>;
    discoveredTools?: Array<{
      name: string;
      category: string;
      sourceUrl: string;
      pricingModel: DiscoveredToolDoc['pricingModel'];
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
      channel: OutreachMessageDoc['channel'];
      recipient: string;
      subject: string;
      body: string;
    }>;
    campaigns?: Array<{
      title: string;
      productDescription: string;
      targetAudience: string;
      audienceSegment?: 'WORKERS' | 'EMPLOYERS' | 'TWO_SIDED';
      geographicMarket: string;
      objective: string;
      strategySummary: string;
    }>;
  };
}

export interface BackgroundMissionJob {
  jobId: string;
  missionId: string;
  businessId: string;
  objective: string;
  priority: MissionDoc['priority'];
  executionMode: 'PARALLEL' | 'SEQUENTIAL';
  status: 'QUEUED' | 'RUNNING' | 'WAITING_FOR_APPROVAL' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  tasks: MissionTaskStep[];
  approvalReason: string;
  errorMessage: string;
  retriesByStep: Record<string, number>;
  pendingArtifactBatches: BackgroundJobArtifactBatch[];
  createdAt: string;
  updatedAt: string;
}
