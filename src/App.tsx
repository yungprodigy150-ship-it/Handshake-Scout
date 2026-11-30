import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Activity,
  BarChart3,
  Bot,
  Brain,
  Briefcase,
  Compass,
  Cpu,
  Database,
  FileText,
  Globe,
  KeyRound,
  LayoutGrid,
  Mail,
  Megaphone,
  Menu,
  Plug,
  Server,
  Settings,
  SlidersHorizontal,
  Terminal,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { BrowserWorkspaceView } from './components/BrowserWorkspaceView';
import { CampaignsView, ContentStudioView } from './components/CampaignsAndContentViews';
import { CommandCenterView } from './components/CommandCenterView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AccountManagerView, InternetIdentityView } from './components/IdentityAndAccountsViews';
import { AnalyticsView, MemoryView, SettingsView } from './components/KnowledgeGovernanceViews';
import { LeadDatabaseView, OutreachCenterView } from './components/LeadsAndOutreachViews';
import {
  BusinessProfileManagerView,
  OperationsDashboardView,
} from './components/OperationsAndBusinessViews';
import {
  AIProviderManagerView,
  IntegrationsView,
  ToolDiscoveryView,
} from './components/ProvidersToolsIntegrationsViews';
import {
  InfrastructureDashboardView,
  SelfConfigEngineView,
} from './components/SelfConfigAndInfraViews';
import { IntelligenceView, WorkforceView } from './components/WorkforceAndIntelViews';
import { apiFetch, auth, testFirestoreConnection } from './lib/firebase';
import {
  appendExecutionLog,
  bootstrapOrganization,
  createBrandAccount,
  createCampaign,
  createContentAsset,
  createDiscoveredTool,
  createMemoryEntry,
  createOutreachMessage,
  recordProviderDiscoveryDoc,
  subscribeOrgSettings,
  subscribeOwnerCollection,
  updateMission,
  upsertLeadWithDedupe,
  upsertSupportingModelDoc,
} from './lib/firestoreStore';
import type {
  AgentConfigDoc,
  AIProviderDoc,
  BackgroundJobArtifactBatch,
  BackgroundMissionJob,
  BrandAccountDoc,
  BusinessProfileDoc,
  CampaignDoc,
  ChannelInventoryItem,
  ContentAssetDoc,
  DiscoveredToolDoc,
  ExecutionLogDoc,
  InfrastructureSnapshot,
  IntegrationRecordDoc,
  LeadDoc,
  MemoryEntryDoc,
  MissionDoc,
  NavSection,
  OrgSettingsDoc,
  OutreachMessageDoc,
  ProviderDiscoveryEvent,
  ProviderInventoryItem,
  SelfConfigReportDoc,
  SupportingModelEntry,
} from './types';

