import { useEffect, useState } from 'react';
import { CheckCircle2, Copy, Download, Megaphone, Sparkles } from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import {
  appendExecutionLog,
  createCampaign,
  createContentAsset,
  formatBusinessContext,
  HANDSHAKE_DIGITAL_REPRESENTATIVE_STYLE,
  updateCampaign,
  updateContentAssetStatus,
} from '../lib/firestoreStore';
import type {
  BusinessProfileDoc,
  CampaignDoc,
  ContentAssetDoc,
  OrgSettingsDoc,
} from '../types';

interface CampaignsProps {
  uid: string;
  campaigns: CampaignDoc[];
  activeBusiness: BusinessProfileDoc | null;
  businesses: BusinessProfileDoc[];
}

export function CampaignsView({ uid, campaigns, activeBusiness, businesses }: CampaignsProps) {
  const primaryBusiness = activeBusiness || businesses.find((b) => b.isPrimary) || businesses[0] || null;
  const [title, setTitle] = useState('');
  const [productDescription, setProductDescription] = useState(primaryBusiness?.description || '');
  const [targetAudience, setTargetAudience] = useState(primaryBusiness?.targetAudience || '');
  const [audienceSegment, setAudienceSegment] = useState<'TWO_SIDED' | 'WORKERS' | 'EMPLOYERS'>('TWO_SIDED');
  const [geographicMarket, setGeographicMarket] = useState(
    primaryBusiness?.geographicMarkets || 'Ghana (Kumasi, Accra, Takoradi, Tamale, Tema, Cape Coast)'
  );
  const [objective, setObjective] = useState(
    'Balance two-sided growth across both temporary job seekers and businesses/individuals needing reliable help'
  );
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!primaryBusiness) return;
    setProductDescription(primaryBusiness.description || '');
    setTargetAudience(primaryBusiness.targetAudience || '');
    setGeographicMarket(
      primaryBusiness.geographicMarkets || 'Ghana (Kumasi, Accra, Takoradi, Tamale, Tema, Cape Coast)'
    );
  }, [primaryBusiness]);

  const handleLaunchCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !productDescription.trim() || !targetAudience.trim() || !objective.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const res = await apiFetch<{ text: string }>('/api/ai/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: `Develop a detailed zero-budget growth campaign strategy using the dynamic business configuration below.
${formatBusinessContext(primaryBusiness)}

Campaign Title: ${title.trim()}
Audience Segment Focus: ${audienceSegment}
Product Overview: ${productDescription.trim()}
Target Audience: ${targetAudience.trim()}
Geographic Market: ${geographicMarket.trim()}
Objective: ${objective.trim()}

Include: 1) Positioning angle tailored to ${audienceSegment}, 2) Regional execution across multiple cities in ${geographicMarket.trim()} (do NOT focus on a single city only), 3) Free distribution channels & online communities, 4) 4-week execution cadence referencing the active Website URL verbatim, 5) Measurable honest KPIs.`,
          systemInstruction: `You are the Campaign Agent for Handshake Scout. Tone: ${HANDSHAKE_DIGITAL_REPRESENTATIVE_STYLE}`,
        }),
      });

      const campId = await createCampaign(uid, {
        businessId: primaryBusiness?.id || '',
        title: title.trim(),
        productDescription: productDescription.trim(),
        targetAudience: targetAudience.trim(),
        audienceSegment,
        geographicMarket: geographicMarket.trim(),
        objective: objective.trim(),
        strategySummary: res.text,
        status: 'PLANNED',
      });

      await appendExecutionLog(uid, {
        agentRole: 'CAMPAIGN',
        action: 'CAMPAIGN_PLANNED',
        outcome: 'SUCCESS',
        detail: `Created ${audienceSegment} campaign "${title.trim()}" (${campId})`,
      });
      setTitle('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate campaign plan.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-white tracking-tight">Campaign Manager</h2>
        <p className="text-sm text-slate-400 mt-1">
          Build two-sided zero-budget campaigns for {primaryBusiness?.name || 'the active business'} across Ghana and
          expansion markets.
        </p>
      </div>

      <form
        onSubmit={handleLaunchCampaign}
        className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-medium text-white">Develop New Campaign</div>
          {primaryBusiness?.websiteUrl && (
            <span className="text-[11px] font-mono text-slate-400">
              Active Website URL: <span className="text-blue-400">{primaryBusiness.websiteUrl}</span>
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            required
            placeholder="Campaign Title (e.g., Kumasi & Takoradi Weekend Help Push)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          />
          <select
            value={audienceSegment}
            onChange={(e) => setAudienceSegment(e.target.value as 'TWO_SIDED' | 'WORKERS' | 'EMPLOYERS')}
            className="px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          >
            <option value="TWO_SIDED">Two-Sided Marketplace (Workers + Employers)</option>
            <option value="WORKERS">Workers &amp; Service Providers Only</option>
            <option value="EMPLOYERS">Businesses &amp; Help Seekers Only</option>
          </select>
          <input
            placeholder="Geographic Market"
            value={geographicMarket}
            onChange={(e) => setGeographicMarket(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          />
          <textarea
            required
            rows={2}
            placeholder="Product Description"
            value={productDescription}
            onChange={(e) => setProductDescription(e.target.value)}
            className="md:col-span-3 px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          />
          <textarea
            required
            rows={2}
            placeholder="Target Audience"
            value={targetAudience}
            onChange={(e) => setTargetAudience(e.target.value)}
            className="md:col-span-3 px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          />
          <input
            required
            placeholder="Marketing Objective"
            value={objective}
            onChange={(e) => setObjective(e.target.value)}
            className="md:col-span-3 px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          />
        </div>

        {error && <div className="text-xs text-rose-300">{error}</div>}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creating}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-2 cursor-pointer"
          >
            <Megaphone className="w-4 h-4" />
            <span>{creating ? 'Generating Strategy...' : 'Generate Campaign Strategy'}</span>
          </button>
        </div>
      </form>

      {campaigns.length === 0 ? (
        <div className="bg-[#11151E] border border-slate-800/80 rounded-2xl p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-200">No campaigns created yet</p>
          <p className="text-xs text-slate-400">
            Use the form above or ask the Command Center to create a promotional campaign.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {campaigns.map((camp) => (
            <div key={camp.id} className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-400">
                    <span className="text-blue-400 font-semibold">{camp.status}</span>
                    {camp.audienceSegment && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-400">{camp.audienceSegment.replace(/_/g, ' ')}</span>
                      </>
                    )}
                    {camp.geographicMarket && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{camp.geographicMarket}</span>
                      </>
                    )}
                  </div>
                  <h3 className="text-base font-semibold text-white">{camp.title}</h3>
                  <p className="text-xs text-slate-400">
                    Audience: {camp.targetAudience} · Objective: {camp.objective}
                  </p>
                </div>

                <select
                  value={camp.status}
                  onChange={(e) => updateCampaign(camp.id, { status: e.target.value as CampaignDoc['status'] })}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-200 self-start"
                >
                  {(['DRAFT', 'PLANNED', 'WAITING_APPROVAL', 'ACTIVE', 'PAUSED', 'COMPLETED'] as const).map((s) => (
                    <option key={s} value={s}>
                      {s.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>

              {camp.strategySummary && (
                <div className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap border-t border-slate-800/70 pt-3">
                  {camp.strategySummary}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface ContentProps {
  uid: string;
  assets: ContentAssetDoc[];
  activeBusiness: BusinessProfileDoc | null;
  businesses: BusinessProfileDoc[];
  orgSettings: OrgSettingsDoc | null;
}

const ASSET_TYPES: Array<{ key: ContentAssetDoc['assetType']; label: string }> = [
  { key: 'SOCIAL_POST', label: 'Social Media Content' },
  { key: 'AD_COPY', label: 'Advertisement Copy' },
  { key: 'VIDEO_SCRIPT', label: 'Marketing Video Script' },
  { key: 'GRAPHIC_PROMPT', label: 'Promotional Graphic Spec' },
  { key: 'CAMPAIGN_CONCEPT', label: 'Campaign Concept' },
  { key: 'CALENDAR_ITEM', label: 'Promotional Calendar' },
];

export function ContentStudioView({ uid, assets, activeBusiness, businesses, orgSettings }: ContentProps) {
  const primaryBusiness = activeBusiness || businesses.find((b) => b.isPrimary) || businesses[0] || null;
  const [assetType, setAssetType] = useState<ContentAssetDoc['assetType']>('SOCIAL_POST');
  const [platform, setPlatform] = useState('LinkedIn');
  const [brief, setBrief] = useState('');
  const [filterType, setFilterType] = useState<'ALL' | ContentAssetDoc['assetType']>('ALL');
  const [generating, setGenerating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filteredAssets = filterType === 'ALL' ? assets : assets.filter((a) => a.assetType === filterType);

  const handleGenerateAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!brief.trim()) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await apiFetch<{ text: string }>('/api/ai/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: `Create a high-craft ${assetType.replace(/_/g, ' ')} for ${platform}.
