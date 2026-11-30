import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import fs from 'node:fs';
import nodemailer from 'nodemailer';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { rateLimit, requireAuth } from './server/auth.ts';
import {
  discoverAiProviderOptions,
  generateWithRouting,
  getProviderRegistrySnapshot,
  inspectIntegrationStatus,
  inspectProviderInventory,
  loadProviderRegistryFromDisk,
  runGroundedResearch,
  runStructuredInternetResearch,
  testProviderConnection,
  type AgentProviderPreference,
  type ProviderKey,
  type TaskCategory,
} from './server/aiProviders.ts';
import {
  runRecurringProviderDiscovery,
  startProviderDiscoveryScheduler,
} from './server/providerDiscovery.ts';
import {
  closeBrowserTab,
  controlBrowserTab,
  createBrowserTab,
  getBrowserActivitySummary,
  listBrowserTabs,
  listUserDownloads,
  navigateBrowserTab,
  openResearchTabs,
  searchWithBrowser,
} from './server/browserEngine.ts';
import {
  AGENT_CAPABILITIES_CATALOG,
  executeMissionStep,
  planAutonomousMission,
  type PlannedTaskStep,
} from './server/autonomyEngine.ts';
import {
  acknowledgeJobArtifacts,
  approveAndResumeJob,
  cancelBackgroundJob,
  enqueueBackgroundJob,
  listBackgroundJobs,
  recoverInterruptedJobs,
  type JobExecutionMode,
  type JobPriority,
} from './server/backgroundRunner.ts';
import {
  getLiveInfrastructureSnapshot,
  prepareDigitalIdentitySuite,
  researchFreeInfrastructure,
  runSelfConfigurationAudit,
  runSelfImprovementAudit,
  type InfraResearchCategory,
} from './server/selfConfig.ts';
import { assertSafePublicUrl } from './server/security.ts';

