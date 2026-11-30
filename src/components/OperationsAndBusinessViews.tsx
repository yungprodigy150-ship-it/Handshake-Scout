import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  Compass,
  ExternalLink,
  Globe,
  Megaphone,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  Sparkles,
  Users,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import { createBusinessProfile, isProviderHealthy, updateBusinessProfile } from '../lib/firestoreStore';
import type {
  AgentConfigDoc,
  AIProviderDoc,
  BackgroundMissionJob,
  BrandAccountDoc,
  BrowserActivitySummary,
  BusinessProfileDoc,
  CampaignDoc,
  ContentAssetDoc,
  DiscoveredToolDoc,
  ExecutionLogDoc,
  InfrastructureSnapshot,
  LeadDoc,
  MemoryEntryDoc,
  MissionDoc,
  NavSection,
  OrgSettingsDoc,
  OutreachMessageDoc,
} from '../types';

interface OperationsDashboardProps {
  activeBusiness: BusinessProfileDoc | null;
  businesses: BusinessProfileDoc[];
  missions: MissionDoc[];
  backgroundJobs: BackgroundMissionJob[];
  campaigns: CampaignDoc[];
  agents: AgentConfigDoc[];
  leads: LeadDoc[];
  outreachMessages: OutreachMessageDoc[];
  memories: MemoryEntryDoc[];
  accounts: BrandAccountDoc[];
  tools: DiscoveredToolDoc[];
  logs: ExecutionLogDoc[];
  infraSnapshot: InfrastructureSnapshot | null;
  savedProviders: AIProviderDoc[];
  orgSettings: OrgSettingsDoc | null;
  onNavigate: (section: NavSection) => void;
}

