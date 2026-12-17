const { app, BrowserWindow, ipcMain, dialog, clipboard, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);

// GPU 플래그는 app ready 전에만 설정. (portable 재실행과 별개로, 드라이버 크래시 완화)
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-gpu-compositing');

// 작업 파일은 E 드라이브에 둔다. C의 AppData를 쓰지 않는다.
const USER_DATA_DIR = 'E:\\LandingAutoDeploy\\user-data';
try {
  if (process.platform === 'win32' && fs.existsSync('E:\\')) {
    fs.mkdirSync(USER_DATA_DIR, { recursive: true });
    app.setPath('userData', USER_DATA_DIR);
  }
} catch { /* E가 없으면 기본 경로 */ }

// 단일 인스턴스 — 더블클릭/바로가기 중복으로 두 번 뜨는 현상 방지
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  // 이미 실행 중 → 1호에 second-instance 이벤트 전달 후 즉시 종료
  app.quit();
  process.exit(0);
}

app.setAppUserModelId('com.landing.auto-deploy');

// 개발 환경(소스 폰더)에서는 프로그램 폰더에 저장, 패키징(EXE) 환경에서는 userData에 저장
const isPackaged = app.isPackaged;
const DEFAULT_DATA_FOLDER = isPackaged ? path.join(app.getPath('userData'), 'data') : __dirname;
const CONFIG_PATH = path.join(DEFAULT_DATA_FOLDER, 'config.json');
const RESULTS_PATH = path.join(DEFAULT_DATA_FOLDER, 'output', 'results.json');
const GENERATED_TOKENS_PATH = path.join(DEFAULT_DATA_FOLDER, 'output', 'generated-tokens.json');
const CREATED_SITES_PATH = path.join(DEFAULT_DATA_FOLDER, 'output', 'created-sites.json');
const OUTPUT_ROOT = path.join(DEFAULT_DATA_FOLDER, 'output');

// KKang 엔진: 배포 기본 키워드는 엔진 data/, 이용자 추가분은 userData 에 저장
const KKANG_USER_DATA = path.join(app.getPath('userData'), 'kkang-data');
try {
  fs.mkdirSync(KKANG_USER_DATA, { recursive: true });
} catch { /* ignore */ }
process.env.KKANG_DATA_DIR = KKANG_USER_DATA;

function loadConfig() {
  try {
    let text = fs.readFileSync(CONFIG_PATH, 'utf8');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    return JSON.parse(text);
  } catch {
    return {
      openaiApiKey: '',
      yesCaptchaClientKey: '',
      netlifyTokens: [],
      naverAccounts: [],
      services: [],
      seoOptions: {
        metaTitles: [],
        metaDescriptions: [],
        metaKeywords: [],
        generateSitemap: true,
        generateRobots: true,
      },
      deployFolder: '',
      deploySources: [],
      netlifyGenAccounts: [],
      urlCrawlNaver: { id: '', pw: '' },
      cursorApiKey: '',
      kkangBuilderPath: '',
      kkangOutputDir: '',
      kkangNetlifyToken: '',
      kkangNetlifyId: '',
      cloudflare: {
        accountId: '',
        apiToken: '',
        projectName: '',
        brand: '',
        phone: '',
        naver: '',
        outputDir: '',
        keywords: '',
        notes: '',
        deploy: true,
        createProject: true,
        deploySources: [],
        registerNaver: true,
        gapAfterDone: true,
        gapMinSec: 100,
        gapMaxSec: 300,
        sites: [],
      },
      dothome: {
        hostId: '',
        hostPw: 'dlwkdrns12435!',
        emailLocal: '',
        mailKakaoId: '',
        mailKakaoPw: '',
        mailNaverId: '',
        mailNaverPw: '',
        ftpHost: '',
        keyword: '',
        externalUrl: '',
        phone: '010-6338-7124',
        imageDir: '',
        googleVerifyFile: '',
        deploySources: [],
        usedIds: [],
        usedFtpIds: [],
        accounts: [],
      },
    };
  }
}

/** 서치어드바이저 등록용 — 설정 탭 naverAccounts만 사용 (닷홈 메일 계정과 분리) */
function pickNaverAccountForDothome(config, options = {}) {
  const accounts = Array.isArray(config.naverAccounts) ? config.naverAccounts : [];
  const { pickStartNaverAccount, NAVER_SITE_SOFT_LIMIT } = requireNaverSessionSync();
  if (options.naverAccount?.id && options.naverAccount?.pw) {
    const pref = {
      id: String(options.naverAccount.id).trim(),
      pw: String(options.naverAccount.pw).trim(),
      siteCount: options.naverAccount.siteCount,
    };
    const picked = pickStartNaverAccount(accounts, pref);
    if (picked) return picked;
  }
  const picked = pickStartNaverAccount(accounts, null);
  if (picked) return picked;
  // 모두 한도면 null (호출측에서 안내)
  const any = accounts.find((a) => a?.id && a?.pw);
  if (any && Number(any.siteCount) >= NAVER_SITE_SOFT_LIMIT) return null;
  return any ? { id: String(any.id).trim(), pw: String(any.pw).trim(), siteCount: any.siteCount ?? null } : null;
}

/** 동기 require 대신 캐시된 헬퍼 — 최초 1회 dynamic import 결과를 씀 */
let _naverSessionHelpers = null;
function requireNaverSessionSync() {
  if (_naverSessionHelpers) return _naverSessionHelpers;
  // main은 CJS — createRequire로 ESM 헬퍼를 못 가져오므로 인라인 폴백
  const SOFT = 95;
  const isFull = (a) => a?.siteCount != null && Number(a.siteCount) >= SOFT;
  const list = (accounts) => (Array.isArray(accounts) ? accounts : [])
    .map((a) => ({
      id: String(a?.id || '').trim(),
      pw: String(a?.pw || '').trim(),
      siteCount: a?.siteCount != null ? Number(a.siteCount) : null,
      siteCountAt: a?.siteCountAt || '',
    }))
    .filter((a) => a.id && a.pw);
  const pickStartNaverAccount = (accounts, preferred) => {
    const arr = list(accounts);
    if (!arr.length) return null;
    const prefId = String(preferred?.id || '').trim();
    let start = 0;
    if (prefId) {
      const i = arr.findIndex((a) => a.id === prefId);
      if (i >= 0) start = i;
    }
    for (let off = 0; off < arr.length; off++) {
      const c = arr[(start + off) % arr.length];
      if (!isFull(c)) return c;
    }
    return null;
  };
  _naverSessionHelpers = { pickStartNaverAccount, NAVER_SITE_SOFT_LIMIT: SOFT, isFull };
  return _naverSessionHelpers;
}

function broadcastNaverAccounts(payload) {
  try {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('naver-accounts-updated', payload);
    }
  } catch { /* ignore */ }
}

/** 시트 H열이 이 컴퓨터 이름과 같은 행만 로그인 계정으로 쓴다. 등록 개수는 기존 값을 유지. */
async function syncNaverAccountsFromSheet(programId) {
  const { fetchProgramAccounts } = await import('./lib/naver-account-sheet.js');
  const config = loadConfig();
  const program = String(programId || config.naverSheetProgramId || '').trim();
  if (!program) {
    return {
      ok: false,
      error: '네이버 로그인 옆에 이 컴퓨터 이름을 입력하세요. 시트 H열과 같은 이름만 읽습니다.',
      programId: '',
      naverAccounts: config.naverAccounts || [],
    };
  }
  const fetched = await fetchProgramAccounts(program);
  const rows = fetched.accounts || [];
  if (!rows.length) {
    config.naverSheetProgramId = program;
    config.naverAccounts = [];
    saveConfig(config);
    broadcastNaverAccounts({
      naverAccounts: [],
      sheetSync: true,
      programId: program,
      count: 0,
    });
    const error = fetched.matched
      ? `시트 H열 「${program}」 계정은 I열에 값이 있어 자동 등록하지 않습니다. I열이 빈 계정만 등록합니다.`
      : `시트 H열에 「${program}」 계정이 없습니다.`;
    return {
      ok: false,
      error,
      programId: program,
      naverAccounts: [],
    };
  }
  const prev = Array.isArray(config.naverAccounts) ? config.naverAccounts : [];
  const byId = new Map(prev.map((a) => [String(a?.id || '').trim().toLowerCase(), a]));
  const passwordChangedIds = [];
  config.naverSheetProgramId = program;
  config.naverAccounts = rows.map((row) => {
    const old = byId.get(row.id.toLowerCase()) || {};
    const oldPw = String(old.pw || '');
    if (oldPw && oldPw !== row.pw) passwordChangedIds.push(row.id);
    return {
      ...row,
      siteCount: old.siteCount != null && Number.isFinite(Number(old.siteCount)) ? Number(old.siteCount) : null,
      siteCountAt: old.siteCountAt || '',
    };
  });
  saveConfig(config);
  try {
    const { setNaverAccountPasswordOverride } = await import('./lib/naver-session.js');
    for (const row of prev) setNaverAccountPasswordOverride(row?.id, '');
    for (const row of config.naverAccounts) {
      setNaverAccountPasswordOverride(row.id, row.pw);
    }
  } catch { /* ignore */ }
  broadcastNaverAccounts({
    naverAccounts: config.naverAccounts,
    sheetSync: true,
    programId: program,
    count: config.naverAccounts.length,
    skipped: fetched.skipped || 0,
    passwordChangedIds,
  });
  return {
    ok: true,
    programId: program,
    count: config.naverAccounts.length,
    skipped: fetched.skipped || 0,
    passwordChangedIds,
    naverAccounts: config.naverAccounts,
  };
}

function clearNaverSiteCount(accountId) {
  const id = String(accountId || '').trim();
  if (!id) return null;
  const config = loadConfig();
  const accounts = Array.isArray(config.naverAccounts) ? config.naverAccounts : [];
  let changed = false;
  config.naverAccounts = accounts.map((a) => {
    if (String(a?.id || '').trim() !== id) return a;
    changed = true;
    return { ...a, siteCount: null, siteCountAt: '' };
  });
  if (!changed) return null;
  saveConfig(config);
  try {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('naver-accounts-updated', {
          naverAccounts: config.naverAccounts,
          accountId: id,
          siteCount: null,
        });
      }
    }
  } catch { /* ignore */ }
  return config.naverAccounts;
}

function persistNaverSiteCount(accountId, count) {
  const id = String(accountId || '').trim();
  if (!id || count == null || Number.isNaN(Number(count))) return null;
  const n = Math.max(0, Number(count));
  const config = loadConfig();
  const accounts = Array.isArray(config.naverAccounts) ? config.naverAccounts : [];
  let changed = false;
  config.naverAccounts = accounts.map((a) => {
    if (String(a?.id || '').trim() !== id) return a;
    changed = true;
    return {
      ...a,
      siteCount: n,
      siteCountAt: new Date().toISOString(),
    };
  });
  if (!changed) return null;
  saveConfig(config);
  try {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('naver-accounts-updated', {
          naverAccounts: config.naverAccounts,
          accountId: id,
          siteCount: n,
        });
      }
    }
  } catch { /* ignore */ }
  return config.naverAccounts;
}

function makeOnSiteCount() {
  return async ({ accountId, siteCount }) => {
    persistNaverSiteCount(accountId, siteCount);
    try {
      const { setKnownNaverSiteCount } = await import('./lib/naver-session.js');
      setKnownNaverSiteCount(accountId, siteCount);
    } catch { /* ignore */ }
  };
}

function removeNaverAccountFromConfig(accountId) {
  const id = String(accountId || '').trim();
  if (!id) return loadConfig().naverAccounts || [];
  const config = loadConfig();
  const before = Array.isArray(config.naverAccounts) ? config.naverAccounts : [];
  config.naverAccounts = before.filter((a) => String(a?.id || '').trim() !== id);
  saveConfig(config);
  try {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('naver-accounts-updated', {
          naverAccounts: config.naverAccounts,
          removedAccountId: id,
        });
      }
    }
  } catch { /* ignore */ }
  return config.naverAccounts;
}

function makeOnMassCreatedId() {
  return async ({ accountId, reason, date, nextAccount }) => {
    const id = String(accountId || '').trim() || '(알 수 없음)';
    const nextId = String(nextAccount?.id || '').trim();
    const parent = BrowserWindow.getFocusedWindow() || mainWindow || undefined;
    const detail = [
      `제한사유: ${reason || '대량생성 ID'}`,
      date ? `제한일자: ${date}` : '',
      '',
      nextId
        ? `다음 네이버 아이디(${nextId})로 로그인할까요까요?\n(제한된 아이디는 목록에서 삭제됩니다)`
        : '설정에 다음으로 쓸 네이버 계정이 없습니다.\n제한된 아이디만 목록에서 삭제합니다.',
    ].filter(Boolean).join('\n');

    const { response } = await dialog.showMessageBox(parent, {
      type: 'warning',
      buttons: nextId ? ['다음 아이디로 로그인', '취소'] : ['목록에서 삭제', '취소'],
      defaultId: 0,
      cancelId: 1,
      title: '네이버 로그인 제한',
      message: `${id}는 대량생성 ID로 로그인 제한 중입니다.`,
      detail,
      noLink: true,
    });

    if (response !== 0) {
      return { proceed: false };
    }

    const accounts = removeNaverAccountFromConfig(id);
    if (!nextId || !nextAccount?.pw) {
      return { proceed: false, accounts };
    }
    return {
      proceed: true,
      nextAccount,
      accounts,
    };
  };
}


function makeOnNaverSiteLimit() {
  return async ({ accountId, siteCount, message, detail } = {}) => {
    const parent = BrowserWindow.getFocusedWindow() || mainWindow || undefined;
    const id = String(accountId || '').trim();
    const n = siteCount != null ? `${siteCount}개` : '95개 이상';
    await dialog.showMessageBox(parent, {
      type: 'warning',
      buttons: ['확인'],
      defaultId: 0,
      cancelId: 0,
      title: '네이버 계정 한도',
      message: message || '계정을 추가하거나 변경 해주세요',
      detail: detail || (id
        ? `${id} 등록 ${n}입니다. 바꿀 네이버 계정이 없습니다.`
        : '바꿀 네이버 계정이 없습니다.'),
      noLink: true,
    });
  };
}

function makeOnEmailUnlockUnavailable() {
  return async ({ accountId, nextAccount } = {}) => {
    const parent = BrowserWindow.getFocusedWindow() || mainWindow || undefined;
    const id = String(accountId || '').trim();
    const nextId = String(nextAccount?.id || '').trim();
    await dialog.showMessageBox(parent, {
      type: 'warning',
      buttons: ['확인'],
      defaultId: 0,
      cancelId: 0,
      title: '이메일로 보호조치 해제 할수 없음',
      message: '이메일로 보호조치 해제 할수 없음',
      detail: nextId
        ? `${id}\n다음 아이디(${nextId})로 넘어갑니다.`
        : `${id}\n다음으로 쓸 네이버 계정이 없습니다.`,
      noLink: true,
    });
  };
}

function makeOnNaverPasswordChanged() {
  return async ({ id, pw } = {}) => {
    const accountId = String(id || '').trim();
    const nextPw = String(pw || '');
    if (!accountId || !nextPw) return;
    const config = loadConfig();
    const accounts = Array.isArray(config.naverAccounts) ? config.naverAccounts : [];
    let changed = false;
    config.naverAccounts = accounts.map((a) => {
      if (String(a?.id || '').trim() !== accountId) return a;
      changed = true;
      return { ...a, pw: nextPw };
    });
    if (!changed) return;
    saveConfig(config);
    try {
      const { setNaverAccountPasswordOverride } = await import('./lib/naver-session.js');
      setNaverAccountPasswordOverride(accountId, nextPw);
    } catch { /* ignore */ }
    try {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) {
          win.webContents.send('naver-accounts-updated', { naverAccounts: config.naverAccounts });
        }
      }
    } catch { /* ignore */ }
  };
}

function makeOnNaverProtection() {
  return async ({ detail, source } = {}) => {
    const parent = BrowserWindow.getFocusedWindow() || mainWindow || undefined;
    const src = source ? ` (${source})` : '';
    // 작업은 이미 중지됨 — 팝업은 안내만. 재개하지 않음.
    await dialog.showMessageBox(parent, {
      type: 'warning',
      buttons: ['확인'],
      defaultId: 0,
      cancelId: 0,
      title: '네이버 보호조치',
      message: '보호조치를 해제하세요',
      detail: [
        detail || '네이버에서 보호조치가 감지되어 모든 작업을 중지했습니다.',
        src ? `감지 위치${src}` : '',
        '',
        '1) 브라우저(Chrome)에서 네이버 보호조치·추가인증을 완료하세요.',
        '2) 앱에서 「전체 실행 시작」을 다시 누르면',
        '   서치어드바이저 대시보드로 들어가 작업을 처음부터 진행합니다.',
      ].filter(Boolean).join('\n'),
      noLink: true,
    });
    try {
      for (const win of BrowserWindow.getAllWindows()) {
        if (win.isDestroyed()) continue;
        win.webContents.send('log-line', '⏹ [RUN_STOPPED] 보호조치 — 작업 중지됨. 해제 후 「시작」을 다시 눌러 주세요.');
        win.webContents.send('job-progress', {
          job: 'run',
          phase: 'stopped',
          active: false,
          paused: false,
          stopped: true,
          label: '중지됨',
        });
      }
    } catch { /* ignore */ }
  };
}

function saveConfig(config) {
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf8');
}

