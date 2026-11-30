import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  PauseCircle,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  Square,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import {
  appendExecutionLog,
  createMission,
  formatBusinessContext,
  HANDSHAKE_DIGITAL_REPRESENTATIVE_STYLE,
  updateMission,
} from '../lib/firestoreStore';
import type {
  AgentConfigDoc,
  AgentProviderPreference,
  BackgroundMissionJob,
  BusinessProfileDoc,
  LeadDoc,
  MemoryEntryDoc,
  MissionDoc,
  MissionStatus,
  MissionTaskStep,
  NavSection,
  OrgSettingsDoc,
} from '../types';

interface Props {
  uid: string;
  missions: MissionDoc[];
  backgroundJobs?: BackgroundMissionJob[];
  activeBusiness: BusinessProfileDoc | null;
  businesses: BusinessProfileDoc[];
  memories: MemoryEntryDoc[];
  leads: LeadDoc[];
  agents: AgentConfigDoc[];
  orgSettings: OrgSettingsDoc | null;
  onNavigate: (section: NavSection) => void;
  onRefreshJobs?: () => Promise<void>;
}

interface PlanApiResponse {
  planSummary: string;
  assignedAgents: string[];
  estimatedCostUsd: number;
  requiresInitialApproval: boolean;
  approvalReason: string;
  tasks: MissionTaskStep[];
}

const QUICK_DIRECTIVES = [
  'Grow Handshake in Kumasi across both job seekers and local businesses',
  'Find businesses and merchants that need temporary workers across Ghana',
  'Develop a campaign targeting young people looking for temporary employment in Ghana',
  'Introduce Handshake to relevant online communities in Ghana',
  'Use Growth Strategist to audit two-sided marketplace balance and regional priorities',
];

const STATUS_STYLE: Record<MissionStatus, string> = {
  PENDING: 'text-slate-300',
  PLANNING: 'text-blue-400',
  RUNNING: 'text-blue-400',
  WAITING_FOR_APPROVAL: 'text-amber-400',
  COMPLETED: 'text-emerald-400',
  FAILED: 'text-rose-400',
  CANCELLED: 'text-slate-500',
};

