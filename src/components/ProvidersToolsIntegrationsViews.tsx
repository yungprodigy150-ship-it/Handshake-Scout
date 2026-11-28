import { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  KeyRound,
  RefreshCw,
  Search,
  Wrench,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import {
  appendExecutionLog,
  createDiscoveredTool,
  updateDiscoveredToolStatus,
  upsertAIProvider,
} from '../lib/firestoreStore';
import type {
  AIProviderDoc,
  ChannelInventoryItem,
  DiscoveredToolDoc,
  NavSection,
  ProviderInventoryItem,
  ProviderKey,
  ProviderUsageStat,
} from '../types';

interface ProviderManagerProps {
  uid: string;
  inventory: ProviderInventoryItem[];
  savedProviders: AIProviderDoc[];
  providerUsage: ProviderUsageStat[];
  onRefreshInventory: () => Promise<void>;
}

export function AIProviderManagerView({
  uid,
  inventory,
  savedProviders,
  providerUsage,
  onRefreshInventory,
}: ProviderManagerProps) {
  const [testingKey, setTestingKey] = useState<ProviderKey | null>(null);
  const [customEndpoints, setCustomEndpoints] = useState<Record<string, string>>({});
  const [selectedModels, setSelectedModels] = useState<Record<string, string>>({});
  const [discoveredModelsMap, setDiscoveredModelsMap] = useState<Record<string, string[]>>({});
  const [testNotice, setTestNotice] = useState<string | null>(null);

  const handleTestProvider = async (item: ProviderInventoryItem) => {
    setTestingKey(item.providerKey);
    setTestNotice(null);
    const saved = savedProviders.find((s) => s.providerKey === item.providerKey);
    const endpoint = customEndpoints[item.providerKey] ?? saved?.endpointUrl ?? item.defaultEndpoint;
    const model = selectedModels[item.providerKey] ?? saved?.selectedModel ?? item.recommendedFreeModels[0];

    try {
      const res = await apiFetch<{
        providerKey: ProviderKey;
        status: 'OPERATIONAL' | 'MISSING_CREDENTIALS' | 'UNREACHABLE';
        latencyMs: number;
        testedModel: string;
        availableModels: string[];
        error?: string;
      }>('/api/providers/test', {
        method: 'POST',
        body: JSON.stringify({
          providerKey: item.providerKey,
          customEndpoint: endpoint !== 'Not configured' ? endpoint : undefined,
          selectedModel: model,
        }),
      });

      await upsertAIProvider(uid, {
        providerKey: item.providerKey,
        displayName: item.displayName,
        endpointUrl: endpoint,
        selectedModel: res.testedModel,
        costTier: item.costTier,
        status: res.status,
        lastError: res.error || '',
        lastLatencyMs: res.latencyMs,
      });

      await appendExecutionLog(uid, {
        agentRole: 'AI_SYSTEMS',
        action: 'PROVIDER_TESTED',
        outcome: res.status === 'OPERATIONAL' ? 'SUCCESS' : 'FAILED',
        detail: `${item.displayName}: ${res.status} (${res.latencyMs}ms)${res.error ? ` — ${res.error}` : ''}`,
      });

      if (res.availableModels?.length) {
        setDiscoveredModelsMap((prev) => ({ ...prev, [item.providerKey]: res.availableModels }));
      }
      await onRefreshInventory();

      setTestNotice(
        res.status === 'OPERATIONAL'
          ? `${item.displayName} verified operational (${res.latencyMs}ms; ${res.availableModels.length} model(s) available).`
          : `${item.displayName}: ${res.status} — ${res.error || 'Check configuration'}`
      );
    } catch (err) {
      setTestNotice(err instanceof Error ? err.message : 'Test request failed.');
    } finally {
      setTestingKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">AI Provider Manager</h2>
          <p className="text-sm text-slate-400 mt-1">
            Multi-provider routing across Gemini, Groq, OpenRouter, Hugging Face, Ollama, and OpenAI-compatible
            endpoints. Providers are only marked operational after a verified live test.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onRefreshInventory()}
          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#11151E] hover:bg-[#171C28] border border-slate-800 text-xs text-slate-200 flex items-center gap-1.5 self-start cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Re-scan Server Env</span>
        </button>
      </div>

      {testNotice && (
        <div className="p-3.5 rounded-xl bg-[#11151E] border border-blue-500/40 text-xs text-slate-200">
          {testNotice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {inventory.map((item) => {
          const saved = savedProviders.find((s) => s.providerKey === item.providerKey);
          const usage = providerUsage.find((u) => u.providerKey === item.providerKey);
          const status = saved?.status || usage?.lastStatus || (item.hasCredentials ? 'UNTESTED' : 'MISSING_CREDENTIALS');
          const modelOptions = Array.from(
            new Set([...(discoveredModelsMap[item.providerKey] || []), ...item.recommendedFreeModels])
          );
          const currentModel = selectedModels[item.providerKey] ?? saved?.selectedModel ?? modelOptions[0];

          return (
            <div key={item.providerKey} className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs font-mono">
                    <span
                      className={
                        status === 'OPERATIONAL'
                          ? 'text-emerald-400 font-semibold'
                          : status === 'MISSING_CREDENTIALS'
                          ? 'text-amber-400'
                          : status === 'UNREACHABLE'
                          ? 'text-rose-400'
                          : 'text-slate-400'
                      }
                    >
                      {status.replace(/_/g, ' ')}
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
                  <label className="block text-[11px] text-slate-400 mb-1">Active Model</label>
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

              {saved?.lastError && status !== 'OPERATIONAL' && (
                <div className="text-[11px] text-rose-300 bg-rose-950/30 border border-rose-900/50 rounded-lg p-2.5">
                  {saved.lastError}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface ToolDiscoveryProps {
  uid: string;
  tools: DiscoveredToolDoc[];
}

export function ToolDiscoveryView({ uid, tools }: ToolDiscoveryProps) {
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
          }),
        }
      );

      const parsedResp = await apiFetch<{ text: string }>('/api/ai/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: `List up to 3 evaluated tools from this research using strict pipe-delimited lines:\nName | Category | https://url | OPEN_SOURCE or FREE_TIER or FREEMIUM or PAID | Required Credentials | Compatibility Summary\n\nResearch:\n${research.summary}\nSources:\n${research.sources.map((s) => s.uri).join('\n')}`,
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
