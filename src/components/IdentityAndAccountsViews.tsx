import { useEffect, useState } from 'react';
import { Building2, CheckCircle2, Globe, Plus, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import {
  appendExecutionLog,
  createBrandAccount,
  createBusinessProfile,
  createSelfConfigReport,
  formatBusinessContext,
  HANDSHAKE_DIGITAL_REPRESENTATIVE_STYLE,
  updateBrandAccount,
  updateOrgSettings,
} from '../lib/firestoreStore';
import type { BrandAccountDoc, BusinessProfileDoc, NavSection, OrgSettingsDoc } from '../types';

interface IdentityProps {
  uid: string;
  orgSettings: OrgSettingsDoc | null;
  businesses: BusinessProfileDoc[];
  onNavigate?: (sec: NavSection) => void;
}

export function InternetIdentityView({ uid, orgSettings, businesses, onNavigate }: IdentityProps) {
  const [orgName, setOrgName] = useState(orgSettings?.orgName || 'Handshake Scout');
  const [officialEmail, setOfficialEmail] = useState(
    orgSettings?.officialEmail || 'obsidianfang.dev@gmail.com'
  );
  const [websiteUrl, setWebsiteUrl] = useState(orgSettings?.websiteUrl || '');
  const [socialAccountsText, setSocialAccountsText] = useState(
    (orgSettings?.socialAccounts || []).join(', ')
  );
  const [contactInfo, setContactInfo] = useState(orgSettings?.contactInfo || '');
  const [missionStatement, setMissionStatement] = useState(orgSettings?.missionStatement || '');
  const [communicationStyle, setCommunicationStyle] = useState(orgSettings?.communicationStyle || '');
  const [transparencyDisclosure, setTransparencyDisclosure] = useState(
    orgSettings?.transparencyDisclosure || ''
  );
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!orgSettings) return;
    setOrgName(orgSettings.orgName || 'Handshake Scout');
    setOfficialEmail(orgSettings.officialEmail || 'obsidianfang.dev@gmail.com');
    setWebsiteUrl(orgSettings.websiteUrl || '');
    setSocialAccountsText((orgSettings.socialAccounts || []).join(', '));
    setContactInfo(orgSettings.contactInfo || '');
    setMissionStatement(orgSettings.missionStatement || '');
    setCommunicationStyle(orgSettings.communicationStyle || '');
    setTransparencyDisclosure(orgSettings.transparencyDisclosure || '');
  }, [orgSettings]);

  const [showAddBiz, setShowAddBiz] = useState(false);
  const [bizForm, setBizForm] = useState({
    name: '',
    tagline: '',
    description: '',
    websiteUrl: '',
    targetAudience: '',
    valueProposition: '',
  });

  const handleSaveIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedSocials = socialAccountsText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    await updateOrgSettings(uid, {
      orgName,
      officialEmail,
      websiteUrl,
      socialAccounts: parsedSocials,
      contactInfo,
      missionStatement,
      communicationStyle,
      transparencyDisclosure,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  const handleAddBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bizForm.name.trim() || !bizForm.description.trim()) return;
    await createBusinessProfile(uid, {
      ...bizForm,
      isPrimary: false,
    });
    setBizForm({
      name: '',
      tagline: '',
      description: '',
      websiteUrl: '',
      targetAudience: '',
      valueProposition: '',
    });
    setShowAddBiz(false);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="w-14 h-14 rounded-2xl overflow-hidden border border-slate-700/80 shrink-0">
          <img
            src="/src/assets/images/scout_emblem_1795769470422.jpg"
            alt="Handshake Scout Identity Emblem"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">Internet Identity</h2>
          <p className="text-sm text-slate-400 mt-1">
            Central organization identity, official contact details, ethical AI transparency disclosure, and
            multi-business portfolio propagated across all autonomous agents.
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSaveIdentity}
        className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-6 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Organization Name</label>
            <input
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-slate-800 text-sm text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Official Email</label>
            <input
              type="email"
              value={officialEmail}
              onChange={(e) => setOfficialEmail(e.target.value)}
              placeholder="obsidianfang.dev@gmail.com"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-slate-800 text-sm font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Organization Website URL (Optional)</label>
            <input
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              placeholder="https://..."
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-slate-800 text-sm font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Contact &amp; Verification Info</label>
            <input
              value={contactInfo}
              onChange={(e) => setContactInfo(e.target.value)}
              placeholder="Primary email: obsidianfang.dev@gmail.com"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-slate-800 text-sm text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Social Accounts (comma-separated)</label>
            <input
              value={socialAccountsText}
              onChange={(e) => setSocialAccountsText(e.target.value)}
              placeholder="@handshakescout, linkedin.com/company/handshake-scout"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-slate-800 text-sm font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Public AI Transparency Disclosure</label>
            <input
              value={transparencyDisclosure}
              onChange={(e) => setTransparencyDisclosure(e.target.value)}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-slate-800 text-sm text-slate-100"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs text-slate-400 mb-1.5">Core Mission Statement</label>
            <textarea
              rows={2}
              value={missionStatement}
              onChange={(e) => setMissionStatement(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs text-slate-400 mb-1.5">Communication Style &amp; Persona</label>
            <textarea
              rows={2}
              value={communicationStyle}
              onChange={(e) => setCommunicationStyle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setCommunicationStyle(HANDSHAKE_DIGITAL_REPRESENTATIVE_STYLE)}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-xs text-blue-300 cursor-pointer"
            >
              Apply Handshake Digital Representative Preset
            </button>
            <span className="text-xs text-emerald-400">{saved ? 'Identity saved to Firestore.' : ''}</span>
          </div>
          <button
            type="submit"
            className="min-h-[42px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
          >
            Save Identity Profile
          </button>
        </div>
      </form>

      {/* Promoted Businesses Portfolio */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold text-white">Promoted Businesses &amp; Products</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Handshake Scout operates independently and can promote multiple separate businesses.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('business-manager')}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#11151E] hover:bg-[#171C28] border border-slate-800 text-xs font-medium text-blue-300 cursor-pointer"
              >
                Open Business Profile Manager
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAddBiz((v) => !v)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-100 flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Business</span>
            </button>
          </div>
        </div>

        {showAddBiz && (
          <form
            onSubmit={handleAddBusiness}
            className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-2 gap-3"
          >
            <input
              required
              placeholder="Business / Product Name *"
              value={bizForm.name}
              onChange={(e) => setBizForm({ ...bizForm, name: e.target.value })}
              className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            />
            <input
              placeholder="Tagline"
              value={bizForm.tagline}
              onChange={(e) => setBizForm({ ...bizForm, tagline: e.target.value })}
              className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            />
            <input
              placeholder="Website URL"
              value={bizForm.websiteUrl}
              onChange={(e) => setBizForm({ ...bizForm, websiteUrl: e.target.value })}
              className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            />
            <input
              placeholder="Target Audience"
              value={bizForm.targetAudience}
              onChange={(e) => setBizForm({ ...bizForm, targetAudience: e.target.value })}
              className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            />
            <textarea
              required
              rows={2}
              placeholder="Product Description *"
              value={bizForm.description}
              onChange={(e) => setBizForm({ ...bizForm, description: e.target.value })}
              className="sm:col-span-2 px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            />
            <div className="sm:col-span-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddBiz(false)}
                className="px-4 py-2 rounded-lg bg-[#171C28] text-xs text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-600 text-xs font-medium text-white cursor-pointer"
              >
                Save Business
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {businesses.map((biz) => (
            <div key={biz.id} className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-blue-400" />
                  <h4 className="text-base font-semibold text-white">{biz.name}</h4>
                </div>
                {biz.isPrimary && <span className="text-xs font-mono text-blue-400">Primary Target</span>}
              </div>
              {biz.tagline && <p className="text-xs text-slate-400">{biz.tagline}</p>}
              <p className="text-xs text-slate-300 leading-relaxed">{biz.description}</p>
              {biz.targetAudience && (
                <p className="text-xs text-slate-400 pt-1">Audience: {biz.targetAudience}</p>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface AccountManagerProps {
  uid: string;
  accounts: BrandAccountDoc[];
  activeBusiness?: BusinessProfileDoc | null;
  businesses: BusinessProfileDoc[];
  orgSettings: OrgSettingsDoc | null;
  onNavigate: (sec: NavSection) => void;
}

export function AccountManagerView({
  uid,
  accounts,
  activeBusiness,
  businesses,
  orgSettings,
  onNavigate,
}: AccountManagerProps) {
  const primaryBusiness = activeBusiness || businesses.find((b) => b.isPrimary) || businesses[0];
  const [discovering, setDiscovering] = useState(false);
  const [preparingSuite, setPreparingSuite] = useState(false);
  const [openingBrowserUrl, setOpeningBrowserUrl] = useState<string | null>(null);
  const [platform, setPlatform] = useState('');
  const [platformUrl, setPlatformUrl] = useState('');
  const [handle, setHandle] = useState('@handshakescout');
  const [purpose, setPurpose] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handlePrepareCoreSuite = async () => {
    setPreparingSuite(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        accounts: Array<{
          platform: string;
          platformUrl: string;
          handle: string;
          purpose: string;
          registrationChecklist: string[];
          humanActionRequired: string;
        }>;
        report: {
          attempted: string;
          whyNeeded: string;
          toolUsed: string;
          succeeded: boolean;
          incompleteSummary: string;
          requiresHumanIntervention: boolean;
          recommendations: string[];
        };
      }>('/api/identity/prepare-suite', {
        method: 'POST',
        body: JSON.stringify({
          orgName: orgSettings?.orgName || 'Handshake Scout',
          officialEmail: orgSettings?.officialEmail || 'obsidianfang.dev@gmail.com',
          websiteUrl: orgSettings?.websiteUrl || '',
          socialAccounts: orgSettings?.socialAccounts || [],
          contactInfo: orgSettings?.contactInfo || '',
          transparencyDisclosure:
            orgSettings?.transparencyDisclosure ||
            'Operated by Handshake Scout, an autonomous AI digital growth representative.',
          businessContext: formatBusinessContext(primaryBusiness),
          providerPriorities: orgSettings?.providerPriorities,
          allowAutoFailover: orgSettings?.allowAutoFailover ?? true,
        }),
      });

      let added = 0;
      for (const acct of res.accounts) {
        const exists = accounts.some(
          (a) => a.platform.toLowerCase() === acct.platform.toLowerCase()
        );
        if (exists) continue;
        await createBrandAccount(uid, {
          platform: acct.platform,
          platformUrl: acct.platformUrl,
          handle: acct.handle,
          purpose: acct.purpose,
          status: 'WAITING_APPROVAL',
          registrationChecklist: acct.registrationChecklist,
          lastActivity: 'Prepared via Core Identity Suite — awaiting human verification',
        });
        added += 1;
      }

      await createSelfConfigReport(uid, res.report);
      await appendExecutionLog(uid, {
        agentRole: 'EXECUTIVE',
        action: 'CORE_IDENTITY_SUITE_PREPARED',
        outcome: 'WAITING_APPROVAL',
        detail: `Prepared ${added} new core digital identity workflow(s) requiring operator verification and approval.`,
      });

      setNotice(
        added > 0
          ? `Prepared ${added} digital identity registration blueprint(s) awaiting operator verification.`
          : 'All 6 core identity platforms already exist in the Account Registry.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Core identity suite preparation failed.');
    } finally {
      setPreparingSuite(false);
    }
  };

  const handleOpenInLiveBrowser = async (url: string) => {
    if (!url) return;
    setOpeningBrowserUrl(url);
    setError(null);
    try {
      await apiFetch('/api/browser/tabs', {
        method: 'POST',
        body: JSON.stringify({ url }),
      });
      onNavigate('browser');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open URL in Chromium browser.');
    } finally {
      setOpeningBrowserUrl(null);
    }
  };

  const handleDiscoverPlatforms = async () => {
    setDiscovering(true);
    setError(null);
    try {
      const res = await apiFetch<{ summary: string }>('/api/intelligence/research', {
        method: 'POST',
        body: JSON.stringify({
          query: `Best free public platforms and directories for an AI growth organization promoting ${primaryBusiness?.name || 'Handshake'} (${primaryBusiness?.targetAudience || 'local businesses needing temporary staff'}) to establish transparent, verified brand accounts.`,
        }),
      });

      const structured = await apiFetch<{ text: string }>('/api/ai/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: `From this research, list 3 high-priority platforms as lines formatted strictly as:\nPlatform Name | https://url | @handle | Purpose | Step 1; Step 2; Step 3\n\nResearch:\n${res.summary}`,
        }),
      });

      const lines = structured.text.split('\n').filter((l) => l.includes('|'));
      for (const line of lines.slice(0, 3)) {
        const [plat, url, hdl, purp, steps] = line.split('|').map((s) => s.trim());
        if (!plat) continue;
        await createBrandAccount(uid, {
          platform: plat,
          platformUrl: url || '',
          handle: hdl || '@handshakescout',
          purpose: purp || 'Brand presence and community engagement',
          status: 'WAITING_APPROVAL',
          registrationChecklist: (steps ? steps.split(';') : [
            'Verify platform terms allow transparent AI organization accounts',
            'Prepare official Handshake Scout bio and disclosure link',
            'Obtain operator authorization and complete verification',
          ]).map((s) => s.trim()),
          lastActivity: 'Proposed via platform discovery',
        });
      }

      await appendExecutionLog(uid, {
        agentRole: 'EXECUTIVE',
        action: 'PLATFORMS_PROPOSED',
        outcome: 'WAITING_APPROVAL',
        detail: 'Discovered and queued brand platform registration proposals for operator approval.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Platform discovery failed.');
    } finally {
      setDiscovering(false);
    }
  };

  const handleManualPropose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!platform.trim()) return;
    await createBrandAccount(uid, {
      platform: platform.trim(),
      platformUrl: platformUrl.trim(),
      handle: handle.trim(),
      purpose: purpose.trim(),
      status: 'WAITING_APPROVAL',
      registrationChecklist: [
        'Confirm platform Terms of Service compliance',
        'Prepare official Handshake Scout profile disclosure',
        'Operator completes verification & authorizes activation',
      ],
      lastActivity: 'Manual registration proposal',
    });
    setPlatform('');
    setPlatformUrl('');
    setPurpose('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">Digital Account Manager</h2>
          <p className="text-sm text-slate-400 mt-1">
            Persistent Account Registry for Google, Email, Social Business profiles, and integration developer accounts.
            Requests human participation whenever verification, CAPTCHA, or consent is required.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={preparingSuite}
            onClick={handlePrepareCoreSuite}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-2 cursor-pointer"
          >
            <UserCheck className="w-4 h-4" />
            <span>{preparingSuite ? 'Preparing Identity Suite...' : 'Prepare Core Identity Suite'}</span>
          </button>
          <button
            type="button"
            disabled={discovering}
            onClick={handleDiscoverPlatforms}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#11151E] hover:bg-[#171C28] border border-slate-700 disabled:opacity-50 text-slate-100 text-xs font-medium flex items-center gap-2 cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-blue-400" />
            <span>{discovering ? 'Researching Platforms...' : 'Discover Extra Platforms'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-emerald-950/35 border border-emerald-800/60 text-xs text-emerald-200">{notice}</div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs text-rose-200">{error}</div>
      )}

      <form
        onSubmit={handleManualPropose}
        className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-4 gap-3"
      >
        <input
          required
          placeholder="Platform (e.g., LinkedIn Page)"
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
          className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
        />
        <input
          placeholder="Platform URL (https://...)"
          value={platformUrl}
          onChange={(e) => setPlatformUrl(e.target.value)}
          className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
        />
        <input
          placeholder="Proposed Handle"
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
        />
        <button
          type="submit"
          className="min-h-[40px] px-4 py-2 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-white cursor-pointer"
        >
          Propose Account
        </button>
      </form>

      {accounts.length === 0 ? (
        <div className="bg-[#11151E] border border-slate-800/80 rounded-2xl p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-200">No brand accounts registered or proposed</p>
          <p className="text-xs text-slate-400">
            Click Discover Relevant Platforms to research and prepare authorized brand registration workflows.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {accounts.map((acct) => (
            <div key={acct.id} className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-mono text-blue-400">{acct.status.replace(/_/g, ' ')}</div>
                  <h3 className="text-base font-semibold text-white">{acct.platform}</h3>
                  <div className="text-xs text-slate-400 font-mono">
                    {acct.handle}
                    {acct.platformUrl && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <a
                          href={acct.platformUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-400 hover:underline"
                        >
                          {acct.platformUrl}
                        </a>
                      </>
                    )}
                  </div>
                </div>

                {acct.status === 'WAITING_APPROVAL' || acct.status === 'PROPOSED' ? (
                  <button
                    type="button"
                    onClick={() =>
                      updateBrandAccount(acct.id, {
                        status: 'ACTIVE',
                        lastActivity: 'Authorized by operator',
                      })
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Authorize Active</span>
                  </button>
                ) : (
                  <select
                    value={acct.status}
                    onChange={(e) =>
                      updateBrandAccount(acct.id, {
                        status: e.target.value as BrandAccountDoc['status'],
                        lastActivity: `Status set to ${e.target.value}`,
                      })
                    }
                    className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-200"
                  >
                    {(['PROPOSED', 'WAITING_APPROVAL', 'ACTIVE', 'SUSPENDED', 'DISCONNECTED'] as const).map((s) => (
                      <option key={s} value={s}>
                        {s.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {acct.purpose && <p className="text-xs text-slate-300">{acct.purpose}</p>}

              {acct.registrationChecklist.length > 0 && (
                <div className="border-t border-slate-800/70 pt-3 space-y-1">
                  <div className="text-[11px] text-slate-400">Registration &amp; Compliance Checklist</div>
                  {acct.registrationChecklist.map((step, i) => (
                    <div key={i} className="text-xs text-slate-300 flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                      <span>{step}</span>
                    </div>
                  ))}
                </div>
              )}

              {acct.platformUrl && (
                <div className="pt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={openingBrowserUrl === acct.platformUrl}
                    onClick={() => handleOpenInLiveBrowser(acct.platformUrl!)}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-xs text-blue-300 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>
                      {openingBrowserUrl === acct.platformUrl
                        ? 'Opening Chromium...'
                        : 'Open Signup in Live Browser'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