function readJsonFile(filePath, fallback) {
  try {
    let text = fs.readFileSync(filePath, 'utf8');
    // PowerShell Set-Content UTF8 등이 붙인 BOM 제거
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function loadResults() {
  const data = readJsonFile(RESULTS_PATH, []);
  const all = Array.isArray(data) ? data : [];
  // 배포결과 = 설정 탭 전용 (kkang 등 제외). 동기 require 없이 인라인 판별
  return all.filter((r) => {
    const s = String(r?.source || '').toLowerCase();
    if (/kkang|dothome|cloudflare|cf-pages|cf_pages|vercel/.test(s)) return false;
    if (/settings|pipeline/.test(s)) return true;
    return !s;
  });
}

function saveResults(results) {
  fs.mkdirSync(path.dirname(RESULTS_PATH), { recursive: true });
  const cleaned = (Array.isArray(results) ? results : []).filter((r) => {
    const s = String(r?.source || '').toLowerCase();
    if (/kkang|dothome|cloudflare|cf-pages|cf_pages|vercel/.test(s)) return false;
    if (/settings|pipeline/.test(s)) return true;
    return !s;
  });
  // BOM 없는 UTF-8로 저장 (Electron JSON.parse 호환)
  fs.writeFileSync(RESULTS_PATH, JSON.stringify(cleaned, null, 2), { encoding: 'utf8' });
}

function loadGeneratedTokens() {
  const data = readJsonFile(GENERATED_TOKENS_PATH, []);
  return Array.isArray(data) ? data : [];
}

function saveGeneratedTokens(tokens) {
  fs.mkdirSync(path.dirname(GENERATED_TOKENS_PATH), { recursive: true });
  fs.writeFileSync(GENERATED_TOKENS_PATH, JSON.stringify(tokens, null, 2), 'utf8');
}

async function loadCreatedSites({ sync = true } = {}) {
  const {
    loadSitesRegistryMeta,
    saveSitesRegistry,
    mergeLegacySources,
    enrichSitesFromLocal,
    isCreatedSitesEntry,
    filterOutDeletedSites,
  } = await import('./lib/sites-registry.js');
  const meta = loadSitesRegistryMeta(CREATED_SITES_PATH);
  const current = filterOutDeletedSites(
    meta.sites.filter(isCreatedSitesEntry),
    meta.deletedKeys,
  );
  if (!sync) {
    return enrichSitesFromLocal(current, { kkangOutputRoot: path.join(OUTPUT_ROOT, 'kkang-sites') });
  }
  const config = loadConfig();
  // kkang 등 구 배포결과 백필용 — 파일 원본에서 settings 제외분만
  const rawResults = readJsonFile(RESULTS_PATH, []);
  const merged = filterOutDeletedSites(
    mergeLegacySources(current, {
      results: Array.isArray(rawResults) ? rawResults : [],
      dothomeAccounts: config.dothome?.accounts || [],
      cloudflareSites: config.cloudflare?.sites || [],
    }).filter(isCreatedSitesEntry),
    meta.deletedKeys,
  );
  const enriched = enrichSitesFromLocal(merged, {
    kkangOutputRoot: path.join(OUTPUT_ROOT, 'kkang-sites'),
  }).filter(isCreatedSitesEntry);
  return saveSitesRegistry(CREATED_SITES_PATH, enriched, { deletedKeys: meta.deletedKeys });
}

async function upsertCreatedSite(entry) {
  const {
    loadSitesRegistryMeta,
    saveSitesRegistry,
    upsertSite,
    isCreatedSitesEntry,
    normalizeSiteEntry,
    forgetDeletedSites,
  } = await import('./lib/sites-registry.js');
  const meta = loadSitesRegistryMeta(CREATED_SITES_PATH);
  const normalized = normalizeSiteEntry(entry);
  if (!normalized || !isCreatedSitesEntry(normalized)) {
    return meta.sites.filter(isCreatedSitesEntry);
  }
  // 새로 생성/갱신된 사이트는 삭제 목록에서 해제 (다시 목록에 표시)
  const deletedKeys = forgetDeletedSites(meta.deletedKeys, [normalized]);
  const sites = upsertSite(
    meta.sites.filter(isCreatedSitesEntry),
    normalized,
  ).filter(isCreatedSitesEntry);
  return saveSitesRegistry(CREATED_SITES_PATH, sites, { deletedKeys });
}

let mainWindow = null;
let appReady = false;

function createWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    return mainWindow;
  }

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    show: true,
    backgroundColor: '#0b0f1a',
    title: 'Landing Auto Deploy',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    console.error('[main] render-process-gone', details);
    // 렌더러 크래시 시 한 번만 복구 (무한 재시작 방지)
    if (details?.reason === 'crashed' || details?.reason === 'oom') {
      try { mainWindow?.webContents?.reload(); } catch { /* ignore */ }
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    } catch (e) {
      console.error('[main] openExternal failed', e);
    }
    return { action: 'deny' };
  });

  return mainWindow;
}

let advisorIndexWindow = null;
let advisorIndexReady = false;
let advisorIndexQueue = [];

function openAdvisorIndexWindow() {
  if (advisorIndexWindow && !advisorIndexWindow.isDestroyed()) {
    advisorIndexWindow.focus();
    return advisorIndexWindow;
  }
  advisorIndexReady = false;
  advisorIndexQueue = [];
  advisorIndexWindow = new BrowserWindow({
    width: 880,
    height: 680,
    title: '색인 확인',
    backgroundColor: '#0b0f1a',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  advisorIndexWindow.on('closed', () => {
    advisorIndexWindow = null;
    advisorIndexReady = false;
    advisorIndexQueue = [];
  });
  advisorIndexWindow.webContents.on('did-finish-load', () => {
    advisorIndexReady = true;
    const pending = advisorIndexQueue.splice(0);
    for (const item of pending) {
      if (!advisorIndexWindow?.isDestroyed()) {
        advisorIndexWindow.webContents.send('advisor-index-data', item);
      }
    }
  });
  advisorIndexWindow.loadFile(path.join(__dirname, 'renderer', 'advisor-index.html'));
  return advisorIndexWindow;
}

function sendAdvisorIndex(payload) {
  const win = advisorIndexWindow;
  if (!win || win.isDestroyed()) return;
  if (!advisorIndexReady) {
    advisorIndexQueue.push(payload);
    return;
  }
  win.webContents.send('advisor-index-data', payload);
}

function focusMainWindow() {
  if (!appReady) return;
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  try {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    // 네이버/Netlify Chrome이 포커스를 가져간 뒤에도 앱을 최상단으로 (업체명 입력 먹통 방지)
    mainWindow.setAlwaysOnTop(true);
    mainWindow.focus();
    mainWindow.moveTop();
    try { mainWindow.webContents?.focus(); } catch { /* ignore */ }
    setTimeout(() => {
      try {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setAlwaysOnTop(false);
          mainWindow.focus();
          mainWindow.webContents?.focus();
        }
      } catch { /* ignore */ }
    }, 200);
  } catch (e) {
    console.error('[main] focusMainWindow failed', e);
  }
}

ipcMain.handle('focus-main-window', async () => {
  focusMainWindow();
  return { ok: true };
});

/** VPN 등 OS 전역 단축키 테스트 전송 */
ipcMain.handle('send-hotkey', async (_event, hotkey = {}) => {
  const key = String(hotkey.key || '').trim().toLowerCase().slice(0, 1);
  if (!key || !/^[a-z0-9]$/i.test(key)) {
    return { ok: false, error: '유효한 키(a-z, 0-9)를 입력하세요.' };
  }
  if (!hotkey.alt && !hotkey.ctrl && !hotkey.shift) {
    return { ok: false, error: 'Alt/Ctrl/Shift 중 하나 이상 필요합니다.' };
  }
  // SendKeys: ^ Ctrl, % Alt, + Shift
  let seq = '';
  if (hotkey.ctrl) seq += '^';
  if (hotkey.alt) seq += '%';
  if (hotkey.shift) seq += '+';
  seq += key;
  const ps = `
Add-Type -AssemblyName System.Windows.Forms
Start-Sleep -Milliseconds 400
[System.Windows.Forms.SendKeys]::SendWait('${seq.replace(/'/g, "''")}')
`;
  try {
    await execFileAsync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], {
      windowsHide: true,
      timeout: 10000,
    });
    return { ok: true, seq };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
});

app.on('second-instance', (_event, _argv) => {
  // 바로가기 재클릭 시 숨겨진/최소화 창을 반드시 앞으로
  const bring = () => {
    try {
      focusMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setAlwaysOnTop(true);
        mainWindow.setAlwaysOnTop(false);
        mainWindow.moveTop();
      }
    } catch (e) {
      console.error('[main] second-instance focus failed', e);
    }
  };
  if (appReady) bring();
  else app.whenReady().then(bring);
});

app.whenReady().then(async () => {
  try {
    const { setCaptchaLearnRoot } = await import('./lib/captcha-learn.js');
    setCaptchaLearnRoot(path.join(OUTPUT_ROOT, 'captcha-learn'));
  } catch { /* ignore */ }
  appReady = true;
  createWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.once('ready-to-show', () => {
      mainWindow.show();
      mainWindow.focus();
    });
  }
  // 배포결과(설정) / 생성사이트(기타 탭) 분리 — 기존 혼재 데이터 정리
  try { saveResults(loadResults()); } catch { /* ignore */ }
  setTimeout(() => { loadCreatedSites({ sync: true }).catch(() => {}); }, 500);
  // 패키지 실행 시 시작 후 자동 업데이트 (신고 앱과 동일: 다이얼로그 → 진행률 창 → 재실행)
  if (app.isPackaged) {
    setTimeout(() => {
      import('./lib/app-updater.js')
        .then(({ runStartupUpdateCheck }) => runStartupUpdateCheck(mainWindow))
        .catch((e) => console.error('[updater] load failed', e));
    }, 2800);
  }
  // 네이버 세션: 프로필 경로만 준비 (자동 로그인 안 함 — 우측 상단 버튼으로 시작)
  setTimeout(() => { initNaverSessionListeners().catch(() => {}); }, 800);
  setTimeout(() => { initDothomeMailSessionListeners().catch(() => {}); }, 900);
});

function broadcastNaverSession(data) {
  try {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('naver-session-update', data);
    }
  } catch { /* ignore */ }
}

function broadcastDothomeMailSession(data) {
  try {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('dothome-mail-session-update', data);
    }
  } catch { /* ignore */ }
}

async function initNaverSessionListeners() {
  const {
    onNaverSessionStatus,
    getNaverSessionStatus,
    setNaverSessionProfileDir,
    setDefaultOnSiteCount,
    setDefaultOnMassCreatedId,
    setDefaultOnSiteLimit,
    setDefaultOnEmailUnlockUnavailable,
    setDefaultOnNaverPasswordChanged,
    setKnownNaverSiteCount,
    closeOrphanNaverChromeOnStartup,
  } = await import('./lib/naver-session.js');
  const profileDir = path.join(app.getPath('userData'), 'edge-naver-session');
  setNaverSessionProfileDir(profileDir);
  setDefaultOnSiteCount(makeOnSiteCount());
  setDefaultOnMassCreatedId(makeOnMassCreatedId());
  setDefaultOnSiteLimit(makeOnNaverSiteLimit());
  setDefaultOnEmailUnlockUnavailable(makeOnEmailUnlockUnavailable());
  setDefaultOnNaverPasswordChanged(makeOnNaverPasswordChanged());
  const { setOnNetlifyRateLimit } = await import('./lib/deploy.js');
  setOnNetlifyRateLimit(async ({ message, detail } = {}) => {
    const parent = BrowserWindow.getFocusedWindow() || mainWindow || undefined;
    await dialog.showMessageBox(parent, {
      type: 'warning',
      buttons: ['확인'],
      defaultId: 0,
      cancelId: 0,
      title: 'Netlify API 한도',
      message: message || 'Netlify API 한도에 걸렸습니다.',
      detail: detail || '사이트 생성·배포 호출이 잠시 막혔습니다.\n재시도하지 않고 작업을 멈췄습니다.\n몇 분 뒤에 다시 시작하세요.',
      noLink: true,
    });
  });
  try {
    const {
      setNaverProtectionAlertHandler,
      setNaverProtectionUiNotify,
    } = await import('./lib/naver-protection-guard.js');
    setNaverProtectionAlertHandler(makeOnNaverProtection());
    setNaverProtectionUiNotify((payload) => {
      // 게이지에는 보호조치 상태를 넣지 않음 — 로그 + 중지 상태만 전달 (팝업은 alertHandler)
      try {
        for (const win of BrowserWindow.getAllWindows()) {
          if (win.isDestroyed()) continue;
          win.webContents.send(
            'log-line',
            `⏹ [RUN_STOPPED] 네이버 보호조치${payload?.source ? ` (${payload.source})` : ''} — 작업 중지. 해제 후 「시작」을 다시 눌러 주세요.`,
          );
          win.webContents.send('job-progress', {
            job: 'run',
            phase: 'stopped',
            active: false,
            paused: false,
            stopped: true,
            // label은 게이지에 보호조치 문구를 올리지 않도록 짧게
            label: '중지됨',
          });
        }
      } catch { /* ignore */ }
    });
  } catch (e) {
    console.warn('[naver-protection] init failed', e?.message || e);
  }
  try {
    const cfg = loadConfig();
    for (const a of (cfg.naverAccounts || [])) {
      if (a?.id && a.siteCount != null) setKnownNaverSiteCount(a.id, a.siteCount);
    }
  } catch { /* ignore */ }
  // 이전 실행에서 남은 네이버 로그인 Chrome이 있으면 닫음 (시작 시 창이 뜨지 않게)
  try {
    await closeOrphanNaverChromeOnStartup();
  } catch { /* ignore */ }
  onNaverSessionStatus((snap) => broadcastNaverSession(snap));
  broadcastNaverSession(getNaverSessionStatus());
}

async function initDothomeMailSessionListeners() {
  const {
    onDothomeMailSessionStatus,
    getDothomeMailSessionStatus,
    setDothomeMailProfileDir,
  } = await import('./lib/dothome-kakao-mail-session.js');
  setDothomeMailProfileDir(path.join(app.getPath('userData'), 'chrome-dothome-mail'));
  onDothomeMailSessionStatus((snap) => broadcastDothomeMailSession(snap));
  broadcastDothomeMailSession(getDothomeMailSessionStatus());
}

ipcMain.handle('get-app-version', () => app.getVersion());

ipcMain.handle('captcha-learn-stats', async () => {
  const { getCaptchaLearnStats, listRecentCaptchaFailures, setCaptchaLearnRoot } = await import('./lib/captcha-learn.js');
  setCaptchaLearnRoot(path.join(OUTPUT_ROOT, 'captcha-learn'));
  return {
    ok: true,
    stats: getCaptchaLearnStats(),
    recent: listRecentCaptchaFailures(40),
  };
});

ipcMain.handle('captcha-learn-train', async (event) => {
  const { trainCaptchaModel, getCaptchaLearnStats, setCaptchaLearnRoot } = await import('./lib/captcha-learn.js');
  setCaptchaLearnRoot(path.join(OUTPUT_ROOT, 'captcha-learn'));
  const sendLog = (line) => {
    try { event.sender.send('captcha-learn-log', line); } catch { /* ignore */ }
  };
  const result = trainCaptchaModel({ onLog: sendLog });
  return { ...result, stats: getCaptchaLearnStats() };
});

ipcMain.handle('clipboard-write', (_event, text) => {
  const value = text == null ? '' : String(text);
  clipboard.writeText(value);
  return { ok: true, length: value.length };
});

ipcMain.handle('naver-session-status', async () => {
  const { getNaverSessionStatus } = await import('./lib/naver-session.js');
  // 시작 시 Chrome 재연결/포커스 금지 — 「네이버 로그인」 클릭 시에만 창 실행
  return getNaverSessionStatus();
});

