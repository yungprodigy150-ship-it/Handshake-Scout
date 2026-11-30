import {
  appendProviderDiscovery,
  getProviderRegistrySnapshot,
  getSupportingModels,
  inspectProviderInventory,
  markModelsDeprecated,
  persistProviderRegistrySync,
  upsertSupportingModels,
  type ProviderDiscoveryEvent,
  type ProviderKey,
  type ProviderRegistrySnapshot,
  type TaskCategory,
} from './aiProviders.ts';
import { openResearchTabs, type BrowserDocInspectionResult } from './browserEngine.ts';

const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const OFFICIAL_RATE_LIMIT_DOCS = [
  'https://console.groq.com/docs/rate-limits',
  'https://openrouter.ai/docs/api-reference/limits',
  'https://inference-docs.cerebras.ai/support/rate-limits.md',
];

let discoveryInFlight = false;
let schedulerStarted = false;

function inferCapabilitiesFromModelId(modelId: string): TaskCategory[] {
  const lower = modelId.toLowerCase();
  const caps: TaskCategory[] = [];
  if (
    lower.includes('120b') ||
    lower.includes('70b') ||
    lower.includes('550b') ||
    lower.includes('ultra') ||
    lower.includes('reasoning') ||
    lower.includes('hydrogen') ||
    lower.includes('31b')
  ) {
    caps.push(
      'EXECUTIVE_PLANNING',
      'CAMPAIGN_STRATEGY',
      'ANALYTICS_REASONING',
      'CODE_TECH_SYSTEMS'
    );
  }
  if (
    lower.includes('8b') ||
    lower.includes('instant') ||
    lower.includes('lightning') ||
    lower.includes('flash') ||
    lower.includes('20b') ||
    lower.includes('26b') ||
    lower.includes('27b') ||
    lower.includes('3.2') ||
    lower.includes('nano')
  ) {
    caps.push('BROWSER_EXTRACTION', 'LEAD_DISCOVERY', 'OUTREACH_WRITING');
  }
  if (
    lower.includes('vl') ||
    lower.includes('gemma') ||
    lower.includes('command') ||
    lower.includes('qwen') ||
    lower.includes('llama')
  ) {
    caps.push('RESEARCH_GROUNDED', 'CONTENT_WRITING');
  }
  if (caps.length === 0) {
    caps.push('CONTENT_WRITING', 'BROWSER_EXTRACTION', 'OUTREACH_WRITING');
  }
  return Array.from(new Set(caps));
}

export interface ProviderDiscoveryRunResult {
  event: ProviderDiscoveryEvent;
  snapshot: ProviderRegistrySnapshot;
  openRouterFreeCount: number;
  checkedProviders: ProviderKey[];
  browserDocs: BrowserDocInspectionResult[];
}

