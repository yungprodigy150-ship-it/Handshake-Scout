import { useState } from 'react';
import { BookmarkPlus, ExternalLink, Globe, Play, Search } from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import {
  appendExecutionLog,
  createMemoryEntry,
  formatBusinessContext,
  updateAgentConfig,
} from '../lib/firestoreStore';
import type {
  AgentConfigDoc,
  AgentProviderPreference,
  AgentRoleKey,
  AIProviderDoc,
  BusinessProfileDoc,
  NavSection,
  OrgSettingsDoc,
  ProviderInventoryItem,
  StructuredResearchFinding,
  SupportingModelEntry,
  TaskCategory,
} from '../types';

const AGENT_TASK_CATEGORY: Record<AgentRoleKey, TaskCategory> = {
  EXECUTIVE: 'EXECUTIVE_PLANNING',
  RESEARCH: 'RESEARCH_GROUNDED',
  BROWSER: 'BROWSER_EXTRACTION',
  LEAD_HUNTER: 'LEAD_DISCOVERY',
  OUTREACH: 'OUTREACH_WRITING',
  CONTENT: 'CONTENT_WRITING',
  CAMPAIGN: 'CAMPAIGN_STRATEGY',
  GROWTH_STRATEGIST: 'CAMPAIGN_STRATEGY',
  AI_SYSTEMS: 'CODE_TECH_SYSTEMS',
  TOOL_DISCOVERY: 'RESEARCH_GROUNDED',
  ANALYTICS: 'ANALYTICS_REASONING',
};

interface WorkforceProps {
  uid: string;
  agents: AgentConfigDoc[];
  providerInventory: ProviderInventoryItem[];
  providers: AIProviderDoc[];
  supportingModels?: SupportingModelEntry[];
  activeBusiness: BusinessProfileDoc | null;
  businesses: BusinessProfileDoc[];
  orgSettings?: OrgSettingsDoc | null;
}

