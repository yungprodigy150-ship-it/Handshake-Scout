import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Compass,
  Copy,
  Cpu,
  ExternalLink,
  Globe,
  KeyRound,
  RefreshCw,
  Search,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import {
  appendExecutionLog,
  createDiscoveredTool,
  DEFAULT_PROVIDER_PRIORITIES,
  isProviderHealthy,
  updateDiscoveredToolStatus,
  updateOrgSettings,
  upsertAIProvider,
} from '../lib/firestoreStore';
import type {
  AgentConfigDoc,
  AIDiscoveryCandidate,
  AIProviderDoc,
  ChannelInventoryItem,
  DiscoveredToolDoc,
  NavSection,
  OrgSettingsDoc,
  ProviderDiscoveryEvent,
  ProviderInventoryItem,
  ProviderKey,
  ProviderStatus,
  ProviderUsageStat,
  SupportingModelEntry,
  SupportingModelStatus,
} from '../types';

interface ProviderManagerProps {
  uid: string;
  inventory: ProviderInventoryItem[];
  savedProviders: AIProviderDoc[];
  providerUsage: ProviderUsageStat[];
  supportingModels?: SupportingModelEntry[];
  providerDiscoveries?: ProviderDiscoveryEvent[];
  lastDiscoveryAt?: string | null;
  orgSettings?: OrgSettingsDoc | null;
  agents?: AgentConfigDoc[];
  onRefreshInventory: () => Promise<void>;
  onRunDiscoveryRefresh?: (verifyDocsWithBrowser?: boolean) => Promise<unknown>;
  onOpenBrowserUrl?: (url: string) => Promise<void>;
}

const PORTAL_SETUP_GUIDES: Array<{
  providerKey: ProviderKey;
  name: string;
  portalUrl: string;
  secretVars: string[];
  note: string;
}> = [
  {
    providerKey: 'groq',
    name: 'Groq Console',
    portalUrl: 'https://console.groq.com/keys',
    secretVars: ['GROQ_API_KEY'],
    note: 'Free Developer Tier (no card required); 14,400 req/day on Llama 3.1 8B, 1,000 req/day on GPT-OSS 120B.',
  },
  {
    providerKey: 'openrouter',
    name: 'OpenRouter Free Models',
    portalUrl: 'https://openrouter.ai/settings/keys',
    secretVars: ['OPENROUTER_API_KEY'],
    note: 'Accesses all verified :free routes (Gemma 4, Nemotron 3.5, Llama 3.3); enforced strictly to :free at $0.',
  },
  {
    providerKey: 'cerebras',
    name: 'Cerebras Inference',
    portalUrl: 'https://cloud.cerebras.ai',
    secretVars: ['CEREBRAS_API_KEY'],
    note: 'High-speed free developer tier (~1M tokens/day, ~1,800 tok/s).',
  },
  {
    providerKey: 'cloudflare',
    name: 'Cloudflare Workers AI',
    portalUrl: 'https://dash.cloudflare.com',
    secretVars: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'],
    note: '10,000 free Neurons/day via REST API (both Account ID and API Token required in Settings > Secrets).',
  },
  {
    providerKey: 'nvidia',
    name: 'NVIDIA Build (NIM)',
    portalUrl: 'https://build.nvidia.com/explore/discover',
    secretVars: ['NVIDIA_API_KEY'],
    note: 'Free developer trial credits & rate-limited evaluation API.',
  },
  {
    providerKey: 'cohere',
    name: 'Cohere Trial API',
    portalUrl: 'https://dashboard.cohere.com/api-keys',
    secretVars: ['COHERE_API_KEY'],
    note: 'Free non-commercial trial key (1,000 API calls/month; capped at 20 calls/min).',
  },
  {
    providerKey: 'gemini',
    name: 'Google AI Studio (Gemini)',
    portalUrl: 'https://aistudio.google.com/apikey',
    secretVars: ['GEMINI_API_KEY'],
    note: 'Optional Gemini free tier; never required as a single point of failure.',
  },
];

function getStatusColorClass(status: string): string {
  if (isProviderHealthy(status)) return 'text-emerald-400 font-semibold';
  if (status === 'DEGRADED' || status === 'RATE_LIMITED' || status === 'QUOTA_EXHAUSTED') {
    return 'text-amber-400 font-semibold';
  }
  if (status === 'AUTH_FAILED' || status === 'UNAVAILABLE' || status === 'UNREACHABLE') {
    return 'text-rose-400 font-semibold';
  }
  if (status === 'CONFIGURED') return 'text-blue-400 font-semibold';
  return 'text-slate-400';
}