export async function runRecurringProviderDiscovery(options?: {
  uid?: string;
  verifyDocsWithBrowser?: boolean;
  openRouterCatalogUrl?: string;
  fetchFn?: typeof fetch;
}): Promise<ProviderDiscoveryRunResult> {
  const fetchImpl = options?.fetchFn || fetch;
  const newModels: string[] = [];
  const deprecatedModels: string[] = [];
  const replacements: Array<{ oldModel: string; replacementModel: string }> = [];
  const checkedProviders: ProviderKey[] = ['openrouter'];
  let openRouterFreeCount = 0;

  // 1. Public OpenRouter :free catalog sync (zero-cost, unauthenticated)
  try {
    const catalogUrl = options?.openRouterCatalogUrl || OPENROUTER_MODELS_URL;
    const resp = await fetchImpl(catalogUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    });

    if (resp.ok) {
      const payload = (await resp.json()) as {
        data?: Array<{
          id: string;
          name?: string;
          context_length?: number;
          pricing?: { prompt?: string | number; completion?: string | number };
        }>;
      };

      const freeEntries = (payload.data || []).filter((m) => {
        if (!m?.id || !m.id.endsWith(':free')) return false;
        const promptCost = m.pricing?.prompt !== undefined ? Number(m.pricing.prompt) : 0;
        const compCost = m.pricing?.completion !== undefined ? Number(m.pricing.completion) : 0;
        return promptCost === 0 && compCost === 0;
      });

      openRouterFreeCount = freeEntries.length;

      if (freeEntries.length > 0) {
        const existingOpenRouter = getSupportingModels('openrouter');
        const existingIds = new Set(existingOpenRouter.map((m) => m.modelId));
        const returnedIds = new Set(freeEntries.map((m) => m.id));

        const replacementCandidate =
          freeEntries.find((m) => m.id.includes('gemma-4-31b'))?.id ||
          freeEntries.find((m) => m.id.includes('nemotron'))?.id ||
          freeEntries[0].id;

        upsertSupportingModels(
          freeEntries.slice(0, 40).map((m) => {
            if (!existingIds.has(m.id)) {
              newModels.push(`openrouter:${m.id}`);
            }
            return {
              providerKey: 'openrouter' as const,
              modelId: m.id,
              displayName: m.name || m.id,
              status: 'VERIFIED_FREE' as const,
              capabilities: inferCapabilitiesFromModelId(m.id),
              contextWindow:
                typeof m.context_length === 'number' && Number.isFinite(m.context_length)
                  ? m.context_length
                  : null,
              costTier: 'FREE_TIER' as const,
              supportsJsonSchema: true,
              deprecatedAt: null,
              replacementModelId: null,
              notes: 'Verified $0 pricing in OpenRouter public /models catalog.',
            };
          }),
          false
        );

        const missingActive = existingOpenRouter
          .filter((m) => m.status !== 'DEPRECATED' && m.modelId.endsWith(':free') && !returnedIds.has(m.modelId))
          .map((m) => m.modelId);

        if (missingActive.length > 0) {
          const flagged = markModelsDeprecated(
            'openrouter',
            missingActive,
            replacementCandidate,
            false
          );
          for (const f of flagged) {
            deprecatedModels.push(`openrouter:${f.modelId}`);
            replacements.push({
              oldModel: `openrouter:${f.modelId}`,
              replacementModel: `openrouter:${replacementCandidate}`,
            });
          }
        }
      }
    }
  } catch (err) {
    console.warn('[providerDiscovery] OpenRouter catalog sync skipped:', err instanceof Error ? err.message : err);
  }

  // 2. Query /models (or /api/tags) on configured zero-budget providers
  const inventory = inspectProviderInventory();
  for (const inv of inventory) {
    if (!inv.hasCredentials) continue;
    if (inv.providerKey === 'openrouter' || inv.providerKey === 'huggingface') continue;

    checkedProviders.push(inv.providerKey);
    const existingForProvider = getSupportingModels(inv.providerKey);
    const existingIds = new Set(existingForProvider.map((m) => m.modelId));

    try {
      let returnedIds: string[] = [];

      if (inv.providerKey === 'ollama') {
        const resp = await fetchImpl(`${inv.defaultEndpoint.replace(/\/+$/, '')}/api/tags`, {
          signal: AbortSignal.timeout(10000),
        });
        if (resp.ok) {
          const json = (await resp.json()) as { models?: Array<{ name: string }> };
          returnedIds = (json.models || []).map((m) => m.name).filter(Boolean);
        }
      } else if (inv.providerKey !== 'gemini') {
        const keyMap: Partial<Record<ProviderKey, string | undefined>> = {
          groq: process.env.GROQ_API_KEY?.trim(),
          cerebras: process.env.CEREBRAS_API_KEY?.trim(),
          nvidia: process.env.NVIDIA_API_KEY?.trim(),
          cloudflare: process.env.CLOUDFLARE_API_TOKEN?.trim(),
          cohere: process.env.COHERE_API_KEY?.trim(),
          openai_compatible: process.env.OPENAI_COMPATIBLE_API_KEY?.trim(),
        };
        const apiKey = keyMap[inv.providerKey];
        const resp = await fetchImpl(`${inv.defaultEndpoint.replace(/\/+$/, '')}/models`, {
          headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
          signal: AbortSignal.timeout(12000),
        });
        if (resp.ok) {
          const json = (await resp.json()) as { data?: Array<{ id: string }> };
          returnedIds = (json.data || []).map((m) => m.id).filter(Boolean);
        }
      }

      if (returnedIds.length > 0) {
        const returnedSet = new Set(returnedIds);
        const replacementCandidate =
          inv.recommendedFreeModels.find((id) => returnedSet.has(id)) || returnedIds[0];

        upsertSupportingModels(
          returnedIds.slice(0, 25).map((id) => {
            if (!existingIds.has(id)) {
              newModels.push(`${inv.providerKey}:${id}`);
            }
            return {
              providerKey: inv.providerKey,
              modelId: id,
              displayName: id,
              capabilities: inferCapabilitiesFromModelId(id),
              costTier: inv.costTier,
              notes: `Discovered via ${inv.displayName} /models endpoint.`,
            };
          }),
          false
        );

        const missingActive = existingForProvider
          .filter((m) => m.status !== 'DEPRECATED' && !returnedSet.has(m.modelId))
          .map((m) => m.modelId);
        if (missingActive.length > 0) {
          const flagged = markModelsDeprecated(
            inv.providerKey,
            missingActive,
            replacementCandidate,
            false
          );
          for (const f of flagged) {
            deprecatedModels.push(`${inv.providerKey}:${f.modelId}`);
            replacements.push({
              oldModel: `${inv.providerKey}:${f.modelId}`,
              replacementModel: `${inv.providerKey}:${replacementCandidate}`,
            });
          }
        }
      }
    } catch (err) {
      console.warn(
        `[providerDiscovery] ${inv.providerKey} model check skipped:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  // 3. Optional Playwright Chromium inspection of official rate-limit docs
  let browserDocs: BrowserDocInspectionResult[] = [];
  if (options?.verifyDocsWithBrowser) {
    try {
      browserDocs = await openResearchTabs(
        options.uid || 'provider_discovery',
        OFFICIAL_RATE_LIMIT_DOCS
      );
    } catch (err) {
      console.warn(
        '[providerDiscovery] Browser doc verification failed:',
        err instanceof Error ? err.message : err
      );
    }
  }

  const summaryParts = [
    `Synced ${openRouterFreeCount} OpenRouter :free model(s) across ${checkedProviders.length} provider source(s).`,
    newModels.length > 0 ? `Added ${newModels.length} new model(s).` : 'No previously unseen models.',
    deprecatedModels.length > 0
      ? `Flagged ${deprecatedModels.length} deprecated model(s) with replacement suggestions.`
      : 'No newly deprecated models.',
  ];
  if (browserDocs.length > 0) {
    summaryParts.push(`Inspected ${browserDocs.length} official doc page(s) in Chromium.`);
  }

  const event = appendProviderDiscovery(
    {
      source: options?.verifyDocsWithBrowser
        ? 'OPENROUTER_CATALOG + PROVIDER_APIS + CHROMIUM_DOCS'
        : 'OPENROUTER_CATALOG + PROVIDER_APIS',
      newModels: newModels.slice(0, 30),
      deprecatedModels: deprecatedModels.slice(0, 20),
      replacements: replacements.slice(0, 20),
      summary: summaryParts.join(' '),
    },
    false
  );

  persistProviderRegistrySync();

  return {
    event,
    snapshot: getProviderRegistrySnapshot(),
    openRouterFreeCount,
    checkedProviders,
    browserDocs,
  };
}

export function startProviderDiscoveryScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const triggerSafe = async () => {
    if (discoveryInFlight) return;
    discoveryInFlight = true;
    try {
      await runRecurringProviderDiscovery({ verifyDocsWithBrowser: false });
    } catch (err) {
      console.warn('[providerDiscovery] Scheduled run failed:', err);
    } finally {
      discoveryInFlight = false;
    }
  };

  setTimeout(() => {
    void triggerSafe();
  }, 5000).unref();

  setInterval(() => {
    void triggerSafe();
  }, 6 * 60 * 60 * 1000).unref();
}