${formatBusinessContext(primaryBusiness)}
Brief: ${brief.trim()}

Include the active Website URL verbatim in the CTA if configured.
Return:
Title: <concise title>
Headline: <punchy 6-8 word headline for graphic card>
---
<full asset body, script, or calendar schedule>`,
          systemInstruction: `You are the Content Agent for ${orgSettings?.orgName || 'Handshake Scout'}. ${
            orgSettings?.communicationStyle || HANDSHAKE_DIGITAL_REPRESENTATIVE_STYLE
          }`,
        }),
      });

      const parts = res.text.split('---');
      const header = parts[0] || '';
      const body = (parts.slice(1).join('---') || res.text).trim();
      const titleMatch = header.match(/Title:\s*(.+)/i);
      const headlineMatch = header.match(/Headline:\s*(.+)/i);

      await createContentAsset(uid, {
        businessId: primaryBusiness?.id || '',
        title: titleMatch?.[1]?.trim() || `${assetType.replace(/_/g, ' ')} — ${platform}`,
        assetType,
        platform,
        content: body,
        visualSpec: headlineMatch?.[1]?.trim() || primaryBusiness?.tagline || primaryBusiness?.name || 'Handshake',
        status: 'DRAFT',
      });

      await appendExecutionLog(uid, {
        agentRole: 'CONTENT',
        action: 'ASSET_GENERATED',
        outcome: 'SUCCESS',
        detail: `Created ${assetType} for ${platform}`,
      });
      setBrief('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Asset generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const downloadSvgCard = (asset: ContentAssetDoc) => {
    const headline = (asset.visualSpec || asset.title).replace(/[<>&"]/g, '');
    const sub = (asset.platform || 'Handshake Scout').replace(/[<>&"]/g, '');
    const footerUrl = (primaryBusiness?.websiteUrl || 'Autonomous Growth Operations').replace(/[<>&"]/g, '');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#090B10"/>
      <stop offset="100%" stop-color="#131B2E"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect x="64" y="64" width="1072" height="502" rx="24" fill="#11151E" stroke="#2563EB" stroke-opacity="0.45" stroke-width="2"/>
  <text x="112" y="145" fill="#60A5FA" font-family="sans-serif" font-size="22" font-weight="600">${sub} · HANDSHAKE SCOUT</text>
  <text x="112" y="255" fill="#F8FAFC" font-family="sans-serif" font-size="48" font-weight="700">${headline.slice(0, 44)}</text>
  <text x="112" y="320" fill="#CBD5E1" font-family="sans-serif" font-size="26">${headline.slice(44, 100)}</text>
  <text x="112" y="505" fill="#94A3B8" font-family="monospace" font-size="20">${footerUrl}</text>
</svg>`;
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${asset.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-white tracking-tight">Content Studio</h2>
        <p className="text-sm text-slate-400 mt-1">
          Generate and store promotional graphics, ads, video scripts, and calendars referencing{' '}
          <span className="font-mono text-blue-400">{primaryBusiness?.websiteUrl || 'active business profile'}</span>.
        </p>
      </div>

      <form
        onSubmit={handleGenerateAsset}
        className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <select
            value={assetType}
            onChange={(e) => setAssetType(e.target.value as ContentAssetDoc['assetType'])}
            className="min-h-[42px] px-3 py-2 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          >
            {ASSET_TYPES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
          <input
            placeholder="Target Platform (LinkedIn, WhatsApp Community, TikTok, Instagram, Facebook...)"
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          />
        </div>
        <textarea
          required
          rows={2}
          placeholder="Creative brief (e.g., 45-second TikTok script showing young people in Kumasi and Accra finding flexible delivery/errand work on Handshake)..."
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          className="w-full px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-slate-800 text-xs text-slate-100"
        />
        {error && <div className="text-xs text-rose-300">{error}</div>}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={generating || !brief.trim()}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-2 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>{generating ? 'Producing Asset...' : 'Generate & Save Asset'}</span>
          </button>
        </div>
      </form>

      <div className="flex items-center gap-1 p-1 rounded-xl bg-[#11151E] border border-slate-800/80 overflow-x-auto">
        <button
          type="button"
          onClick={() => setFilterType('ALL')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
            filterType === 'ALL' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          All ({assets.length})
        </button>
        {ASSET_TYPES.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setFilterType(t.key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
              filterType === t.key ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {filteredAssets.length === 0 ? (
        <div className="bg-[#11151E] border border-slate-800/80 rounded-2xl p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-200">No saved content assets yet</p>
          <p className="text-xs text-slate-400">Generate ad copy, video scripts, social cards, or promotional calendars above.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredAssets.map((asset) => (
            <div key={asset.id} className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-mono text-slate-400">
                    <span className="text-blue-400">{asset.assetType.replace(/_/g, ' ')}</span>
                    {asset.platform && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>{asset.platform}</span>
                      </>
                    )}
                    <span aria-hidden="true"> · </span>
                    <span>{asset.status}</span>
                  </div>
                  <h3 className="text-base font-semibold text-white truncate">{asset.title}</h3>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {asset.status !== 'APPROVED' && (
                    <button
                      type="button"
                      onClick={() => updateContentAssetStatus(asset.id, 'APPROVED')}
                      className="px-2.5 py-1.5 rounded-lg bg-[#171C28] hover:bg-emerald-950/50 text-emerald-300 text-xs flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Approve</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => downloadSvgCard(asset)}
                    title="Export SVG Social Card"
                    className="p-2 rounded-lg bg-[#171C28] hover:bg-slate-800 text-slate-300 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(asset.content);
                      setCopiedId(asset.id);
                      setTimeout(() => setCopiedId(null), 1500);
                    }}
                    className="p-2 rounded-lg bg-[#171C28] hover:bg-slate-800 text-slate-300 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {copiedId === asset.id && <div className="text-[11px] text-emerald-400">Copied to clipboard.</div>}

              <div className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap max-h-64 overflow-y-auto border-t border-slate-800/70 pt-3">
                {asset.content}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
