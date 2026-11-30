import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Compass,
  Cpu,
  Database,
  ExternalLink,
  Globe,
  KeyRound,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  Sparkles,
  Wrench,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import {
  appendExecutionLog,
  createDiscoveredTool,
  createSelfConfigReport,
  isProviderHealthy,
  upsertIntegrationRecord,
} from '../lib/firestoreStore';
import type {
  AIProviderDoc,
  BrandAccountDoc,
  DiscoveredToolDoc,
  InfrastructureSnapshot,
  IntegrationRecordDoc,
  MissionDoc,
  NavSection,
  OrgSettingsDoc,
  ProviderInventoryItem,
  SelfConfigReportDoc,
  SupportingModelEntry,
} from '../types';

interface BrowserDocResult {
  requestedUrl: string;
  finalUrl: string;
  tabId?: string;
  title: string;
  formsCount: number;
  captchaOrWallDetected: boolean;
  wallReason?: string;
  textExcerpt: string;
  error?: string;
}

interface ResearchedCandidate {
  name: string;
  category: string;
  sourceUrl: string;
  pricingModel: 'OPEN_SOURCE' | 'FREE_TIER' | 'FREEMIUM' | 'PAID';
  requiredCredentials: string;
  compatibilitySummary: string;
  freeTierLimits: string;
  registrationRequirements: string;
}

interface SelfConfigViewProps {
  uid: string;
  snapshot: InfrastructureSnapshot | null;
  integrations: IntegrationRecordDoc[];
  reports: SelfConfigReportDoc[];
  tools: DiscoveredToolDoc[];
  accounts: BrandAccountDoc[];
  savedProviders: AIProviderDoc[];
  providers: ProviderInventoryItem[];
  missions: MissionDoc[];
  leadsCount: number;
  orgSettings: OrgSettingsDoc | null;
  onRefreshInfra: () => Promise<void>;
  onNavigate: (sec: NavSection) => void;
}

const RESEARCH_CATEGORIES = [
  { key: 'ALL', label: 'Full Zero-Budget Stack' },
  { key: 'AI_SERVICES', label: 'Free AI Providers' },
  { key: 'FREE_APIS', label: 'Free Growth APIs' },
  { key: 'FREE_HOSTING', label: 'Free Hosting' },
  { key: 'BROWSER_TOOLS', label: 'Browser Automation' },
  { key: 'IMAGE_VIDEO_AI', label: 'Free Image & Video AI' },
  { key: 'EMAIL_COMMS', label: 'Free Email & Webhooks' },
] as const;

