import fs from 'node:fs';
import path from 'node:path';
import type { AgentProviderPreference, ProviderKey, ProviderSwitchEvent } from './aiProviders.ts';
import {
  executeMissionStep,
  type PlannedTaskStep,
  type StepExecutionResult,
} from './autonomyEngine.ts';

export type JobPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL';
export type JobExecutionMode = 'PARALLEL' | 'SEQUENTIAL';

export interface QueuedArtifactBatch {
  batchId: string;
  stepId: string;
  agentRole: string;
  artifacts: StepExecutionResult['artifacts'];
  outputSummary: string;
  createdAt: string;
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

export interface BackgroundMissionJob {
  jobId: string;
  uid: string;
  missionId: string;
  businessId: string;
  objective: string;
  priority: JobPriority;
  executionMode: JobExecutionMode;
  status: 'QUEUED' | 'RUNNING' | 'WAITING_FOR_APPROVAL' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  businessContext: string;
  orgIdentity: string;
  tasks: PlannedTaskStep[];
  agentConfigs: Array<{
    roleKey: string;
    preferredProvider: string;
    preferredModel: string;
    fallbackProvider?: string;
  }>;
  providerPriorities?: ProviderKey[];
  allowAutoFailover?: boolean;
  monthlyBudgetUsd?: number;
  analyticsContext: Record<string, number>;
  approvalReason: string;
  errorMessage: string;
  retriesByStep: Record<string, number>;
  pendingArtifactBatches: QueuedArtifactBatch[];
  acknowledgedBatchIds: string[];
  checkpointVersion: number;
  executionHistory: JobExecutionCheckpoint[];
  providerSwitches: ProviderSwitchEvent[];
  workerLockId?: string | null;
  lockExpiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

const PRIORITY_WEIGHT: Record<JobPriority, number> = {
  CRITICAL: 4,
  HIGH: 3,
  NORMAL: 2,
  LOW: 1,
};

const LOCK_TTL_MS = 120_000;
const PROCESS_WORKER_ID = `worker_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;

let journalFilePath = path.resolve(process.cwd(), '.scout-data', 'background-jobs.json');
const jobs = new Map<string, BackgroundMissionJob>();
const activeWorkers = new Set<string>();
let customStepExecutor: ((input: Parameters<typeof executeMissionStep>[0]) => Promise<StepExecutionResult>) | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function setBackgroundJournalPath(customPath: string): void {
  journalFilePath = path.resolve(customPath);
}

export function setStepExecutorForTesting(
  fn: ((input: Parameters<typeof executeMissionStep>[0]) => Promise<StepExecutionResult>) | null
): void {
  customStepExecutor = fn;
}

export function resetBackgroundRunnerForTesting(): void {
  jobs.clear();
  activeWorkers.clear();
  if (fs.existsSync(journalFilePath)) {
    fs.unlinkSync(journalFilePath);
  }
}

function appendCheckpoint(job: BackgroundMissionJob, entry: Omit<JobExecutionCheckpoint, 'timestamp'>): void {
  job.checkpointVersion = (job.checkpointVersion || 0) + 1;
  job.executionHistory = [
    ...(job.executionHistory || []),
    {
      timestamp: new Date().toISOString(),
      ...entry,
      detail: entry.detail.slice(0, 380),
    },
  ].slice(-40);
  job.updatedAt = new Date().toISOString();
}

function persistJournalSync(): void {
  try {
    const dir = path.dirname(journalFilePath);
    fs.mkdirSync(dir, { recursive: true });
    const snapshot = {
      version: 1,
      updatedAt: new Date().toISOString(),
      jobs: Array.from(jobs.values()),
    };
    const tmpPath = `${journalFilePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
    fs.renameSync(tmpPath, journalFilePath);
  } catch (err) {
    console.error('Failed to persist background runner journal:', err);
  }
}

function loadJournalFromDisk(): BackgroundMissionJob[] {
  if (!fs.existsSync(journalFilePath)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(journalFilePath, 'utf8');
    const parsed = JSON.parse(raw) as { jobs?: BackgroundMissionJob[] };
    if (!Array.isArray(parsed.jobs)) return [];
    jobs.clear();
    for (const job of parsed.jobs) {
      if (job && job.jobId) {
        jobs.set(job.jobId, {
          ...job,
          checkpointVersion: job.checkpointVersion || 1,
          executionHistory: Array.isArray(job.executionHistory) ? job.executionHistory : [],
          providerSwitches: Array.isArray(job.providerSwitches) ? job.providerSwitches : [],
          pendingArtifactBatches: Array.isArray(job.pendingArtifactBatches) ? job.pendingArtifactBatches : [],
          acknowledgedBatchIds: Array.isArray(job.acknowledgedBatchIds) ? job.acknowledgedBatchIds : [],
          retriesByStep: job.retriesByStep || {},
        });
      }
    }
    return Array.from(jobs.values());
  } catch (err) {
    console.error('Failed to read background runner journal:', err);
    return [];
  }
}

export function recoverInterruptedJobs(options?: { autoStart?: boolean }): BackgroundMissionJob[] {
  const loaded = loadJournalFromDisk();
  const recovered: BackgroundMissionJob[] = [];
  const uidsToStart = new Set<string>();

  for (const job of loaded) {
    if (job.status === 'RUNNING' || job.status === 'QUEUED') {
      let resetSteps = 0;
      for (const step of job.tasks) {
        if (step.status === 'RUNNING') {
          step.status = 'PENDING';
          resetSteps += 1;
        }
      }
      job.status = 'QUEUED';
      job.workerLockId = null;
      job.lockExpiresAt = null;
      appendCheckpoint(job, {
        event: 'RECOVERED',
        detail:
          resetSteps > 0
            ? `Recovered after server restart; reset ${resetSteps} interrupted step(s) to PENDING without duplicating completed steps.`
            : 'Re-queued persisted background mission on server startup.',
      });
      recovered.push(job);
      uidsToStart.add(job.uid);
    }
  }

  if (recovered.length > 0) {
    persistJournalSync();
    if (options?.autoStart !== false) {
      for (const uid of uidsToStart) {
        void processUserQueue(uid);
      }
    }
  }

  return recovered;
}

function getNextRunnableSteps(job: BackgroundMissionJob): PlannedTaskStep[] {
  const completedIds = new Set(
    job.tasks.filter((t) => t.status === 'COMPLETED').map((t) => t.stepId)
  );

  const pending = job.tasks.filter((t) => t.status === 'PENDING');
  if (pending.length === 0) return [];

  if (job.executionMode === 'SEQUENTIAL') {
    return [pending[0]];
  }

  const ready = pending.filter((t) => {
    const deps = t.dependsOnStepIds || [];
    return deps.every((depId) => completedIds.has(depId));
  });

  if (ready.length > 0) {
    return ready.slice(0, 3);
  }
  return [pending[0]];
}

async function runSingleStepWithRetry(
  job: BackgroundMissionJob,
  step: PlannedTaskStep,
  approvedForStep: boolean,
  priorOutputs: string
): Promise<StepExecutionResult> {
  const maxRetries = 2;
  let attempt = step.recoveryAttempts || 0;
  const executor = customStepExecutor || executeMissionStep;

  while (true) {
    try {
      const cfg = job.agentConfigs.find((a) => a.roleKey === step.agentRole);
      return await executor({
        uid: job.uid,
        objective: job.objective,
        step,
        businessContext: job.businessContext,
        orgIdentity: job.orgIdentity,
        priorStepOutputs: priorOutputs,
        approved: approvedForStep || !step.requiresApproval,
        preferredProvider: (cfg?.preferredProvider as AgentProviderPreference) || 'auto',
        preferredModel: cfg?.preferredModel || 'auto',
        fallbackProvider:
          cfg?.fallbackProvider && cfg.fallbackProvider !== 'auto'
            ? (cfg.fallbackProvider as ProviderKey)
            : undefined,
        providerPriorities: job.providerPriorities,
        allowAutoFailover: job.allowAutoFailover,
        monthlyBudgetUsd: job.monthlyBudgetUsd ?? 0,
        analyticsContext: job.analyticsContext,
      });
    } catch (err) {
      attempt += 1;
      job.retriesByStep[step.stepId] = attempt;
      step.recoveryAttempts = attempt;
      const errMsg = err instanceof Error ? err.message : String(err);
      const ts = new Date().toISOString();
      step.retryHistory = [
        ...(step.retryHistory || []),
        `[${ts}] Attempt ${attempt} failed: ${errMsg.slice(0, 160)}`,
      ].slice(-12);
      step.providerFailures = [
        ...(step.providerFailures || []),
        {
          providerKey: (step.selectedProvider || 'unknown') as ProviderKey | 'unknown',
          model: step.selectedModel || 'auto',
          status: 'STEP_ERROR',
          error: errMsg.slice(0, 220),
          timestamp: ts,
        },
      ].slice(-12);

      if (attempt > maxRetries) {
        persistJournalSync();
        throw err;
      }
      appendCheckpoint(job, {
        event: 'RETRY_SCHEDULED',
        stepId: step.stepId,
        detail: `Attempt ${attempt} failed (${errMsg.slice(0, 140)}); retrying with backoff.`,
      });
      persistJournalSync();
      await sleep(800 * attempt);
    }
  }
}

export async function processUserQueue(uid: string): Promise<void> {
  if (activeWorkers.has(uid)) return;
  activeWorkers.add(uid);

  try {
    while (true) {
      const nowMs = Date.now();
      const candidates = Array.from(jobs.values())
        .filter((j) => {
          if (j.uid !== uid) return false;
          if (j.status === 'QUEUED') return true;
          if (j.status === 'RUNNING') {
            const lockExpired = !j.lockExpiresAt || new Date(j.lockExpiresAt).getTime() < nowMs;
            return lockExpired || j.workerLockId === PROCESS_WORKER_ID;
          }
          return false;
        })
        .sort((a, b) => {
          const pw = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
          return pw !== 0 ? pw : a.createdAt.localeCompare(b.createdAt);
        });

      const job = candidates[0];
      if (!job) break;

      job.status = 'RUNNING';
      job.workerLockId = PROCESS_WORKER_ID;
      job.lockExpiresAt = new Date(Date.now() + LOCK_TTL_MS).toISOString();
      appendCheckpoint(job, {
        event: 'CLAIMED',
        detail: `Worker ${PROCESS_WORKER_ID} claimed mission lease.`,
      });
      persistJournalSync();

      const approvedStepIds = new Set<string>();
      const preApproved = job.tasks.filter((t) => !t.requiresApproval).map((t) => t.stepId);
      for (const sid of preApproved) approvedStepIds.add(sid);

      while (job.status === 'RUNNING') {
        const runnable = getNextRunnableSteps(job);
        if (runnable.length === 0) {
          const hasFailure = job.tasks.some((t) => t.status === 'FAILED');
          const hasWaiting = job.tasks.some((t) => t.status === 'WAITING_FOR_APPROVAL');
          if (hasWaiting) {
            job.status = 'WAITING_FOR_APPROVAL';
          } else if (hasFailure) {
            job.status = 'FAILED';
          } else {
            job.status = 'COMPLETED';
            appendCheckpoint(job, {
              event: 'COMPLETED',
              detail: 'All mission steps completed cleanly.',
            });
          }
          job.workerLockId = null;
          job.lockExpiresAt = null;
          job.updatedAt = new Date().toISOString();
          persistJournalSync();
          break;
        }

        const needsApprovalStep = runnable.find((s) => s.requiresApproval && !approvedStepIds.has(s.stepId));
        if (needsApprovalStep && runnable.length === 1) {
          needsApprovalStep.status = 'WAITING_FOR_APPROVAL';
          needsApprovalStep.outputSummary = `Step "${needsApprovalStep.title}" requires operator approval before proceeding.`;
          job.status = 'WAITING_FOR_APPROVAL';
          job.approvalReason = needsApprovalStep.outputSummary;
          job.workerLockId = null;
          job.lockExpiresAt = null;
          appendCheckpoint(job, {
            event: 'WAITING_APPROVAL',
            stepId: needsApprovalStep.stepId,
            detail: needsApprovalStep.outputSummary,
          });
          persistJournalSync();
          break;
        }

        const batchToRun = runnable.filter((s) => !s.requiresApproval || approvedStepIds.has(s.stepId));
        if (batchToRun.length === 0) {
          const gateStep = runnable[0];
          gateStep.status = 'WAITING_FOR_APPROVAL';
          gateStep.outputSummary = `Step "${gateStep.title}" requires operator approval before proceeding.`;
          job.status = 'WAITING_FOR_APPROVAL';
          job.approvalReason = gateStep.outputSummary;
          job.workerLockId = null;
          job.lockExpiresAt = null;
          appendCheckpoint(job, {
            event: 'WAITING_APPROVAL',
            stepId: gateStep.stepId,
            detail: gateStep.outputSummary,
          });
          persistJournalSync();
          break;
        }

        for (const s of batchToRun) {
          s.status = 'RUNNING';
          appendCheckpoint(job, {
            event: 'STEP_STARTED',
            stepId: s.stepId,
            detail: `[${s.agentRole}] Started ${s.title}`,
          });
        }
        job.lockExpiresAt = new Date(Date.now() + LOCK_TTL_MS).toISOString();
        persistJournalSync();

        const priorOutputs = job.tasks
          .filter((t) => t.status === 'COMPLETED' && t.outputSummary)
          .map((t) => `[${t.agentRole}] ${t.outputSummary}`)
          .join('\n')
          .slice(-3500);

        const settled = await Promise.allSettled(
          batchToRun.map((step) =>
            runSingleStepWithRetry(job, step, approvedStepIds.has(step.stepId), priorOutputs)
          )
        );

        if ((job.status as string) === 'CANCELLED') {
          job.workerLockId = null;
          job.lockExpiresAt = null;
          persistJournalSync();
          break;
        }

        let anyFailed = false;
        let firstError = '';

        settled.forEach((outcome, index) => {
          const step = batchToRun[index];
          if (outcome.status === 'fulfilled') {
            const res = outcome.value;
            if (res.providerUsed) step.selectedProvider = res.providerUsed;
            if (res.modelUsed) step.selectedModel = res.modelUsed;
            if (Array.isArray(res.providerSwitches) && res.providerSwitches.length > 0) {
              job.providerSwitches = [...job.providerSwitches, ...res.providerSwitches].slice(-20);
              for (const sw of res.providerSwitches) {
                step.providerFailures = [
                  ...(step.providerFailures || []),
                  {
                    providerKey: sw.fromProvider,
                    model: step.selectedModel || 'auto',
                    status: sw.status,
                    error: sw.reason.slice(0, 200),
                    timestamp: sw.timestamp,
                  },
                ].slice(-12);
                appendCheckpoint(job, {
                  event: 'PROVIDER_SWITCH',
                  stepId: step.stepId,
                  provider: `${sw.fromProvider}->${sw.toProvider}`,
                  detail: `Failover ${sw.fromProvider} -> ${sw.toProvider} (${sw.status}: ${sw.reason})`,
                });
              }
            }

            if (res.status === 'WAITING_FOR_APPROVAL') {
              step.status = 'WAITING_FOR_APPROVAL';
              step.outputSummary = res.outputSummary;
              job.status = 'WAITING_FOR_APPROVAL';
              job.approvalReason = res.outputSummary;
              appendCheckpoint(job, {
                event: 'WAITING_APPROVAL',
                stepId: step.stepId,
                detail: res.outputSummary,
              });
            } else {
              step.status = 'COMPLETED';
              step.outputSummary = res.outputSummary;
              job.pendingArtifactBatches.push({
                batchId: `batch_${Date.now().toString(36)}_${step.stepId}`,
                stepId: step.stepId,
                agentRole: step.agentRole,
                artifacts: res.artifacts || {},
                outputSummary: res.outputSummary,
                createdAt: new Date().toISOString(),
              });
              appendCheckpoint(job, {
                event: 'STEP_COMPLETED',
                stepId: step.stepId,
                provider: res.providerUsed ? `${res.providerUsed}/${res.modelUsed || ''}` : undefined,
                detail: `[${step.agentRole}] Completed ${step.title}`,
              });
            }
          } else {
            anyFailed = true;
            const msg = outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
            firstError = firstError || msg;
            step.status = 'FAILED';
            step.outputSummary = msg;
            appendCheckpoint(job, {
              event: 'STEP_FAILED',
              stepId: step.stepId,
              detail: `[${step.agentRole}] Failed: ${msg}`,
            });
          }
        });

        job.updatedAt = new Date().toISOString();

        if (anyFailed) {
          job.status = 'FAILED';
          job.errorMessage = firstError;
          job.workerLockId = null;
          job.lockExpiresAt = null;
          persistJournalSync();
          break;
        }
        persistJournalSync();
      }
    }
  } finally {
    activeWorkers.delete(uid);
  }
}

export function enqueueBackgroundJob(input: {
  uid: string;
  missionId: string;
  businessId: string;
  objective: string;
  priority?: JobPriority;
  executionMode?: JobExecutionMode;
  businessContext: string;
  orgIdentity: string;
  tasks: PlannedTaskStep[];
  agentConfigs?: Array<{
    roleKey: string;
    preferredProvider: string;
    preferredModel: string;
    fallbackProvider?: string;
  }>;
  providerPriorities?: ProviderKey[];
  allowAutoFailover?: boolean;
  monthlyBudgetUsd?: number;
  analyticsContext?: Record<string, number>;
  autoStart?: boolean;
}): BackgroundMissionJob {
  const userJobs = Array.from(jobs.values()).filter(
    (j) => j.uid === input.uid && ['QUEUED', 'RUNNING', 'WAITING_FOR_APPROVAL'].includes(j.status)
  );
  if (userJobs.length >= 10) {
    throw new Error('Maximum of 10 active background jobs queued for your workspace.');
  }

  const now = new Date().toISOString();
  const jobId = `job_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const job: BackgroundMissionJob = {
    jobId,
    uid: input.uid,
    missionId: input.missionId,
    businessId: input.businessId,
    objective: input.objective,
    priority: input.priority || 'NORMAL',
    executionMode: input.executionMode || 'PARALLEL',
    status: 'QUEUED',
    businessContext: input.businessContext,
    orgIdentity: input.orgIdentity,
    tasks: input.tasks.map((t) => ({ ...t })),
    agentConfigs: input.agentConfigs || [],
    providerPriorities: input.providerPriorities,
    allowAutoFailover: input.allowAutoFailover ?? true,
    monthlyBudgetUsd: input.monthlyBudgetUsd ?? 0,
    analyticsContext: input.analyticsContext || {},
    approvalReason: '',
    errorMessage: '',
    retriesByStep: {},
    pendingArtifactBatches: [],
    acknowledgedBatchIds: [],
    checkpointVersion: 1,
    executionHistory: [
      {
        timestamp: now,
        event: 'ENQUEUED',
        detail: `Mission queued with ${input.tasks.length} step(s) [${input.priority || 'NORMAL'} / ${input.executionMode || 'PARALLEL'}].`,
      },
    ],
    providerSwitches: [],
    workerLockId: null,
    lockExpiresAt: null,
    createdAt: now,
    updatedAt: now,
  };

  jobs.set(jobId, job);
  persistJournalSync();
  if (input.autoStart !== false) {
    void processUserQueue(input.uid);
  }
  return job;
}

export function listBackgroundJobs(uid: string): BackgroundMissionJob[] {
  return Array.from(jobs.values())
    .filter((j) => j.uid === uid)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 25);
}

export function approveAndResumeJob(uid: string, jobId: string): BackgroundMissionJob {
  const job = jobs.get(jobId);
  if (!job || job.uid !== uid) {
    throw new Error('Background job not found.');
  }
  for (const t of job.tasks) {
    if (t.status === 'WAITING_FOR_APPROVAL' || t.status === 'FAILED') {
      t.requiresApproval = false;
      t.status = 'PENDING';
    }
  }
  job.status = 'QUEUED';
  job.approvalReason = '';
  job.errorMessage = '';
  job.workerLockId = null;
  job.lockExpiresAt = null;
  appendCheckpoint(job, {
    event: 'APPROVED_RESUMED',
    detail: 'Operator approved/resumed paused mission steps.',
  });
  persistJournalSync();
  void processUserQueue(uid);
  return job;
}

export function cancelBackgroundJob(uid: string, jobId: string): BackgroundMissionJob {
  const job = jobs.get(jobId);
  if (!job || job.uid !== uid) {
    throw new Error('Background job not found.');
  }
  job.status = 'CANCELLED';
  job.workerLockId = null;
  job.lockExpiresAt = null;
  appendCheckpoint(job, {
    event: 'CANCELLED',
    detail: 'Mission cancelled by operator.',
  });
  persistJournalSync();
  return job;
}

export function acknowledgeJobArtifacts(uid: string, jobId: string, batchIds: string[]): void {
  const job = jobs.get(jobId);
  if (!job || job.uid !== uid) return;
  const ackSet = new Set([...job.acknowledgedBatchIds, ...batchIds]);
  job.acknowledgedBatchIds = Array.from(ackSet);
  job.pendingArtifactBatches = job.pendingArtifactBatches.filter((b) => !ackSet.has(b.batchId));
  job.updatedAt = new Date().toISOString();
  persistJournalSync();
}

// Periodic cleanup of completed/cancelled jobs older than 6 hours
setInterval(() => {
  const cutoff = Date.now() - 6 * 60 * 60 * 1000;
  let changed = false;
  for (const [id, job] of jobs.entries()) {
    if (
      ['COMPLETED', 'FAILED', 'CANCELLED'].includes(job.status) &&
      new Date(job.updatedAt).getTime() < cutoff
    ) {
      jobs.delete(id);
      changed = true;
    }
  }
  if (changed) persistJournalSync();
}, 30 * 60 * 1000).unref();
