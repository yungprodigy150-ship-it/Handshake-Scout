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
  promptTokens?: number;
  completionTokens?: number;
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

export type ProviderStatus =
  | 'UNCONFIGURED'
  | 'CONFIGURED'
  | 'UNTESTED'
  | 'HEALTHY'
  | 'DEGRADED'
  | 'RATE_LIMITED'
  | 'QUOTA_EXHAUSTED'
  | 'AUTH_FAILED'
  | 'UNAVAILABLE'
  | 'OPERATIONAL'
  | 'MISSING_CREDENTIALS'
  | 'UNREACHABLE';

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export type BrowserRuntimeStatus =
  | 'READY'
  | 'RUNNING'
  | 'CONNECTED_REMOTE'
  | 'UNAVAILABLE'
  | 'ERROR';

export interface ProviderSwitchEvent {
  fromProvider: ProviderKey;
  toProvider: ProviderKey | 'NONE';
  reason: string;
  status: ProviderStatus;
  timestamp: string;
}

export interface JobExecutionCheckpoint {
  timestamp: string;
  event:
    | 'ENQUEUED'
    | 'CLAIMED'
    | 'STEP_STARTED'
    | 'STEP_COMPLETED'
    | 'STEP_FAILED'
    | 'RETRY_SCHEDULED'
    | 'PROVIDER_SWITCH'
    | 'WAITING_APPROVAL'
    | 'APPROVED_RESUMED'
    | 'CANCELLED'
    | 'RECOVERED'
    | 'COMPLETED';
  detail: string;
  stepId?: string;
  provider?: string;
}

export interface AdminDoc {
  id: string;
  uid: string;
  email: string;
  grantedBy: string;
  createdAt?: Timestamp;
}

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
  selectedProvider?: ProviderKey;
  selectedModel?: string;
  providerFailures?: Array<{
    providerKey: ProviderKey | 'unknown';
    model: string;
    status: string;
    error: string;
    timestamp: string;
  }>;
  recoveryAttempts?: number;
  retryHistory?: string[];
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
  executionHistory?: string[];
  providerSwitches?: string[];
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
  status: ProviderStatus;
  availableModels?: string[];
  assignedAgents?: string[];
  lastTestedAt?: string;
  rateLimitInfo?: string;
  usageInfo?: string;
  circuitState?: CircuitState;
  priority?: number;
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
  capabilities?: string[];
  tools?: string[];
  lastStatus?: string;
  lastRunAt?: string;
  lastError?: string;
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
  officialEmail?: string;
  websiteUrl?: string;
  socialAccounts?: string[];
  contactInfo?: string;
  missionStatement?: string;
  communicationStyle?: string;
  transparencyDisclosure?: string;
  providerPriorities?: ProviderKey[];
  allowAutoFailover?: boolean;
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
  status?: ProviderStatus;
  circuitState?: CircuitState;
  rateLimitInfo?: string | null;
  usageInfo?: string | null;
  notes: string;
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
  lastStatus: ProviderStatus;
  circuitState?: CircuitState;
  rateLimitInfo?: string | null;
  usageInfo?: string | null;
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
    browserStatus?: BrowserRuntimeStatus;
    currentOperation?: string;
    lastError?: string | null;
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
    supportingModelsCount?: number;
    verifiedFreeModelsCount?: number;
    deprecatedModelsCount?: number;
    lastDiscoveryAt?: string | null;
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
  providerPriorities?: ProviderKey[];
  allowAutoFailover?: boolean;
  monthlyBudgetUsd?: number;
  checkpointVersion?: number;
  executionHistory?: JobExecutionCheckpoint[];
  providerSwitches?: ProviderSwitchEvent[];
  workerLockId?: string | null;
  lockExpiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
}