ipcMain.handle('sync-naver-accounts-sheet', async (_event, options = {}) => {
  try {
    return await syncNaverAccountsFromSheet(options.programId);
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
});

ipcMain.handle('advisor-index-audit', async (event) => {
  const { getNaverSessionStatus, getNaverSessionPage } = await import('./lib/naver-session.js');
  const st = getNaverSessionStatus();
  if (st?.status !== 'ready' || !st?.accountId) {
    return { ok: false, error: '로그인된 네이버 계정이 없습니다. 네이버 로그인 후 다시 누르세요.' };
  }
  openAdvisorIndexWindow();
  const sendLog = (line) => {
    try { event.sender.send('log-line', `[색인] ${line}`); } catch { /* ignore */ }
  };
  try {
    const page = await getNaverSessionPage();
    if (!page) return { ok: false, error: '서치어드바이저 창이 없습니다. 네이버 로그인 후 다시 누르세요.' };
    sendAdvisorIndex({
      accountId: st.accountId,
      message: '서치어드바이저 사이트 목록을 읽는 중…',
      rows: [],
    });
    const { listAdvisorBoardSites } = await import('./lib/advisor-index-audit.js');
    const { checkNaverIndex } = await import('./lib/naver-index-check.js');
    const urls = await listAdvisorBoardSites(page, { onLog: sendLog });
    if (!urls.length) {
      sendAdvisorIndex({ accountId: st.accountId, message: '등록된 사이트가 없습니다.', rows: [] });
      return { ok: true, count: 0 };
    }
    const rows = [];
    for (let i = 0; i < urls.length; i += 1) {
      sendAdvisorIndex({
        accountId: st.accountId,
        message: `site: 확인 ${i + 1}/${urls.length}`,
        rows: [...rows, { url: urls[i], query: `site:${urls[i]}`, message: '확인 중' }],
      });
      const result = await checkNaverIndex(urls[i]);
      rows.push({
        url: urls[i],
        indexed: result.indexed,
        message: result.message || '',
        query: result.query || `site:${urls[i]}`,
      });
      const mark = result.indexed === true ? '색인됨' : (result.indexed === false ? '색인 안 됨' : (result.message || '확인 실패'));
      sendLog(`${urls[i]} · ${mark}`);
      if (i < urls.length - 1) await new Promise((r) => setTimeout(r, 1200));
    }
    const bad = rows.filter((r) => r.indexed === false).length;
    sendAdvisorIndex({
      accountId: st.accountId,
      message: `${rows.length}개 확인 · 색인 안 됨 ${bad}개`,
      rows,
    });
    return { ok: true, count: rows.length, unindexed: bad };
  } catch (e) {
    sendAdvisorIndex({ accountId: st.accountId, message: e.message || String(e), rows: [] });
    return { ok: false, error: e.message || String(e) };
  }
});

ipcMain.handle('advisor-delete-unindexed', async (event, payload = {}) => {
  const urls = Array.isArray(payload.urls) ? payload.urls : [];
  if (!urls.length) return { ok: false, error: '삭제할 주소가 없습니다.' };
  const { getNaverSessionPage } = await import('./lib/naver-session.js');
  const page = await getNaverSessionPage();
  if (!page) return { ok: false, error: '서치어드바이저 창이 없습니다. 네이버 로그인 후 다시 누르세요.' };
  const logMain = (line) => {
    try { event.sender.send('log-line', `[색인] ${line}`); } catch { /* ignore */ }
    try {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('log-line', `[색인] ${line}`);
    } catch { /* ignore */ }
  };
  try {
    const { deleteAdvisorSites } = await import('./lib/advisor-index-audit.js');
    logMain(`색인 안 된 ${urls.length}개 삭제 시작`);
    const removed = await deleteAdvisorSites(page, urls, { onLog: logMain });
    logMain(`삭제 처리 ${removed.length}개`);
    return { ok: true, removed };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
});

ipcMain.handle('naver-session-start', async (event, options = {}) => {
  let synced = null;
  try {
    synced = await syncNaverAccountsFromSheet(options.programId);
    if (!synced?.ok) {
      return { ok: false, error: synced?.error || '이 컴퓨터 이름의 네이버 계정이 없습니다.' };
    }
  } catch (e) {
    return { ok: false, error: `시트를 읽지 못했습니다. ${e.message || e}` };
  }
  const config = loadConfig();
  const preferredId = String(options.naverAccountId || '').trim();
  const resetSiteCount = !!options.resetSiteCount;
  const { ensureNaverSession, getNaverSessionStatus, onNaverSessionStatus, setNaverSessionProfileDir, pickStartNaverAccount, setKnownNaverSiteCount } = await import('./lib/naver-session.js');
  for (const a of (config.naverAccounts || [])) {
    if (resetSiteCount && preferredId && String(a?.id || '').trim() === preferredId) continue;
    if (a?.id && a.siteCount != null) setKnownNaverSiteCount(a.id, a.siteCount);
  }
  let acct = null;
  if (resetSiteCount) {
    const target = (config.naverAccounts || []).find((a) => String(a?.id || '').trim() === preferredId && a?.pw)
      || (config.naverAccounts || []).find((a) => a?.id && a?.pw);
    if (!target?.id || !target?.pw) {
      return { ok: false, error: '개수를 초기화할 네이버 계정이 없습니다. 설정 탭에 아이디와 비밀번호를 등록하세요.' };
    }
    clearNaverSiteCount(target.id);
    setKnownNaverSiteCount(target.id, null);
    acct = { id: String(target.id).trim(), pw: String(target.pw).trim(), siteCount: null };
  } else {
    const preferred = preferredId
      ? (config.naverAccounts || []).find((a) => a.id === preferredId)
      : null;
    acct = pickStartNaverAccount(config.naverAccounts || [], preferred)
      || (preferred?.id && preferred?.pw ? preferred : null);
  }
  const full = (config.naverAccounts || []).find(
    (a) => String(a?.id || '').trim().toLowerCase() === String(acct?.id || '').trim().toLowerCase(),
  );
  if (full && acct) {
    acct = { ...full, ...acct, pw: String(full.pw || acct.pw || '').trim() };
  }
  const passwordChanged = (synced?.passwordChangedIds || []).some(
    (id) => String(id || '').trim().toLowerCase() === String(acct?.id || '').trim().toLowerCase(),
  );
  if (acct?.id && acct?.pw && (passwordChanged || options.preferSheetPassword)) {
    const rowNo = acct.sheetRow ? `시트 ${acct.sheetRow}행 ` : '';
    try {
      event.sender.send('log-line', `[네이버] ${rowNo}비밀번호로 로그인 · ${acct.id} · ${String(acct.pw).length}자`);
    } catch { /* ignore */ }
  }
  if (!acct?.id || !acct?.pw) {
    return {
      ok: false,
      error: '설정에 사용 가능한 네이버 계정이 없습니다. (95개 이상인 계정은 자동 건너뜁니다)',
    };
  }
  onNaverSessionStatus((snap) => broadcastNaverSession(snap));
  const profileDir = path.join(app.getPath('userData'), 'edge-naver-session');
  setNaverSessionProfileDir(profileDir);
  try {
    await ensureNaverSession({
      naverAccount: acct,
      naverAccounts: resetSiteCount
        ? (config.naverAccounts || []).map((a) => (
          String(a?.id || '').trim() === acct.id ? { ...a, siteCount: null, siteCountAt: '' } : a
        ))
        : (config.naverAccounts || []),
      openaiApiKey: config.openaiApiKey || '',
      yesCaptchaClientKey: config.yesCaptchaClientKey || '',
      headless: false,
      forceRelogin: !!options.forceRelogin || resetSiteCount || passwordChanged || !!options.preferSheetPassword,
      preferSheetPassword: !!options.preferSheetPassword,
      lockNaverAccount: resetSiteCount,
      recountAfterReset: resetSiteCount,
      forceNewSession: true,
      userDataDir: profileDir,
      outputFolder: path.join(OUTPUT_ROOT, 'naver-session'),
      onLog: (msg) => event.sender.send('log-line', `[네이버세션] ${msg}`),
      onSiteCount: makeOnSiteCount(),
    });
    return {
      ok: true,
      ...getNaverSessionStatus(),
      activeAccount: {
        id: acct.id,
        pw: acct.pw,
        name: acct.name || '',
        kakaoId: acct.kakaoId || '',
      },
    };
  } catch (e) {
    return { ok: false, error: e.message, code: e.code || '', ...getNaverSessionStatus() };
  }
});

ipcMain.handle('naver-session-refresh-sites', async (event) => {
  const {
    countAdvisorRegisteredSites,
    getNaverSessionStatus,
    getNaverSessionPage,
    ensureNaverSession,
    NAVER_SITE_SOFT_LIMIT,
  } = await import('./lib/naver-session.js');
  const send = (msg) => {
    try { event.sender.send('log-line', `[네이버] ${msg}`); } catch { /* ignore */ }
  };
  try {
    let p = await getNaverSessionPage();
    if (!p) {
      // 세션 핸들이 끊겼으면 설정 계정으로 재연결 시도
      const config = loadConfig();
      const { pickStartNaverAccount } = await import('./lib/naver-session.js');
      const acct = pickStartNaverAccount(config.naverAccounts || [], null)
        || (config.naverAccounts || []).find((a) => a?.id && a?.pw);
      if (!acct) {
        return {
          ok: false,
          error: '네이버 로그인이 필요합니다. 먼저 「네이버 로그인」을 완료하세요.',
          ...getNaverSessionStatus(),
        };
      }
      send('세션 재연결 중…');
      await ensureNaverSession({
        naverAccount: acct,
        naverAccounts: config.naverAccounts || [],
        openaiApiKey: config.openaiApiKey || '',
        headless: false,
        outputFolder: path.join(OUTPUT_ROOT, 'naver-session'),
        onLog: (msg) => send(msg),
        onSiteCount: makeOnSiteCount(),
      });
      p = await getNaverSessionPage();
    }
    if (!p) {
      return {
        ok: false,
        error: '네이버 창에 연결하지 못했습니다. 「네이버 재로그인」후 다시 시도하세요.',
        ...getNaverSessionStatus(),
      };
    }
    send('등록 사이트 수 새로고침…');
    const n = await countAdvisorRegisteredSites(p, { forceReload: true });
    const snap = getNaverSessionStatus();
    if (snap.accountId && n != null) persistNaverSiteCount(snap.accountId, n);
    if (n != null && n >= NAVER_SITE_SOFT_LIMIT) {
      send(`등록 ${n}개 ≥ ${NAVER_SITE_SOFT_LIMIT} — 다음 생성부터 다음 네이버 아이디로 전환됩니다.`);
    } else {
      send(`등록 사이트 ${n ?? '?'}개`);
    }
    return { ok: true, ...snap, siteCount: n };
  } catch (e) {
    return { ok: false, error: e.message || '조회 실패', ...getNaverSessionStatus() };
  }
});

app.on('before-quit', () => {
  import('./lib/naver-session.js').then(({ closeNaverSession }) => closeNaverSession()).catch(() => {});
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (!appReady) return;
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// IPC handlers
ipcMain.handle('load-config', () => loadConfig());
ipcMain.handle('open-external', async (_, url) => {
  const u = String(url || '').trim();
  if (!/^https?:\/\//i.test(u)) return { ok: false, error: 'invalid url' };
  try {
    await shell.openExternal(u);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});
ipcMain.handle('save-config', async (_, config) => {
  saveConfig(config);
  // 저장 시 계정별 siteCount·비번을 세션 헬퍼에 동기화
  try {
    const { setKnownNaverSiteCount, setNaverAccountPasswordOverride } = await import('./lib/naver-session.js');
    for (const a of (config?.naverAccounts || [])) {
      if (a?.id && a.siteCount != null) setKnownNaverSiteCount(a.id, a.siteCount);
      if (a?.id && a?.pw) setNaverAccountPasswordOverride(a.id, a.pw);
    }
  } catch { /* ignore */ }
  return true;
});
/** 설정 UI에서 비번 변경 즉시 반영 (저장 전에도 로그인에 사용) */
ipcMain.handle('naver-account-credentials', async (_, payload = {}) => {
  const id = String(payload.id || '').trim();
  const pw = String(payload.pw ?? '');
  if (!id) return { ok: false, error: 'id 필요' };
  try {
    const { setNaverAccountPasswordOverride } = await import('./lib/naver-session.js');
    setNaverAccountPasswordOverride(id, pw);
  } catch (e) {
    return { ok: false, error: e.message };
  }
  // config에도 즉시 반영
  const config = loadConfig();
  let hit = false;
  config.naverAccounts = (config.naverAccounts || []).map((a) => {
    if (String(a?.id || '').trim() !== id) return a;
    hit = true;
    return { ...a, pw };
  });
  if (hit) saveConfig(config);
  return { ok: true };
});
ipcMain.handle('load-results', () => loadResults());
ipcMain.handle('save-results', (_, results) => { saveResults(results); return true; });

/** 배포 결과: 로그인된 아이디로 자동 캡챠 후 수집 주기부터 진행 */
ipcMain.handle('auto-captcha-collect', async (event, options = {}) => {
  const config = loadConfig();
  const sendLog = (line) => {
    try { event.sender.send('log-line', line); } catch { /* ignore */ }
  };
  const url = String(options.siteUrl || options.url || '').trim();
  if (!url) return { ok: false, error: '사이트 URL이 없습니다.' };
  const wantId = String(options.naverAccountId || '').trim();
  const accounts = Array.isArray(config.naverAccounts) ? config.naverAccounts : [];
  const naverAccount = wantId
    ? (accounts.find((a) => String(a?.id || '').trim() === wantId && a?.pw) || null)
    : null;
  try {
    const { runAutoCaptchaAndCollect } = await import('./lib/manual-captcha.js');
    const out = await runAutoCaptchaAndCollect({
      siteUrl: url,
      siteDir: options.siteDir || options.folder || '',
      siteSlug: options.siteSlug || '',
      naverAccountId: wantId,
      naverAccount,
      openaiApiKey: config.openaiApiKey || '',
      yesCaptchaClientKey: config.yesCaptchaClientKey || '',
      outputRoot: OUTPUT_ROOT,
      sendLog,
      verifyMethod: options.verifyMethod || 'meta',
    });
    let createdSites = null;
    try {
      const { loadSitesRegistry } = await import('./lib/sites-registry.js');
      const sites = loadSitesRegistry(CREATED_SITES_PATH);
      const key = url.replace(/\/$/, '').toLowerCase();
      const createdId = String(options.createdSiteId || '').trim();
      const site = (createdId && sites.find((s) => s.id === createdId))
        || sites.find((s) => String(s?.url || '').replace(/\/$/, '').toLowerCase() === key);
      if (site) {
        createdSites = await upsertCreatedSite({
          ...site,
          url: site.url || url,
          status: out?.ok ? 'deployed' : site.status,
          detail: {
            ...(site.detail || {}),
            siteDir: out?.siteDir || options.siteDir || site.detail?.siteDir || site.detail?.output || '',
            naverAuto: !!out?.ok,
            naverStatus: out?.ok ? 'success' : (out?.status || 'captcha'),
            naverError: out?.ok ? '' : (out?.message || out?.error || '자동 캡챠 실패'),
            popupMessage: out?.ok ? '' : (out?.popupMessage || site.detail?.popupMessage || ''),
            naverAccountId: naverAccount?.id || site.detail?.naverAccountId || wantId,
            pageUrlCount: out?.pageUrlCount ?? site.detail?.pageUrlCount ?? 0,
            autoCaptchaAt: new Date().toISOString(),
          },
        });
        if (site.provider === 'dothome' && out?.ok) {
          const ftpId = String(options.ftpId || site.detail?.ftpId || site.name || '').trim();
          if (ftpId) {
            const cfg = loadConfig();
            patchDothomeAccount(cfg, ftpId, {
              url: site.url || url,
              deployedAt: new Date().toISOString(),
              siteDir: out?.siteDir || options.siteDir || site.detail?.siteDir || '',
              naverStatus: 'success',
              naverError: '',
              naverAccountId: naverAccount?.id || site.detail?.naverAccountId || wantId,
            });
          }
        }
      }
    } catch { /* ignore */ }
    return { ...out, createdSites };
  } catch (e) {
    sendLog(`[ERROR] 자동 캡챠: ${e.message}`);
    return { ok: false, error: e.message || String(e), status: 'captcha' };
  }
});

/** 배포결과·생성사이트 「수동캡챠」: 공유 네이버 창에서 캡챠 대기 → 수집 자동 진행 */
ipcMain.handle('manual-captcha-collect', async (event, options = {}) => {
  const config = loadConfig();
  const sendLog = (line) => {
    try { event.sender.send('log-line', line); } catch { /* ignore */ }
  };
  const url = String(options.siteUrl || options.url || '').trim();
  if (!url) return { ok: false, error: '사이트 URL이 없습니다.' };

  const accounts = Array.isArray(config.naverAccounts) ? config.naverAccounts : [];
  let naverAccount = null;
  const prefer = String(options.naverAccountId || '').trim();
  if (prefer) naverAccount = accounts.find((a) => a?.id === prefer && a?.pw) || null;
  if (!naverAccount) naverAccount = accounts.find((a) => a?.id && a?.pw) || null;

  try {
    const { runManualCaptchaAndCollect } = await import('./lib/manual-captcha.js');
    const ensureMetaLive = async ({ siteUrl, content, siteDir, metaTag, siteSlug }) => {
      try {
        const dir = String(siteDir || '').trim();
        if (!dir || !fs.existsSync(path.join(dir, 'index.html'))) {
          return { ok: false, error: '로컬 index.html 폴더 없음' };
        }
        const tag = metaTag || (content
          ? `<meta name="naver-site-verification" content="${content}" />`
          : '');
        if (!tag) return { ok: false, error: '메타 태그 없음' };

        const { injectMetaAllHtml } = await import('./lib/naver-register.js');
        sendLog('   메타 → 전체 HTML head 삽입…');
        injectMetaAllHtml(dir, tag);

        const host = (() => {
          try { return new URL(siteUrl).hostname || ''; } catch { return ''; }
        })();
        const isDothome = /\.dothome\.co\.kr$/i.test(host)
          || String(options.provider || '').toLowerCase() === 'dothome';
        const isCloudflare = /\.pages\.dev$/i.test(host)
          || String(options.provider || '').toLowerCase() === 'cloudflare';

        if (isDothome) {
          const ftpId = String(options.ftpId || siteSlug || host.replace(/\.dothome\.co\.kr$/i, '') || '').trim();
          const accounts = Array.isArray(config.dothome?.accounts) ? config.dothome.accounts : [];
          const acc = accounts.find((a) => a?.ftpId === ftpId) || null;
          const ftpPw = acc?.ftpPw || acc?.pw || acc?.dbPw || '';
          if (!ftpId || !ftpPw) {
            return { ok: false, error: '닷홈 FTP 계정/비밀번호를 찾을 수 없습니다.' };
          }
          const { uploadSiteViaFtp } = await import('./lib/dothome-deploy.js');
          sendLog(`   닷홈 FTP 재업로드 중… (${ftpId})`);
          await uploadSiteViaFtp({
            siteDir: dir,
            ftpHost: config.dothome?.ftpHost || '',
            ftpUser: ftpId,
            ftpPassword: ftpPw,
            sendLog,
          });
          return { ok: true, url: siteUrl };
        }

        if (isCloudflare) {
          const accountId = String(
            options.accountId
            || config.cloudflare?.accountId
            || '',
          ).trim();
          const apiToken = String(
            options.apiToken
            || config.cloudflare?.apiToken
            || '',
          ).trim();
          if (!accountId || !apiToken) {
            return { ok: false, error: 'Cloudflare Account ID / API Token이 없습니다. CF 탭에서 확인하세요.' };
          }
          let projectName = String(
            options.projectName
            || siteSlug
            || options.siteSlug
            || '',
          ).trim();
          if (!projectName) {
            try {
              projectName = new URL(siteUrl).hostname.replace(/\.pages\.dev$/i, '');
            } catch { /* ignore */ }
          }
          if (!projectName) {
            return { ok: false, error: 'Cloudflare Pages 프로젝트명을 알 수 없습니다.' };
          }
          const { deployPagesDirectory, sanitizePagesSlug } = await import('./lib/cloudflare-pages.js');
          const slug = sanitizePagesSlug(projectName) || projectName;
          sendLog(`   Cloudflare Pages 재업로드 중… (${slug})`);
          const deployInfo = await deployPagesDirectory({
            accountId,
            apiToken,
            projectName: slug,
            siteDir: dir,
            sendLog,
          });
          return { ok: true, url: deployInfo?.url || siteUrl };
        }

        const tokens = Array.isArray(config.netlifyTokens) ? config.netlifyTokens : [];
        const token = tokens
          .map((t) => (typeof t === 'string' ? t : (t?.token || '')))
          .map((t) => String(t || '').trim())
          .find(Boolean)
          || String(config.kkangNetlifyToken || '').trim();
        if (!token) return { ok: false, error: 'Netlify 토큰 없음 (설정 탭)' };

        let slug = String(siteSlug || options.siteSlug || '').trim();
        if (!slug) {
          try { slug = new URL(siteUrl).hostname.replace(/\.netlify\.app$/i, ''); } catch { /* ignore */ }
        }
        if (!slug) slug = 'site';

        const { deploySite } = await import('./lib/deploy.js');
        sendLog('   Netlify 재배포 중…');
        const deployInfo = await deploySite({
          netlifyToken: token,
          siteName: slug,
          dir,
          serviceName: slug,
        });
        return { ok: true, url: deployInfo?.url || siteUrl };
      } catch (e) {
        return { ok: false, error: e.message || String(e) };
      }
    };

    const persistManualCaptchaStatus = async ({ status, message, popupMessage } = {}) => {
      const key = url.replace(/\/$/, '').toLowerCase();
      const errText = String(popupMessage || message || '').trim();
      // 메타미검출도 수동캡챠 버튼은 유지 (captcha) — 오류 문구에 팝업 내용 기록
      const rowStatus = (status === 'meta_missing' || status === 'captcha') ? 'captcha' : (status || 'captcha');
      try {
        const results = loadResults();
        const idx = results.findIndex((r) => String(r?.url || '').replace(/\/$/, '').toLowerCase() === key);
        if (idx >= 0) {
          results[idx] = {
            ...results[idx],
            status: rowStatus,
            error: errText || results[idx].error,
            popupMessage: popupMessage || results[idx].popupMessage || '',
            naverStatus: status || results[idx].naverStatus || '',
            manualCaptchaAt: new Date().toISOString(),
          };
          saveResults(results);
          event.sender.send('results-updated', results);
        }
      } catch { /* ignore */ }
      try {
        const { loadSitesRegistry } = await import('./lib/sites-registry.js');
        const sites = loadSitesRegistry(CREATED_SITES_PATH);
        const createdId = String(options.createdSiteId || '').trim();
        const site = (createdId && sites.find((s) => s.id === createdId))
          || sites.find((s) => String(s?.url || '').replace(/\/$/, '').toLowerCase() === key)
          || sites.find((s) => s.provider === 'netlify' && s.name === String(options.siteSlug || '').trim());
        if (site) {
          const createdSites = await upsertCreatedSite({
            ...site,
            url: site.url || url,
            status: 'deployed',
            detail: {
              ...(site.detail || {}),
              naverAuto: false,
              naverStatus: status || 'meta_missing',
              naverError: errText,
              popupMessage: popupMessage || '',
              manualCaptchaAt: new Date().toISOString(),
            },
          });
          event.sender.send('sites-updated', { createdSites });
        }
      } catch { /* ignore */ }
    };

    const out = await runManualCaptchaAndCollect({
      siteUrl: url,
      siteDir: options.siteDir || options.folder || '',
      siteSlug: options.siteSlug || '',
      naverAccount,
      naverAccounts: accounts,
      openaiApiKey: config.openaiApiKey || '',
      yesCaptchaClientKey: config.yesCaptchaClientKey || '',
      outputRoot: OUTPUT_ROOT,
      sendLog,
      waitTimeoutMs: Number(options.waitTimeoutMs) || 10 * 60 * 1000,
      ensureMetaLive,
      onRecordStatus: persistManualCaptchaStatus,
      verifyMethod: options.verifyMethod || 'meta',
    });

    // results.json 갱신 + 성공 시 ZIP → 「성공」폴더 이동
    let movedZip = null;
    try {
      const results = loadResults();
      const key = url.replace(/\/$/, '').toLowerCase();
      const idx = results.findIndex((r) => String(r?.url || '').replace(/\/$/, '').toLowerCase() === key);
      if (idx >= 0) {
        if (out?.ok) {
          const prev = results[idx];
          results[idx] = {
            ...prev,
            status: 'success',
            error: undefined,
            popupMessage: undefined,
            registeredAt: new Date().toISOString(),
            pageUrlCount: out.pageUrlCount ?? prev.pageUrlCount,
            siteDir: out.siteDir || prev.siteDir,
          };

          let sourcePath = String(options.sourcePath || prev.sourcePath || '').trim();
          let sourceType = String(options.sourceType || prev.sourceType || '')
            .toLowerCase() || (/\.zip$/i.test(sourcePath) ? 'zip' : '');
          // 결과 행에 ZIP 경로가 없으면 생성사이트 detail에서 보완
          if (!sourcePath) {
            try {
              const { loadSitesRegistry } = await import('./lib/sites-registry.js');
              const sites = loadSitesRegistry(CREATED_SITES_PATH);
              const match = sites.find((s) => String(s?.url || '').replace(/\/$/, '').toLowerCase() === key)
                || sites.find((s) => s.provider === 'netlify' && s.name === String(prev.siteSlug || options.siteSlug || '').trim());
              const sp = String(match?.detail?.sourcePath || '').trim();
              if (sp) {
                sourcePath = sp;
                sourceType = String(match?.detail?.sourceType || '').toLowerCase()
                  || (/\.zip$/i.test(sp) ? 'zip' : sourceType);
              }
            } catch { /* ignore */ }
          }
          if (sourceType === 'zip' && sourcePath) {
            try {
              const { moveZipToSuccessFolder } = await import('./lib/source-utils.js');
              const mv = moveZipToSuccessFolder(sourcePath);
              if (mv?.ok && !mv.skipped) {
                movedZip = { from: mv.from, to: mv.path };
                results[idx].sourcePath = mv.path;
                results[idx].sourceType = 'zip';
                sendLog(`📦 성공 ZIP 이동: ${path.basename(sourcePath)} → 성공\\${path.basename(mv.path)}`);
              } else if (mv?.ok && mv.skipped) {
                movedZip = { from: mv.from, to: mv.path, skipped: true };
                sendLog(`📦 이미 성공 폴더에 있음: ${path.basename(sourcePath)}`);
              } else if (mv?.error) {
                sendLog(`⚠ 성공 ZIP 이동 실패(원본 유지): ${mv.error}`);
              }
            } catch (e) {
              sendLog(`⚠ 성공 ZIP 이동 예외: ${e.message}`);
            }
          }
        } else {
          const popup = out?.popupMessage || '';
          const errText = popup || out?.message || out?.error || results[idx].error;
          results[idx] = {
            ...results[idx],
            status: 'captcha',
            error: errText,
            popupMessage: popup || results[idx].popupMessage || '',
            naverStatus: out?.status || results[idx].naverStatus || 'captcha',
          };
        }
        saveResults(results);
        event.sender.send('results-updated', results);
      } else if (out?.ok) {
        // 결과 행이 없어도 options에 ZIP 경로가 있으면 이동
        const sourcePath = String(options.sourcePath || '').trim();
        const sourceType = String(options.sourceType || '')
          .toLowerCase() || (/\.zip$/i.test(sourcePath) ? 'zip' : '');
        if (sourceType === 'zip' && sourcePath) {
          try {
            const { moveZipToSuccessFolder } = await import('./lib/source-utils.js');
            const mv = moveZipToSuccessFolder(sourcePath);
            if (mv?.ok && !mv.skipped) {
              movedZip = { from: mv.from, to: mv.path };
              sendLog(`📦 성공 ZIP 이동: ${path.basename(sourcePath)} → 성공\\${path.basename(mv.path)}`);
            }
          } catch { /* ignore */ }
        }
      }
    } catch { /* ignore */ }

    // 생성 사이트 목록 갱신 (생성사이트 탭·배포결과 공통)
    let createdSites = null;
    try {
      const { loadSitesRegistry } = await import('./lib/sites-registry.js');
      const sites = loadSitesRegistry(CREATED_SITES_PATH);
      const key = url.replace(/\/$/, '').toLowerCase();
      const createdId = String(options.createdSiteId || '').trim();
      const site = (createdId && sites.find((s) => s.id === createdId))
        || sites.find((s) => String(s?.url || '').replace(/\/$/, '').toLowerCase() === key)
        || sites.find((s) => s.provider === 'netlify' && s.name === String(options.siteSlug || '').trim());
      if (site) {
        createdSites = await upsertCreatedSite({
          ...site,
          url: site.url || url,
          status: 'deployed',
          detail: {
            ...(site.detail || {}),
            output: out?.siteDir || options.siteDir || site.detail?.output || '',
            siteDir: out?.siteDir || options.siteDir || site.detail?.siteDir || site.detail?.output || '',
            naverAuto: !!out?.ok,
            naverStatus: out?.ok ? 'success' : (out?.status || 'captcha'),
            naverError: out?.ok ? '' : (out?.popupMessage || out?.message || out?.error || '수동캡챠 미완료'),
            popupMessage: out?.ok ? '' : (out?.popupMessage || site.detail?.popupMessage || ''),
            naverAccountId: naverAccount?.id || site.detail?.naverAccountId || '',
            pageUrlCount: out?.pageUrlCount ?? site.detail?.pageUrlCount ?? 0,
            sourcePath: movedZip?.to || site.detail?.sourcePath || options.sourcePath || '',
            sourceType: options.sourceType || site.detail?.sourceType || '',
            manualCaptchaAt: new Date().toISOString(),
            ...(out?.ok ? { deployedAt: site.detail?.deployedAt || new Date().toISOString() } : {}),
          },
        });
        // 닷홈 계정 상태도 동기화 (수동캡챠 성공 → 배포 완료)
        if (site.provider === 'dothome' && out?.ok) {
          const ftpId = String(options.ftpId || site.detail?.ftpId || site.name || '').trim();
          if (ftpId) {
            const cfg = loadConfig();
            patchDothomeAccount(cfg, ftpId, {
              url: site.url || url,
              deployedAt: new Date().toISOString(),
              siteDir: out?.siteDir || options.siteDir || site.detail?.siteDir || '',
              naverStatus: 'success',
              naverError: '',
              naverAccountId: naverAccount?.id || site.detail?.naverAccountId || '',
              sourcePath: movedZip?.to || site.detail?.sourcePath || options.sourcePath || '',
              sourceType: options.sourceType || site.detail?.sourceType || '',
            });
          }
        }
      }
    } catch { /* ignore */ }

    return { ...out, createdSites, movedZip };
  } catch (e) {
    sendLog(`[ERROR] 수동캡챠: ${e.message}`);
    return { ok: false, error: e.message };
  }
});
ipcMain.handle('load-created-sites', async (_, options = {}) => loadCreatedSites(options || {}));
ipcMain.handle('save-created-sites', async (_, sites) => {
  const {
    loadSitesRegistryMeta,
    saveSitesRegistry,
    rememberDeletedSites,
    isCreatedSitesEntry,
  } = await import('./lib/sites-registry.js');
  const meta = loadSitesRegistryMeta(CREATED_SITES_PATH);
  const next = Array.isArray(sites) ? sites : [];
  // 전체 비우기(목록 초기화) 시 기존 항목을 삭제 목록에 남겨 sync로 되살아나지 않게 함
  const deletedKeys = next.length === 0
    ? rememberDeletedSites(meta.deletedKeys, meta.sites.filter(isCreatedSitesEntry))
    : meta.deletedKeys;
  return saveSitesRegistry(CREATED_SITES_PATH, next, { deletedKeys });
});
ipcMain.handle('upsert-created-site', async (_, entry) => upsertCreatedSite(entry));
ipcMain.handle('delete-created-site', async (_, id) => {
  const {
    loadSitesRegistryMeta,
    saveSitesRegistry,
    removeSite,
    rememberDeletedSites,
  } = await import('./lib/sites-registry.js');
  const meta = loadSitesRegistryMeta(CREATED_SITES_PATH);
  const target = meta.sites.find((s) => s.id === String(id || ''));
  const deletedKeys = rememberDeletedSites(meta.deletedKeys, target ? [target] : [id]);
  const sites = removeSite(meta.sites, id);
  return saveSitesRegistry(CREATED_SITES_PATH, sites, { deletedKeys });
});
ipcMain.handle('sync-created-sites', async () => loadCreatedSites({ sync: true }));
ipcMain.handle('load-generated-tokens', () => loadGeneratedTokens());
ipcMain.handle('save-generated-tokens', (_, tokens) => { saveGeneratedTokens(tokens); return true; });

ipcMain.handle('select-output-dir', async () => {
  const res = await dialog.showOpenDialog({ properties: ['openDirectory'] });
  return res.filePaths[0] || '';
});
ipcMain.handle('select-folder', async () => {
  const res = await dialog.showOpenDialog({ properties: ['openDirectory'] });
  return res.filePaths[0] || '';
});
ipcMain.handle('list-folder-files', async (_, folder) => {
  try {
    return fs.readdirSync(folder);
  } catch (e) {
    return [];
  }
});
ipcMain.handle('get-file-stat', async (_, filePath) => {
  try {
    const stat = fs.statSync(filePath);
    return { isDirectory: stat.isDirectory(), isFile: stat.isFile(), size: stat.size };
  } catch (e) {
    return null;
  }
});
ipcMain.handle('select-file', async (_, filters) => {
  const res = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: filters || [{ name: '텍스트 파일', extensions: ['txt'] }, { name: '모든 파일', extensions: ['*'] }]
  });
  return res.filePaths[0] || '';
});
ipcMain.handle('select-files', async (_, options = {}) => {
  const filters = options.filters || [
    { name: 'ZIP 파일', extensions: ['zip'] },
    { name: '모든 파일', extensions: ['*'] },
  ];
  const res = await dialog.showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters,
    title: options.title || '파일 선택',
  });
  return res.canceled ? [] : (res.filePaths || []);
});
ipcMain.handle('validate-zip-index', async (_, zipPath) => {
  try {
    const { validateZipHasIndex } = await import('./lib/source-utils.js');
    return await validateZipHasIndex(zipPath);
  } catch (e) {
    return { ok: false, error: e.message || 'ZIP 검사 실패' };
  }
});
ipcMain.handle('read-text-file', async (_, filePath) => {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (e) {
    return '';
  }
});

ipcMain.handle('start-run', async (event, config) => {
  saveConfig(config);
  const { resetRunControl } = await import('./lib/run-pause.js');
  const { resetNetlifyRateLimitNotice } = await import('./lib/deploy.js');
  resetRunControl();
  resetNetlifyRateLimitNotice();
  const { runFullPipeline } = await import('./lib/runner.js');
  try {
    const runTotal = Array.isArray(config?.deploySources) ? config.deploySources.length : 0;
    event.sender.send('job-progress', {
      job: 'run',
      phase: 'start',
      current: 0,
      total: runTotal,
      label: runTotal > 0 ? `전체 실행 시작… 0/${runTotal}` : '전체 실행 시작…',
      active: true,
    });
    const result = await runFullPipeline(
      { ...config, outputRoot: OUTPUT_ROOT },
      (line) => { event.sender.send('log-line', line); },
      {
        onProgress: (p) => event.sender.send('job-progress', { job: 'run', active: true, ...p }),
        onResult: async (_row, merged) => {
          // 설정 전체 실행 → 배포결과 탭만 (생성 사이트에는 넣지 않음)
          if (Array.isArray(merged)) {
            saveResults(merged);
            event.sender.send('results-updated', loadResults());
          }
        },
      },
    );
    event.sender.send('log-line', `\n[LOG FILE] ${result.logFile || '없음'}`);
    event.sender.send('job-progress', {
      job: 'run',
      phase: result?.stopped ? 'stopped' : 'done',
      active: false,
      current: runTotal,
      total: runTotal,
      label: result?.stopped ? '정지됨' : '완료',
      percent: 100,
    });
    return result;
  } catch (e) {
    event.sender.send('log-line', `[ERROR] ${e.message}`);
    event.sender.send('job-progress', { job: 'run', phase: 'error', active: false, label: e.message });
    return { error: e.message };
  }
});

ipcMain.handle('pause-run', async () => {
  const { requestRunPause } = await import('./lib/run-pause.js');
  requestRunPause();
  return { ok: true };
});

ipcMain.handle('resume-run', async () => {
  const { requestRunResume } = await import('./lib/run-pause.js');
  requestRunResume();
  return { ok: true };
});

ipcMain.handle('stop-run', async () => {
  const { requestRunStop } = await import('./lib/run-pause.js');
  requestRunStop();
  return { ok: true };
});

ipcMain.handle('check-index', async (event, { indices = null, force = false } = {}) => {
  const { checkIndexBatch, getIndexCheckTargets, countSkippedIndexed } = await import('./lib/naver-index-check.js');
  const results = loadResults();
  const skipIndexed = !force;
  const targets = indices != null
    ? getIndexCheckTargets(results, { skipIndexed }).filter(({ index }) => indices.includes(index))
    : getIndexCheckTargets(results, { skipIndexed });

  if (!targets.length) {
    const skipped = countSkippedIndexed(results);
    const msg = indices != null
      ? '이미 인덱싱된 사이트이거나 확인 대상이 아닙니다.'
      : (skipped > 0
        ? `확인할 대상이 없습니다. 이미 인덱싱된 ${skipped}건은 재확인하지 않습니다.`
        : '확인할 배포 URL이 없습니다.');
    return { error: msg, results, summary: { checked: 0, skipped } };
  }

  try {
    const out = await checkIndexBatch(results, {
      indices,
      skipIndexed,
      onProgress: (p) => {
        if (p.phase === 'done') {
          event.sender.send('index-updated', p);
        }
        event.sender.send('index-progress', p);
      },
      onSave: (updated) => saveResults(updated),
    });
    return out;
  } catch (e) {
    return { error: e.message, results };
  }
});

ipcMain.handle('check-sites-index', async (event, { ids = null, force = false } = {}) => {
  const { checkIndexBatch, getIndexCheckTargets, countSkippedIndexed } = await import('./lib/naver-index-check.js');
  const { saveSitesRegistry } = await import('./lib/sites-registry.js');
  const sites = await loadCreatedSites({ sync: false });
  const skipIndexed = !force;

  let indices = null;
  if (Array.isArray(ids) && ids.length) {
    const idSet = new Set(ids.map(String));
    indices = sites
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => idSet.has(String(s.id)))
      .map(({ i }) => i);
    if (!indices.length) {
      return { error: '선택한 사이트를 찾을 수 없습니다.', results: sites, summary: { checked: 0, skipped: 0 } };
    }
  }

  const targets = indices != null
    ? getIndexCheckTargets(sites, { skipIndexed }).filter(({ index }) => indices.includes(index))
    : getIndexCheckTargets(sites, { skipIndexed });

  if (!targets.length) {
    const skipped = countSkippedIndexed(sites);
    const msg = indices != null
      ? '이미 인덱싱된 사이트이거나 URL이 없습니다.'
      : (skipped > 0
        ? `확인할 대상이 없습니다. 이미 인덱싱된 ${skipped}건은 재확인하지 않습니다.`
        : '확인할 URL이 있는 생성 사이트가 없습니다.');
    return { error: msg, results: sites, summary: { checked: 0, skipped } };
  }

  try {
    const out = await checkIndexBatch(sites, {
      indices,
      skipIndexed,
      onProgress: (p) => {
        if (p.phase === 'done') {
          event.sender.send('sites-index-updated', p);
        }
        event.sender.send('sites-index-progress', p);
      },
      onSave: (updated) => saveSitesRegistry(CREATED_SITES_PATH, updated),
    });
    return out;
  } catch (e) {
    return { error: e.message, results: sites };
  }
});

ipcMain.handle('reinject-index', async (event, { index } = {}) => {
  const config = loadConfig();
  const results = loadResults();
  if (index == null || !results[index]) {
    return { error: '결과를 찾을 수 없습니다.', results };
  }
  const row = results[index];
  if (!row.url) return { error: 'URL이 없습니다.', results };
  if (!['success', 'manual'].includes(row.status)) {
    return { error: '등록 성공·수동 완료 항목만 재인젝싱할 수 있습니다.', results };
  }
  if (row.indexed !== false || !row.indexCheckedAt) {
    return { error: '인덱싱 확인 후 미인덱싱 상태에서만 재인젝싱할 수 있습니다.', results };
  }

  const naverAccount = (config.naverAccounts || []).find(a => a.id === row.naverAccountId);
  if (!naverAccount) {
    return { error: `네이버 계정을 찾을 수 없습니다: ${row.naverAccountId || '(없음)'}`, results };
  }

  const { reinjectIndexing } = await import('./lib/naver-reindex.js');
  try {
    await reinjectIndexing({
      siteUrl: row.url,
      siteName: row.name,
      naverAccount,
      naverAccounts: config.naverAccounts || [],
      openaiApiKey: config.openaiApiKey || '',
      outputRoot: OUTPUT_ROOT,
      sendLog: (line) => event.sender.send('reinject-log', line),
      headless: !!config.headless,
    });
    results[index] = {
      ...results[index],
      reindexedAt: new Date().toISOString(),
      indexMessage: '재인젝싱 완료',
    };
    saveResults(results);
    return { ok: true, results, index };
  } catch (e) {
    return { error: e.message, results };
  }
});

ipcMain.handle('record-netlify-flow-start', async (event, options) => {
  const { startNetlifyRecording } = await import('./lib/netlify-record.js');
  const outputRoot = options.outputRoot || OUTPUT_ROOT;
  try {
    const out = await startNetlifyRecording({
      mode: options.mode || 'signup',
      outputRoot,
      sendLog: (line) => event.sender.send('token-gen-log', line),
    });
    return out;
  } catch (e) {
    event.sender.send('token-gen-log', `[ERROR] ${e.message}`);
    return { error: e.message };
  }
});

ipcMain.handle('record-netlify-flow-stop', async (event) => {
  const { stopNetlifyRecording } = await import('./lib/netlify-record.js');
  try {
    const out = await stopNetlifyRecording((line) => event.sender.send('token-gen-log', line));
    return out;
  } catch (e) {
    event.sender.send('token-gen-log', `[ERROR] ${e.message}`);
    return { error: e.message };
  }
});

ipcMain.handle('generate-tokens', async (event, options) => {
  const { generateNetlifyTokens } = await import('./lib/netlify-token-gen.js');
  const { resetTokenGenStop, TokenGenStopped } = await import('./lib/token-gen-cancel.js');
  resetTokenGenStop();
  try {
    const tokens = await generateNetlifyTokens({
      ...options,
      sendLog: (line) => event.sender.send('token-gen-log', line),
      onProgress: (data) => event.sender.send('token-gen-progress', data),
    });
    return { tokens };
  } catch (e) {
    if (e.name === 'TokenGenStopped') {
      event.sender.send('token-gen-log', `[STOP] ${e.message}`);
      return { tokens: e.tokens || [], stopped: true };
    }
    event.sender.send('token-gen-log', `[ERROR] ${e.message}`);
    return { error: e.message, tokens: [] };
  }
});

ipcMain.handle('stop-token-gen', async () => {
  const { requestTokenGenStop } = await import('./lib/token-gen-cancel.js');
  requestTokenGenStop();
  return { ok: true };
});

ipcMain.handle('crawl-site-urls', async (event, options = {}) => {
  const { crawlSiteUrls } = await import('./lib/site-url-crawler.js');
  const { resetCrawlStop, CrawlStopped } = await import('./lib/crawl-cancel.js');
  if (options.resetStop !== false) resetCrawlStop();
  try {
    const { resetStop: _r, ...crawlOpts } = options;
    const urls = await crawlSiteUrls({
      ...crawlOpts,
      sendLog: (line) => event.sender.send('crawl-url-log', line),
    });
    return { urls };
  } catch (e) {
    if (e?.name === 'CrawlStopped' || e?.cancelled) {
      event.sender.send('crawl-url-log', `⏹ ${e.message}`);
      return { error: e.message, urls: [], stopped: true };
    }
    event.sender.send('crawl-url-log', `[ERROR] ${e.message}`);
    return { error: e.message, urls: [] };
  }
});

ipcMain.handle('stop-crawl', async () => {
  const { requestCrawlStop } = await import('./lib/crawl-cancel.js');
  requestCrawlStop();
  return { ok: true };
});

ipcMain.handle('submit-naver-collect', async (event, options = {}) => {
  const {
    homeUrl,
    urls,
    sites,
    siteUrls,
    naverAccount,
    doFast = true,
    doRobots = true,
    doSitemap = true,
    doRss = true,
    doWebpage = true,
  } = options;
  const config = loadConfig();
  // URL 수집 탭에서 넘긴 계정만 사용 (설정 탭 naverAccounts와 분리)
  const crawlAccount = (naverAccount?.id && naverAccount?.pw)
    ? { id: String(naverAccount.id).trim(), pw: String(naverAccount.pw).trim() }
    : (config.urlCrawlNaver?.id && config.urlCrawlNaver?.pw
      ? { id: String(config.urlCrawlNaver.id).trim(), pw: String(config.urlCrawlNaver.pw).trim() }
      : null);
  const { submitNaverBulkCollection } = await import('./lib/naver-bulk-collect.js');
  const { resetCrawlStop, CrawlStopped } = await import('./lib/crawl-cancel.js');
  resetCrawlStop();
  try {
    let session = null;
    try {
      const { ensureNaverSession } = await import('./lib/naver-session.js');
      if (crawlAccount) {
        session = await ensureNaverSession({
          naverAccount: crawlAccount,
          naverAccounts: config.naverAccounts || [],
          openaiApiKey: config.openaiApiKey || '',
          headless: !!config.headless,
          outputFolder: path.join(OUTPUT_ROOT, 'naver-session'),
          onLog: (msg) => event.sender.send('crawl-url-log', `[세션] ${msg}`),
        });
        if (crawlAccount && session?.naverAccount?.id) {
          crawlAccount.id = session.naverAccount.id;
          crawlAccount.pw = session.naverAccount.pw || crawlAccount.pw;
        }
      }
    } catch (e) {
      event.sender.send('crawl-url-log', `⚠ 공유 세션 실패: ${e.message}`);
    }
    const out = await submitNaverBulkCollection({
      homeUrl,
      urls: urls || [],
      sites: Array.isArray(sites) ? sites : undefined,
      siteUrls: Array.isArray(siteUrls) ? siteUrls : undefined,
      naverAccount: crawlAccount,
      openaiApiKey: config.openaiApiKey || '',
      yesCaptchaClientKey: config.yesCaptchaClientKey || '',
      outputRoot: OUTPUT_ROOT,
      headless: !!config.headless,
      doFast: !!doFast,
      doRobots: !!doRobots,
      doSitemap: !!doSitemap,
      doRss: doRss !== false,
      doWebpage: !!doWebpage,
      browser: session?.browser || null,
      page: session?.page || null,
      keepBrowserOpen: !!session,
      skipLogin: !!session,
      sendLog: (line) => event.sender.send('crawl-url-log', line),
      onItemStart: (data) => event.sender.send('naver-collect-progress', { phase: 'start', ...data }),
      onItemDone: (data) => event.sender.send('naver-collect-progress', { phase: 'done', ...data }),
    });
    return { ok: true, ...out };
  } catch (e) {
    if (e?.name === 'CrawlStopped' || e?.cancelled) {
      event.sender.send('crawl-url-log', `⏹ ${e.message}`);
      return {
        ok: false,
        stopped: true,
        error: e.message,
        ...(e.partial || {}),
      };
    }
    event.sender.send('crawl-url-log', `[ERROR] ${e.message}`);
    return { error: e.message };
  }
});

ipcMain.handle('netlify-credits-login', async (event, options = {}) => {
  const {
    startNetlifyCreditsMonitor,
    DEFAULT_TEAM_SLUG,
    DEFAULT_NETLIFY_LOGIN_PASSWORD,
    resolveNetlifyLoginEmail,
  } = await import('./lib/netlify-credits.js');
  const config = loadConfig();
  // 로그인 시 이전 계정 팀(minji-cho9475 등) 무시 → 로그인 후 자동 감지
  const teamSlug = '';
  // 설정 탭 Netlify Tokens 아이디가 최우선 (UI에서 방금 저장한 config 기준)
  const email = resolveNetlifyLoginEmail(
    config.netlifyTokens || [],
    options.email || options.netlifyId || '',
  );
  if (!email) {
    const msg = '설정 → Netlify Tokens에 로그인할 아이디(@naver.com)를 입력·저장한 뒤 다시 시도하세요.';
    event.sender.send('kkang-log', `[ERROR] ${msg}`);
    return { ok: false, error: msg };
  }
  const password = String(
    options.password || config.netlifyLoginPassword || DEFAULT_NETLIFY_LOGIN_PASSWORD || '',
  ).trim();
  const sendLog = (line) => event.sender.send('kkang-log', line);
  sendLog(`Netlify 로그인 계정(설정 Tokens): ${email}`);
  sendLog('이전 저장 팀 URL은 사용하지 않습니다. 로그인 계정 팀을 자동 감지합니다.');
  try {
    // 이전 계정 팀 캐시 제거
    try {
      const cfgClear = loadConfig();
      if (cfgClear.netlifyCreditsTeam) {
        cfgClear.netlifyCreditsTeam = '';
        saveConfig(cfgClear);
      }
    } catch { /* ignore */ }

    const out = await startNetlifyCreditsMonitor({
      dataRoot: DEFAULT_DATA_FOLDER,
      teamSlug,
      email,
      password,
      rediscoverTeam: true,
      onLog: sendLog,
      onUpdate: (data) => {
        try {
          if (data?.teamSlug || data?.credits != null) {
            const cfg = loadConfig();
            if (data.teamSlug) cfg.netlifyCreditsTeam = data.teamSlug;
            cfg.netlifyCreditsLast = {
              credits: data.credits,
              creditsText: data.creditsText,
              teamSlug: data.teamSlug || cfg.netlifyCreditsTeam,
              at: data.at,
            };
            saveConfig(cfg);
          }
        } catch { /* ignore */ }
        event.sender.send('netlify-credits-update', data);
      },
    });
    return out;
  } catch (e) {
    sendLog(`[ERROR] Netlify 로그인: ${e.message}`);
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('netlify-credits-refresh', async (event, options = {}) => {
  const { refreshNetlifyCredits } = await import('./lib/netlify-credits.js');
  const config = loadConfig();
  try {
    const out = await refreshNetlifyCredits({
      // 저장된 팀이 있으면 사용, 없으면 로그인 세션에서 자동 감지
      teamSlug: String(options.teamSlug || config.netlifyCreditsTeam || '').trim(),
    });
    if (out) {
      try {
        if (out.teamSlug || out.credits != null) {
          const cfg = loadConfig();
          if (out.teamSlug) cfg.netlifyCreditsTeam = out.teamSlug;
          cfg.netlifyCreditsLast = {
            credits: out.credits,
            creditsText: out.creditsText,
            teamSlug: out.teamSlug || cfg.netlifyCreditsTeam,
            at: out.at,
          };
          saveConfig(cfg);
        }
      } catch { /* ignore */ }
      event.sender.send('netlify-credits-update', out);
    }
    return out;
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('netlify-credits-status', async () => {
  const { getNetlifyCreditsStatus, NETLIFY_CREDITS_PORT } = await import('./lib/netlify-credits.js');
  const { isDebugPortOpen } = await import('./lib/chrome-connect.js');
  const st = getNetlifyCreditsStatus();
  const config = loadConfig();
  return {
    ...st,
    portOpen: await isDebugPortOpen(NETLIFY_CREDITS_PORT),
    saved: config.netlifyCreditsLast || null,
    teamSlug: config.netlifyCreditsTeam || '',
  };
});

ipcMain.handle('netlify-credits-stop', async () => {
  const { stopNetlifyCreditsMonitor } = await import('./lib/netlify-credits.js');
  return stopNetlifyCreditsMonitor({ closeBrowser: false });
});

ipcMain.handle('kkang-ping', async (event) => {
  const config = loadConfig();
  const { pingKkangBuilder } = await import('./lib/kkang-site-builder.js');
  try {
    return await pingKkangBuilder(config, (line) => event.sender.send('kkang-log', line));
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('kkang-list-keywords', async (event) => {
  const config = loadConfig();
  const { listKkangKeywords } = await import('./lib/kkang-site-builder.js');
  try {
    return await listKkangKeywords(config, (line) => event.sender.send('kkang-log', line));
  } catch (e) {
    event.sender.send('kkang-log', `[ERROR] ${e.message}`);
    return { error: e.message, keywords: [], folders: [], counts: {} };
  }
});

ipcMain.handle('kkang-add-keywords', async (event, { items } = {}) => {
  const config = loadConfig();
  const { addKkangKeywords } = await import('./lib/kkang-site-builder.js');
  try {
    return await addKkangKeywords(config, items || [], (line) => event.sender.send('kkang-log', line));
  } catch (e) {
    event.sender.send('kkang-log', `[ERROR] ${e.message}`);
    return { error: e.message };
  }
});

ipcMain.handle('kkang-remove-keywords', async (event, { keywords } = {}) => {
  const config = loadConfig();
  const { removeKkangKeywords } = await import('./lib/kkang-site-builder.js');
  try {
    return await removeKkangKeywords(config, keywords || [], (line) => event.sender.send('kkang-log', line));
  } catch (e) {
    event.sender.send('kkang-log', `[ERROR] ${e.message}`);
    return { error: e.message };
  }
});

ipcMain.handle('kkang-generate', async (event, job = {}) => {
  const config = loadConfig();
  // 네이버 세션 프로필 경로 고정 (배포 중 ensureNaverSession이 같은 창을 쓰도록)
  {
    const { setNaverSessionProfileDir } = await import('./lib/naver-session.js');
    setNaverSessionProfileDir(path.join(app.getPath('userData'), 'edge-naver-session'));
  }
  // Persist builder path / cursor key / netlify 자격증명
  if (job.kkangBuilderPath != null) config.kkangBuilderPath = String(job.kkangBuilderPath || '').trim();
  if (job.cursor_api_key != null) config.cursorApiKey = String(job.cursor_api_key || '').trim();
  if (job.output_dir != null) config.kkangOutputDir = String(job.output_dir || '').trim();
  if (job.netlify_token != null) config.kkangNetlifyToken = String(job.netlify_token || '').trim();
  if (job.netlify_account_id != null) config.kkangNetlifyId = String(job.netlify_account_id || '').trim();
  saveConfig(config);

  // Prefer explicit token, else saved kkang token, else first unused Netlify token from settings
  let netlifyToken = String(job.netlify_token || config.kkangNetlifyToken || '').trim();
  let netlifyAccountId = String(job.netlify_account_id || config.kkangNetlifyId || '').trim();
  if (!netlifyToken) {
    const tokens = config.netlifyTokens || [];
    const unused = tokens.find((t) => t && t.token && !t.used);
    const any = tokens.find((t) => t && t.token);
    const picked = unused || any;
    netlifyToken = picked?.token || '';
    if (!netlifyAccountId && picked?.id) netlifyAccountId = String(picked.id).trim();
  } else if (!netlifyAccountId) {
    const match = (config.netlifyTokens || []).find((t) => t && t.token === netlifyToken);
    if (match?.id) netlifyAccountId = String(match.id).trim();
  }

  const manualNaverEarly = String(job.naver_code || '').trim();
  const willDeploy = job.deploy !== false;
  // 자동 네이버 인증: 배포 전에 HTML 메타를 넣고 1회만 배포 (크레딧 절약)
  const naverAccountForAuto = (willDeploy && !manualNaverEarly)
    ? pickNaverAccountForDothome(config, {})
    : null;
  const deferDeployForNaver = !!(willDeploy && !manualNaverEarly && naverAccountForAuto && netlifyToken);

  if (willDeploy && !manualNaverEarly && !netlifyToken) {
    event.sender.send('kkang-log', '[WARN] Netlify 토큰이 없습니다. 배포는 CLI 로그인으로 될 수 있으나, 네이버 인증 자동 배포에는 토큰이 필요합니다.');
  }
  if (deferDeployForNaver) {
    event.sender.send('kkang-log', 'ℹ 네이버 HTML 선수집 모드: 사이트 생성 → 메타 삽입 → Netlify 1회 배포');
  }

  const { resetNetlifyRateLimitNotice } = await import('./lib/deploy.js');
  resetNetlifyRateLimitNotice();
  const { generateKkangSite, registerNaverMetaForKkangSite } = await import('./lib/kkang-site-builder.js');
  const sendLog = (line) => event.sender.send('kkang-log', line);
  try {
    event.sender.send('job-progress', {
      job: 'kkang',
      phase: 'generate',
      active: true,
      label: `사이트 생성 중… ${job.site_slug || ''}`.trim(),
      percent: 10,
    });
    const result = await generateKkangSite({
      config,
      job: {
        ...job,
        // 자동 네이버면 엔진 쪽 배포는 건너뛰고, 메타 삽입 후 1회 배포
        deploy: willDeploy && !deferDeployForNaver,
        cursor_api_key: job.cursor_api_key || config.cursorApiKey || '',
        netlify_token: netlifyToken,
        netlify_account_id: netlifyAccountId,
        output_dir: job.output_dir || config.kkangOutputDir || path.join(OUTPUT_ROOT, 'kkang-sites'),
      },
      onLog: sendLog,
    });
    if (result?.ok) {
      result.netlifyAccountId = netlifyAccountId;
      // 넷리파이 SEO → 생성 사이트 탭만 (배포결과에는 넣지 않음)
      const domain = result.domain
        || `https://${result.site_slug || job.site_slug}.netlify.app`;
      if (!result.domain) result.domain = domain;
      try {
        const { entryFromNetlifyGenerate } = await import('./lib/sites-registry.js');
        const earlySite = entryFromNetlifyGenerate(result, job);
        if (earlySite) {
          result.createdSites = await upsertCreatedSite(earlySite);
          event.sender.send('sites-updated', { site: earlySite, createdSites: result.createdSites, phase: 'generated' });
        }
      } catch (e) {
        sendLog(`[WARN] 생성 사이트 즉시 저장 실패: ${e.message}`);
      }
      event.sender.send('job-progress', {
        job: 'kkang',
        phase: 'naver',
        active: true,
        label: `네이버 등록 중… ${result.site_slug || ''}`.trim(),
        percent: 55,
        url: result.domain,
      });
    }

    const manualNaver = String(job.naver_code || '').trim();
    // 네이버 코드 미입력 + 배포 예정 → HTML 태그 선수집·삽입 후(최초) 배포
    if (result?.ok && !manualNaver && (deferDeployForNaver || result.deployed)) {
      const naverAccount = naverAccountForAuto || pickNaverAccountForDothome(config, {});
      if (!naverAccount) {
        sendLog('[WARN] 네이버 계정이 없어 HTML 인증 자동 삽입을 건너뜁니다. 설정 탭에 계정을 등록하세요.');
        result.naverAuto = { skipped: true, reason: 'no_naver_account' };
        // 선수집 모드였는데 계정 없음이면 여기서 일반 배포
        if (deferDeployForNaver && netlifyToken) {
          try {
            const siteDir = result.output
              || path.join(job.output_dir || config.kkangOutputDir || path.join(OUTPUT_ROOT, 'kkang-sites'), result.site_slug || job.site_slug);
            const { deploySite } = await import('./lib/deploy.js');
            sendLog('네이버 계정 없음 — 메타 없이 Netlify 배포…');
            const dep = await deploySite({
              netlifyToken,
              siteName: result.site_slug || job.site_slug,
              dir: siteDir,
              serviceName: result.site_slug || job.site_slug || 'kkang-site',
            });
            result.deployed = true;
            if (dep?.url) result.domain = dep.url;
          } catch (depErr) {
            sendLog(`[ERROR] Netlify 배포 실패: ${depErr.message}`);
            result.deployError = depErr.message;
            if (depErr?.code === 'NETLIFY_RATE_LIMIT') result.rateLimited = true;
          }
        }
      } else if (!netlifyToken) {
        sendLog('[WARN] Netlify 토큰이 없어 네이버 메타 삽입·배포를 건너뜁니다.');
        result.naverAuto = { skipped: true, reason: 'no_netlify_token' };
      } else {
        try {
          const siteDir = result.output
            || path.join(job.output_dir || config.kkangOutputDir || path.join(OUTPUT_ROOT, 'kkang-sites'), result.site_slug || job.site_slug);
          const siteUrl = result.domain
            || `https://${result.site_slug || job.site_slug}.netlify.app`;
          const naverResult = await registerNaverMetaForKkangSite({
            siteUrl,
            siteDir,
            siteSlug: result.site_slug || job.site_slug,
            netlifyToken,
            naverAccount,
            naverAccounts: config.naverAccounts || [],
            openaiApiKey: config.openaiApiKey || '',
            yesCaptchaClientKey: config.yesCaptchaClientKey || '',
            headless: !!config.headless,
            metaInjectOnly: !!config.metaInjectOnly,
            outputRoot: OUTPUT_ROOT,
            onLog: sendLog,
            firstDeploy: !!deferDeployForNaver,
          });
          result.naverAccountId = naverResult?.naverAccountId || naverAccount.id;
          result.netlifyAccountId = netlifyAccountId || result.netlifyAccountId || '';
          if (naverResult?.deployed || naverResult?.deployUrl) {
            result.deployed = true;
            if (naverResult.deployUrl) result.domain = naverResult.deployUrl;
          }
          try {
            const { extractHtmlTitle } = await import('./lib/sites-registry.js');
            result.title = extractHtmlTitle(siteDir);
          } catch { /* ignore */ }

          const naverSt = String(naverResult?.status || '').toLowerCase();
          const naverOk = ['success', 'already', 'manual'].includes(naverSt) && !naverResult?.partial;
          result.naverAuto = {
            ...naverResult,
            naverAccountId: result.naverAccountId,
          };
          if (naverOk) {
            result.message = (result.message || '') + (deferDeployForNaver
              ? ' · 네이버 HTML 선수집 후 1회 배포'
              : ' · 네이버 HTML 인증 자동 삽입');
            sendLog(`✔ 네이버 등록 완료 (${naverAccount.id}) · ${naverSt || 'success'}`);
          } else {
            result.naverAutoError = naverResult?.error
              || `네이버 등록 실패 (상태: ${naverResult?.status || 'unknown'})`;
            sendLog(`⚠ 네이버 소유확인 미완료 (${naverSt || 'unknown'}) · 계정 ${naverAccount.id}`);
            sendLog('   → 「생성 사이트」탭에서 「수동캡챠」로 소유확인·수집을 이어갈 수 있습니다.');
          }
        } catch (naverErr) {
          const rateLimited = naverErr?.code === 'NETLIFY_RATE_LIMIT'
            || /429|rate limit|배포 호출 한도|API 한도/i.test(naverErr?.message || '');
          if (rateLimited) {
            result.rateLimited = true;
            sendLog('⏹ Netlify API 한도 — 재시도하지 않고 작업을 멈춥니다.');
          } else {
            sendLog(`[ERROR] 네이버 HTML 인증 자동 삽입 실패: ${naverErr.message}`);
            sendLog('   → 「생성 사이트」탭에서 「네이버 인증」또는 「수동캡챠」로 재시도할 수 있습니다.');
          }
          result.naverAccountId = naverAccount.id;
          result.netlifyAccountId = netlifyAccountId || result.netlifyAccountId || '';
          result.naverAuto = {
            status: 'error',
            error: naverErr.message,
            naverAccountId: naverAccount.id,
          };
          result.naverAutoError = naverErr.message;
          // 선수집 모드: 메타 없이 배포하지 않음 (소유확인용 메타가 있어야만 공개 배포)
          if (!rateLimited && deferDeployForNaver && !result.deployed) {
            const hasMeta = !!(result.naverAuto?.metaContent);
            if (!hasMeta) {
              sendLog('⚠ 네이버 메타를 받지 못해 Netlify 공개 배포를 건너뜁니다. (로컬 생성만 유지)');
              sendLog('   → 「네이버 인증」으로 메타를 받은 뒤 배포하세요.');
              result.deploySkippedNoMeta = true;
            } else {
              try {
                const siteDir = result.output
                  || path.join(job.output_dir || config.kkangOutputDir || path.join(OUTPUT_ROOT, 'kkang-sites'), result.site_slug || job.site_slug);
                const { deploySite } = await import('./lib/deploy.js');
                sendLog('네이버 인증 예외 — 확보된 메타로 Netlify 배포…');
                const dep = await deploySite({
                  netlifyToken,
                  siteName: result.site_slug || job.site_slug,
                  dir: siteDir,
                  serviceName: result.site_slug || job.site_slug || 'kkang-site',
                });
                result.deployed = true;
                if (dep?.url) result.domain = dep.url;
              } catch (depErr) {
                sendLog(`[ERROR] Netlify 배포 실패: ${depErr.message}`);
                result.deployError = depErr.message;
                if (depErr?.code === 'NETLIFY_RATE_LIMIT') result.rateLimited = true;
              }
            }
          }
        }
      }
    }

    // 최종 생성사이트 갱신 (네이버 결과 반영) — 배포결과 탭과 분리
    if (result?.ok && result.domain) {
      try {
        const { entryFromNetlifyGenerate } = await import('./lib/sites-registry.js');
        const siteEntry = entryFromNetlifyGenerate(result, job);
        if (siteEntry) {
          result.createdSites = await upsertCreatedSite(siteEntry);
          event.sender.send('sites-updated', { site: siteEntry, createdSites: result.createdSites, phase: 'done' });
        }
      } catch (e) {
        sendLog(`[WARN] 생성 사이트 목록 저장 실패: ${e.message}`);
      }
    }

    // 배포 후 Netlify 크레딧 갱신 (로그인 Chrome이 열려 있을 때)
    if (result?.ok && result.deployed) {
      try {
        const { refreshNetlifyCredits } = await import('./lib/netlify-credits.js');
        const cr = await refreshNetlifyCredits({
          teamSlug: loadConfig().netlifyCreditsTeam || '',
        });
        if (cr) event.sender.send('netlify-credits-update', cr);
      } catch { /* ignore */ }
    }
    event.sender.send('job-progress', {
      job: 'kkang',
      phase: result?.ok ? 'done' : 'error',
      active: false,
      percent: 100,
      label: result?.ok ? `완료 · ${result.domain || result.site_slug || ''}` : (result?.error || '실패'),
      url: result?.domain || '',
    });
    // 네이버/크레딧 Chrome이 포커스를 가져간 뒤에도 앱에서 업체명·사이트명 바로 수정 가능하도록
    try { focusMainWindow(); } catch { /* ignore */ }
    return result;
  } catch (e) {
    event.sender.send('kkang-log', `[ERROR] ${e.message}`);
    event.sender.send('job-progress', { job: 'kkang', phase: 'error', active: false, label: e.message });
    try { focusMainWindow(); } catch { /* ignore */ }
    return {
      ok: false,
      error: e.message,
      rateLimited: e?.code === 'NETLIFY_RATE_LIMIT',
    };
  }
});

ipcMain.handle('kkang-stop', async () => {
  const { stopKkangGenerate } = await import('./lib/kkang-site-builder.js');
  return stopKkangGenerate();
});

/** 이미 생성·배포된 Netlify 사이트에 네이버 HTML 인증만 재시도 (토큰 추가 후) */
ipcMain.handle('kkang-retry-naver', async (event, options = {}) => {
  const config = loadConfig();
  const sendLog = (line) => event.sender.send('kkang-log', line);

  let netlifyToken = String(options.netlifyToken || config.kkangNetlifyToken || '').trim();
  let netlifyAccountId = String(options.netlifyAccountId || config.kkangNetlifyId || '').trim();
  if (!netlifyToken) {
    const tokens = config.netlifyTokens || [];
    const unused = tokens.find((t) => t && t.token && !t.used);
    const any = tokens.find((t) => t && t.token);
    const picked = unused || any;
    netlifyToken = picked?.token || '';
    if (!netlifyAccountId && picked?.id) netlifyAccountId = String(picked.id).trim();
  } else if (!netlifyAccountId) {
    const match = (config.netlifyTokens || []).find((t) => t && t.token === netlifyToken);
    if (match?.id) netlifyAccountId = String(match.id).trim();
  }
  if (!netlifyToken) {
    return { ok: false, error: 'Netlify 토큰이 없습니다. 설정 탭 또는 넷리파이 생성 탭에 토큰을 저장하세요.' };
  }

  const naverAccount = pickNaverAccountForDothome(config, {});
  if (!naverAccount) {
    return { ok: false, error: '네이버 계정이 없습니다. 설정 탭에 네이버 아이디/비밀번호를 등록하세요.' };
  }

  const sites = await loadCreatedSites({ sync: false });
  const siteId = String(options.siteId || '').trim();
  const slugOpt = String(options.siteSlug || options.name || '').trim();
  let site = null;
  if (siteId) site = sites.find((s) => s.id === siteId) || null;
  if (!site && slugOpt) {
    site = sites.find((s) => s.provider === 'netlify' && s.name === slugOpt) || null;
  }
  if (!site && slugOpt) {
    site = {
      id: `netlify:${slugOpt}`,
      provider: 'netlify',
      name: slugOpt,
      url: `https://${slugOpt}.netlify.app`,
      detail: {},
    };
  }
  if (!site?.name) {
    return { ok: false, error: '대상 사이트를 찾을 수 없습니다.' };
  }

  const siteSlug = site.name;
  const siteUrl = String(options.siteUrl || site.url || `https://${siteSlug}.netlify.app`).trim();
  const candidates = [
    String(options.siteDir || '').trim(),
    String(site.detail?.output || '').trim(),
    path.join(OUTPUT_ROOT, 'kkang-sites', siteSlug),
    path.join(config.kkangOutputDir || '', siteSlug),
  ].filter(Boolean);

  let siteDir = '';
  for (const c of candidates) {
    try {
      if (c && fs.existsSync(path.join(c, 'index.html'))) {
        siteDir = c;
        break;
      }
    } catch { /* next */ }
  }
  if (!siteDir) {
    return {
      ok: false,
      error: `로컬 사이트 폴더(index.html)를 찾을 수 없습니다.\n시도: ${candidates.join('\n') || '(없음)'}`,
    };
  }

  const { registerNaverMetaForKkangSite } = await import('./lib/kkang-site-builder.js');
  try {
    sendLog(`═══ 네이버 HTML 인증 재시도: ${siteSlug} ═══`);
    sendLog(`폴더: ${siteDir}`);
    sendLog(`URL: ${siteUrl}`);
    const naverResult = await registerNaverMetaForKkangSite({
      siteUrl,
      siteDir,
      siteSlug,
      netlifyToken,
      naverAccount,
      naverAccounts: config.naverAccounts || [],
      openaiApiKey: config.openaiApiKey || '',
      yesCaptchaClientKey: config.yesCaptchaClientKey || '',
      headless: !!config.headless,
      metaInjectOnly: !!config.metaInjectOnly,
      outputRoot: OUTPUT_ROOT,
      onLog: sendLog,
    });

    const { extractHtmlTitle } = await import('./lib/sites-registry.js');
    const title = extractHtmlTitle(siteDir) || site.detail?.title || '';
    const naverSt = String(naverResult?.status || '').toLowerCase();
    const naverOk = ['success', 'already', 'manual'].includes(naverSt) && !naverResult?.partial;
    const createdSites = await upsertCreatedSite({
      ...site,
      url: siteUrl,
      status: 'deployed',
      detail: {
        ...(site.detail || {}),
        output: siteDir,
        title,
        naverAuto: naverOk,
        naverMeta: naverResult?.metaContent || site.detail?.naverMeta || '',
        naverError: naverOk ? '' : (naverResult?.error || `상태: ${naverSt}`),
        naverStatus: naverSt || (naverOk ? 'success' : 'error'),
        naverAccountId: naverResult?.naverAccountId || naverAccount.id,
        netlifyAccountId: netlifyAccountId || site.detail?.netlifyAccountId || config.kkangNetlifyId || '',
        pageUrlCount: naverResult?.pageUrlCount || 0,
        pageCollectOk: naverResult?.pageCollect?.totals?.pagesOk ?? null,
        naverRetriedAt: new Date().toISOString(),
      },
    });

    if (naverOk) {
      sendLog(`✔ 네이버 HTML 인증 완료: ${naverSt || 'ok'} · 네이버 ${naverAccount.id}${netlifyAccountId ? ` · Netlify ${netlifyAccountId}` : ''}`);
      if (naverResult?.pageUrlCount) {
        sendLog(`   하위 페이지 웹수집: ${naverResult.pageUrlCount}개 URL`);
      }
      if (title) sendLog(`   타이틀: ${title}`);
      return { ok: true, naver: naverResult, createdSites, siteDir, siteUrl, title };
    }

    sendLog(`⚠ 소유확인 미완료 (${naverSt}) · 「수동캡챠」로 다시 시도하세요.`);
    return {
      ok: false,
      partial: true,
      error: naverResult?.error || `네이버 등록 실패 (상태: ${naverSt})`,
      naver: naverResult,
      createdSites,
      siteDir,
      siteUrl,
      title,
    };
  } catch (e) {
    sendLog(`[ERROR] 네이버 인증 재시도 실패: ${e.message}`);
    try {
      await upsertCreatedSite({
        ...site,
        detail: {
          ...(site.detail || {}),
          output: siteDir,
          naverAuto: false,
          naverStatus: 'error',
          naverError: e.message,
          naverAccountId: site.detail?.naverAccountId || naverAccount.id,
        },
      });
    } catch { /* ignore */ }
    return { ok: false, error: e.message, siteDir, siteUrl };
  }
});

/** 메타는 이미 있을 때: 보드 검색 → 소유확인 → 인덱싱만 재시도 (재배포 없음) */
ipcMain.handle('kkang-retry-naver-index', async (event, options = {}) => {
  const config = loadConfig();
  const sendLog = (line) => event.sender.send('kkang-log', line);

  const preferredId = String(options.naverAccountId || '').trim();
  let naverAccount = null;
  if (preferredId) {
    naverAccount = (config.naverAccounts || []).find((a) => a?.id === preferredId && a?.pw) || null;
  }
  if (!naverAccount) naverAccount = pickNaverAccountForDothome(config, {});
  if (!naverAccount) {
    return { ok: false, error: '네이버 계정이 없습니다. 설정 탭에 네이버 아이디/비밀번호를 등록하세요.' };
  }

  const sites = await loadCreatedSites({ sync: false });
  const siteId = String(options.siteId || '').trim();
  const slugOpt = String(options.siteSlug || options.name || '').trim();
  let site = null;
  if (siteId) site = sites.find((s) => s.id === siteId) || null;
  if (!site && slugOpt) {
    site = sites.find((s) => s.provider === 'netlify' && s.name === slugOpt) || null;
  }
  if (!site?.name) {
    return { ok: false, error: '대상 사이트를 찾을 수 없습니다.' };
  }

  const siteSlug = site.name;
  const siteUrl = String(options.siteUrl || site.url || `https://${siteSlug}.netlify.app`).trim();
  const candidates = [
    String(options.siteDir || '').trim(),
    String(site.detail?.output || '').trim(),
    path.join(OUTPUT_ROOT, 'kkang-sites', siteSlug),
    path.join(config.kkangOutputDir || '', siteSlug),
  ].filter(Boolean);
  let siteDir = '';
  for (const c of candidates) {
    try {
      if (c && fs.existsSync(path.join(c, 'index.html'))) {
        siteDir = c;
        break;
      }
    } catch { /* next */ }
  }

  const { retryNaverOwnershipAndIndex } = await import('./lib/kkang-site-builder.js');
  try {
    sendLog(`═══ 색인재시도: ${siteSlug} ═══`);
    sendLog(`URL: ${siteUrl} · 계정: ${naverAccount.id}`);
    const out = await retryNaverOwnershipAndIndex({
      siteUrl,
      siteDir,
      siteSlug,
      naverAccount,
      naverAccounts: config.naverAccounts || [],
      openaiApiKey: config.openaiApiKey || '',
      yesCaptchaClientKey: config.yesCaptchaClientKey || '',
      headless: !!config.headless,
      outputRoot: OUTPUT_ROOT,
      onLog: sendLog,
    });

    const createdSites = await upsertCreatedSite({
      ...site,
      url: siteUrl,
      status: 'deployed',
      detail: {
        ...(site.detail || {}),
        output: siteDir || site.detail?.output || '',
        naverAuto: !!out.ok,
        naverStatus: out.status || (out.ok ? 'success' : 'captcha'),
        naverError: out.ok ? '' : (out.error || '소유확인 실패'),
        naverAccountId: out.naverAccountId || naverAccount.id,
        pageUrlCount: out.pageUrlCount || site.detail?.pageUrlCount || 0,
        naverIndexRetriedAt: new Date().toISOString(),
      },
    });

    if (out.ok) {
      sendLog(`✔ 색인재시도 완료 · 네이버 ${naverAccount.id}`);
      return { ok: true, naver: out, createdSites, siteUrl };
    }
    sendLog(`⚠ 색인재시도 미완료: ${out.error || out.status}`);
    return { ok: false, error: out.error || '소유확인 실패', naver: out, createdSites, siteUrl };
  } catch (e) {
    sendLog(`[ERROR] 색인재시도 실패: ${e.message}`);
    try {
      await upsertCreatedSite({
        ...site,
        detail: {
          ...(site.detail || {}),
          naverAuto: false,
          naverStatus: 'error',
          naverError: e.message,
          naverAccountId: site.detail?.naverAccountId || naverAccount.id,
        },
      });
    } catch { /* ignore */ }
    return { ok: false, error: e.message, siteUrl };
  }
});

ipcMain.handle('dothome-signup', async (event, options = {}) => {
  const config = loadConfig();
  const { runDothomeSignup } = await import('./lib/dothome-signup.js');
  const sendLog = (line) => event.sender.send('dothome-log', line);
  const { naverAccount, emailLocal, error: mailErr } = resolveDothomeMailAccount(config, options);
  if (!naverAccount) {
    sendLog(`[ERROR] ${mailErr}`);
    return { ok: false, error: mailErr };
  }

  try {
    const out = await runDothomeSignup({
      openaiApiKey: config.openaiApiKey || '',
      yesCaptchaClientKey: (() => {
        const k = String(config.yesCaptchaClientKey || '').trim();
        if (!k) return '';
        if (/^sk-/i.test(k)) return ''; // OpenAI 키 오입력 방지
        return k;
      })(),
      emailLocal,
      naverAccount,
      usedIds: [
        ...(config.dothome?.usedIds || []),
        ...((config.dothome?.accounts || []).map((a) => a.id)),
      ],
      usedFtpIds: [
        ...(config.dothome?.usedFtpIds || []),
        ...((config.dothome?.accounts || []).map((a) => a.ftpId).filter(Boolean)),
      ],
      headless: options.headless != null ? !!options.headless : !!config.headless,
      outputRoot: OUTPUT_ROOT,
      sendLog,
    });

    const signupStage = String(out?.stage || '');
    const signupBeforeAccount = signupStage === 'signup_auth_expired' || signupStage === 'signup_captcha';
    if (out?.account?.id && !signupBeforeAccount) {
      const dh = { ...(config.dothome || {}) };
      const used = new Set([...(dh.usedIds || []), out.account.id]);
      dh.usedIds = [...used];
      if (out.account.ftpId || out.usedFtpId) {
        const ftpUsed = new Set([...(dh.usedFtpIds || []), out.account.ftpId || out.usedFtpId]);
        dh.usedFtpIds = [...ftpUsed];
      }
      dh.accounts = [...(dh.accounts || []), out.account];
      dh.hostId = out.account.id;
      dh.hostPw = out.account.pw;
      dh.emailLocal = options.emailLocal || dh.emailLocal || '';
      if (options.mailKakaoId || options.mailNaverId) {
        dh.mailKakaoId = String(options.mailKakaoId || options.mailNaverId).trim();
      }
      if (options.mailKakaoPw || options.mailNaverPw) {
        dh.mailKakaoPw = String(options.mailKakaoPw || options.mailNaverPw).trim();
      }
      // 구버전 키 호환 유지
      if (dh.mailKakaoId) dh.mailNaverId = String(dh.mailKakaoId).replace(/@.*$/, '');
      if (dh.mailKakaoPw) dh.mailNaverPw = dh.mailKakaoPw;
      config.dothome = dh;
      saveConfig(config);
      try {
        const { entryFromDothomeAccount } = await import('./lib/sites-registry.js');
        const siteEntry = entryFromDothomeAccount(out.account);
        if (siteEntry) out.createdSites = await upsertCreatedSite(siteEntry);
      } catch (e) {
        sendLog(`[WARN] 생성 사이트 목록 저장 실패: ${e.message}`);
      }
    }
    return out;
  } catch (e) {
    sendLog(`[ERROR] ${e.message}`);
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('dothome-signup-stop', async () => {
  const { requestDothomeSignupCancel } = await import('./lib/dothome-signup.js');
  requestDothomeSignupCancel();
  return { ok: true };
});

/**
 * 닷홈 메일 인증용 계정 — 닷홈 탭 카카오 메일 입력값만 사용 (설정 탭 서치어드바이저 계정과 분리)
 */
function resolveDothomeMailAccount(config, options = {}) {
  const dh = config.dothome || {};
  const emailLocal = String(options.emailLocal || dh.emailLocal || '').trim().replace(/@.*$/, '');
  const id = String(
    options.mailKakaoId || options.mailNaverId || dh.mailKakaoId || dh.mailNaverId || emailLocal || '',
  ).trim();
  const pw = String(
    options.mailKakaoPw || options.mailNaverPw || dh.mailKakaoPw || dh.mailNaverPw || '',
  ).trim();
  if (!id || !pw) {
    return {
      naverAccount: null,
      emailLocal,
      error: '닷홈 탭에 카카오 메일 아이디·비밀번호를 입력하세요. (설정 탭 계정은 서치어드바이저 전용)',
    };
  }
  return {
    naverAccount: { id, pw },
    emailLocal: emailLocal || String(id).replace(/@.*$/, ''),
  };
}

/** @deprecated 이름 호환 — 메일 계정은 resolveDothomeMailAccount 사용 */
function resolveDothomeNaverAccount(config, emailLocal = '') {
  return resolveDothomeMailAccount(config, { emailLocal });
}

ipcMain.handle('dothome-mail-session-status', async () => {
  const {
    getDothomeMailSessionStatus,
    reviveDothomeMailSession,
    setDothomeMailProfileDir,
  } = await import('./lib/dothome-kakao-mail-session.js');
  setDothomeMailProfileDir(path.join(app.getPath('userData'), 'chrome-dothome-mail'));
  const cur = getDothomeMailSessionStatus();
  if (!cur.loggedIn) {
    try {
      await reviveDothomeMailSession({ headless: false });
    } catch { /* ignore */ }
  }
  const st = getDothomeMailSessionStatus();
  broadcastDothomeMailSession(st);
  return st;
});

ipcMain.handle('dothome-mail-session-login', async (event, options = {}) => {
  const config = loadConfig();
  const sendLog = (line) => event.sender.send('dothome-log', line);
  const { naverAccount, emailLocal, error: mailErr } = resolveDothomeMailAccount(config, options);
  if (!naverAccount?.id || !naverAccount?.pw) {
    return { ok: false, error: mailErr || '닷홈 탭에 카카오 메일 아이디·비밀번호를 입력하세요.' };
  }

  const {
    startDothomeMailLogin,
    setDothomeMailProfileDir,
    getDothomeMailSessionStatus,
  } = await import('./lib/dothome-kakao-mail-session.js');
  setDothomeMailProfileDir(path.join(app.getPath('userData'), 'chrome-dothome-mail'));

  try {
    // 설정에 저장
    const dh = { ...(config.dothome || {}) };
    dh.emailLocal = emailLocal || dh.emailLocal || '';
    dh.mailKakaoId = naverAccount.id;
    dh.mailKakaoPw = naverAccount.pw;
    dh.mailNaverId = String(naverAccount.id).replace(/@.*$/, '');
    dh.mailNaverPw = naverAccount.pw;
    config.dothome = dh;
    saveConfig(config);

    sendLog(`[DOTHOME-MAIL] 카카오 로그인 요청: ${naverAccount.id}${emailLocal && emailLocal !== String(naverAccount.id).replace(/@.*$/, '') ? ` (가입메일 ${emailLocal}@kakao.com)` : ''} · 닷홈 탭 계정`);
    const st = await startDothomeMailLogin({
      mailId: naverAccount.id,
      mailPw: naverAccount.pw,
      headless: false,
      forceRelogin: !!options.forceRelogin,
      scratchDir: path.join(OUTPUT_ROOT, 'dothome-mail-captcha'),
      sendLog,
    });
    broadcastDothomeMailSession(st);
    return { ok: true, ...st };
  } catch (e) {
    sendLog(`[DOTHOME-MAIL][ERROR] ${e.message}`);
    const st = getDothomeMailSessionStatus();
    broadcastDothomeMailSession(st);
    return { ok: false, error: e.message, ...st };
  }
});

ipcMain.handle('dothome-mail-session-close', async () => {
  const { closeDothomeMailSession } = await import('./lib/dothome-kakao-mail-session.js');
  const st = await closeDothomeMailSession();
  broadcastDothomeMailSession(st);
  return { ok: true, ...st };
});

/** 카카오 메일 강제 재로그인 */
ipcMain.handle('dothome-mail-session-relogin', async (event, options = {}) => {
  const config = loadConfig();
  const sendLog = (line) => event.sender.send('dothome-log', line);
  const { naverAccount, error: mailErr } = resolveDothomeMailAccount(config, options);
  if (!naverAccount?.id || !naverAccount?.pw) {
    return { ok: false, error: mailErr || '닷홈 탭에 카카오 메일 아이디·비밀번호를 입력하세요.' };
  }
  const {
    reloginDothomeMailAfterVpn,
    setDothomeMailProfileDir,
  } = await import('./lib/dothome-kakao-mail-session.js');
  setDothomeMailProfileDir(path.join(app.getPath('userData'), 'chrome-dothome-mail'));
  try {
    const st = await reloginDothomeMailAfterVpn({
      mailId: naverAccount.id,
      mailPw: naverAccount.pw,
      scratchDir: path.join(OUTPUT_ROOT, 'dothome-mail-captcha'),
      sendLog,
    });
    broadcastDothomeMailSession(st);
    return { ok: true, ...st };
  } catch (e) {
    sendLog(`[DOTHOME-MAIL][ERROR] 재로그인 실패: ${e.message}`);
    return { ok: false, error: e.message };
  }
});

function findDothomeAccount(config, options = {}) {
  const accounts = Array.isArray(config.dothome?.accounts) ? config.dothome.accounts : [];
  let account = options.account || null;
  if (!account && options.ftpId) {
    account = accounts.find((a) => a?.ftpId === options.ftpId) || null;
  }
  if (!account && options.accountId) {
    account = accounts.find((a) => a?.id === options.accountId) || null;
  }
  return account;
}

function patchDothomeAccount(config, ftpId, patch) {
  const dh = { ...(config.dothome || {}) };
  dh.accounts = (dh.accounts || []).map((a) => {
    if (a?.ftpId && a.ftpId === ftpId) return { ...a, ...patch };
    return a;
  });
  config.dothome = dh;
  saveConfig(config);
  return dh.accounts.find((a) => a.ftpId === ftpId) || null;
}

/** 호스팅 미개통 계정 폐기 — 계정 목록·생성사이트에서 제거 */
async function discardDothomeDeadAccount({ ftpId = '', siteId = '', url = '' } = {}) {
  const ftp = String(ftpId || '').trim();
  const cfg = loadConfig();
  const dh = { ...(cfg.dothome || {}) };
  const before = (dh.accounts || []).length;
  if (ftp) {
    dh.accounts = (dh.accounts || []).filter((a) => String(a?.ftpId || '') !== ftp);
  }
  cfg.dothome = dh;
  saveConfig(cfg);

  const {
    loadSitesRegistryMeta,
    saveSitesRegistry,
    removeSite,
    rememberDeletedSites,
  } = await import('./lib/sites-registry.js');
  const meta = loadSitesRegistryMeta(CREATED_SITES_PATH);
  let sites = [...(meta.sites || [])];
  const urlKey = String(url || '').replace(/\/$/, '').toLowerCase();
  const hostKey = ftp ? `${ftp.toLowerCase()}.dothome.co.kr` : '';
  const toRemove = sites.filter((s) => {
    if (s.provider !== 'dothome') return false;
    if (siteId && s.id === String(siteId)) return true;
    if (ftp && String(s.detail?.ftpId || '') === ftp) return true;
    if (ftp && String(s.name || '') === ftp) return true;
    if (hostKey && String(s.url || '').toLowerCase().includes(hostKey)) return true;
    if (urlKey && String(s.url || '').replace(/\/$/, '').toLowerCase() === urlKey) return true;
    return false;
  });
  let deletedKeys = meta.deletedKeys;
  for (const t of toRemove) {
    deletedKeys = rememberDeletedSites(deletedKeys, [t]);
    sites = removeSite(sites, t.id);
  }
  const createdSites = saveSitesRegistry(CREATED_SITES_PATH, sites, { deletedKeys });
  return {
    ok: true,
    ftpId: ftp,
    removedAccounts: Math.max(0, before - (dh.accounts || []).length),
    removedSites: toRemove.length,
    createdSites,
    dothomeAccounts: dh.accounts || [],
  };
}

ipcMain.handle('dothome-discard-account', async (_event, options = {}) => {
  try {
    return await discardDothomeDeadAccount(options || {});
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('dothome-seo-generate', async (event, options = {}) => {
  const config = loadConfig();
  const { generateDothomeSeoSite } = await import('./lib/dothome-seo-site.js');
  const sendLog = (line) => event.sender.send('dothome-log', line);
  const account = findDothomeAccount(config, options);
  if (!account?.ftpId) {
    return { ok: false, error: '계정을 찾을 수 없습니다. FTP 아이디가 있는 계정이 필요합니다.' };
  }

  const keyword = String(options.keyword || config.dothome?.keyword || '').trim();
  const imageDir = String(options.imageDir || config.dothome?.imageDir || '').trim();
  const externalUrl = String(options.externalUrl || config.dothome?.externalUrl || '').trim();
  const phoneDisplay = String(options.phoneDisplay || config.dothome?.phone || '010-6338-7124').trim();
  const cursorApiKey = String(options.cursorApiKey || config.cursorApiKey || '').trim();
  const googleVerifyFile = String(options.googleVerifyFile || config.dothome?.googleVerifyFile || '').trim();

  try {
    const out = await generateDothomeSeoSite({
      ftpId: account.ftpId,
      keyword,
      phoneDisplay,
      externalUrl,
      imageDir,
      cursorApiKey,
      googleVerifyFile,
      sendLog,
    });
    const dh = { ...(config.dothome || {}) };
    dh.keyword = keyword;
    dh.imageDir = imageDir;
    dh.externalUrl = externalUrl;
    dh.phone = phoneDisplay;
    dh.googleVerifyFile = googleVerifyFile;
    config.dothome = dh;
    const generatedAt = new Date().toISOString();
    const acc = patchDothomeAccount(config, account.ftpId, {
      url: out.siteUrl,
      siteDir: out.siteDir,
      keyword,
      generatedAt,
    });
    let createdSites;
    try {
      const { entryFromDothomeAccount } = await import('./lib/sites-registry.js');
      const siteEntry = entryFromDothomeAccount(acc || account, {
        url: out.siteUrl,
        siteDir: out.siteDir,
        keyword,
        generatedAt,
      });
      if (siteEntry) createdSites = await upsertCreatedSite(siteEntry);
    } catch (e) {
      sendLog(`[WARN] 생성 사이트 목록 저장 실패: ${e.message}`);
    }
    return { ...out, ok: true, account: acc, createdSites };
  } catch (e) {
    sendLog(`[ERROR] ${e.message}`);
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('dothome-check-hosting', async (_event, options = {}) => {
  const { checkDothomeHostingReady } = await import('./lib/dothome-deploy.js');
  const ftpId = String(options.ftpId || options.host || options.url || '').trim();
  const result = await checkDothomeHostingReady(ftpId);
  // 생성사이트 detail에 결과 반영
  let createdSites = null;
  try {
    const createdId = String(options.createdSiteId || '').trim();
    const { loadSitesRegistry } = await import('./lib/sites-registry.js');
    const sites = loadSitesRegistry(CREATED_SITES_PATH);
    const hostKey = String(result.host || '').toLowerCase();
    const site = (createdId && sites.find((s) => s.id === createdId))
      || sites.find((s) => s.provider === 'dothome' && (
        String(s.detail?.ftpId || '').toLowerCase() === String(options.ftpId || '').toLowerCase()
        || String(s.url || '').toLowerCase().includes(hostKey)
        || String(s.name || '').toLowerCase() === String(options.ftpId || '').toLowerCase()
      ));
    if (site) {
      createdSites = await upsertCreatedSite({
        ...site,
        detail: {
          ...(site.detail || {}),
          hostingStatus: result.status,
          hostingOk: !!result.ok,
          hostingIp: result.ip || '',
          hostingError: result.error || '',
          hostingTip: result.tip || '',
          hostingCheckedAt: new Date().toISOString(),
        },
      });
      const cfg = loadConfig();
      const ftp = String(site.detail?.ftpId || options.ftpId || site.name || '').trim();
      if (ftp) {
        patchDothomeAccount(cfg, ftp, {
          hostingStatus: result.status,
          hostingOk: !!result.ok,
          hostingIp: result.ip || '',
          hostingError: result.error || '',
          hostingCheckedAt: new Date().toISOString(),
        });
      }
    }
  } catch { /* ignore */ }
  return { ...result, createdSites };
});

ipcMain.handle('dothome-deploy', async (event, options = {}) => {
  const config = loadConfig();
  const { deployDothomeSite, resolveSiteUrl } = await import('./lib/dothome-deploy.js');
  const sendLog = (line) => event.sender.send('dothome-log', line);

  const account = findDothomeAccount(config, options);
  if (!account) {
    return { ok: false, error: '배포할 계정을 찾을 수 없습니다. 생성된 계정에서 선택하세요.' };
  }

  const ftpHost = String(options.ftpHost || config.dothome?.ftpHost || '').trim();
  const keyword = String(options.keyword || config.dothome?.keyword || account.keyword || '').trim();
  const imageDir = String(options.imageDir || config.dothome?.imageDir || '').trim();
  const externalUrl = String(options.externalUrl || config.dothome?.externalUrl || '').trim();
  const phoneDisplay = String(options.phoneDisplay || config.dothome?.phone || '010-6338-7124').trim();
  const cursorApiKey = String(options.cursorApiKey || config.cursorApiKey || '').trim();
  const googleVerifyFile = String(options.googleVerifyFile || config.dothome?.googleVerifyFile || '').trim();
  const zipPath = String(options.zipPath || options.sourcePath || '').trim();
  const useZip = !!zipPath;
  // ZIP이면 AI 생성 생략. ZIP 없고 generate 기본 true.
  const generate = useZip ? false : (options.generate !== false);
  const registerNaver = options.registerNaver !== false;
  const siteDir = String(options.siteDir || account.siteDir || '').trim();
  const lockNaverAccount = !!options.lockNaverAccount;
  const lockedId = String(options.naverAccount?.id || '').trim();
  const lockedPw = String(options.naverAccount?.pw || '').trim();
  const naverAccount = lockNaverAccount
    ? (lockedId && lockedPw
      ? { id: lockedId, pw: lockedPw, siteCount: options.naverAccount?.siteCount ?? null }
      : null)
    : pickNaverAccountForDothome(config, options);

  try {
    if (registerNaver && !naverAccount) {
      return {
        ok: false,
        error: lockNaverAccount
          ? '로그인된 네이버 아이디로 배포할 수 없습니다.\n우측 상단에서 로그인한 뒤, 설정 탭에 그 아이디의 비밀번호가 있는지 확인하세요.'
          : '생성 후 배포에는 네이버 서치어드바이저 등록이 포함됩니다.\n설정 탭에 네이버 계정(아이디/비밀번호)을 등록하세요.',
      };
    }

    const out = await deployDothomeSite({
      account,
      siteDir: generate && !useZip ? '' : siteDir,
      zipPath,
      generate,
      keyword,
      phoneDisplay,
      externalUrl,
      imageDir,
      cursorApiKey,
      googleVerifyFile,
      ftpHost,
      registerNaver,
      naverAccount,
      naverAccounts: config.naverAccounts || [],
      lockNaverAccount,
      openaiApiKey: config.openaiApiKey || '',
      yesCaptchaClientKey: config.yesCaptchaClientKey || '',
      headless: !!config.headless,
      metaInjectOnly: !!config.metaInjectOnly,
      outputRoot: OUTPUT_ROOT,
      sendLog,
    });

    const siteUrl = out.siteUrl || `${resolveSiteUrl(account, { https: true })}/`;
    const dh = { ...(config.dothome || {}) };
    dh.keyword = keyword;
    dh.imageDir = imageDir;
    dh.externalUrl = externalUrl;
    dh.phone = phoneDisplay;
    dh.ftpHost = ftpHost;
    dh.googleVerifyFile = googleVerifyFile;
    // 사용한 ZIP은 목록에서 제거 (성공 폴더로 이동된 경로 반영)
    if (useZip && Array.isArray(dh.deploySources)) {
      const fromKey = zipPath.toLowerCase();
      const toKey = String(out.movedZip?.to || '').toLowerCase();
      dh.deploySources = dh.deploySources.filter((s) => {
        const p = String(s?.path || '').toLowerCase();
        return p && p !== fromKey && p !== toKey;
      });
    }
    config.dothome = dh;
    const deployedAt = new Date().toISOString();
    const acc = patchDothomeAccount(config, account.ftpId, {
      url: siteUrl,
      deployedAt,
      siteDir: out.siteDir || account.siteDir,
      keyword: useZip ? (keyword || path.basename(zipPath, '.zip')) : keyword,
      cms: 'none',
      sourcePath: out.sourcePath || zipPath || '',
      sourceType: out.sourceType || (useZip ? 'zip' : 'ai'),
      naverStatus: out.naver?.status || '',
      naverMeta: out.naver?.metaContent || '',
      naverError: '',
      naverAccountId: out.naver?.naverAccountId || naverAccount?.id || '',
    });
    saveConfig(config);

    sendLog(`✔ 배포 완료: ${siteUrl}`);
    if (out.naver?.status) sendLog(`✔ 네이버: ${out.naver.status}`);

    let createdSites;
    try {
      const { entryFromDothomeAccount } = await import('./lib/sites-registry.js');
      const siteEntry = entryFromDothomeAccount(acc || account, {
        url: siteUrl,
        siteDir: out.siteDir || account.siteDir,
        keyword: useZip ? (keyword || path.basename(zipPath, '.zip')) : keyword,
        deployedAt,
        naverStatus: out.naver?.status || '',
        naverAccountId: out.naver?.naverAccountId || naverAccount?.id || '',
        sourcePath: out.sourcePath || zipPath || '',
        sourceType: out.sourceType || (useZip ? 'zip' : 'ai'),
      });
      if (siteEntry) createdSites = await upsertCreatedSite(siteEntry);
    } catch (e) {
      sendLog(`[WARN] 생성 사이트 목록 저장 실패: ${e.message}`);
    }
    return { ...out, ok: true, account: acc, createdSites, deploySources: dh.deploySources || [] };
  } catch (e) {
    sendLog(`[ERROR] ${e.message}`);
    const errMsg = e?.message || String(e);
    const failKind = String(e?.failKind || e?.naverStatus || '').toLowerCase();
    const metaMissing = failKind === 'meta_missing'
      || /meta_missing|메타태그|메타\s*태그|찾을\s*수\s*없/i.test(errMsg);
    const accessFail = failKind === 'access_fail'
      || /access_fail|접근\s*실패|응답을\s*받지|Status\s*0/i.test(errMsg);
    const captchaFail = !metaMissing && !accessFail && (
      failKind === 'captcha'
      || /캡챠|captcha|보안절차|수동캡챠/i.test(errMsg)
    );
    const naverStatus = metaMissing ? 'meta_missing'
      : accessFail ? 'access_fail'
      : captchaFail ? 'captcha'
      : 'error';
    // 미개통 폐기는 명시 플래그만 — ENOTFOUND 문자열 매칭 시 FTP 가능 계정도 폐기되는 오판 방지
    const dnsMissing = !!(e?.dnsMissing || e?.code === 'DOTHOME_DNS_MISSING');
    const zipMissing = !!(e?.zipMissing || e?.code === 'ZIP_MISSING'
      || /ZIP 파일이 없습니다/i.test(errMsg));
    const movedZip = e?.movedZip || null;
    const ftpOk = !!e?.ftpOk;
    // FTP까지 성공해 ZIP이 「성공」으로 옮겨진 경우 — 대기열에서 제거
    let deploySources = Array.isArray(config.dothome?.deploySources)
      ? config.dothome.deploySources
      : [];
    if (useZip && (movedZip || ftpOk)) {
      const fromKey = String(movedZip?.from || zipPath || '').toLowerCase();
      const toKey = String(movedZip?.to || '').toLowerCase();
      const dh = { ...(config.dothome || {}) };
      dh.deploySources = (dh.deploySources || []).filter((s) => {
        const p = String(s?.path || '').toLowerCase();
        return p && p !== fromKey && p !== toKey && p !== zipPath.toLowerCase();
      });
      config.dothome = dh;
      deploySources = dh.deploySources;
      saveConfig(config);
      if (movedZip?.to && !movedZip.skipped) {
        sendLog(`📦 ZIP은 성공 폴더로 이동됨 (네이버 단계 실패): ${path.basename(movedZip.to)}`);
      }
    }
    let createdSites;
    let discarded = null;
    try {
      const { entryFromDothomeAccount } = await import('./lib/sites-registry.js');
      const failUrl = String(e?.siteUrl || `${resolveSiteUrl(account, { https: false })}/`).trim();
      if (dnsMissing) {
        // 미개통 계정은 목록에 남기지 않고 즉시 폐기
        sendLog(`🗑 호스팅 미개통 — 계정 폐기: ${account.ftpId} (새로 가입하세요)`);
        discarded = await discardDothomeDeadAccount({
          ftpId: account.ftpId,
          url: failUrl,
        });
        createdSites = discarded?.createdSites;
      } else {
        const siteEntry = entryFromDothomeAccount(account, {
          url: failUrl,
          siteDir: e?.siteDir || account.siteDir || options.siteDir || '',
          keyword: keyword || account.keyword || '',
          sourcePath: e?.sourcePath || movedZip?.to || zipPath || account.sourcePath || '',
          sourceType: useZip ? 'zip' : (account.sourceType || 'ai'),
          naverStatus,
          naverError: errMsg,
          naverAccountId: naverAccount?.id || account.naverAccountId || '',
          hostingStatus: account.hostingStatus || '',
          hostingOk: account.hostingOk,
          from: 'dothome-deploy-fail',
        });
        if (siteEntry) {
          createdSites = await upsertCreatedSite(siteEntry);
          patchDothomeAccount(config, account.ftpId, {
            naverStatus,
            naverError: errMsg,
            naverAccountId: naverAccount?.id || account.naverAccountId || '',
            siteDir: e?.siteDir || account.siteDir || '',
            sourcePath: e?.sourcePath || movedZip?.to || zipPath || account.sourcePath || '',
            sourceType: useZip ? 'zip' : (account.sourceType || 'ai'),
          });
        }
      }
    } catch { /* ignore */ }
    return {
      ok: false,
      error: errMsg,
      createdSites,
      movedZip,
      deploySources,
      ftpOk,
      dnsMissing,
      zipMissing,
      discarded,
      ftpId: account.ftpId,
      naverStatus,
      failKind: failKind || naverStatus,
    };
  }
});

ipcMain.handle('cloudflare-save-site', async (event, project = {}) => {
  const config = loadConfig();
  const { entryFromCloudflare } = await import('./lib/sites-registry.js');
  const entry = entryFromCloudflare({
    ...project,
    accountId: project.accountId || config.cloudflare?.accountId || '',
    brand: project.brand || config.cloudflare?.brand || '',
    phone: project.phone || config.cloudflare?.phone || '',
  });
  if (!entry) return { ok: false, error: '프로젝트명이 없습니다.' };

  const cf = { ...(config.cloudflare || {}) };
  const sites = Array.isArray(cf.sites) ? [...cf.sites] : [];
  const idx = sites.findIndex((s) => String(s.name || '').toLowerCase() === entry.name.toLowerCase());
  const row = {
    name: entry.name,
    url: entry.url,
    status: entry.status,
    createdAt: idx >= 0 ? (sites[idx].createdAt || entry.createdAt) : entry.createdAt,
    accountId: entry.detail.accountId || '',
    brand: entry.detail.brand || '',
    phone: entry.detail.phone || '',
    notes: entry.detail.notes || '',
    sourcePath: entry.detail.sourcePath || '',
    sourceType: entry.detail.sourceType || '',
    naverStatus: entry.detail.naverStatus || '',
    naverAccountId: entry.detail.naverAccountId || '',
    title: entry.detail.title || '',
    h1: entry.detail.h1 || '',
  };
  if (idx >= 0) sites[idx] = { ...sites[idx], ...row };
  else sites.unshift(row);
  cf.sites = sites;
  config.cloudflare = cf;
  saveConfig(config);

  const createdSites = await upsertCreatedSite(entry);
  return { ok: true, site: entry, createdSites };
});

ipcMain.handle('cloudflare-deploy-zip', async (event, options = {}) => {
  const config = loadConfig();
  const { deployCloudflareZipSite } = await import('./lib/cloudflare-deploy.js');
  const sendLog = (line) => event.sender.send('cloudflare-log', line);

  const accountId = String(options.accountId || config.cloudflare?.accountId || '').trim();
  const apiToken = String(options.apiToken || config.cloudflare?.apiToken || '').trim();
  const zipPath = String(options.zipPath || options.sourcePath || '').trim();
  const projectName = String(options.projectName || options.name || '').trim();
  const registerNaver = options.registerNaver !== false;
  const reuseProject = !!options.reuseProject;
  const naverAccount = pickNaverAccountForDothome(config, options);

  if (!accountId || !apiToken) {
    return {
      ok: false,
      error: 'Cloudflare Account ID와 API Token이 필요합니다.\nCF 탭에서 입력하세요.\n토큰 권한: Account · Cloudflare Pages · Edit',
    };
  }
  if (!zipPath) {
    return { ok: false, error: '배포할 ZIP 경로가 없습니다.' };
  }
  if (registerNaver && !naverAccount) {
    return {
      ok: false,
      error: '네이버 서치어드바이저 등록이 포함됩니다.\n설정 탭에 네이버 계정(아이디/비밀번호)을 등록하세요.',
    };
  }

  try {
    const out = await deployCloudflareZipSite({
      zipPath,
      projectName,
      accountId,
      apiToken,
      registerNaver,
      reuseProject,
      naverAccount,
      naverAccounts: config.naverAccounts || [],
      openaiApiKey: config.openaiApiKey || '',
      yesCaptchaClientKey: config.yesCaptchaClientKey || '',
      headless: !!config.headless,
      metaInjectOnly: !!config.metaInjectOnly,
      outputRoot: OUTPUT_ROOT,
      sendLog,
    });

    const siteUrl = String(out.siteUrl || '').replace(/\/?$/, '/');
    const deployedAt = new Date().toISOString();
    const cf = { ...(config.cloudflare || {}) };
    cf.accountId = accountId;
    cf.apiToken = apiToken;
    if (Array.isArray(cf.deploySources)) {
      const fromKey = zipPath.toLowerCase();
      const toKey = String(out.movedZip?.to || '').toLowerCase();
      cf.deploySources = cf.deploySources.filter((s) => {
        const p = String(s?.path || '').toLowerCase();
        return p && p !== fromKey && p !== toKey;
      });
    }
    const sites = Array.isArray(cf.sites) ? [...cf.sites] : [];
    const siteRow = {
      name: out.projectName,
      url: siteUrl,
      status: 'deployed',
      createdAt: deployedAt,
      accountId,
      sourcePath: out.sourcePath || zipPath,
      sourceType: 'zip',
      naverStatus: out.naver?.status || '',
      naverAccountId: out.naver?.naverAccountId || naverAccount?.id || '',
      deployedAt,
    };
    const sIdx = sites.findIndex((s) => String(s.name || '').toLowerCase() === String(out.projectName).toLowerCase());
    if (sIdx >= 0) sites[sIdx] = { ...sites[sIdx], ...siteRow };
    else sites.unshift(siteRow);
    cf.sites = sites;
    config.cloudflare = cf;
    saveConfig(config);

    sendLog(`✔ Pages 배포 완료: ${siteUrl}`);
    if (out.naver?.status) sendLog(`✔ 네이버: ${out.naver.status}`);

    let createdSites;
    try {
      const { entryFromCloudflare } = await import('./lib/sites-registry.js');
      const siteEntry = entryFromCloudflare({
        name: out.projectName,
        url: siteUrl,
        status: 'deployed',
        accountId,
        siteDir: out.siteDir || '',
        sourcePath: out.sourcePath || zipPath,
        sourceType: 'zip',
        naverStatus: out.naver?.status || '',
        naverAccountId: out.naver?.naverAccountId || naverAccount?.id || '',
        deployedAt,
        from: 'cloudflare-deploy-zip',
      });
      if (siteEntry) createdSites = await upsertCreatedSite(siteEntry);
    } catch (e) {
      sendLog(`[WARN] 생성 사이트 목록 저장 실패: ${e.message}`);
    }
    return {
      ...out,
      ok: true,
      createdSites,
      deploySources: cf.deploySources || [],
    };
  } catch (e) {
    sendLog(`[ERROR] ${e.message}`);
    const errMsg = e?.message || String(e);
    const failKind = String(e?.failKind || e?.naverStatus || '').toLowerCase();
    const metaMissing = failKind === 'meta_missing'
      || /meta_missing|메타태그|메타\s*태그|찾을\s*수\s*없/i.test(errMsg);
    const accessFail = failKind === 'access_fail'
      || /access_fail|접근\s*실패|응답을\s*받지|Status\s*0/i.test(errMsg);
    const captchaFail = !metaMissing && !accessFail && (
      failKind === 'captcha'
      || /캡챠|captcha|보안절차|수동캡챠/i.test(errMsg)
    );
    const naverStatus = metaMissing ? 'meta_missing'
      : accessFail ? 'access_fail'
      : captchaFail ? 'captcha'
      : 'error';
    const zipMissing = !!(e?.zipMissing || e?.code === 'ZIP_MISSING'
      || /ZIP 파일이 없습니다/i.test(errMsg));
    const movedZip = e?.movedZip || null;
    const deployOk = !!e?.deployOk;
    const projectNameOut = String(e?.projectName || projectName || '').trim();

    let deploySources = Array.isArray(config.cloudflare?.deploySources)
      ? config.cloudflare.deploySources
      : [];
    if ((movedZip || deployOk) && Array.isArray(config.cloudflare?.deploySources)) {
      const fromKey = String(movedZip?.from || zipPath || '').toLowerCase();
      const toKey = String(movedZip?.to || '').toLowerCase();
      const cf = { ...(config.cloudflare || {}) };
      cf.deploySources = (cf.deploySources || []).filter((s) => {
        const p = String(s?.path || '').toLowerCase();
        return p && p !== fromKey && p !== toKey && p !== zipPath.toLowerCase();
      });
      config.cloudflare = cf;
      deploySources = cf.deploySources;
      saveConfig(config);
    }

    let createdSites;
    try {
      if (projectNameOut || e?.siteUrl) {
        const { entryFromCloudflare } = await import('./lib/sites-registry.js');
        const siteEntry = entryFromCloudflare({
          name: projectNameOut || 'cf-unknown',
          url: String(e?.siteUrl || (projectNameOut ? `https://${projectNameOut}.pages.dev/` : '')).trim(),
          status: deployOk ? 'deployed' : 'error',
          accountId,
          siteDir: e?.siteDir || '',
          sourcePath: e?.sourcePath || movedZip?.to || zipPath || '',
          sourceType: 'zip',
          naverStatus,
          naverError: errMsg,
          naverAccountId: naverAccount?.id || '',
          deployedAt: deployOk ? new Date().toISOString() : '',
          from: 'cloudflare-deploy-fail',
        });
        if (siteEntry) createdSites = await upsertCreatedSite(siteEntry);
      }
    } catch { /* ignore */ }

    return {
      ok: false,
      error: errMsg,
      createdSites,
      movedZip,
      deploySources,
      deployOk,
      zipMissing,
      projectName: projectNameOut,
      naverStatus,
      failKind: failKind || naverStatus,
    };
  }
});

let vercelLoginWindow = null;

function openVercelLoginWindow(url) {
  if (vercelLoginWindow && !vercelLoginWindow.isDestroyed()) {
    vercelLoginWindow.loadURL(url);
    vercelLoginWindow.focus();
    return;
  }
  vercelLoginWindow = new BrowserWindow({
    width: 980,
    height: 760,
    title: 'Vercel 로그인',
    autoHideMenuBar: true,
    webPreferences: { partition: 'persist:vercel-login' },
  });
  vercelLoginWindow.on('closed', () => { vercelLoginWindow = null; });
  vercelLoginWindow.loadURL(url);
}

function upsertVercelAccount(config, account) {
  const vercel = { ...(config.vercel || {}) };
  const accounts = Array.isArray(vercel.accounts) ? [...vercel.accounts] : [];
  const idx = accounts.findIndex((a) => a?.userId && a.userId === account.userId);
  if (idx >= 0) accounts[idx] = { ...accounts[idx], ...account };
  else accounts.push(account);
  vercel.accounts = accounts;
  vercel.activeUserId = account.userId || vercel.activeUserId || '';
  config.vercel = vercel;
  saveConfig(config);
  return vercel;
}

ipcMain.handle('vercel-login', async (event) => {
  const { startVercelDeviceLogin, refreshVercelAccount, publicVercelAccount } = await import('./lib/vercel-deploy.js');
  const sendLog = (line) => event.sender.send('vercel-log', line);
  const configDir = path.join(app.getPath('userData'), 'vercel-cli', `login-${Date.now()}`);
  sendLog('Vercel 로그인 창을 엽니다. 올릴 계정으로 승인하세요.');
  try {
    const raw = await startVercelDeviceLogin({
      configDir,
      onVisit: (url) => {
        sendLog(url);
        openVercelLoginWindow(url);
      },
    });
    let account = await refreshVercelAccount({
      token: raw.token,
      refreshToken: raw.refreshToken || '',
      expiresAt: raw.expiresAt || 0,
      userId: raw.userId,
      teamId: raw.teamId,
      configDir,
      deployDay: '',
      deployCount: 0,
      projectCount: 0,
    });
    const config = loadConfig();
    const vercel = upsertVercelAccount(config, account);
    const pub = publicVercelAccount(account);
    sendLog(`✔ Vercel 로그인: ${pub.teamSlug || pub.username} · 프로젝트 ${pub.projectCount}/100 · 오늘 ${pub.deployCount}/100`);
    if (pub.full) sendLog('이 계정은 한도에 도달했습니다. 다음 아이디로 로그인하세요.');
    if (vercelLoginWindow && !vercelLoginWindow.isDestroyed()) vercelLoginWindow.close();
    return { ok: true, account: pub, vercel };
  } catch (e) {
    sendLog(`[ERROR] Vercel 로그인: ${e.message}`);
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('vercel-account-status', async () => {
  const { refreshVercelAccount, publicVercelAccount, pickVercelAccount } = await import('./lib/vercel-deploy.js');
  const config = loadConfig();
  const accounts = Array.isArray(config.vercel?.accounts) ? config.vercel.accounts : [];
  const next = [];
  for (const account of accounts) {
    if (!account?.token) continue;
    try {
      next.push(await refreshVercelAccount(account));
    } catch {
      next.push(account);
    }
  }
  const vercel = { ...(config.vercel || {}), accounts: next };
  const active = pickVercelAccount(next, vercel.activeUserId);
  vercel.activeUserId = active?.userId || vercel.activeUserId || '';
  config.vercel = vercel;
  saveConfig(config);
  return {
    ok: true,
    vercel,
    active: publicVercelAccount(active),
    accounts: next.map(publicVercelAccount).filter(Boolean),
  };
});

ipcMain.handle('vercel-deploy-zip', async (event, options = {}) => {
  const config = loadConfig();
  const {
    deployVercelZipSite,
    pickVercelAccount,
    publicVercelAccount,
    todayKey,
  } = await import('./lib/vercel-deploy.js');
  const sendLog = (line) => event.sender.send('vercel-log', line);
  const zipPath = String(options.zipPath || '').trim();
  const registerNaver = options.registerNaver !== false;
  const naverAccount = pickNaverAccountForDothome(config, options);
  let account = pickVercelAccount(config.vercel?.accounts || [], config.vercel?.activeUserId || '');
  if (!account) {
    return {
      ok: false,
      needLogin: true,
      error: '사용할 Vercel 계정이 없습니다. 로그인하거나, 한도에 걸린 계정이면 다음 아이디로 로그인하세요.',
    };
  }
  if (!zipPath) return { ok: false, error: '배포할 ZIP 경로가 없습니다.' };
  if (registerNaver && !naverAccount) {
    return { ok: false, error: '설정 탭에 네이버 계정(아이디/비밀번호)을 등록하세요.' };
  }

  const bump = (userId, { project = false, deploy = false } = {}) => {
    const fresh = loadConfig();
    const vercel = { ...(fresh.vercel || {}) };
    vercel.accounts = (vercel.accounts || []).map((a) => {
      if (a.userId !== userId) return a;
      const day = a.deployDay === todayKey() ? Number(a.deployCount) || 0 : 0;
      return {
        ...a,
        token: account.token || a.token,
        refreshToken: account.refreshToken || a.refreshToken || '',
        expiresAt: account.expiresAt || a.expiresAt || 0,
        deployDay: todayKey(),
        deployCount: deploy ? day + 1 : day,
        projectCount: project ? (Number(a.projectCount) || 0) + 1 : (Number(a.projectCount) || 0),
      };
    });
    fresh.vercel = vercel;
    saveConfig(fresh);
    return vercel;
  };

  try {
    const out = await deployVercelZipSite({
      zipPath,
      projectName: String(options.projectName || '').trim(),
      account,
      registerNaver,
      naverAccount,
      naverAccounts: config.naverAccounts || [],
      openaiApiKey: config.openaiApiKey || '',
      yesCaptchaClientKey: config.yesCaptchaClientKey || '',
      headless: !!config.headless,
      outputRoot: OUTPUT_ROOT,
      sendLog,
    });
    const vercel = bump(account.userId, { project: true, deploy: true });
    const siteUrl = String(out.siteUrl || '').replace(/\/?$/, '/');
    const deployedAt = new Date().toISOString();
    const fromKey = zipPath.toLowerCase();
    const toKey = String(out.movedZip?.to || '').toLowerCase();
    vercel.deploySources = (Array.isArray(vercel.deploySources) ? vercel.deploySources : [])
      .filter((s) => {
        const p = String(s?.path || '').toLowerCase();
        return p && p !== fromKey && p !== toKey;
      });
    const latest = loadConfig();
    latest.vercel = { ...latest.vercel, ...vercel, accounts: vercel.accounts };
    saveConfig(latest);

    let createdSites;
    try {
      const { entryFromVercel } = await import('./lib/sites-registry.js');
      const siteEntry = entryFromVercel({
        name: out.projectName,
        url: siteUrl,
        status: 'deployed',
        accountId: account.userId,
        vercelUser: account.username || account.teamSlug || '',
        teamSlug: account.teamSlug || '',
        siteDir: out.siteDir || '',
        sourcePath: out.movedZip?.to || out.sourcePath || zipPath,
        sourceType: 'zip',
        naverStatus: out.naverStatus || '',
        naverError: out.naverStatus === 'success' ? '' : (out.naverError || ''),
        naverAccountId: naverAccount?.id || '',
        naverFile: out.naverFile?.fileName || '',
        deployedAt,
        from: 'vercel-deploy-zip',
      });
      if (siteEntry) createdSites = await upsertCreatedSite(siteEntry);
    } catch (e) {
      sendLog(`[WARN] 생성 사이트 목록 저장 실패: ${e.message}`);
    }
    return {
      ok: true,
      ...out,
      account: publicVercelAccount((vercel.accounts || []).find((a) => a.userId === account.userId)),
      createdSites,
      deploySources: vercel.deploySources || [],
      vercel,
    };
  } catch (e) {
    sendLog(`[ERROR] ${e.message}`);
    let vercel = config.vercel || {};
    if (e?.reservedProject) {
      vercel = bump(e.vercelUserId || account.userId, { project: true, deploy: false });
    }
    const needLogin = e?.code === 'VERCEL_LOGIN' || e?.code === 'VERCEL_ACCOUNT_FULL';
    let createdSites;
    try {
      if (e?.reservedProject) {
        const { entryFromVercel } = await import('./lib/sites-registry.js');
        const siteEntry = entryFromVercel({
          name: e.reservedProject,
          url: `https://${e.reservedProject}.vercel.app/`,
          status: 'error',
          accountId: account.userId,
          vercelUser: account.username || account.teamSlug || '',
          teamSlug: account.teamSlug || '',
          sourcePath: zipPath,
          sourceType: 'zip',
          naverStatus: 'error',
          naverError: e.message,
          naverAccountId: naverAccount?.id || '',
          from: 'vercel-deploy-fail',
        });
        if (siteEntry) createdSites = await upsertCreatedSite(siteEntry);
      }
    } catch { /* ignore */ }
    return {
      ok: false,
      error: e.message,
      needLogin,
      createdSites,
      vercel,
      deploySources: vercel.deploySources || [],
      zipMissing: e?.code === 'ZIP_MISSING',
    };
  }
});
