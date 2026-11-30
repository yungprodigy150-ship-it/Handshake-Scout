import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { assertSafePublicUrl, resolveSafeUserPath } from './security.ts';

const CHROMIUM_CANDIDATES = [
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
];
const DOWNLOAD_BASE_DIR = '/tmp/handshake-scout-downloads';

export type BrowserRuntimeStatus =
  | 'READY'
  | 'RUNNING'
  | 'CONNECTED_REMOTE'
  | 'UNAVAILABLE'
  | 'ERROR';

export interface ExtractedPageIntelligence {
  url: string;
  title: string;
  metaDescription: string;
  headings: string[];
  publicEmails: string[];
  socialLinks: string[];
  links: Array<{ text: string; href: string }>;
  textSnippet: string;
  formsCount: number;
  captchaOrWallDetected: boolean;
  wallReason?: string;
}

export interface AccessibilityNodeSummary {
  role: string;
  name: string;
  selectorHint: string;
}

export interface BrowserTabSnapshot {
  tabId: string;
  url: string;
  title: string;
  canGoBack: boolean;
  canGoForward: boolean;
  history: string[];
  screenshotDataUrl: string | null;
  extracted: ExtractedPageIntelligence | null;
  accessibilityNodes: AccessibilityNodeSummary[];
  activityLogs: Array<{ timestamp: string; action: string; detail: string }>;
}

interface ManagedTab {
  tabId: string;
  page: Page;
  history: string[];
  historyIndex: number;
  lastSnapshot: BrowserTabSnapshot | null;
  activityLogs: Array<{ timestamp: string; action: string; detail: string }>;
}

interface UserBrowserSession {
  uid: string;
  context: BrowserContext;
  tabs: Map<string, ManagedTab>;
  activeTabId: string | null;
  lastUsedAt: number;
}

let sharedBrowser: Browser | null = null;
const userSessions = new Map<string, UserBrowserSession>();
let currentOperation = 'IDLE';
let lastBrowserError: string | null = null;

function resolveChromiumExecutable(): string | null {
  for (const candidate of CHROMIUM_CANDIDATES) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  try {
    const pwDefault = chromium.executablePath();
    if (pwDefault && fs.existsSync(pwDefault)) {
      return pwDefault;
    }
  } catch {
    // ignore probe error
  }
  return null;
}

function validateRemoteWsEndpoint(raw: string): string {
  const parsed = new URL(raw.trim());
  if (!['ws:', 'wss:', 'http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('BROWSER_WS_ENDPOINT must use ws://, wss://, http://, or https://.');
  }
  return parsed.toString();
}

async function ensureBrowser(): Promise<Browser> {
  if (sharedBrowser && sharedBrowser.isConnected()) {
    return sharedBrowser;
  }

  const remoteEndpoint = process.env.BROWSER_WS_ENDPOINT?.trim();
  if (remoteEndpoint) {
    currentOperation = 'CONNECTING_REMOTE_BROWSER';
    try {
      const validated = validateRemoteWsEndpoint(remoteEndpoint);
      if (validated.startsWith('http://') || validated.startsWith('https://')) {
        sharedBrowser = await chromium.connectOverCDP(validated, { timeout: 20000 });
      } else {
        sharedBrowser = await chromium.connect(validated, { timeout: 20000 });
      }
      lastBrowserError = null;
      currentOperation = 'IDLE';
      return sharedBrowser;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastBrowserError = msg.slice(0, 400);
      currentOperation = 'IDLE';
      throw err;
    }
  }

  const executablePath = resolveChromiumExecutable();
  currentOperation = 'LAUNCHING_CHROMIUM';
  try {
    sharedBrowser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });
    lastBrowserError = null;
    currentOperation = 'IDLE';
    return sharedBrowser;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    lastBrowserError = `Chromium launch failed: ${msg}`.slice(0, 400);
    currentOperation = 'IDLE';
    throw new Error(
      `Browser engine unavailable (${executablePath || 'default path missing'}): ${msg}. Configure BROWSER_WS_ENDPOINT or install Playwright Chromium.`
    );
  }
}

