import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  Download,
  Globe,
  MousePointerClick,
  Plus,
  RotateCw,
  Search,
  ShieldAlert,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import { createMemoryEntry, upsertLeadWithDedupe } from '../lib/firestoreStore';
import type {
  BrowserTabSnapshot,
  BusinessProfileDoc,
  InfrastructureSnapshot,
  LeadDoc,
} from '../types';

interface Props {
  uid: string;
  leads: LeadDoc[];
  activeBusiness?: BusinessProfileDoc | null;
}

export function BrowserWorkspaceView({ uid, leads, activeBusiness }: Props) {
  const [tabs, setTabs] = useState<BrowserTabSnapshot[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [downloads, setDownloads] = useState<Array<{ filename: string; bytes: number }>>([]);
  const [addressInput, setAddressInput] = useState('https://example.com');
  const [selectorInput, setSelectorInput] = useState('');
  const [fillValue, setFillValue] = useState('');
  const [uploadSelector, setUploadSelector] = useState('input[type="file"]');
  const [rightTab, setRightTab] = useState<'intel' | 'a11y' | 'history' | 'logs'>('intel');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [executionMode, setExecutionMode] = useState<'LOCAL_CHROMIUM' | 'REMOTE_WS'>('LOCAL_CHROMIUM');
  const [browserHealth, setBrowserHealth] = useState<InfrastructureSnapshot['browserHealth'] | null>(null);

  const activeTab = tabs.find((t) => t.tabId === activeTabId) || tabs[0] || null;

  const refreshTabs = async () => {
    setBusy(true);
    setError(null);
    try {
      const [data, activity] = await Promise.all([
        apiFetch<{
          activeTabId: string | null;
          tabs: BrowserTabSnapshot[];
          downloads?: Array<{ filename: string; bytes: number }>;
        }>('/api/browser/tabs'),
        apiFetch<{ health?: InfrastructureSnapshot['browserHealth'] }>('/api/browser/activity').catch(
          () => null
        ),
      ]);
      if (activity?.health) {
        setBrowserHealth(activity.health);
        if (activity.health.executionMode) {
          setExecutionMode(activity.health.executionMode);
        }
      }
      setTabs(data.tabs);
      setActiveTabId(data.activeTabId || data.tabs[0]?.tabId || null);
      if (data.downloads) setDownloads(data.downloads);
      const current = data.tabs.find((t) => t.tabId === data.activeTabId) || data.tabs[0];
      if (current?.url && current.url !== 'about:blank') {
        setAddressInput(current.url);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect to Chromium browser engine.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void refreshTabs();
  }, []);

  const upsertSnapshot = (snap: BrowserTabSnapshot) => {
    setTabs((prev) => {
      const exists = prev.some((t) => t.tabId === snap.tabId);
      return exists ? prev.map((t) => (t.tabId === snap.tabId ? snap : t)) : [...prev, snap];
    });
    setActiveTabId(snap.tabId);
    if (snap.url && snap.url !== 'about:blank') {
      setAddressInput(snap.url);
    }
  };

  const handleNewTab = async () => {
    setBusy(true);
    setError(null);
    try {
      const snap = await apiFetch<BrowserTabSnapshot>('/api/browser/tabs', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      upsertSnapshot(snap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open tab.');
    } finally {
      setBusy(false);
    }
  };

  const handleCloseTab = async (tabId: string) => {
    setBusy(true);
    setError(null);
    try {
      const data = await apiFetch<{ activeTabId: string | null; tabs: BrowserTabSnapshot[] }>(
        `/api/browser/tabs/${encodeURIComponent(tabId)}`,
        { method: 'DELETE' }
      );
      setTabs(data.tabs);
      setActiveTabId(data.activeTabId || data.tabs[0]?.tabId || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to close tab.');
    } finally {
      setBusy(false);
    }
  };

  const handleNavigateOrSearch = async (e: React.FormEvent, mode: 'navigate' | 'search' = 'navigate') => {
    e.preventDefault();
    const raw = addressInput.trim();
    if (!raw) return;
    setBusy(true);
    setError(null);

    const looksLikeUrl = mode === 'navigate' && (/^https?:\/\//i.test(raw) || (raw.includes('.') && !raw.includes(' ')));

    try {
      const snap = await apiFetch<BrowserTabSnapshot>(
        looksLikeUrl ? '/api/browser/navigate' : '/api/browser/search',
        {
          method: 'POST',
          body: JSON.stringify({
            tabId: activeTab?.tabId,
            ...(looksLikeUrl ? { url: raw } : { query: raw }),
          }),
        }
      );
      upsertSnapshot(snap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Browser navigation failed.');
    } finally {
      setBusy(false);
    }
  };

  const sendAction = async (command: Record<string, unknown>) => {
    if (!activeTab) return;
    setBusy(true);
    setError(null);
    try {
      const snap = await apiFetch<BrowserTabSnapshot>('/api/browser/action', {
        method: 'POST',
        body: JSON.stringify({ tabId: activeTab.tabId, command }),
      });
      upsertSnapshot(snap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Browser action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleViewportClick = async (e: React.MouseEvent<HTMLImageElement>) => {
    if (!activeTab || busy) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    const x = Math.round(relX * 1280);
    const y = Math.round(relY * 800);
    await sendAction({ type: 'click_coords', x, y });
  };

  const handleSaveToMemory = async () => {
    if (!activeTab?.extracted) return;
    const ex = activeTab.extracted;
    await createMemoryEntry(uid, {
      businessId: activeBusiness?.id || '',
      category: 'RESEARCH',
      title: `Web Research: ${ex.title || ex.url}`.slice(0, 180),
      content: `URL: ${ex.url}\nMeta: ${ex.metaDescription}\nHeadings: ${ex.headings.join(' | ')}\nPublic Emails: ${ex.publicEmails.join(', ') || 'None'}\nSocial Links: ${ex.socialLinks.join(', ') || 'None'}\n\nExcerpt:\n${ex.textSnippet}`,
      tags: ['browser', 'extracted'],
      sourceAgent: 'BROWSER',
      sourceUrl: ex.url,
      discoveryDate: new Date().toISOString(),
      confidence: ex.publicEmails.length > 0 ? 'HIGH' : 'MEDIUM',
    });
    setToast('Extracted page findings saved to persistent Memory.');
  };

  const handleCreateLeadFromPage = async () => {
    if (!activeTab?.extracted) return;
    const ex = activeTab.extracted;
    const res = await upsertLeadWithDedupe(uid, leads, {
      businessId: activeBusiness?.id || '',
      businessName: ex.title || new URL(ex.url).hostname,
      website: ex.url,
      publicProfile: ex.socialLinks[0] || '',
      contactChannel: ex.publicEmails[0] || ex.url,
      researchFindings: `${ex.metaDescription}\n${ex.textSnippet.slice(0, 800)}`,
      relevanceScore: 78,
      status: 'DISCOVERED',
      sourceUrl: ex.url,
      discoveryDate: new Date().toISOString(),
    });
    setToast(res.deduplicated ? 'Updated existing lead in Lead Database.' : 'Added prospect to Lead Database.');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeTab) return;
    if (file.size > 2 * 1024 * 1024) {
      setError('Uploaded file must be 2 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      void sendAction({
        type: 'upload_file',
        selector: uploadSelector.trim() || 'input[type="file"]',
        filename: file.name,
        contentBase64: base64,
      }).then(() => {
        setToast(`Attached ${file.name} to ${uploadSelector.trim() || 'input[type="file"]'}.`);
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">Live Browser Workspace</h2>
          <p className="text-sm text-slate-400 mt-1">
            Isolated Chromium execution via Playwright ({executionMode === 'REMOTE_WS' ? 'Remote WS' : 'Local Binary'}).
            Navigate websites, click live coordinates, upload files, and extract public intelligence.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {browserHealth?.browserStatus && (
            <span
              className={`px-2.5 py-1 rounded-lg bg-[#11151E] border border-slate-800 text-[11px] font-mono ${
                browserHealth.browserStatus === 'UNAVAILABLE' || browserHealth.browserStatus === 'ERROR'
                  ? 'text-rose-400'
                  : browserHealth.browserStatus === 'RUNNING' || browserHealth.browserStatus === 'CONNECTED_REMOTE'
                  ? 'text-emerald-400'
                  : 'text-blue-400'
              }`}
            >
              {browserHealth.browserStatus}
            </span>
          )}
          <span className="px-2.5 py-1 rounded-lg bg-[#11151E] border border-slate-800 text-[11px] font-mono text-blue-400">
            {executionMode === 'REMOTE_WS' ? 'REMOTE WS' : 'LOCAL CHROMIUM'}
          </span>
          {downloads.length > 0 && (
            <span className="text-xs font-mono text-slate-400 flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5" />
              {downloads.length} file(s)
            </span>
          )}
          <button
            type="button"
            onClick={handleNewTab}
            disabled={busy}
            className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#11151E] hover:bg-[#171C28] border border-slate-800 text-xs font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Tab</span>
          </button>
        </div>
      </div>

      {(browserHealth?.lastError ||
        browserHealth?.browserStatus === 'UNAVAILABLE' ||
        browserHealth?.browserStatus === 'ERROR') && (
        <div className="p-3 rounded-xl bg-rose-950/35 border border-rose-800/60 text-xs text-rose-200 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-mono font-semibold">
              Browser Runtime: {browserHealth.browserStatus} ({browserHealth.currentOperation || 'idle'})
            </div>
            {browserHealth.lastError && <div className="mt-0.5">{browserHealth.lastError}</div>}
          </div>
        </div>
      )}

      {/* Multi-Tab Strip */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {tabs.map((tab) => {
          const isActive = tab.tabId === activeTab?.tabId;
          return (
            <div
              key={tab.tabId}
              className={`flex items-center gap-2 pl-3 pr-2 py-2 rounded-xl border text-xs max-w-[220px] shrink-0 transition-colors ${
                isActive
                  ? 'bg-[#171C28] border-blue-500/60 text-white'
                  : 'bg-[#11151E] border-slate-800/80 text-slate-400 hover:text-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setActiveTabId(tab.tabId);
                  if (tab.url && tab.url !== 'about:blank') setAddressInput(tab.url);
                }}
                className="truncate text-left flex-1 cursor-pointer"
              >
                {tab.title || 'New Tab'}
              </button>
              {tabs.length > 1 && (
                <button
                  type="button"
                  aria-label="Close tab"
                  onClick={() => handleCloseTab(tab.tabId)}
                  className="p-1 rounded hover:bg-slate-700/60 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Navigation Toolbar */}
      <form
        onSubmit={(e) => handleNavigateOrSearch(e, 'navigate')}
        className="flex flex-wrap items-center gap-2 bg-[#11151E] border border-slate-800/90 rounded-xl p-2.5"
      >
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Back"
            disabled={!activeTab?.canGoBack || busy}
            onClick={() => sendAction({ type: 'back' })}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-[#171C28] disabled:opacity-40 text-slate-300 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Forward"
            disabled={!activeTab?.canGoForward || busy}
            onClick={() => sendAction({ type: 'forward' })}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-[#171C28] disabled:opacity-40 text-slate-300 cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Reload"
            disabled={!activeTab || busy}
            onClick={() => sendAction({ type: 'reload' })}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-[#171C28] disabled:opacity-40 text-slate-300 cursor-pointer"
          >
            <RotateCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <input
          type="text"
          value={addressInput}
          onChange={(e) => setAddressInput(e.target.value)}
          placeholder="Enter https:// URL or web search query..."
          className="flex-1 min-w-[200px] min-h-[40px] px-3.5 py-2 rounded-lg bg-[#090B10] border border-slate-800 text-xs font-mono text-slate-100 focus:outline-none focus:border-blue-500"
        />

        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={busy}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
          >
            Go
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={(e) => handleNavigateOrSearch(e, 'search')}
            className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Search Web</span>
          </button>
        </div>
      </form>

      {error && (
        <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs text-rose-200">
          {error}
        </div>
      )}
      {toast && (
        <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-800/60 text-xs text-emerald-200 flex items-center justify-between">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} className="text-emerald-300 underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {activeTab?.extracted?.captchaOrWallDetected && (
        <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-700/60 text-xs text-amber-200 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>{activeTab.extracted.wallReason}</span>
        </div>
      )}

      {/* Main Split: Live Chromium Viewport + Inspector/Research Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-7 bg-[#11151E] border border-slate-800/90 rounded-2xl overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <div className="flex items-center gap-2 truncate">
              <Globe className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span className="font-mono truncate">{activeTab?.url || 'about:blank'}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => sendAction({ type: 'scroll', deltaY: -450 })}
                className="px-2.5 py-1 rounded bg-[#171C28] hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                Scroll Up
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => sendAction({ type: 'scroll', deltaY: 450 })}
                className="px-2.5 py-1 rounded bg-[#171C28] hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                Scroll Down
              </button>
            </div>
          </div>

          <div className="bg-[#07090D] aspect-[16/10] w-full flex items-center justify-center relative overflow-hidden">
            {activeTab?.screenshotDataUrl ? (
              <img
                src={activeTab.screenshotDataUrl}
                alt={activeTab.title || 'Chromium Browser Viewport'}
                onClick={handleViewportClick}
                className="w-full h-full object-contain cursor-crosshair select-none"
              />
            ) : (
              <div className="text-center p-8 space-y-2">
                <Globe className="w-8 h-8 text-slate-600 mx-auto" />
                <p className="text-sm text-slate-300">Chromium Tab Ready</p>
                <p className="text-xs text-slate-500">Enter a public URL or search query above to render the live page.</p>
              </div>
            )}
          </div>

          {/* Direct DOM Selector / Form Interaction Controls */}
          <div className="p-3 border-t border-slate-800/80 flex flex-wrap items-center gap-2 bg-[#0D1118]">
            <input
              type="text"
              value={selectorInput}
              onChange={(e) => setSelectorInput(e.target.value)}
              placeholder="CSS selector (e.g. input[name='q'])"
              className="flex-1 min-w-[140px] px-3 py-2 rounded-lg bg-[#090B10] border border-slate-800 text-xs font-mono text-slate-200"
            />
            <input
              type="text"
              value={fillValue}
              onChange={(e) => setFillValue(e.target.value)}
              placeholder="Text to fill..."
              className="flex-1 min-w-[120px] px-3 py-2 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-200"
            />
            <button
              type="button"
              disabled={!selectorInput.trim() || busy}
              onClick={() => sendAction({ type: 'fill', selector: selectorInput.trim(), value: fillValue })}
              className="px-3 py-2 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 cursor-pointer"
            >
              Fill
            </button>
            <button
              type="button"
              disabled={!selectorInput.trim() || busy}
              onClick={() => sendAction({ type: 'click_selector', selector: selectorInput.trim() })}
              className="px-3 py-2 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
            >
              <MousePointerClick className="w-3.5 h-3.5" />
              <span>Click</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => sendAction({ type: 'press_key', key: 'Enter' })}
              className="px-3 py-2 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 cursor-pointer"
            >
              Enter
            </button>
          </div>

          {/* File Upload Injection Bar */}
          <div className="px-3 pb-3 pt-1 flex flex-wrap items-center gap-2 bg-[#0D1118]">
            <input
              type="text"
              value={uploadSelector}
              onChange={(e) => setUploadSelector(e.target.value)}
              placeholder="File input selector (default: input[type='file'])"
              className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-[11px] font-mono text-slate-300"
            />
            <label className="px-3 py-1.5 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-blue-400" />
              <span>Attach File to Page</span>
              <input
                type="file"
                disabled={!activeTab || busy}
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {/* Inspector & Extraction Panel */}
        <div className="xl:col-span-5 bg-[#11151E] border border-slate-800/90 rounded-2xl overflow-hidden flex flex-col">
          <div className="p-2 border-b border-slate-800/80 flex items-center gap-1 overflow-x-auto">
            {([
              ['intel', 'Extracted Intel'],
              ['a11y', 'Accessibility Tree'],
              ['history', 'History'],
              ['logs', 'Activity Logs'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setRightTab(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                  rightTab === key ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="p-4 max-h-[540px] overflow-y-auto space-y-4 text-xs">
            {rightTab === 'intel' && (
              <>
                {activeTab?.extracted ? (
                  <div className="space-y-4">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleSaveToMemory}
                        className="px-3 py-2 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-slate-200 font-medium flex items-center gap-1.5 cursor-pointer"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5 text-blue-400" />
                        <span>Save to Memory</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCreateLeadFromPage}
                        className="px-3 py-2 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-slate-200 font-medium flex items-center gap-1.5 cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Add as Lead</span>
                      </button>
                    </div>

                    <div className="space-y-1">
                      <div className="text-slate-400">Page Title &amp; Metadata</div>
                      <div className="text-sm font-medium text-white">{activeTab.extracted.title}</div>
                      {activeTab.extracted.metaDescription && (
                        <p className="text-slate-300 leading-relaxed">{activeTab.extracted.metaDescription}</p>
                      )}
                    </div>

                    {activeTab.extracted.publicEmails.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-slate-400">Public Contact Emails</div>
                        <div className="font-mono text-emerald-300">
                          {activeTab.extracted.publicEmails.join(' · ')}
                        </div>
                      </div>
                    )}

                    {activeTab.extracted.headings.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-slate-400">Headings</div>
                        <ul className="space-y-1 text-slate-300">
                          {activeTab.extracted.headings.map((h, i) => (
                            <li key={i}>· {h}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {activeTab.extracted.links.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-slate-400">Discovered Links (click to navigate)</div>
                        <div className="space-y-1">
                          {activeTab.extracted.links.slice(0, 10).map((lnk, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                setAddressInput(lnk.href);
                                void apiFetch<BrowserTabSnapshot>('/api/browser/navigate', {
                                  method: 'POST',
                                  body: JSON.stringify({ tabId: activeTab.tabId, url: lnk.href }),
                                }).then(upsertSnapshot);
                              }}
                              className="block w-full text-left truncate text-blue-400 hover:underline cursor-pointer"
                            >
                              {lnk.text || lnk.href} — {lnk.href}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1">
                      <div className="text-slate-400">Extracted Text</div>
                      <p className="text-slate-300 leading-relaxed whitespace-pre-wrap">
                        {activeTab.extracted.textSnippet}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-slate-400">Navigate to a webpage to inspect extracted intelligence.</p>
                )}
              </>
            )}

            {rightTab === 'a11y' && (
              <div className="space-y-2">
                {activeTab?.accessibilityNodes?.length ? (
                  activeTab.accessibilityNodes.map((node, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-lg bg-[#0D1118] border border-slate-800/80 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-slate-200 font-medium truncate">
                          [{node.role}] {node.name}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400 truncate">{node.selectorHint}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectorInput(node.selectorHint)}
                        className="px-2.5 py-1 rounded bg-[#171C28] hover:bg-slate-800 text-blue-400 shrink-0 cursor-pointer"
                      >
                        Target
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="text-slate-400">No interactive accessibility elements captured yet.</p>
                )}
              </div>
            )}

            {rightTab === 'history' && (
              <div className="space-y-1.5 font-mono">
                {activeTab?.history.length ? (
                  activeTab.history.map((h, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setAddressInput(h);
                        void apiFetch<BrowserTabSnapshot>('/api/browser/navigate', {
                          method: 'POST',
                          body: JSON.stringify({ tabId: activeTab.tabId, url: h }),
                        }).then(upsertSnapshot);
                      }}
                      className="block w-full text-left truncate text-slate-300 hover:text-blue-400 py-1 cursor-pointer"
                    >
                      {i + 1}. {h}
                    </button>
                  ))
                ) : (
                  <p className="text-slate-400 font-sans">No navigation history in this tab yet.</p>
                )}
              </div>
            )}

            {rightTab === 'logs' && (
              <div className="space-y-2 font-mono">
                {activeTab?.activityLogs.length ? (
                  activeTab.activityLogs.map((log, idx) => (
                    <div key={idx} className="pb-2 border-b border-slate-800/60 last:border-b-0">
                      <div className="text-slate-400">
                        {new Date(log.timestamp).toLocaleTimeString()} · {log.action}
                      </div>
                      <div className="text-slate-200 break-all">{log.detail}</div>
                    </div>
                  ))
                ) : (
                  <p className="text-slate-400 font-sans">No activity logged yet.</p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