export function AIProviderManagerView({
  uid,
  inventory,
  savedProviders,
  providerUsage,
  supportingModels = [],
  providerDiscoveries = [],
  lastDiscoveryAt = null,
  orgSettings,
  agents = [],
  onRefreshInventory,
  onRunDiscoveryRefresh,
  onOpenBrowserUrl,
}: ProviderManagerProps) {
  const [testingKey, setTestingKey] = useState<ProviderKey | null>(null);
  const [customEndpoints, setCustomEndpoints] = useState<Record<string, string>>({});
  const [selectedModels, setSelectedModels] = useState<Record<string, string>>({});
  const [discoveredModelsMap, setDiscoveredModelsMap] = useState<Record<string, string[]>>({});
  const [testNotice, setTestNotice] = useState<string | null>(null);

  const [priorities, setPriorities] = useState<ProviderKey[]>(
    orgSettings?.providerPriorities?.length ? orgSettings.providerPriorities : DEFAULT_PROVIDER_PRIORITIES
  );
  const [allowAutoFailover, setAllowAutoFailover] = useState<boolean>(orgSettings?.allowAutoFailover ?? true);
  const [savingRouting, setSavingRouting] = useState(false);

  const [discoveryCandidates, setDiscoveryCandidates] = useState<AIDiscoveryCandidate[]>([]);
  const [loadingDiscovery, setLoadingDiscovery] = useState(false);
  const [showDiscovery, setShowDiscovery] = useState(false);
  const [syncingCatalog, setSyncingCatalog] = useState(false);
  const [modelProviderFilter, setModelProviderFilter] = useState<string>('ALL');
  const [modelStatusFilter, setModelStatusFilter] = useState<'ALL' | SupportingModelStatus>('ALL');
  const [modelSearch, setModelSearch] = useState('');
  const [copiedVar, setCopiedVar] = useState<string | null>(null);

  useEffect(() => {
    if (orgSettings?.providerPriorities?.length) {
      const merged = [...orgSettings.providerPriorities];
      for (const k of DEFAULT_PROVIDER_PRIORITIES) {
        if (!merged.includes(k)) merged.push(k);
      }
      setPriorities(merged.slice(0, 10));
    }
    if (orgSettings?.allowAutoFailover !== undefined) {
      setAllowAutoFailover(orgSettings.allowAutoFailover);
    }
  }, [orgSettings]);

  const handleLoadDiscovery = async () => {
    setLoadingDiscovery(true);
    setShowDiscovery(true);
    try {
      const res = await apiFetch<{ candidates: AIDiscoveryCandidate[] }>('/api/providers/discover');
      setDiscoveryCandidates(res.candidates || []);
    } catch (err) {
      setTestNotice(err instanceof Error ? err.message : 'Unable to fetch provider discovery catalog.');
    } finally {
      setLoadingDiscovery(false);
    }
  };

  const handleMovePriority = (idx: number, direction: -1 | 1) => {
    const target = idx + direction;
    if (target < 0 || target >= priorities.length) return;
    const next = [...priorities];
    const tmp = next[idx];
    next[idx] = next[target];
    next[target] = tmp;
    setPriorities(next);
  };

  const handleSaveRouting = async () => {
    setSavingRouting(true);
    setTestNotice(null);
    try {
      await updateOrgSettings(uid, {
        providerPriorities: priorities,
        allowAutoFailover,
      });
      setTestNotice('Saved provider failover priority order and auto-failover policy.');
    } catch (err) {
      setTestNotice(err instanceof Error ? err.message : 'Failed to save routing configuration.');
    } finally {
      setSavingRouting(false);
    }
  };

  const handleTestProvider = async (item: ProviderInventoryItem) => {
    setTestingKey(item.providerKey);
    setTestNotice(null);
    const saved = savedProviders.find((s) => s.providerKey === item.providerKey);
    const endpoint = customEndpoints[item.providerKey] ?? saved?.endpointUrl ?? item.defaultEndpoint;
    const model = selectedModels[item.providerKey] ?? saved?.selectedModel ?? item.recommendedFreeModels[0];

    try {
      const res = await apiFetch<{
        providerKey: ProviderKey;
        status: ProviderStatus;
        latencyMs: number;
        testedModel: string;
        availableModels: string[];
        rateLimitInfo?: string;
        usageInfo?: string;
        circuitState?: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
        error?: string;
      }>('/api/providers/test', {
        method: 'POST',
        body: JSON.stringify({
          providerKey: item.providerKey,
          customEndpoint: endpoint !== 'Not configured' ? endpoint : undefined,
          selectedModel: model,
        }),
      });

      const assignedAgentRoles = agents
        .filter((a) => a.preferredProvider === item.providerKey || a.fallbackProvider === item.providerKey)
        .map((a) => a.roleKey);
      const priorityIndex = priorities.indexOf(item.providerKey);

      await upsertAIProvider(uid, {
        providerKey: item.providerKey,
        displayName: item.displayName,
        endpointUrl: endpoint,
        selectedModel: res.testedModel,
        costTier: item.costTier,
        status: res.status,
        availableModels: res.availableModels || [],
        assignedAgents: assignedAgentRoles,
        lastTestedAt: new Date().toISOString(),
        rateLimitInfo: res.rateLimitInfo || '',
        usageInfo: res.usageInfo || '',
        circuitState: res.circuitState || 'CLOSED',
        priority: priorityIndex >= 0 ? priorityIndex : 99,
        lastError: res.error || '',
        lastLatencyMs: res.latencyMs,
      });

      await appendExecutionLog(uid, {
        agentRole: 'AI_SYSTEMS',
        action: 'PROVIDER_TESTED',
        outcome: isProviderHealthy(res.status) ? 'SUCCESS' : 'FAILED',
        detail: `${item.displayName}: ${res.status} (${res.latencyMs}ms)${res.error ? ` — ${res.error}` : ''}`,
      });

      if (res.availableModels?.length) {
        setDiscoveredModelsMap((prev) => ({ ...prev, [item.providerKey]: res.availableModels }));
      }
      await onRefreshInventory();

      setTestNotice(
        isProviderHealthy(res.status)
          ? `${item.displayName} verified ${res.status} (${res.latencyMs}ms; ${res.availableModels.length} model(s) discovered).`
          : `${item.displayName}: ${res.status} — ${res.error || 'Check configuration'}`
      );
    } catch (err) {
      setTestNotice(err instanceof Error ? err.message : 'Test request failed.');
    } finally {
      setTestingKey(null);
    }
  };

  const handleCatalogSync = async (verifyDocsWithBrowser: boolean) => {
    if (!onRunDiscoveryRefresh) return;
    setSyncingCatalog(true);
    setTestNotice(null);
    try {
      await onRunDiscoveryRefresh(verifyDocsWithBrowser);
      setTestNotice(
        verifyDocsWithBrowser
          ? 'Synced OpenRouter :free catalog, configured provider models, and inspected official docs in Chromium.'
          : 'Synced live OpenRouter :free catalog and configured provider models into Supporting Model Registry.'
      );
    } catch (err) {
      setTestNotice(err instanceof Error ? err.message : 'Catalog discovery sync failed.');
    } finally {
      setSyncingCatalog(false);
    }
  };

  const handleCopyEnvVar = (varName: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(varName).catch(() => undefined);
    }
    setCopiedVar(varName);
    setTimeout(() => setCopiedVar(null), 1500);
  };

  const filteredModels = supportingModels.filter((m) => {
    if (modelProviderFilter !== 'ALL' && m.providerKey !== modelProviderFilter) return false;
    if (modelStatusFilter !== 'ALL' && m.status !== modelStatusFilter) return false;
    if (modelSearch.trim()) {
      const q = modelSearch.trim().toLowerCase();
      return (
        m.modelId.toLowerCase().includes(q) ||
        m.displayName.toLowerCase().includes(q) ||
        m.providerKey.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const verifiedFreeCount = supportingModels.filter((m) => m.status === 'VERIFIED_FREE').length;
  const deprecatedCount = supportingModels.filter((m) => m.status === 'DEPRECATED').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">AI Provider Manager</h2>
          <p className="text-sm text-slate-400 mt-1">
            Zero-budget capability routing across {inventory.length || 10} providers (Groq, OpenRouter :free, Cerebras,
            Gemini, Cloudflare Workers AI, NVIDIA NIM, Cohere, Ollama, PAYG-gated Hugging Face, and OpenAI-compatible)
            with live probes, circuit breakers, and supporting model discovery.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start">
          {onRunDiscoveryRefresh && (
            <button
              type="button"
              onClick={() => void handleCatalogSync(false)}
              disabled={syncingCatalog}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingCatalog ? 'animate-spin' : ''}`} />
              <span>{syncingCatalog ? 'Syncing Models...' : 'Sync Free Model Catalog'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleLoadDiscovery}
            disabled={loadingDiscovery}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-xs text-blue-200 flex items-center gap-1.5 cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>{loadingDiscovery ? 'Loading Catalog...' : 'Discover Free AI Providers'}</span>
          </button>
          <button
            type="button"
            onClick={() => void onRefreshInventory()}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#11151E] hover:bg-[#171C28] border border-slate-800 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Re-scan Server Env</span>
          </button>
        </div>
      </div>

      {testNotice && (
        <div className="p-3.5 rounded-xl bg-[#11151E] border border-blue-500/40 text-xs text-slate-200">
          {testNotice}
        </div>
      )}

      {/* Provider Priority & Auto-Failover Routing Policy */}
      <section className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Failover Priority Order &amp; Routing Policy</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              When an agent&apos;s primary provider hits a rate limit, quota exhaustion, auth failure, or open circuit
              breaker, requests automatically cascade down this priority order.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={allowAutoFailover}
                onChange={(e) => setAllowAutoFailover(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
              <span>Auto-Failover Enabled</span>
            </label>
            <button
              type="button"
              disabled={savingRouting}
              onClick={handleSaveRouting}
              className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
            >
              {savingRouting ? 'Saving...' : 'Save Order'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {priorities.map((key, idx) => {
            const meta = inventory.find((i) => i.providerKey === key);
            return (
              <div
                key={key}
                className="p-2.5 rounded-xl bg-[#090B10] border border-slate-800 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="text-[10px] font-mono text-blue-400">#{idx + 1}</div>
                  <div className="text-slate-200 font-medium truncate">{meta?.displayName || key}</div>
                </div>
                <div className="flex flex-col gap-0.5 shrink-0">
                  <button
                    type="button"
                    aria-label={`Move ${key} up`}
                    disabled={idx === 0}
                    onClick={() => handleMovePriority(idx, -1)}
                    className="p-0.5 rounded hover:bg-slate-800 disabled:opacity-30 text-slate-400 cursor-pointer"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${key} down`}
                    disabled={idx === priorities.length - 1}
                    onClick={() => handleMovePriority(idx, 1)}
                    className="p-0.5 rounded hover:bg-slate-800 disabled:opacity-30 text-slate-400 cursor-pointer"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* AI Provider Discovery Panel */}
      {showDiscovery && (
        <section className="bg-[#11151E] border border-blue-500/35 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-white">Free &amp; Low-Cost AI Provider Discovery</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Pricing classifications, quota ceilings, compatible agent roles, and env setup checklists.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowDiscovery(false)}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Hide
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {discoveryCandidates.map((cand) => (
              <div key={cand.id} className="p-4 rounded-xl bg-[#090B10] border border-slate-800 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                  <span
                    className={
                      cand.pricingClassification === 'FREE' || cand.pricingClassification === 'SELF_HOSTED'
                        ? 'text-emerald-400 font-semibold'
                        : 'text-amber-400 font-semibold'
                    }
                  >
                    {cand.pricingClassification.replace(/_/g, ' ')}
                  </span>
                  <span className={cand.alreadyConfigured ? 'text-emerald-400' : 'text-slate-500'}>
                    {cand.alreadyConfigured ? 'Configured' : 'Not Set'}
                  </span>
                </div>
                <div className="text-sm font-semibold text-white">{cand.name}</div>
                <p className="text-slate-300 leading-relaxed">{cand.limitsSummary}</p>
                <div className="text-[11px] font-mono text-slate-400">
                  Env: {cand.envVarsNeeded.join(', ')}
                </div>
                <div className="text-[11px] text-slate-400">
                  Models: <span className="font-mono text-slate-300">{cand.freeModels.slice(0, 3).join(', ')}</span>
                </div>
                <div className="text-[11px] text-slate-400">
                  Agents: {cand.compatibleAgents.join(', ')}
                </div>
                {cand.signupChecklist.length > 0 && (
                  <ul className="pt-1 border-t border-slate-800/70 space-y-0.5 text-[11px] text-slate-400">
                    {cand.signupChecklist.slice(0, 3).map((step, i) => (
                      <li key={i}>· {step}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {inventory.map((item) => {
          const saved = savedProviders.find((s) => s.providerKey === item.providerKey);
          const usage = providerUsage.find((u) => u.providerKey === item.providerKey);
          const status =
            usage?.lastStatus ||
            saved?.status ||
            item.status ||
            (item.hasCredentials ? 'UNTESTED' : 'UNCONFIGURED');
          const circuitState = usage?.circuitState || item.circuitState || saved?.circuitState || 'CLOSED';
          const rateLimitInfo = usage?.rateLimitInfo || saved?.rateLimitInfo || item.rateLimitInfo;
          const usageInfo = usage?.usageInfo || saved?.usageInfo || item.usageInfo;
          const lastError = usage?.lastError || saved?.lastError;
          const registryModelsForProvider = supportingModels
            .filter((m) => m.providerKey === item.providerKey && m.status !== 'DEPRECATED')
            .map((m) => m.modelId);
          const modelOptions = Array.from(
            new Set([
              ...(discoveredModelsMap[item.providerKey] || []),
              ...(saved?.availableModels || []),
              ...registryModelsForProvider,
              ...item.recommendedFreeModels,
            ])
          );
          const currentModel = selectedModels[item.providerKey] ?? saved?.selectedModel ?? modelOptions[0];
          const assignedAgents = agents
            .filter((a) => a.preferredProvider === item.providerKey || a.fallbackProvider === item.providerKey)
            .map((a) => a.roleKey);

          return (
            <div key={item.providerKey} className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                    <span className={getStatusColorClass(status)}>{status.replace(/_/g, ' ')}</span>
                    <span className="text-slate-600">·</span>
                    <span
                      className={
                        circuitState === 'OPEN'
                          ? 'text-rose-400'
                          : circuitState === 'HALF_OPEN'
                          ? 'text-amber-400'
                          : 'text-slate-400'
                      }
                    >
                      CB: {circuitState}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-400">{item.costTier.replace(/_/g, ' ')}</span>
                    {(usage?.lastLatencyMs ?? saved?.lastLatencyMs) ? (
                      <>
                        <span className="text-slate-600">·</span>
                        <span className="text-slate-400 tabular-nums">{usage?.lastLatencyMs ?? saved?.lastLatencyMs}ms</span>
                      </>
                    ) : null}
                    {usage && usage.calls > 0 && (
                      <>
                        <span className="text-slate-600">·</span>
                        <span className="text-slate-400 tabular-nums">
                          {usage.calls} calls ({usage.failures} err)
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="text-base font-semibold text-white mt-1">{item.displayName}</h3>
                </div>

                <button
                  type="button"
                  disabled={testingKey === item.providerKey}
                  onClick={() => handleTestProvider(item)}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>{testingKey === item.providerKey ? 'Testing...' : 'Test Connection'}</span>
                </button>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">{item.notes}</p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Active Model ({modelOptions.length} listed)
                  </label>
                  <select
                    value={currentModel}
                    onChange={(e) =>
                      setSelectedModels((prev) => ({ ...prev, [item.providerKey]: e.target.value }))
                    }
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 font-mono text-slate-200"
                  >
                    {modelOptions.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Endpoint</label>
                  <input
                    value={customEndpoints[item.providerKey] ?? saved?.endpointUrl ?? item.defaultEndpoint}
                    onChange={(e) =>
                      setCustomEndpoints((prev) => ({ ...prev, [item.providerKey]: e.target.value }))
                    }
                    disabled={item.providerKey === 'gemini'}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 font-mono text-slate-300 disabled:opacity-60"
                  />
                </div>
              </div>

              {(rateLimitInfo || usageInfo || saved?.lastTestedAt || assignedAgents.length > 0) && (
                <div className="text-[11px] font-mono text-slate-400 space-y-1 bg-[#090B10] border border-slate-800/80 rounded-xl p-3">
                  {rateLimitInfo && <div>Rate Limits: {rateLimitInfo}</div>}
                  {usageInfo && <div>Usage: {usageInfo}</div>}
                  {assignedAgents.length > 0 && <div>Assigned Agents: {assignedAgents.join(', ')}</div>}
                  {saved?.lastTestedAt && (
                    <div>Last Live Test: {new Date(saved.lastTestedAt).toLocaleString()}</div>
                  )}
                </div>
              )}

              <div className="text-[11px] font-mono text-slate-400 border-t border-slate-800/70 pt-3 flex flex-wrap gap-3">
                <span>
                  Configured:{' '}
                  {item.envVarsConfigured.length ? (
                    <span className="text-emerald-400">{item.envVarsConfigured.join(', ')}</span>
                  ) : (
                    <span className="text-slate-500">None</span>
                  )}
                </span>
                {item.missingEnvVars.length > 0 && (
                  <span>
                    Missing: <span className="text-amber-400">{item.missingEnvVars.join(', ')}</span>
                  </span>
                )}
              </div>

              {item.costTier === 'PAYG' && (
                <div className="text-[11px] text-amber-300 bg-amber-950/30 border border-amber-800/50 rounded-lg p-2.5 flex items-start gap-2">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    PAYG Guardrail Active: Blocked at $0/mo budget. Enable paid services or set a budget cap &gt; $0
                    in Settings only when authorized.
                  </span>
                </div>
              )}

              {lastError && !isProviderHealthy(status) && (
                <div className="text-[11px] text-rose-300 bg-rose-950/30 border border-rose-900/50 rounded-lg p-2.5 flex items-start gap-2">
                  <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                  <span>{lastError}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Supporting AI Model Registry & Recurring Discovery */}
      <section className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-white">Supporting AI Model Registry</h3>
            <p className="text-xs font-mono text-slate-400 mt-0.5">
              {supportingModels.length} tracked · {verifiedFreeCount} verified free · {deprecatedCount} deprecated ·
              Last sync: {lastDiscoveryAt ? new Date(lastDiscoveryAt).toLocaleString() : 'Never'}
            </p>
          </div>
          {onRunDiscoveryRefresh && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={syncingCatalog}
                onClick={() => void handleCatalogSync(false)}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#090B10] hover:bg-slate-800 border border-slate-800 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingCatalog ? 'animate-spin' : ''}`} />
                <span>Run Catalog Sync</span>
              </button>
              <button
                type="button"
                disabled={syncingCatalog}
                onClick={() => void handleCatalogSync(true)}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-xs text-blue-200 flex items-center gap-1.5 cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Sync + Browser Docs Check</span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <input
            type="text"
            value={modelSearch}
            onChange={(e) => setModelSearch(e.target.value)}
            placeholder="Filter models by ID or provider..."
            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-slate-100"
          />
          <select
            value={modelProviderFilter}
            onChange={(e) => setModelProviderFilter(e.target.value)}
            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-slate-200"
          >
            <option value="ALL">All Providers ({supportingModels.length})</option>
            {inventory.map((p) => (
              <option key={p.providerKey} value={p.providerKey}>
                {p.displayName}
              </option>
            ))}
          </select>
          <select
            value={modelStatusFilter}
            onChange={(e) => setModelStatusFilter(e.target.value as 'ALL' | SupportingModelStatus)}
            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-slate-200"
          >
            <option value="ALL">All Statuses</option>
            <option value="VERIFIED_FREE">Verified Free</option>
            <option value="AVAILABLE_UNVERIFIED">Available Unverified</option>
            <option value="RATE_LIMITED">Rate Limited</option>
            <option value="DEPRECATED">Deprecated</option>
            <option value="PAYG_BLOCKED">PAYG Blocked</option>
          </select>
        </div>

        <div className="overflow-x-auto border border-slate-800/80 rounded-xl bg-[#090B10]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800/80 text-slate-400 font-mono text-[11px]">
              <tr>
                <th className="py-2.5 px-3">Model / Provider</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Context &amp; Capabilities</th>
                <th className="py-2.5 px-3 text-right">Telemetry</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredModels.slice(0, 40).map((m) => (
                <tr key={m.id} className="hover:bg-[#11151E]/60">
                  <td className="py-2.5 px-3 align-top">
                    <div className="font-mono text-white font-medium">{m.modelId}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {m.providerKey} · {m.costTier.replace(/_/g, ' ')}
                    </div>
                    {m.replacementModelId && (
                      <div className="text-[11px] font-mono text-amber-300 mt-0.5">
                        Replacement: {m.replacementModelId}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 align-top font-mono text-[11px]">
                    <span
                      className={
                        m.status === 'VERIFIED_FREE'
                          ? 'text-emerald-400 font-semibold'
                          : m.status === 'AVAILABLE_UNVERIFIED'
                          ? 'text-blue-400'
                          : m.status === 'DEPRECATED'
                          ? 'text-rose-400 font-semibold'
                          : 'text-amber-400 font-semibold'
                      }
                    >
                      {m.status.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 align-top text-[11px] text-slate-300">
                    <div className="font-mono text-slate-400">
                      {m.contextWindow ? `${m.contextWindow.toLocaleString()} ctx` : 'Unverified context'}
                    </div>
                    <div className="text-slate-400 mt-0.5">{m.capabilities.slice(0, 3).join(' · ')}</div>
                  </td>
                  <td className="py-2.5 px-3 align-top text-right font-mono text-[11px] text-slate-400 tabular-nums">
                    <div>{m.reliabilityScore}% rel · {m.avgLatencyMs}ms</div>
                    <div>
                      {m.calls} calls / {m.failures} err · {m.totalTokens} tok
                    </div>
                  </td>
                </tr>
              ))}
              {filteredModels.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-6 px-4 text-center text-slate-400">
                    No supporting models match the current filter. Click Run Catalog Sync to fetch live free models.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {providerDiscoveries.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            <div className="text-xs font-medium text-slate-300">Recent Catalog Discovery Events</div>
            <div className="space-y-1.5 max-h-44 overflow-y-auto">
              {providerDiscoveries.slice(0, 6).map((evt) => (
                <div
                  key={evt.id}
                  className="p-2.5 rounded-xl bg-[#090B10] border border-slate-800/80 text-[11px] flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
                >
                  <div className="text-slate-300">
                    <span className="font-mono text-blue-400">{evt.source}</span>: {evt.summary}
                  </div>
                  <div className="font-mono text-slate-500 shrink-0">
                    {new Date(evt.timestamp).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Stage 3 Portal Setup & AI Studio Settings > Secrets Checklist (Zero Key Inputs in UI) */}
      <section className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-white">
            Free-Tier Provider Registration &amp; Settings &gt; Secrets Checklist
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            To enforce zero-trust security, API keys are never entered in this browser UI. Complete free-tier signup in
            your browser or Playwright workspace, then add the exact variable names in AI Studio{' '}
            <span className="font-mono text-slate-200">Settings &gt; Secrets</span> and re-scan server env.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {PORTAL_SETUP_GUIDES.map((guide) => {
            const invItem = inventory.find((i) => i.providerKey === guide.providerKey);
            const configured = Boolean(invItem?.hasCredentials);
            return (
              <div
                key={guide.providerKey}
                className="p-4 rounded-xl bg-[#090B10] border border-slate-800/90 space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-white">{guide.name}</div>
                    <div
                      className={`font-mono text-[11px] ${
                        configured ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {configured ? 'Configured in Server Env' : 'Awaiting Secret Key'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onOpenBrowserUrl && (
                      <button
                        type="button"
                        onClick={() => void onOpenBrowserUrl(guide.portalUrl)}
                        className="px-2.5 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-200 text-[11px] flex items-center gap-1 cursor-pointer"
                      >
                        <Globe className="w-3 h-3" />
                        <span>Open in Browser</span>
                      </button>
                    )}
                    <a
                      href={guide.portalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${guide.name} portal`}
                      className="p-1.5 rounded-lg bg-[#171C28] text-slate-400 hover:text-white"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">{guide.note}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {guide.secretVars.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => handleCopyEnvVar(v)}
                      className="px-2 py-1 rounded bg-[#11151E] hover:bg-slate-800 border border-slate-800 font-mono text-[11px] text-slate-200 flex items-center gap-1.5 cursor-pointer"
                    >
                      <KeyRound className="w-3 h-3 text-blue-400" />
                      <span>{v}</span>
                      <Copy className="w-3 h-3 text-slate-500" />
                      {copiedVar === v && <span className="text-emerald-400">Copied</span>}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

interface ToolDiscoveryProps {
  uid: string;
  tools: DiscoveredToolDoc[];
  orgSettings?: OrgSettingsDoc | null;
}

export function ToolDiscoveryView({ uid, tools, orgSettings }: ToolDiscoveryProps) {
  const [need, setNeed] = useState('');
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDiscoverTools = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!need.trim()) return;
    setSearching(true);
    setError(null);
    try {
      const research = await apiFetch<{ summary: string; sources: Array<{ title: string; uri: string }> }>(
        '/api/intelligence/research',
        {
          method: 'POST',
          body: JSON.stringify({
            query: `Find genuinely free and open-source tools or APIs for: ${need.trim()}. Compare licensing, free-tier quotas, required credentials, and API/CLI compatibility.`,
            providerPriorities: orgSettings?.providerPriorities,
            allowAutoFailover: orgSettings?.allowAutoFailover ?? true,
            monthlyBudgetUsd: orgSettings?.monthlyBudgetUsd ?? 0,
          }),
        }
      );

      const parsedResp = await apiFetch<{ text: string }>('/api/ai/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: `List up to 3 evaluated tools from this research using strict pipe-delimited lines:\nName | Category | https://url | OPEN_SOURCE or FREE_TIER or FREEMIUM or PAID | Required Credentials | Compatibility Summary\n\nResearch:\n${research.summary}\nSources:\n${research.sources.map((s) => s.uri).join('\n')}`,
          providerPriorities: orgSettings?.providerPriorities,
          allowAutoFailover: orgSettings?.allowAutoFailover ?? true,
          monthlyBudgetUsd: orgSettings?.monthlyBudgetUsd ?? 0,
        }),
      });

      const lines = parsedResp.text.split('\n').filter((l) => l.includes('|'));
      for (const line of lines.slice(0, 3)) {
        const [name, category, sourceUrl, pricingRaw, reqCreds, compat] = line.split('|').map((s) => s.trim());
        if (!name) continue;
        const pricing = (
          ['OPEN_SOURCE', 'FREE_TIER', 'FREEMIUM', 'PAID'].includes(pricingRaw) ? pricingRaw : 'FREEMIUM'
        ) as DiscoveredToolDoc['pricingModel'];
        await createDiscoveredTool(uid, {
          name,
          category: category || 'Growth Automation',
          sourceUrl: sourceUrl || '',
          pricingModel: pricing,
          requiredCredentials: reqCreds || 'Check documentation',
          compatibilitySummary: compat || research.summary.slice(0, 400),
          status: pricing === 'PAID' ? 'WAITING_APPROVAL' : 'EVALUATED',
        });
      }

      await appendExecutionLog(uid, {
        agentRole: 'TOOL_DISCOVERY',
        action: 'TOOLS_EVALUATED',
        outcome: 'SUCCESS',
        detail: `Evaluated tools for capability gap: "${need.trim()}"`,
      });
      setNeed('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tool discovery failed.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-white tracking-tight">Autonomous Tool Discovery</h2>
        <p className="text-sm text-slate-400 mt-1">
          Identify capability gaps, evaluate open-source and free-tier software, verify credential needs, and manage the
          Tool Registry. Untrusted downloads are never executed automatically.
        </p>
      </div>

      <form
        onSubmit={handleDiscoverTools}
        className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 flex flex-col sm:flex-row gap-3"
      >
        <input
          type="text"
          value={need}
          onChange={(e) => setNeed(e.target.value)}
          placeholder="Describe missing capability (e.g., Free open-source short-form video editor or email verification)..."
          className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-sm text-slate-100"
        />
        <button
          type="submit"
          disabled={searching || !need.trim()}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium flex items-center justify-center gap-2 shrink-0 cursor-pointer"
        >
          <Search className="w-4 h-4" />
          <span>{searching ? 'Evaluating Tools...' : 'Discover Free Tools'}</span>
        </button>
      </form>

      {error && (
        <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs text-rose-200">{error}</div>
      )}

      {tools.length === 0 ? (
        <div className="bg-[#11151E] border border-slate-800/80 rounded-2xl p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-200">Tool Registry is empty</p>
          <p className="text-xs text-slate-400">Search for a capability above to evaluate free and open-source tools.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {tools.map((tool) => (
            <div key={tool.id} className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-mono text-slate-400">
                    <span className="text-blue-400 font-semibold">{tool.pricingModel.replace(/_/g, ' ')}</span>
                    {tool.category && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>{tool.category}</span>
                      </>
                    )}
                    <span aria-hidden="true"> · </span>
                    <span>{tool.status}</span>
                  </div>
                  <h3 className="text-base font-semibold text-white">{tool.name}</h3>
                  {tool.sourceUrl && (
                    <a
                      href={tool.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-mono text-blue-400 hover:underline block truncate"
                    >
                      {tool.sourceUrl}
                    </a>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {tool.status !== 'REGISTERED' && (
                    <button
                      type="button"
                      onClick={() => updateDiscoveredToolStatus(tool.id, 'REGISTERED')}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer"
                    >
                      Register
                    </button>
                  )}
                  {tool.status !== 'REJECTED' && (
                    <button
                      type="button"
                      onClick={() => updateDiscoveredToolStatus(tool.id, 'REJECTED')}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#171C28] hover:bg-slate-800 text-slate-400 text-xs cursor-pointer"
                    >
                      Reject
                    </button>
                  )}
                </div>
              </div>

              {tool.compatibilitySummary && (
                <p className="text-xs text-slate-300 leading-relaxed">{tool.compatibilitySummary}</p>
              )}
              {tool.requiredCredentials && (
                <div className="text-[11px] font-mono text-slate-400 border-t border-slate-800/70 pt-2.5">
                  Credentials: {tool.requiredCredentials}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface IntegrationsProps {
  providers: ProviderInventoryItem[];
  channels: ChannelInventoryItem[];
  onRefresh: () => Promise<void>;
  onNavigate: (sec: NavSection) => void;
}

export function IntegrationsView({ providers, channels, onRefresh, onNavigate }: IntegrationsProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">Integrations &amp; Credentials</h2>
          <p className="text-sm text-slate-400 mt-1">
            Live audit of server-side environment variables and external service connectors. Secrets are never exposed to
            the browser.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => void onRefresh()}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#11151E] hover:bg-[#171C28] border border-slate-800 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Audit</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('self-config')}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
          >
            Self-Config Engine
          </button>
        </div>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-medium text-slate-300">Operational Channels &amp; Runtime</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {channels.map((ch) => (
            <div key={ch.key} className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white">{ch.name}</span>
                {ch.configured ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 text-amber-400 shrink-0" />
                )}
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">{ch.description}</p>
              <div className="text-[11px] font-mono pt-1">
                {ch.configured ? (
                  <span className="text-emerald-400">Ready</span>
                ) : (
                  <span className="text-amber-400">Missing: {ch.missingEnvVars.join(', ')}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-medium text-slate-300">AI Provider Credentials (Server Secrets)</h3>
        <div className="bg-[#11151E] border border-slate-800/90 rounded-2xl divide-y divide-slate-800/80">
          {providers.map((p) => (
            <div key={p.providerKey} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <KeyRound className={`w-4 h-4 ${p.hasCredentials ? 'text-emerald-400' : 'text-slate-500'}`} />
                <div>
                  <div className="text-sm font-medium text-white">{p.displayName}</div>
                  <div className="text-xs font-mono text-slate-400">
                    Env: {p.envVarsRequired.join(', ')}
                  </div>
                </div>
              </div>
              <div className="text-xs font-mono">
                {p.hasCredentials ? (
                  <span className="text-emerald-400">Configured on server</span>
                ) : (
                  <span className="text-amber-400">Missing ({p.missingEnvVars.join(', ')})</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
