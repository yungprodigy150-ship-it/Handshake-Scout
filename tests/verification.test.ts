import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import {
  classifyProviderError,
  discoverAiProviderOptions,
  extractJsonFromModelOutput,
  extractRateLimitInfo,
  generateWithRouting,
  getCircuitBreakerSnapshot,
  getProviderDiscoveries,
  getSupportingModels,
  inspectAllEnvConfigs,
  inspectProviderInventory,
  loadProviderRegistryFromDisk,
  persistProviderRegistrySync,
  ProviderRequestError,
  resetProviderCircuitBreaker,
  resetProviderRegistryForTesting,
  setProviderRegistryPath,
  testProviderConnection,
  type ProviderKey,
} from '../server/aiProviders.ts';
import { requireAuth } from '../server/auth.ts';
import {
  enqueueBackgroundJob,
  listBackgroundJobs,
  recoverInterruptedJobs,
  resetBackgroundRunnerForTesting,
  setBackgroundJournalPath,
  setStepExecutorForTesting,
} from '../server/backgroundRunner.ts';
import {
  checkBrowserEngineHealth,
  closeBrowserTab,
  createBrowserTab,
  navigateBrowserTab,
  shutdownBrowserEngine,
} from '../server/browserEngine.ts';
import { runRecurringProviderDiscovery } from '../server/providerDiscovery.ts';
import { assertSafePublicUrl } from '../server/security.ts';