async function getOrCreateSession(uid: string): Promise<UserBrowserSession> {
  const existing = userSessions.get(uid);
  if (existing) {
    existing.lastUsedAt = Date.now();
    return existing;
  }

  const browser = await ensureBrowser();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 HandshakeScout/1.0',
    acceptDownloads: true,
  });

  const session: UserBrowserSession = {
    uid,
    context,
    tabs: new Map(),
    activeTabId: null,
    lastUsedAt: Date.now(),
  };
  userSessions.set(uid, session);
  return session;
}

function logTabActivity(tab: ManagedTab, action: string, detail: string): void {
  tab.activityLogs.unshift({
    timestamp: new Date().toISOString(),
    action,
    detail: detail.slice(0, 300),
  });
  if (tab.activityLogs.length > 40) {
    tab.activityLogs.length = 40;
  }
}

async function captureTabState(tab: ManagedTab): Promise<BrowserTabSnapshot> {
  const { page } = tab;
  const currentUrl = page.url();
  let title = '';
  try {
    title = await page.title();
  } catch {
    title = currentUrl;
  }

  let screenshotDataUrl: string | null = null;
  try {
    const buf = await page.screenshot({ type: 'jpeg', quality: 72 });
    screenshotDataUrl = `data:image/jpeg;base64,${buf.toString('base64')}`;
  } catch {
    screenshotDataUrl = null;
  }

  let extracted: ExtractedPageIntelligence | null = null;
  let accessibilityNodes: AccessibilityNodeSummary[] = [];

  if (currentUrl && currentUrl !== 'about:blank') {
    try {
      const domIntel = await page.evaluate(() => {
        const bodyText = (document.body?.innerText || '').replace(/\s+/g, ' ').trim();
        const metaDesc =
          document.querySelector('meta[name="description"]')?.getAttribute('content') || '';
        const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
          .slice(0, 12)
          .map((el) => (el.textContent || '').trim())
          .filter(Boolean);

        const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
        const emailMatches = Array.from(new Set(bodyText.match(emailRegex) || [])).slice(0, 10);

        const allAnchors = Array.from(document.querySelectorAll('a[href]'))
          .map((a) => ({
            text: (a.textContent || '').trim().slice(0, 80),
            href: (a as HTMLAnchorElement).href,
          }))
          .filter((l) => l.href.startsWith('http'));

        const socialDomains = ['linkedin.com', 'x.com', 'twitter.com', 'github.com', 'youtube.com', 'instagram.com', 'facebook.com', 'reddit.com'];
        const socialLinks = Array.from(
          new Set(
            allAnchors
              .map((a) => a.href)
              .filter((href) => socialDomains.some((d) => href.toLowerCase().includes(d)))
          )
        ).slice(0, 10);

        const interactive = Array.from(
          document.querySelectorAll('a[href], button, input, textarea, select')
        )
          .slice(0, 28)
          .map((el) => {
            const tag = el.tagName.toLowerCase();
            const role = el.getAttribute('role') || tag;
            const aria = el.getAttribute('aria-label') || el.getAttribute('placeholder') || '';
            const txt = (el.textContent || '').trim();
            const name = (aria || txt || el.getAttribute('name') || el.id || tag).slice(0, 80);
            let selectorHint = tag;
            if (el.id) selectorHint = `#${el.id}`;
            else if (el.getAttribute('name')) selectorHint = `${tag}[name="${el.getAttribute('name')}"]`;
            else if (aria) selectorHint = `${tag}[aria-label="${aria.slice(0, 40)}"]`;
            return { role, name, selectorHint };
          });

        const lowerText = bodyText.toLowerCase();
        const hasCaptcha =
          Boolean(document.querySelector('iframe[src*="captcha"], iframe[src*="turnstile"], .g-recaptcha')) ||
          lowerText.includes('verify you are human') ||
          lowerText.includes('unusual traffic from your computer') ||
          lowerText.includes('enable javascript and cookies to continue');

        return {
          metaDescription: metaDesc.slice(0, 400),
          headings,
          publicEmails: emailMatches,
          socialLinks,
          links: allAnchors.slice(0, 20),
          textSnippet: bodyText.slice(0, 3500),
          formsCount: document.querySelectorAll('form').length,
          captchaOrWallDetected: hasCaptcha,
          wallReason: hasCaptcha
            ? 'Automated access challenge or CAPTCHA detected. Handshake Scout pauses rather than bypassing security controls.'
            : undefined,
          interactive,
        };
      });

      extracted = {
        url: currentUrl,
        title,
        metaDescription: domIntel.metaDescription,
        headings: domIntel.headings,
        publicEmails: domIntel.publicEmails,
        socialLinks: domIntel.socialLinks,
        links: domIntel.links,
        textSnippet: domIntel.textSnippet,
        formsCount: domIntel.formsCount,
        captchaOrWallDetected: domIntel.captchaOrWallDetected,
        wallReason: domIntel.wallReason,
      };
      accessibilityNodes = domIntel.interactive;
    } catch {
      extracted = null;
    }
  }

  const snapshot: BrowserTabSnapshot = {
    tabId: tab.tabId,
    url: currentUrl,
    title: title || 'New Tab',
    canGoBack: tab.historyIndex > 0,
    canGoForward: tab.historyIndex < tab.history.length - 1,
    history: [...tab.history],
    screenshotDataUrl,
    extracted,
    accessibilityNodes,
    activityLogs: [...tab.activityLogs],
  };

  tab.lastSnapshot = snapshot;
  return snapshot;
}

