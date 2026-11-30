import { useEffect, useMemo, useState } from 'react';
import { BarChart3, Brain, LogOut, Plus, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { signOutUser } from '../lib/firebase';
import {
  addVerifiedAdmin,
  createMemoryEntry,
  removeVerifiedAdmin,
  subscribeAdmins,
  updateOrgSettings,
} from '../lib/firestoreStore';
import type {
  AdminDoc,
  BrandAccountDoc,
  BusinessProfileDoc,
  CampaignDoc,
  ContentAssetDoc,
  DiscoveredToolDoc,
  ExecutionLogDoc,
  LeadDoc,
  MemoryEntryDoc,
  MissionDoc,
  OrgSettingsDoc,
  OutreachMessageDoc,
  ProviderInventoryItem,
} from '../types';

interface MemoryProps {
  uid: string;
  memories: MemoryEntryDoc[];
  activeBusiness?: BusinessProfileDoc | null;
}

export function MemoryView({ uid, memories, activeBusiness }: MemoryProps) {
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState<'ALL' | MemoryEntryDoc['category']>('ALL');
  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<MemoryEntryDoc['category']>('STRATEGY');
  const [content, setContent] = useState('');
  const [tags, setTags] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return memories.filter((m) => {
      if (cat !== 'ALL' && m.category !== cat) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [memories, search, cat]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    await createMemoryEntry(uid, {
      businessId: activeBusiness?.id || '',
      category,
      title: title.trim(),
      content: content.trim(),
      tags: tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      sourceAgent: 'OPERATOR',
      discoveryDate: new Date().toISOString(),
      confidence: 'HIGH',
    });
    setTitle('');
    setContent('');
    setTags('');
    setShowAdd(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">Organizational Memory</h2>
          <p className="text-sm text-slate-400 mt-1">
            Persistent Firestore knowledge shared across agents, research sessions, strategies, and past decisions.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 self-start cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Record Memory</span>
        </button>
      </div>

      {showAdd && (
        <form onSubmit={handleSave} className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              placeholder="Memory Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="sm:col-span-2 px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as MemoryEntryDoc['category'])}
              className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            >
              {(['RESEARCH', 'STRATEGY', 'DECISION', 'IDENTITY', 'TOOLING', 'EXECUTION'] as const).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <textarea
            required
            rows={3}
            placeholder="Knowledge, insight, or strategic decision..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="w-full px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          />
          <input
            placeholder="Comma-separated tags (e.g., hospitality, handshake, pricing)"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            className="w-full px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-4 py-2 rounded-lg bg-[#171C28] text-xs text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-blue-600 text-xs font-medium text-white cursor-pointer"
            >
              Save Memory
            </button>
          </div>
        </form>
      )}

      <div className="flex flex-col md:flex-row gap-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search memory entries..."
          className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-[#11151E] border border-slate-800 text-xs text-slate-100"
        />
        <select
          value={cat}
          onChange={(e) => setCat(e.target.value as 'ALL' | MemoryEntryDoc['category'])}
          className="min-h-[42px] px-3 py-2 rounded-xl bg-[#11151E] border border-slate-800 text-xs text-slate-100"
        >
          <option value="ALL">All Categories ({memories.length})</option>
          {(['RESEARCH', 'STRATEGY', 'DECISION', 'IDENTITY', 'TOOLING', 'EXECUTION'] as const).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-[#11151E] border border-slate-800/80 rounded-2xl p-10 text-center space-y-2">
          <Brain className="w-6 h-6 text-slate-600 mx-auto" />
          <p className="text-sm font-medium text-slate-200">No memory entries recorded yet</p>
          <p className="text-xs text-slate-400">
            Missions, grounded research, and browser extractions automatically populate organizational memory.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((mem) => (
            <div key={mem.id} className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-400">
                <span className="text-blue-400 font-semibold">{mem.category}</span>
                {mem.confidence && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-400">{mem.confidence} CONFIDENCE</span>
                  </>
                )}
                {mem.sourceAgent && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{mem.sourceAgent}</span>
                  </>
                )}
                {mem.discoveryDate && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{new Date(mem.discoveryDate).toLocaleDateString()}</span>
                  </>
                )}
                {mem.tags.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{mem.tags.join(', ')}</span>
                  </>
                )}
              </div>
              <h3 className="text-base font-semibold text-white">{mem.title}</h3>
              <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">{mem.content}</p>
              {mem.sourceUrl && (
                <a
                  href={mem.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block text-[11px] font-mono text-blue-400 hover:underline pt-1"
                >
                  Source: {mem.sourceUrl}
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface AnalyticsProps {
  activeBusiness?: BusinessProfileDoc | null;
  missions: MissionDoc[];
  leads: LeadDoc[];
  messages: OutreachMessageDoc[];
  campaigns: CampaignDoc[];
  assets: ContentAssetDoc[];
  accounts: BrandAccountDoc[];
  tools: DiscoveredToolDoc[];
  logs: ExecutionLogDoc[];
}

export function AnalyticsView({
  activeBusiness,
  missions,
  leads,
  messages,
  campaigns,
  assets,
  accounts,
  tools,
  logs,
}: AnalyticsProps) {
  const reachedStatuses = ['CONTACTED', 'RESPONDED', 'INTERESTED', 'CONVERTED'];
  const leadById = new Map(leads.map((l) => [l.id, l]));

  const workerLeads = leads.filter((l) => l.prospectType === 'WORKER');
  const employerLeads = leads.filter((l) => l.prospectType !== 'WORKER');

  const sentMsgLeadIds = new Set(
    messages.filter((m) => ['SENT', 'REPLIED'].includes(m.status)).map((m) => m.leadId)
  );

  const workersReached = workerLeads.filter(
    (l) => reachedStatuses.includes(l.status) || sentMsgLeadIds.has(l.id)
  ).length;
  const employersReached = employerLeads.filter(
    (l) => reachedStatuses.includes(l.status) || sentMsgLeadIds.has(l.id)
  ).length;

  const qualifiedLeads = leads.filter((l) =>
    ['QUALIFIED', 'OUTREACH_PREPARED', ...reachedStatuses].includes(l.status)
  ).length;
  const positiveResponses = leads.filter((l) => ['INTERESTED', 'CONVERTED'].includes(l.status)).length;

  const sentMessages = messages.filter((m) => ['SENT', 'REPLIED'].includes(m.status)).length;
  const repliedMessages = messages.filter((m) => m.status === 'REPLIED').length;
  const publishedOrApprovedAssets = assets.filter((a) => ['APPROVED', 'PUBLISHED'].includes(a.status)).length;
  const activeCampaignsCount = campaigns.filter((c) => c.status === 'ACTIVE').length;

  // Also ensure leadById count isn't unused
  const outreachWorkerCount = messages.filter(
    (m) => ['SENT', 'REPLIED'].includes(m.status) && leadById.get(m.leadId)?.prospectType === 'WORKER'
  ).length;

  const metrics = [
    { label: 'Workers Reached', value: workersReached, sub: `${outreachWorkerCount} msgs dispatched` },
    { label: 'Employers Reached', value: employersReached, sub: `${employerLeads.length} employer leads` },
    { label: 'Workers Discovered', value: workerLeads.length, sub: 'Job seeker & service communities' },
    { label: 'Qualified Leads', value: qualifiedLeads, sub: `of ${leads.length} discovered` },
    { label: 'Messages Prepared', value: messages.length, sub: `${sentMessages} sent` },
    { label: 'Responses Received', value: repliedMessages, sub: `${positiveResponses} positive` },
    { label: 'Active Campaigns', value: activeCampaignsCount, sub: `${publishedOrApprovedAssets} approved assets` },
    { label: 'Completed Missions', value: missions.filter((m) => m.status === 'COMPLETED').length, sub: `${tools.filter((t) => t.status === 'REGISTERED').length} tools · ${accounts.filter((a) => a.status === 'ACTIVE').length} accounts` },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-white tracking-tight">Operational Analytics</h2>
        <p className="text-sm text-slate-400 mt-1">
          Verified two-sided metrics for {activeBusiness?.name || 'the active workspace'} computed directly from
          persisted Firestore records. Zero simulated statistics.
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {metrics.map((m) => (
          <div key={m.label} className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-4 space-y-1">
            <div className="text-xs text-slate-400">{m.label}</div>
            <div className="text-2xl font-semibold text-white font-mono tabular-nums">{m.value}</div>
            <div className="text-[11px] font-mono text-slate-500">{m.sub}</div>
          </div>
        ))}
      </div>

      {/* Honest External Conversion Tracking Status */}
      <div className="bg-[#11151E] border border-amber-800/40 rounded-2xl p-5 space-y-2">
        <div className="text-xs font-mono text-amber-400 font-semibold">
          EXTERNAL TRACKING INTEGRATIONS REQUIRED FOR SITE EVENTS
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          To keep telemetry 100% honest, <span className="text-white font-medium">Website Visits</span>,{' '}
          <span className="text-white font-medium">Platform Registrations</span>, and{' '}
          <span className="text-white font-medium">Successful Marketplace Connections</span> on{' '}
          <span className="font-mono text-blue-400">{activeBusiness?.websiteUrl || 'your target site'}</span> are not
          estimated or fabricated here. Connect an external web analytics provider or webhook endpoint on the target
          marketplace when ready to ingest live downstream site events.
        </p>
      </div>

      {/* Execution Audit Trail */}
      <div className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-blue-400" />
          <h3 className="text-base font-semibold text-white">Recent Execution Audit Log</h3>
        </div>

        {logs.length === 0 ? (
          <p className="text-xs text-slate-400">No execution events logged yet.</p>
        ) : (
          <div className="divide-y divide-slate-800/70 max-h-96 overflow-y-auto">
            {logs.slice(0, 40).map((log) => (
              <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-mono text-slate-400">
                    <span
                      className={
                        log.outcome === 'SUCCESS'
                          ? 'text-emerald-400'
                          : log.outcome === 'FAILED'
                          ? 'text-rose-400'
                          : log.outcome === 'WAITING_APPROVAL'
                          ? 'text-amber-400'
                          : 'text-blue-400'
                      }
                    >
                      {log.outcome}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{log.agentRole}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="text-slate-200">{log.action}</span>
                  </div>
                  {log.detail && <div className="text-slate-300 truncate mt-0.5">{log.detail}</div>}
                </div>
                <div className="text-[11px] font-mono text-slate-500 shrink-0">
                  {log.createdAt?.toDate ? log.createdAt.toDate().toLocaleString() : 'Pending'}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface SettingsProps {
  uid: string;
  userEmail: string;
  orgSettings: OrgSettingsDoc | null;
  providerInventory: ProviderInventoryItem[];
}

export function SettingsView({ uid, userEmail, orgSettings, providerInventory }: SettingsProps) {
  const [monthlyBudgetUsd, setMonthlyBudgetUsd] = useState(orgSettings?.monthlyBudgetUsd ?? 0);
  const [reqAcct, setReqAcct] = useState(orgSettings?.requireApprovalAccountCreation ?? true);
  const [reqOutreach, setReqOutreach] = useState(orgSettings?.requireApprovalOutreach ?? true);
  const [reqPaid, setReqPaid] = useState(orgSettings?.requireApprovalPaidServices ?? true);
  const [saved, setSaved] = useState(false);

  const [admins, setAdmins] = useState<AdminDoc[]>([]);
  const [adminAccessDenied, setAdminAccessDenied] = useState(false);
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [adminNotice, setAdminNotice] = useState<string | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);

  useEffect(() => {
    if (!orgSettings) return;
    setMonthlyBudgetUsd(orgSettings.monthlyBudgetUsd ?? 0);
    setReqAcct(orgSettings.requireApprovalAccountCreation ?? true);
    setReqOutreach(orgSettings.requireApprovalOutreach ?? true);
    setReqPaid(orgSettings.requireApprovalPaidServices ?? true);
  }, [orgSettings]);

  const isCurrentUserAdmin = useMemo(
    () =>
      userEmail.toLowerCase() === 'yungstunna150@gmail.com' ||
      admins.some((a) => a.uid === uid || a.id === uid),
    [userEmail, admins, uid]
  );

  useEffect(() => {
    const unsub = subscribeAdmins(
      (rows) => {
        setAdmins(rows);
        setAdminAccessDenied(false);
      },
      () => {
        setAdminAccessDenied(true);
      }
    );
    return () => unsub();
  }, [uid]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateOrgSettings(uid, {
      monthlyBudgetUsd,
      requireApprovalAccountCreation: reqAcct,
      requireApprovalOutreach: reqOutreach,
      requireApprovalPaidServices: reqPaid,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError(null);
    setAdminNotice(null);
    try {
      await addVerifiedAdmin(uid, newAdminUid, newAdminEmail);
      setAdminNotice(`Granted verified admin access to ${newAdminEmail.trim()}.`);
      setNewAdminUid('');
      setNewAdminEmail('');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to grant admin privileges.');
    }
  };

  const handleRemoveAdmin = async (targetUid: string, email: string) => {
    setAdminError(null);
    setAdminNotice(null);
    try {
      await removeVerifiedAdmin(targetUid);
      setAdminNotice(`Revoked admin role from ${email}.`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to revoke admin privileges.');
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">Settings &amp; Governance</h2>
          <p className="text-sm text-slate-400 mt-1">
            Zero-budget spending guardrails, approval requirements, administrator registry, and system capability audit.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void signOutUser()}
          className="min-h-[40px] px-4 py-2 rounded-xl bg-[#11151E] hover:bg-rose-950/50 border border-slate-800 text-xs text-slate-200 hover:text-rose-200 flex items-center gap-2 self-start cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out ({userEmail})</span>
        </button>
      </div>

      <form onSubmit={handleSave} className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <ShieldCheck className="w-4 h-4 text-blue-400" />
          <span>Zero-Budget &amp; Approval Controls</span>
        </div>

        <div className="max-w-xs">
          <label className="block text-xs text-slate-400 mb-1.5">Monthly Spending Limit (USD)</label>
          <input
            type="number"
            min={0}
            max={10000}
            step={1}
            value={monthlyBudgetUsd}
            onChange={(e) => setMonthlyBudgetUsd(Number(e.target.value))}
            className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-slate-800 text-sm font-mono text-slate-100"
          />
          <p className="text-[11px] text-slate-500 mt-1">Set to 0 to block pay-as-you-go AI providers automatically.</p>
        </div>

        <div className="space-y-3 pt-1">
          <label className="flex items-center gap-3 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={reqAcct}
              onChange={(e) => setReqAcct(e.target.checked)}
              className="w-4 h-4 accent-blue-600"
            />
            <span>Require operator approval before registering or activating brand accounts</span>
          </label>
          <label className="flex items-center gap-3 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={reqOutreach}
              onChange={(e) => setReqOutreach(e.target.checked)}
              className="w-4 h-4 accent-blue-600"
            />
            <span>Require operator approval before dispatching external outreach communications</span>
          </label>
          <label className="flex items-center gap-3 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={reqPaid}
              onChange={(e) => setReqPaid(e.target.checked)}
              className="w-4 h-4 accent-blue-600"
            />
            <span>Require explicit authorization before using paid tools or services</span>
          </label>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
          <span className="text-xs text-emerald-400">{saved ? 'Governance rules updated.' : ''}</span>
          <button
            type="submit"
            className="min-h-[42px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
          >
            Save Governance Rules
          </button>
        </div>
      </form>

      {/* Administrator Registry (/admins/{adminUid}) */}
      <section className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Verified Administrator Registry</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Firestore <span className="font-mono">/admins/&#123;uid&#125;</span> access control list. Only verified
              administrators can list, grant, or revoke admin entries; self-revocation is blocked by security rules.
            </p>
          </div>
          <span className="text-xs font-mono text-blue-400">
            Role: {isCurrentUserAdmin ? 'VERIFIED ADMIN' : 'OPERATOR'}
          </span>
        </div>

        {adminAccessDenied ? (
          <div className="p-3 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-400">
            Your signed-in UID (<span className="font-mono text-slate-200">{uid}</span>) is operating with standard
            verified-owner permissions. Only an existing administrator can view or modify the{' '}
            <span className="font-mono">/admins</span> registry.
          </div>
        ) : (
          <>
            {adminNotice && (
              <div className="p-3 rounded-xl bg-emerald-950/35 border border-emerald-800/60 text-xs text-emerald-200">
                {adminNotice}
              </div>
            )}
            {adminError && (
              <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs text-rose-200">
                {adminError}
              </div>
            )}

            <form onSubmit={handleAddAdmin} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                placeholder="Target Firebase UID"
                value={newAdminUid}
                onChange={(e) => setNewAdminUid(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs font-mono text-slate-100"
              />
              <input
                required
                type="email"
                placeholder="Verified Google Email"
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs font-mono text-slate-100"
              />
              <button
                type="submit"
                disabled={!isCurrentUserAdmin}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Grant Admin Role</span>
              </button>
            </form>

            <div className="divide-y divide-slate-800/70 bg-[#090B10] border border-slate-800/80 rounded-xl px-4">
              <div className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-mono text-emerald-400">yungstunna150@gmail.com</span>
                  <span className="text-slate-500 ml-2">Bootstrap Root Admin</span>
                </div>
                <span className="text-[11px] font-mono text-slate-500">Protected</span>
              </div>
              {admins.map((adm) => (
                <div key={adm.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono text-slate-200 truncate">{adm.email}</div>
                    <div className="text-[11px] font-mono text-slate-500 truncate">
                      UID: {adm.uid} · Granted by {adm.grantedBy}
                    </div>
                  </div>
                  {adm.uid !== uid ? (
                    <button
                      type="button"
                      onClick={() => handleRemoveAdmin(adm.uid, adm.email)}
                      className="px-2.5 py-1 rounded-lg bg-[#171C28] hover:bg-rose-950/50 text-rose-300 text-[11px] flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Revoke</span>
                    </button>
                  ) : (
                    <span className="text-[11px] font-mono text-slate-500">Self</span>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Honest System Capability Matrix */}
      <div className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-6 space-y-4">
        <h3 className="text-sm font-semibold text-white">System Readiness &amp; Capability Audit</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-2">
            <div className="text-emerald-400 font-medium">Implemented &amp; Operational</div>
            <ul className="space-y-1 text-slate-300">
              <li>· Firebase Google Auth + Verified-User Cloud Firestore Rules</li>
              <li>· Playwright Chromium Multi-Tab Isolated Browser Engine + Search Fallback</li>
              <li>· Durable Background Autonomy Engine (Disk Journal, Checkpoints, Failover)</li>
              <li>· Multi-Provider AI Router with 9-State Health &amp; Circuit Breakers</li>
              <li>· 11 Specialized Agents (including Growth Strategist), Content Studio, Campaign &amp; Memory Stores</li>
            </ul>
          </div>
          <div className="space-y-2">
            <div className="text-amber-400 font-medium">Optional External Credentials</div>
            <ul className="space-y-1 text-slate-300">
              {providerInventory
                .filter((p) => !p.hasCredentials)
                .map((p) => (
                  <li key={p.providerKey}>
                    · {p.displayName} (missing {p.missingEnvVars.join(', ')})
                  </li>
                ))}
              <li>· Automated Email Dispatch (missing OUTREACH_WEBHOOK_URL / SMTP_*)</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