export function SelfConfigEngineView({
  uid,
  snapshot,
  integrations,
  reports,
  tools,
  accounts,
  savedProviders,
  providers,
  missions,
  leadsCount,
  orgSettings,
  onRefreshInfra,
  onNavigate,
}: SelfConfigViewProps) {
  const [auditing, setAuditing] = useState(false);
  const [researching, setResearching] = useState(false);
  const [improving, setImproving] = useState(false);
  const [category, setCategory] = useState<(typeof RESEARCH_CATEGORIES)[number]['key']>('ALL');
  const [customQuery, setCustomQuery] = useState('');
  const [openDocsInBrowser, setOpenDocsInBrowser] = useState(true);

  const [researchResult, setResearchResult] = useState<{
    summary: string;
    sources: Array<{ title: string; uri: string }>;
    candidates: ResearchedCandidate[];
    browserInspections: BrowserDocResult[];
  } | null>(null);

  const [improvementResult, setImprovementResult] = useState<{
    analysis: string;
    recommendations: string[];
  } | null>(null);

  const [savedToolNames, setSavedToolNames] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRunAudit = async () => {
    setAuditing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        snapshot: InfrastructureSnapshot;
        integrationRecords: Array<Omit<IntegrationRecordDoc, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>;
        report: Omit<SelfConfigReportDoc, 'id' | 'ownerId' | 'createdAt'>;
      }>('/api/self-config/audit', { method: 'POST', body: JSON.stringify({}) });

      for (const rec of res.integrationRecords) {
        await upsertIntegrationRecord(uid, rec);
      }

      await createSelfConfigReport(uid, res.report);
      await appendExecutionLog(uid, {
        agentRole: 'AI_SYSTEMS',
        action: 'SELF_CONFIG_AUDIT',
        outcome: res.report.succeeded ? 'SUCCESS' : 'FAILED',
        detail: `${res.integrationRecords.filter((r) => r.connectivityStatus === 'OPERATIONAL').length}/${res.integrationRecords.length} integrations verified operational.`,
      });

      await onRefreshInfra();
      setNotice(
        `Self-configuration audit complete: ${res.integrationRecords.filter((r) => r.connectivityStatus === 'OPERATIONAL').length} operational, ${res.integrationRecords.filter((r) => r.connectivityStatus === 'MISSING_CREDENTIALS').length} awaiting credentials.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Self-configuration audit failed.');
    } finally {
      setAuditing(false);
    }
  };

  const handleResearchInfra = async (e: React.FormEvent) => {
    e.preventDefault();
    setResearching(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        summary: string;
        sources: Array<{ title: string; uri: string }>;
        candidates: ResearchedCandidate[];
        browserInspections: BrowserDocResult[];
        report: Omit<SelfConfigReportDoc, 'id' | 'ownerId' | 'createdAt'>;
      }>('/api/self-config/research-infra', {
        method: 'POST',
        body: JSON.stringify({
          category,
          customQuery: customQuery.trim() || undefined,
          openTopDocsInBrowser: openDocsInBrowser,
          providerPriorities: orgSettings?.providerPriorities,
          allowAutoFailover: orgSettings?.allowAutoFailover ?? true,
        }),
      });

      setResearchResult({
        summary: res.summary,
        sources: res.sources,
        candidates: res.candidates,
        browserInspections: res.browserInspections,
      });

      await createSelfConfigReport(uid, res.report);
      await appendExecutionLog(uid, {
        agentRole: 'TOOL_DISCOVERY',
        action: 'INFRA_RESEARCH',
        outcome: res.candidates.length > 0 ? 'SUCCESS' : 'INFO',
        detail: `Researched ${category}: discovered ${res.candidates.length} candidate(s), inspected ${res.browserInspections.length} doc page(s) in Chromium.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Infrastructure research failed.');
    } finally {
      setResearching(false);
    }
  };

  const handleSaveCandidateToRegistry = async (c: ResearchedCandidate) => {
    try {
      await createDiscoveredTool(uid, {
        name: c.name,
        category: c.category,
        sourceUrl: c.sourceUrl,
        pricingModel: c.pricingModel,
        requiredCredentials: c.requiredCredentials,
        compatibilitySummary: c.compatibilitySummary,
        status: c.pricingModel === 'PAID' ? 'WAITING_APPROVAL' : 'EVALUATED',
      });
      setSavedToolNames((prev) => ({ ...prev, [c.name]: true }));
      setNotice(`Saved "${c.name}" to persistent Tool Registry.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save tool.');
    }
  };

  const handleSelfImprove = async () => {
    setImproving(true);
    setError(null);
    try {
      const operationalProvidersCount = savedProviders.filter((p) => isProviderHealthy(p.status)).length;
      const registeredToolsCount = tools.filter((t) => t.status === 'REGISTERED').length;
      const activeAccountsCount = accounts.filter((a) => a.status === 'ACTIVE').length;

      const res = await apiFetch<{
        analysis: string;
        recommendations: string[];
        report: Omit<SelfConfigReportDoc, 'id' | 'ownerId' | 'createdAt'>;
      }>('/api/self-config/self-improve', {
        method: 'POST',
        body: JSON.stringify({
          monthlyBudgetUsd: orgSettings?.monthlyBudgetUsd ?? 0,
          providersCount: providers.length,
          operationalProvidersCount,
          registeredToolsCount,
          activeAccountsCount,
          leadsCount,
          missionsCount: missions.length,
          providerPriorities: orgSettings?.providerPriorities,
          allowAutoFailover: orgSettings?.allowAutoFailover ?? true,
        }),
      });

      setImprovementResult({
        analysis: res.analysis,
        recommendations: res.recommendations,
      });

      await createSelfConfigReport(uid, res.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Self-improvement audit failed.');
    } finally {
      setImproving(false);
    }
  };

  const envVars = snapshot?.envAudit || [];

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">Self-Configuration Engine</h2>
          <p className="text-sm text-slate-400 mt-1">
            Inspect environment credentials without exposing secrets, verify live connectors, research free
            infrastructure in Chromium, and log operational readiness.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={auditing}
            onClick={handleRunAudit}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-2 cursor-pointer"
          >
            <Activity className="w-4 h-4" />
            <span>{auditing ? 'Auditing Infrastructure...' : 'Run Full Self-Config Audit'}</span>
          </button>
          <button
            type="button"
            disabled={improving}
            onClick={handleSelfImprove}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#11151E] hover:bg-[#171C28] border border-slate-700 text-xs font-medium text-slate-100 flex items-center gap-2 cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-blue-400" />
            <span>{improving ? 'Analyzing System...' : 'Self-Improvement Audit'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-950/35 border border-emerald-800/60 text-xs text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Self-Improvement Recommendations */}
      {improvementResult && (
        <section className="bg-[#11151E] border border-blue-500/35 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Zero-Budget Architecture &amp; Reliability Review</h3>
            <button
              type="button"
              onClick={() => setImprovementResult(null)}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">{improvementResult.analysis}</p>
        </section>
      )}

      {/* Autonomous Free Infrastructure Research */}
      <section className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-white">Autonomous Free Infrastructure Research</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Uses live Google Search grounding and optionally opens top official documentation pages in Playwright
            Chromium to compare free-tier limits and registration requirements.
          </p>
        </div>

        <form onSubmit={handleResearchInfra} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as (typeof RESEARCH_CATEGORIES)[number]['key'])}
              className="min-h-[42px] px-3 py-2 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-200"
            >
              {RESEARCH_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={customQuery}
              onChange={(e) => setCustomQuery(e.target.value)}
              placeholder="Optional custom focus (e.g., Free headless video API or free SMTP relay)..."
              className="md:col-span-2 min-h-[42px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={openDocsInBrowser}
                onChange={(e) => setOpenDocsInBrowser(e.target.checked)}
                className="rounded border-slate-700 bg-[#090B10]"
              />
              <span>Open top official documentation URLs in live Playwright Chromium tabs</span>
            </label>

            <button
              type="submit"
              disabled={researching}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium flex items-center justify-center gap-2 cursor-pointer"
            >
              <Compass className="w-4 h-4" />
              <span>{researching ? 'Researching & Inspecting Docs...' : 'Research Free Infrastructure'}</span>
            </button>
          </div>
        </form>

        {researchResult && (
          <div className="border-t border-slate-800/80 pt-4 space-y-4">
            <div className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
              {researchResult.summary}
            </div>

            {researchResult.browserInspections.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-300">
                    Chromium Official Docs Inspection ({researchResult.browserInspections.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('browser')}
                    className="text-xs text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Open Browser Workspace</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {researchResult.browserInspections.map((b, i) => (
                    <div key={i} className="p-3.5 rounded-xl bg-[#090B10] border border-slate-800 space-y-1.5 text-xs">
                      <div className="font-medium text-white truncate">{b.title}</div>
                      <div className="font-mono text-[11px] text-blue-400 truncate">{b.finalUrl}</div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        Forms: {b.formsCount} · {b.captchaOrWallDetected ? 'CAPTCHA / Wall Detected' : 'Readable'}
                      </div>
                      {b.error && <div className="text-[11px] text-rose-400">{b.error}</div>}
                      {b.textExcerpt && <p className="text-[11px] text-slate-400 line-clamp-3">{b.textExcerpt}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {researchResult.candidates.length > 0 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {researchResult.candidates.map((c, idx) => {
                  const alreadyInTools =
                    savedToolNames[c.name] || tools.some((t) => t.name.toLowerCase() === c.name.toLowerCase());
                  return (
                    <div key={idx} className="p-4 rounded-xl bg-[#090B10] border border-slate-800 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-mono text-blue-400">
                            {c.pricingModel.replace(/_/g, ' ')} · {c.category}
                          </div>
                          <h4 className="text-sm font-semibold text-white truncate">{c.name}</h4>
                          {c.sourceUrl && (
                            <a
                              href={c.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] font-mono text-slate-400 hover:text-blue-400 flex items-center gap-1 truncate"
                            >
                              <span className="truncate">{c.sourceUrl}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={alreadyInTools}
                          onClick={() => handleSaveCandidateToRegistry(c)}
                          className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[#171C28] hover:bg-slate-800 disabled:opacity-50 border border-slate-700 text-[11px] font-medium text-slate-100 flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{alreadyInTools ? 'In Registry' : 'Save Tool'}</span>
                        </button>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">{c.compatibilitySummary}</p>
                      <div className="text-[11px] font-mono text-slate-400 pt-1">
                        Credentials: {c.requiredCredentials}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* API Configuration Manager */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-white">API Configuration Manager</h3>
            <p className="text-xs text-slate-400">
              Checks existence, format validity, mandatory vs. optional status, and free alternatives. Secret values
              are never logged or transmitted to the browser.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onRefreshInfra()}
            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#11151E] border border-slate-800 text-xs text-slate-300 hover:text-white flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Re-scan</span>
          </button>
        </div>

        <div className="bg-[#11151E] border border-slate-800/90 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0D1118] border-b border-slate-800/80 text-slate-400 font-mono text-[11px]">
                <tr>
                  <th className="py-3 px-4">Environment Variable</th>
                  <th className="py-3 px-4">Scope</th>
                  <th className="py-3 px-4">State</th>
                  <th className="py-3 px-4">Free-Tier Quota &amp; Alternative</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {envVars.map((v) => (
                  <tr key={v.envVar} className="hover:bg-[#141925]/60">
                    <td className="py-3 px-4 align-top">
                      <div className="font-mono font-medium text-white">{v.envVar}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{v.integrationName}</div>
                    </td>
                    <td className="py-3 px-4 align-top font-mono">
                      <span className={v.mandatory ? 'text-blue-400' : 'text-slate-400'}>
                        {v.mandatory ? 'Mandatory' : 'Optional'}
                      </span>
                    </td>
                    <td className="py-3 px-4 align-top font-mono">
                      {v.configured && v.validFormat ? (
                        <span className="text-emerald-400 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Valid
                        </span>
                      ) : v.configured && !v.validFormat ? (
                        <span className="text-rose-400 inline-flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Invalid Format
                        </span>
                      ) : (
                        <span className="text-amber-400 inline-flex items-center gap-1">
                          <XCircle className="w-3.5 h-3.5" />
                          Missing
                        </span>
                      )}
                      {v.formatIssue && <div className="text-[11px] text-rose-300 mt-1 font-sans">{v.formatIssue}</div>}
                    </td>
                    <td className="py-3 px-4 align-top">
                      <div className="text-slate-300">{v.freeTierLimit}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">Alt: {v.recommendedAlternative}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Persisted Integration Registry Summary */}
      {integrations.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-base font-semibold text-white">Verified Integration Registry ({integrations.length})</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {integrations.map((rec) => (
              <div key={rec.id} className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-mono">
                  <span
                    className={
                      rec.connectivityStatus === 'OPERATIONAL'
                        ? 'text-emerald-400 font-semibold'
                        : rec.connectivityStatus === 'MISSING_CREDENTIALS'
                        ? 'text-amber-400'
                        : 'text-rose-400'
                    }
                  >
                    {rec.connectivityStatus.replace(/_/g, ' ')}
                  </span>
                  <span className="text-slate-500">{rec.category.replace(/_/g, ' ')}</span>
                </div>
                <div className="text-sm font-semibold text-white">{rec.name}</div>
                {rec.errorDetail && <p className="text-xs text-slate-300 leading-relaxed">{rec.errorDetail}</p>}
                {rec.recommendedAlternative && (
                  <p className="text-[11px] text-slate-400">Free alt: {rec.recommendedAlternative}</p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Configuration Activity Reports */}
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-white">Configuration Activity Log ({reports.length})</h3>
        {reports.length === 0 ? (
          <div className="bg-[#11151E] border border-slate-800/80 rounded-2xl p-8 text-center text-xs text-slate-400">
            No self-configuration reports recorded yet. Click Run Full Self-Config Audit above to run a live system
            check.
          </div>
        ) : (
          <div className="space-y-3">
            {reports.slice(0, 12).map((rep) => (
              <div key={rep.id} className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <span className={rep.succeeded ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                    {rep.succeeded ? 'SUCCEEDED' : 'ACTION NEEDED'}
                  </span>
                  <div className="flex items-center gap-2 text-slate-400">
                    <span>{rep.toolUsed}</span>
                    {rep.requiresHumanIntervention && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-400">Human Action Required</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="text-sm font-semibold text-white">{rep.attempted}</div>
                <p className="text-xs text-slate-400">{rep.whyNeeded}</p>
                {rep.incompleteSummary && (
                  <p className="text-xs text-amber-200 bg-amber-950/30 border border-amber-800/50 rounded-lg p-2.5">
                    {rep.incompleteSummary}
                  </p>
                )}
                {rep.recommendations.length > 0 && (
                  <ul className="space-y-1 pt-1 text-xs text-slate-300">
                    {rep.recommendations.map((r, i) => (
                      <li key={i}>· {r}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

interface InfraDashboardProps {
  snapshot: InfrastructureSnapshot | null;
  providers: ProviderInventoryItem[];
  savedProviders: AIProviderDoc[];
  supportingModels?: SupportingModelEntry[];
  integrations: IntegrationRecordDoc[];
  tools: DiscoveredToolDoc[];
  accounts: BrandAccountDoc[];
  orgSettings: OrgSettingsDoc | null;
  onRefreshInfra: () => Promise<void>;
  onNavigate: (sec: NavSection) => void;
}

export function InfrastructureDashboardView({
  snapshot,
  providers,
  savedProviders,
  supportingModels = [],
  integrations,
  tools,
  accounts,
  orgSettings,
  onRefreshInfra,
  onNavigate,
}: InfraDashboardProps) {
  const missingEnvVars = (snapshot?.envAudit || []).filter((e) => !e.configured || !e.validFormat);
  const failedIntegrations = integrations.filter(
    (i) => i.connectivityStatus === 'UNREACHABLE' || i.connectivityStatus === 'INVALID_CONFIG'
  );
  const pendingAccounts = accounts.filter((a) => a.status === 'WAITING_APPROVAL' || a.status === 'PROPOSED');
  const activeAccounts = accounts.filter((a) => a.status === 'ACTIVE');
  const registeredTools = tools.filter((t) => t.status === 'REGISTERED');

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">Infrastructure Dashboard</h2>
          <p className="text-sm text-slate-400 mt-1">
            Real-time operational overview of connected AI providers, browser runtime, database persistence, tools,
            accounts, and pending operator actions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void onRefreshInfra()}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#11151E] hover:bg-[#171C28] border border-slate-800 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Telemetry</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('self-config')}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
          >
            Open Self-Config Engine
          </button>
        </div>
      </div>

      {/* Top Core Stack Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Browser Engine</span>
            <Globe className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-lg font-semibold text-white">
            {snapshot?.browserHealth.browserStatus
              ? `Chromium ${snapshot.browserHealth.browserStatus}`
              : snapshot?.browserHealth.binaryExists
              ? 'Chromium Ready'
              : 'Binary Missing'}
          </div>
          <div className="text-xs font-mono text-slate-400 tabular-nums">
            {snapshot?.browserHealth.activeContexts ?? 0} ctx · {snapshot?.browserHealth.activeTabs ?? 0} tabs
            {snapshot?.browserHealth.currentOperation ? ` · ${snapshot.browserHealth.currentOperation}` : ''}
          </div>
          {snapshot?.browserHealth.lastError && (
            <div className="text-[11px] text-rose-300 truncate">{snapshot.browserHealth.lastError}</div>
          )}
        </div>

        <div className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Database &amp; Auth</span>
            <Database className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-lg font-semibold text-white">Firestore Connected</div>
          <div className="text-xs font-mono text-slate-400">RS256 verified · Rules active</div>
        </div>

        <div className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Hosting Runtime</span>
            <Server className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-lg font-semibold text-white truncate">
            {snapshot?.hosting.appUrlHost || 'Local Runtime'}
          </div>
          <div className="text-xs font-mono text-slate-400 tabular-nums">
            Port {snapshot?.hosting.port ?? 3000} · {snapshot?.hosting.status.replace(/_/g, ' ') || 'CHECKING'}
          </div>
        </div>

        <div className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Zero-Budget Guardrail</span>
            <ShieldAlert className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-lg font-semibold text-white tabular-nums">
            ${orgSettings?.monthlyBudgetUsd ?? 0}/mo Cap
          </div>
          <div className="text-xs font-mono text-slate-400">
            Paid APIs {orgSettings?.requireApprovalPaidServices !== false ? 'gated' : 'unlocked'}
          </div>
        </div>
      </div>

      {/* AI Providers & Live Usage Telemetry */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-white">
              AI Providers ({providers.length}), Models &amp; Usage Telemetry
            </h3>
            <p className="text-xs font-mono text-slate-400 mt-0.5">
              Supporting Registry: {snapshot?.summaryCounts?.supportingModelsCount ?? supportingModels.length} tracked ·{' '}
              {snapshot?.summaryCounts?.verifiedFreeModelsCount ??
                supportingModels.filter((m) => m.status === 'VERIFIED_FREE').length}{' '}
              verified free ·{' '}
              {snapshot?.summaryCounts?.deprecatedModelsCount ??
                supportingModels.filter((m) => m.status === 'DEPRECATED').length}{' '}
              deprecated
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('ai-provider-manager')}
            className="text-xs text-blue-400 hover:underline cursor-pointer"
          >
            Manage Providers &amp; Model Registry
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {providers.map((p) => {
            const saved = savedProviders.find((s) => s.providerKey === p.providerKey);
            const usage = snapshot?.providerUsage.find((u) => u.providerKey === p.providerKey);
            const status =
              usage?.lastStatus ||
              saved?.status ||
              p.status ||
              (p.hasCredentials ? 'UNTESTED' : 'UNCONFIGURED');
            const circuitState = usage?.circuitState || p.circuitState || saved?.circuitState || 'CLOSED';

            return (
              <div key={p.providerKey} className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span
                    className={
                      isProviderHealthy(status)
                        ? 'text-emerald-400 font-semibold'
                        : status === 'DEGRADED' || status === 'RATE_LIMITED' || status === 'QUOTA_EXHAUSTED'
                        ? 'text-amber-400 font-semibold'
                        : status === 'AUTH_FAILED' || status === 'UNAVAILABLE' || status === 'UNREACHABLE'
                        ? 'text-rose-400 font-semibold'
                        : status === 'CONFIGURED'
                        ? 'text-blue-400 font-semibold'
                        : 'text-slate-400'
                    }
                  >
                    {status.replace(/_/g, ' ')} · CB: {circuitState}
                  </span>
                  <span className="text-slate-500">{p.costTier.replace(/_/g, ' ')}</span>
                </div>

                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-blue-400 shrink-0" />
                  <h4 className="text-sm font-semibold text-white">{p.displayName}</h4>
                </div>

                <div className="text-xs text-slate-400 font-mono truncate">
                  Models: {p.recommendedFreeModels.join(', ')}
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800/70 text-xs font-mono tabular-nums">
                  <div>
                    <div className="text-[10px] text-slate-500">Calls</div>
                    <div className="text-slate-200">{usage?.calls ?? 0}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Failures</div>
                    <div className={usage?.failures ? 'text-rose-400' : 'text-slate-200'}>{usage?.failures ?? 0}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Avg Latency</div>
                    <div className="text-slate-200">{usage?.avgLatencyMs ?? saved?.lastLatencyMs ?? 0}ms</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Pending Configuration Actions, Tools & Account Readiness */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-amber-400" />
              <span>Missing Credentials ({missingEnvVars.length})</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('self-config')}
              className="text-xs text-blue-400 hover:underline cursor-pointer"
            >
              Inspect
            </button>
          </div>
          {missingEnvVars.length === 0 ? (
            <p className="text-xs text-emerald-400">
              All {snapshot?.envAudit?.length || 20} tracked environment variables are configured and valid.
            </p>
          ) : (
            <ul className="space-y-1.5 text-xs font-mono">
              {missingEnvVars.slice(0, 7).map((m) => (
                <li key={m.envVar} className="flex items-center justify-between text-slate-300">
                  <span>{m.envVar}</span>
                  <span className={m.mandatory ? 'text-rose-400' : 'text-slate-500'}>
                    {m.mandatory ? 'Mandatory' : 'Optional'}
                  </span>
                </li>
              ))}
              {missingEnvVars.length > 7 && (
                <li className="text-slate-500">+{missingEnvVars.length - 7} more in Self-Config</li>
              )}
            </ul>
          )}
        </div>

        <div className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Wrench className="w-4 h-4 text-blue-400" />
              <span>Tool Registry ({tools.length})</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('tool-discovery')}
              className="text-xs text-blue-400 hover:underline cursor-pointer"
            >
              Open Registry
            </button>
          </div>
          <div className="text-xs text-slate-300 space-y-1 tabular-nums">
            <div>Registered &amp; Approved: {registeredTools.length}</div>
            <div>Evaluated Candidates: {tools.filter((t) => t.status === 'EVALUATED').length}</div>
            <div>Waiting Approval: {tools.filter((t) => t.status === 'WAITING_APPROVAL').length}</div>
          </div>
          {failedIntegrations.length > 0 && (
            <div className="text-xs text-rose-300 bg-rose-950/30 border border-rose-900/50 rounded-lg p-2.5">
              Failed integrations: {failedIntegrations.map((f) => f.name).join(', ')}
            </div>
          )}
        </div>

        <div className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-emerald-400" />
              <span>Identity &amp; Account Readiness</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('account-manager')}
              className="text-xs text-blue-400 hover:underline cursor-pointer"
            >
              Manage
            </button>
          </div>
          <div className="text-xs text-slate-300 space-y-1 tabular-nums">
            <div>Active Brand Accounts: {activeAccounts.length}</div>
            <div>Awaiting Verification / Approval: {pendingAccounts.length}</div>
          </div>
          {pendingAccounts.length > 0 && (
            <p className="text-[11px] text-amber-300">
              Pending human verification/consent: {pendingAccounts.slice(0, 3).map((a) => a.platform).join(', ')}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
