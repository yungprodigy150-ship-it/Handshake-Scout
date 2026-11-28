import type { ProviderKey } from './aiProviders.ts';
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
  agentConfigs: Array<{ roleKey: string; preferredProvider: string; preferredModel: string }>;
  analyticsContext: Record<string, number>;
  approvalReason: string;
  errorMessage: string;
  retriesByStep: Record<string, number>;
  pendingArtifactBatches: QueuedArtifactBatch[];
  acknowledgedBatchIds: string[];
  createdAt: string;
  updatedAt: string;
}

const PRIORITY_WEIGHT: Record<JobPriority, number> = {
  CRITICAL: 4,
  HIGH: 3,
  NORMAL: 2,
  LOW: 1,
};

const jobs = new Map<string, BackgroundMissionJob>();
const activeWorkers = new Set<string>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
  let attempt = 0;

  while (true) {
    try {
      const cfg = job.agentConfigs.find((a) => a.roleKey === step.agentRole);
      return await executeMissionStep({
        uid: job.uid,
        objective: job.objective,
        step,
        businessContext: job.businessContext,
        orgIdentity: job.orgIdentity,
        priorStepOutputs: priorOutputs,
        approved: approvedForStep || !step.requiresApproval,
        preferredProvider: (cfg?.preferredProvider as ProviderKey) || 'gemini',
        preferredModel: cfg?.preferredModel || 'gemini-4-hydrogen',
        analyticsContext: job.analyticsContext,
      });
    } catch (err) {
      attempt += 1;
      job.retriesByStep[step.stepId] = attempt;
      if (attempt > maxRetries) {
        throw err;
      }
      await sleep(1200 * attempt);
    }
  }
}

async function processUserQueue(uid: string): Promise<void> {
  if (activeWorkers.has(uid)) return;
  activeWorkers.add(uid);

  try {
    while (true) {
      const candidates = Array.from(jobs.values())
        .filter((j) => j.uid === uid && (j.status === 'QUEUED' || j.status === 'RUNNING'))
        .sort((a, b) => {
          const pw = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
          return pw !== 0 ? pw : a.createdAt.localeCompare(b.createdAt);
        });

      const job = candidates[0];
      if (!job) break;

      job.status = 'RUNNING';
      job.updatedAt = new Date().toISOString();

      let approvedStepIds = new Set<string>();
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
          }
          job.updatedAt = new Date().toISOString();
          break;
        }

        // Pause cleanly if any runnable step still needs operator approval
        const needsApprovalStep = runnable.find((s) => s.requiresApproval && !approvedStepIds.has(s.stepId));
        if (needsApprovalStep && runnable.length === 1) {
          needsApprovalStep.status = 'WAITING_FOR_APPROVAL';
          needsApprovalStep.outputSummary = `Step "${needsApprovalStep.title}" requires operator approval before proceeding.`;
          job.status = 'WAITING_FOR_APPROVAL';
          job.approvalReason = needsApprovalStep.outputSummary;
          job.updatedAt = new Date().toISOString();
          break;
        }

        const batchToRun = runnable.filter((s) => !s.requiresApproval || approvedStepIds.has(s.stepId));
        if (batchToRun.length === 0) {
          // Only approval-gated steps remain
          const gateStep = runnable[0];
          gateStep.status = 'WAITING_FOR_APPROVAL';
          gateStep.outputSummary = `Step "${gateStep.title}" requires operator approval before proceeding.`;
          job.status = 'WAITING_FOR_APPROVAL';
          job.approvalReason = gateStep.outputSummary;
          job.updatedAt = new Date().toISOString();
          break;
        }

        for (const s of batchToRun) {
          s.status = 'RUNNING';
        }
        job.updatedAt = new Date().toISOString();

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
          break;
        }

        let anyFailed = false;
        let firstError = '';

        settled.forEach((outcome, index) => {
          const step = batchToRun[index];
          if (outcome.status === 'fulfilled') {
            const res = outcome.value;
            if (res.status === 'WAITING_FOR_APPROVAL') {
              step.status = 'WAITING_FOR_APPROVAL';
              step.outputSummary = res.outputSummary;
              job.status = 'WAITING_FOR_APPROVAL';
              job.approvalReason = res.outputSummary;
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
            }
          } else {
            anyFailed = true;
            const msg = outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
            firstError = firstError || msg;
            step.status = 'FAILED';
            step.outputSummary = msg;
          }
        });

        job.updatedAt = new Date().toISOString();

        if (anyFailed) {
          job.status = 'FAILED';
          job.errorMessage = firstError;
          break;
        }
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
  agentConfigs?: Array<{ roleKey: string; preferredProvider: string; preferredModel: string }>;
  analyticsContext?: Record<string, number>;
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
    analyticsContext: input.analyticsContext || {},
    approvalReason: '',
    errorMessage: '',
    retriesByStep: {},
    pendingArtifactBatches: [],
    acknowledgedBatchIds: [],
    createdAt: now,
    updatedAt: now,
  };

  jobs.set(jobId, job);
  void processUserQueue(input.uid);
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
  job.updatedAt = new Date().toISOString();
  void processUserQueue(uid);
  return job;
}

export function cancelBackgroundJob(uid: string, jobId: string): BackgroundMissionJob {
  const job = jobs.get(jobId);
  if (!job || job.uid !== uid) {
    throw new Error('Background job not found.');
  }
  job.status = 'CANCELLED';
  job.updatedAt = new Date().toISOString();
  return job;
}

export function acknowledgeJobArtifacts(uid: string, jobId: string, batchIds: string[]): void {
  const job = jobs.get(jobId);
  if (!job || job.uid !== uid) return;
  const ackSet = new Set([...job.acknowledgedBatchIds, ...batchIds]);
  job.acknowledgedBatchIds = Array.from(ackSet);
  job.pendingArtifactBatches = job.pendingArtifactBatches.filter((b) => !ackSet.has(b.batchId));
}

// Periodic cleanup of completed/cancelled jobs older than 6 hours
setInterval(() => {
  const cutoff = Date.now() - 6 * 60 * 60 * 1000;
  for (const [id, job] of jobs.entries()) {
    if (
      ['COMPLETED', 'FAILED', 'CANCELLED'].includes(job.status) &&
      new Date(job.updatedAt).getTime() < cutoff
    ) {
      jobs.delete(id);
    }
  }
}, 30 * 60 * 1000).unref();