describe('Handshake Scout Backend, Security & Runtime Verification', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'handshake-scout-verify-'));
  const journalPath = path.join(tempRoot, 'background-jobs.json');
  const registryPath = path.join(tempRoot, 'provider-registry.json');

  before(() => {
    setProviderRegistryPath(registryPath);
    resetProviderRegistryForTesting(true);
    resetProviderCircuitBreaker();
    setBackgroundJournalPath(journalPath);
    resetBackgroundRunnerForTesting();
  });

  after(async () => {
    setStepExecutorForTesting(null);
    resetBackgroundRunnerForTesting();
    resetProviderCircuitBreaker();
    await shutdownBrowserEngine();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  test('Test 1: AI error classification, rate-limit headers, JSON extractor, circuit breaker failover & zero-budget guardrail', async () => {
    resetProviderCircuitBreaker();

    // Error classification checks
    const authErr = classifyProviderError(401, 'Invalid API key');
    assert.equal(authErr.classification, 'AUTH_FAILED');
    assert.equal(authErr.retryable, false);

    const quotaErr = classifyProviderError(429, 'You exceeded your current quota, please check billing');
    assert.equal(quotaErr.classification, 'QUOTA_EXHAUSTED');
    assert.equal(quotaErr.retryable, false);

    const rateErr = classifyProviderError(429, 'Too many requests: requests per minute reached', {
      'retry-after': '12',
      'x-ratelimit-remaining-requests': '0',
      'x-ratelimit-limit-requests': '30',
      'x-ratelimit-remaining-tokens': '1400',
      'x-ratelimit-reset-requests': '12s',
    });
    assert.equal(rateErr.classification, 'RATE_LIMITED');
    assert.equal(rateErr.retryable, false);
    assert.equal(rateErr.retryAfterMs, 12000);
    assert.match(rateErr.rateLimitInfo || '', /Requests remaining: 0\/30/);
    assert.match(rateErr.rateLimitInfo || '', /Tokens remaining: 1400/);

    const degradedErr = classifyProviderError(503, 'Service unavailable upstream');
    assert.equal(degradedErr.classification, 'DEGRADED');
    assert.equal(degradedErr.retryable, true);

    // Rate-limit header helper standalone check
    const extractedHeaders = extractRateLimitInfo({
      'Retry-After': '5',
      'X-RateLimit-Remaining': '4',
      'X-RateLimit-Limit': '20',
    });
    assert.equal(extractedHeaders.retryAfterMs, 5000);
    assert.match(extractedHeaders.rateLimitInfo || '', /Requests remaining: 4\/20/);

    // JSON extraction from fenced markdown & prose wrapper
    const parsedJson = extractJsonFromModelOutput<{ ok: boolean; count: number }>(
      'Here is the structured result:\n```json\n{"ok": true, "count": 3}\n```\nDone.'
    );
    assert.deepEqual(parsedJson, { ok: true, count: 3 });

    // Multi-provider failover: gemini (RATE_LIMITED) -> groq (AUTH_FAILED) -> openrouter (HEALTHY)
    const calledProviders: ProviderKey[] = [];
    const failoverResult = await generateWithRouting({
      prompt: 'Plan outreach targets for Handshake Ghana.',
      preferredProvider: 'gemini',
      fallbackProvider: 'groq',
      providerPriorities: ['gemini', 'groq', 'openrouter', 'huggingface', 'ollama', 'openai_compatible'],
      allowAutoFailover: true,
      monthlyBudgetUsd: 0,
      providerExecutor: async (input) => {
        calledProviders.push(input.providerKey);
        if (input.providerKey === 'gemini') {
          throw new ProviderRequestError('Gemini 429 resource_exhausted', {
            statusCode: 429,
            classification: 'RATE_LIMITED',
            retryable: false,
            retryAfterMs: 60_000,
          });
        }
        if (input.providerKey === 'groq') {
          throw new ProviderRequestError('Groq 401 unauthorized', {
            statusCode: 401,
            classification: 'AUTH_FAILED',
            retryable: false,
          });
        }
        if (input.providerKey === 'openrouter') {
          return {
            text: '{"plan":"ready"}',
            modelUsed: 'meta-llama/llama-3.3-70b-instruct:free',
            usageInfo: 'Last call: 42 tokens',
          };
        }
        throw new Error(`Unexpected provider call: ${input.providerKey}`);
      },
    });

    assert.deepEqual(calledProviders, ['gemini', 'groq', 'openrouter']);
    assert.equal(failoverResult.providerUsed, 'openrouter');
    assert.equal(failoverResult.usedFallback, true);
    assert.equal(failoverResult.estimatedCostUsd, 0);
    assert.equal(failoverResult.providerSwitches.length, 2);
    assert.equal(failoverResult.providerSwitches[0].fromProvider, 'gemini');
    assert.equal(failoverResult.providerSwitches[0].toProvider, 'groq');
    assert.equal(failoverResult.providerSwitches[0].status, 'RATE_LIMITED');
    assert.equal(failoverResult.providerSwitches[1].fromProvider, 'groq');
    assert.equal(failoverResult.providerSwitches[1].toProvider, 'openrouter');
    assert.equal(failoverResult.providerSwitches[1].status, 'AUTH_FAILED');

    const snapshotAfterFirst = getCircuitBreakerSnapshot();
    assert.equal(snapshotAfterFirst.gemini.state, 'OPEN');
    assert.equal(snapshotAfterFirst.groq.state, 'OPEN');
    assert.equal(snapshotAfterFirst.openrouter.state, 'CLOSED');

    // Subsequent call skips OPEN circuits (gemini, groq) and goes straight to openrouter
    const secondCallProviders: ProviderKey[] = [];
    const secondResult = await generateWithRouting({
      prompt: 'Second mission check',
      preferredProvider: 'gemini',
      fallbackProvider: 'groq',
      providerPriorities: ['gemini', 'groq', 'openrouter'],
      allowAutoFailover: true,
      monthlyBudgetUsd: 0,
      providerExecutor: async (input) => {
        secondCallProviders.push(input.providerKey);
        return {
          text: 'Second run ok',
          modelUsed: 'meta-llama/llama-3.3-70b-instruct:free',
        };
      },
    });
    assert.deepEqual(secondCallProviders, ['openrouter']);
    assert.equal(secondResult.providerUsed, 'openrouter');

    // Zero-budget guardrail blocks UNVERIFIED / non-free default provider (openai_compatible) when credentials exist
    resetProviderCircuitBreaker();
    const prevCompatUrl = process.env.OPENAI_COMPATIBLE_BASE_URL;
    const prevCompatKey = process.env.OPENAI_COMPATIBLE_API_KEY;
    process.env.OPENAI_COMPATIBLE_BASE_URL = 'https://api.example-llm.test/v1';
    process.env.OPENAI_COMPATIBLE_API_KEY = 'test_key_1234567890';
    try {
      await assert.rejects(
        () =>
          generateWithRouting({
            prompt: 'Should be blocked by zero budget',
            preferredProvider: 'openai_compatible',
            allowAutoFailover: false,
            monthlyBudgetUsd: 0,
          }),
        /Zero-budget guardrail blocked non-free provider "openai_compatible"|All configured .*AI providers failed|No AI provider credentials configured/i
      );
    } finally {
      if (prevCompatUrl === undefined) delete process.env.OPENAI_COMPATIBLE_BASE_URL;
      else process.env.OPENAI_COMPATIBLE_BASE_URL = prevCompatUrl;
      if (prevCompatKey === undefined) delete process.env.OPENAI_COMPATIBLE_API_KEY;
      else process.env.OPENAI_COMPATIBLE_API_KEY = prevCompatKey;
    }

    resetProviderCircuitBreaker();
  });

  test('Test 2: Durable background runner journal persistence & restart recovery without duplicating completed steps', async () => {
    resetBackgroundRunnerForTesting();

    const job = enqueueBackgroundJob({
      uid: 'verify_user_1',
      missionId: 'mission_verify_1',
      businessId: 'biz_handshake',
      objective: 'Verify restart-safe multi-step background mission execution',
      priority: 'HIGH',
      executionMode: 'SEQUENTIAL',
      businessContext: 'Handshake Ghana flexible staffing',
      orgIdentity: 'Handshake Scout',
      autoStart: false,
      tasks: [
        {
          stepId: 'step_1',
          agentRole: 'RESEARCH',
          title: 'Completed prior step',
          actionType: 'SEARCH_GROUNDING',
          targetQueryOrUrl: 'Handshake Ghana flexible workers',
          rationale: 'Prior research step already completed before restart',
          status: 'COMPLETED',
          requiresApproval: false,
          outputSummary: 'Already completed before restart',
        },
        {
          stepId: 'step_2',
          agentRole: 'CONTENT',
          title: 'Interrupted active step',
          actionType: 'CONTENT_GENERATE',
          targetQueryOrUrl: 'Draft Handshake recruitment post',
          rationale: 'Resume interrupted content step cleanly',
          status: 'RUNNING',
          requiresApproval: false,
          dependsOnStepIds: ['step_1'],
        },
      ],
    });

    // Simulate process crash mid-job by updating persisted journal on disk with RUNNING state
    const persistedRaw = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as {
      version: number;
      updatedAt: string;
      jobs: Array<Record<string, unknown>>;
    };
    assert.equal(persistedRaw.jobs.length, 1);
    persistedRaw.jobs[0].status = 'RUNNING';
    fs.writeFileSync(journalPath, JSON.stringify(persistedRaw, null, 2), 'utf8');

    const executedStepIds: string[] = [];
    setStepExecutorForTesting(async (input) => {
      executedStepIds.push(input.step.stepId);
      return {
        stepId: input.step.stepId,
        status: 'COMPLETED',
        outputSummary: `Executed ${input.step.stepId} safely after recovery`,
        providerUsed: 'openrouter',
        modelUsed: 'meta-llama/llama-3.3-70b-instruct:free',
        providerSwitches: [
          {
            fromProvider: 'gemini',
            toProvider: 'openrouter',
            reason: 'Simulated failover during step execution',
            status: 'RATE_LIMITED',
            timestamp: new Date().toISOString(),
          },
        ],
        artifacts: {},
      };
    });

    const recovered = recoverInterruptedJobs({ autoStart: true });
    assert.equal(recovered.length, 1);
    assert.equal(recovered[0].jobId, job.jobId);

    // Wait briefly for the async worker queue to finish step_2
    let finalJob = listBackgroundJobs('verify_user_1')[0];
    const deadline = Date.now() + 5000;
    while (finalJob && ['QUEUED', 'RUNNING'].includes(finalJob.status) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 40));
      finalJob = listBackgroundJobs('verify_user_1')[0];
    }

    assert.ok(finalJob, 'Recovered job must exist');
    assert.equal(finalJob.status, 'COMPLETED');
    assert.deepEqual(executedStepIds, ['step_2'], 'Completed step_1 must NOT be duplicated');
    assert.equal(finalJob.tasks[0].status, 'COMPLETED');
    assert.equal(finalJob.tasks[0].outputSummary, 'Already completed before restart');
    assert.equal(finalJob.tasks[1].status, 'COMPLETED');
    assert.ok(finalJob.executionHistory.some((h) => h.event === 'RECOVERED'));
    assert.ok(finalJob.executionHistory.some((h) => h.event === 'PROVIDER_SWITCH'));
    assert.ok(finalJob.executionHistory.some((h) => h.event === 'COMPLETED'));
    assert.equal(finalJob.providerSwitches.length, 1);
    assert.equal(finalJob.providerSwitches[0].toProvider, 'openrouter');
  });

  test('Test 3: SSRF URL guardrails and Express requireAuth Bearer token enforcement', async () => {
    // SSRF rejection checks
    await assert.rejects(() => assertSafePublicUrl('http://127.0.0.1:3000'), /blocked|private|internal/i);
    await assert.rejects(() => assertSafePublicUrl('http://localhost:8080/api'), /blocked|internal/i);
    await assert.rejects(
      () => assertSafePublicUrl('http://169.254.169.254/latest/meta-data/'),
      /blocked|private/i
    );
    await assert.rejects(() => assertSafePublicUrl('http://10.0.0.5:8000'), /blocked|private/i);
    await assert.rejects(() => assertSafePublicUrl('file:///etc/passwd'), /http:\/\/ and https:\/\//i);

    // Scoped loopback allowance for Ollama server config only
    const ollamaUrl = await assertSafePublicUrl('http://127.0.0.1:11434', { allowLoopback: true });
    assert.equal(ollamaUrl.hostname, '127.0.0.1');
    assert.equal(ollamaUrl.port, '11434');

    // Express Bearer auth middleware verification on ephemeral port
    const app = express();
    app.get('/api/protected-check', requireAuth, (req, res) => {
      res.json({ uid: req.authUser?.uid });
    });

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    });

    try {
      const address = server.address() as AddressInfo;
      const base = `http://127.0.0.1:${address.port}`;

      const missingRes = await fetch(`${base}/api/protected-check`);
      assert.equal(missingRes.status, 401);
      const missingJson = (await missingRes.json()) as { error?: string };
      assert.match(missingJson.error || '', /Authentication required/i);

      const badJwtRes = await fetch(`${base}/api/protected-check`, {
        headers: { Authorization: 'Bearer not.a.valid.jwt.token' },
      });
      assert.equal(badJwtRes.status, 401);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });

  test('Test 4: Genuine Playwright Chromium health, tab creation, SSRF navigation block & live URL probe', async () => {
    const health = checkBrowserEngineHealth();
    assert.equal(typeof health.binaryExists, 'boolean');
    assert.ok(['READY', 'RUNNING', 'CONNECTED_REMOTE', 'UNAVAILABLE', 'ERROR'].includes(health.browserStatus));

    assert.equal(
      health.binaryExists,
      true,
      `Expected Playwright Chromium binary in container, got ${health.executablePath}`
    );

    const uid = 'verify_browser_user';
    const createdTab = await createBrowserTab(uid);
    assert.ok(createdTab.tabId.startsWith('tab_'));

    try {
      // Browser navigation must refuse loopback/private SSRF targets
      await assert.rejects(
        () => navigateBrowserTab(uid, createdTab.tabId, 'http://127.0.0.1:3000'),
        /blocked|private|internal/i
      );

      // Attempt real navigation to https://example.com; if outbound sandbox blocks DNS/egress, verify honest failure handling
      try {
        const liveSnap = await navigateBrowserTab(uid, createdTab.tabId, 'https://example.com');
        assert.match(liveSnap.url, /example\.com/);
        assert.ok(liveSnap.title.length > 0);
        assert.ok((liveSnap.extracted?.textSnippet || '').length > 0);
        console.log(`[Test 4 live Chromium] Loaded ${liveSnap.url} title="${liveSnap.title}"`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.log(`[Test 4 live Chromium] Outbound network probe note: ${msg}`);
        // Honest network-egress detection without crashing or fabricating DOM data
        assert.match(msg, /DNS lookup failed|net::|timeout|Navigation|EAI_AGAIN|ENOTFOUND|restricted/i);
      }
    } finally {
      await closeBrowserTab(uid, createdTab.tabId);
      await shutdownBrowserEngine();
    }
  });

  test('Test 5: Genuine server env provider inventory (10 providers), PAYG Hugging Face & optional Gemini', async () => {
    resetProviderCircuitBreaker();
    const inventory = inspectProviderInventory();
    assert.equal(inventory.length, 10);

    for (const key of ['groq', 'openrouter', 'cerebras', 'nvidia', 'cloudflare', 'cohere', 'gemini', 'ollama', 'huggingface', 'openai_compatible'] as const) {
      assert.ok(
        inventory.some((p) => p.providerKey === key),
        `Expected ${key} in provider inventory`
      );
    }

    const hf = inventory.find((p) => p.providerKey === 'huggingface');
    assert.equal(hf?.costTier, 'PAYG', 'Hugging Face must be classified as PAYG');

    const envAudit = inspectAllEnvConfigs();
    const geminiEnv = envAudit.find((e) => e.envVar === 'GEMINI_API_KEY');
    assert.equal(geminiEnv?.mandatory, false, 'GEMINI_API_KEY must be optional, never mandatory');

    const discovery = discoverAiProviderOptions();
    assert.ok(discovery.length >= 8);
    assert.ok(discovery.some((d) => d.providerKey === 'groq'));
    assert.ok(discovery.some((d) => d.providerKey === 'openrouter'));
    assert.ok(discovery.some((d) => d.providerKey === 'cerebras'));

    if (!process.env.GEMINI_API_KEY?.trim()) {
      const geminiResult = await testProviderConnection('gemini');
      assert.equal(geminiResult.status, 'UNCONFIGURED');
      assert.match(geminiResult.error || '', /GEMINI_API_KEY/i);

      const geminiInv = inspectProviderInventory().find((p) => p.providerKey === 'gemini');
      assert.equal(geminiInv?.hasCredentials, false);
      assert.equal(geminiInv?.status, 'UNCONFIGURED');
    } else {
      const geminiResult = await testProviderConnection('gemini');
      assert.ok(['HEALTHY', 'RATE_LIMITED', 'QUOTA_EXHAUSTED', 'AUTH_FAILED', 'DEGRADED', 'UNAVAILABLE'].includes(geminiResult.status));
    }
  });

  test('Test 6: Auto capability routing selects non-Gemini providers, enforces OpenRouter :free & blocks PAYG Hugging Face at $0', async () => {
    resetProviderRegistryForTesting(true);
    resetProviderCircuitBreaker();

    const prevGroq = process.env.GROQ_API_KEY;
    const prevOpenRouter = process.env.OPENROUTER_API_KEY;
    const prevHf = process.env.HUGGINGFACE_API_TOKEN;

    process.env.GROQ_API_KEY = 'gsk_test_000000000000000000';
    process.env.OPENROUTER_API_KEY = 'sk-or-v1-test00000000000000';
    process.env.HUGGINGFACE_API_TOKEN = 'hf_test_000000000000000000';

    try {
      // 6a. 'auto' routes cleanly without GEMINI_API_KEY and uses TaskCategory capability scoring
      const visited: Array<{ providerKey: ProviderKey; model: string }> = [];
      const autoRes = await generateWithRouting({
        prompt: 'Write zero-budget recruitment copy for Ghana.',
        preferredProvider: 'auto',
        preferredModel: 'auto',
        taskCategory: 'CONTENT_WRITING',
        monthlyBudgetUsd: 0,
        allowAutoFailover: true,
        providerExecutor: async (input) => {
          visited.push({ providerKey: input.providerKey, model: input.model });
          return {
            text: 'Auto routed copy ok',
            modelUsed: input.model,
          };
        },
      });

      assert.notEqual(autoRes.providerUsed, 'gemini');
      assert.ok(['groq', 'openrouter', 'cerebras', 'cloudflare', 'nvidia', 'cohere'].includes(autoRes.providerUsed));
      assert.ok(visited[0].model.length > 0 && visited[0].model !== 'gemini-4-hydrogen');

      // 6b. OpenRouter at $0 overrides paid model preference to a :free route
      let receivedOrModel = '';
      await generateWithRouting({
        prompt: 'Synthesize leads',
        preferredProvider: 'openrouter',
        preferredModel: 'openai/gpt-4o',
        monthlyBudgetUsd: 0,
        allowAutoFailover: false,
        providerExecutor: async (input) => {
          receivedOrModel = input.model;
          return { text: 'ok', modelUsed: input.model };
        },
      });
      assert.ok(receivedOrModel.endsWith(':free'), `Expected :free model, got ${receivedOrModel}`);

      // 6c. Hugging Face (PAYG) must be blocked at $0 budget when no mock bypasses cost check
      await assert.rejects(
        () =>
          generateWithRouting({
            prompt: 'Should reject PAYG Hugging Face at $0',
            preferredProvider: 'huggingface',
            allowAutoFailover: false,
            monthlyBudgetUsd: 0,
          }),
        /All configured free-tier AI providers failed|Zero-budget/i
      );
    } finally {
      if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
      else process.env.GROQ_API_KEY = prevGroq;
      if (prevOpenRouter === undefined) delete process.env.OPENROUTER_API_KEY;
      else process.env.OPENROUTER_API_KEY = prevOpenRouter;
      if (prevHf === undefined) delete process.env.HUGGINGFACE_API_TOKEN;
      else process.env.HUGGINGFACE_API_TOKEN = prevHf;
      resetProviderCircuitBreaker();
    }
  });

  test('Test 7: Supporting Model Registry telemetry & circuit breakers persist across disk reload without fabricating contextWindow', async () => {
    resetProviderRegistryForTesting(true);
    resetProviderCircuitBreaker();

    const prevGroq = process.env.GROQ_API_KEY;
    process.env.GROQ_API_KEY = 'gsk_test_persist_0000000000';
    try {
      await generateWithRouting({
        prompt: 'Test persistence',
        preferredProvider: 'groq',
        preferredModel: 'llama-3.1-8b-instant',
        allowAutoFailover: true,
        monthlyBudgetUsd: 0,
        providerExecutor: async (input) => {
          if (input.providerKey === 'groq') {
            throw new ProviderRequestError('Groq 429 rate limited', {
              statusCode: 429,
              classification: 'RATE_LIMITED',
              retryable: false,
              retryAfterMs: 30_000,
            });
          }
          return {
            text: 'Recovered on openrouter',
            modelUsed: 'custom/unverified-telemetry:free',
            usageInfo: 'Last call: 88 tokens',
          };
        },
      });

      assert.equal(getCircuitBreakerSnapshot().groq.state, 'OPEN');
      persistProviderRegistrySync();
      assert.equal(fs.existsSync(registryPath), true);

      // Clear in-memory state WITHOUT deleting disk file, then reload
      resetProviderRegistryForTesting(false);
      assert.equal(getCircuitBreakerSnapshot().groq.state, 'CLOSED');
      loadProviderRegistryFromDisk();

      assert.equal(getCircuitBreakerSnapshot().groq.state, 'OPEN');
      const orModel = getSupportingModels('openrouter').find(
        (m) => m.modelId === 'custom/unverified-telemetry:free'
      );
      assert.ok(orModel, 'Expected OpenRouter model telemetry after reload');
      assert.ok(orModel.calls >= 1);
      assert.equal(orModel.contextWindow, null, 'Unknown contextWindow must remain null, not fabricated');
    } finally {
      if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
      else process.env.GROQ_API_KEY = prevGroq;
      resetProviderCircuitBreaker();
    }
  });

  test('Test 8: Recurring provider discovery syncs OpenRouter :free models and flags missing models as DEPRECATED with replacement', async () => {
    resetProviderRegistryForTesting(true);

    const mockCatalogPayload = {
      data: [
        {
          id: 'google/gemma-4-31b-it:free',
          name: 'Google: Gemma 4 31B Instruct (free)',
          context_length: 131072,
          pricing: { prompt: '0', completion: '0' },
        },
        {
          id: 'qwen/qwen3-coder-next:free',
          name: 'Qwen 3 Coder Next (free)',
          context_length: 65536,
          pricing: { prompt: '0', completion: '0' },
        },
        {
          id: 'openai/gpt-5-paid',
          name: 'Paid Only Model',
          context_length: 128000,
          pricing: { prompt: '0.00001', completion: '0.00003' },
        },
      ],
    };

    const runResult = await runRecurringProviderDiscovery({
      verifyDocsWithBrowser: false,
      openRouterCatalogUrl: 'https://openrouter.ai/api/v1/models',
      fetchFn: async () =>
        new Response(JSON.stringify(mockCatalogPayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    assert.equal(runResult.openRouterFreeCount, 2, 'Paid non-:free model must be excluded');
    const orModels = getSupportingModels('openrouter');
    const newCoder = orModels.find((m) => m.modelId === 'qwen/qwen3-coder-next:free');
    assert.ok(newCoder, 'Newly discovered :free model must be stored');
    assert.equal(newCoder.status, 'VERIFIED_FREE');
    assert.equal(newCoder.contextWindow, 65536);

    // Seeded :free models absent from catalog must be marked DEPRECATED with replacementModelId
    const deprecatedSeed = orModels.find(
      (m) => m.modelId === 'baidu/ernie-5.5-flash-preview:free'
    );
    assert.equal(deprecatedSeed?.status, 'DEPRECATED');
    assert.equal(deprecatedSeed?.replacementModelId, 'google/gemma-4-31b-it:free');

    const discoveries = getProviderDiscoveries();
    assert.ok(discoveries.length >= 1);
    assert.ok(discoveries[0].newModels.includes('openrouter:qwen/qwen3-coder-next:free'));
    assert.ok(discoveries[0].deprecatedModels.length >= 1);
  });

  test('Test 9: Background runner saves per-step recovery checkpoints and preserves retryHistory across recovery', async () => {
    resetBackgroundRunnerForTesting();

    let calls = 0;
    setStepExecutorForTesting(async (input) => {
      calls += 1;
      if (calls === 1) {
        throw new Error('HTTP 503 temporary upstream timeout');
      }
      return {
        stepId: input.step.stepId,
        status: 'COMPLETED',
        outputSummary: 'Recovered on attempt 2',
        providerUsed: 'cerebras',
        modelUsed: 'llama3.1-8b',
        providerFailures: [
          {
            providerKey: 'groq',
            model: 'llama-3.3-70b-versatile',
            status: 'DEGRADED',
            error: 'HTTP 503 temporary upstream timeout',
            timestamp: new Date().toISOString(),
          },
        ],
        artifacts: {},
      };
    });

    const job = enqueueBackgroundJob({
      uid: 'verify_user_checkpoints',
      missionId: 'mission_checkpoint_9',
      businessId: 'biz_handshake',
      objective: 'Verify per-step retryHistory & providerFailures checkpoint persistence',
      priority: 'HIGH',
      executionMode: 'SEQUENTIAL',
      businessContext: 'Handshake Ghana',
      orgIdentity: 'Handshake Scout',
      autoStart: true,
      tasks: [
        {
          stepId: 'step_cp_1',
          agentRole: 'CONTENT',
          title: 'Transiently failing content step',
          actionType: 'CONTENT_GENERATE',
          targetQueryOrUrl: 'Create worker onboarding post',
          rationale: 'Verify retry checkpoint persistence',
          status: 'PENDING',
          requiresApproval: false,
        },
      ],
    });

    let finished = listBackgroundJobs('verify_user_checkpoints').find((j) => j.jobId === job.jobId);
    const deadline = Date.now() + 8000;
    while (finished && ['QUEUED', 'RUNNING'].includes(finished.status) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
      finished = listBackgroundJobs('verify_user_checkpoints').find((j) => j.jobId === job.jobId);
    }

    assert.ok(finished, 'Job should exist');
    assert.equal(finished.status, 'COMPLETED');
    const step = finished.tasks[0];
    assert.equal(step.selectedProvider, 'cerebras');
    assert.equal(step.selectedModel, 'llama3.1-8b');
    assert.ok((step.recoveryAttempts || 0) >= 1, 'Expected recoveryAttempts >= 1');
    assert.ok((step.retryHistory || []).length >= 1, 'Expected retryHistory checkpoint entry');
    assert.ok((step.providerFailures || []).length >= 1, 'Expected providerFailures checkpoint entry');

    // Simulate process reload from disk journal and verify checkpoints survive
    const savedRaw = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as {
      jobs: Array<{ tasks: Array<Record<string, unknown>> }>;
    };
    const persistedStep = savedRaw.jobs.find((j) => (j as unknown as { jobId: string }).jobId === job.jobId)?.tasks[0];
    assert.equal(persistedStep?.selectedProvider, 'cerebras');
    assert.equal(persistedStep?.selectedModel, 'llama3.1-8b');
    assert.ok(Array.isArray(persistedStep?.retryHistory) && persistedStep.retryHistory.length >= 1);
  });
});