export function OperationsDashboardView({
  activeBusiness,
  missions,
  backgroundJobs,
  campaigns,
  agents,
  leads,
  outreachMessages,
  memories,
  accounts,
  tools,
  logs,
  infraSnapshot,
  savedProviders,
  orgSettings,
  onNavigate,
}: OperationsDashboardProps) {
  const [browserActivity, setBrowserActivity] = useState<BrowserActivitySummary | null>(null);
  const [loadingBrowser, setLoadingBrowser] = useState(false);

  const loadBrowserActivity = useCallback(async () => {
    setLoadingBrowser(true);
    try {
      const data = await apiFetch<BrowserActivitySummary>('/api/browser/activity');
      setBrowserActivity(data);
    } catch {
      // Non-blocking
    } finally {
      setLoadingBrowser(false);
    }
  }, []);

  useEffect(() => {
    void loadBrowserActivity();
  }, [loadBrowserActivity]);

  const currentMission = useMemo(
    () =>
      missions.find((m) => ['RUNNING', 'PLANNING', 'WAITING_FOR_APPROVAL'].includes(m.status)) ||
      missions[0] ||
      null,
    [missions]
  );

  const activeBackgroundCount = backgroundJobs.filter((j) =>
    ['QUEUED', 'RUNNING'].includes(j.status)
  ).length;
  const activeCampaigns = campaigns.filter((c) => c.status === 'ACTIVE' || c.status === 'PLANNED');
  const enabledAgents = agents.filter((a) => a.enabled);
  const workerLeads = leads.filter((l) => l.prospectType === 'WORKER').length;
  const employerLeads = leads.filter((l) => l.prospectType !== 'WORKER').length;

  const pendingMissions = missions.filter((m) => m.status === 'WAITING_FOR_APPROVAL');
  const pendingOutreach = outreachMessages.filter((m) => m.status === 'WAITING_APPROVAL');
  const pendingAccounts = accounts.filter((a) => a.status === 'WAITING_APPROVAL' || a.status === 'PROPOSED');
  const pendingTools = tools.filter((t) => t.status === 'WAITING_APPROVAL');
  const totalPendingApprovals =
    pendingMissions.length + pendingOutreach.length + pendingAccounts.length + pendingTools.length;

  const completedMissions = missions.filter((m) => m.status === 'COMPLETED');
  const failedMissions = missions.filter((m) => m.status === 'FAILED');
  const recentResearch = memories
    .filter((m) => m.category === 'RESEARCH' || m.category === 'STRATEGY')
    .slice(0, 4);

  const operationalProviders = savedProviders.filter((p) => isProviderHealthy(p.status)).length;

  return (
    <div className="space-y-6">
      {/* Header & Active Business Banner */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">Operations Dashboard</h2>
          <p className="text-sm text-slate-400 mt-1">
            Live status across autonomous missions, two-sided growth pipeline, browser execution, approvals, and
            infrastructure readiness.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('business-manager')}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#11151E] hover:bg-[#171C28] border border-slate-800 text-xs font-medium text-slate-200 flex items-center gap-2 cursor-pointer"
          >
            <Building2 className="w-4 h-4 text-blue-400" />
            <span>Business Profile</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('command-center')}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-2 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>Issue Directive</span>
          </button>
        </div>
      </div>

      {/* Active Business Identity Strip */}
      {activeBusiness && (
        <div className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-400">
              <span className="text-blue-400 font-semibold">ACTIVE BUSINESS</span>
              {activeBusiness.isPrimary && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Primary Client</span>
                </>
              )}
              {activeBusiness.geographicMarkets && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{activeBusiness.geographicMarkets}</span>
                </>
              )}
            </div>
            <div className="text-base font-semibold text-white flex flex-wrap items-center gap-3">
              <span>{activeBusiness.name}</span>
              {activeBusiness.websiteUrl && (
                <a
                  href={activeBusiness.websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-mono text-blue-400 hover:underline inline-flex items-center gap-1"
                >
                  <span>{activeBusiness.websiteUrl}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('business-manager')}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 self-start md:self-center shrink-0 cursor-pointer"
          >
            Edit URL &amp; Market Scope
          </button>
        </div>
      )}

      {/* Top Operational KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigate('command-center')}
          className="text-left bg-[#11151E] hover:bg-[#141925] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-1.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Missions &amp; Queue</span>
            <Activity className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-2xl font-semibold text-white font-mono tabular-nums">
            {activeBackgroundCount > 0 ? `${activeBackgroundCount} Active` : `${missions.length} Total`}
          </div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
            {completedMissions.length} completed · {failedMissions.length} failed
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('lead-database')}
          className="text-left bg-[#11151E] hover:bg-[#141925] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-1.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Two-Sided Prospects</span>
            <Users className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-semibold text-white font-mono tabular-nums">{leads.length}</div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
            {workerLeads} Workers · {employerLeads} Employers
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('campaigns')}
          className="text-left bg-[#11151E] hover:bg-[#141925] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-1.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Active Campaigns</span>
            <Megaphone className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-2xl font-semibold text-white font-mono tabular-nums">
            {activeCampaigns.length}
          </div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
            {enabledAgents.length}/{agents.length || 11} agents enabled
          </div>
        </button>

        <div className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Pending Approvals</span>
            <ShieldAlert className={`w-4 h-4 ${totalPendingApprovals > 0 ? 'text-amber-400' : 'text-emerald-400'}`} />
          </div>
          <div className="text-2xl font-semibold text-white font-mono tabular-nums">
            {totalPendingApprovals}
          </div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
            ${orgSettings?.monthlyBudgetUsd ?? 0}/mo budget cap
          </div>
        </div>
      </div>

      {/* Current Mission + Pending Approvals */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-blue-400" />
              <span>Current / Latest Mission</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('command-center')}
              className="text-xs text-blue-400 hover:underline cursor-pointer"
            >
              Open Command Center
            </button>
          </div>

          {currentMission ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-400">
                <span className="text-blue-400 font-semibold">{currentMission.status}</span>
                <span aria-hidden="true">·</span>
                <span>Priority {currentMission.priority}</span>
                {currentMission.assignedAgents.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{currentMission.assignedAgents.join(', ')}</span>
                  </>
                )}
              </div>
              <div className="text-sm font-semibold text-white">{currentMission.objective}</div>
              {currentMission.planSummary && (
                <p className="text-xs text-slate-300 leading-relaxed">{currentMission.planSummary}</p>
              )}
              {currentMission.tasks.length > 0 && (
                <div className="space-y-1.5 border-t border-slate-800/70 pt-3">
                  {currentMission.tasks.slice(0, 5).map((step, i) => (
                    <div key={step.stepId} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-300 truncate">
                        {i + 1}. {step.title}
                      </span>
                      <span
                        className={`font-mono shrink-0 ${
                          step.status === 'COMPLETED'
                            ? 'text-emerald-400'
                            : step.status === 'FAILED'
                            ? 'text-rose-400'
                            : step.status === 'WAITING_FOR_APPROVAL'
                            ? 'text-amber-400'
                            : 'text-blue-400'
                        }`}
                      >
                        {step.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              No missions executed yet. Issue a directive in Command Center to start autonomous operations.
            </p>
          )}
        </section>

        <section className="lg:col-span-5 bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-400" />
            <span>Operator Approval Queue ({totalPendingApprovals})</span>
          </h3>

          {totalPendingApprovals === 0 ? (
            <p className="text-xs text-emerald-400">No items awaiting human approval.</p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {pendingMissions.length > 0 && (
                <div className="p-3 rounded-xl bg-[#090B10] border border-amber-800/40 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-amber-200">{pendingMissions.length} Paused Mission(s)</div>
                    <div className="text-[11px] text-slate-400 truncate max-w-[220px]">
                      {pendingMissions[0].objective}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('command-center')}
                    className="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-[11px] font-medium shrink-0 cursor-pointer"
                  >
                    Review
                  </button>
                </div>
              )}
              {pendingOutreach.length > 0 && (
                <div className="p-3 rounded-xl bg-[#090B10] border border-slate-800 flex items-center justify-between gap-2">
                  <div className="text-slate-200">{pendingOutreach.length} Outreach Draft(s)</div>
                  <button
                    type="button"
                    onClick={() => onNavigate('outreach-center')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#171C28] text-blue-300 text-[11px] cursor-pointer"
                  >
                    Approve
                  </button>
                </div>
              )}
              {pendingAccounts.length > 0 && (
                <div className="p-3 rounded-xl bg-[#090B10] border border-slate-800 flex items-center justify-between gap-2">
                  <div className="text-slate-200">{pendingAccounts.length} Account Registration(s)</div>
                  <button
                    type="button"
                    onClick={() => onNavigate('account-manager')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#171C28] text-blue-300 text-[11px] cursor-pointer"
                  >
                    Verify
                  </button>
                </div>
              )}
              {pendingTools.length > 0 && (
                <div className="p-3 rounded-xl bg-[#090B10] border border-slate-800 flex items-center justify-between gap-2">
                  <div className="text-slate-200">{pendingTools.length} Paid Tool Request(s)</div>
                  <button
                    type="button"
                    onClick={() => onNavigate('tool-discovery')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#171C28] text-blue-300 text-[11px] cursor-pointer"
                  >
                    Inspect
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Infrastructure Status */}
          <div className="border-t border-slate-800/80 pt-3 space-y-2 text-xs">
            <div className="flex items-center justify-between text-slate-400">
              <span className="flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-blue-400" />
                Infrastructure Status
              </span>
              <button
                type="button"
                onClick={() => onNavigate('infrastructure')}
                className="text-blue-400 hover:underline cursor-pointer"
              >
                Details
              </button>
            </div>
            <div className="font-mono text-[11px] text-slate-300 space-y-1 tabular-nums">
              <div>
                AI Providers Verified: {operationalProviders}/{infraSnapshot?.summaryCounts.configuredAiProviders ?? 1}{' '}
                configured
              </div>
              <div>
                Browser Engine:{' '}
                {browserActivity?.health.browserStatus
                  ? `${browserActivity.health.executionMode === 'REMOTE_WS' ? 'Remote WS' : 'Local Chromium'} · ${browserActivity.health.browserStatus}`
                  : browserActivity?.health.binaryExists
                  ? `${browserActivity.health.executionMode === 'REMOTE_WS' ? 'Remote WS' : 'Local Chromium'} Ready`
                  : 'Unavailable'}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Browser Activity Summary + Recent Research Discoveries + Accomplishments */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Browser Activity Summary */}
        <section className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Globe className="w-4 h-4 text-blue-400" />
              <span>Browser Activity</span>
            </h3>
            <button
              type="button"
              onClick={() => void loadBrowserActivity()}
              className="text-xs text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loadingBrowser ? 'animate-spin' : ''}`} />
              <span>Sync</span>
            </button>
          </div>
          <div className="text-xs font-mono text-slate-400 tabular-nums">
            {browserActivity?.openTabs.length ?? 0} open tab(s) ·{' '}
            {browserActivity?.health.browserConnected ? 'Connected' : 'Standby'}
          </div>
          {browserActivity?.recentLogs.length ? (
            <div className="space-y-2 max-h-56 overflow-y-auto text-xs">
              {browserActivity.recentLogs.slice(0, 6).map((log, i) => (
                <div key={i} className="pb-2 border-b border-slate-800/60 last:border-b-0">
                  <div className="font-mono text-[11px] text-blue-400">
                    {log.action} · {new Date(log.timestamp).toLocaleTimeString()}
                  </div>
                  <div className="text-slate-300 truncate">{log.detail}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400">No browser sessions executed yet in this runtime.</p>
          )}
        </section>

        {/* Recent Research Discoveries */}
        <section className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Compass className="w-4 h-4 text-blue-400" />
              <span>Recent Research Discoveries</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('intelligence')}
              className="text-xs text-blue-400 hover:underline cursor-pointer"
            >
              Research
            </button>
          </div>
          {recentResearch.length === 0 ? (
            <p className="text-xs text-slate-400">No research discoveries recorded yet.</p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {recentResearch.map((mem) => (
                <div key={mem.id} className="pb-2.5 border-b border-slate-800/60 last:border-b-0 space-y-1">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="text-blue-400">{mem.confidence || 'MEDIUM'} CONFIDENCE</span>
                    {mem.discoveryDate && (
                      <span className="text-slate-500">{new Date(mem.discoveryDate).toLocaleDateString()}</span>
                    )}
                  </div>
                  <div className="font-medium text-white truncate">{mem.title}</div>
                  {mem.sourceUrl && (
                    <a
                      href={mem.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-mono text-slate-400 hover:text-blue-400 truncate block"
                    >
                      {mem.sourceUrl}
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Accomplishments & Failures */}
        <section className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Recent Accomplishments</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="text-xs text-blue-400 hover:underline cursor-pointer"
            >
              Audit Log
            </button>
          </div>
          {logs.length === 0 ? (
            <p className="text-xs text-slate-400">No accomplishments recorded yet.</p>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto text-xs">
              {logs.slice(0, 8).map((log) => (
                <div key={log.id} className="pb-2 border-b border-slate-800/60 last:border-b-0">
                  <div className="font-mono text-[11px] flex items-center gap-1.5">
                    {log.outcome === 'FAILED' ? (
                      <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
                    ) : (
                      <Bot className="w-3 h-3 text-emerald-400 shrink-0" />
                    )}
                    <span className={log.outcome === 'FAILED' ? 'text-rose-400' : 'text-emerald-400'}>
                      {log.agentRole}
                    </span>
                    <span className="text-slate-500">· {log.action}</span>
                  </div>
                  {log.detail && <div className="text-slate-300 truncate mt-0.5">{log.detail}</div>}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

interface BusinessProfileManagerProps {
  uid: string;
  businesses: BusinessProfileDoc[];
  activeBusinessId: string;
  onSelectBusiness: (businessId: string) => void;
  leads: LeadDoc[];
  campaigns: CampaignDoc[];
  outreachMessages: OutreachMessageDoc[];
  contentAssets: ContentAssetDoc[];
  memories: MemoryEntryDoc[];
}

export function BusinessProfileManagerView({
  uid,
  businesses,
  activeBusinessId,
  onSelectBusiness,
  leads,
  campaigns,
  outreachMessages,
  contentAssets,
  memories,
}: BusinessProfileManagerProps) {
  const selected =
    businesses.find((b) => b.id === activeBusinessId) ||
    businesses.find((b) => b.isPrimary) ||
    businesses[0] ||
    null;

  const [editForm, setEditForm] = useState({
    name: selected?.name || '',
    tagline: selected?.tagline || '',
    websiteUrl: selected?.websiteUrl || '',
    description: selected?.description || '',
    productsAndServices: selected?.productsAndServices || '',
    targetAudience: selected?.targetAudience || '',
    geographicMarkets: selected?.geographicMarkets || '',
    valueProposition: selected?.valueProposition || '',
    brandIdentity: selected?.brandIdentity || '',
    marketingObjectives: selected?.marketingObjectives || '',
    communicationGuidelines: selected?.communicationGuidelines || '',
  });
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [newBiz, setNewBiz] = useState({
    name: '',
    tagline: '',
    websiteUrl: '',
    description: '',
    productsAndServices: '',
    targetAudience: '',
    geographicMarkets: '',
    valueProposition: '',
    brandIdentity: '',
    marketingObjectives: '',
    communicationGuidelines: '',
  });

  useEffect(() => {
    if (!selected) return;
    setEditForm({
      name: selected.name || '',
      tagline: selected.tagline || '',
      websiteUrl: selected.websiteUrl || '',
      description: selected.description || '',
      productsAndServices: selected.productsAndServices || '',
      targetAudience: selected.targetAudience || '',
      geographicMarkets: selected.geographicMarkets || '',
      valueProposition: selected.valueProposition || '',
      brandIdentity: selected.brandIdentity || '',
      marketingObjectives: selected.marketingObjectives || '',
      communicationGuidelines: selected.communicationGuidelines || '',
    });
  }, [selected]);

  const handleSaveSelected = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    setSavedNotice(null);
    try {
      await updateBusinessProfile(selected.id, editForm);
      setSavedNotice(`Saved "${editForm.name}" configuration. All agents now use ${editForm.websiteUrl || 'this profile'} dynamically.`);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBiz.name.trim() || !newBiz.description.trim()) return;
    const id = await createBusinessProfile(uid, {
      ...newBiz,
      isPrimary: false,
    });
    onSelectBusiness(id);
    setNewBiz({
      name: '',
      tagline: '',
      websiteUrl: '',
      description: '',
      productsAndServices: '',
      targetAudience: '',
      geographicMarkets: '',
      valueProposition: '',
      brandIdentity: '',
      marketingObjectives: '',
      communicationGuidelines: '',
    });
    setShowCreate(false);
  };

  const countForBusiness = (biz: BusinessProfileDoc) => {
    const match = (itemBizId?: string) => itemBizId === biz.id || (biz.isPrimary && !itemBizId);
    return {
      leads: leads.filter((l) => match(l.businessId)).length,
      campaigns: campaigns.filter((c) => match(c.businessId)).length,
      outreach: outreachMessages.filter((o) => match(o.businessId)).length,
      assets: contentAssets.filter((a) => match(a.businessId)).length,
      memories: memories.filter((m) => match(m.businessId)).length,
    };
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">Business Profile Manager</h2>
          <p className="text-sm text-slate-400 mt-1">
            Central configuration for promoted businesses. Website URLs, geographic markets, and audience profiles are
            retrieved dynamically by all agents and never hardcoded.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 self-start cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Independent Business</span>
        </button>
      </div>

      {/* Business Portfolio Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {businesses.map((biz) => {
          const isCurrent = selected?.id === biz.id;
          const counts = countForBusiness(biz);
          return (
            <button
              key={biz.id}
              type="button"
              onClick={() => onSelectBusiness(biz.id)}
              className={`text-left rounded-2xl p-4 border transition-colors space-y-2 cursor-pointer ${
                isCurrent
                  ? 'bg-blue-950/25 border-blue-500/60'
                  : 'bg-[#11151E] border-slate-800/90 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-mono">
                <span className={isCurrent ? 'text-blue-400 font-semibold' : 'text-slate-400'}>
                  {isCurrent ? 'ACTIVE WORKSPACE' : biz.isPrimary ? 'PRIMARY' : 'CLIENT'}
                </span>
                <Briefcase className="w-4 h-4 text-blue-400 shrink-0" />
              </div>
              <div className="text-base font-semibold text-white truncate">{biz.name}</div>
              {biz.websiteUrl && (
                <div className="text-xs font-mono text-blue-400 truncate">{biz.websiteUrl}</div>
              )}
              <div className="text-[11px] font-mono text-slate-400 tabular-nums pt-1">
                {counts.leads} leads · {counts.campaigns} campaigns · {counts.assets} assets
              </div>
            </button>
          );
        })}
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateBusiness}
          className="bg-[#11151E] border border-blue-500/40 rounded-2xl p-5 space-y-3"
        >
          <div className="text-sm font-semibold text-white">Register New Independent Business</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              required
              placeholder="Business Name *"
              value={newBiz.name}
              onChange={(e) => setNewBiz({ ...newBiz, name: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            />
            <input
              placeholder="Official Website URL (https://...)"
              value={newBiz.websiteUrl}
              onChange={(e) => setNewBiz({ ...newBiz, websiteUrl: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            />
            <input
              placeholder="Tagline"
              value={newBiz.tagline}
              onChange={(e) => setNewBiz({ ...newBiz, tagline: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            />
            <input
              placeholder="Geographic Markets"
              value={newBiz.geographicMarkets}
              onChange={(e) => setNewBiz({ ...newBiz, geographicMarkets: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            />
            <textarea
              required
              rows={2}
              placeholder="Business Description *"
              value={newBiz.description}
              onChange={(e) => setNewBiz({ ...newBiz, description: e.target.value })}
              className="sm:col-span-2 px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            />
            <textarea
              rows={2}
              placeholder="Target Audiences & Offerings"
              value={newBiz.targetAudience}
              onChange={(e) => setNewBiz({ ...newBiz, targetAudience: e.target.value })}
              className="sm:col-span-2 px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-4 py-2 rounded-lg bg-[#171C28] text-xs text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white cursor-pointer"
            >
              Create Scoped Profile
            </button>
          </div>
        </form>
      )}

      {/* Selected Business Editor */}
      {selected && (
        <form
          onSubmit={handleSaveSelected}
          className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
            <div>
              <h3 className="text-base font-semibold text-white">Editing Profile: {selected.name}</h3>
              <p className="text-xs text-slate-400">
                Changes propagate immediately to Command Center, Outreach, Campaigns, and Content Studio.
              </p>
            </div>
            {selected.isPrimary && (
              <span className="text-xs font-mono text-blue-400">PRIMARY CLIENT CONFIGURATION</span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Business Name</label>
              <input
                required
                value={editForm.name}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-slate-800 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">
                Official Website URL (Dynamic — never hardcoded)
              </label>
              <input
                value={editForm.websiteUrl}
                onChange={(e) => setEditForm({ ...editForm, websiteUrl: e.target.value })}
                placeholder="https://..."
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-slate-800 font-mono text-blue-300"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Tagline</label>
              <input
                value={editForm.tagline}
                onChange={(e) => setEditForm({ ...editForm, tagline: e.target.value })}
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-slate-800 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Geographic Markets</label>
              <input
                value={editForm.geographicMarkets}
                onChange={(e) => setEditForm({ ...editForm, geographicMarkets: e.target.value })}
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-slate-800 text-slate-100"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-slate-400 mb-1">Business Description</label>
              <textarea
                required
                rows={2}
                value={editForm.description}
                onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-slate-100"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-slate-400 mb-1">Products, Services &amp; Job Categories</label>
              <textarea
                rows={2}
                value={editForm.productsAndServices}
                onChange={(e) => setEditForm({ ...editForm, productsAndServices: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-slate-100"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-slate-400 mb-1">Target Audiences (Two-Sided Segments)</label>
              <textarea
                rows={2}
                value={editForm.targetAudience}
                onChange={(e) => setEditForm({ ...editForm, targetAudience: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Brand Identity</label>
              <textarea
                rows={2}
                value={editForm.brandIdentity}
                onChange={(e) => setEditForm({ ...editForm, brandIdentity: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Marketing Objectives</label>
              <textarea
                rows={2}
                value={editForm.marketingObjectives}
                onChange={(e) => setEditForm({ ...editForm, marketingObjectives: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-slate-100"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-slate-400 mb-1">Communication Guidelines</label>
              <textarea
                rows={2}
                value={editForm.communicationGuidelines}
                onChange={(e) => setEditForm({ ...editForm, communicationGuidelines: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-slate-100"
              />
            </div>
          </div>

          {savedNotice && (
            <div className="p-3 rounded-xl bg-emerald-950/35 border border-emerald-800/60 text-xs text-emerald-200">
              {savedNotice}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
            >
              {saving ? 'Saving Profile...' : 'Save Business Configuration'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