const PORT = Number(process.env.PORT) || 3000;

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Public liveness probe (no secrets exposed)
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'handshake-scout', timestamp: new Date().toISOString() });
  });

  // Credential & provider inventory (verified auth required, returns booleans/env names only — NEVER secret values)
  app.get('/api/providers/inventory', requireAuth, (_req, res) => {
    res.json({
      providers: inspectProviderInventory(),
      integrations: inspectIntegrationStatus(),
    });
  });

  app.post('/api/providers/test', requireAuth, rateLimit(20, 60_000), async (req, res) => {
    try {
      const { providerKey, customEndpoint, selectedModel } = req.body as {
        providerKey?: ProviderKey;
        customEndpoint?: string;
        selectedModel?: string;
      };
      if (!providerKey) {
        res.status(400).json({ error: 'providerKey is required.' });
        return;
      }
      const result = await testProviderConnection(providerKey, customEndpoint, selectedModel);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Provider test failed.' });
    }
  });

  app.get('/api/providers/discover', requireAuth, (_req, res) => {
    res.json({ candidates: discoverAiProviderOptions() });
  });

  app.get('/api/providers/models', requireAuth, (_req, res) => {
    res.json({
      ...getProviderRegistrySnapshot(),
      providers: inspectProviderInventory(),
    });
  });

  app.post('/api/providers/discover-refresh', requireAuth, rateLimit(8, 60_000), async (req, res) => {
    try {
      const { verifyDocsWithBrowser } = req.body as { verifyDocsWithBrowser?: boolean };
      const result = await runRecurringProviderDiscovery({
        uid: req.authUser!.uid,
        verifyDocsWithBrowser: Boolean(verifyDocsWithBrowser),
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Recurring provider discovery failed.',
      });
    }
  });

  app.get('/api/agents/catalog', requireAuth, (_req, res) => {
    res.json({ agents: AGENT_CAPABILITIES_CATALOG });
  });

  // Grounded Intelligence Research (supports optional structured finding extraction + fallback)
  app.post('/api/intelligence/research', requireAuth, rateLimit(15, 60_000), async (req, res) => {
    try {
      const { query, systemInstruction, structured, providerPriorities, allowAutoFailover, monthlyBudgetUsd } =
        req.body as {
          query?: string;
          systemInstruction?: string;
          structured?: boolean;
          providerPriorities?: ProviderKey[];
          allowAutoFailover?: boolean;
          monthlyBudgetUsd?: number;
        };
      if (!query || typeof query !== 'string' || !query.trim()) {
        res.status(400).json({ error: 'query is required.' });
        return;
      }
      const trimmed = query.trim().slice(0, 2000);
      const researchOpts = {
        uid: req.authUser!.uid,
        providerPriorities,
        allowAutoFailover,
        monthlyBudgetUsd: typeof monthlyBudgetUsd === 'number' ? monthlyBudgetUsd : 0,
      };
      const result = structured
        ? await runStructuredInternetResearch(trimmed, systemInstruction, researchOpts)
        : await runGroundedResearch(trimmed, systemInstruction, researchOpts);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Research failed.' });
    }
  });

  // General Routed AI Generation (used by Content Studio, Campaign Manager, Outreach Composer)
  app.post('/api/ai/generate', requireAuth, rateLimit(30, 60_000), async (req, res) => {
    try {
      const {
        prompt,
        systemInstruction,
        preferredProvider,
        preferredModel,
        fallbackProvider,
        providerPriorities,
        taskCategory,
        allowAutoFailover,
        monthlyBudgetUsd,
      } = req.body as {
        prompt?: string;
        systemInstruction?: string;
        preferredProvider?: AgentProviderPreference;
        preferredModel?: string;
        fallbackProvider?: ProviderKey;
        providerPriorities?: ProviderKey[];
        taskCategory?: TaskCategory;
        allowAutoFailover?: boolean;
        monthlyBudgetUsd?: number;
      };
      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'prompt is required.' });
        return;
      }
      const result = await generateWithRouting({
        prompt: prompt.trim().slice(0, 12000),
        systemInstruction: systemInstruction?.slice(0, 4000),
        preferredProvider,
        preferredModel,
        fallbackProvider,
        providerPriorities,
        taskCategory,
        allowAutoFailover,
        monthlyBudgetUsd: typeof monthlyBudgetUsd === 'number' ? monthlyBudgetUsd : 0,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'AI generation failed.' });
    }
  });

  // Autonomy Engine: Plan & Execute Steps
  app.post('/api/autonomy/plan', requireAuth, rateLimit(15, 60_000), async (req, res) => {
    try {
      const {
        objective,
        businessContext,
        memoryContext,
        orgIdentity,
        preferredProvider,
        preferredModel,
        fallbackProvider,
        providerPriorities,
        allowAutoFailover,
        monthlyBudgetUsd,
      } = req.body as {
        objective?: string;
        businessContext?: string;
        memoryContext?: string;
        orgIdentity?: string;
        preferredProvider?: AgentProviderPreference;
        preferredModel?: string;
        fallbackProvider?: ProviderKey;
        providerPriorities?: ProviderKey[];
        allowAutoFailover?: boolean;
        monthlyBudgetUsd?: number;
      };
      if (!objective || typeof objective !== 'string' || !objective.trim()) {
        res.status(400).json({ error: 'objective is required.' });
        return;
      }
      const plan = await planAutonomousMission({
        objective: objective.trim().slice(0, 2000),
        businessContext: String(businessContext || '').slice(0, 4000),
        memoryContext: String(memoryContext || '').slice(0, 4000),
        orgIdentity: String(orgIdentity || '').slice(0, 2000),
        preferredProvider,
        preferredModel,
        fallbackProvider,
        providerPriorities,
        allowAutoFailover,
        monthlyBudgetUsd: typeof monthlyBudgetUsd === 'number' ? monthlyBudgetUsd : 0,
      });
      res.json(plan);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Planning failed.' });
    }
  });

  app.post('/api/autonomy/execute-step', requireAuth, rateLimit(25, 60_000), async (req, res) => {
    try {
      const uid = req.authUser!.uid;
      const {
        objective,
        step,
        businessContext,
        orgIdentity,
        priorStepOutputs,
        approved,
        preferredProvider,
        preferredModel,
        fallbackProvider,
        providerPriorities,
        allowAutoFailover,
        monthlyBudgetUsd,
        analyticsContext,
      } = req.body as {
        objective?: string;
        step?: PlannedTaskStep;
        businessContext?: string;
        orgIdentity?: string;
        priorStepOutputs?: string;
        approved?: boolean;
        preferredProvider?: AgentProviderPreference;
        preferredModel?: string;
        fallbackProvider?: ProviderKey;
        providerPriorities?: ProviderKey[];
        allowAutoFailover?: boolean;
        monthlyBudgetUsd?: number;
        analyticsContext?: Record<string, number>;
      };

      if (!objective || !step) {
        res.status(400).json({ error: 'objective and step are required.' });
        return;
      }

      const result = await executeMissionStep({
        uid,
        objective,
        step,
        businessContext: String(businessContext || ''),
        orgIdentity: String(orgIdentity || ''),
        priorStepOutputs: String(priorStepOutputs || ''),
        approved: Boolean(approved),
        preferredProvider,
        preferredModel,
        fallbackProvider,
        providerPriorities,
        allowAutoFailover,
        monthlyBudgetUsd: typeof monthlyBudgetUsd === 'number' ? monthlyBudgetUsd : 0,
        analyticsContext,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Step execution failed.' });
    }
  });

  // Server-Side Background Autonomy Job Queue (Durable Journal, Priority, Parallel Steps, Retries, Approvals)
  app.get('/api/autonomy/jobs', requireAuth, (req, res) => {
    res.json({ jobs: listBackgroundJobs(req.authUser!.uid) });
  });

  app.post('/api/autonomy/jobs', requireAuth, rateLimit(20, 60_000), (req, res) => {
    try {
      const uid = req.authUser!.uid;
      const {
        missionId,
        businessId,
        objective,
        priority,
        executionMode,
        businessContext,
        orgIdentity,
        tasks,
        agentConfigs,
        providerPriorities,
        allowAutoFailover,
        monthlyBudgetUsd,
        analyticsContext,
      } = req.body as {
        missionId?: string;
        businessId?: string;
        objective?: string;
        priority?: JobPriority;
        executionMode?: JobExecutionMode;
        businessContext?: string;
        orgIdentity?: string;
        tasks?: PlannedTaskStep[];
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
      };

      if (!missionId || !objective || !Array.isArray(tasks) || tasks.length === 0) {
        res.status(400).json({ error: 'missionId, objective, and non-empty tasks array are required.' });
        return;
      }

      const job = enqueueBackgroundJob({
        uid,
        missionId,
        businessId: String(businessId || ''),
        objective: String(objective).slice(0, 2000),
        priority,
        executionMode,
        businessContext: String(businessContext || ''),
        orgIdentity: String(orgIdentity || ''),
        tasks,
        agentConfigs,
        providerPriorities,
        allowAutoFailover,
        monthlyBudgetUsd: typeof monthlyBudgetUsd === 'number' ? monthlyBudgetUsd : 0,
        analyticsContext,
      });

      res.json({ job });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to enqueue job.' });
    }
  });

  app.post('/api/autonomy/jobs/:jobId/approve', requireAuth, (req, res) => {
    try {
      const job = approveAndResumeJob(req.authUser!.uid, String(req.params.jobId));
      res.json({ job });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Job not found.' });
    }
  });

  app.post('/api/autonomy/jobs/:jobId/cancel', requireAuth, (req, res) => {
    try {
      const job = cancelBackgroundJob(req.authUser!.uid, String(req.params.jobId));
      res.json({ job });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Job not found.' });
    }
  });

  app.post('/api/autonomy/jobs/:jobId/ack', requireAuth, (req, res) => {
    const { batchIds } = req.body as { batchIds?: string[] };
    if (Array.isArray(batchIds) && batchIds.length > 0) {
      acknowledgeJobArtifacts(req.authUser!.uid, String(req.params.jobId), batchIds);
    }
    res.json({ ok: true });
  });

  // Real Playwright Chromium Browser Workspace Routes
  app.get('/api/browser/tabs', requireAuth, async (req, res) => {
    try {
      const state = await listBrowserTabs(req.authUser!.uid);
      res.json({ ...state, downloads: listUserDownloads(req.authUser!.uid) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Browser session error.' });
    }
  });

  app.post('/api/browser/tabs', requireAuth, rateLimit(20, 60_000), async (req, res) => {
    try {
      const { url } = req.body as { url?: string };
      const snapshot = await createBrowserTab(req.authUser!.uid, url);
      res.json(snapshot);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create tab.' });
    }
  });

  app.delete('/api/browser/tabs/:tabId', requireAuth, async (req, res) => {
    try {
      await closeBrowserTab(req.authUser!.uid, String(req.params.tabId));
      const state = await listBrowserTabs(req.authUser!.uid);
      res.json(state);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to close tab.' });
    }
  });

  app.post('/api/browser/navigate', requireAuth, rateLimit(30, 60_000), async (req, res) => {
    try {
      const { tabId, url } = req.body as { tabId?: string; url?: string };
      if (!url || typeof url !== 'string' || !url.trim()) {
        res.status(400).json({ error: 'url is required.' });
        return;
      }
      const snapshot = await navigateBrowserTab(req.authUser!.uid, tabId, url);
      res.json(snapshot);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Navigation failed.' });
    }
  });

  app.post('/api/browser/search', requireAuth, rateLimit(25, 60_000), async (req, res) => {
    try {
      const { tabId, query } = req.body as { tabId?: string; query?: string };
      if (!query || typeof query !== 'string' || !query.trim()) {
        res.status(400).json({ error: 'query is required.' });
        return;
      }
      const snapshot = await searchWithBrowser(req.authUser!.uid, tabId, query);
      res.json(snapshot);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Browser search failed.' });
    }
  });

  app.post('/api/browser/action', requireAuth, rateLimit(60, 60_000), async (req, res) => {
    try {
      const { tabId, command } = req.body as {
        tabId?: string;
        command?: Parameters<typeof controlBrowserTab>[2];
      };
      if (!tabId || !command) {
        res.status(400).json({ error: 'tabId and command are required.' });
        return;
      }
      const snapshot = await controlBrowserTab(req.authUser!.uid, tabId, command);
      res.json(snapshot);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Browser action failed.' });
    }
  });

  // Browser-based documentation & registration inspection across multiple tabs
  app.post('/api/browser/inspect-docs', requireAuth, rateLimit(15, 60_000), async (req, res) => {
    try {
      const { urls } = req.body as { urls?: string[] };
      if (!Array.isArray(urls) || urls.length === 0) {
        res.status(400).json({ error: 'urls array is required.' });
        return;
      }
      const results = await openResearchTabs(req.authUser!.uid, urls.slice(0, 3));
      res.json({ results });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Documentation inspection failed.' });
    }
  });

  app.get('/api/browser/activity', requireAuth, (req, res) => {
    res.json(getBrowserActivitySummary(req.authUser!.uid));
  });

  // Live Infrastructure Telemetry & 14-Var Env Config Audit (no secrets ever returned)
  app.get('/api/infra/status', requireAuth, (_req, res) => {
    res.json({
      snapshot: getLiveInfrastructureSnapshot(),
      providers: inspectProviderInventory(),
      integrations: inspectIntegrationStatus(),
    });
  });

  // Self-Configuration Engine: Live Env & Connectivity Audit
  app.post('/api/self-config/audit', requireAuth, rateLimit(10, 60_000), async (_req, res) => {
    try {
      const result = await runSelfConfigurationAudit();
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Self-configuration audit failed.' });
    }
  });

  // Autonomous Free Infrastructure Research (Grounded Search + Optional Chromium Docs Inspection)
  app.post('/api/self-config/research-infra', requireAuth, rateLimit(10, 60_000), async (req, res) => {
    try {
      const {
        category,
        customQuery,
        openTopDocsInBrowser,
        preferredProvider,
        preferredModel,
        fallbackProvider,
        providerPriorities,
        allowAutoFailover,
      } = req.body as {
        category?: InfraResearchCategory;
        customQuery?: string;
        openTopDocsInBrowser?: boolean;
        preferredProvider?: AgentProviderPreference;
        preferredModel?: string;
        fallbackProvider?: ProviderKey;
        providerPriorities?: ProviderKey[];
        allowAutoFailover?: boolean;
      };
      const result = await researchFreeInfrastructure({
        uid: req.authUser!.uid,
        category: category || 'ALL',
        customQuery: customQuery?.slice(0, 600),
        openTopDocsInBrowser: Boolean(openTopDocsInBrowser),
        preferredProvider,
        preferredModel,
        fallbackProvider,
        providerPriorities,
        allowAutoFailover,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Infrastructure research failed.' });
    }
  });

  // Self-Improvement & Zero-Budget Reliability Audit
  app.post('/api/self-config/self-improve', requireAuth, rateLimit(10, 60_000), async (req, res) => {
    try {
      const body = req.body as Partial<{
        monthlyBudgetUsd: number;
        providersCount: number;
        operationalProvidersCount: number;
        registeredToolsCount: number;
        activeAccountsCount: number;
        leadsCount: number;
        missionsCount: number;
        preferredProvider: AgentProviderPreference;
        preferredModel: string;
        fallbackProvider: ProviderKey;
        providerPriorities: ProviderKey[];
        allowAutoFailover: boolean;
      }>;
      const result = await runSelfImprovementAudit({
        monthlyBudgetUsd: Number(body.monthlyBudgetUsd) || 0,
        providersCount: Number(body.providersCount) || inspectProviderInventory().length,
        operationalProvidersCount: Number(body.operationalProvidersCount) || 0,
        registeredToolsCount: Number(body.registeredToolsCount) || 0,
        activeAccountsCount: Number(body.activeAccountsCount) || 0,
        leadsCount: Number(body.leadsCount) || 0,
        missionsCount: Number(body.missionsCount) || 0,
        preferredProvider: body.preferredProvider,
        preferredModel: body.preferredModel,
        fallbackProvider: body.fallbackProvider,
        providerPriorities: body.providerPriorities,
        allowAutoFailover: body.allowAutoFailover,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Self-improvement audit failed.' });
    }
  });

  // Digital Identity Suite Blueprint Generator (6 Core Presence Accounts)
  app.post('/api/identity/prepare-suite', requireAuth, rateLimit(10, 60_000), async (req, res) => {
    try {
      const {
        orgName,
        officialEmail,
        websiteUrl,
        socialAccounts,
        contactInfo,
        transparencyDisclosure,
        businessContext,
        preferredProvider,
        preferredModel,
        fallbackProvider,
        providerPriorities,
        allowAutoFailover,
      } = req.body as {
        orgName?: string;
        officialEmail?: string;
        websiteUrl?: string;
        socialAccounts?: string[];
        contactInfo?: string;
        transparencyDisclosure?: string;
        businessContext?: string;
        preferredProvider?: AgentProviderPreference;
        preferredModel?: string;
        fallbackProvider?: ProviderKey;
        providerPriorities?: ProviderKey[];
        allowAutoFailover?: boolean;
      };
      const result = await prepareDigitalIdentitySuite({
        orgName: String(orgName || 'Handshake Scout').slice(0, 120),
        officialEmail: officialEmail?.slice(0, 200),
        websiteUrl: websiteUrl?.slice(0, 500),
        socialAccounts: Array.isArray(socialAccounts) ? socialAccounts.slice(0, 15) : undefined,
        contactInfo: contactInfo?.slice(0, 500),
        transparencyDisclosure: String(
          transparencyDisclosure ||
            'Operated by Handshake Scout, an autonomous AI digital growth representative.'
        ).slice(0, 600),
        businessContext: String(businessContext || 'Handshake flexible staffing marketplace').slice(0, 2000),
        preferredProvider,
        preferredModel,
        fallbackProvider,
        providerPriorities,
        allowAutoFailover,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Identity suite generation failed.' });
    }
  });

  // Real Outreach Dispatch (SMTP via nodemailer or Webhook if configured; honest missing-config response otherwise)
  app.post('/api/outreach/dispatch', requireAuth, rateLimit(15, 60_000), async (req, res) => {
    try {
      const { recipient, subject, body, channel, leadId } = req.body as {
        recipient?: string;
        subject?: string;
        body?: string;
        channel?: string;
        leadId?: string;
      };
      if (!subject || !body) {
        res.status(400).json({ error: 'subject and body are required.' });
        return;
      }

      const smtpHost = process.env.SMTP_HOST?.trim();
      const smtpUser = process.env.SMTP_USER?.trim();
      const smtpPass = process.env.SMTP_PASS?.trim();
      const smtpPort = Number(process.env.SMTP_PORT?.trim() || 587);
      const smtpFrom = process.env.SMTP_FROM?.trim() || smtpUser;

      if (
        smtpHost &&
        smtpUser &&
        smtpPass &&
        recipient &&
        recipient.includes('@') &&
        (!channel || channel === 'EMAIL')
      ) {
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port: Number.isFinite(smtpPort) ? smtpPort : 587,
          secure: smtpPort === 465,
          auth: { user: smtpUser, pass: smtpPass },
        });
        const info = await transporter.sendMail({
          from: smtpFrom,
          to: recipient.trim(),
          subject: subject.trim(),
          text: body.trim(),
        });
        res.json({ dispatched: true, method: 'SMTP', messageId: info.messageId });
        return;
      }

      const webhookUrl = process.env.OUTREACH_WEBHOOK_URL?.trim();
      if (webhookUrl) {
        await assertSafePublicUrl(webhookUrl);
        const hookResp = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipient,
            subject,
            body,
            channel,
            leadId,
            senderOrganization: 'Handshake Scout',
            operatorEmail: req.authUser?.email,
            timestamp: new Date().toISOString(),
          }),
          signal: AbortSignal.timeout(15000),
        });
        if (!hookResp.ok) {
          throw new Error(`Outreach webhook returned HTTP ${hookResp.status}`);
        }
        res.json({ dispatched: true, method: 'OUTREACH_WEBHOOK_URL' });
        return;
      }

      res.json({
        dispatched: false,
        missingEnvVars: ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'OUTREACH_WEBHOOK_URL'],
        message:
          'Automated dispatch is not configured (missing SMTP_* credentials or OUTREACH_WEBHOOK_URL). Use Open Mail App or copy the approved message.',
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Outreach dispatch error.' });
    }
  });

  // Serve Vite in development, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  // Restore persisted Supporting Model Registry, telemetry, & circuit breakers before job recovery
  loadProviderRegistryFromDisk();

  // Recover any interrupted persisted background missions from disk journal
  const recovered = recoverInterruptedJobs();
  if (recovered.length > 0) {
    console.log(`Recovered ${recovered.length} persisted background job(s) from disk journal.`);
  }

  // Start recurring zero-cost provider & model catalog discovery (5s after boot, then every 6h)
  startProviderDiscoveryScheduler();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Handshake Scout server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