export function CommandCenterView({
  uid,
  missions,
  backgroundJobs = [],
  activeBusiness,
  businesses,
  memories,
  leads,
  agents,
  orgSettings,
  onNavigate,
  onRefreshJobs,
}: Props) {
  const [directive, setDirective] = useState('');
  const [selectedBusinessId, setSelectedBusinessId] = useState<string>('');
  const [priority, setPriority] = useState<MissionDoc['priority']>('HIGH');
  const [executionMode, setExecutionMode] = useState<'PARALLEL' | 'SEQUENTIAL'>('PARALLEL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | MissionStatus>('ALL');
  const [dispatching, setDispatching] = useState(false);
  const [activeError, setActiveError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const primaryBusiness = useMemo(() => {
    if (selectedBusinessId) {
      return businesses.find((b) => b.id === selectedBusinessId) || activeBusiness || businesses[0] || null;
    }
    return activeBusiness || businesses.find((b) => b.isPrimary) || businesses[0] || null;
  }, [businesses, activeBusiness, selectedBusinessId]);

  const filteredMissions = useMemo(() => {
    if (statusFilter === 'ALL') return missions;
    return missions.filter((m) => m.status === statusFilter);
  }, [missions, statusFilter]);

  const activeBackgroundCount = backgroundJobs.filter((j) =>
    ['QUEUED', 'RUNNING'].includes(j.status)
  ).length;

  const enqueueMissionOnRunner = async (
    missionId: string,
    objectiveText: string,
    tasks: MissionTaskStep[],
    missionPriority: MissionDoc['priority'],
    mode: 'PARALLEL' | 'SEQUENTIAL'
  ) => {
    const bizCtx = formatBusinessContext(primaryBusiness);
    const identityCtx = `${orgSettings?.orgName || 'Handshake Scout'} — ${
      orgSettings?.communicationStyle || HANDSHAKE_DIGITAL_REPRESENTATIVE_STYLE
    }\nDisclosure: ${
      orgSettings?.transparencyDisclosure ||
      'Sent by Handshake Scout, an autonomous AI digital representative.'
    }`;

    await apiFetch('/api/autonomy/jobs', {
      method: 'POST',
      body: JSON.stringify({
        missionId,
        businessId: primaryBusiness?.id || '',
        objective: objectiveText,
        priority: missionPriority,
        executionMode: mode,
        businessContext: bizCtx,
        orgIdentity: identityCtx,
        tasks,
        agentConfigs: agents.map((a) => ({
          roleKey: a.roleKey,
          preferredProvider: (a.preferredProvider as AgentProviderPreference) || 'auto',
          preferredModel: a.preferredModel || 'auto',
          fallbackProvider: (a.fallbackProvider as AgentProviderPreference) || 'auto',
        })),
        providerPriorities: orgSettings?.providerPriorities,
        allowAutoFailover: orgSettings?.allowAutoFailover ?? true,
        monthlyBudgetUsd: orgSettings?.monthlyBudgetUsd ?? 0,
        analyticsContext: {
          totalLeads: leads.length,
          workerLeads: leads.filter((l) => l.prospectType === 'WORKER').length,
          employerLeads: leads.filter((l) => l.prospectType !== 'WORKER').length,
          totalMissions: missions.length,
        },
      }),
    });
    if (onRefreshJobs) {
      await onRefreshJobs();
    }
  };

  const handleDispatchObjective = async (e: React.FormEvent) => {
    e.preventDefault();
    const objectiveText = directive.trim();
    if (!objectiveText || dispatching) return;

    setDispatching(true);
    setActiveError(null);
    setStatusNotice(null);
    setDirective('');

    const bizCtx = formatBusinessContext(primaryBusiness);
    const memCtx = memories
      .slice(0, 8)
      .map((m) => `- [${m.category}] ${m.title}: ${m.content.slice(0, 220)}`)
      .join('\n');
    const orgIdCtx = `${orgSettings?.orgName || 'Handshake Scout'}: ${orgSettings?.missionStatement || ''}`;
    const execAgent = agents.find((a) => a.roleKey === 'EXECUTIVE');

    const missionId = await createMission(uid, {
      objective: objectiveText,
      status: 'PLANNING',
      priority,
      businessId: primaryBusiness?.id || '',
      planSummary: 'Executive Agent is decomposing directive and planning parallel/sequential tasks...',
      tasks: [],
      assignedAgents: ['EXECUTIVE'],
      estimatedCostUsd: 0,
    });

    try {
      const plan = await apiFetch<PlanApiResponse>('/api/autonomy/plan', {
        method: 'POST',
        body: JSON.stringify({
          objective: objectiveText,
          businessContext: bizCtx,
          memoryContext: memCtx,
          orgIdentity: orgIdCtx,
          preferredProvider: (execAgent?.preferredProvider as AgentProviderPreference) || 'auto',
          preferredModel: execAgent?.preferredModel || 'auto',
          fallbackProvider: (execAgent?.fallbackProvider as AgentProviderPreference) || 'auto',
          providerPriorities: orgSettings?.providerPriorities,
          allowAutoFailover: orgSettings?.allowAutoFailover ?? true,
          monthlyBudgetUsd: orgSettings?.monthlyBudgetUsd ?? 0,
        }),
      });

      await appendExecutionLog(uid, {
        missionId,
        agentRole: 'EXECUTIVE',
        action: 'MISSION_PLANNED',
        outcome: 'INFO',
        detail: `${plan.tasks.length} steps planned across ${plan.assignedAgents.join(', ')} (${executionMode}, ${priority})`,
      });

      if (plan.requiresInitialApproval && orgSettings?.requireApprovalPaidServices !== false) {
        await updateMission(missionId, {
          status: 'WAITING_FOR_APPROVAL',
          planSummary: plan.planSummary,
          tasks: plan.tasks,
          assignedAgents: plan.assignedAgents,
          estimatedCostUsd: plan.estimatedCostUsd,
          approvalReason: plan.approvalReason || 'Mission plan requires operator authorization before execution.',
        });
        setStatusNotice('Mission plan generated and paused for initial operator approval.');
        return;
      }

      await updateMission(missionId, {
        status: 'RUNNING',
        planSummary: plan.planSummary,
        tasks: plan.tasks,
        assignedAgents: plan.assignedAgents,
        estimatedCostUsd: plan.estimatedCostUsd,
      });

      await enqueueMissionOnRunner(missionId, objectiveText, plan.tasks, priority, executionMode);
      setStatusNotice(
        `Dispatched to persistent background queue (${priority} priority · ${executionMode} mode). You can navigate across views while agents run.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to plan or enqueue mission.';
      setActiveError(msg);
      await updateMission(missionId, { status: 'FAILED', errorMessage: msg });
    } finally {
      setDispatching(false);
    }
  };

  const handleResumeOrApprove = async (mission: MissionDoc, approve: boolean) => {
    setActiveError(null);
    const matchingJob = backgroundJobs.find((j) => j.missionId === mission.id);
    try {
      if (matchingJob && ['WAITING_FOR_APPROVAL', 'FAILED'].includes(matchingJob.status)) {
        await apiFetch(`/api/autonomy/jobs/${encodeURIComponent(matchingJob.jobId)}/approve`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
        await updateMission(mission.id, { status: 'RUNNING', approvalReason: '', errorMessage: '' });
        if (onRefreshJobs) await onRefreshJobs();
      } else {
        const resetTasks = mission.tasks.map((t) => {
          if (t.status === 'FAILED' || (approve && t.status === 'WAITING_FOR_APPROVAL')) {
            return { ...t, status: 'PENDING' as const, requiresApproval: approve ? false : t.requiresApproval };
          }
          return t;
        });
        await updateMission(mission.id, {
          status: 'RUNNING',
          approvalReason: '',
          errorMessage: '',
          tasks: resetTasks,
        });
        await enqueueMissionOnRunner(
          mission.id,
          mission.objective,
          resetTasks,
          mission.priority || priority,
          executionMode
        );
      }
      setStatusNotice('Mission resumed on background runner.');
    } catch (err) {
      setActiveError(err instanceof Error ? err.message : 'Unable to resume mission.');
    }
  };

  const handleCancelMission = async (mission: MissionDoc) => {
    const matchingJob = backgroundJobs.find((j) => j.missionId === mission.id);
    if (matchingJob && ['QUEUED', 'RUNNING', 'WAITING_FOR_APPROVAL'].includes(matchingJob.status)) {
      await apiFetch(`/api/autonomy/jobs/${encodeURIComponent(matchingJob.jobId)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({}),
      }).catch(() => undefined);
      if (onRefreshJobs) await onRefreshJobs();
    }
    await updateMission(mission.id, { status: 'CANCELLED' });
    await appendExecutionLog(uid, {
      missionId: mission.id,
      agentRole: 'EXECUTIVE',
      action: 'MISSION_CANCELLED',
      outcome: 'INFO',
      detail: 'Cancelled by operator.',
    });
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">Command Center</h2>
          <p className="text-sm text-slate-400 mt-1 max-w-2xl">
            Issue operational directives. The Executive Agent schedules parallel/sequential steps on the persistent
            background runner with automatic retries and Chromium verification.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {activeBackgroundCount > 0 && (
            <span className="px-3 py-1.5 rounded-lg bg-blue-600/15 border border-blue-500/40 text-xs font-mono text-blue-300">
              {activeBackgroundCount} background job(s) running
            </span>
          )}
          <div className="flex items-center gap-2">
            <label className="text-xs text-slate-400 whitespace-nowrap" htmlFor="target-business-select">
              Business
            </label>
            <select
              id="target-business-select"
              value={primaryBusiness?.id || ''}
              onChange={(e) => setSelectedBusinessId(e.target.value)}
              className="min-h-[40px] px-3 py-2 rounded-lg bg-[#11151E] border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
            >
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Directive Input Card */}
      <form
        onSubmit={handleDispatchObjective}
        className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row gap-3">
          <textarea
            value={directive}
            onChange={(e) => setDirective(e.target.value)}
            rows={2}
            placeholder={`Describe an objective for ${primaryBusiness?.name || 'Handshake'} (e.g., Find small businesses in Kumasi and Takoradi needing weekend delivery/cleaning help)...`}
            className="flex-1 px-4 py-3 rounded-xl bg-[#090B10] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 resize-y"
          />
          <button
            type="submit"
            disabled={!directive.trim() || dispatching}
            className="min-h-[48px] px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>{dispatching ? 'Planning...' : 'Queue Objective'}</span>
          </button>
        </div>

        {/* Queue Priority & Execution Mode Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-2 text-slate-400">
              <span>Priority</span>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as MissionDoc['priority'])}
                className="px-2.5 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-slate-200 font-mono"
              >
                {(['CRITICAL', 'HIGH', 'NORMAL', 'LOW'] as const).map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 text-slate-400">
              <span>Scheduler</span>
              <select
                value={executionMode}
                onChange={(e) => setExecutionMode(e.target.value as 'PARALLEL' | 'SEQUENTIAL')}
                className="px-2.5 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-slate-200 font-mono"
              >
                <option value="PARALLEL">PARALLEL BATCHES</option>
                <option value="SEQUENTIAL">SEQUENTIAL</option>
              </select>
            </label>
          </div>

          {primaryBusiness?.websiteUrl && (
            <span className="text-[11px] font-mono text-slate-400">
              Active URL: <span className="text-blue-400">{primaryBusiness.websiteUrl}</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {QUICK_DIRECTIVES.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => setDirective(sample)}
              className="text-left px-3 py-1.5 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 transition-colors cursor-pointer"
            >
              {sample}
            </button>
          ))}
        </div>

        {activeError && (
          <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs text-rose-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span>{activeError}</span>
          </div>
        )}
        {statusNotice && (
          <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-800/60 text-xs text-emerald-200 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            <span>{statusNotice}</span>
          </div>
        )}
      </form>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#11151E] border border-slate-800/80 overflow-x-auto max-w-full">
          {(['ALL', 'RUNNING', 'WAITING_FOR_APPROVAL', 'COMPLETED', 'FAILED', 'CANCELLED'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                statusFilter === st ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {st === 'ALL' ? `All (${missions.length})` : st.replace(/_/g, ' ')}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => onNavigate('browser')}
          className="px-3.5 py-2 rounded-lg bg-[#11151E] hover:bg-[#171C28] border border-slate-800 text-xs text-slate-200 whitespace-nowrap transition-colors cursor-pointer"
        >
          Open Live Browser Workspace
        </button>
      </div>

      {/* Mission Execution Feed */}
      {filteredMissions.length === 0 ? (
        <div className="bg-[#11151E] border border-slate-800/80 rounded-2xl p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-200">No missions recorded for this workspace</p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Enter a directive above or select a Ghana growth preset to enqueue tasks onto the background Autonomy Engine.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredMissions.map((mission) => {
            const job = backgroundJobs.find((j) => j.missionId === mission.id);
            const totalRetries = job
              ? Object.values(job.retriesByStep || {}).reduce((acc, n) => acc + n, 0)
              : 0;
            return (
              <div
                key={mission.id}
                className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 sm:p-6 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
                      <span className={`font-semibold ${STATUS_STYLE[mission.status]}`}>{mission.status}</span>
                      <span aria-hidden="true">·</span>
                      <span>Priority {mission.priority}</span>
                      <span aria-hidden="true">·</span>
                      <span>Est. Cost ${Number(mission.estimatedCostUsd || 0).toFixed(2)}</span>
                      {totalRetries > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-400">{totalRetries} auto-retry</span>
                        </>
                      )}
                      {mission.assignedAgents.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{mission.assignedAgents.join(', ')}</span>
                        </>
                      )}
                    </div>
                    <h3 className="text-base font-semibold text-white leading-snug">{mission.objective}</h3>
                    {mission.planSummary && (
                      <p className="text-sm text-slate-300 leading-relaxed">{mission.planSummary}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {mission.status === 'WAITING_FOR_APPROVAL' && (
                      <button
                        type="button"
                        onClick={() => handleResumeOrApprove(mission, true)}
                        className="min-h-[40px] px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Approve &amp; Continue</span>
                      </button>
                    )}
                    {(mission.status === 'FAILED' || mission.status === 'PENDING') && (
                      <button
                        type="button"
                        onClick={() => handleResumeOrApprove(mission, false)}
                        className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{mission.status === 'FAILED' ? 'Retry' : 'Resume'}</span>
                      </button>
                    )}
                    {!['COMPLETED', 'CANCELLED'].includes(mission.status) && (
                      <button
                        type="button"
                        onClick={() => handleCancelMission(mission)}
                        className="min-h-[40px] px-3 py-2 rounded-lg bg-[#171C28] hover:bg-rose-950/50 border border-slate-800 text-slate-400 hover:text-rose-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5" />
                        <span>Cancel</span>
                      </button>
                    )}
                  </div>
                </div>

                {mission.approvalReason && mission.status === 'WAITING_FOR_APPROVAL' && (
                  <div className="p-3.5 rounded-xl bg-amber-950/30 border border-amber-700/50 text-xs text-amber-200 flex items-start gap-2.5">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                    <div>
                      <div className="font-medium text-amber-100">Approval Required</div>
                      <p className="mt-0.5">{mission.approvalReason}</p>
                    </div>
                  </div>
                )}

                {mission.errorMessage && mission.status === 'FAILED' && (
                  <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-800/50 text-xs text-rose-200">
                    {mission.errorMessage}
                  </div>
                )}

                {mission.tasks.length > 0 && (
                  <div className="border-t border-slate-800/80 pt-4 space-y-3">
                    {mission.tasks.map((step, index) => (
                      <div
                        key={step.stepId}
                        className="flex flex-col gap-1.5 pb-3 border-b border-slate-800/50 last:border-b-0 last:pb-0"
                      >
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            {step.status === 'COMPLETED' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                            {step.status === 'RUNNING' && <Clock className="w-4 h-4 text-blue-400 shrink-0 animate-pulse" />}
                            {step.status === 'WAITING_FOR_APPROVAL' && (
                              <PauseCircle className="w-4 h-4 text-amber-400 shrink-0" />
                            )}
                            {step.status === 'FAILED' && <XCircle className="w-4 h-4 text-rose-400 shrink-0" />}
                            {step.status === 'PENDING' && <Clock className="w-4 h-4 text-slate-500 shrink-0" />}
                            <span className="font-medium text-slate-200 truncate">
                              {index + 1}. {step.title}
                            </span>
                          </div>
                          <span className="text-slate-400 font-mono shrink-0">
                            {step.agentRole} · {step.actionType}
                          </span>
                        </div>
                        {step.outputSummary && (
                          <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap pl-6">
                            {step.outputSummary}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {(() => {
                  const switchLines = job?.providerSwitches?.length
                    ? job.providerSwitches.map(
                        (s) =>
                          `[${new Date(s.timestamp).toLocaleTimeString()}] ${s.fromProvider} -> ${s.toProvider} [${s.status}]: ${s.reason}`
                      )
                    : mission.providerSwitches || [];
                  const historyLines = job?.executionHistory?.length
                    ? job.executionHistory.map(
                        (h) =>
                          `[${new Date(h.timestamp).toLocaleTimeString()}] ${h.event}${h.provider ? ` (${h.provider})` : ''}: ${h.detail}`
                      )
                    : mission.executionHistory || [];

                  if (!switchLines.length && !historyLines.length) return null;
                  return (
                    <div className="border-t border-slate-800/80 pt-3 space-y-2.5 text-[11px] font-mono">
                      {switchLines.length > 0 && (
                        <div className="p-2.5 rounded-xl bg-amber-950/20 border border-amber-800/40 space-y-1 text-amber-200">
                          <div className="text-amber-400 font-semibold">
                            Provider Failover Trail ({switchLines.length})
                          </div>
                          {switchLines.slice(-4).map((line, i) => (
                            <div key={i} className="truncate">
                              {line}
                            </div>
                          ))}
                        </div>
                      )}
                      {historyLines.length > 0 && (
                        <div className="p-2.5 rounded-xl bg-[#090B10] border border-slate-800/80 space-y-1 text-slate-400 max-h-32 overflow-y-auto">
                          <div className="text-slate-300 font-semibold">
                            Execution Checkpoints ({historyLines.length})
                          </div>
                          {historyLines.slice(-8).map((line, i) => (
                            <div key={i} className="truncate">
                              {line}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