export async function createBrowserTab(uid: string, initialUrl?: string): Promise<BrowserTabSnapshot> {
  const session = await getOrCreateSession(uid);
  if (session.tabs.size >= 6) {
    throw new Error('Maximum of 6 concurrent tabs reached per session. Close an existing tab first.');
  }

  const page = await session.context.newPage();
  const tabId = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const tab: ManagedTab = {
    tabId,
    page,
    history: [],
    historyIndex: -1,
    lastSnapshot: null,
    activityLogs: [],
  };

  // Enforce download confinement per user
  page.on('download', async (download) => {
    try {
      const userDir = path.resolve(DOWNLOAD_BASE_DIR, uid.replace(/[^a-zA-Z0-9_-]/g, ''));
      fs.mkdirSync(userDir, { recursive: true });
      const target = resolveSafeUserPath(DOWNLOAD_BASE_DIR, uid, download.suggestedFilename());
      await download.saveAs(target);
      logTabActivity(tab, 'DOWNLOAD', `Saved ${path.basename(target)}`);
    } catch (err) {
      logTabActivity(tab, 'DOWNLOAD_ERROR', err instanceof Error ? err.message : 'Download failed');
    }
  });

  session.tabs.set(tabId, tab);
  session.activeTabId = tabId;
  logTabActivity(tab, 'TAB_CREATED', `Initialized isolated Chromium tab ${tabId}`);

  if (initialUrl && initialUrl.trim()) {
    return navigateBrowserTab(uid, tabId, initialUrl);
  }

  return captureTabState(tab);
}

export async function listBrowserTabs(uid: string): Promise<{
  activeTabId: string | null;
  tabs: BrowserTabSnapshot[];
}> {
  const session = await getOrCreateSession(uid);
  if (session.tabs.size === 0) {
    const first = await createBrowserTab(uid);
    return { activeTabId: first.tabId, tabs: [first] };
  }
  const snapshots: BrowserTabSnapshot[] = [];
  for (const tab of session.tabs.values()) {
    if (tab.lastSnapshot) {
      snapshots.push(tab.lastSnapshot);
    } else {
      snapshots.push(await captureTabState(tab));
    }
  }
  return { activeTabId: session.activeTabId, tabs: snapshots };
}

export async function closeBrowserTab(uid: string, tabId: string): Promise<void> {
  const session = await getOrCreateSession(uid);
  const tab = session.tabs.get(tabId);
  if (!tab) return;
  await tab.page.close().catch(() => undefined);
  session.tabs.delete(tabId);
  if (session.activeTabId === tabId) {
    const next = session.tabs.keys().next();
    session.activeTabId = next.done ? null : next.value;
  }
}