interface NavGroup {
  label: string;
  items: Array<{ id: NavSection; title: string; icon: typeof Terminal }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Operations',
    items: [
      { id: 'operations-dashboard', title: 'Operations Dashboard', icon: Activity },
      { id: 'command-center', title: 'Command Center', icon: Terminal },
      { id: 'ai-workforce', title: 'AI Workforce', icon: Bot },
      { id: 'browser', title: 'Browser', icon: Globe },
      { id: 'intelligence', title: 'Intelligence', icon: Compass },
    ],
  },
  {
    label: 'Growth & Engagement',
    items: [
      { id: 'lead-database', title: 'Lead Database', icon: Database },
      { id: 'outreach-center', title: 'Outreach Center', icon: Mail },
      { id: 'campaigns', title: 'Campaigns', icon: Megaphone },
      { id: 'content-studio', title: 'Content Studio', icon: FileText },
    ],
  },
  {
    label: 'Organization & Systems',
    items: [
      { id: 'business-manager', title: 'Business Profiles', icon: Briefcase },
      { id: 'internet-identity', title: 'Internet Identity', icon: UserCheck },
      { id: 'account-manager', title: 'Account Manager', icon: KeyRound },
      { id: 'self-config', title: 'Self-Configuration', icon: SlidersHorizontal },
      { id: 'infrastructure', title: 'Infrastructure', icon: Server },
      { id: 'ai-provider-manager', title: 'AI Provider Manager', icon: Cpu },
      { id: 'tool-discovery', title: 'Tool Discovery', icon: Wrench },
    ],
  },
  {
    label: 'Knowledge & Governance',
    items: [
      { id: 'memory', title: 'Memory', icon: Brain },
      { id: 'analytics', title: 'Analytics', icon: BarChart3 },
      { id: 'integrations', title: 'Integrations', icon: Plug },
      { id: 'settings', title: 'Settings', icon: Settings },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

function ScoutWorkspace() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [activeSection, setActiveSection] = useState<NavSection>('operations-dashboard');
  const [activeBusinessId, setActiveBusinessId] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);

  // Persistent Firestore Collections
  const [orgSettings, setOrgSettings] = useState<OrgSettingsDoc | null>(null);
  const [missions, setMissions] = useState<MissionDoc[]>([]);
  const [businesses, setBusinesses] = useState<BusinessProfileDoc[]>([]);
  const [leads, setLeads] = useState<LeadDoc[]>([]);
  const [outreachMessages, setOutreachMessages] = useState<OutreachMessageDoc[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignDoc[]>([]);
  const [contentAssets, setContentAssets] = useState<ContentAssetDoc[]>([]);
  const [brandAccounts, setBrandAccounts] = useState<BrandAccountDoc[]>([]);
  const [aiProviders, setAiProviders] = useState<AIProviderDoc[]>([]);
  const [agentConfigs, setAgentConfigs] = useState<AgentConfigDoc[]>([]);
  const [discoveredTools, setDiscoveredTools] = useState<DiscoveredToolDoc[]>([]);
  const [memories, setMemories] = useState<MemoryEntryDoc[]>([]);
  const [executionLogs, setExecutionLogs] = useState<ExecutionLogDoc[]>([]);
  const [integrationRecords, setIntegrationRecords] = useState<IntegrationRecordDoc[]>([]);
  const [selfConfigReports, setSelfConfigReports] = useState<SelfConfigReportDoc[]>([]);

  // Live server env, infrastructure & background queue snapshots
  const [infraSnapshot, setInfraSnapshot] = useState<InfrastructureSnapshot | null>(null);
  const [providerInventory, setProviderInventory] = useState<ProviderInventoryItem[]>([]);
  const [channelInventory, setChannelInventory] = useState<ChannelInventoryItem[]>([]);
  const [supportingModels, setSupportingModels] = useState<SupportingModelEntry[]>([]);
  const [providerDiscoveries, setProviderDiscoveries] = useState<ProviderDiscoveryEvent[]>([]);
  const [lastDiscoveryAt, setLastDiscoveryAt] = useState<string | null>(null);
  const [backgroundJobs, setBackgroundJobs] = useState<BackgroundMissionJob[]>([]);

  // Refs for race-free background job synchronization across route switches
  const leadsRef = useRef<LeadDoc[]>([]);
  const orgSettingsRef = useRef<OrgSettingsDoc | null>(null);
  const processedBatchIdsRef = useRef<Set<string>>(new Set());
  const syncedMissionStateRef = useRef<Map<string, string>>(new Map());
  const jobSyncInFlightRef = useRef(false);

  useEffect(() => {
    leadsRef.current = leads;
  }, [leads]);

  useEffect(() => {
    orgSettingsRef.current = orgSettings;
  }, [orgSettings]);

  const activeBusiness = useMemo(() => {
    if (activeBusinessId) {
      const matched = businesses.find((b) => b.id === activeBusinessId);
      if (matched) return matched;
    }
    return businesses.find((b) => b.isPrimary) || businesses[0] || null;
  }, [businesses, activeBusinessId]);

  useEffect(() => {
    if (!activeBusinessId && businesses.length > 0) {
      const primary = businesses.find((b) => b.isPrimary) || businesses[0];
      if (primary) setActiveBusinessId(primary.id);
    }
  }, [businesses, activeBusinessId]);

  const scopeFilter = useCallback(
    <T extends { businessId?: string }>(items: T[]): T[] => {
      if (!activeBusiness) return items;
      return items.filter(
        (item) => item.businessId === activeBusiness.id || (activeBusiness.isPrimary && !item.businessId)
      );
    },
    [activeBusiness]
  );

  const scopedMissions = useMemo(() => scopeFilter(missions), [missions, scopeFilter]);
  const scopedLeads = useMemo(() => scopeFilter(leads), [leads, scopeFilter]);
  const scopedOutreach = useMemo(() => scopeFilter(outreachMessages), [outreachMessages, scopeFilter]);
  const scopedCampaigns = useMemo(() => scopeFilter(campaigns), [campaigns, scopeFilter]);
  const scopedContent = useMemo(() => scopeFilter(contentAssets), [contentAssets, scopeFilter]);
  const scopedMemories = useMemo(() => scopeFilter(memories), [memories, scopeFilter]);

  const refreshServerInventory = useCallback(async () => {
    const [infraRes, modelsRes] = await Promise.allSettled([
      apiFetch<{
        snapshot: InfrastructureSnapshot;
        providers: ProviderInventoryItem[];
        integrations: { channels: ChannelInventoryItem[] };
      }>('/api/infra/status'),
      apiFetch<{
        lastDiscoveryAt: string | null;
        models: SupportingModelEntry[];
        discoveries: ProviderDiscoveryEvent[];
      }>('/api/providers/models'),
    ]);

    if (infraRes.status === 'fulfilled') {
      setInfraSnapshot(infraRes.value.snapshot);
      setProviderInventory(infraRes.value.providers);
      setChannelInventory(infraRes.value.integrations.channels);
    }
    if (modelsRes.status === 'fulfilled') {
      setSupportingModels(modelsRes.value.models || []);
      setProviderDiscoveries(modelsRes.value.discoveries || []);
      setLastDiscoveryAt(modelsRes.value.lastDiscoveryAt ?? null);
    }
  }, []);

  const handleRefreshDiscovery = useCallback(
    async (verifyDocsWithBrowser = false) => {
      const res = await apiFetch<{
        event: ProviderDiscoveryEvent;
        snapshot: {
          lastDiscoveryAt: string | null;
          models: SupportingModelEntry[];
          discoveries: ProviderDiscoveryEvent[];
        };
      }>('/api/providers/discover-refresh', {
        method: 'POST',
        body: JSON.stringify({ verifyDocsWithBrowser }),
      });

      if (res.snapshot) {
        setSupportingModels(res.snapshot.models || []);
        setProviderDiscoveries(res.snapshot.discoveries || []);
        setLastDiscoveryAt(res.snapshot.lastDiscoveryAt ?? null);
      }

      if (user && user.emailVerified && res.event) {
        await recordProviderDiscoveryDoc(user.uid, res.event).catch(() => undefined);
        const topModels = (res.snapshot?.models || []).slice(0, 25);
        await Promise.allSettled(topModels.map((m) => upsertSupportingModelDoc(user.uid, m)));
        await appendExecutionLog(user.uid, {
          agentRole: 'AI_SYSTEMS',
          action: 'MODEL_CATALOG_SYNCED',
          outcome: 'SUCCESS',
          detail: res.event.summary,
        }).catch(() => undefined);
      }

      await refreshServerInventory();
      return res;
    },
    [user, refreshServerInventory]
  );

  const persistBatchArtifacts = useCallback(
    async (uid: string, job: BackgroundMissionJob, batch: BackgroundJobArtifactBatch) => {
      const bizId = job.businessId || '';
      const workingLeads = [...leadsRef.current];
      const artifacts = batch.artifacts || {};
      const notes: string[] = [];

      if (artifacts.leads?.length) {
        let created = 0;
        let deduped = 0;
        for (const l of artifacts.leads) {
          const res = await upsertLeadWithDedupe(uid, workingLeads, {
            ...l,
            businessId: bizId,
            status: 'QUALIFIED',
          });
          if (res.deduplicated) deduped += 1;
          else created += 1;
        }
        notes.push(`Saved ${created} lead(s), updated ${deduped}.`);
      }

      if (artifacts.memoryEntries?.length) {
        for (const m of artifacts.memoryEntries) {
          await createMemoryEntry(uid, { ...m, businessId: bizId });
        }
        notes.push(`Recorded ${artifacts.memoryEntries.length} memory entry(ies).`);
      }

      if (artifacts.contentAssets?.length) {
        for (const c of artifacts.contentAssets) {
          await createContentAsset(uid, { ...c, businessId: bizId, status: 'DRAFT' });
        }
        notes.push(`Saved ${artifacts.contentAssets.length} content asset(s).`);
      }

      if (artifacts.discoveredTools?.length) {
        for (const t of artifacts.discoveredTools) {
          await createDiscoveredTool(uid, {
            ...t,
            status: t.pricingModel === 'PAID' ? 'WAITING_APPROVAL' : 'EVALUATED',
          });
        }
        notes.push(`Logged ${artifacts.discoveredTools.length} tool candidate(s).`);
      }

      if (artifacts.proposedAccounts?.length) {
        for (const acct of artifacts.proposedAccounts) {
          await createBrandAccount(uid, {
            ...acct,
            status: 'WAITING_APPROVAL',
            lastActivity: 'Proposed by Autonomy Engine',
          });
        }
        notes.push(`Added ${artifacts.proposedAccounts.length} account proposal(s).`);
      }

      if (artifacts.campaigns?.length) {
        for (const camp of artifacts.campaigns) {
          await createCampaign(uid, { ...camp, businessId: bizId, status: 'PLANNED' });
        }
        notes.push(`Created ${artifacts.campaigns.length} campaign plan(s).`);
      }

      if (artifacts.outreachDrafts?.length) {
        const reqApproval = orgSettingsRef.current?.requireApprovalOutreach !== false;
        for (const d of artifacts.outreachDrafts) {
          const leadMatch = await upsertLeadWithDedupe(uid, workingLeads, {
            businessId: bizId,
            businessName: d.leadBusinessName,
            contactChannel: d.recipient || d.channel,
            status: 'OUTREACH_PREPARED',
            relevanceScore: 75,
          });
          await createOutreachMessage(uid, {
            businessId: bizId,
            leadId: leadMatch.id,
            leadBusinessName: d.leadBusinessName,
            channel: d.channel,
            recipient: d.recipient,
            subject: d.subject,
            body: d.body,
            status: reqApproval ? 'WAITING_APPROVAL' : 'DRAFT',
            conversationHistory: [
              {
                role: 'SCOUT',
                timestamp: new Date().toISOString(),
                channel: d.channel,
                note: `Autonomy step drafted "${d.subject}"`,
              },
            ],
          });
        }
        notes.push(`Prepared ${artifacts.outreachDrafts.length} outreach draft(s).`);
      }

      await appendExecutionLog(uid, {
        missionId: job.missionId,
        agentRole: batch.agentRole,
        action: 'STEP_COMPLETED',
        outcome: 'SUCCESS',
        detail: `${batch.outputSummary}${notes.length ? ` (${notes.join(' ')})` : ''}`.slice(0, 3800),
      });
    },
    []
  );

  const syncBackgroundJobs = useCallback(async () => {
    if (!user || !user.emailVerified || jobSyncInFlightRef.current) return;
    jobSyncInFlightRef.current = true;
    try {
      const data = await apiFetch<{ jobs: BackgroundMissionJob[] }>('/api/autonomy/jobs');
      const serverJobs = data.jobs || [];
      setBackgroundJobs(serverJobs);

      for (const job of serverJobs) {
        const newBatches = (job.pendingArtifactBatches || []).filter(
          (b) => !processedBatchIdsRef.current.has(b.batchId)
        );
        if (newBatches.length > 0) {
          const ackIds: string[] = [];
          for (const batch of newBatches) {
            processedBatchIdsRef.current.add(batch.batchId);
            await persistBatchArtifacts(user.uid, job, batch);
            ackIds.push(batch.batchId);
          }
          await apiFetch(`/api/autonomy/jobs/${encodeURIComponent(job.jobId)}/ack`, {
            method: 'POST',
            body: JSON.stringify({ batchIds: ackIds }),
          }).catch(() => undefined);
        }

        const mappedStatus = job.status === 'QUEUED' ? 'PENDING' : job.status;
        const executionHistoryStrings = (job.executionHistory || [])
          .slice(-40)
          .map((h) => `[${h.timestamp}] ${h.event}${h.provider ? ` (${h.provider})` : ''}: ${h.detail}`.slice(0, 400));
        const providerSwitchStrings = (job.providerSwitches || [])
          .slice(-20)
          .map((s) => `[${s.timestamp}] ${s.fromProvider} -> ${s.toProvider} [${s.status}]: ${s.reason}`.slice(0, 300));

        const digest = `${mappedStatus}|${job.updatedAt}|${job.tasks.map((t) => `${t.stepId}:${t.status}`).join(',')}|${executionHistoryStrings.length}|${providerSwitchStrings.length}`;
        if (syncedMissionStateRef.current.get(job.missionId) !== digest) {
          syncedMissionStateRef.current.set(job.missionId, digest);
          const resultSummary =
            job.status === 'COMPLETED'
              ? job.tasks
                  .map((t, idx) => `${idx + 1}. [${t.agentRole}] ${t.title}: ${t.outputSummary || 'Done'}`)
                  .join('\n\n')
                  .slice(0, 7500)
              : undefined;

          await updateMission(job.missionId, {
            status: mappedStatus,
            tasks: job.tasks,
            approvalReason: job.approvalReason || '',
            errorMessage: job.errorMessage || '',
            executionHistory: executionHistoryStrings,
            providerSwitches: providerSwitchStrings,
            ...(resultSummary ? { resultSummary } : {}),
          }).catch(() => undefined);
        }
      }
    } catch {
      // Non-blocking poll error
    } finally {
      jobSyncInFlightRef.current = false;
    }
  }, [user, persistBatchArtifacts]);

  useEffect(() => {
    void testFirestoreConnection().then((res) => {
      if (!res.connected && res.message) {
        setBootError(res.message);
      }
    });

    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user || !user.emailVerified) return;
    const uid = user.uid;

    void bootstrapOrganization(uid);
    void refreshServerInventory();
    void syncBackgroundJobs();

    const unsubs = [
      subscribeOrgSettings(uid, setOrgSettings),
      subscribeOwnerCollection<MissionDoc>('missions', uid, setMissions),
      subscribeOwnerCollection<BusinessProfileDoc>('businesses', uid, setBusinesses),
      subscribeOwnerCollection<LeadDoc>('leads', uid, setLeads),
      subscribeOwnerCollection<OutreachMessageDoc>('outreachMessages', uid, setOutreachMessages),
      subscribeOwnerCollection<CampaignDoc>('campaigns', uid, setCampaigns),
      subscribeOwnerCollection<ContentAssetDoc>('contentAssets', uid, setContentAssets),
      subscribeOwnerCollection<BrandAccountDoc>('brandAccounts', uid, setBrandAccounts),
      subscribeOwnerCollection<AIProviderDoc>('aiProviders', uid, setAiProviders),
      subscribeOwnerCollection<AgentConfigDoc>('agentConfigs', uid, setAgentConfigs),
      subscribeOwnerCollection<DiscoveredToolDoc>('discoveredTools', uid, setDiscoveredTools),
      subscribeOwnerCollection<MemoryEntryDoc>('memoryEntries', uid, setMemories),
      subscribeOwnerCollection<ExecutionLogDoc>('executionLogs', uid, setExecutionLogs),
      subscribeOwnerCollection<IntegrationRecordDoc>('integrationRegistry', uid, setIntegrationRecords),
      subscribeOwnerCollection<SelfConfigReportDoc>('selfConfigReports', uid, setSelfConfigReports),
    ];

    return () => {
      for (const u of unsubs) u();
    };
  }, [user, refreshServerInventory, syncBackgroundJobs]);

  const hasActiveBgJobs = backgroundJobs.some((j) => ['QUEUED', 'RUNNING'].includes(j.status));
  useEffect(() => {
    if (!user || !user.emailVerified) return;
    const intervalMs = hasActiveBgJobs ? 1500 : 8000;
    const timer = setInterval(() => {
      void syncBackgroundJobs();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [user, hasActiveBgJobs, syncBackgroundJobs]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#090B10] flex items-center justify-center text-sm text-slate-400">
        Initializing Handshake Scout...
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  if (!user.emailVerified) {
    return (
      <div className="min-h-screen bg-[#090B10] flex items-center justify-center p-6">
        <div className="max-w-md bg-[#11151E] border border-slate-800 rounded-2xl p-6 space-y-3 text-center">
          <h2 className="text-lg font-semibold text-white">Verified Email Required</h2>
          <p className="text-xs text-slate-400">
            Please sign in with a verified Google account to access Handshake Scout operations.
          </p>
        </div>
      </div>
    );
  }

  const activeNavMeta = ALL_NAV_ITEMS.find((i) => i.id === activeSection) || ALL_NAV_ITEMS[0];

  const handleSelectSection = (sec: NavSection) => {
    setActiveSection(sec);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-[#090B10] text-slate-100 flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0D1017] border-r border-slate-800/80 z-30">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-800/80 shrink-0">
          <div className="w-8 h-8 rounded-lg overflow-hidden border border-slate-700/80 shrink-0">
            <img
              src="/src/assets/images/scout_emblem_1795769470422.jpg"
              alt="Handshake Scout"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <span className="font-display font-semibold text-base text-white whitespace-nowrap truncate">
            {orgSettings?.orgName || 'Handshake Scout'}
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              <div className="px-3 text-[11px] font-medium text-slate-500">{group.label}</div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectSection(item.id)}
                    className={`w-full min-h-[38px] px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-600/15 text-blue-300 border border-blue-500/30'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-[#141923] border border-transparent'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-400' : 'text-slate-500'}`} />
                    <span className="truncate">{item.title}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-slate-800/80 text-xs text-slate-400 truncate">
          {user.email}
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Mobile Top App Bar (compact 52px) */}
        <header className="lg:hidden sticky top-0 z-30 h-[52px] px-4 bg-[#0D1017]/95 backdrop-blur-md border-b border-slate-800/80 flex items-center justify-between gap-2">
          <button
            type="button"
            aria-label="Open sections menu"
            onClick={() => setMobileMenuOpen(true)}
            className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center text-slate-300 cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          <span className="text-sm font-semibold text-white truncate">{activeNavMeta.title}</span>
          <select
            aria-label="Active business workspace"
            value={activeBusiness?.id || ''}
            onChange={(e) => setActiveBusinessId(e.target.value)}
            className="max-w-[115px] px-2 py-1 rounded-lg bg-[#11151E] border border-slate-800 text-[11px] text-blue-300 truncate"
          >
            {businesses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </header>

        {/* Desktop Breadcrumb & Active Business Top Bar */}
        <header className="hidden lg:flex h-16 px-8 border-b border-slate-800/80 items-center justify-between gap-6 bg-[#090B10]/90 sticky top-0 z-20 backdrop-blur-md">
          <div className="flex items-center gap-4 min-w-0">
            <div className="text-sm font-medium text-slate-300 whitespace-nowrap truncate">
              Handshake Scout <span className="text-slate-600 mx-2">/</span>{' '}
              <span className="text-white">{activeNavMeta.title}</span>
            </div>
            {businesses.length > 0 && (
              <select
                aria-label="Active business workspace"
                value={activeBusiness?.id || ''}
                onChange={(e) => setActiveBusinessId(e.target.value)}
                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#11151E] border border-slate-800 text-xs text-blue-300 focus:outline-none focus:border-blue-500"
              >
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    Workspace: {b.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="flex items-center gap-5 text-xs text-slate-400 font-mono whitespace-nowrap">
            {hasActiveBgJobs && <span className="text-blue-400">Queue Active</span>}
            <span className="tabular-nums">Budget Cap: ${orgSettings?.monthlyBudgetUsd ?? 0}/mo</span>
            <span className="tabular-nums">Leads: {scopedLeads.length}</span>
            <span className="tabular-nums">Missions: {scopedMissions.length}</span>
          </div>
          <button
            type="button"
            onClick={() => handleSelectSection('command-center')}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            New Directive
          </button>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10 max-w-7xl w-full mx-auto">
          {bootError && (
            <div className="mb-6 p-3.5 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs text-rose-200">
              {bootError}
            </div>
          )}

          {activeSection === 'operations-dashboard' && (
            <OperationsDashboardView
              activeBusiness={activeBusiness}
              businesses={businesses}
              missions={scopedMissions}
              backgroundJobs={backgroundJobs}
              campaigns={scopedCampaigns}
              agents={agentConfigs}
              leads={scopedLeads}
              outreachMessages={scopedOutreach}
              memories={scopedMemories}
              accounts={brandAccounts}
              tools={discoveredTools}
              logs={executionLogs}
              infraSnapshot={infraSnapshot}
              savedProviders={aiProviders}
              orgSettings={orgSettings}
              onNavigate={handleSelectSection}
            />
          )}
          {activeSection === 'command-center' && (
            <CommandCenterView
              uid={user.uid}
              missions={scopedMissions}
              backgroundJobs={backgroundJobs}
              activeBusiness={activeBusiness}
              businesses={businesses}
              memories={scopedMemories}
              leads={scopedLeads}
              agents={agentConfigs}
              orgSettings={orgSettings}
              onNavigate={handleSelectSection}
              onRefreshJobs={syncBackgroundJobs}
            />
          )}
          {activeSection === 'business-manager' && (
            <BusinessProfileManagerView
              uid={user.uid}
              businesses={businesses}
              activeBusinessId={activeBusiness?.id || ''}
              onSelectBusiness={setActiveBusinessId}
              leads={leads}
              campaigns={campaigns}
              outreachMessages={outreachMessages}
              contentAssets={contentAssets}
              memories={memories}
            />
          )}
          {activeSection === 'ai-workforce' && (
            <WorkforceView
              uid={user.uid}
              agents={agentConfigs}
              providerInventory={providerInventory}
              providers={aiProviders}
              supportingModels={supportingModels}
              activeBusiness={activeBusiness}
              businesses={businesses}
              orgSettings={orgSettings}
            />
          )}
          {activeSection === 'browser' && (
            <BrowserWorkspaceView uid={user.uid} leads={scopedLeads} activeBusiness={activeBusiness} />
          )}
          {activeSection === 'intelligence' && (
            <IntelligenceView
              uid={user.uid}
              activeBusiness={activeBusiness}
              businesses={businesses}
              orgSettings={orgSettings}
              onNavigate={handleSelectSection}
            />
          )}
          {activeSection === 'lead-database' && (
            <LeadDatabaseView
              uid={user.uid}
              leads={scopedLeads}
              activeBusiness={activeBusiness}
              businesses={businesses}
              orgSettings={orgSettings}
              onNavigate={handleSelectSection}
            />
          )}
          {activeSection === 'outreach-center' && (
            <OutreachCenterView
              uid={user.uid}
              messages={scopedOutreach}
              leads={scopedLeads}
              activeBusiness={activeBusiness}
            />
          )}
          {activeSection === 'campaigns' && (
            <CampaignsView
              uid={user.uid}
              campaigns={scopedCampaigns}
              activeBusiness={activeBusiness}
              businesses={businesses}
            />
          )}
          {activeSection === 'content-studio' && (
            <ContentStudioView
              uid={user.uid}
              assets={scopedContent}
              activeBusiness={activeBusiness}
              businesses={businesses}
              orgSettings={orgSettings}
            />
          )}
          {activeSection === 'internet-identity' && (
            <InternetIdentityView
              uid={user.uid}
              orgSettings={orgSettings}
              businesses={businesses}
              onNavigate={handleSelectSection}
            />
          )}
          {activeSection === 'account-manager' && (
            <AccountManagerView
              uid={user.uid}
              accounts={brandAccounts}
              activeBusiness={activeBusiness}
              businesses={businesses}
              orgSettings={orgSettings}
              onNavigate={handleSelectSection}
            />
          )}
          {activeSection === 'self-config' && (
            <SelfConfigEngineView
              uid={user.uid}
              snapshot={infraSnapshot}
              integrations={integrationRecords}
              reports={selfConfigReports}
              tools={discoveredTools}
              accounts={brandAccounts}
              savedProviders={aiProviders}
              providers={providerInventory}
              missions={scopedMissions}
              leadsCount={scopedLeads.length}
              orgSettings={orgSettings}
              onRefreshInfra={refreshServerInventory}
              onNavigate={handleSelectSection}
            />
          )}
          {activeSection === 'infrastructure' && (
            <InfrastructureDashboardView
              snapshot={infraSnapshot}
              providers={providerInventory}
              savedProviders={aiProviders}
              supportingModels={supportingModels}
              integrations={integrationRecords}
              tools={discoveredTools}
              accounts={brandAccounts}
              orgSettings={orgSettings}
              onRefreshInfra={refreshServerInventory}
              onNavigate={handleSelectSection}
            />
          )}
          {activeSection === 'ai-provider-manager' && (
            <AIProviderManagerView
              uid={user.uid}
              inventory={providerInventory}
              savedProviders={aiProviders}
              providerUsage={infraSnapshot?.providerUsage || []}
              supportingModels={supportingModels}
              providerDiscoveries={providerDiscoveries}
              lastDiscoveryAt={lastDiscoveryAt}
              orgSettings={orgSettings}
              agents={agentConfigs}
              onRefreshInventory={refreshServerInventory}
              onRunDiscoveryRefresh={handleRefreshDiscovery}
              onOpenBrowserUrl={async (url) => {
                await apiFetch('/api/browser/tabs', {
                  method: 'POST',
                  body: JSON.stringify({ url }),
                });
                handleSelectSection('browser');
              }}
            />
          )}
          {activeSection === 'tool-discovery' && (
            <ToolDiscoveryView uid={user.uid} tools={discoveredTools} orgSettings={orgSettings} />
          )}
          {activeSection === 'memory' && (
            <MemoryView uid={user.uid} memories={scopedMemories} activeBusiness={activeBusiness} />
          )}
          {activeSection === 'analytics' && (
            <AnalyticsView
              activeBusiness={activeBusiness}
              missions={scopedMissions}
              leads={scopedLeads}
              messages={scopedOutreach}
              campaigns={scopedCampaigns}
              assets={scopedContent}
              accounts={brandAccounts}
              tools={discoveredTools}
              logs={executionLogs}
            />
          )}
          {activeSection === 'integrations' && (
            <IntegrationsView
              providers={providerInventory}
              channels={channelInventory}
              onRefresh={refreshServerInventory}
              onNavigate={handleSelectSection}
            />
          )}
          {activeSection === 'settings' && (
            <SettingsView
              uid={user.uid}
              userEmail={user.email || ''}
              orgSettings={orgSettings}
              providerInventory={providerInventory}
            />
          )}
        </main>
      </div>

      {/* Android / Mobile Bottom Navigation Bar (56px, thumb-zone ergonomic) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-14 pb-safe bg-[#0D1017]/95 backdrop-blur-md border-t border-slate-800/80 grid grid-cols-5 items-center">
        {(
          [
            { id: 'operations-dashboard', label: 'Operations', icon: Activity },
            { id: 'command-center', label: 'Command', icon: Terminal },
            { id: 'browser', label: 'Browser', icon: Globe },
            { id: 'lead-database', label: 'Leads', icon: Database },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSelectSection(tab.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                active ? 'text-blue-400' : 'text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium">{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            mobileMenuOpen ? 'text-blue-400' : 'text-slate-400'
          }`}
        >
          <LayoutGrid className="w-5 h-5" />
          <span className="text-[10px] font-medium">All (20)</span>
        </button>
      </nav>

      {/* Mobile Full-Sections Sheet Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center">
          <div className="w-full max-w-lg max-h-[85vh] bg-[#11151E] border-t sm:border border-slate-800 rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <span className="text-sm font-semibold text-white">All Operations Sections</span>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-5">
              {NAV_GROUPS.map((group) => (
                <div key={group.label} className="space-y-2">
                  <div className="text-xs font-medium text-slate-500 px-1">{group.label}</div>
                  <div className="grid grid-cols-2 gap-2">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = activeSection === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectSection(item.id)}
                          className={`min-h-[48px] px-3 py-2.5 rounded-xl text-left text-xs font-medium flex items-center gap-2.5 border cursor-pointer ${
                            active
                              ? 'bg-blue-600/20 border-blue-500/40 text-blue-200'
                              : 'bg-[#090B10] border-slate-800 text-slate-300'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0 text-blue-400" />
                          <span className="truncate">{item.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ScoutWorkspace />
    </ErrorBoundary>
  );
}