export function WorkforceView({
  uid,
  agents,
  providerInventory,
  supportingModels = [],
  activeBusiness,
  businesses,
  orgSettings,
}: WorkforceProps) {
  const [taskPrompts, setTaskPrompts] = useState<Record<string, string>>({});
  const [runningAgentId, setRunningAgentId] = useState<string | null>(null);
  const [agentOutputs, setAgentOutputs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const primaryBusiness = activeBusiness || businesses.find((b) => b.isPrimary) || businesses[0];

  const handleToggleAgent = async (agent: AgentConfigDoc) => {
    await updateAgentConfig(agent.id, { enabled: !agent.enabled });
  };

  const handleChangeModel = async (agent: AgentConfigDoc, providerPref: AgentProviderPreference) => {
    if (providerPref === 'auto') {
      await updateAgentConfig(agent.id, {
        preferredProvider: 'auto',
        preferredModel: 'auto',
      });
      return;
    }
    const inv = providerInventory.find((p) => p.providerKey === providerPref);
    const defaultModel = inv?.recommendedFreeModels[0] || 'auto';
    await updateAgentConfig(agent.id, {
      preferredProvider: providerPref,
      preferredModel: defaultModel,
    });
  };

  const handleRunDirectTask = async (agent: AgentConfigDoc) => {
    const promptText = (taskPrompts[agent.id] || '').trim();
    if (!promptText) return;
    setRunningAgentId(agent.id);
    setError(null);
    const nowIso = new Date().toISOString();
    try {
      const res = await apiFetch<{
        text: string;
        providerUsed: string;
        modelUsed: string;
        latencyMs: number;
      }>('/api/ai/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: `Business Context:\n${formatBusinessContext(primaryBusiness)}\n\nTask: ${promptText}`,
          systemInstruction: `You are the ${agent.name} (${agent.roleKey}) of Handshake Scout. ${agent.mandate || ''}`,
          preferredProvider: (agent.preferredProvider as AgentProviderPreference) || 'auto',
          preferredModel: agent.preferredModel || 'auto',
          fallbackProvider: (agent.fallbackProvider as AgentProviderPreference) || 'auto',
          taskCategory: AGENT_TASK_CATEGORY[agent.roleKey],
          providerPriorities: orgSettings?.providerPriorities,
          allowAutoFailover: orgSettings?.allowAutoFailover ?? true,
          monthlyBudgetUsd: orgSettings?.monthlyBudgetUsd ?? 0,
        }),
      });
      setAgentOutputs((prev) => ({
        ...prev,
        [agent.id]: `[${res.providerUsed}/${res.modelUsed} · ${res.latencyMs}ms]\n${res.text}`,
      }));
      await updateAgentConfig(agent.id, {
        lastStatus: 'COMPLETED',
        lastRunAt: nowIso,
        lastError: '',
      });
      await appendExecutionLog(uid, {
        agentRole: agent.roleKey,
        action: 'DIRECT_AGENT_RUN',
        outcome: 'SUCCESS',
        detail: `${agent.name} executed task via ${res.providerUsed}/${res.modelUsed}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Agent execution failed.';
      setError(msg);
      await updateAgentConfig(agent.id, {
        lastStatus: 'FAILED',
        lastRunAt: nowIso,
        lastError: msg.slice(0, 800),
      }).catch(() => undefined);
    } finally {
      setRunningAgentId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-white tracking-tight">AI Workforce</h2>
        <p className="text-sm text-slate-400 mt-1">
          Configure model routing across all {agents.length || 11} specialized agents (including Growth Strategist),
          inspect capabilities &amp; tools, and run direct tasks scoped to {primaryBusiness?.name || 'the active business'}.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs text-rose-200">{error}</div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {agents.map((agent) => {
          const isAutoProvider = !agent.preferredProvider || agent.preferredProvider === 'auto';
          const inv = isAutoProvider
            ? undefined
            : providerInventory.find((p) => p.providerKey === agent.preferredProvider);
          const registryModels = supportingModels
            .filter(
              (m) =>
                m.status !== 'DEPRECATED' &&
                m.status !== 'PAYG_BLOCKED' &&
                (isAutoProvider || m.providerKey === agent.preferredProvider)
            )
            .slice(0, 12)
            .map((m) => m.modelId);
          const models = Array.from(
            new Set([
              'auto',
              ...(agent.preferredModel ? [agent.preferredModel] : []),
              ...(inv?.recommendedFreeModels || []),
              ...registryModels,
            ])
          );
          return (
            <div
              key={agent.id}
              className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-4 flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                      <span className="text-blue-400">{agent.roleKey}</span>
                      {agent.lastStatus && (
                        <>
                          <span className="text-slate-600">·</span>
                          <span
                            className={
                              agent.lastStatus === 'FAILED'
                                ? 'text-rose-400'
                                : agent.lastStatus === 'COMPLETED'
                                ? 'text-emerald-400'
                                : 'text-slate-400'
                            }
                          >
                            {agent.lastStatus}
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-base font-semibold text-white mt-0.5">{agent.name}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleAgent(agent)}
                    className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                      agent.enabled
                        ? 'bg-emerald-950/40 border-emerald-700/50 text-emerald-300'
                        : 'bg-[#171C28] border-slate-700 text-slate-400'
                    }`}
                  >
                    {agent.enabled ? 'Enabled' : 'Paused'}
                  </button>
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">{agent.mandate}</p>

                {((agent.capabilities && agent.capabilities.length > 0) ||
                  (agent.tools && agent.tools.length > 0)) && (
                  <div className="space-y-1.5 text-[11px] bg-[#090B10] border border-slate-800/80 rounded-xl p-3">
                    {agent.capabilities && agent.capabilities.length > 0 && (
                      <div className="text-slate-300">
                        <span className="font-mono text-slate-500">Capabilities: </span>
                        {agent.capabilities.join(' · ')}
                      </div>
                    )}
                    {agent.tools && agent.tools.length > 0 && (
                      <div className="text-blue-300 font-mono">
                        <span className="text-slate-500">Tools: </span>
                        {agent.tools.join(' · ')}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Primary Provider</label>
                    <select
                      value={agent.preferredProvider || 'auto'}
                      onChange={(e) => handleChangeModel(agent, e.target.value as AgentProviderPreference)}
                      className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-200"
                    >
                      <option value="auto">Auto (Capability-Routed)</option>
                      {providerInventory.map((p) => (
                        <option key={p.providerKey} value={p.providerKey}>
                          {p.displayName}{' '}
                          {p.costTier === 'PAYG'
                            ? '(PAYG — Blocked at $0)'
                            : p.hasCredentials
                            ? ''
                            : '(No Key)'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Model</label>
                    <select
                      value={agent.preferredModel || 'auto'}
                      onChange={(e) => updateAgentConfig(agent.id, { preferredModel: e.target.value })}
                      className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs font-mono text-slate-200"
                    >
                      {models.map((m) => (
                        <option key={m} value={m}>
                          {m === 'auto' ? 'auto (Best Free Model for Task)' : m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Fallback Provider</label>
                    <select
                      value={agent.fallbackProvider || 'auto'}
                      onChange={(e) => updateAgentConfig(agent.id, { fallbackProvider: e.target.value })}
                      className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-200"
                    >
                      <option value="auto">Auto (Priority Cascade)</option>
                      {providerInventory.map((p) => (
                        <option key={p.providerKey} value={p.providerKey}>
                          {p.displayName}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {agent.lastError && (
                  <div className="text-[11px] text-rose-300 bg-rose-950/30 border border-rose-900/50 rounded-lg p-2">
                    Last Error: {agent.lastError}
                  </div>
                )}
              </div>

              <div className="border-t border-slate-800/80 pt-3 space-y-2.5">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={taskPrompts[agent.id] || ''}
                    onChange={(e) => setTaskPrompts((prev) => ({ ...prev, [agent.id]: e.target.value }))}
                    placeholder={`Assign direct task to ${agent.name}...`}
                    className="flex-1 min-h-[40px] px-3 py-2 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={!agent.enabled || runningAgentId === agent.id || !(taskPrompts[agent.id] || '').trim()}
                    onClick={() => handleRunDirectTask(agent)}
                    className="min-h-[40px] px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{runningAgentId === agent.id ? 'Running...' : 'Run'}</span>
                  </button>
                </div>

                {agentOutputs[agent.id] && (
                  <div className="p-3 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-300 whitespace-pre-wrap max-h-48 overflow-y-auto">
                    {agentOutputs[agent.id]}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface IntelligenceProps {
  uid: string;
  activeBusiness: BusinessProfileDoc | null;
  businesses: BusinessProfileDoc[];
  orgSettings?: OrgSettingsDoc | null;
  onNavigate: (section: NavSection) => void;
}

export function IntelligenceView({ uid, activeBusiness, businesses, orgSettings, onNavigate }: IntelligenceProps) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    query: string;
    summary: string;
    sources: Array<{ title: string; uri: string }>;
    findings: StructuredResearchFinding[];
    latencyMs: number;
    groundingMode?: 'GEMINI_GOOGLE_SEARCH' | 'CHROMIUM_SEARCH_FALLBACK';
    providerUsed?: string;
  } | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const primaryBusiness = activeBusiness || businesses.find((b) => b.isPrimary) || businesses[0];

  const handleResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError(null);
    setSavedNotice(false);
    try {
      const resp = await apiFetch<{
        summary: string;
        sources: Array<{ title: string; uri: string }>;
        findings?: StructuredResearchFinding[];
        latencyMs: number;
        groundingMode?: 'GEMINI_GOOGLE_SEARCH' | 'CHROMIUM_SEARCH_FALLBACK';
        providerUsed?: string;
      }>('/api/intelligence/research', {
        method: 'POST',
        body: JSON.stringify({
          structured: true,
          query: `${formatBusinessContext(primaryBusiness)}\nResearch Topic: ${query.trim()}`,
          providerPriorities: orgSettings?.providerPriorities,
          allowAutoFailover: orgSettings?.allowAutoFailover ?? true,
          monthlyBudgetUsd: orgSettings?.monthlyBudgetUsd ?? 0,
        }),
      });
      setResult({
        query: query.trim(),
        summary: resp.summary,
        sources: resp.sources,
        findings: resp.findings || [],
        latencyMs: resp.latencyMs,
        groundingMode: resp.groundingMode,
        providerUsed: resp.providerUsed,
      });
      await appendExecutionLog(uid, {
        agentRole: 'RESEARCH',
        action: 'STRUCTURED_RESEARCH',
        outcome: 'SUCCESS',
        detail: `Researched "${query.trim()}" (${resp.findings?.length || 0} findings, ${resp.sources.length} sources, ${resp.latencyMs}ms)`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Research request failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenInBrowser = async (url: string) => {
    await apiFetch('/api/browser/tabs', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
    onNavigate('browser');
  };

  const handleSaveMemory = async () => {
    if (!result) return;
    const topFinding = result.findings[0];
    await createMemoryEntry(uid, {
      businessId: primaryBusiness?.id || '',
      category: 'RESEARCH',
      title: `Intel: ${result.query}`.slice(0, 180),
      content: `${result.summary}\n\nVerified Sources:\n${result.sources.map((s) => `- ${s.title}: ${s.uri}`).join('\n')}`,
      tags: ['intelligence', 'grounded-search', 'structured'],
      sourceAgent: 'RESEARCH',
      sourceUrl: topFinding?.sourceUrl || result.sources[0]?.uri || '',
      discoveryDate: topFinding?.discoveryDate || new Date().toISOString(),
      confidence: topFinding?.confidence || (result.sources.length >= 2 ? 'HIGH' : 'MEDIUM'),
    });
    setSavedNotice(true);
  };

  const presets = [
    `Active online communities and job boards in Ghana (Kumasi, Accra, Takoradi, Tamale) for temporary workers and local SMEs`,
    `Small businesses in Ghana needing reliable delivery, cleaning, moving, and event staff`,
    `Competing temporary staffing and gig marketplaces operating across Ghana and West Africa`,
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-white tracking-tight">Market &amp; Competitor Intelligence</h2>
        <p className="text-sm text-slate-400 mt-1">
          Structured live research for {primaryBusiness?.name || 'Handshake'} using Playwright Chromium web search
          and multi-provider routed synthesis (with Gemini Google Search grounding when available), returning verified
          URLs and confidence levels.
        </p>
      </div>

      <form
        onSubmit={handleResearch}
        className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 flex flex-col sm:flex-row gap-3"
      >
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="e.g., Active youth job forums and SME directories in Kumasi and Takoradi..."
          className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-sm text-slate-100"
        />
        <button
          type="submit"
          disabled={loading || !query.trim()}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium flex items-center justify-center gap-2 shrink-0 cursor-pointer"
        >
          <Search className="w-4 h-4" />
          <span>{loading ? 'Researching...' : 'Run Structured Research'}</span>
        </button>
      </form>

      <div className="flex flex-wrap gap-2">
        {presets.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => setQuery(preset)}
            className="px-3 py-1.5 rounded-lg bg-[#11151E] hover:bg-[#171C28] border border-slate-800 text-xs text-slate-300 text-left cursor-pointer"
          >
            {preset}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs text-rose-200">{error}</div>
      )}

      {result && (
        <div className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
            <div className="space-y-1">
              <div className="text-xs font-mono text-slate-400">
                {result.groundingMode === 'CHROMIUM_SEARCH_FALLBACK'
                  ? 'Chromium Search Fallback'
                  : 'Gemini Search Grounding'}
                {result.providerUsed ? ` (${result.providerUsed})` : ''} · {result.findings.length} Finding(s) ·{' '}
                {result.sources.length} Source(s) · {result.latencyMs}ms
              </div>
              <h3 className="text-lg font-semibold text-white">{result.query}</h3>
            </div>
            <button
              type="button"
              onClick={handleSaveMemory}
              disabled={savedNotice}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-100 flex items-center gap-1.5 cursor-pointer"
            >
              <BookmarkPlus className="w-4 h-4 text-blue-400" />
              <span>{savedNotice ? 'Saved to Memory' : 'Save to Memory'}</span>
            </button>
          </div>

          <div className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">{result.summary}</div>

          {result.findings.length > 0 && (
            <div className="border-t border-slate-800/80 pt-4 space-y-3">
              <div className="text-xs font-medium text-slate-400">Structured Findings &amp; Confidence Levels</div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {result.findings.map((f, idx) => (
                  <div
                    key={idx}
                    className="p-4 rounded-xl bg-[#0D1118] border border-slate-800/90 space-y-2.5 flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                        <span
                          className={
                            f.confidence === 'HIGH'
                              ? 'text-emerald-400 font-semibold'
                              : f.confidence === 'LOW'
                              ? 'text-amber-400 font-semibold'
                              : 'text-blue-400 font-semibold'
                          }
                        >
                          {f.confidence} CONFIDENCE
                        </span>
                        <span className="text-slate-500">
                          Discovered {new Date(f.discoveryDate).toLocaleDateString()}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-white leading-snug">{f.summary}</div>
                      <p className="text-xs text-slate-300 leading-relaxed">{f.relevantInfo}</p>
                      {f.confidenceRationale && (
                        <p className="text-[11px] text-slate-400 italic">{f.confidenceRationale}</p>
                      )}
                    </div>

                    {f.sourceUrl && (
                      <div className="pt-2 border-t border-slate-800/70 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono text-slate-400 truncate">{f.sourceUrl}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleOpenInBrowser(f.sourceUrl)}
                            className="px-2.5 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 text-[11px] flex items-center gap-1 cursor-pointer"
                          >
                            <Globe className="w-3 h-3" />
                            <span>Browse</span>
                          </button>
                          <a
                            href={f.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="Open source URL"
                            className="p-1.5 rounded-lg bg-[#171C28] text-slate-400 hover:text-white"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {result.sources.length > 0 && (
            <div className="border-t border-slate-800/80 pt-4 space-y-2.5">
              <div className="text-xs font-medium text-slate-400">Verified Web Sources</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {result.sources.map((src, i) => (
                  <div
                    key={i}
                    className="p-3 rounded-xl bg-[#0D1118] border border-slate-800/80 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-200 truncate">{src.title}</div>
                      <div className="text-[11px] font-mono text-slate-500 truncate">{src.uri}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenInBrowser(src.uri)}
                        className="px-2.5 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 text-xs flex items-center gap-1 cursor-pointer"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>Browse</span>
                      </button>
                      <a
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Open external link"
                        className="p-1.5 rounded-lg bg-[#171C28] text-slate-400 hover:text-white"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