function getRequiredTab(session: UserBrowserSession, tabId?: string): ManagedTab {
  const targetId = tabId || session.activeTabId;
  if (!targetId) {
    throw new Error('No active browser tab.');
  }
  const tab = session.tabs.get(targetId);
  if (!tab) {
    throw new Error(`Browser tab "${targetId}" not found.`);
  }
  session.activeTabId = targetId;
  return tab;
}

export async function navigateBrowserTab(
  uid: string,
  tabId: string | undefined,
  rawUrl: string
): Promise<BrowserTabSnapshot> {
  const session = await getOrCreateSession(uid);
  const tab = tabId ? getRequiredTab(session, tabId) : (await createBrowserTab(uid), getRequiredTab(session));

  const normalized = rawUrl.match(/^https?:\/\//i) ? rawUrl.trim() : `https://${rawUrl.trim()}`;
  const safeUrl = await assertSafePublicUrl(normalized);

  logTabActivity(tab, 'NAVIGATE', safeUrl.toString());
  currentOperation = `NAVIGATING ${safeUrl.hostname}`;
  try {
    await tab.page.goto(safeUrl.toString(), {
      waitUntil: 'domcontentloaded',
      timeout: 22000,
    });
    await tab.page.waitForTimeout(700);
    lastBrowserError = null;
  } catch (err) {
    lastBrowserError = (err instanceof Error ? err.message : String(err)).slice(0, 400);
    throw err;
  } finally {
    currentOperation = 'IDLE';
  }

  const finalUrl = tab.page.url();
  tab.history = tab.history.slice(0, tab.historyIndex + 1);
  tab.history.push(finalUrl);
  tab.historyIndex = tab.history.length - 1;

  return captureTabState(tab);
}

export async function searchWithBrowser(
  uid: string,
  tabId: string | undefined,
  query: string
): Promise<BrowserTabSnapshot> {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query.trim())}`;
  return navigateBrowserTab(uid, tabId, url);
}

export async function controlBrowserTab(
  uid: string,
  tabId: string,
  command:
    | { type: 'back' }
    | { type: 'forward' }
    | { type: 'reload' }
    | { type: 'click_coords'; x: number; y: number }
    | { type: 'click_selector'; selector: string }
    | { type: 'fill'; selector: string; value: string }
    | { type: 'press_key'; key: string }
    | { type: 'scroll'; deltaY: number }
    | { type: 'upload_file'; selector: string; filename: string; contentBase64?: string }
    | { type: 'snapshot' }
): Promise<BrowserTabSnapshot> {
  const session = await getOrCreateSession(uid);
  const tab = getRequiredTab(session, tabId);

  switch (command.type) {
    case 'back':
      if (tab.historyIndex > 0) {
        await tab.page.goBack({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => undefined);
        tab.historyIndex -= 1;
        logTabActivity(tab, 'BACK', tab.page.url());
      }
      break;
    case 'forward':
      if (tab.historyIndex < tab.history.length - 1) {
        await tab.page.goForward({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => undefined);
        tab.historyIndex += 1;
        logTabActivity(tab, 'FORWARD', tab.page.url());
      }
      break;
    case 'reload':
      await tab.page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 });
      logTabActivity(tab, 'RELOAD', tab.page.url());
      break;
    case 'click_coords':
      await tab.page.mouse.click(Math.max(0, Math.min(1280, command.x)), Math.max(0, Math.min(800, command.y)));
      await tab.page.waitForTimeout(600);
      logTabActivity(tab, 'CLICK_VIEWPORT', `(${Math.round(command.x)}, ${Math.round(command.y)})`);
      break;
    case 'click_selector':
      await tab.page.locator(command.selector).first().click({ timeout: 8000 });
      await tab.page.waitForTimeout(600);
      logTabActivity(tab, 'CLICK_ELEMENT', command.selector);
      break;
    case 'fill':
      await tab.page.locator(command.selector).first().fill(command.value, { timeout: 8000 });
      logTabActivity(tab, 'FILL_INPUT', `${command.selector}`);
      break;
    case 'press_key':
      await tab.page.keyboard.press(command.key);
      await tab.page.waitForTimeout(500);
      logTabActivity(tab, 'PRESS_KEY', command.key);
      break;
    case 'scroll':
      await tab.page.mouse.wheel(0, command.deltaY);
      await tab.page.waitForTimeout(300);
      logTabActivity(tab, 'SCROLL', `${command.deltaY}px`);
      break;
    case 'upload_file': {
      const safePath = resolveSafeUserPath(DOWNLOAD_BASE_DIR, uid, command.filename || 'upload.txt');
      if (command.contentBase64) {
        const cleanB64 = command.contentBase64.replace(/^data:[^;]+;base64,/, '');
        const buf = Buffer.from(cleanB64, 'base64');
        if (buf.length > 2 * 1024 * 1024) {
          throw new Error('Uploaded file exceeds 2MB limit.');
        }
        fs.mkdirSync(path.dirname(safePath), { recursive: true });
        fs.writeFileSync(safePath, buf);
      } else if (!fs.existsSync(safePath)) {
        throw new Error(`File "${path.basename(safePath)}" not found in user workspace downloads.`);
      }
      await tab.page.locator(command.selector).first().setInputFiles(safePath, { timeout: 8000 });
      logTabActivity(tab, 'UPLOAD_FILE', `${path.basename(safePath)} -> ${command.selector}`);
      break;
    }
    case 'snapshot':
      logTabActivity(tab, 'INSPECT', tab.page.url());
      break;
  }

  return captureTabState(tab);
}

export function listUserDownloads(uid: string): Array<{ filename: string; bytes: number }> {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '');
  const userDir = path.resolve(DOWNLOAD_BASE_DIR, safeUid);
  if (!fs.existsSync(userDir)) return [];
  return fs.readdirSync(userDir).map((name) => {
    const stat = fs.statSync(path.join(userDir, name));
    return { filename: name, bytes: stat.size };
  });
}

export interface BrowserHealthStatus {
  binaryExists: boolean;
  executablePath: string;
  browserConnected: boolean;
  browserStatus: BrowserRuntimeStatus;
  currentOperation: string;
  lastError: string | null;
  activeContexts: number;
  activeTabs: number;
  executionMode: 'LOCAL_CHROMIUM' | 'REMOTE_WS';
  remoteConfigured: boolean;
}

export function checkBrowserEngineHealth(): BrowserHealthStatus {
  const resolvedExecutable = resolveChromiumExecutable();
  const binaryExists = Boolean(resolvedExecutable);
  const remoteConfigured = Boolean(process.env.BROWSER_WS_ENDPOINT?.trim());
  const browserConnected = Boolean(sharedBrowser && sharedBrowser.isConnected());

  let activeTabs = 0;
  for (const session of userSessions.values()) {
    activeTabs += session.tabs.size;
  }

  let browserStatus: BrowserRuntimeStatus = 'READY';
  if (!binaryExists && !remoteConfigured) {
    browserStatus = 'UNAVAILABLE';
  } else if (lastBrowserError && !browserConnected) {
    browserStatus = 'ERROR';
  } else if (currentOperation !== 'IDLE') {
    browserStatus = 'RUNNING';
  } else if (remoteConfigured && browserConnected) {
    browserStatus = 'CONNECTED_REMOTE';
  } else if (browserConnected || binaryExists || remoteConfigured) {
    browserStatus = 'READY';
  }

  return {
    binaryExists: binaryExists || remoteConfigured,
    executablePath: remoteConfigured
      ? 'remote-ws-endpoint'
      : resolvedExecutable || 'chromium-not-found',
    browserConnected,
    browserStatus,
    currentOperation,
    lastError: lastBrowserError,
    activeContexts: userSessions.size,
    activeTabs,
    executionMode: remoteConfigured ? 'REMOTE_WS' : 'LOCAL_CHROMIUM',
    remoteConfigured,
  };
}

export interface BrowserActivitySummary {
  health: BrowserHealthStatus;
  openTabs: Array<{ tabId: string; title: string; url: string }>;
  recentLogs: Array<{ tabId: string; title: string; timestamp: string; action: string; detail: string }>;
}

export function getBrowserActivitySummary(uid: string): BrowserActivitySummary {
  const health = checkBrowserEngineHealth();
  const session = userSessions.get(uid);
  if (!session) {
    return { health, openTabs: [], recentLogs: [] };
  }
  const openTabs: BrowserActivitySummary['openTabs'] = [];
  const recentLogs: BrowserActivitySummary['recentLogs'] = [];

  for (const tab of session.tabs.values()) {
    const title = tab.lastSnapshot?.title || 'Active Tab';
    const url = tab.lastSnapshot?.url || 'about:blank';
    openTabs.push({ tabId: tab.tabId, title, url });
    for (const log of tab.activityLogs.slice(0, 8)) {
      recentLogs.push({
        tabId: tab.tabId,
        title,
        timestamp: log.timestamp,
        action: log.action,
        detail: log.detail,
      });
    }
  }

  recentLogs.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  return { health, openTabs, recentLogs: recentLogs.slice(0, 20) };
}

export interface BrowserDocInspectionResult {
  requestedUrl: string;
  finalUrl: string;
  tabId?: string;
  title: string;
  metaDescription: string;
  headings: string[];
  formsCount: number;
  captchaOrWallDetected: boolean;
  wallReason?: string;
  textExcerpt: string;
  links: Array<{ text: string; href: string }>;
  error?: string;
}

export async function inspectUrlWithBrowser(
  uid: string,
  rawUrl: string
): Promise<BrowserDocInspectionResult> {
  const session = await getOrCreateSession(uid);
  // If user is at max tabs, close the oldest non-active tab so automated research doesn't fail
  if (session.tabs.size >= 6) {
    const oldestKey = session.tabs.keys().next().value;
    if (oldestKey) {
      await closeBrowserTab(uid, oldestKey);
    }
  }

  try {
    const snap = await createBrowserTab(uid, rawUrl);
    const ex = snap.extracted;
    return {
      requestedUrl: rawUrl,
      finalUrl: snap.url,
      tabId: snap.tabId,
      title: snap.title,
      metaDescription: ex?.metaDescription || '',
      headings: ex?.headings || [],
      formsCount: ex?.formsCount || 0,
      captchaOrWallDetected: Boolean(ex?.captchaOrWallDetected),
      wallReason: ex?.wallReason,
      textExcerpt: ex?.textSnippet || '',
      links: ex?.links || [],
    };
  } catch (err) {
    return {
      requestedUrl: rawUrl,
      finalUrl: rawUrl,
      title: 'Inspection Failed',
      metaDescription: '',
      headings: [],
      formsCount: 0,
      captchaOrWallDetected: false,
      textExcerpt: '',
      links: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function openResearchTabs(
  uid: string,
  urls: string[]
): Promise<BrowserDocInspectionResult[]> {
  const uniqueUrls = Array.from(new Set(urls.map((u) => u.trim()).filter(Boolean))).slice(0, 3);
  const results: BrowserDocInspectionResult[] = [];
  for (const url of uniqueUrls) {
    results.push(await inspectUrlWithBrowser(uid, url));
  }
  return results;
}

// Periodic idle cleanup every 5 minutes
setInterval(() => {
  const cutoff = Date.now() - 20 * 60 * 1000;
  for (const [uid, session] of userSessions.entries()) {
    if (session.lastUsedAt < cutoff) {
      session.context.close().catch(() => undefined);
      userSessions.delete(uid);
    }
  }
}, 5 * 60 * 1000).unref();

export async function shutdownBrowserEngine(): Promise<void> {
  for (const session of userSessions.values()) {
    await session.context.close().catch(() => undefined);
  }
  userSessions.clear();
  if (sharedBrowser) {
    await sharedBrowser.close().catch(() => undefined);
    sharedBrowser = null;
  }
  currentOperation = 'IDLE';
}

