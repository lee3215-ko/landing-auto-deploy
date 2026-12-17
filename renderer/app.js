let config = {};
let savedResults = [];
let createdSites = [];
let sitesFilter = 'all';
let deployFolderPath = '';
let deploySources = [];
let generatedTokens = [];
let activeGenAccountIdx = -1;
let tokenGenRunning = false;
let tokenGenWaitingLogin = false;
let crawledUrls = []; // flat list for display/copy (derived)
let crawlBatches = []; // [{ homeUrl, urls }] — 내부 URL 크롤(선택)
let crawlSiteStatus = []; // [{ url, status, message, at }] — 웹페이지 수집 진행
let naverCollectRunning = false;
/** URL 수집 탭 작업 상태: idle | running | stopped */
let crawlJobState = 'idle';
/** 마지막 작업 종류 — 재시작용: 'crawl' | 'collect' | null */
let crawlLastJob = null;
let urlCrawlRunning = false;
let seoBusy = false;
let seoStopRequested = false;
let seoKeywords = []; // [{kw, slug, cat, folder, custom}]
let seoFolders = [];
let seoCounts = {};
let seoSelected = new Set();
let seoFolder = 'all';
let seoKeywordsLoaded = false;
/** CF / Vercel / 닷홈 ZIP·실행 상태 */
let cfBusy = false;
let cfStopRequested = false;
let cfDeploySources = [];
let vcBusy = false;
let vcDeploySources = [];
let vcStopRequested = false;
let dhBusy = false;
let dhDeploySources = [];
let dhStopRequested = false;
/** 수동캡챠 진행 중 URL — 탭 전환·목록 리렌더 후에도 「수동캡챠 진행중」유지 */
const manualCaptchaBusyUrls = new Set();
/** 닷홈 다시 배포 진행 중 사이트 id */
const dothomeRedeployBusyIds = new Set();
/** 생성 사이트에서 다시 배포로 고른 닷홈 사이트 id */
const selectedRedeployIds = new Set();
const selectedSiteCaptchaIds = new Set();
let sitesAutoCaptchaRunning = false;

function normManualCaptchaUrl(url) {
  return String(url || '').replace(/\/$/, '').toLowerCase().trim();
}

function isManualCaptchaBusy(url) {
  const k = normManualCaptchaUrl(url);
  return !!k && manualCaptchaBusyUrls.has(k);
}

function setManualCaptchaBusy(url, busy) {
  const k = normManualCaptchaUrl(url);
  if (!k) return;
  if (busy) manualCaptchaBusyUrls.add(k);
  else manualCaptchaBusyUrls.delete(k);
}

function isDothomeRedeployBusy(id) {
  return !!id && dothomeRedeployBusyIds.has(String(id));
}

function setDothomeRedeployBusy(id, busy) {
  const k = String(id || '').trim();
  if (!k) return;
  if (busy) dothomeRedeployBusyIds.add(k);
  else dothomeRedeployBusyIds.delete(k);
}

/** @param {{ attrs: string, url: string, cls?: string, title?: string }} opts */
function manualCaptchaButtonHtml({ attrs, url, cls = 'btn btn-primary btn-sm', title = '' }) {
  const busy = isManualCaptchaBusy(url);
  const label = busy ? '수동캡챠 진행중…' : '수동캡챠';
  const disabled = busy ? ' disabled' : '';
  const tip = title || '네이버 창에서 캡챠 수동 입력 → 수집 자동 진행';
  return `<button class="${cls}" type="button" ${attrs}${disabled} title="${escapeHtml(tip)}">${label}</button>`;
}

function dothomeRedeployButtonHtml({
  id, cls = 'btn btn-primary btn-sm', title = '', label = '다시 배포', forceDisabled = false,
}) {
  const busy = isDothomeRedeployBusy(id);
  const text = busy ? '다시 배포중…' : label;
  const disabled = (busy || forceDisabled) ? ' disabled' : '';
  return `<button class="${cls}" type="button" data-sites-action="redeploy-dothome" data-id="${escapeHtml(id)}"${disabled} title="${escapeHtml(title || 'ZIP/로컬/AI로 FTP·네이버 다시 진행')}">${text}</button>`;
}

const PAGE_META = {
  config: { title: '설정', subtitle: 'Netlify 대량 배포 및 네이버 서치어드바이저 자동 등록' },
  'seo-gen': { title: '넷리파이 생성', subtitle: '롱폼 SEO 미리보기 스타일 · 이미지 카드 · Netlify 배포' },
  'cf-pages': { title: 'Cloudflare Pages', subtitle: 'ZIP → Pages 배포 · 네이버 메타·소유확인·사이트맵 수집' },
  vercel: { title: '버셀 생성', subtitle: 'ZIP → 주소 선점 · 네이버 HTML 파일 · Vercel 배포 · 수집' },
  dothome: { title: '닷홈 호스팅 생성', subtitle: '닷홈 회원가입 자동화 · 이후 FTP/사이트 배포' },
  'url-crawl': { title: 'URL 수집', subtitle: '하위 URL 수집 후 네이버 웹페이지 수집 일괄 신청' },
  sites: { title: '생성 사이트', subtitle: 'Netlify · Cloudflare Pages · Vercel · 닷홈 생성 목록 (생성일 포함)' },
  keywords: { title: '통합키워드결과', subtitle: '플랫폼 태그 · 날짜별 타이틀·H1 · ZIP/AI · 인덱싱 확인 · 실패 삭제' },
  results: { title: '배포/등록 결과', subtitle: '저장된 배포 URL 및 네이버 등록 현황' },
  logs: { title: '로그', subtitle: '탭별 실행 로그 · 필터로 구분해서 보기' },
};

/** 로그 탭 채널 */
const LOG_CHANNELS = [
  { id: 'all', label: '전체' },
  { id: 'config', label: '설정' },
  { id: 'seo-gen', label: '넷리파이 생성' },
  { id: 'cf-pages', label: 'Cloudflare' },
  { id: 'vercel', label: '버셀' },
  { id: 'dothome', label: '닷홈' },
  { id: 'url-crawl', label: 'URL 수집' },
  { id: 'sites', label: '생성 사이트' },
  { id: 'results', label: '배포 결과' },
  { id: 'system', label: '시스템' },
];
const LOG_CHANNEL_IDS = new Set(LOG_CHANNELS.map((c) => c.id).filter((id) => id !== 'all'));
const appLogStore = Object.fromEntries([...LOG_CHANNEL_IDS].map((id) => [id, []]));
const MAX_APP_LOG_LINES = 2500;
let logFilterChannel = 'all';
let currentTabName = 'config';

function resolveLogChannel(explicit) {
  if (explicit && LOG_CHANNEL_IDS.has(explicit)) return explicit;
  if (LOG_CHANNEL_IDS.has(currentTabName)) return currentTabName;
  return 'system';
}

function appendAppLog(channel, line) {
  const ch = resolveLogChannel(channel);
  const text = String(line ?? '');
  const entry = { t: Date.now(), channel: ch, line: text };
  if (!appLogStore[ch]) appLogStore[ch] = [];
  appLogStore[ch].push(entry);
  if (appLogStore[ch].length > MAX_APP_LOG_LINES) {
    appLogStore[ch].splice(0, appLogStore[ch].length - MAX_APP_LOG_LINES);
  }
  if (currentTabName === 'logs') renderLogsWindow(entry);
}

function getFilteredLogEntries() {
  if (logFilterChannel === 'all') {
    return Object.keys(appLogStore)
      .flatMap((ch) => appLogStore[ch])
      .sort((a, b) => a.t - b.t);
  }
  return [...(appLogStore[logFilterChannel] || [])];
}

function formatLogEntry(entry) {
  const d = new Date(entry.t);
  const pad = (n) => String(n).padStart(2, '0');
  const ts = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const label = LOG_CHANNELS.find((c) => c.id === entry.channel)?.label || entry.channel;
  if (logFilterChannel === 'all') return `[${ts}] [${label}] ${entry.line}`;
  return `[${ts}] ${entry.line}`;
}

function renderLogChannelTabs() {
  const el = $('logChannelTabs');
  if (!el) return;
  el.innerHTML = LOG_CHANNELS.map((c) => {
    const count = c.id === 'all'
      ? Object.values(appLogStore).reduce((n, arr) => n + arr.length, 0)
      : (appLogStore[c.id]?.length || 0);
    const active = logFilterChannel === c.id ? ' active' : '';
    return `<button type="button" class="log-channel-btn${active}" data-log-channel="${c.id}">${c.label}${count ? ` <span class="log-channel-count">${count}</span>` : ''}</button>`;
  }).join('');
}

function renderLogsWindow(liveEntry = null) {
  const w = $('logsWindow');
  if (!w) return;
  if (liveEntry
    && (logFilterChannel === 'all' || logFilterChannel === liveEntry.channel)
    && w.dataset.rendered === '1') {
    w.textContent += `${formatLogEntry(liveEntry)}\n`;
    w.scrollTop = w.scrollHeight;
    const n = getFilteredLogEntries().length;
    if ($('logsLineCount')) $('logsLineCount').textContent = `${n}줄`;
    renderLogChannelTabs();
    return;
  }
  const entries = getFilteredLogEntries();
  w.textContent = entries.map(formatLogEntry).join('\n') + (entries.length ? '\n' : '');
  w.dataset.rendered = '1';
  w.scrollTop = w.scrollHeight;
  const title = LOG_CHANNELS.find((c) => c.id === logFilterChannel)?.label || '로그';
  if ($('logsChannelTitle')) $('logsChannelTitle').textContent = title;
  if ($('logsLineCount')) $('logsLineCount').textContent = `${entries.length}줄`;
  renderLogChannelTabs();
}

function clearAppLogs(channel = 'all') {
  if (channel === 'all') {
    for (const id of LOG_CHANNEL_IDS) appLogStore[id] = [];
  } else if (appLogStore[channel]) {
    appLogStore[channel] = [];
  }
  const w = $('logsWindow');
  if (w) w.dataset.rendered = '';
  renderLogsWindow();
}

function setLogFilterChannel(id) {
  logFilterChannel = LOG_CHANNELS.some((c) => c.id === id) ? id : 'all';
  const w = $('logsWindow');
  if (w) w.dataset.rendered = '';
  renderLogsWindow();
}

const SITE_PROVIDER_META = {
  netlify: { label: 'Netlify', cls: 'netlify' },
  cloudflare: { label: 'Cloudflare', cls: 'cloudflare' },
  vercel: { label: 'Vercel', cls: 'vercel' },
  dothome: { label: '닷홈', cls: 'dothome' },
};

const SITE_STATUS_META = {
  deployed: { label: '배포됨', cls: 'success' },
  created: { label: '생성됨', cls: 'already' },
  generated: { label: '사이트 생성', cls: 'already' },
  account: { label: '계정만', cls: 'manual' },
  draft: { label: '초안', cls: 'manual' },
  success: { label: '완료', cls: 'success' },
  manual: { label: '수동', cls: 'manual' },
  error: { label: '오류', cls: 'error' },
};

function $(id) { return document.getElementById(id); }

function escapeHtml(s) {
  return (s || '').replace(/[<>"]/g, c => ({ '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function formatDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  const pad = n => n.toString().padStart(2, '0');
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const dateFoldOverride = { sites: new Map(), results: new Map() };
const DATE_WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function dateGroupKey(iso) {
  const d = new Date(iso || 0);
  if (!iso || Number.isNaN(d.getTime())) return '날짜 없음';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

function dateGroupLabel(key, iso) {
  if (key === '날짜 없음') return key;
  const d = new Date(iso || 0);
  if (Number.isNaN(d.getTime())) return key;
  return `${key} (${DATE_WEEKDAYS[d.getDay()]})`;
}

function indexSortRank(value) {
  if (value === true) return 0;
  if (value === false) return 1;
  return 2;
}

function mountDateFolds(container, items, { panel, dateOf, indexedOf, renderItem, onCheck }) {
  const groups = [];
  const index = new Map();
  for (const item of items) {
    const iso = dateOf(item);
    const key = dateGroupKey(iso);
    let group = index.get(key);
    if (!group) {
      group = { key, iso, items: [] };
      index.set(key, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  const newest = groups[0]?.key || '';
  const overrides = dateFoldOverride[panel];
  for (const group of groups) {
    group.items.sort((a, b) => indexSortRank(indexedOf(a)) - indexSortRank(indexedOf(b)));
    const total = group.items.length;
    const indexedN = group.items.filter((item) => indexedOf(item) === true).length;
    const notN = group.items.filter((item) => indexedOf(item) === false).length;
    const details = document.createElement('details');
    details.className = 'date-fold';
    const open = groups.length === 1
      ? true
      : (overrides.has(group.key) ? overrides.get(group.key) : group.key === newest);
    if (open) details.open = true;
    const summary = document.createElement('summary');
    summary.className = 'date-fold-summary';
    summary.innerHTML = `
      <span class="date-fold-date">${escapeHtml(dateGroupLabel(group.key, group.iso))}</span>
      <span class="date-fold-count">총 ${total}</span>
      <span class="date-fold-count indexed">인덱싱 ${indexedN}</span>
      <span class="date-fold-count not">미인덱싱 ${notN}</span>`;
    if (typeof onCheck === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-ghost btn-sm date-fold-check';
      btn.textContent = '인덱싱 확인';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        details.open = true;
        onCheck(group);
      });
      summary.appendChild(btn);
    }
    summary.addEventListener('click', (e) => {
      if (e.target.closest('button')) e.preventDefault();
    });
    const body = document.createElement('div');
    body.className = 'date-fold-body';
    for (const item of group.items) renderItem(body, item);
    details.append(summary, body);
    container.appendChild(details);
    details.addEventListener('toggle', () => {
      overrides.set(group.key, details.open);
    });
  }
}

function parseLines(text) {
  return text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
}

/** Netlify Tokens 목록에서 배포용 토큰·아이디 1개 선택 */
function pickPrimaryNetlifyCreds() {
  const tokens = config.netlifyTokens || [];
  const norm = (t) => (typeof t === 'string' ? { token: t, id: '', used: false } : (t || {}));
  const list = tokens.map(norm);
  // 토큰값 있는 항목 우선, 없어도 아이디만 있으면 로그인용으로 사용
  const withToken = list.filter((t) => (t.token || '').trim());
  const withId = list.filter((t) => (t.id || '').trim());
  const picked = withToken.find((t) => !t.used)
    || withId.find((t) => !t.used)
    || withToken[0]
    || withId[0]
    || list[0];
  if (!picked) return { token: '', id: '' };
  return { token: String(picked.token || '').trim(), id: String(picked.id || '').trim() };
}

/** Netlify 로그인용: Tokens 아이디 (미사용 우선) */
function pickNetlifyLoginId() {
  const tokens = config.netlifyTokens || [];
  const list = tokens.map((t) => (typeof t === 'string' ? { token: t, id: '', used: false } : (t || {})));
  const withId = list.filter((t) => String(t.id || '').trim());
  const picked = withId.find((t) => !t.used) || withId[0];
  return String(picked?.id || '').trim();
}

function renderNetlifyTokens() {
  const el = $('netlifyTokens');
  if (!el) return;
  const visible = (config.netlifyTokens || []).map((t, i) => ({
    t, i, obj: typeof t === 'string' ? { token: t, id: '' } : (t || { token: '', id: '' }),
  }));

  if (!visible.length) {
    el.innerHTML = '<p class="empty-hint">등록된 토큰이 없습니다. 「+ 토큰 추가」로 한 개씩 등록하세요.</p>';
    return;
  }

  el.innerHTML = visible.map(({ t, i, obj }) => {
    const expanded = t.expanded !== false;
    const usedTag = t.used ? '<span class="tag tag-used">다씀</span>' : '';
    const countTag = `<span class="tag tag-count">${t.usedCount || 0}개</span>`;
    const label = obj.id ? obj.id : (obj.token ? `토큰 ${i + 1}` : `빈 토큰 ${i + 1}`);
    return `
    <div class="item ${expanded ? 'expanded' : ''}" data-idx="${i}">
      <div class="item-header">
        <span class="item-title" data-action="toggle-token" data-idx="${i}">${escapeHtml(label)} ${countTag}${usedTag}</span>
        <div style="display:flex;align-items:center;gap:6px;">
          <button type="button" class="btn btn-danger btn-sm" data-action="remove-token" data-idx="${i}">삭제</button>
          <span class="toggle-icon" data-action="toggle-token" data-idx="${i}">${expanded ? '▲' : '▼'}</span>
        </div>
      </div>
      <div class="item-body">
        <div class="token-grid">
          <div class="form-group"><label>토큰</label><input type="password" data-idx="${i}" data-field="token" value="${escapeHtml(obj.token)}" placeholder="nfp_..."></div>
          <div class="form-group"><label>아이디</label><input type="text" data-idx="${i}" data-field="id" value="${escapeHtml(obj.id)}" placeholder="계정 식별명"></div>
        </div>
        <div class="row" style="margin-top:8px;align-items:center;">
          <div class="form-group" style="margin-bottom:0;">
            <label>사용 개수</label>
            <input type="number" data-idx="${i}" data-field="usedCount" value="${t.usedCount || 0}" min="0" style="width:80px;">
          </div>
          <label class="inline-check" style="margin-bottom:6px;">
            <input type="checkbox" data-idx="${i}" data-field="used" ${t.used ? 'checked' : ''}> 크레딧 다씀
          </label>
        </div>
      </div>
    </div>`;
  }).join('');
}

function renderNaverAccounts() {
  const el = $('naverAccounts');
  if (!el) return;
  const visible = (config.naverAccounts || []).map((acc, i) => ({ acc, i }));

  if (!visible.length) {
    el.innerHTML = '<p class="empty-hint">상단 컴퓨터 이름을 입력하면 시트 H열이 같은 계정이 표시됩니다.</p>';
    return;
  }

  el.innerHTML = visible.map(({ acc, i }) => {
    const expanded = acc.expanded !== false;
    const idLabel = acc.id || `빈 계정 ${i + 1}`;
    const pwLabel = acc.pw ? ` / ${acc.pw}` : ' / (PW 없음)';
    const who = [acc.name, acc.kakaoId ? `카카오 ${acc.kakaoId}` : ''].filter(Boolean).join(' · ');
    const label = `${idLabel}${pwLabel}${who ? ` · ${who}` : ''}`;
    const sc = acc.siteCount != null && Number.isFinite(Number(acc.siteCount))
      ? Number(acc.siteCount)
      : null;
    const full = sc != null && sc >= 95;
    const countTag = sc != null
      ? `<span class="tag ${full ? 'tag-danger' : 'tag-count'}" title="마지막 인식한 서치어드바이저 등록 사이트 수${acc.siteCountAt ? ` · ${acc.siteCountAt}` : ''}">${sc}개${full ? '·한도' : ''}</span>`
      : `<span class="tag tag-muted" title="아직 조회된 등록 수 없음">—개</span>`;
    return `
    <div class="item ${expanded ? 'expanded' : ''}" data-idx="${i}">
      <div class="item-header">
        <span class="item-title" data-action="toggle-account" data-idx="${i}">${escapeHtml(label)} ${countTag}</span>
        <div style="display:flex;align-items:center;gap:6px;">
          <button type="button" class="btn btn-ghost btn-sm" data-action="reset-account-count" data-idx="${i}" title="이 아이디의 저장된 등록 개수를 지우고 다시 로그인합니다">개수 초기화</button>
          <button type="button" class="btn btn-danger btn-sm" data-action="remove-account" data-idx="${i}">삭제</button>
          <span class="toggle-icon" data-action="toggle-account" data-idx="${i}">${expanded ? '▲' : '▼'}</span>
        </div>
      </div>
      <div class="item-body">
        <div class="row">
          <div class="form-group"><label>ID</label><input type="text" data-idx="${i}" data-field="id" value="${escapeHtml(acc.id)}"></div>
          <div class="form-group"><label>PW</label><input type="text" data-idx="${i}" data-field="pw" value="${escapeHtml(acc.pw)}" autocomplete="off" spellcheck="false"></div>
        </div>
        ${full ? '<p class="bulk-hint" style="margin:6px 0 0;color:var(--danger);">등록 95개 이상 — 자동 로그인·생성 시 이 계정을 건너뜁니다.</p>' : ''}
      </div>
    </div>`;
  }).join('');
}

function renderServices() {
  const el = $('services');
  if (!el) return;
  if (!config.services.length) {
    el.innerHTML = '<p class="empty-hint">등록된 서비스가 없습니다.</p>';
    return;
  }
  el.innerHTML = config.services.map((s, i) => `
    <div class="item expanded">
      <div class="item-header">
        <span class="item-title">서비스 ${i + 1}${s.keyword ? ` · ${escapeHtml(s.keyword.split(',')[0])}` : ''}</span>
        <button class="btn btn-danger btn-sm" type="button" data-action="remove-service" data-idx="${i}">삭제</button>
      </div>
      <div class="item-body" style="display:block;">
        <div class="row">
          <div class="form-group"><label>키워드</label><input type="text" value="${escapeHtml(s.keyword)}" data-idx="${i}" data-field="keyword" placeholder="키워드1,키워드2"></div>
          <div class="form-group"><label>전화번호</label><input type="text" value="${escapeHtml(s.phone || '')}" data-idx="${i}" data-field="phone"></div>
        </div>
        <div class="row" style="margin-top:8px;">
          <div class="form-group"><label>생성 개수</label><input type="number" min="1" value="${s.count || 1}" data-idx="${i}" data-field="count" style="width:90px;"></div>
        </div>
      </div>
    </div>
  `).join('');
}

function addNetlifyToken() {
  if (!Array.isArray(config.netlifyTokens)) config.netlifyTokens = [];
  config.netlifyTokens.forEach((t) => {
    if (t && typeof t === 'object') t.expanded = false;
  });
  config.netlifyTokens.push({
    token: '',
    id: '',
    used: false,
    usedCount: 0,
    expanded: true,
  });
  renderNetlifyTokens();
}

function removeNetlifyToken(i) { config.netlifyTokens.splice(i, 1); renderNetlifyTokens(); }
function updateNetlifyToken(i, field, value) {
  if (typeof config.netlifyTokens[i] === 'string') {
    config.netlifyTokens[i] = { token: config.netlifyTokens[i], id: '', used: false, usedCount: 0 };
  }
  if (field === 'usedCount') value = Math.max(0, parseInt(value) || 0);
  config.netlifyTokens[i][field] = value;
  if (field === 'id' || field === 'token' || field === 'used' || field === 'usedCount') renderNetlifyTokens();
}
function toggleToken(i) {
  if (typeof config.netlifyTokens[i] === 'string') {
    config.netlifyTokens[i] = { token: config.netlifyTokens[i], id: '', used: false, usedCount: 0 };
  }
  config.netlifyTokens[i].expanded = !config.netlifyTokens[i].expanded;
  renderNetlifyTokens();
}

function addNaverAccount() {
  config.naverAccounts.forEach(a => { a.expanded = false; });
  config.naverAccounts.push({ id: '', pw: '', siteCount: null, siteCountAt: '', expanded: true });
  renderNaverAccounts();
}
function removeNaverAccount(i) { config.naverAccounts.splice(i, 1); renderNaverAccounts(); }
let naverPwSaveTimer = null;
function updateNaverAccount(i, field, value) {
  if (!config.naverAccounts[i]) return;
  config.naverAccounts[i][field] = value;
  if (field === 'id') renderNaverAccounts();
  // 비밀번호는 입력 즉시 세션/저장에 반영 (다음 로그인·생성에 바로 사용)
  if (field === 'pw') {
    const id = String(config.naverAccounts[i].id || '').trim();
    if (id) {
      clearTimeout(naverPwSaveTimer);
      naverPwSaveTimer = setTimeout(() => {
        window.electronAPI.naverAccountCredentials?.({ id, pw: value }).catch(() => {});
        window.electronAPI.saveConfig?.(collectConfig()).catch(() => {});
      }, 250);
    }
  }
}
async function refreshNaverAccountsFromSheet({ quiet = false } = {}) {
  const programId = ($('naverSheetProgramId')?.value || '').trim();
  if (!programId) {
    if (!quiet) {
      $('naverSheetProgramId')?.focus();
      alert('네이버 로그인 옆에 이 컴퓨터 이름을 입력하세요.\n시트 H열과 같은 이름만 읽습니다.');
    }
    return { ok: false, error: '컴퓨터 이름 없음' };
  }
  try {
    const out = await window.electronAPI.syncNaverAccounts?.({ programId });
    if (!out?.ok) {
      const msg = out?.error || '시트를 불러오지 못했습니다.';
      if (!quiet) alert(msg);
      else logLine(`[네이버] ${msg}`);
      return out;
    }
    if ($('naverSheetProgramId') && out.programId) $('naverSheetProgramId').value = out.programId;
    config.naverSheetProgramId = out.programId || programId;
    return out;
  } catch (e) {
    const msg = e.message || String(e);
    if (!quiet) alert(msg);
    else logLine(`[네이버] 시트 연결 실패: ${msg}`);
    return { ok: false, error: msg };
  }
}

function toggleAccount(i) {
  config.naverAccounts[i].expanded = !config.naverAccounts[i].expanded;
  renderNaverAccounts();
}

function addService() {
  config.services.push({ keyword: '', phone: '', count: 1 });
  renderServices();
}
function removeService(i) { config.services.splice(i, 1); renderServices(); }
function updateService(i, field, value) {
  if (field === 'count') value = parseInt(value) || 1;
  config.services[i][field] = value;
}

function updateSourceModeHint() {
  const hint = $('sourceModeHint');
  if (!hint) return;
  hint.hidden = !deploySources.length;
}

async function restoreDeployFolder(folder, sources) {
  deployFolderPath = folder || '';
  deploySources = Array.isArray(sources) ? [...sources] : [];
  if (!folder && !deploySources.length) {
    updateSourceModeHint();
    return;
  }
  const label = deploySources.some((s) => s.type === 'zip') && !folder
    ? `ZIP ${deploySources.filter((s) => s.type === 'zip').length}개`
    : (folder ? folder.split(/[\\/]/).pop() : `소스 ${deploySources.length}개`);
  updateDeploySourcesUI(label);
  if (!deploySources.length && folder) {
    const info = $('deployFolderInfo');
    if (info) info.textContent = '저장된 폴더 경로 (소스 목록 없음 — 폴더를 다시 선택하세요)';
  }
}

function updateDeploySourcesUI(label) {
  $('deployFolderName').textContent = label || '';
  const info = $('deployFolderInfo');
  info.style.display = 'block';
  if (deploySources.length) {
    const zipCount = deploySources.filter((s) => s.type === 'zip').length;
    const folderCount = deploySources.filter((s) => s.type === 'folder').length;
    const names = deploySources.slice(0, 6).map((s) => s.name).join(', ');
    const more = deploySources.length > 6 ? ` 외 ${deploySources.length - 6}개` : '';
    info.textContent =
      `총 ${deploySources.length}개 배포 소스 (zip ${zipCount}, 폴더 ${folderCount})` +
      (names ? ` — ${names}${more}` : '') +
      '. index.html 타이틀로 결과에 표시됩니다.';
  } else {
    info.textContent = 'zip/폴더 소스 없음 — 자동 생성 HTML로 배포합니다.';
  }
  updateSourceModeHint();
}

async function selectDeployFolder() {
  if (!window.electronAPI?.selectFolder) {
    alert('폴더 선택 기능을 사용할 수 없습니다.');
    return;
  }
  const folder = await window.electronAPI.selectFolder();
  if (!folder) return;
  deployFolderPath = folder;
  const files = await window.electronAPI.listFolderFiles(folder);
  const zipFiles = (files || []).filter((f) => f.toLowerCase().endsWith('.zip'));

  deploySources = [];
  for (const f of zipFiles) {
    deploySources.push({ type: 'zip', path: folder + '\\' + f, name: f });
  }
  for (const d of files || []) {
    const subPath = folder + '\\' + d;
    try {
      const stat = await window.electronAPI.getFileStat(subPath);
      if (stat?.isDirectory) {
        const subFiles = await window.electronAPI.listFolderFiles(subPath);
        if (subFiles.includes('index.html')) {
          deploySources.push({ type: 'folder', path: subPath, name: d });
        }
      }
    } catch { /* ignore */ }
  }

  updateDeploySourcesUI(folder.split(/[\\/]/).pop());
}

async function selectDeployZips() {
  if (!window.electronAPI?.selectFiles) {
    alert('ZIP 선택 기능을 사용할 수 없습니다. 앱을 최신 버전으로 업데이트하세요.');
    return;
  }
  const paths = await window.electronAPI.selectFiles({
    title: '배포할 ZIP 파일 선택 (여러 개 가능)',
    filters: [
      { name: 'ZIP 파일', extensions: ['zip'] },
      { name: '모든 파일', extensions: ['*'] },
    ],
  });
  if (!paths?.length) return;

  const seen = new Set(deploySources.map((s) => String(s.path || '').toLowerCase()));
  let added = 0;
  const skipped = [];
  for (const filePath of paths) {
    const p = String(filePath || '').trim();
    if (!p || !p.toLowerCase().endsWith('.zip')) continue;
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    const name = p.split(/[\\/]/).pop() || p;
    if (window.electronAPI?.validateZipIndex) {
      try {
        const check = await window.electronAPI.validateZipIndex(p);
        if (!check?.ok) {
          skipped.push(`${name}: ${check?.error || 'index.html 없음'}`);
          continue;
        }
      } catch (e) {
        skipped.push(`${name}: ${e.message || '검사 실패'}`);
        continue;
      }
    }
    seen.add(key);
    deploySources.push({ type: 'zip', path: p, name });
    added += 1;
  }
  if (skipped.length) {
    alert(`index.html이 없는 ZIP ${skipped.length}개 제외:\n\n${skipped.slice(0, 8).join('\n')}${skipped.length > 8 ? `\n…외 ${skipped.length - 8}개` : ''}`);
  }
  if (!added) {
    alert(skipped.length
      ? '추가된 ZIP이 없습니다. (index.html 없는 파일만 선택됨)'
      : '새로 추가할 ZIP이 없습니다. (이미 선택된 파일일 수 있습니다)');
    return;
  }

  // 표시용 라벨: 첫 ZIP의 부모 폴더 또는 "ZIP 직접 선택"
  const first = deploySources.find((s) => s.type === 'zip');
  if (first?.path) {
    const parts = first.path.split(/[\\/]/);
    deployFolderPath = parts.slice(0, -1).join('\\') || deployFolderPath;
  }
  updateDeploySourcesUI(`ZIP ${deploySources.filter((s) => s.type === 'zip').length}개 선택`);
}

function clearDeploySources() {
  deploySources = [];
  deployFolderPath = '';
  $('deployFolderName').textContent = '';
  const info = $('deployFolderInfo');
  if (info) {
    info.style.display = 'none';
    info.textContent = '';
  }
  updateSourceModeHint();
}

function collectConfig() {
  const primaryNetlify = pickPrimaryNetlifyCreds();
  return {
    openaiApiKey: $('openaiApiKey').value.trim(),
    yesCaptchaClientKey: ($('yesCaptchaClientKey')?.value || '').trim(),
    headless: !!$('headlessMode')?.checked,
    metaInjectOnly: !!$('metaInjectOnly')?.checked,
    netlifyTokens: config.netlifyTokens
      .map(t => typeof t === 'string'
        ? { token: t, id: '', used: false, usedCount: 0 }
        : { token: (t.token || '').trim(), id: (t.id || '').trim(), used: !!t.used, usedCount: t.usedCount || 0 })
      .filter(t => t.token),
    naverSheetProgramId: ($('naverSheetProgramId')?.value || '').trim(),
    naverAccounts: config.naverAccounts
      .map((a) => ({
        id: String(a.id || '').trim(),
        pw: String(a.pw || '').trim(),
        name: String(a.name || '').trim(),
        kakaoId: String(a.kakaoId || '').trim(),
        kakaoPw: String(a.kakaoPw || '').trim(),
        sheetRow: Number(a.sheetRow) > 0 ? Number(a.sheetRow) : 0,
        programId: String(a.programId || '').trim(),
        siteCount: a.siteCount != null && Number.isFinite(Number(a.siteCount))
          ? Number(a.siteCount)
          : null,
        siteCountAt: a.siteCountAt || '',
      }))
      .filter((a) => a.id && a.pw),
    services: config.services
      .filter(s => s.keyword?.trim())
      .map(s => ({ ...s, count: parseInt(s.count) || 1 })),
    seoOptions: {
      metaTitles: [],
      metaDescriptions: [],
      metaKeywords: [],
      generateSitemap: !!$('generateSitemap')?.checked,
      generateRobots: !!$('generateRobots')?.checked,
    },
    deployGapMinMin: Math.max(0, parseInt($('deployGapMinMin')?.value || '0', 10) || 0),
    deployGapMaxMin: Math.max(0, parseInt($('deployGapMaxMin')?.value || '0', 10) || 0),
    deployFolder: deployFolderPath,
    deploySources: [...deploySources],
    netlifyGenAccounts: parseGenAccountsFromBulk(),
    urlCrawlNaver: {
      id: ($('crawlNaverId')?.value || '').trim(),
      pw: ($('crawlNaverPw')?.value || '').trim(),
    },
    urlCrawlHomes: parseLines($('crawlHomeUrls')?.value || ''),
    urlCrawlSites: crawlSiteStatus.map((s) => ({
      url: s.url,
      status: s.status || '대기',
      message: s.message || '',
      at: s.at || '',
    })),
    urlCrawlOpts: {
      fast: !!$('crawlOptFast')?.checked,
      robots: !!$('crawlOptRobots')?.checked,
      sitemap: !!$('crawlOptSitemap')?.checked,
      rss: $('crawlOptRss') ? !!$('crawlOptRss').checked : true,
      webpage: !!$('crawlOptWebpage')?.checked,
    },
    accountMemo: ($('accountMemoInput')?.value || ''),
    cursorApiKey: ($('cursorApiKey')?.value || config.cursorApiKey || '').trim(),
    kkangBuilderPath: ($('seoBuilderPath')?.value || config.kkangBuilderPath || '').trim(),
    kkangFastAi: $('seoFastAi') ? !!$('seoFastAi').checked : (config.kkangFastAi !== false),
    kkangOutputDir: ($('seoOutputDir')?.value || config.kkangOutputDir || '').trim(),
    kkangImageDir: ($('seoImageDir')?.value || config.kkangImageDir || '').trim(),
    kkangBrand: ($('seoBrand')?.value || config.kkangBrand || '').trim(),
    kkangPhone: ($('seoPhone')?.value || config.kkangPhone || '').trim(),
    kkangNetlifyToken: primaryNetlify.token,
    kkangNetlifyId: primaryNetlify.id,
    cloudflare: {
      accountId: ($('cfAccountId')?.value || '').trim(),
      apiToken: ($('cfApiToken')?.value || '').trim(),
      projectName: ($('cfProjectName')?.value || '').trim(),
      brand: ($('cfBrand')?.value || '').trim(),
      phone: ($('cfPhone')?.value || '').trim(),
      naver: ($('cfNaver')?.value || '').trim(),
      outputDir: ($('cfOutputDir')?.value || '').trim(),
      keywords: ($('cfKeywords')?.value || ''),
      notes: ($('cfNotes')?.value || ''),
      sites: Array.isArray(config.cloudflare?.sites) ? config.cloudflare.sites : [],
      deploySources: Array.isArray(cfDeploySources) ? [...cfDeploySources] : [],
      deploy: !!$('cfDeploy')?.checked,
      createProject: !!$('cfCreateProject')?.checked,
      registerNaver: $('cfRegisterNaver') ? !!$('cfRegisterNaver').checked : true,
      gapAfterDone: !!$('cfGapAfterDone')?.checked,
      gapMinSec: Math.max(1, parseInt($('cfGapMinSec')?.value || '100', 10) || 100),
      gapMaxSec: Math.max(1, parseInt($('cfGapMaxSec')?.value || '300', 10) || 300),
    },
    vercel: {
      projectName: ($('vcProjectName')?.value || '').trim(),
      registerNaver: $('vcRegisterNaver') ? !!$('vcRegisterNaver').checked : true,
      accounts: Array.isArray(config.vercel?.accounts) ? config.vercel.accounts : [],
      activeUserId: config.vercel?.activeUserId || '',
      deploySources: Array.isArray(vcDeploySources) ? [...vcDeploySources] : [],
    },
    dothome: {
      hostId: ($('dhHostId')?.value || '').trim(),
      hostPw: ($('dhFixedPw')?.value || 'dlwkdrns12435!').trim(),
      emailLocal: ($('dhEmailLocal')?.value || '').trim().replace(/@.*$/, ''),
      mailKakaoId: ($('dhMailKakaoId')?.value || '').trim(),
      mailKakaoPw: ($('dhMailKakaoPw')?.value || '').trim(),
      mailNaverId: ($('dhMailKakaoId')?.value || '').trim().replace(/@.*$/, ''),
      mailNaverPw: ($('dhMailKakaoPw')?.value || '').trim(),
      keyword: '',
      gapAfterDone: !!$('dhGapAfterDone')?.checked,
      gapMinMin: Math.max(1, parseInt($('dhGapMinMin')?.value || '15', 10) || 15),
      gapMaxMin: Math.max(1, parseInt($('dhGapMaxMin')?.value || '20', 10) || 20),
      externalUrl: ($('dhExternalUrl')?.value || '').trim(),
      phone: ($('dhPhone')?.value || '010-6338-7124').trim() || '010-6338-7124',
      imageDir: ($('dhImageDir')?.value || '').trim(),
      googleVerifyFile: ($('dhGoogleVerifyFile')?.value || '').trim(),
      ftpHost: ($('dhFtpHost')?.value || '').trim(),
      deploySources: Array.isArray(dhDeploySources) ? [...dhDeploySources] : [],
      usedIds: Array.isArray(config.dothome?.usedIds) ? config.dothome.usedIds : [],
      usedFtpIds: Array.isArray(config.dothome?.usedFtpIds) ? config.dothome.usedFtpIds : [],
      accounts: Array.isArray(config.dothome?.accounts) ? config.dothome.accounts : [],
    },
  };
}

function syncHeadlessUi(on) {
  const checked = !!on;
  if ($('headlessMode')) $('headlessMode').checked = checked;
  for (const id of ['headlessToggleBtn', 'crawlHeadlessToggleBtn', 'dhHeadlessToggleBtn']) {
    const btn = $(id);
    if (!btn) continue;
    btn.textContent = checked ? '👻 헤드리스 ON' : '🖥 창 모드';
    btn.classList.toggle('btn-primary', checked);
    btn.classList.toggle('btn-ghost', !checked);
    btn.title = checked
      ? '헤드리스 ON — 클릭하면 창 모드로 전환'
      : '창 모드 — 클릭하면 헤드리스(창 숨김)로 전환';
  }
  const hint = $('headlessHint');
  if (hint) {
    hint.textContent = checked
      ? '헤드리스 ON: Chrome 창이 안 보입니다. 수동 로그인·캡챠 확인이 필요하면 OFF로 두세요.'
      : '창 모드: Chrome 창이 보입니다. 백그라운드 실행은 헤드리스를 켜세요.';
  }
}

function hasDeploySources(cfg) {
  return Array.isArray(cfg.deploySources) && cfg.deploySources.length > 0;
}

const STATUS_MAP = {
  success: { label: '성공', cls: 'success' },
  already: { label: '이미 등록', cls: 'already' },
  already_registered: { label: '이미 등록', cls: 'already' },
  error: { label: '오류', cls: 'error' },
  captcha: { label: '캡챠', cls: 'captcha' },
  meta_missing: { label: '메타미검출', cls: 'error' },
  access_fail: { label: '접근실패', cls: 'error' },
  unknown: { label: '미확인', cls: 'unknown' },
  manual: { label: '수동캡챠완료', cls: 'manual' },
};

const INDEX_CHECK_STATUSES = new Set(['success', 'manual']);

function canIndexCheckRow(r) {
  return !!(r?.url?.trim());
}

function canReinjectRow(r) {
  return !!(
    r?.url
    && INDEX_CHECK_STATUSES.has(r.status)
    && r.indexed === false
    && r.indexCheckedAt
  );
}

function renderIndexCell(r, originalIndex) {
  if (!canIndexCheckRow(r)) {
    return '<span class="status-pill indexed-pending" style="opacity:0.5">—</span>';
  }
  if (r.indexed === true) {
    const title = r.indexSampleUrl ? ` title="${escapeHtml(r.indexSampleUrl)}"` : '';
    const when = r.indexCheckedAt ? `<br><span style="font-size:10px;color:var(--text-dim)">${formatDate(r.indexCheckedAt)}</span>` : '';
    const recheck = `<div class="index-actions"><button class="btn btn-ghost btn-sm" type="button" data-action="check-index-one" data-idx="${originalIndex}" title="네이버 검색으로 재확인 (로그인 불필요)">재확인</button></div>`;
    return `<span class="status-pill indexed-yes"${title}>인덱싱됨</span>${when}${recheck}`;
  }
  if (r.indexed === false) {
    const when = r.indexCheckedAt ? `<br><span style="font-size:10px;color:var(--text-dim)">${formatDate(r.indexCheckedAt)}</span>` : '';
    const reinjectBtn = canReinjectRow(r)
      ? `<button class="btn btn-primary btn-sm" type="button" data-action="reinject-index" data-idx="${originalIndex}" title="서치어드바이저 수집 재신청 (네이버 계정 필요)">재인젝싱</button>`
      : '';
    const actions = `<div class="index-actions">
          ${reinjectBtn}
          <button class="btn btn-ghost btn-sm" type="button" data-action="check-index-one" data-idx="${originalIndex}" title="네이버 검색으로 재확인 (로그인 불필요)">재확인</button>
        </div>`;
    return `<span class="status-pill indexed-no">미인덱싱</span>${when}${r.indexCheckedAt ? actions : `<div class="index-actions"><button class="btn btn-ghost btn-sm" type="button" data-action="check-index-one" data-idx="${originalIndex}">확인</button></div>`}`;
  }
  if (r.indexed === null && r.indexMessage) {
    const btn = `<button class="btn btn-ghost btn-sm" type="button" data-action="check-index-one" data-idx="${originalIndex}">재시도</button>`;
    return `<span class="status-pill indexed-fail">${escapeHtml(r.indexMessage)}</span> ${btn}`;
  }
  const btn = `<button class="btn btn-ghost btn-sm" type="button" data-action="check-index-one" data-idx="${originalIndex}">확인</button>`;
  return `<span class="status-pill indexed-pending">미확인</span> ${btn}`;
}

function updateStats(results) {
  const total = results.length;
  const success = results.filter(r => r.status === 'success' || r.status === 'already' || r.status === 'already_registered').length;
  const manual = results.filter(r => r.status === 'manual' || r.status === 'captcha').length;
  const error = results.filter(r => r.status === 'error').length;
  const indexed = results.filter(r => r.indexed === true).length;
  $('statTotal').textContent = total;
  $('statSuccess').textContent = success;
  $('statManual').textContent = manual;
  $('statError').textContent = error;
  $('statIndexed').textContent = indexed;
  const badge = $('resultsBadge');
  badge.textContent = total;
  badge.hidden = total === 0;

  const targets = results.filter(r => canIndexCheckRow(r)).length;
  const alreadyIndexed = results.filter(r => canIndexCheckRow(r) && r.indexed === true).length;
  const pending = results.filter(r => canIndexCheckRow(r) && r.indexed !== true).length;
  $('indexCheckHint').textContent = targets
    ? `확인 대상 ${targets}건 (네이버 site: 검색 · 로그인 불필요) · 인덱싱됨 ${alreadyIndexed}건 · 미확인/미인덱싱 ${pending}건`
    : '인덱싱 확인할 배포 URL이 없습니다.';
}

function updateResultsBadge(results) {
  const badge = $('resultsBadge');
  if (!badge) return;
  const n = (results || savedResults || []).length;
  badge.hidden = n < 1;
  badge.textContent = String(n);
}

function pathBasename(p) {
  const s = String(p || '').trim();
  if (!s) return '';
  return s.split(/[/\\]/).pop() || '';
}

/** 설정에 저장된 네이버 계정에서 ID·비밀번호 조회 */
function lookupNaverCredentials(naverAccountId) {
  const id = String(naverAccountId || '').trim();
  if (!id) return { id: '', pw: '' };
  const acc = (config.naverAccounts || []).find((a) => String(a?.id || '').trim() === id);
  return { id, pw: String(acc?.pw || '') };
}

function siteSourceInfo(siteOrRow) {
  const d = siteOrRow?.detail || siteOrRow || {};
  const zipName = pathBasename(d.sourcePath);
  const t = String(d.sourceType || '').toLowerCase();
  const from = String(d.from || '').toLowerCase();
  if (t === 'zip' || zipName) {
    return { kind: 'zip', label: 'ZIP', zipName };
  }
  if (/^(ai|seo|kkang|generate|generated)$/i.test(t) || /kkang|seo|ai/.test(from)) {
    return { kind: 'ai', label: 'AI 생성', zipName: '' };
  }
  if (t) return { kind: 'other', label: t, zipName };
  return { kind: 'unknown', label: '', zipName };
}

/** 네이버 ID/PW · ZIP명 (컴팩트) */
function deployCredsHtml({ naverId = '', naverPw = '', zipName = '', sourceLabel = '' } = {}) {
  const id = String(naverId || '').trim();
  const pw = String(naverPw || '').trim();
  const zip = String(zipName || '').trim();
  const src = String(sourceLabel || '').trim();
  if (!id && !pw && !zip && !src) {
    return '<div class="deploy-creds deploy-creds-empty">네이버 계정 · ZIP 정보 없음</div>';
  }
  const zipDisplay = zip
    || (src && /ai|생성/i.test(src) ? '(AI 생성 · ZIP 없음)' : (src ? `(${src})` : '(파일명 없음)'));
  return `<div class="deploy-creds">
    <div class="deploy-cred-row">
      <span class="deploy-cred-label">네이버</span>
      <span class="deploy-cred-value">
        <span class="deploy-cred-id">${escapeHtml(id || '(아이디 없음)')}</span>
        <span class="deploy-cred-sep">/</span>
        <span class="deploy-cred-pw">${escapeHtml(pw || '(비밀번호 미등록)')}</span>
      </span>
    </div>
    <div class="deploy-cred-row deploy-cred-zip">
      <span class="deploy-cred-label">${escapeHtml(src || 'ZIP')}</span>
      <span class="deploy-cred-value deploy-cred-zipname" title="${escapeHtml(zip || zipDisplay)}">${escapeHtml(zipDisplay)}</span>
    </div>
  </div>`;
}

const selectedResultCaptchaIdx = new Set();
let resultsAutoCaptchaRunning = false;

function resultNeedsCaptcha(row) {
  if (!row) return false;
  return row.status === 'captcha'
    || row.status === 'meta_missing'
    || row.status === 'access_fail'
    || /메타\s*태그|메타미검출|찾을\s*수\s*없|접근\s*실패|access_fail/i.test(String(row.error || row.popupMessage || ''));
}

function canBulkAutoCaptchaResult(row) {
  if (!resultNeedsCaptcha(row)) return false;
  if (!String(row?.url || '').trim()) return false;
  const loggedIn = String(naverSessionState?.accountId || '').trim();
  const ready = naverSessionState?.status === 'ready' && !!loggedIn;
  if (!ready || !sameNaverId(row.naverAccountId, loggedIn)) return false;
  return true;
}

function allAutoCaptchaResults() {
  return (savedResults || [])
    .map((r, originalIndex) => ({ r, originalIndex }))
    .filter(({ r }) => canBulkAutoCaptchaResult(r));
}

function updateResultsCaptchaButtons() {
  for (const idx of [...selectedResultCaptchaIdx]) {
    const row = savedResults[idx];
    if (!canBulkAutoCaptchaResult(row)) selectedResultCaptchaIdx.delete(idx);
  }
  const rows = allAutoCaptchaResults();
  const n = selectedResultCaptchaIdx.size;
  const selectBtn = $('resultsSelectCaptchaBtn');
  const runBtn = $('resultsAutoCaptchaBtn');
  if (selectBtn) {
    const allOn = rows.length > 0 && rows.every(({ originalIndex }) => selectedResultCaptchaIdx.has(originalIndex));
    selectBtn.disabled = rows.length === 0 || resultsAutoCaptchaRunning;
    selectBtn.textContent = allOn
      ? '캡챠 선택 해제'
      : `캡챠 가능 전체 선택${rows.length ? ` (${rows.length})` : ''}`;
  }
  if (runBtn) {
    runBtn.disabled = n < 1 || resultsAutoCaptchaRunning;
    runBtn.textContent = n > 0 ? `선택 캡챠 자동 (${n})` : '선택 캡챠 자동';
  }
}

function renderResultsTable(results) {
  const list = $('resultsList');
  list.innerHTML = '';
  updateStats(results);
  updateResultsBadge(results);

  if (!results?.length) {
    list.innerHTML = '<p class="empty-hint">저장된 결과가 없습니다.</p>';
    updateResultsCaptchaButtons();
    return;
  }

  // 최신 등록이 위로 (registeredAt / createdAt 내림차순)
  const indexed = results.map((r, i) => ({
    r,
    originalIndex: Number.isInteger(r.originalIndex) ? r.originalIndex : i,
  }));
  indexed.sort((a, b) => {
    const ta = Date.parse(a.r.registeredAt || a.r.createdAt || 0) || 0;
    const tb = Date.parse(b.r.registeredAt || b.r.createdAt || 0) || 0;
    if (tb !== ta) return tb - ta;
    return b.originalIndex - a.originalIndex;
  });

  const wrap = document.createElement('div');
  wrap.className = 'site-card-list';
  wrap.innerHTML = `
    <div class="site-card-list-toolbar">
      <label class="site-card-select-all">
        <input type="checkbox" id="selectAllResultUrls" title="전체 선택">
        <span>전체 선택</span>
      </label>
    </div>`;
  const resultCards = [];

  for (const { r, originalIndex } of indexed) {
    const st = STATUS_MAP[r.status] || { label: r.status || '-', cls: 'unknown' };
    const showManualCaptcha = resultNeedsCaptcha(r);
    const captchaCheck = canBulkAutoCaptchaResult(r)
      ? `<label class="site-select" title="기록된 네이버 아이디가 로그인된 아이디와 같습니다"><input type="checkbox" class="result-captcha-check" data-idx="${originalIndex}" ${selectedResultCaptchaIdx.has(originalIndex) ? 'checked' : ''}></label>`
      : '';
    const manualBtn = showManualCaptcha
      ? manualCaptchaButtonHtml({
        attrs: `data-action="manual-captcha" data-idx="${originalIndex}"`,
        url: r.url,
        cls: 'btn btn-primary btn-sm',
      })
      : '';
    const errHint = r.popupMessage || r.error || '';
    const statusLabel = /메타미검출|메타\s*태그/i.test(errHint) ? '메타미검출' : st.label;
    const url = (r.url || '').trim();
    const naverCred = lookupNaverCredentials(r.naverAccountId);
    const zipName = pathBasename(r.sourcePath);
    const sourceLabel = String(r.sourceType || '').toLowerCase() === 'zip' || zipName
      ? 'ZIP'
      : (r.sourceType ? String(r.sourceType) : '');
    const metaBits = [
      r.netlifyAccountId ? `Netlify ${r.netlifyAccountId}` : '',
      r.registeredAt ? formatDate(r.registeredAt) : '',
    ].filter(Boolean);

    const card = document.createElement('article');
    card.className = 'site-card';
    card.innerHTML = `
      <div class="site-card-check">
        <input type="checkbox" class="result-url-check" data-url="${escapeHtml(url)}" ${url ? '' : 'disabled'} title="선택">
      </div>
      <div class="site-card-body">
        <div class="site-card-top">
          <div class="site-card-title-row">
            ${captchaCheck}
            <strong class="site-card-name" title="${escapeHtml(r.name || '')}">${escapeHtml(r.name || '-')}</strong>
            <span class="status-pill ${st.cls}">${escapeHtml(statusLabel)}</span>
          </div>
          ${url ? `<div class="site-card-url">
            <a href="${escapeHtml(url)}" target="_blank" rel="noopener" title="${escapeHtml(url)}">${escapeHtml(url)}</a>
            <button class="btn btn-ghost btn-sm url-copy-btn" type="button" data-action="copy-url" data-url="${escapeHtml(url)}" title="URL 복사">복사</button>
          </div>` : '<div class="site-card-url muted">URL 없음</div>'}
          ${deployCredsHtml({ naverId: naverCred.id, naverPw: naverCred.pw, zipName, sourceLabel })}
          <div class="site-card-meta">
            ${metaBits.map((b) => `<span title="${escapeHtml(b)}">${escapeHtml(b)}</span>`).join('')}
          </div>
          ${errHint ? `<div class="site-card-error" title="${escapeHtml(errHint)}">${escapeHtml(errHint)}</div>` : ''}
          <div class="site-card-index">${renderIndexCell(r, originalIndex)}</div>
        </div>
        <div class="site-card-actions">
          ${manualBtn}
          <button class="btn btn-danger btn-sm" type="button" data-action="delete-result" data-idx="${originalIndex}">삭제</button>
        </div>
      </div>`;
    resultCards.push({
      iso: r.registeredAt || r.createdAt,
      indexed: r.indexed,
      originalIndex,
      node: card,
    });
  }
  const resultFolds = document.createElement('div');
  resultFolds.className = 'date-fold-list';
  mountDateFolds(resultFolds, resultCards, {
    panel: 'results',
    dateOf: (item) => item.iso,
    indexedOf: (item) => item.indexed,
    renderItem: (body, item) => body.appendChild(item.node),
    onCheck: (group) => {
      const indices = group.items
        .map((item) => item.originalIndex)
        .filter((n) => Number.isInteger(n));
      runIndexCheck(indices);
    },
  });
  wrap.appendChild(resultFolds);
  list.appendChild(wrap);
  updateResultsCaptchaButtons();

  const selectAll = $('selectAllResultUrls');
  if (selectAll) {
    selectAll.addEventListener('change', () => {
      list.querySelectorAll('.result-url-check:not(:disabled)').forEach((cb) => {
        cb.checked = selectAll.checked;
      });
    });
  }
}

async function copyToClipboard(text, okMsg, { sitesTab = false, emptyMsg = '복사할 URL이 없습니다.' } = {}) {
  if (!text) return alert(emptyMsg);
  try {
    if (window.electronAPI?.clipboardWrite) {
      await window.electronAPI.clipboardWrite(text);
    } else if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta);
      ta.select();
      if (!document.execCommand('copy')) throw new Error('execCommand copy failed');
      ta.remove();
    }
    if (okMsg) {
      if (sitesTab) {
        setSitesIndexProgress(okMsg, true);
        setTimeout(() => setSitesIndexProgress('', false), 2500);
      } else {
        setIndexProgress(okMsg, true);
        setTimeout(() => setIndexProgress('', false), 2500);
      }
    }
    return true;
  } catch (e) {
    alert(`복사 실패: ${e?.message || e}`);
    return false;
  }
}

function getVisibleResultUrls() {
  const checks = document.querySelectorAll('#resultsList .result-url-check');
  const urls = [];
  checks.forEach((cb) => {
    const u = (cb.dataset.url || '').trim();
    if (u) urls.push(u);
  });
  return urls;
}

function getSelectedResultUrls() {
  const checks = document.querySelectorAll('#resultsList .result-url-check:checked');
  const urls = [];
  checks.forEach((cb) => {
    const u = (cb.dataset.url || '').trim();
    if (u) urls.push(u);
  });
  return urls;
}

function toggleSelectResultCaptcha() {
  const logged = loggedInNaverAccount();
  if (!logged?.id) {
    alert('로그인된 네이버 아이디가 없습니다.\n우측 상단 「네이버 로그인」 후 캡챠 대상을 선택하세요.');
    return;
  }
  const rows = allAutoCaptchaResults();
  if (!rows.length) {
    alert(`기록된 네이버 아이디가 ${logged.id}인 수동캡챠 대상이 없습니다.`);
    return;
  }
  const allOn = rows.every(({ originalIndex }) => selectedResultCaptchaIdx.has(originalIndex));
  for (const { originalIndex } of rows) {
    if (allOn) selectedResultCaptchaIdx.delete(originalIndex);
    else selectedResultCaptchaIdx.add(originalIndex);
  }
  filterResults();
}

async function runSelectedResultAutoCaptcha() {
  const logged = loggedInNaverAccount();
  if (!logged?.id) {
    return alert('로그인된 네이버 아이디가 없습니다.\n우측 상단 「네이버 로그인」 후 다시 시도하세요.');
  }
  if (logged.missingPw) {
    return alert(`로그인된 네이버 아이디 ${logged.id}의 비밀번호가 설정에 없습니다.`);
  }
  const indexes = [...selectedResultCaptchaIdx].filter((idx) => canBulkAutoCaptchaResult(savedResults[idx]));
  if (!indexes.length) {
    return alert(`기록된 네이버 아이디가 ${logged.id}인 수동캡챠 대상을 선택하세요.`);
  }
  if (resultsAutoCaptchaRunning) return alert('자동 캡챠가 진행 중입니다.');
  const names = indexes.map((idx) => {
    const row = savedResults[idx];
    return `${row?.name || row?.url || idx} (${row?.naverAccountId || logged.id})`;
  });
  if (!confirm(
    `선택한 ${indexes.length}개를 ${logged.id}로 자동 캡챠한 뒤, 수집 주기부터 자동으로 이어갈까요?\n\n`
    + `${names.join('\n')}\n\n`
    + '한 건이 끝나야 다음 건을 시작합니다.',
  )) return;

  resultsAutoCaptchaRunning = true;
  updateResultsCaptchaButtons();
  let ok = 0;
  let fail = 0;
  try {
    for (let i = 0; i < indexes.length; i++) {
      const idx = indexes[i];
      const row = savedResults[idx];
      if (!row?.url) {
        fail += 1;
        continue;
      }
      logLine(`═══ 자동 캡챠 ${i + 1}/${indexes.length}: ${row.url} · 네이버 ${logged.id} ═══`);
      setIndexProgress(`자동 캡챠 ${i + 1}/${indexes.length}: ${row.url}`, true);
      try {
        const out = await window.electronAPI.autoCaptchaCollect({
          siteUrl: row.url,
          siteDir: row.siteDir || row.folder || '',
          siteSlug: row.siteSlug || '',
          naverAccountId: row.naverAccountId || logged.id,
          sourceType: row.sourceType || '',
          sourcePath: row.sourcePath || '',
        });
        if (out?.ok) {
          savedResults[idx] = {
            ...savedResults[idx],
            status: 'success',
            error: undefined,
            popupMessage: undefined,
            registeredAt: new Date().toISOString(),
            pageUrlCount: out.pageUrlCount ?? savedResults[idx].pageUrlCount,
            siteDir: out.siteDir || savedResults[idx].siteDir,
          };
          selectedResultCaptchaIdx.delete(idx);
          ok += 1;
          logLine(`✔ 자동 캡챠 완료: ${out.message || row.url}`);
        } else {
          const failMsg = out?.message || out?.error || '실패';
          savedResults[idx] = {
            ...savedResults[idx],
            status: 'captcha',
            error: failMsg,
            popupMessage: out?.popupMessage || savedResults[idx].popupMessage || '',
          };
          fail += 1;
          logLine(`⚠ 자동 캡챠: ${failMsg}`);
        }
        await window.electronAPI.saveResults(savedResults);
        filterResults();
      } catch (e) {
        fail += 1;
        logLine(`[ERROR] 자동 캡챠: ${e.message}`);
      }
    }
  } finally {
    resultsAutoCaptchaRunning = false;
    setIndexProgress('', false);
    filterResults();
    alert(`자동 캡챠 종료\n성공 ${ok}건 · 실패 ${fail}건`);
  }
}

async function copySelectedResultUrls() {
  const urls = getSelectedResultUrls();
  if (!urls.length) return alert('복사할 URL을 체크하세요.');
  await copyToClipboard(urls.join('\n'), `📋 ${urls.length}개 URL 복사됨`);
}

async function copyAllResultUrls() {
  const urls = getVisibleResultUrls();
  if (!urls.length) return alert('복사할 URL이 없습니다.');
  await copyToClipboard(urls.join('\n'), `📋 전체 ${urls.length}개 URL 복사됨`);
}

function filterResults() {
  const q = $('resultsSearch').value.trim().toLowerCase();
  if (!q) {
    renderResultsTable(savedResults);
    return;
  }
  const filtered = savedResults
    .map((r, originalIndex) => ({ ...r, originalIndex }))
    .filter((r) => {
      const cred = lookupNaverCredentials(r.naverAccountId);
      const zip = pathBasename(r.sourcePath);
      return (r.url || '').toLowerCase().includes(q)
        || (r.name || '').toLowerCase().includes(q)
        || (r.netlifyAccountId || '').toLowerCase().includes(q)
        || (r.naverAccountId || '').toLowerCase().includes(q)
        || (cred.pw || '').toLowerCase().includes(q)
        || zip.toLowerCase().includes(q)
        || (r.sourceType || '').toLowerCase().includes(q);
    });
  renderResultsTable(filtered);
}

async function deleteResult(index) {
  if (!confirm('이 결과를 삭제하시겠습니까?')) return;
  savedResults.splice(index, 1);
  await window.electronAPI.saveResults(savedResults);
  filterResults();
}

async function markManualCaptcha(index) {
  const row = savedResults[index];
  if (!row?.url) return alert('URL이 없습니다.');
  if (isManualCaptchaBusy(row.url)) {
    return alert('이미 이 사이트 수동캡챠가 진행 중입니다.\n다른 탭으로 다녀와도 버튼은 「새탭 진행중…」으로 유지됩니다.');
  }
  if (!confirm(
    `수동캡챠를 시작할까요?\n\n${row.url}\n\n`
    + '서치어드바이저 창에 전용 새 탭을 연 뒤\n'
    + 'HTML 태그 → 소유확인 캡챠를 진행합니다.\n'
    + '여러 사이트를 연속으로 눌러 동시에 진행할 수 있습니다.\n'
    + '(생성 중인 탭은 그대로 둡니다)',
  )) return;

  setManualCaptchaBusy(row.url, true);
  filterResults();
  try {
    logLine(`═══ 수동캡챠 시작: ${row.url} ═══`);
    const out = await window.electronAPI.manualCaptchaCollect({
      siteUrl: row.url,
      siteDir: row.siteDir || row.folder || '',
      siteSlug: row.siteSlug || '',
      naverAccountId: row.naverAccountId || '',
      sourceType: row.sourceType || '',
      sourcePath: row.sourcePath || '',
    });
    if (out?.ok) {
      savedResults[index] = {
        ...savedResults[index],
        status: 'success',
        error: undefined,
        registeredAt: new Date().toISOString(),
        pageUrlCount: out.pageUrlCount ?? savedResults[index].pageUrlCount,
        siteDir: out.siteDir || savedResults[index].siteDir,
        sourcePath: out.movedZip?.to || savedResults[index].sourcePath,
      };
      await window.electronAPI.saveResults(savedResults);
      logLine(`✔ 수동캡챠 완료: ${out.message || row.url}`);
      if (out.movedZip?.from && !out.movedZip.skipped) {
        const fromKey = String(out.movedZip.from).toLowerCase();
        const before = deploySources.length;
        deploySources = deploySources.filter((s) => String(s.path || '').toLowerCase() !== fromKey);
        if (deploySources.length !== before) {
          updateDeploySourcesUI(
            deploySources.length
              ? `남은 소스 ${deploySources.length}개 (성공 ZIP 이동됨)`
              : '',
          );
          await window.electronAPI.saveConfig(collectConfig()).catch(() => {});
        }
        logLine(`📦 성공 ZIP → 성공\\${out.movedZip.to ? out.movedZip.to.split(/[/\\\\]/).pop() : ''}`);
      }
    } else {
      const failMsg = out?.popupMessage || out?.error || out?.message || '실패';
      logLine(`⚠ 수동캡챠: ${failMsg}`);
      if (out?.status === 'meta_missing' || out?.offerDelete || /메타미검출|메타\s*태그/i.test(failMsg)) {
        setManualCaptchaBusy(row.url, false);
        filterResults();
        await promptDeleteAfterMetaMissing({
          resultIndex: index,
          url: row.url,
          popupMessage: out?.popupMessage || failMsg,
        });
      } else {
        alert(failMsg);
      }
    }
  } catch (e) {
    logLine(`[ERROR] 수동캡챠: ${e.message}`);
    alert(e.message || '수동캡챠 오류');
  } finally {
    setManualCaptchaBusy(row.url, false);
    filterResults();
  }
}

async function clearAllResults() {
  if (!confirm('모든 결과를 삭제하시겠습니까?')) return;
  savedResults = [];
  await window.electronAPI.saveResults(savedResults);
  renderResultsTable([]);
}

let indexCheckRunning = false;
let reinjectRunning = false;

function setIndexProgress(text, show = true) {
  const el = $('indexProgress');
  if (!show || !text) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  el.textContent = text;
}

async function runIndexCheck(indices = null) {
  if (indexCheckRunning) return;
  indexCheckRunning = true;
  const btn = $('checkIndexBtn');
  btn.disabled = true;
  btn.textContent = '⏳ 확인 중...';
  setIndexProgress('인덱싱 확인 준비 중...');

  try {
    const out = await window.electronAPI.checkIndex({ indices });
    if (out.error) {
      if (out.summary?.skipped && !out.summary?.checked) {
        setIndexProgress(out.error, true);
        setTimeout(() => setIndexProgress('', false), 6000);
      } else {
        alert(out.error);
      }
      return;
    }
    savedResults = out.results || savedResults;
    filterResults();
    const s = out.summary || {};
    const skipPart = s.skipped ? ` · 생략(이미 인덱싱) ${s.skipped}` : '';
    setIndexProgress(`완료: ${s.checked || 0}건 확인 · 인덱싱 ${s.indexed || 0} · 미인덱싱 ${s.notIndexed || 0}${s.failed ? ` · 실패 ${s.failed}` : ''}${skipPart}`, true);
    setTimeout(() => setIndexProgress('', false), 8000);
  } finally {
    indexCheckRunning = false;
    btn.disabled = false;
    btn.textContent = '🔍 인덱싱 확인';
  }
}

async function checkIndexOne(index, { force = false, fromReinject = false } = {}) {
  if (indexCheckRunning || (!fromReinject && reinjectRunning)) return;
  const r = savedResults[index];
  if (!canIndexCheckRow(r)) return;
  if (!force && r.indexed === true) return;
  indexCheckRunning = true;
  setIndexProgress(`확인 중: ${r.url}`);
  try {
    const out = await window.electronAPI.checkIndex({ indices: [index], force: force || r.indexed === false });
    if (out.error && !out.results) {
      alert(out.error);
      return;
    }
    if (out.results) savedResults = out.results;
    filterResults();
    if (out.summary) {
      const s = out.summary;
      setIndexProgress(`재확인 완료: 인덱싱 ${s.indexed || 0} · 미인덱싱 ${s.notIndexed || 0}`, true);
      setTimeout(() => setIndexProgress('', false), 5000);
    }
  } finally {
    indexCheckRunning = false;
    if (!reinjectRunning) setIndexProgress('', false);
  }
}

async function reinjectIndexOne(index) {
  if (reinjectRunning || indexCheckRunning) return;
  const r = savedResults[index];
  if (!canReinjectRow(r)) {
    if (!r?.url) return;
    alert('재인젝싱은 네이버 등록 성공·수동 완료 후, 인덱싱 확인에서 미인덱싱으로 나온 경우에만 가능합니다.\n인덱싱 여부만 보려면 「재확인」을 누르세요. (네이버 검색만 사용, 계정 불필요)');
    return;
  }
  if (!confirm(`${r.name || r.url}\n네이버 웹페이지 수집(인덱싱)을 재신청하시겠습니까?\n완료 후 인덱싱 상태를 다시 확인합니다.`)) return;

  reinjectRunning = true;
  setIndexProgress(`재인젝싱 중: ${r.url}`);
  try {
    const out = await window.electronAPI.reinjectIndex({ index });
    if (out.error) {
      alert(out.error);
      return;
    }
    if (out.results) savedResults = out.results;
    filterResults();
    setIndexProgress('재인젝싱 완료 — 인덱싱 재확인 중...');
    await new Promise(res => setTimeout(res, 2000));
    await checkIndexOne(index, { force: true, fromReinject: true });
  } finally {
    reinjectRunning = false;
  }
}

function switchTab(name) {
  currentTabName = name;
  $('configPanel').classList.toggle('active', name === 'config');
  $('seoGenPanel')?.classList.toggle('active', name === 'seo-gen');
  $('cfPagesPanel')?.classList.toggle('active', name === 'cf-pages');
  $('vercelPanel')?.classList.toggle('active', name === 'vercel');
  $('dothomePanel')?.classList.toggle('active', name === 'dothome');
  $('urlCrawlPanel').classList.toggle('active', name === 'url-crawl');
  $('sitesPanel')?.classList.toggle('active', name === 'sites');
  $('keywordsPanel')?.classList.toggle('active', name === 'keywords');
  $('resultsPanel').classList.toggle('active', name === 'results');
  $('logsPanel')?.classList.toggle('active', name === 'logs');
  $('nav-config').classList.toggle('active', name === 'config');
  $('nav-seo-gen')?.classList.toggle('active', name === 'seo-gen');
  $('nav-cf-pages')?.classList.toggle('active', name === 'cf-pages');
  $('nav-vercel')?.classList.toggle('active', name === 'vercel');
  $('nav-dothome')?.classList.toggle('active', name === 'dothome');
  $('nav-url-crawl').classList.toggle('active', name === 'url-crawl');
  $('nav-sites')?.classList.toggle('active', name === 'sites');
  $('nav-keywords')?.classList.toggle('active', name === 'keywords');
  $('nav-results').classList.toggle('active', name === 'results');
  $('nav-logs')?.classList.toggle('active', name === 'logs');
  const meta = PAGE_META[name] || PAGE_META.config;
  $('pageTitle').textContent = meta.title;
  $('pageSubtitle').textContent = meta.subtitle;
  const onSeo = name === 'seo-gen';
  const onSites = name === 'sites';
  const onConfig = name === 'config';
  // Netlify 로그인 버튼: 설정/생성/사이트 탭
  if ($('seoNetlifyLoginBtn')) $('seoNetlifyLoginBtn').hidden = !(onSeo || onSites || onConfig);
  if ($('seoNetlifyCreditRefreshBtn')) $('seoNetlifyCreditRefreshBtn').hidden = !(onSeo || onSites || onConfig);
  // 크레딧: 설정 + 넷리파이 생성 + 생성 사이트
  updateNetlifyCreditBadgeVisibility(onSeo || onSites || onConfig);
  updateNaverSessionBadge();
  updateNaverLoginButton();
  if (name === 'results') loadSavedResults();
  if (name === 'sites') loadCreatedSites();
  if (name === 'keywords') {
    if (!createdSites.length) {
      loadCreatedSites(false).then(() => renderKeywordsResults());
    } else {
      renderKeywordsResults();
    }
  }
  if (name === 'seo-gen' && !seoKeywordsLoaded) loadSeoKeywords();
  if (name === 'logs') {
    const w = $('logsWindow');
    if (w) w.dataset.rendered = '';
    renderLogsWindow();
  }
}

let netlifyCreditState = null;

function formatNetlifyCredits(n) {
  if (n == null || Number.isNaN(Number(n))) return '—';
  return Number(n).toLocaleString('en-US');
}

function updateNetlifyCreditBadgeVisibility(forceShow) {
  const badge = $('netlifyCreditBadge');
  if (!badge) return;
  const showTab = forceShow != null
    ? !!forceShow
    : (currentTabName === 'seo-gen' || currentTabName === 'sites' || currentTabName === 'config');
  const hasData = !!(netlifyCreditState && (netlifyCreditState.teamSlug || netlifyCreditState.credits != null || netlifyCreditState.status));
  badge.hidden = !(showTab && hasData);
}

let naverSessionState = { status: 'idle', accountId: '', loggedIn: false, siteCount: null };

function updateNaverLoginButton() {
  const btn = $('naverLoginBtn');
  const refreshBtn = $('naverSiteCountRefreshBtn');
  if (!btn) return;
  const st = naverSessionState.status || 'idle';
  const loggedIn = st === 'ready' && !!naverSessionState.accountId;
  if (st === 'starting') {
    btn.textContent = '로그인 중…';
    btn.disabled = true;
  } else if (loggedIn) {
    btn.textContent = '네이버 재로그인';
    btn.disabled = false;
  } else {
    btn.textContent = '네이버 로그인';
    btn.disabled = false;
  }
  if (refreshBtn) refreshBtn.hidden = !loggedIn;
}

let prevNaverSessionId = '';
let prevNaverSessionStatus = 'idle';

function updateNaverSessionBadge(data) {
  prevNaverSessionId = String(naverSessionState.accountId || '');
  prevNaverSessionStatus = naverSessionState.status || 'idle';
  if (data) naverSessionState = { ...naverSessionState, ...data };
  const badge = $('naverSessionBadge');
  const idEl = $('naverSessionId');
  const countEl = $('naverSessionCount');
  if (!badge || !idEl) return;
  badge.classList.remove('waiting', 'error');
  const id = naverSessionState.accountId || '';
  const st = naverSessionState.status || 'idle';
  const sc = naverSessionState.siteCount;
  const countText = (sc != null && Number.isFinite(Number(sc))) ? `· ${Number(sc)}개` : '';

  if (countEl) {
    if (countText) {
      countEl.textContent = countText;
      countEl.hidden = false;
    } else {
      countEl.textContent = '';
      countEl.hidden = true;
    }
  }

  if (st === 'ready' && id) {
    idEl.textContent = id;
    badge.hidden = false;
  } else if (st === 'starting') {
    idEl.textContent = '로그인 중…';
    badge.classList.add('waiting');
    badge.hidden = false;
    if (countEl) countEl.hidden = true;
  } else if (st === 'error') {
    idEl.textContent = naverSessionState.error ? String(naverSessionState.error).slice(0, 28) : '로그인 실패';
    badge.classList.add('error');
    badge.hidden = false;
    if (countEl) countEl.hidden = true;
  } else if (id) {
    idEl.textContent = id;
    badge.hidden = false;
  } else {
    badge.hidden = true;
  }
  updateNaverLoginButton();
  const nextId = String(naverSessionState.accountId || '');
  const nextSt = naverSessionState.status || 'idle';
  if (prevNaverSessionId !== nextId || prevNaverSessionStatus !== nextSt) {
    if ($('sitesList')) renderCreatedSites();
    if ($('resultsList')) filterResults();
  }
}

async function startAdvisorIndexAudit() {
  const ready = naverSessionState?.status === 'ready' && naverSessionState?.accountId;
  if (!ready) {
    return alert('로그인된 네이버 계정이 없습니다.\n네이버 로그인 후 색인 확인을 누르세요.');
  }
  const btn = $('naverIndexAuditBtn');
  if (btn) btn.disabled = true;
  logLine(`[색인] ${naverSessionState.accountId} 서치어드바이저 주소 확인 시작`);
  try {
    const out = await window.electronAPI.advisorIndexAudit?.();
    if (out && !out.ok) alert(out.error || '색인 확인 실패');
    else if (out) logLine(`[색인] 확인 끝 · ${out.count || 0}개 · 색인 안 됨 ${out.unindexed || 0}개`);
  } catch (e) {
    alert(e.message || '색인 확인 실패');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function startNaverLogin(ev) {
  const programId = ($('naverSheetProgramId')?.value || '').trim();
  if (!programId) {
    $('naverSheetProgramId')?.focus();
    return alert('네이버 로그인 옆에 이 컴퓨터 이름을 입력하세요.\n시트 H열과 같은 이름만 읽습니다.');
  }
  const btn = $('naverLoginBtn');
  if (btn) btn.disabled = true;
  updateNaverSessionBadge({ status: 'starting' });
  try {
    // 설정에 저장된 계정으로 로그인.
    // 계정을 바꿨으면 자동으로 이전 세션 로그아웃 후 재로그인.
    // Shift+클릭 = 같은 계정이어도 강제 재로그인.
    await window.electronAPI.saveConfig?.(collectConfig());
    const res = await window.electronAPI.naverSessionStart?.({
      forceRelogin: true,
      preferSheetPassword: true,
      programId: ($('naverSheetProgramId')?.value || '').trim(),
    });
    if (res && !res.ok) {
      updateNaverSessionBadge({
        status: 'error',
        error: res.error || '로그인 실패',
        accountId: '',
        loggedIn: false,
        siteCount: null,
      });
      if (res.code !== 'NAVER_SITE_LIMIT' && !/계정을 추가하거나 변경/.test(res.error || '')) {
        alert(res.error || '네이버 로그인 실패');
      }
    } else if (res) {
      updateNaverSessionBadge(res);
      if (res.activeAccount) applyActiveAccountMemo(res.activeAccount);
      if (res.siteCount != null) logLine(`[네이버] 로그인 완료 · 등록 ${res.siteCount}개`);
      else if (res.loggedIn || res.status === 'ready') logLine(`[네이버] 세션 연결됨 · ${res.accountId || ''}`);
    }
  } catch (e) {
    updateNaverSessionBadge({ status: 'error', error: e.message || String(e), accountId: '', loggedIn: false });
    alert(e.message || '네이버 로그인 실패');
  } finally {
    updateNaverLoginButton();
  }
}

function resolveResetNaverAccountId(explicitId) {
  const explicit = String(explicitId || '').trim();
  if (explicit) return explicit;
  const sessionId = String(naverSessionState?.accountId || '').trim();
  if (sessionId && (config.naverAccounts || []).some((a) => String(a?.id || '').trim() === sessionId && a?.pw)) {
    return sessionId;
  }
  const first = (config.naverAccounts || []).find((a) => a?.id && a?.pw);
  return String(first?.id || '').trim();
}

async function resetNaverSiteCountAndLogin(explicitId) {
  const id = resolveResetNaverAccountId(explicitId);
  if (!id) {
    return alert('초기화할 네이버 계정이 없습니다.\n설정 탭에 아이디와 비밀번호를 등록하세요.');
  }
  const row = (config.naverAccounts || []).find((a) => String(a?.id || '').trim() === id);
  if (!row?.pw) {
    return alert(`${id}의 비밀번호가 설정에 없습니다.`);
  }
  if (!confirm(
    `${id}의 저장된 등록 개수를 지우고, 같은 아이디로 다시 로그인한 뒤 사이트 수를 다시 셀까요?`,
  )) return;

  const btn = $('naverSiteCountResetBtn');
  const loginBtn = $('naverLoginBtn');
  if (btn) btn.disabled = true;
  if (loginBtn) loginBtn.disabled = true;
  updateNaverSessionBadge({ status: 'starting', accountId: id });
  try {
    await window.electronAPI.saveConfig?.(collectConfig());
    const res = await window.electronAPI.naverSessionStart?.({
      resetSiteCount: true,
      naverAccountId: id,
      forceRelogin: true,
      preferSheetPassword: true,
      programId: ($('naverSheetProgramId')?.value || '').trim(),
    });
    if (res && !res.ok) {
      updateNaverSessionBadge({
        status: 'error',
        error: res.error || '로그인 실패',
        accountId: '',
        loggedIn: false,
        siteCount: null,
      });
      if (res.code !== 'NAVER_SITE_LIMIT' && !/계정을 추가하거나 변경/.test(res.error || '')) {
        alert(res.error || '개수 초기화 후 로그인 실패');
      }
      return;
    }
    if (res) {
      updateNaverSessionBadge(res);
      if (res.activeAccount) applyActiveAccountMemo(res.activeAccount);
    }
    const n = res?.siteCount;
    logLine(`[네이버] ${id} 개수 초기화 후 다시 로그인 · 등록 ${n ?? '?'}개`);
    if (row) {
      row.siteCount = n != null ? Number(n) : null;
      row.siteCountAt = n != null ? new Date().toISOString() : '';
      renderNaverAccounts();
    }
  } catch (e) {
    updateNaverSessionBadge({ status: 'error', error: e.message || String(e), accountId: '', loggedIn: false });
    alert(e.message || '개수 초기화 후 로그인 실패');
  } finally {
    if (btn) btn.disabled = false;
    updateNaverLoginButton();
  }
}

async function refreshNaverSiteCount() {
  const btn = $('naverSiteCountRefreshBtn');
  const prev = btn?.textContent || '↻';
  if (btn) {
    btn.disabled = true;
    btn.textContent = '…';
  }
  try {
    if (typeof window.electronAPI?.naverSessionRefreshSites !== 'function') {
      alert('새로고침 기능을 사용할 수 없습니다. 앱을 재시작해 주세요.');
      return;
    }
    const res = await window.electronAPI.naverSessionRefreshSites();
    if (res) updateNaverSessionBadge(res);
    if (res?.ok && res.siteCount != null) {
      logLine(`[네이버] 등록 사이트 ${res.siteCount}개${res.accountId ? ` · ${res.accountId}` : ''}`);
    } else if (res && !res.ok) {
      alert(res.error || '조회 실패');
    } else {
      alert('사이트 수를 가져오지 못했습니다. 「네이버 재로그인」후 다시 시도하세요.');
    }
  } catch (e) {
    alert(e.message || '조회 실패');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = prev;
    }
    updateNaverLoginButton();
  }
}

function renderNetlifyCreditBadge(data) {
  if (!data) return;
  netlifyCreditState = data;
  const badge = $('netlifyCreditBadge');
  const idEl = $('netlifyCreditId');
  const amtEl = $('netlifyCreditAmount');
  if (!badge || !idEl || !amtEl) return;

  const team = data.teamSlug || data.email || '—';
  idEl.textContent = team;

  badge.classList.remove('waiting', 'error');
  if (data.ok && data.credits != null) {
    amtEl.textContent = formatNetlifyCredits(data.credits);
  } else if (data.status === 'waiting_login' || data.status === 'starting' || data.status === 'ready') {
    badge.classList.add('waiting');
    amtEl.textContent = data.status === 'ready' ? '↻ 로 확인' : '로그인 대기';
  } else if (data.credits != null) {
    amtEl.textContent = formatNetlifyCredits(data.credits);
    if (data.status === 'error' || data.status === 'no_credits_ui') badge.classList.add('waiting');
  } else {
    badge.classList.add(data.status === 'error' ? 'error' : 'waiting');
    amtEl.textContent = data.message ? String(data.message).slice(0, 24) : '확인 중…';
  }
  updateNetlifyCreditBadgeVisibility();
}

async function startNetlifyCreditsLogin() {
  // 설정 탭에 방금 입력한 Tokens 아이디를 디스크에 저장한 뒤 로그인
  const cfg = collectConfig();
  config = { ...config, ...cfg };
  await window.electronAPI.saveConfig(cfg);

  const emailHint = pickNetlifyLoginId() || pickPrimaryNetlifyCreds().id || '';
  if (!emailHint) {
    const msg = '설정 → Netlify Tokens에 로그인할 아이디(@naver.com)를 입력하세요.';
    seoLog(`✖ ${msg}`);
    alert(msg);
    return;
  }
  const emailShown = emailHint.includes('@') ? emailHint : `${emailHint}@naver.com`;
  seoLog(`Netlify 로그인 Chrome 실행… (설정 Tokens 아이디: ${emailShown})`);
  seoLog('이전 팀 URL(minji-cho9475 등)은 쓰지 않고, 로그인 계정 팀을 자동 감지합니다.');
  // teamSlug 비움 → 로그인 후 현재 계정 팀으로 이동
  const out = await window.electronAPI.netlifyCreditsLogin({
    teamSlug: '',
    email: emailHint,
    netlifyId: emailHint,
  });
  if (out?.error) {
    seoLog(`✖ ${out.error}`);
    alert(out.error);
    return;
  }
  const team = (out?.teamSlug || '').trim();
  if (team) {
    config.netlifyCreditsTeam = team;
    seoLog(`빌링: https://app.netlify.com/teams/${team}/billing/general`);
  } else {
    seoLog('빌링: 팀 자동 감지 대기 중 (Teams 홈)');
  }
  seoLog(`자동 로그인 계정: ${out?.email || emailShown}`);
  seoLog('크레딧은 「↻」또는 배포 완료 시에만 갱신됩니다.');
  if (out) renderNetlifyCreditBadge(out);
}

async function refreshNetlifyCreditsUi() {
  seoLog('크레딧 새로고침…');
  const out = await window.electronAPI.netlifyCreditsRefresh({
    teamSlug: (config.netlifyCreditsTeam || netlifyCreditState?.teamSlug || '').trim(),
  });
  if (out?.error && out.credits == null) {
    seoLog(`크레딧 새로고침: ${out.error}`);
  }
  if (out?.teamSlug) config.netlifyCreditsTeam = out.teamSlug;
  if (out) renderNetlifyCreditBadge(out);
}

function updateSitesStats(list) {
  const all = Array.isArray(list) ? list : [];
  const n = all.filter((s) => s.provider === 'netlify').length;
  const c = all.filter((s) => s.provider === 'cloudflare').length;
  const v = all.filter((s) => s.provider === 'vercel').length;
  const d = all.filter((s) => s.provider === 'dothome').length;
  const indexed = all.filter((s) => s.indexed === true).length;
  if ($('siteStatTotal')) $('siteStatTotal').textContent = all.length;
  if ($('siteStatNetlify')) $('siteStatNetlify').textContent = n;
  if ($('siteStatCloudflare')) $('siteStatCloudflare').textContent = c;
  if ($('siteStatVercel')) $('siteStatVercel').textContent = v;
  if ($('siteStatDothome')) $('siteStatDothome').textContent = d;
  if ($('siteStatIndexed')) $('siteStatIndexed').textContent = indexed;
  const badge = $('sitesBadge');
  if (badge) {
    badge.textContent = all.length;
    badge.hidden = all.length === 0;
  }

  const withUrl = all.filter((s) => !!(s.url || '').trim()).length;
  const pending = all.filter((s) => (s.url || '').trim() && s.indexed !== true).length;
  const hint = $('sitesIndexHint');
  if (hint) {
    hint.textContent = withUrl
      ? `URL ${withUrl}건 · 인덱싱됨 ${indexed}건 · 미확인/미인덱싱 ${pending}건 (네이버 site: 검색 · 로그인 불필요)`
      : '인덱싱 확인할 URL이 없습니다.';
  }
}

function renderSiteIndexCell(site) {
  const url = (site?.url || '').trim();
  if (!url) {
    return '<span class="status-pill indexed-pending" style="opacity:0.5">—</span>';
  }
  const idAttr = escapeHtml(site.id || '');
  if (site.indexed === true) {
    const when = site.indexCheckedAt
      ? `<div style="font-size:10px;color:var(--text-dim);margin-top:2px;">${formatDate(site.indexCheckedAt)}</div>`
      : '';
    return `<span class="status-pill indexed-yes" title="${escapeHtml(site.indexMessage || '인덱싱됨')}">인덱싱됨</span>${when}
      <div class="index-actions"><button class="btn btn-ghost btn-sm" type="button" data-sites-action="check-index" data-id="${idAttr}" title="재확인">재확인</button></div>`;
  }
  if (site.indexed === false) {
    const when = site.indexCheckedAt
      ? `<div style="font-size:10px;color:var(--text-dim);margin-top:2px;">${formatDate(site.indexCheckedAt)}</div>`
      : '';
    return `<span class="status-pill indexed-no">미인덱싱</span>${when}
      <div class="index-actions"><button class="btn btn-ghost btn-sm" type="button" data-sites-action="check-index" data-id="${idAttr}">재확인</button></div>`;
  }
  if (site.indexed === null && site.indexMessage) {
    return `<span class="status-pill indexed-fail">${escapeHtml(site.indexMessage)}</span>
      <button class="btn btn-ghost btn-sm" type="button" data-sites-action="check-index" data-id="${idAttr}">재시도</button>`;
  }
  return `<span class="status-pill indexed-pending">미확인</span>
    <button class="btn btn-ghost btn-sm" type="button" data-sites-action="check-index" data-id="${idAttr}">확인</button>`;
}

function isSiteNaverDone(site) {
  const d = site?.detail || {};
  const st = String(d.naverStatus || '').toLowerCase();
  if (st === 'captcha' || st === 'error' || st === 'fail' || st === 'failed' || st === 'unknown') return false;
  if (d.naverError && !['success', 'already', 'manual'].includes(st)) return false;
  if (d.naverAuto === true) return true;
  if (st === 'success' || st === 'already' || st === 'manual') return true;
  // 메타만 있고 실패 흔적 없으면 완료 (구버전)
  if (d.naverMeta && !d.naverError) return true;
  return false;
}

/** 메타는 있는데 소유확인/캡챠 실패 → 수동캡챠 대상 */
function needsNaverIndexRetry(site) {
  if (site?.provider !== 'netlify' && site?.provider !== 'cloudflare') return false;
  if (isSiteNaverDone(site)) return false;
  const d = site?.detail || {};
  const st = String(d.naverStatus || '').toLowerCase();
  if (st === 'captcha' || /captcha/i.test(String(d.naverError || ''))) return true;
  if (d.naverMeta) return true;
  if (d.naverError && (site.url || '').trim()) return true;
  return false;
}

/** Cloudflare: URL 있으면 네이버 완료/수동캡챠 UI 대상 */
function needsCloudflareNaverUi(site) {
  return site?.provider === 'cloudflare' && !!(site.url || '').trim();
}

/** 닷홈: 가입만 됐거나 배포/네이버 미완료 → 이어서 처리 대상 */
function needsDothomeContinue(site) {
  if (site?.provider !== 'dothome') return false;
  const ftpId = String(site.detail?.ftpId || site.name || '').trim();
  if (!ftpId) return false;
  if (site.status === 'deployed' && isSiteNaverDone(site)) return false;
  return true;
}

/**
 * 닷홈 실패 건 — 다음에 뭘 눌러야 하는지 판별
 * @returns {{ next:'done'|'redeploy'|'manual-captcha'|'rejoin'|'unknown', label:string, reason:string, showRedeploy:boolean, showManual:boolean, showCheckHosting?:boolean }}
 */
function resolveDothomeNextAction(site) {
  if (site?.provider !== 'dothome') {
    return { next: 'done', label: '', reason: '', showRedeploy: false, showManual: false };
  }
  if (site.status === 'deployed' && isSiteNaverDone(site)) {
    return {
      next: 'done',
      label: '네이버 완료',
      reason: '배포·네이버 등록이 끝났습니다.',
      showRedeploy: false,
      showManual: true,
    };
  }

  const d = site.detail || {};
  const err = String(d.naverError || d.popupMessage || d.hostingError || '').trim();
  const st = String(d.naverStatus || '').toLowerCase();
  const hasUrl = !!(site.url || '').trim();
  const hostingMissing = d.hostingStatus === 'dns_missing'
    || d.hostingOk === false && d.hostingStatus === 'dns_missing'
    || /ENOTFOUND|서브도메인 DNS|DNS 없음|Non-existent/i.test(err);

  // 0) 호스팅 미개통 → 다시 배포 금지, 계정 폐기 후 재가입
  if (hostingMissing) {
    return {
      next: 'rejoin',
      label: '호스팅 미개통 → 계정 삭제 후 재가입',
      reason: d.hostingTip
        || '서브도메인 DNS가 없습니다. 다시 배포로는 불가합니다. 이 계정은 삭제하고 닷홈 탭에서 새로 가입하세요.',
      showRedeploy: false,
      showManual: false,
      showCheckHosting: false,
      showDiscard: true,
    };
  }

  const captchaFail = st === 'captcha'
    || (/캡챠|captcha|보안절차|수동캡챠/i.test(err) && !/meta_missing|메타태그|접근\s*실패|access_fail/i.test(err));
  const metaOrAccessFail = st === 'meta_missing' || st === 'access_fail'
    || /meta_missing|메타태그|접근\s*실패|access_fail/i.test(err);
  const ftpOrHostFail = /FTP|업로드|index\.html|ZIP|호스팅|DNS|연결|ECONN|타임아웃|timeout|로컬 사이트/i.test(err);
  const reachedNaver = captchaFail || metaOrAccessFail
    || !!d.naverMeta
    || /네이버|서치|소유확인|메타/i.test(err)
    || (String(d.from || '').includes('deploy-fail') && !!err && !ftpOrHostFail);
  const hasLocalSite = !!(d.siteDir || d.output);

  // 1) 캡챠/소유확인만 실패 → 사이트는 이미 올라간 상태 → 수동캡챠
  if (hasUrl && (captchaFail || metaOrAccessFail)) {
    return {
      next: 'manual-captcha',
      label: '다음: 수동캡챠',
      reason: metaOrAccessFail
        ? 'FTP·업로드는 됐고, 네이버가 메타/사이트 접근에 실패했습니다. 「수동캡챠」로 이어가세요. (캡챠 오답과 별개)'
        : 'FTP·사이트 업로드까지는 됐고, 네이버 소유확인 캡챠에서 실패했습니다. 「수동캡챠」만 하면 됩니다.',
      showRedeploy: true,
      showManual: true,
    };
  }

  // 2) 네이버 단계까지 갔거나 로컬 사이트가 있음 → 수동캡챠 우선
  if (hasUrl && (reachedNaver || (hasLocalSite && err && !ftpOrHostFail))) {
    return {
      next: 'manual-captcha',
      label: '다음: 수동캡챠',
      reason: err
        ? `네이버 단계에서 실패했습니다. 「수동캡챠」로 이어가세요.\n${err.slice(0, 120)}`
        : '사이트가 준비된 상태로 보입니다. 「수동캡챠」로 네이버 소유확인을 이어가세요.',
      showRedeploy: true,
      showManual: true,
    };
  }

  // 3) FTP/ZIP/호스팅 실패 또는 계정만 → 다시 배포
  if (ftpOrHostFail || site.status === 'account' || site.status === 'generated' || !hasUrl) {
    const reason = ftpOrHostFail
      ? `사이트 업로드 전·도중에 실패했습니다. 「다시 배포」부터 하세요.\n${err.slice(0, 120)}`
      : site.status === 'account'
        ? '닷홈 계정(무료호스팅)만 만든 상태입니다. ZIP/AI 「다시 배포」로 FTP·네이버까지 진행하세요.'
        : '사이트 배포가 끝나지 않았습니다. 「다시 배포」부터 하세요.';
    return {
      next: 'redeploy',
      label: '다음: 다시 배포',
      reason,
      showRedeploy: true,
      showManual: hasUrl, // URL 있으면 보조로 수동캡챠 노출(사이트 열린 경우)
      showCheckHosting: true,
    };
  }

  // 4) 정보 부족
  return {
    next: 'unknown',
    label: '다음: 다시 배포 권장',
    reason: err
      ? `실패 기록이 불명확합니다. 우선 「다시 배포」를 권장합니다.\n${err.slice(0, 120)}`
      : '실패 단계 기록이 없습니다. 사이트가 안 열리면 「다시 배포」, 열리면 「수동캡챠」를 쓰세요.',
    showRedeploy: true,
    showManual: hasUrl,
    showCheckHosting: true,
  };
}

function recordedNaverId(site) {
  return String(site?.detail?.naverAccountId || '').trim();
}

function sameNaverId(a, b) {
  const left = String(a || '').trim().toLowerCase();
  const right = String(b || '').trim().toLowerCase();
  return !!left && left === right;
}

/** 생성 사이트 일괄 선택 — 다시 배포 가능하고, 기록된 네이버 아이디가 로그인된 아이디와 같은 닷홈만 */
function canBulkRedeploySite(site) {
  if (site?.provider !== 'dothome') return false;
  if (isSiteNaverDone(site)) return false;
  const ftpId = String(site.detail?.ftpId || site.name || '').trim();
  if (!ftpId) return false;
  const loggedIn = String(naverSessionState?.accountId || '').trim();
  const ready = naverSessionState?.status === 'ready' && !!loggedIn;
  if (!ready || !sameNaverId(recordedNaverId(site), loggedIn)) return false;
  const next = resolveDothomeNextAction(site);
  return next.showRedeploy === true && next.next !== 'done' && next.next !== 'rejoin';
}

function siteDetailHtml(site) {
  const d = site.detail || {};
  if (site.provider === 'netlify') {
    const bits = [];
    if (d.title) bits.push(d.title);
    if (d.pageUrlCount) bits.push(`웹수집 ${d.pageUrlCount}URL`);
    if (d.brand) bits.push(d.brand);
    if (d.pages) bits.push(`${d.pages}페이지`);
    if (d.keywords) bits.push(`키워드 ${d.keywords}개`);
    if (isSiteNaverDone(site)) bits.push('네이버 완료');
    else if (String(d.naverStatus || '').toLowerCase() === 'captcha') {
      bits.push(d.naverMeta
        ? '네이버: 캡챠 실패(메타 배포됨→수동캡챠)'
        : '네이버: 캡챠 실패→수동캡챠');
    } else if (d.naverError) bits.push(`네이버 실패: ${String(d.naverError).slice(0, 48)}`);
    if (d.theme) bits.push(d.theme);
    return bits.join(' · ') || 'Netlify SEO 사이트';
  }
  if (site.provider === 'cloudflare') {
    const bits = [];
    if (d.title) bits.push(`타이틀 ${d.title}`);
    else if (d.keyword) bits.push(d.keyword);
    else if (d.brand) bits.push(d.brand);
    if (d.h1) bits.push(`H1 ${d.h1}`);
    const zipNm = pathBasename(d.sourcePath);
    if (zipNm) bits.push(`ZIP ${zipNm}`);
    else if (d.sourceType) bits.push(d.sourceType === 'zip' ? 'ZIP' : d.sourceType);
    if (isSiteNaverDone(site)) bits.push('네이버 완료');
    else if (d.naverError) bits.push(`원인: ${String(d.naverError).slice(0, 48)}`);
    else if (d.naverStatus) bits.push(`네이버 ${d.naverStatus}`);
    if (d.deployedAt) bits.push(`배포 ${formatDate(d.deployedAt)}`);
    if (d.notes) bits.push(d.notes);
    return bits.join(' · ') || 'Cloudflare Pages';
  }
  if (site.provider === 'vercel') {
    const bits = [];
    if (d.teamSlug || d.vercelUser) bits.push(d.teamSlug || d.vercelUser);
    if (d.naverAccountId) bits.push(`네이버 ${d.naverAccountId}`);
    if (d.naverFile) bits.push(d.naverFile);
    const zipNm = pathBasename(d.sourcePath);
    if (zipNm) bits.push(`ZIP ${zipNm}`);
    if (isSiteNaverDone(site)) bits.push('네이버 완료');
    else if (d.naverError) bits.push(`원인: ${String(d.naverError).slice(0, 48)}`);
    else if (d.naverStatus) bits.push(`네이버 ${d.naverStatus}`);
    if (d.deployedAt) bits.push(`배포 ${formatDate(d.deployedAt)}`);
    return bits.join(' · ') || 'Vercel';
  }
  if (site.provider === 'dothome') {
    const bits = [];
    const next = resolveDothomeNextAction(site);
    if (next.next !== 'done' && next.label) bits.push(next.label);
    if (d.hostId) bits.push(`회원 ${d.hostId}`);
    if (d.ftpId) bits.push(`FTP ${d.ftpId}`);
    if (d.title) bits.push(`타이틀 ${d.title}`);
    else if (d.keyword) bits.push(d.keyword);
    if (d.h1) bits.push(`H1 ${d.h1}`);
    const zipNm = pathBasename(d.sourcePath);
    if (zipNm) bits.push(`ZIP ${zipNm}`);
    else if (d.sourceType) bits.push(d.sourceType === 'zip' ? 'ZIP' : d.sourceType);
    if (isSiteNaverDone(site)) bits.push('네이버 완료');
    else if (d.naverError) bits.push(`원인: ${String(d.naverError).slice(0, 48)}`);
    else if (d.naverStatus) bits.push(`네이버 ${d.naverStatus}`);
    if (d.deployedAt) bits.push(`배포 ${formatDate(d.deployedAt)}`);
    else if (site.status === 'account') bits.push('계정만');
    return bits.join(' · ') || '닷홈 호스팅';
  }
  return '-';
}

function siteAccountIds(site) {
  const d = site?.detail || {};
  if (site.provider === 'netlify') {
    return {
      naverId: d.naverAccountId || '',
      netlifyId: d.netlifyAccountId || '',
    };
  }
  if (site.provider === 'cloudflare') {
    return {
      naverId: d.naverAccountId || '',
      netlifyId: d.accountId || '',
    };
  }
  if (site.provider === 'vercel') {
    return {
      naverId: d.naverAccountId || '',
      netlifyId: d.teamSlug || d.vercelUser || '',
    };
  }
  if (site.provider === 'dothome') {
    return {
      naverId: d.naverAccountId || '',
      netlifyId: '',
    };
  }
  return { naverId: '', netlifyId: '' };
}

function isCreatedSitesRow(site) {
  const from = String(site?.detail?.from || '').toLowerCase();
  // 설정 탭 전체실행/ZIP 배포는 배포결과 탭 전용
  if (/settings|pipeline/.test(from)) return false;
  return true;
}

function getFilteredCreatedSites() {
  const q = ($('sitesSearch')?.value || '').trim().toLowerCase();
  return createdSites
    .filter(isCreatedSitesRow)
    .filter((s) => sitesFilter === 'all' || s.provider === sitesFilter)
    .filter((s) => {
      if (!q) return true;
      const d = s.detail || {};
      const cred = lookupNaverCredentials(d.naverAccountId);
      const zip = pathBasename(d.sourcePath);
      const hay = [
        s.name, s.url, s.status, s.provider,
        d.brand, d.keyword, d.title, d.h1, d.ftpId, d.hostId, d.email, d.notes, d.phone,
        d.naverAccountId, d.netlifyAccountId, d.vercelUser, d.teamSlug, d.naverFile, d.projectName,
        cred.pw, zip, d.sourceType, d.sourcePath,
      ].join(' ').toLowerCase();
      return hay.includes(q);
    })
    .sort((a, b) => {
      const ta = new Date(a.createdAt || a.updatedAt || 0).getTime();
      const tb = new Date(b.createdAt || b.updatedAt || 0).getTime();
      return tb - ta;
    });
}

function renderCreatedSites() {
  const list = $('sitesList');
  if (!list) return;
  const rows = getFilteredCreatedSites();
  updateSitesStats(rows);
  if (!rows.length) {
    list.innerHTML = '<p class="empty-hint">표시할 생성 사이트가 없습니다. 넷리파이/Cloudflare/Vercel/닷홈에서 만들거나 「새로고침」으로 기존 데이터를 불러오세요.</p>';
    updateSitesRedeployBtn();
    return;
  }

  const wrap = document.createElement('div');
  wrap.className = 'site-card-list';
  const siteCards = [];

  for (const s of rows) {
    const prov = SITE_PROVIDER_META[s.provider] || { label: s.provider, cls: 'unknown' };
    const st = SITE_STATUS_META[s.status] || { label: s.status || '-', cls: 'unknown' };
    const url = (s.url || '').trim();
    const accounts = siteAccountIds(s);
    const canRetryNaver = (s.provider === 'netlify' || s.provider === 'cloudflare' || s.provider === 'vercel') && !!(s.url || '').trim();
    const naverDone = canRetryNaver && isSiteNaverDone(s);
    const indexRetry = canRetryNaver && needsNaverIndexRetry(s);
    let naverBtn = '';
    if (s.provider === 'cloudflare' && needsCloudflareNaverUi(s)) {
      const captchaBusy = isManualCaptchaBusy(s.url);
      const busyHint = captchaBusy
        ? '<div class="site-card-busy">수동캡챠 진행 중…</div>'
        : '';
      if (naverDone) {
        naverBtn = `
          <div class="site-card-next">
            <span class="status-pill success" title="Cloudflare 배포·네이버 완료${accounts.naverId ? ` · ${accounts.naverId}` : ''}">네이버 완료</span>
            ${busyHint}
            <div class="site-card-actions-inline">
              ${manualCaptchaButtonHtml({
                attrs: `data-sites-action="manual-captcha" data-id="${escapeHtml(s.id)}"`,
                url: s.url,
                cls: 'btn btn-ghost btn-sm',
              })}
            </div>
          </div>`;
      } else if (indexRetry) {
        const st = String(s.detail?.naverStatus || '').toLowerCase();
        const reason = s.detail?.naverError || s.detail?.naverStatus || '소유확인 미완료';
        const pillCls = st === 'captcha' ? 'manual' : 'indexed-fail';
        const pillLabel = st === 'captcha' ? '캡챠 대기' : '네이버 미완료';
        naverBtn = `
          <div class="site-card-next">
            <span class="status-pill ${pillCls}" title="${escapeHtml(reason)}">${escapeHtml(pillLabel)}</span>
            <div class="site-card-hint" title="${escapeHtml(reason)}">${escapeHtml(String(reason).split('\n')[0])}</div>
            ${busyHint}
            <div class="site-card-actions-inline">
              ${manualCaptchaButtonHtml({
                attrs: `data-sites-action="manual-captcha" data-id="${escapeHtml(s.id)}"`,
                url: s.url,
                cls: 'btn btn-warning btn-sm',
                title: '네이버 창에서 HTML태그 선택·캡챠 수동 입력 → 수집 자동 진행 (메타 재반영 시 Pages 재업로드)',
              })}
            </div>
          </div>`;
      } else {
        naverBtn = `
          <div class="site-card-next">
            <span class="status-pill indexed-fail" title="네이버 등록·수집 필요">네이버 대기</span>
            ${busyHint}
            <div class="site-card-actions-inline">
              ${manualCaptchaButtonHtml({
                attrs: `data-sites-action="manual-captcha" data-id="${escapeHtml(s.id)}"`,
                url: s.url,
                cls: 'btn btn-primary btn-sm',
                title: '수동캡챠로 소유확인·수집 진행',
              })}
            </div>
          </div>`;
      }
    } else if (s.provider === 'vercel' && canRetryNaver) {
      const captchaBusy = isManualCaptchaBusy(s.url);
      const busyHint = captchaBusy ? '<div class="site-card-busy">수동캡챠 진행 중…</div>' : '';
      const reason = s.detail?.naverError || s.detail?.naverStatus || '소유확인·수집 미완료';
      if (naverDone) {
        naverBtn = `
          <div class="site-card-next">
            <span class="status-pill success" title="Vercel 배포·네이버 완료${accounts.naverId ? ` · ${accounts.naverId}` : ''}">네이버 완료</span>
            ${busyHint}
            <div class="site-card-actions-inline">
              ${manualCaptchaButtonHtml({
                attrs: `data-sites-action="manual-captcha" data-id="${escapeHtml(s.id)}"`,
                url: s.url,
                cls: 'btn btn-ghost btn-sm',
                title: 'HTML 파일 소유확인을 다시 수동으로 진행',
              })}
            </div>
          </div>`;
      } else {
        naverBtn = `
          <div class="site-card-next">
            <span class="status-pill manual" title="${escapeHtml(reason)}">캡챠 대기</span>
            <div class="site-card-hint" title="${escapeHtml(reason)}">${escapeHtml(String(reason).split('\n')[0])}</div>
            ${busyHint}
            <div class="site-card-actions-inline">
              ${manualCaptchaButtonHtml({
                attrs: `data-sites-action="manual-captcha" data-id="${escapeHtml(s.id)}"`,
                url: s.url,
                cls: 'btn btn-warning btn-sm',
                title: '로그인된 네이버 창에서 HTML 파일 선택·캡챠 수동 입력 → 수집 자동 진행',
              })}
            </div>
          </div>`;
      }
    } else if (canRetryNaver) {
      if (naverDone) {
        naverBtn = `
          <span class="status-pill success" title="네이버 소유확인·인덱싱 신청 완료${accounts.naverId ? ` · ${accounts.naverId}` : ''}">네이버 완료</span>
          ${manualCaptchaButtonHtml({
            attrs: `data-sites-action="manual-captcha" data-id="${escapeHtml(s.id)}"`,
            url: s.url,
            cls: 'btn btn-ghost btn-sm',
          })}`;
      } else if (indexRetry) {
        naverBtn = `
          <span class="status-pill indexed-fail" title="${escapeHtml(s.detail?.naverError || s.detail?.naverStatus || '소유확인 미완료')}">네이버 미완료</span>
          ${manualCaptchaButtonHtml({
            attrs: `data-sites-action="manual-captcha" data-id="${escapeHtml(s.id)}"`,
            url: s.url,
            cls: 'btn btn-warning btn-sm',
            title: '네이버 창에서 HTML태그 선택·캡챠 수동 입력 → 수집 자동 진행',
          })}
          <button class="btn btn-ghost btn-sm" type="button" data-sites-action="retry-naver" data-id="${escapeHtml(s.id)}" title="HTML 인증부터 다시">인증재시도</button>`;
      } else {
        naverBtn = `<button class="btn btn-primary btn-sm" type="button" data-sites-action="retry-naver" data-id="${escapeHtml(s.id)}" title="네이버 HTML 인증 추출 → head 삽입 → Netlify 재배포">네이버 인증</button>`;
      }
    } else if (s.provider === 'dothome') {
      const dhNext = resolveDothomeNextAction(s);
      if (dhNext.next === 'done') {
        naverBtn = `
          <span class="status-pill success" title="닷홈 배포·네이버 완료${accounts.naverId ? ` · ${accounts.naverId}` : ''}">네이버 완료</span>
          ${manualCaptchaButtonHtml({
            attrs: `data-sites-action="manual-captcha" data-id="${escapeHtml(s.id)}"`,
            url: s.url,
            cls: 'btn btn-ghost btn-sm',
          })}`;
      } else if (needsDothomeContinue(s)) {
        const nextPillCls = dhNext.next === 'rejoin'
          ? 'error'
          : (dhNext.next === 'manual-captcha' ? 'manual' : 'indexed-fail');
        const redeployBusy = isDothomeRedeployBusy(s.id);
        const captchaBusy = isManualCaptchaBusy(s.url);
        const anyBusy = redeployBusy || captchaBusy;
        const redeployCls = (dhNext.next === 'redeploy' || dhNext.next === 'unknown')
          ? 'btn btn-primary btn-sm'
          : 'btn btn-ghost btn-sm';
        const captchaCls = dhNext.next === 'manual-captcha'
          ? 'btn btn-warning btn-sm'
          : 'btn btn-ghost btn-sm';
        const redeployLabel = dhNext.next === 'redeploy' || dhNext.next === 'unknown'
          ? '▶ 다시 배포'
          : '다시 배포';
        const captchaTitle = dhNext.next === 'manual-captcha'
          ? dhNext.reason
          : '사이트가 이미 열려 있을 때만 사용 (업로드가 안 됐으면 다시 배포 먼저)';
        const redeployTitle = dhNext.next === 'redeploy' || dhNext.next === 'unknown'
          ? dhNext.reason
          : '전체를 처음부터 다시 FTP·네이버 진행 (캡챠만 실패면 수동캡챠 권장)';
        const busyHint = redeployBusy
          ? '<div class="site-card-busy">다시 배포 진행 중…</div>'
          : (captchaBusy ? '<div class="site-card-busy">수동캡챠 진행 중…</div>' : '');
        naverBtn = `
          <div class="site-card-next">
            <span class="status-pill ${nextPillCls}" title="${escapeHtml(dhNext.reason)}">${escapeHtml(dhNext.label)}</span>
            <div class="site-card-hint" title="${escapeHtml(dhNext.reason)}">${escapeHtml(dhNext.reason.split('\n')[0])}</div>
            ${busyHint}
            <div class="site-card-actions-inline">
              ${dhNext.next === 'rejoin' || dhNext.showDiscard ? `
                <button class="btn btn-danger btn-sm" type="button" data-sites-action="discard-dead" data-id="${escapeHtml(s.id)}" title="미개통 계정·목록 삭제 후 닷홈에서 새로 가입">계정 삭제</button>
              ` : ''}
              ${dhNext.showRedeploy ? dothomeRedeployButtonHtml({
                id: s.id,
                cls: redeployCls,
                title: anyBusy && !redeployBusy ? '다른 작업 진행 중' : redeployTitle,
                label: redeployLabel,
                forceDisabled: captchaBusy,
              }) : ''}
              ${dhNext.showManual ? manualCaptchaButtonHtml({
                attrs: `data-sites-action="manual-captcha" data-id="${escapeHtml(s.id)}"${redeployBusy ? ' disabled' : ''}`,
                url: s.url,
                cls: captchaCls,
                title: captchaTitle,
              }) : ''}
              ${dhNext.showCheckHosting && dhNext.next !== 'rejoin' ? `
                <button class="btn btn-ghost btn-sm" type="button" data-sites-action="check-hosting" data-id="${escapeHtml(s.id)}">호스팅 확인</button>
              ` : ''}
            </div>
          </div>`;
      }
    }
    let statusPill = `<span class="status-pill ${st.cls}">${st.label}</span>`;
    let statusHint = '';
    if (s.provider === 'dothome') {
      const dhSt = resolveDothomeNextAction(s);
      if (dhSt.next === 'done') {
        statusPill = `<span class="status-pill success" title="${escapeHtml(dhSt.reason)}">배포됨</span>`;
      } else if (dhSt.next === 'manual-captcha') {
        statusPill = `<span class="status-pill manual" title="${escapeHtml(dhSt.reason)}">캡챠 대기</span>`;
        statusHint = '수동캡챠만';
      } else if (dhSt.next === 'rejoin') {
        statusPill = `<span class="status-pill error" title="${escapeHtml(dhSt.reason)}">호스팅 미개통</span>`;
        statusHint = '계정 삭제 후 재가입';
      } else if (dhSt.next === 'redeploy') {
        statusHint = '다시 배포 필요';
      } else if (dhSt.next === 'unknown') {
        statusHint = '다시 배포 권장';
      }
    }
    const detailText = siteDetailHtml(s);
    const naverCred = lookupNaverCredentials(accounts.naverId || s.detail?.naverAccountId);
    const srcInfo = siteSourceInfo(s);
    const hostLabel = s.provider === 'vercel' ? 'Vercel' : 'Netlify';
    const metaBits = [
      accounts.netlifyId ? `${hostLabel} ${accounts.netlifyId}` : '',
      s.createdAt ? formatDate(s.createdAt) : '',
    ].filter(Boolean);
    const naverIdBtn = accounts.naverId
      ? `<button class="btn btn-ghost btn-sm" type="button" data-sites-action="set-naver-id" data-id="${escapeHtml(s.id)}" title="네이버 아이디 수정">${s.detail?.naverIdManual ? '수동ID' : 'ID수정'}</button>`
      : `<button class="btn btn-ghost btn-sm" type="button" data-sites-action="set-naver-id" data-id="${escapeHtml(s.id)}" title="네이버 아이디 수동 입력">ID입력</button>`;

    const card = document.createElement('article');
    card.className = 'site-card';
    card.innerHTML = `
      <div class="site-card-body">
        <div class="site-card-top">
          <div class="site-card-title-row">
            ${canBulkRedeploySite(s) ? `<label class="site-select" title="다시 배포 · 기록된 네이버 아이디가 로그인된 아이디와 같습니다"><input type="checkbox" data-sites-select="1" data-id="${escapeHtml(s.id)}" ${selectedRedeployIds.has(s.id) ? 'checked' : ''}></label>` : ''}
            ${canBulkAutoCaptchaSite(s) ? `<label class="site-select" title="자동 캡챠 · 기록된 네이버 아이디가 로그인된 아이디와 같습니다"><input type="checkbox" data-sites-captcha="1" data-id="${escapeHtml(s.id)}" ${selectedSiteCaptchaIds.has(s.id) ? 'checked' : ''}></label>` : ''}
            <span class="provider-pill ${prov.cls}">${prov.label}</span>
            <strong class="site-card-name" title="${escapeHtml(s.name || '')}">${escapeHtml(s.name || '-')}</strong>
            ${statusPill}
            ${statusHint ? `<span class="site-card-status-hint">${escapeHtml(statusHint)}</span>` : ''}
          </div>
          ${s.detail?.title ? `<div class="site-card-subtitle" title="${escapeHtml(s.detail.title)}">${escapeHtml(s.detail.title)}</div>` : ''}
          ${url ? `<div class="site-card-url">
            <a href="${escapeHtml(url)}" target="_blank" rel="noopener" title="${escapeHtml(url)}">${escapeHtml(url)}</a>
            <button class="btn btn-ghost btn-sm url-copy-btn" type="button" data-sites-action="copy" data-url-enc="${encodeURIComponent(url)}">복사</button>
          </div>` : '<div class="site-card-url muted">URL 없음</div>'}
          ${deployCredsHtml({
            naverId: naverCred.id,
            naverPw: naverCred.pw,
            zipName: srcInfo.zipName,
            sourceLabel: srcInfo.label,
          })}
          <div class="site-card-meta">
            ${metaBits.map((b) => `<span title="${escapeHtml(b)}">${escapeHtml(b)}</span>`).join('')}
          </div>
          ${detailText ? `<div class="site-card-detail" title="${escapeHtml(detailText)}">${escapeHtml(detailText)}</div>` : ''}
          <div class="site-card-index">${renderSiteIndexCell(s)}</div>
        </div>
        <div class="site-card-actions">
          ${naverBtn}
          ${naverIdBtn}
          <button class="btn btn-danger btn-sm" type="button" data-sites-action="delete" data-id="${escapeHtml(s.id)}">삭제</button>
        </div>
      </div>`;
    siteCards.push({
      iso: s.createdAt || s.updatedAt || s.detail?.deployedAt,
      indexed: s.indexed,
      id: s.id,
      node: card,
    });
  }
  const siteFolds = document.createElement('div');
  siteFolds.className = 'date-fold-list';
  mountDateFolds(siteFolds, siteCards, {
    panel: 'sites',
    dateOf: (item) => item.iso,
    indexedOf: (item) => item.indexed,
    renderItem: (body, item) => body.appendChild(item.node),
    onCheck: (group) => {
      const ids = group.items.map((item) => item.id).filter(Boolean);
      runSitesIndexCheck(ids);
    },
  });
  wrap.appendChild(siteFolds);
  list.innerHTML = '';
  list.appendChild(wrap);
  updateSitesRedeployBtn();
  updateSitesCaptchaButtons();
}

function allRedeployableSites() {
  return (createdSites || []).filter((s) => isCreatedSitesRow(s) && canBulkRedeploySite(s));
}

function loggedInNaverAccount() {
  const id = String(naverSessionState?.accountId || '').trim();
  const ready = naverSessionState?.status === 'ready' && !!id;
  if (!ready) return null;
  const row = (config.naverAccounts || []).find((a) => String(a?.id || '').trim() === id);
  const pw = String(row?.pw || '').trim();
  if (!pw) return { id, pw: '', missingPw: true, siteCount: row?.siteCount ?? null };
  return { id, pw, siteCount: row?.siteCount ?? null };
}

function updateSitesRedeployBtn() {
  const btn = $('sitesRedeploySelectedBtn');
  for (const id of [...selectedRedeployIds]) {
    const site = createdSites.find((s) => s.id === id);
    if (!canBulkRedeploySite(site)) selectedRedeployIds.delete(id);
  }
  const n = selectedRedeployIds.size;
  if (btn) {
    btn.disabled = n < 2;
    btn.textContent = n > 0 ? `선택 다시 배포 (${n})` : '선택 다시 배포';
  }
  const selectBtn = $('sitesSelectRedeployableBtn');
  if (selectBtn) {
    const rows = allRedeployableSites();
    const allOn = rows.length > 0 && rows.every((s) => selectedRedeployIds.has(s.id));
    selectBtn.disabled = rows.length === 0;
    selectBtn.textContent = allOn
      ? '다시배포 선택 해제'
      : `다시배포 가능 전체 선택${rows.length ? ` (${rows.length})` : ''}`;
  }
}

function createdSiteNeedsAutoCaptcha(site) {
  if (!site || !isCreatedSitesRow(site)) return false;
  if (!(site.url || '').trim() || isSiteNaverDone(site)) return false;
  const d = site.detail || {};
  const st = String(d.naverStatus || '').toLowerCase();
  if (site.provider === 'vercel' && (st === 'captcha' || st === 'error' || st === 'fail' || st === 'failed' || d.naverError)) {
    return true;
  }
  return resultNeedsCaptcha({
    status: st,
    error: d.naverError || d.error || '',
    popupMessage: d.popupMessage || '',
    url: site.url,
  });
}

function canBulkAutoCaptchaSite(site) {
  if (!createdSiteNeedsAutoCaptcha(site)) return false;
  if (!String(site?.url || '').trim()) return false;
  const loggedIn = String(naverSessionState?.accountId || '').trim();
  const ready = naverSessionState?.status === 'ready' && !!loggedIn;
  if (!ready || !sameNaverId(recordedNaverId(site), loggedIn)) return false;
  return true;
}

function allAutoCaptchaSites() {
  return (createdSites || []).filter((s) => isCreatedSitesRow(s) && canBulkAutoCaptchaSite(s));
}

function updateSitesCaptchaButtons() {
  for (const id of [...selectedSiteCaptchaIds]) {
    const site = createdSites.find((s) => s.id === id);
    if (!canBulkAutoCaptchaSite(site)) selectedSiteCaptchaIds.delete(id);
  }
  const rows = allAutoCaptchaSites();
  const n = selectedSiteCaptchaIds.size;
  const selectBtn = $('sitesSelectCaptchaBtn');
  const runBtn = $('sitesAutoCaptchaBtn');
  if (selectBtn) {
    const allOn = rows.length > 0 && rows.every((s) => selectedSiteCaptchaIds.has(s.id));
    selectBtn.disabled = rows.length === 0 || sitesAutoCaptchaRunning;
    selectBtn.textContent = allOn
      ? '캡챠 선택 해제'
      : `캡챠 가능 전체 선택${rows.length ? ` (${rows.length})` : ''}`;
  }
  if (runBtn) {
    runBtn.disabled = n < 1 || sitesAutoCaptchaRunning;
    runBtn.textContent = n > 0 ? `선택 캡챠 자동 (${n})` : '선택 캡챠 자동';
  }
}

function toggleSelectCaptchaSites() {
  const logged = loggedInNaverAccount();
  if (!logged?.id) {
    alert('로그인된 네이버 아이디가 없습니다.\n우측 상단 「네이버 로그인」 후 캡챠할 사이트를 선택하세요.');
    return;
  }
  const rows = allAutoCaptchaSites();
  if (!rows.length) {
    alert(`기록된 네이버 아이디가 ${logged.id}인 캡챠 대상이 없습니다.`);
    return;
  }
  const allOn = rows.every((s) => selectedSiteCaptchaIds.has(s.id));
  for (const site of rows) {
    if (allOn) selectedSiteCaptchaIds.delete(site.id);
    else selectedSiteCaptchaIds.add(site.id);
  }
  renderCreatedSites();
}

async function runSelectedSiteAutoCaptcha() {
  const logged = loggedInNaverAccount();
  if (!logged?.id) {
    return alert('로그인된 네이버 아이디가 없습니다.\n우측 상단 「네이버 로그인」 후 다시 시도하세요.');
  }
  if (logged.missingPw) {
    return alert(`로그인된 네이버 아이디 ${logged.id}의 비밀번호가 설정에 없습니다.`);
  }
  const ids = [...selectedSiteCaptchaIds].filter((id) => canBulkAutoCaptchaSite(createdSites.find((s) => s.id === id)));
  if (!ids.length) {
    return alert(`기록된 네이버 아이디가 ${logged.id}인 캡챠 대상을 선택하세요.`);
  }
  if (sitesAutoCaptchaRunning) return alert('자동 캡챠가 진행 중입니다.');
  const names = ids.map((id) => {
    const site = createdSites.find((s) => s.id === id);
    const label = site?.name || site?.url || id;
    const recorded = recordedNaverId(site);
    return recorded ? `${label} (${recorded})` : label;
  });
  if (!confirm(
    `선택한 ${ids.length}개를 ${logged.id}로 자동 캡챠한 뒤, 수집 주기부터 자동으로 이어갈까요?\n\n`
    + `${names.join('\n')}\n\n`
    + '한 건이 끝나야 다음 건을 시작합니다.',
  )) return;

  sitesAutoCaptchaRunning = true;
  updateSitesCaptchaButtons();
  let ok = 0;
  let fail = 0;
  try {
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      const site = createdSites.find((s) => s.id === id);
      if (!site?.url) {
        fail += 1;
        continue;
      }
      logLine(`═══ 자동 캡챠 ${i + 1}/${ids.length}: ${site.url} · 네이버 ${logged.id} ═══`);
      setSitesIndexProgress(`자동 캡챠 ${i + 1}/${ids.length}: ${site.url}`, true);
      try {
        const out = await window.electronAPI.autoCaptchaCollect({
          siteUrl: site.url,
          siteDir: site.detail?.siteDir || site.detail?.output || '',
          siteSlug: site.detail?.projectName || site.detail?.ftpId || site.name || '',
          ftpId: site.detail?.ftpId || '',
          naverAccountId: recordedNaverId(site) || logged.id,
          createdSiteId: site.id,
          sourceType: site.detail?.sourceType || '',
          sourcePath: site.detail?.sourcePath || '',
          verifyMethod: site.provider === 'vercel' ? 'file' : 'meta',
        });
        if (out?.createdSites) createdSites = out.createdSites;
        if (out?.ok) {
          selectedSiteCaptchaIds.delete(id);
          ok += 1;
          logLine(`✔ 자동 캡챠 완료: ${out.message || site.url}`);
        } else {
          fail += 1;
          logLine(`⚠ 자동 캡챠: ${out?.message || out?.error || '실패'}`);
        }
        renderCreatedSites();
      } catch (e) {
        fail += 1;
        logLine(`[ERROR] 자동 캡챠: ${e.message}`);
      }
    }
  } finally {
    sitesAutoCaptchaRunning = false;
    setSitesIndexProgress('', false);
    renderCreatedSites();
    alert(`자동 캡챠 종료\n성공 ${ok}건 · 실패 ${fail}건`);
  }
}

function toggleSelectRedeployableSites() {
  const logged = loggedInNaverAccount();
  if (!logged?.id) {
    alert('로그인된 네이버 아이디가 없습니다.\n우측 상단 「네이버 로그인」 후 다시 배포할 사이트를 선택하세요.');
    return;
  }
  const rows = allRedeployableSites();
  if (!rows.length) {
    alert(`기록된 네이버 아이디가 ${logged.id}인 다시 배포 가능 닷홈이 없습니다.`);
    return;
  }
  const allOn = rows.every((s) => selectedRedeployIds.has(s.id));
  for (const site of rows) {
    if (allOn) selectedRedeployIds.delete(site.id);
    else selectedRedeployIds.add(site.id);
  }
  renderCreatedSites();
}

async function refreshDothomeHostingChecks(sites = createdSites) {
  const targets = (sites || []).filter((s) => {
    if (s?.provider !== 'dothome') return false;
    if (s.status === 'deployed' && isSiteNaverDone(s)) return false;
    const ftpId = String(s.detail?.ftpId || s.name || '').trim();
    if (!ftpId) return false;
    // 이미 ready면 스킵, 미확인/미개통/에러는 재확인
    return s.detail?.hostingStatus !== 'ready';
  }).slice(0, 20);

  if (!targets.length || !window.electronAPI?.dothomeCheckHosting) return false;

  let changed = false;
  await Promise.all(targets.map(async (s) => {
    try {
      const ftpId = String(s.detail?.ftpId || s.name || '').trim();
      const out = await window.electronAPI.dothomeCheckHosting({
        ftpId,
        url: s.url || '',
        createdSiteId: s.id,
      });
      if (out?.createdSites) {
        createdSites = out.createdSites;
        changed = true;
      } else if (out?.status) {
        const idx = createdSites.findIndex((x) => x.id === s.id);
        if (idx >= 0) {
          createdSites[idx] = {
            ...createdSites[idx],
            detail: {
              ...(createdSites[idx].detail || {}),
              hostingStatus: out.status,
              hostingOk: !!out.ok,
              hostingIp: out.ip || '',
              hostingError: out.error || '',
              hostingTip: out.tip || '',
              hostingCheckedAt: new Date().toISOString(),
            },
          };
          changed = true;
        }
      }
    } catch { /* ignore one */ }
  }));
  return changed;
}

async function checkDothomeHostingForSite(id) {
  const site = createdSites.find((s) => s.id === id);
  if (!site) return alert('사이트를 찾을 수 없습니다.');
  const ftpId = String(site.detail?.ftpId || site.name || '').trim();
  if (!ftpId) return alert('FTP 아이디가 없습니다.');
  setSitesIndexProgress(`호스팅 DNS 확인: ${ftpId}`, true);
  try {
    const out = await window.electronAPI.dothomeCheckHosting({
      ftpId,
      url: site.url || '',
      createdSiteId: site.id,
    });
    if (out?.createdSites) createdSites = out.createdSites;
    else await loadCreatedSites(false);
    renderCreatedSites();
    if (out?.ok) {
      setSitesIndexProgress(`✔ 호스팅 개통됨: ${ftpId} (${out.ip || ''})`, true);
      alert(`호스팅 개통 확인\n${out.host}\nIP: ${out.ip || '-'}\n\n「다시 배포」를 진행하세요.`);
    } else if (out?.status === 'dns_error') {
      setSitesIndexProgress('', false);
      alert(
        `DNS 일시 조회 실패\n${out?.host || ftpId}\n\n`
        + `${out?.tip || out?.error || ''}\n\n`
        + '미개통으로 확정되지 않았습니다. 잠시 후 다시 확인하거나 배포를 시도해 보세요.',
      );
    } else {
      setSitesIndexProgress('', false);
      alert(
        `호스팅 미개통\n${out?.host || ftpId}\n\n`
        + `${out?.tip || out?.error || '서브도메인 DNS가 없습니다.'}\n\n`
        + '「계정 삭제」로 이 계정을 버리고 닷홈 탭에서 새로 가입하세요. (다시 배포 불가)',
      );
    }
  } catch (e) {
    setSitesIndexProgress('', false);
    alert(e.message || String(e));
  }
}

async function loadCreatedSites(forceSync = true, { checkHosting = true } = {}) {
  try {
    createdSites = forceSync
      ? (await window.electronAPI.syncCreatedSites()) || []
      : (await window.electronAPI.loadCreatedSites({ sync: false })) || [];
  } catch {
    createdSites = [];
  }
  renderCreatedSites();
  if (currentTabName === 'keywords') renderKeywordsResults();
  // DNS 검사는 UI(탭)를 막지 않도록 백그라운드 실행
  if (checkHosting) {
    Promise.resolve()
      .then(() => refreshDothomeHostingChecks(createdSites))
      .then((changed) => {
        if (changed) {
          renderCreatedSites();
          if (currentTabName === 'keywords') renderKeywordsResults();
        }
      })
      .catch(() => {});
  }
}

function filterCreatedSites() {
  renderCreatedSites();
}

function dateKeyLocal(iso) {
  const d = new Date(iso || 0);
  if (Number.isNaN(d.getTime()) || !iso) return '날짜 미상';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isDeployFailedSite(site) {
  if (!site) return false;
  const st = String(site.status || '').toLowerCase();
  if (st === 'error' || st === 'fail' || st === 'failed') return true;
  const d = site.detail || {};
  if (d.deployOk === false || d.deployed === false) return true;
  const ns = String(d.naverStatus || '').toLowerCase();
  const url = String(site.url || '').trim();
  // URL 없고 배포/네이버 오류 흔적 → 실패
  if (!url && (d.naverError || d.error || d.deployError || /^(error|fail|failed)$/i.test(ns))) {
    return true;
  }
  return false;
}

function collectKeywordEntries() {
  return createdSites
    .filter(isCreatedSitesRow)
    .map((s) => {
      const d = s.detail || {};
      const src = siteSourceInfo(s);
      const prov = SITE_PROVIDER_META[s.provider] || { label: s.provider || '-', cls: 'unknown' };
      const title = String(d.title || '').trim();
      const h1 = String(d.h1 || '').trim();
      const keyword = String(d.keyword || title || h1 || '').trim();
      const failed = isDeployFailedSite(s);
      return {
        id: s.id,
        date: dateKeyLocal(s.createdAt || s.updatedAt || d.deployedAt),
        createdAt: s.createdAt || s.updatedAt || d.deployedAt || '',
        title,
        h1,
        keyword,
        sourceLabel: src.label || (src.zipName ? 'ZIP' : '-'),
        sourceKind: src.kind,
        zipName: src.zipName,
        provider: s.provider,
        providerLabel: prov.label,
        providerCls: prov.cls,
        url: s.url || '',
        name: s.name || '',
        status: s.status || '',
        failed,
        indexed: s.indexed,
        indexCheckedAt: s.indexCheckedAt || '',
        indexMessage: s.indexMessage || '',
        site: s,
      };
    })
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      const ta = new Date(a.createdAt || 0).getTime();
      const tb = new Date(b.createdAt || 0).getTime();
      return tb - ta;
    });
}

function getFilteredKeywordEntries() {
  const q = ($('keywordsSearch')?.value || '').trim().toLowerCase();
  const rows = collectKeywordEntries();
  if (!q) return rows;
  return rows.filter((r) => {
    const hay = [
      r.title, r.h1, r.keyword, r.zipName, r.sourceLabel,
      r.name, r.url, r.provider, r.providerLabel, r.date,
      r.failed ? '실패' : '',
    ].join(' ').toLowerCase();
    return hay.includes(q);
  });
}

function updateKeywordsStats(rows) {
  const dates = new Set(rows.map((r) => r.date));
  const zipN = rows.filter((r) => r.sourceKind === 'zip').length;
  const aiN = rows.length - zipN;
  const failN = rows.filter((r) => r.failed).length;
  const withUrl = rows.filter((r) => !!(r.url || '').trim()).length;
  const indexed = rows.filter((r) => r.indexed === true).length;
  const pending = rows.filter((r) => (r.url || '').trim() && r.indexed !== true).length;
  if ($('kwStatTotal')) $('kwStatTotal').textContent = String(rows.length);
  if ($('kwStatDays')) $('kwStatDays').textContent = String(dates.size);
  if ($('kwStatZip')) $('kwStatZip').textContent = String(zipN);
  if ($('kwStatAi')) $('kwStatAi').textContent = String(aiN);
  if ($('kwStatFail')) $('kwStatFail').textContent = String(failN);
  const delBtn = $('keywordsDeleteFailedBtn');
  if (delBtn) {
    delBtn.disabled = failN === 0;
    delBtn.textContent = failN ? `실패 항목 삭제 (${failN})` : '실패 항목 삭제';
  }
  const hint = $('keywordsIndexHint');
  if (hint) {
    hint.textContent = withUrl
      ? `URL ${withUrl}건 · 인덱싱됨 ${indexed}건 · 미확인/미인덱싱 ${pending}건 · 배포 실패 ${failN}건 (네이버 site: 검색 · 로그인 불필요)`
      : (failN
        ? `배포 실패 ${failN}건 · 인덱싱 확인할 URL이 없습니다.`
        : '생성 사이트 기준으로 날짜별 타이틀·H1·플랫폼·인덱싱을 모읍니다.');
  }
}

function renderKwIndexCell(row) {
  // 생성사이트와 동일한 인덱싱 셀 — 액션만 keywords용 data 속성
  const site = row.site || row;
  const url = (site?.url || row.url || '').trim();
  if (!url) {
    return '<span class="status-pill indexed-pending" style="opacity:0.5">—</span>';
  }
  const idAttr = escapeHtml(row.id || site.id || '');
  if (row.indexed === true || site.indexed === true) {
    const when = (row.indexCheckedAt || site.indexCheckedAt)
      ? `<div style="font-size:10px;color:var(--text-dim);margin-top:2px;">${formatDate(row.indexCheckedAt || site.indexCheckedAt)}</div>`
      : '';
    return `<span class="status-pill indexed-yes" title="${escapeHtml(row.indexMessage || site.indexMessage || '인덱싱됨')}">인덱싱됨</span>${when}
      <div class="index-actions"><button class="btn btn-ghost btn-sm" type="button" data-kw-action="check-index" data-id="${idAttr}" title="재확인">재확인</button></div>`;
  }
  if (row.indexed === false || site.indexed === false) {
    const when = (row.indexCheckedAt || site.indexCheckedAt)
      ? `<div style="font-size:10px;color:var(--text-dim);margin-top:2px;">${formatDate(row.indexCheckedAt || site.indexCheckedAt)}</div>`
      : '';
    return `<span class="status-pill indexed-no">미인덱싱</span>${when}
      <div class="index-actions"><button class="btn btn-ghost btn-sm" type="button" data-kw-action="check-index" data-id="${idAttr}">재확인</button></div>`;
  }
  if ((row.indexed === null || site.indexed === null) && (row.indexMessage || site.indexMessage)) {
    return `<span class="status-pill indexed-fail">${escapeHtml(row.indexMessage || site.indexMessage)}</span>
      <button class="btn btn-ghost btn-sm" type="button" data-kw-action="check-index" data-id="${idAttr}">재시도</button>`;
  }
  return `<span class="status-pill indexed-pending">미확인</span>
    <button class="btn btn-ghost btn-sm" type="button" data-kw-action="check-index" data-id="${idAttr}">확인</button>`;
}

function renderKeywordsResults() {
  const list = $('keywordsList');
  if (!list) return;
  const rows = getFilteredKeywordEntries();
  updateKeywordsStats(rows);
  if (!rows.length) {
    list.innerHTML = '<p class="empty-hint">표시할 키워드 결과가 없습니다. 생성 사이트에서 배포한 뒤 「새로고침」하세요.</p>';
    return;
  }

  const byDate = new Map();
  for (const r of rows) {
    if (!byDate.has(r.date)) byDate.set(r.date, []);
    byDate.get(r.date).push(r);
  }

  const frag = document.createDocumentFragment();
  for (const [date, items] of byDate) {
    const zipN = items.filter((r) => r.sourceKind === 'zip').length;
    const aiN = items.length - zipN;
    const failN = items.filter((r) => r.failed).length;
    const section = document.createElement('section');
    section.className = 'kw-day-group';
    section.innerHTML = `
      <div class="kw-day-header">
        <strong class="kw-day-date">${escapeHtml(date)}</strong>
        <span class="kw-day-count">총 <b>${items.length}</b>개</span>
        <span class="kw-day-pill zip">ZIP ${zipN}</span>
        <span class="kw-day-pill ai">AI/기타 ${aiN}</span>
        ${failN ? `<span class="kw-day-pill" style="color:#fecaca;border-color:rgba(239,68,68,.4);background:rgba(239,68,68,.12)">실패 ${failN}</span>` : ''}
      </div>`;
    const table = document.createElement('div');
    table.className = 'kw-table';
    table.innerHTML = `
      <div class="kw-table-head">
        <span>타이틀</span>
        <span>H1</span>
        <span>제작</span>
        <span>상태</span>
        <span>인덱싱</span>
        <span>ZIP / 출처</span>
      </div>`;
    for (const r of items) {
      const row = document.createElement('div');
      row.className = `kw-table-row${r.failed ? ' is-failed' : ''}`;
      const titleShow = r.failed
        ? (r.title || r.keyword || r.zipName || r.name || '배포 실패')
        : (r.title || r.keyword || '(타이틀 없음)');
      const h1Show = r.h1 || (r.failed ? '-' : '(H1 없음)');
      const statusHtml = r.failed
        ? '<span class="kw-fail-pill">실패</span>'
        : '<span class="kw-ok-pill">배포</span>';
      row.innerHTML = `
        <span class="kw-col-title" title="${escapeHtml(`${r.providerLabel || ''} ${titleShow}`.trim())}">
          <span class="kw-platform-pill ${escapeHtml(r.providerCls || 'unknown')}">${escapeHtml(r.providerLabel || '-')}</span>
          <span class="kw-title-text">${escapeHtml(titleShow)}</span>
        </span>
        <span class="kw-col-h1" title="${escapeHtml(h1Show)}">${escapeHtml(h1Show)}</span>
        <span class="kw-col-src"><span class="kw-src-pill ${escapeHtml(r.sourceKind)}">${escapeHtml(r.sourceLabel || '-')}</span></span>
        <span class="kw-col-status">${statusHtml}</span>
        <span class="kw-col-index">${renderKwIndexCell(r)}</span>
        <span class="kw-col-zip" title="${escapeHtml(r.zipName || r.name || '')}">${escapeHtml(r.zipName || r.name || '-')}</span>`;
      table.appendChild(row);
    }
    section.appendChild(table);
    frag.appendChild(section);
  }
  list.innerHTML = '';
  list.appendChild(frag);
}

async function copyKeywordsSummary() {
  const rows = getFilteredKeywordEntries();
  if (!rows.length) return alert('복사할 키워드가 없습니다.');
  const byDate = new Map();
  for (const r of rows) {
    if (!byDate.has(r.date)) byDate.set(r.date, []);
    byDate.get(r.date).push(r);
  }
  const lines = [];
  for (const [date, items] of byDate) {
    lines.push(`# ${date} (${items.length}개)`);
    for (const r of items) {
      const tag = r.providerLabel ? `[${r.providerLabel}] ` : '';
      const fail = r.failed ? ' · 실패' : '';
      lines.push(`- ${tag}타이틀: ${r.title || r.keyword || '-'}${fail}`);
      lines.push(`  H1: ${r.h1 || '-'}`);
      lines.push(`  제작: ${r.sourceLabel || '-'}${r.zipName ? ` · ${r.zipName}` : ''}`);
      if (r.url) lines.push(`  URL: ${r.url}`);
    }
    lines.push('');
  }
  await copyToClipboard(lines.join('\n').trim(), `📋 키워드 ${rows.length}건 복사됨`, { sitesTab: true });
}

async function deleteFailedKeywordSites() {
  const failed = collectKeywordEntries().filter((r) => r.failed && r.id);
  if (!failed.length) {
    alert('삭제할 실패 항목이 없습니다.');
    return;
  }
  if (!confirm(
    `배포 실패 ${failed.length}건을 목록에서 삭제할까요?\n`
    + '(실제 호스팅/배포는 삭제되지 않습니다)',
  )) return;
  const failIds = new Set(failed.map((r) => r.id));
  const next = (createdSites || []).filter((s) => !failIds.has(s.id));
  createdSites = (await window.electronAPI.saveCreatedSites(next)) || next;
  renderCreatedSites();
  renderKeywordsResults();
  logLine(`[키워드] 배포 실패 ${failed.length}건 목록에서 삭제`);
}

function setKeywordsIndexProgress(text, show = true) {
  const el = $('keywordsIndexProgress');
  if (!el) return;
  if (!show || !text) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  el.textContent = text;
}

async function runKeywordsIndexCheck(ids = null) {
  if (sitesIndexCheckRunning || indexCheckRunning) return;
  sitesIndexCheckRunning = true;
  const btn = $('keywordsCheckIndexBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '⏳ 확인 중...';
  }
  setKeywordsIndexProgress('인덱싱 확인 준비 중...');
  try {
    const out = await window.electronAPI.checkSitesIndex({
      ids,
      force: Array.isArray(ids) && ids.length === 1,
    });
    if (out?.results) createdSites = out.results;
    renderCreatedSites();
    renderKeywordsResults();

    if (out?.error) {
      if (out.summary?.skipped && !out.summary?.checked) {
        setKeywordsIndexProgress(out.error, true);
        setTimeout(() => setKeywordsIndexProgress('', false), 6000);
      } else {
        alert(out.error);
        setKeywordsIndexProgress('', false);
      }
      return;
    }

    const s = out?.summary || {};
    const skipPart = s.skipped ? ` · 이미 인덱싱 ${s.skipped}건 건너뜀` : '';
    setKeywordsIndexProgress(
      `완료: ${s.checked || 0}건 확인 · 인덱싱 ${s.indexed || 0} · 미인덱싱 ${s.notIndexed || 0}${s.failed ? ` · 실패 ${s.failed}` : ''}${skipPart}`,
      true,
    );
    setTimeout(() => setKeywordsIndexProgress('', false), 8000);
  } catch (e) {
    alert(e.message || String(e));
    setKeywordsIndexProgress('', false);
  } finally {
    sitesIndexCheckRunning = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = '🔍 인덱싱 확인';
    }
  }
}

async function deleteCreatedSite(id, { skipConfirm = false } = {}) {
  if (!id) return false;
  if (!skipConfirm) {
    if (!confirm('이 사이트를 목록에서 삭제할까요?\n(실제 호스팅/배포는 삭제되지 않습니다)')) return false;
  }
  createdSites = (await window.electronAPI.deleteCreatedSite(id)) || [];
  renderCreatedSites();
  if (currentTabName === 'keywords') renderKeywordsResults();
  return true;
}

/** 호스팅 미개통 계정 폐기 (생성사이트 + 닷홈 계정 목록) */
async function discardDeadDothomeSite(siteOrId, { skipConfirm = false } = {}) {
  const site = typeof siteOrId === 'object'
    ? siteOrId
    : createdSites.find((s) => s.id === siteOrId);
  if (!site) return false;
  const ftpId = String(site.detail?.ftpId || site.name || '').trim();
  if (!skipConfirm) {
    if (!confirm(
      `호스팅 미개통 계정을 삭제할까요?\n\n`
      + `FTP: ${ftpId || '-'}\nURL: ${site.url || '-'}\n\n`
      + '목록·계정에서 제거하고, 닷홈 탭에서 새로 가입하세요.\n(다시 배포로는 개통되지 않습니다)',
    )) return false;
  }
  const out = await window.electronAPI.dothomeDiscardAccount({
    ftpId,
    siteId: site.id,
    url: site.url || '',
  });
  if (out?.createdSites) createdSites = out.createdSites;
  else await loadCreatedSites(true);
  const fresh = await window.electronAPI.loadConfig();
  if (fresh) config = fresh;
  renderDhAccounts();
  renderCreatedSites();
  dhLog(`🗑 미개통 계정 폐기: ${ftpId || site.id}`);
  return !!out?.ok;
}

/** 수동캡챠 중 메타미검출 → 즉시 중단 후 삭제 확인 */
async function promptDeleteAfterMetaMissing({
  siteId = '',
  resultIndex = -1,
  url = '',
  popupMessage = '',
} = {}) {
  const msg = String(popupMessage || '메타태그를 찾을 수 없습니다.').replace(/\s+/g, ' ').trim();
  const del = confirm(
    `메타태그를 찾을 수 없습니다.\n\n${msg.slice(0, 200)}\n\n`
    + `수동캡챠를 중단했습니다.\n이 사이트를 목록에서 삭제할까요?\n`
    + `(실제 호스팅/배포는 삭제되지 않습니다)\n\n${url || ''}`,
  );
  if (!del) return false;
  let deleted = false;
  if (siteId) {
    deleted = await deleteCreatedSite(siteId, { skipConfirm: true });
  }
  if (resultIndex >= 0 && savedResults[resultIndex]) {
    savedResults.splice(resultIndex, 1);
    await window.electronAPI.saveResults(savedResults);
    filterResults();
    deleted = true;
  } else if (url) {
    const key = String(url).replace(/\/$/, '').toLowerCase();
    const before = savedResults.length;
    savedResults = savedResults.filter((r) => String(r?.url || '').replace(/\/$/, '').toLowerCase() !== key);
    if (savedResults.length !== before) {
      await window.electronAPI.saveResults(savedResults);
      filterResults();
      deleted = true;
    }
  }
  if (deleted) {
    logLine(`🗑 메타미검출로 목록에서 삭제: ${url || siteId}`);
    setSitesIndexProgress('', false);
  }
  return deleted;
}

async function clearCreatedSites() {
  if (!createdSites.length) return;
  if (!confirm(`생성 사이트 ${createdSites.length}건을 목록에서 모두 삭제할까요?\n(실제 호스팅/배포는 삭제되지 않습니다)`)) return;
  createdSites = (await window.electronAPI.saveCreatedSites([])) || [];
  renderCreatedSites();
  if (currentTabName === 'keywords') renderKeywordsResults();
}

async function copyCreatedSiteUrls() {
  const urls = getFilteredCreatedSites().map((s) => (s.url || '').trim()).filter(Boolean);
  if (!urls.length) return alert('복사할 URL이 없습니다.');
  const ok = await copyToClipboard(urls.join('\n'), `📋 ${urls.length}개 URL 복사됨`, { sitesTab: true });
  if (ok) alert(`${urls.length}개 URL을 복사했습니다.`);
}

let sitesIndexCheckRunning = false;

function setSitesIndexProgress(text, show = true) {
  const el = $('sitesIndexProgress');
  if (!el) return;
  if (!show || !text) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  el.textContent = text;
}

async function runSitesIndexCheck(ids = null) {
  if (sitesIndexCheckRunning || indexCheckRunning) return;
  sitesIndexCheckRunning = true;
  const btn = $('sitesCheckIndexBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '⏳ 확인 중...';
  }
  setSitesIndexProgress('인덱싱 확인 준비 중...');

  try {
    const out = await window.electronAPI.checkSitesIndex({
      ids,
      force: Array.isArray(ids) && ids.length === 1,
    });
    if (out?.results) createdSites = out.results;
    renderCreatedSites();
    if (currentTabName === 'keywords') renderKeywordsResults();

    if (out?.error) {
      if (out.summary?.skipped && !out.summary?.checked) {
        setSitesIndexProgress(out.error, true);
        setTimeout(() => setSitesIndexProgress('', false), 6000);
      } else {
        alert(out.error);
        setSitesIndexProgress('', false);
      }
      return;
    }

    const s = out?.summary || {};
    const skipPart = s.skipped ? ` · 이미 인덱싱 ${s.skipped}건 건너뜀` : '';
    setSitesIndexProgress(
      `완료: ${s.checked || 0}건 확인 · 인덱싱 ${s.indexed || 0} · 미인덱싱 ${s.notIndexed || 0}${s.failed ? ` · 실패 ${s.failed}` : ''}${skipPart}`,
      true,
    );
    setTimeout(() => setSitesIndexProgress('', false), 8000);
  } catch (e) {
    alert(e.message || String(e));
    setSitesIndexProgress('', false);
  } finally {
    sitesIndexCheckRunning = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = '🔍 인덱싱 확인';
    }
  }
}

async function checkSiteIndexOne(id) {
  if (!id) return;
  const site = createdSites.find((s) => s.id === id);
  if (!site?.url) return alert('URL이 없습니다.');
  await runSitesIndexCheck([id]);
}

let manualNaverIdPendingId = null;

function closeManualNaverIdModal() {
  manualNaverIdPendingId = null;
  const modal = $('manualNaverIdModal');
  if (modal) modal.hidden = true;
  const input = $('manualNaverIdInput');
  if (input) input.value = '';
}

function openManualNaverIdModal(site) {
  manualNaverIdPendingId = site.id;
  const modal = $('manualNaverIdModal');
  const input = $('manualNaverIdInput');
  const hint = $('manualNaverIdSiteHint');
  if (!modal || !input) {
    alert('입력 창을 열 수 없습니다.');
    return;
  }
  if (hint) hint.textContent = `${site.name || ''}${site.url ? ` · ${site.url}` : ''}`.trim();
  input.value = site.detail?.naverAccountId || '';
  modal.hidden = false;
  setTimeout(() => {
    input.focus();
    input.select();
  }, 30);
}

async function saveManualNaverIdFromModal() {
  const id = manualNaverIdPendingId;
  if (!id) return;
  const site = createdSites.find((s) => s.id === id);
  if (!site) {
    closeManualNaverIdModal();
    return alert('사이트를 찾을 수 없습니다.');
  }
  const naverAccountId = String($('manualNaverIdInput')?.value || '').trim();
  if (!naverAccountId) return alert('아이디를 입력하세요.');
  try {
    const saved = await window.electronAPI.upsertCreatedSite({
      id: site.id,
      provider: site.provider,
      name: site.name,
      url: site.url,
      status: site.status,
      detail: {
        ...(site.detail || {}),
        naverAccountId,
        naverIdManual: true,
      },
    });
    if (Array.isArray(saved)) createdSites = saved;
    else {
      const idx = createdSites.findIndex((s) => s.id === site.id);
      if (idx >= 0) {
        createdSites[idx] = {
          ...createdSites[idx],
          detail: {
            ...(createdSites[idx].detail || {}),
            naverAccountId,
            naverIdManual: true,
          },
        };
      }
    }
    closeManualNaverIdModal();
    renderCreatedSites();
  } catch (e) {
    alert(e.message || String(e));
  }
}

async function setManualNaverId(id) {
  if (!id) return;
  const site = createdSites.find((s) => s.id === id);
  if (!site) return alert('사이트를 찾을 수 없습니다.');
  openManualNaverIdModal(site);
}

/** 생성 사이트 「수동캡챠」— 열린 서치어드바이저 창에 새 탭만 열어 진행 */
async function siteManualCaptcha(id) {
  if (!id) return;
  const site = createdSites.find((s) => s.id === id);
  if (!site) return alert('사이트를 찾을 수 없습니다.');
  if (site.provider !== 'netlify' && site.provider !== 'dothome' && site.provider !== 'cloudflare' && site.provider !== 'vercel') {
    return alert('Netlify / Cloudflare / Vercel / 닷홈 사이트만 가능합니다.');
  }
  if (!(site.url || '').trim()) return alert('사이트 URL이 없습니다.');
  if (isManualCaptchaBusy(site.url)) {
    return alert('이미 이 사이트 수동캡챠가 진행 중입니다.\n버튼이 「수동캡챠 진행중…」으로 유지됩니다.');
  }
  if (site.provider === 'dothome' && isDothomeRedeployBusy(site.id)) {
    return alert('이 사이트는 다시 배포 중입니다. 끝난 뒤 수동캡챠를 눌러 주세요.');
  }
  // 로그인 게이트 없음 — 백엔드가 포트 9334 Chrome에 바로 붙음
  if (!confirm(
    `수동캡챠를 시작할까요?\n\n${site.url}\n\n`
    + '서치어드바이저 창에 전용 새 탭을 연 뒤\n'
    + (site.provider === 'vercel'
      ? 'HTML 파일 → 소유확인 캡챠를 진행합니다.\n'
      : 'HTML 태그 → 소유확인 캡챠를 진행합니다.\n')
    + '여러 사이트를 연속으로 눌러 동시에 진행할 수 있습니다.\n'
    + (site.provider === 'dothome'
      ? '(닷홈: 메타 재반영 시 FTP로 업로드합니다)\n'
      : (site.provider === 'cloudflare'
        ? '(Cloudflare: 메타 재반영 시 Pages 재업로드합니다)\n'
        : ''))
    + '(생성 중인 탭은 그대로 둡니다)',
  )) return;

  setManualCaptchaBusy(site.url, true);
  renderCreatedSites();
  setSitesIndexProgress(`수동캡챠 진행중: ${site.url || site.name}`, true);
  try {
    await window.electronAPI.saveConfig(collectConfig());
    logLine(`═══ 수동캡챠(생성사이트·${site.provider}): ${site.url} ═══`);
    if (site.provider === 'dothome') dhLog(`🔐 수동캡챠 시작: ${site.url}`);
    if (site.provider === 'cloudflare') cfLog(`🔐 수동캡챠 시작: ${site.url}`);
    const out = await window.electronAPI.manualCaptchaCollect({
      siteUrl: site.url,
      siteDir: site.detail?.siteDir || site.detail?.output || '',
      siteSlug: site.detail?.projectName || site.detail?.ftpId || site.name || '',
      ftpId: site.detail?.ftpId || '',
      projectName: site.detail?.projectName || site.name || '',
      accountId: site.detail?.accountId || ($('cfAccountId')?.value || '').trim(),
      apiToken: ($('cfApiToken')?.value || config.cloudflare?.apiToken || '').trim(),
      provider: site.provider || '',
      naverAccountId: site.detail?.naverAccountId || '',
      createdSiteId: site.id,
      sourceType: site.detail?.sourceType || '',
      sourcePath: site.detail?.sourcePath || '',
      verifyMethod: site.provider === 'vercel' ? 'file' : 'meta',
    });
    if (out?.createdSites) createdSites = out.createdSites;
    else await loadCreatedSites(true);

    if (out?.ok) {
      setSitesIndexProgress(`✔ 수동캡챠 완료: ${site.url}`, true);
      logLine(`✔ 수동캡챠 완료: ${out.message || site.url}`);
      if (site.provider === 'dothome') {
        dhLog(`✔ 수동캡챠 완료: ${site.url}`);
        const fresh = await window.electronAPI.loadConfig();
        if (fresh) config = fresh;
        renderDhAccounts();
      }
      if (site.provider === 'cloudflare') cfLog(`✔ 수동캡챠 완료: ${site.url}`);
      if (out.movedZip?.from && !out.movedZip.skipped) {
        const fromKey = String(out.movedZip.from).toLowerCase();
        deploySources = deploySources.filter((s) => String(s.path || '').toLowerCase() !== fromKey);
        removeDhZipPath(out.movedZip.from);
        if (out.movedZip.to) removeDhZipPath(out.movedZip.to);
        dropCfZipPath(out.movedZip.from);
        if (out.movedZip.to) dropCfZipPath(out.movedZip.to);
        updateDeploySourcesUI(
          deploySources.length
            ? `남은 소스 ${deploySources.length}개 (성공 ZIP 이동됨)`
            : '',
        );
        updateCfZipUi();
        await window.electronAPI.saveConfig(collectConfig()).catch(() => {});
        logLine(`📦 성공 ZIP → 성공\\${out.movedZip.to ? out.movedZip.to.split(/[/\\\\]/).pop() : ''}`);
      }
      await loadSavedResults().catch(() => {});
    } else {
      setSitesIndexProgress('', false);
      const failMsg = out?.popupMessage || out?.error || out?.message || '실패';
      logLine(`⚠ 수동캡챠: ${failMsg}`);
      if (site.provider === 'dothome') dhLog(`⚠ 수동캡챠: ${failMsg}`);
      if (site.provider === 'cloudflare') cfLog(`⚠ 수동캡챠: ${failMsg}`);
      if (out?.status === 'meta_missing' || out?.offerDelete || /메타미검출|메타\s*태그/i.test(failMsg)) {
        setManualCaptchaBusy(site.url, false);
        renderCreatedSites();
        await promptDeleteAfterMetaMissing({
          siteId: site.id,
          url: site.url,
          popupMessage: out?.popupMessage || failMsg,
        });
      } else {
        alert(failMsg);
      }
    }
  } catch (e) {
    setSitesIndexProgress('', false);
    logLine(`[ERROR] 수동캡챠: ${e.message}`);
    if (site.provider === 'dothome') dhLog(`✖ 수동캡챠: ${e.message}`);
    if (site.provider === 'cloudflare') cfLog(`✖ 수동캡챠: ${e.message}`);
    alert(e.message || String(e));
  } finally {
    setManualCaptchaBusy(site.url, false);
    renderCreatedSites();
  }
}

/** 생성사이트 탭 — 닷홈 실패 건 다시 배포 (ZIP/로컬/AI → FTP·네이버) */
async function redeployDothomeCreatedSite(id, {
  skipConfirm = false,
  quiet = false,
  naverAccount = null,
  lockNaverAccount = false,
} = {}) {
  const notify = (msg) => {
    if (quiet) dhLog(msg);
    else alert(msg);
  };
  if (!id) return 'skip';
  if (dhBusy) {
    notify('닷홈 작업이 진행 중입니다. 끝난 뒤 다시 시도하세요.');
    return 'skip';
  }
  const site = createdSites.find((s) => s.id === id);
  if (!site) {
    notify('사이트를 찾을 수 없습니다.');
    return 'skip';
  }
  if (site.provider !== 'dothome') {
    notify('닷홈 사이트만 가능합니다.');
    return 'skip';
  }

  const ftpId = String(site.detail?.ftpId || site.name || '').trim();
  if (!ftpId) {
    notify('FTP 아이디가 없습니다.');
    return 'skip';
  }

  const accounts = Array.isArray(config.dothome?.accounts) ? config.dothome.accounts : [];
  const account = accounts.find((a) => a?.ftpId === ftpId);
  if (!account) {
    notify(`닷홈 계정 목록에서 FTP ${ftpId} 를 찾을 수 없습니다.\n닷홈 탭 계정을 확인하세요.`);
    return 'skip';
  }
  if (!(config.naverAccounts || []).some((a) => a?.id && a?.pw)) {
    notify('설정 탭에 네이버 계정(서치어드바이저)을 등록하세요.');
    return 'skip';
  }

  const sourcePath = String(site.detail?.sourcePath || account.sourcePath || '').trim();
  const sourceType = String(site.detail?.sourceType || account.sourceType || '').toLowerCase();
  const siteDir = String(site.detail?.siteDir || account.siteDir || '').trim();
  let zipPath = '';
  let generate = false;

  if (sourceType === 'zip' && sourcePath) {
    zipPath = sourcePath;
  } else if (sourcePath && /\.zip$/i.test(sourcePath)) {
    zipPath = sourcePath;
  }

  if (zipPath) {
    generate = false;
  } else if (siteDir) {
    generate = false;
  } else {
    generate = true;
  }

  const inputs = dhSeoInputsOrAlert({ allowZipOnly: !!zipPath, zipPath });
  if (!inputs) return 'skip';

  const modeLabel = zipPath
    ? `ZIP 재배포\n${zipPath}`
    : (generate ? 'AI SEO 생성 후 배포' : `로컬 폴더 배포\n${siteDir}`);
  if (isDothomeRedeployBusy(site.id)) {
    notify('이미 이 사이트 다시 배포가 진행 중입니다.');
    return 'skip';
  }
  if (isManualCaptchaBusy(site.url)) {
    notify('이 사이트는 수동캡챠 진행 중입니다. 끝난 뒤 다시 배포하세요.');
    return 'skip';
  }

  // 다시 배포 전 DNS로 호스팅 개통 확인
  try {
    setSitesIndexProgress(`호스팅 DNS 확인: ${ftpId}`, true);
    const hostCheck = await window.electronAPI.dothomeCheckHosting({
      ftpId,
      url: site.url || '',
      createdSiteId: site.id,
    });
    if (hostCheck?.createdSites) {
      createdSites = hostCheck.createdSites;
      renderCreatedSites();
    }
    if (!hostCheck?.ok) {
      setSitesIndexProgress('', false);
      if (hostCheck?.status === 'dns_error') {
        const ask = `DNS 일시 조회 실패\n${hostCheck?.host || ftpId}\n${hostCheck?.error || ''}\n\n`
          + '미개통으로 확정되지 않았습니다. 그래도 다시 배포를 시도할까요?';
        if (skipConfirm) {
          dhLog(`↩ ${ftpId} DNS 조회 실패 — 이 사이트는 건너뜁니다.`);
          return 'skip';
        }
        if (!confirm(ask)) return 'cancel';
      } else {
        notify(
          `호스팅 미개통 — 다시 배포 불가\n\n${hostCheck?.host || ftpId}\n`
          + `${hostCheck?.tip || hostCheck?.error || '서브도메인 DNS가 없습니다.'}\n\n`
          + '「계정 삭제」로 이 계정을 버리고 닷홈 탭에서 새로 가입하세요.',
        );
        return 'skip';
      }
    }
  } catch (e) {
    setSitesIndexProgress('', false);
    if (skipConfirm) {
      dhLog(`↩ ${ftpId} 호스팅 확인 실패 — 건너뜀: ${e.message}`);
      return 'skip';
    }
    if (!confirm(`호스팅 확인 실패: ${e.message}\n그래도 다시 배포를 시도할까요?`)) return 'cancel';
  }

  if (!skipConfirm && !confirm(
    `닷홈 다시 배포할까요?\n\nFTP: ${ftpId}\nURL: ${site.url || ''}\n\n${modeLabel}\n\n`
    + 'FTP 업로드 후 네이버 서치어드바이저 등록까지 진행합니다.',
  )) return 'cancel';

  setDhBusy(true);
  setDothomeRedeployBusy(site.id, true);
  renderCreatedSites();
  setSitesIndexProgress(`다시 배포중: ${ftpId}`, true);
  dhLog(`═══ 생성사이트 다시 배포: ${ftpId} ═══`);
  try {
    await window.electronAPI.saveConfig(collectConfig());
    const out = await window.electronAPI.dothomeDeploy({
      ftpId,
      generate,
      zipPath,
      sourcePath: zipPath || sourcePath || '',
      siteDir: (zipPath || generate) ? '' : siteDir,
      ...(lockNaverAccount && naverAccount?.id ? {
        naverAccount,
        lockNaverAccount: true,
      } : {}),
      ...inputs,
    });
    const fresh = await window.electronAPI.loadConfig();
    if (fresh) config = fresh;
    if (Array.isArray(out?.deploySources)) {
      dhDeploySources = out.deploySources;
      updateDhZipUi();
    } else if (zipPath && (out?.ok || out?.movedZip || out?.ftpOk)) {
      removeDhZipPath(zipPath);
      if (out.movedZip?.from) removeDhZipPath(out.movedZip.from);
      if (out.movedZip?.to) removeDhZipPath(out.movedZip.to);
    }
    renderDhAccounts();
    if (out?.createdSites) createdSites = out.createdSites;
    else await loadCreatedSites(true);
    renderCreatedSites();

    if (out?.ok) {
      setSitesIndexProgress(`✔ 다시 배포 완료: ${out.siteUrl || ftpId}`, true);
      dhLog(`✔ 다시 배포 완료: ${out.siteUrl || ftpId}`);
      if (out.naver?.status) dhLog(`✔ 네이버: ${out.naver.status}`);
      if (out.movedZip?.to && !out.movedZip.skipped) {
        dhLog(`📦 성공 ZIP → 성공\\${String(out.movedZip.to).split(/[/\\]/).pop()}`);
      }
      if (!quiet) {
        alert(`다시 배포 완료\n${out.siteUrl || ''}${out.naver?.status ? `\n네이버: ${out.naver.status}` : ''}`);
      }
      return 'ok';
    }
    setSitesIndexProgress('', false);
    dhLog(`✖ 다시 배포 실패: ${out?.error || ''}`);
    if (out?.movedZip?.to && !out.movedZip.skipped) {
      dhLog(`📦 FTP는 성공 — ZIP → 성공\\${String(out.movedZip.to).split(/[/\\]/).pop()}`);
    }
    if (out?.createdSites) {
      createdSites = out.createdSites;
      renderCreatedSites();
    }
    notify(out?.error || '다시 배포 실패\n캡챠 실패면 「수동캡챠」로 이어가세요.');
    return 'fail';
  } catch (e) {
    setSitesIndexProgress('', false);
    dhLog(`✖ ${e.message}`);
    notify(e.message || String(e));
    return 'fail';
  } finally {
    setDothomeRedeployBusy(site.id, false);
    setDhBusy(false);
    renderCreatedSites();
  }
}

/** 생성 사이트에서 고른 닷홈 계정을 하나씩 다시 배포 */
async function redeploySelectedDothomeSites() {
  const ids = [...selectedRedeployIds].filter((id) => canBulkRedeploySite(createdSites.find((s) => s.id === id)));
  if (ids.length < 2) {
    return alert('다시 배포할 닷홈 사이트를 2개 이상 선택하세요.');
  }
  if (dhBusy) return alert('닷홈 작업이 진행 중입니다. 끝난 뒤 다시 시도하세요.');
  const naver = loggedInNaverAccount();
  if (!naver?.id) {
    return alert('로그인된 네이버 아이디가 없습니다.\n우측 상단 「네이버 로그인」 후 다시 배포하세요.');
  }
  if (naver.missingPw) {
    return alert(`로그인된 네이버 아이디 ${naver.id}의 비밀번호가 설정에 없습니다.\n설정 탭에서 그 계정을 확인해 주세요.`);
  }
  const names = ids.map((id) => {
    const site = createdSites.find((s) => s.id === id);
    const label = site?.detail?.ftpId || site?.name || id;
    const recorded = recordedNaverId(site);
    return recorded ? `${label} (${recorded})` : label;
  });
  if (!confirm(
    `선택한 닷홈 ${ids.length}개를 기록된 네이버 아이디(${naver.id})로 하나씩 다시 배포할까요?\n\n`
    + `${names.join('\n')}\n\n`
    + '한 건이 끝나야 다음 건을 시작합니다. 호스팅이 안 열린 계정은 건너뜁니다.',
  )) return;

  let ok = 0;
  let fail = 0;
  let skip = 0;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const site = createdSites.find((s) => s.id === id);
    const label = site?.detail?.ftpId || site?.name || id;
    dhLog(`═══ 선택 다시 배포 ${i + 1}/${ids.length}: ${label} · 네이버 ${naver.id} ═══`);
    setSitesIndexProgress(`선택 다시 배포 ${i + 1}/${ids.length}: ${label}`, true);
    const result = await redeployDothomeCreatedSite(id, {
      skipConfirm: true,
      quiet: true,
      naverAccount: naver,
      lockNaverAccount: true,
    });
    if (result === 'ok') ok += 1;
    else if (result === 'fail') fail += 1;
    else skip += 1;
  }
  setSitesIndexProgress(`선택 다시 배포 끝 · 성공 ${ok} · 실패 ${fail} · 건너뜀 ${skip}`, true);
  alert(`선택 다시 배포 완료\n성공 ${ok}\n실패 ${fail}\n건너뜀 ${skip}`);
}

async function retrySiteNaver(id) {
  if (!id) return;
  const site = createdSites.find((s) => s.id === id);
  if (!site) return alert('사이트를 찾을 수 없습니다.');
  if (site.provider !== 'netlify') return alert('Netlify 사이트만 네이버 인증 재시도가 가능합니다.');

  const primaryNetlify = pickPrimaryNetlifyCreds();
  if (!primaryNetlify.token) {
    return alert('Netlify 토큰이 없습니다.\n설정 탭에 토큰을 추가·저장한 뒤 다시 시도하세요.');
  }
  if (!(config.naverAccounts || []).some((a) => a?.id && a?.pw)) {
    return alert('네이버 계정이 없습니다.\n설정 탭에 네이버 아이디/비밀번호를 등록하세요.');
  }

  if (isSiteNaverDone(site)) {
    if (!confirm(`${site.name}\n이미 네이버 등록이 완료된 사이트입니다.\n다시 실행할까요?`)) return;
  } else if (!confirm(`${site.name}\n네이버 HTML 인증을 추출해 head에 넣고 Netlify에 재배포할까요?`)) {
    return;
  }

  setSitesIndexProgress(`네이버 인증 재시도 중: ${site.url || site.name}`, true);
  try {
    await window.electronAPI.saveConfig(collectConfig());
    const out = await window.electronAPI.kkangRetryNaver({
      siteId: site.id,
      siteSlug: site.name,
      siteUrl: site.url,
      siteDir: site.detail?.output || '',
      netlifyToken: primaryNetlify.token,
      netlifyAccountId: primaryNetlify.id,
    });
    if (out?.createdSites) createdSites = out.createdSites;
    else await loadCreatedSites(false);
    renderCreatedSites();

    if (out?.ok) {
      setSitesIndexProgress(`✔ 네이버 인증·재배포 완료: ${site.url}`, true);
      const acct = out.naver?.naverAccountId || '';
      const title = out.title || '';
      alert(`네이버 등록 완료\n${site.url}${acct ? `\n계정: ${acct}` : ''}${title ? `\n타이틀: ${title}` : ''}`);
    } else {
      setSitesIndexProgress('', false);
      alert(out?.error || '네이버 인증 재시도 실패');
    }
  } catch (e) {
    setSitesIndexProgress('', false);
    alert(e.message || String(e));
  }
}

function crawlLog(line) {
  appendAppLog('url-crawl', line);
}

function getCrawlHomeUrls() {
  return parseLines($('crawlHomeUrls')?.value || '');
}

function normalizeCrawlUrlKey(url) {
  return (url || '').trim().replace(/\/$/, '').toLowerCase();
}

function syncCrawledUrlsFlat() {
  crawledUrls = crawlBatches.flatMap((b) => b.urls || []);
}

function findBatchForHome(homeUrl) {
  const key = normalizeCrawlUrlKey(homeUrl);
  return crawlBatches.find((b) => normalizeCrawlUrlKey(b.homeUrl) === key) || null;
}

function syncCrawlSiteStatusFromInput() {
  const homes = getCrawlHomeUrls();
  const prev = new Map(crawlSiteStatus.map((s) => [normalizeCrawlUrlKey(s.url), s]));
  crawlSiteStatus = homes.map((url) => {
    const old = prev.get(normalizeCrawlUrlKey(url));
    const batch = findBatchForHome(url);
    const urlCount = (batch?.urls || []).length;
    return old
      ? { ...old, url, urlCount }
      : { url, status: '대기', message: '', at: '', urlCount };
  });
}

function statusTagClass(status) {
  const s = (status || '').trim();
  if (s === '성공') return 'tag tag-ok';
  if (s === '실패' || s === '중단') return 'tag tag-fail';
  if (s === '진행중') return 'tag tag-run';
  return 'tag tag-wait';
}

function renderCrawlStatusTable() {
  const body = $('crawlStatusBody');
  const hint = $('crawlResultHint');
  if (!body) return;
  syncCrawlSiteStatusFromInput();
  const n = crawlSiteStatus.length;
  const okN = crawlSiteStatus.filter((s) => s.status === '성공').length;
  const runN = crawlSiteStatus.filter((s) => s.status === '진행중').length;
  const urlN = crawlSiteStatus.reduce((sum, s) => sum + (s.urlCount || 0), 0);
  if (hint) {
    hint.textContent = n
      ? `${n}개 사이트 · 하위 URL ${urlN}개 · 성공 ${okN}${runN ? ` · 진행 ${runN}` : ''}`
      : '0개 사이트';
  }
  if (!n) {
    body.innerHTML = '<tr><td colspan="5" class="empty-hint">사이트 주소를 입력하면 목록이 표시됩니다.</td></tr>';
  } else {
    body.innerHTML = crawlSiteStatus.map((s, i) => `
      <tr data-url="${escapeHtml(s.url)}">
        <td>${i + 1}</td>
        <td class="url-cell">
          <a href="${escapeHtml(s.url)}" target="_blank" rel="noopener">${escapeHtml(s.url)}</a>
          <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">하위 URL ${s.urlCount || 0}개</div>
        </td>
        <td><span class="${statusTagClass(s.status)}">${escapeHtml(s.status || '대기')}</span></td>
        <td>${escapeHtml(s.message || '')}</td>
        <td>${escapeHtml(s.at || '-')}</td>
      </tr>
    `).join('');
  }
  const collectBtn = $('submitNaverCollectBtn');
  if (collectBtn) collectBtn.disabled = !n || crawlJobState === 'running';
  const startBtn = $('startCrawlBtn');
  if (startBtn) startBtn.disabled = crawlJobState === 'running';
}

function setCrawlJobControls({ running = false, canRestart = false } = {}) {
  crawlJobState = running ? 'running' : (canRestart ? 'stopped' : 'idle');
  const stopBtn = $('stopCrawlBtn');
  const restartBtn = $('restartCrawlBtn');
  const startBtn = $('startCrawlBtn');
  const collectBtn = $('submitNaverCollectBtn');
  if (stopBtn) stopBtn.disabled = !running;
  if (restartBtn) restartBtn.disabled = !canRestart || running;
  if (startBtn) startBtn.disabled = running;
  if (collectBtn) {
    const n = crawlSiteStatus.length;
    collectBtn.disabled = running || !n;
  }
}

async function stopCrawlJob() {
  if (crawlJobState !== 'running') return;
  crawlLog('⏹ 정지 요청…');
  const stopBtn = $('stopCrawlBtn');
  if (stopBtn) stopBtn.disabled = true;
  try {
    await window.electronAPI.stopCrawl();
  } catch (e) {
    crawlLog(`⚠ 정지 요청 실패: ${e.message}`);
  }
}

async function restartCrawlJob() {
  if (crawlJobState === 'running') return;
  if (!crawlLastJob) return alert('재시작할 작업이 없습니다.');
  setCrawlJobControls({ running: false, canRestart: false });
  if (crawlLastJob === 'collect') await submitNaverCollect();
  else await startUrlCrawl();
}

function renderCrawlUrls() {
  const out = $('crawlUrlOutput');
  syncCrawledUrlsFlat();
  if (out) {
    const lines = [];
    for (const b of crawlBatches) {
      lines.push(`# ${b.homeUrl}`);
      lines.push(...(b.urls || []));
      lines.push('');
    }
    out.value = lines.join('\n').trim();
  }
  const has = crawledUrls.length > 0;
  if ($('copyCrawlUrlsBtn')) $('copyCrawlUrlsBtn').disabled = !has;
  if ($('clearCrawlUrlsBtn')) $('clearCrawlUrlsBtn').disabled = !has;
  renderCrawlStatusTable();
}

function findCrawlStatus(url) {
  const key = normalizeCrawlUrlKey(url);
  return crawlSiteStatus.find((s) => {
    const k = normalizeCrawlUrlKey(s.url);
    return k === key || (key && k && (key.includes(k) || k.includes(key)));
  }) || null;
}

function nowCrawlAt() {
  const d = new Date();
  const pad = (n) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function onNaverCollectProgress(data) {
  if (!data?.siteUrl) return;
  const item = findCrawlStatus(data.siteUrl);
  if (!item) return;
  if (data.phase === 'start') {
    item.status = '진행중';
    const pc = data.pageCount ? ` · URL ${data.pageCount}개` : '';
    item.message = `수집 중… (${data.index}/${data.total}${pc})`;
    item.at = nowCrawlAt();
    crawlLog(`[네이버] ▶ 진행 (${data.index}/${data.total}) ${data.siteUrl}${pc}`);
  } else if (data.phase === 'done') {
    item.status = data.ok ? '성공' : '실패';
    item.message = data.message || '';
    item.at = nowCrawlAt();
    crawlLog(`[네이버] ✓ ${item.status} (${data.index}/${data.total}) ${data.siteUrl} | ${item.message}`);
  }
  renderCrawlStatusTable();
  window.electronAPI.saveConfig(collectConfig()).catch(() => {});
}

function resetCrawlStatus() {
  for (const s of crawlSiteStatus) {
    s.status = '대기';
    s.message = '';
    s.at = '';
  }
  renderCrawlStatusTable();
  crawlLog('상태 초기화 완료 (모두 대기)');
}

async function startUrlCrawl() {
  const homes = getCrawlHomeUrls();
  if (!homes.length) return alert('사이트 홈 주소를 한 줄에 하나씩 입력하세요.');
  if (crawlJobState === 'running') return;

  const btn = $('startCrawlBtn');
  const prev = btn?.textContent || '';
  crawlLastJob = 'crawl';
  urlCrawlRunning = true;
  setCrawlJobControls({ running: true, canRestart: false });
  if (btn) btn.textContent = '⏳ 수집 중...';
  crawlBatches = [];
  renderCrawlUrls();

  await window.electronAPI.saveConfig(collectConfig());

  let stopped = false;
  for (let i = 0; i < homes.length; i++) {
    const homeUrl = homes[i];
    crawlLog(`═══ [${i + 1}/${homes.length}] 내부 URL 수집: ${homeUrl} ═══`);
    if (btn) btn.textContent = `⏳ 수집 중... (${i + 1}/${homes.length})`;

    const out = await window.electronAPI.crawlSiteUrls({
      homeUrl,
      maxPages: 200,
      maxDepth: 5,
      resetStop: i === 0,
    });

    if (out.stopped) {
      stopped = true;
      crawlLog(`⏹ 정지됨 — ${homeUrl}`);
      break;
    }

    if (out.error) {
      crawlLog(`❌ ${homeUrl}: ${out.error}`);
      crawlBatches.push({ homeUrl, urls: [] });
    } else {
      const urls = out.urls || [];
      crawlBatches.push({ homeUrl, urls });
      crawlLog(`✨ ${homeUrl}: ${urls.length}개 URL`);
    }
    renderCrawlUrls();
  }

  urlCrawlRunning = false;
  if (btn) btn.textContent = prev;
  if (stopped) {
    setCrawlJobControls({ running: false, canRestart: true });
    crawlLog(`⏹ 하위 URL 수집 정지 — ${crawlBatches.length}개 사이트 · ${crawledUrls.length}개 URL`);
  } else {
    setCrawlJobControls({ running: false, canRestart: false });
    crawlLog(`✅ 내부 URL 수집 완료 — ${crawlBatches.length}개 사이트 · ${crawledUrls.length}개 URL`);
  }
}

async function copyCrawlUrls() {
  if (!crawledUrls.length) return;
  const ok = await copyToClipboard(crawledUrls.join('\n'));
  if (ok) crawlLog('📋 클립보드에 복사됨');
}

function clearCrawlUrls() {
  crawlBatches = [];
  crawledUrls = [];
  renderCrawlUrls();
}

async function ensureCrawlBatchesForHomes(homes) {
  const need = [];
  for (const homeUrl of homes) {
    const batch = findBatchForHome(homeUrl);
    if (!batch || !(batch.urls || []).length) need.push(homeUrl);
  }
  if (!need.length) return { stopped: false };

  crawlLog(`[네이버] 하위 URL 미수집 ${need.length}건 → 자동 수집 후 진행`);
  for (let i = 0; i < need.length; i++) {
    const homeUrl = need[i];
    crawlLog(`═══ 자동 URL 수집 [${i + 1}/${need.length}] ${homeUrl} ═══`);
    const out = await window.electronAPI.crawlSiteUrls({
      homeUrl,
      maxPages: 200,
      maxDepth: 5,
      resetStop: i === 0,
    });
    if (out.stopped) {
      crawlLog(`⏹ 자동 URL 수집 정지`);
      return { stopped: true };
    }
    // 기존 배치 교체/추가
    crawlBatches = crawlBatches.filter((b) => normalizeCrawlUrlKey(b.homeUrl) !== normalizeCrawlUrlKey(homeUrl));
    if (out.error) {
      crawlLog(`❌ ${homeUrl}: ${out.error} → 홈 URL만 신청`);
      crawlBatches.push({ homeUrl, urls: [homeUrl] });
    } else {
      const urls = out.urls || [];
      crawlBatches.push({ homeUrl, urls: urls.length ? urls : [homeUrl] });
      crawlLog(`✨ ${homeUrl}: ${(urls.length || 1)}개 URL`);
    }
    renderCrawlUrls();
  }
  return { stopped: false };
}

async function submitNaverCollect() {
  syncCrawlSiteStatusFromInput();
  const all = [...crawlSiteStatus];
  if (!all.length) return alert('사이트 홈 주소를 한 줄에 하나씩 입력하세요.');
  if (crawlJobState === 'running') return;

  const pending = all.filter((s) => (s.status || '').trim() !== '성공');
  const skipped = all.length - pending.length;
  if (skipped) crawlLog(`[네이버] 이미 수집 성공 ${skipped}건 건너뜀`);
  if (!pending.length) {
    return alert('목록의 수집 상태가 모두 성공입니다.\n다시 실행하려면 「상태 초기화」를 누르세요.');
  }

  const doFast = !!$('crawlOptFast')?.checked;
  const doRobots = !!$('crawlOptRobots')?.checked;
  const doSitemap = !!$('crawlOptSitemap')?.checked;
  const doRss = $('crawlOptRss') ? !!$('crawlOptRss').checked : true;
  const doWebpage = !!$('crawlOptWebpage')?.checked;
  if (!(doFast || doRobots || doSitemap || doRss || doWebpage)) {
    return alert('수집 옵션을 하나 이상 선택하세요.\n(수집주기 빠르게 / robots.txt / 사이트맵 / RSS / 웹페이지 수집)');
  }

  const crawlNaverId = ($('crawlNaverId')?.value || '').trim();
  const crawlNaverPw = ($('crawlNaverPw')?.value || '').trim();
  const useAutoLogin = !!(crawlNaverId && crawlNaverPw);
  if ((crawlNaverId && !crawlNaverPw) || (!crawlNaverId && crawlNaverPw)) {
    return alert('네이버 아이디와 비밀번호를 모두 입력하거나, 둘 다 비워 두고 수동 로그인하세요.');
  }

  const btn = $('submitNaverCollectBtn');
  const prev = btn?.textContent || '';
  crawlLastJob = 'collect';
  naverCollectRunning = true;
  setCrawlJobControls({ running: true, canRestart: false });
  if (btn) btn.textContent = '⏳ 준비 중...';

  let stopped = false;
  try {
    await window.electronAPI.saveConfig(collectConfig());
    const pre = await ensureCrawlBatchesForHomes(pending.map((s) => s.url));
    if (pre.stopped) {
      stopped = true;
      crawlLog('⏹ 웹페이지 수집 정지 (URL 준비 단계)');
      return;
    }
    syncCrawlSiteStatusFromInput();

    const sites = pending.map((s) => {
      const batch = findBatchForHome(s.url);
      const urls = (batch?.urls || []).length ? batch.urls : [s.url];
      return { homeUrl: s.url, urls };
    });
    const totalUrls = sites.reduce((n, s) => n + (s.urls || []).length, 0);

    const opts = [];
    if (doFast) opts.push('빠르게');
    if (doRobots) opts.push('robots');
    if (doSitemap) opts.push('사이트맵');
    if (doRss) opts.push('RSS');
    if (doWebpage) opts.push('웹수집');
    const headlessOn = !!$('headlessMode')?.checked;
    crawlLog(`📡 웹페이지 수집 일괄 실행 — 사이트 ${sites.length}개 · URL ${totalUrls}개 · ${opts.join(', ')} · ${headlessOn ? '헤드리스' : '창 모드'}`);
    if (btn) btn.textContent = '⏳ 수집 진행 중...';

    const out = await window.electronAPI.submitNaverCollect({
      sites,
      naverAccount: useAutoLogin ? { id: crawlNaverId, pw: crawlNaverPw } : null,
      doFast,
      doRobots,
      doSitemap,
      doRss,
      doWebpage,
    });

    for (const s of crawlSiteStatus) {
      if ((s.status || '').trim() === '진행중') {
        s.status = out.stopped ? '정지' : '중단';
        s.message = (out.error || (out.stopped ? '사용자가 정지했습니다.' : '작업 중단')).slice(0, 120);
        s.at = nowCrawlAt();
      }
    }
    renderCrawlStatusTable();
    await window.electronAPI.saveConfig(collectConfig());

    if (out.stopped) {
      stopped = true;
      crawlLog(`⏹ ${out.error || '사용자가 정지했습니다.'}`);
      return;
    }

    if (out.error) {
      crawlLog(`❌ ${out.error}`);
      alert(out.error);
      return;
    }

    const okCount = out.okCount ?? (out.sites || []).filter((s) => s.ok).length;
    const total = (out.sites || []).length || sites.length;
    const pagesOk = out.totals?.pagesOk ?? 0;
    const pagesFail = out.totals?.pagesFail ?? 0;
    crawlLog(`✅ 웹페이지 수집 완료 — 사이트 ${okCount}/${total} · 페이지 ${pagesOk}성공/${pagesFail}실패`);
    alert(`웹페이지 수집 완료\n사이트 ${okCount}/${total}\n하위 페이지 ${pagesOk}성공 / ${pagesFail}실패`);
  } finally {
    naverCollectRunning = false;
    if (btn) btn.textContent = prev;
    setCrawlJobControls({ running: false, canRestart: stopped });
    renderCrawlStatusTable();
  }
}

function setRunControls({ active = false, paused = false } = {}) {
  $('startBtn').disabled = active;
  $('startBtn').textContent = active ? '⏳ 실행 중...' : '▶ 전체 실행 시작';
  $('pauseRunBtn').disabled = !active || paused;
  $('resumeRunBtn').disabled = !active || !paused;
  $('stopRunBtn').disabled = !active;
}

function jobProgressStatusText(data = {}, { active, paused } = {}) {
  const phase = String(data.phase || '').toLowerCase();
  // 보호조치는 팝업만 — 게이지 상태에는 넣지 않음
  if (phase === 'error' || data.error) return '실패';
  if (phase === 'stopped' || data.stopped) return '정지';
  if (phase === 'done' || data.done) return '완료';
  if (paused || phase === 'paused') return '일시정지';
  if (active) return '진행중';
  return '대기';
}

function jobNameLabel(job) {
  const j = String(job || '');
  if (j === 'kkang' || j === 'seo-gen') return '넷리파이 생성';
  if (j === 'run') return '전체 실행';
  if (j === 'dothome') return '닷홈';
  if (j === 'cloudflare' || j === 'cf') return 'Cloudflare';
  if (j === 'crawl' || j === 'url-crawl') return 'URL 수집';
  return j || '작업';
}

/** 마지막 진행 수치 — 일시정지 이벤트에 current/total이 없을 때 유지 */
let lastJobProgressNums = { current: 0, total: 0, job: '' };

function setJobProgress(data = {}) {
  // 보호조치 이벤트는 게이지에 반영하지 않음 (팝업만)
  const rawLabel = String(data.label || '');
  const isProtectionEvent = data.type === 'naver-protection'
    || /보호조치/.test(rawLabel)
    || /\[RUN_STOPPED\].*보호/.test(rawLabel);
  if (isProtectionEvent && data.phase !== 'stopped' && !data.stopped) {
    return;
  }

  const active = data.active !== false
    && data.phase !== 'done'
    && data.phase !== 'stopped'
    && data.phase !== 'error'
    && !data.stopped;
  // 보호조치로 인한 paused 표시는 게이지에서 제외
  const paused = !isProtectionEvent
    && !!(data.paused || data.phase === 'paused')
    && !/보호/.test(rawLabel);
  let cur = Number(data.current);
  let tot = Number(data.total);
  if (!Number.isFinite(cur) || cur < 0) cur = lastJobProgressNums.current || 0;
  else cur = Math.max(0, cur);
  if (!Number.isFinite(tot) || tot < 0) tot = lastJobProgressNums.total || 0;
  else tot = Math.max(0, tot);
  if (data.job) lastJobProgressNums.job = String(data.job);
  if (Number.isFinite(Number(data.current)) || Number.isFinite(Number(data.total))) {
    lastJobProgressNums = { current: cur, total: tot, job: lastJobProgressNums.job || String(data.job || '') };
  }
  let pct = Number(data.percent);
  if (!Number.isFinite(pct)) {
    pct = tot > 0 ? Math.round((cur / tot) * 100) : (active ? 8 : 0);
  }
  pct = Math.max(0, Math.min(100, pct));

  const statusText = jobProgressStatusText(data, { active, paused });
  const countText = tot > 0 ? `${Math.min(cur, tot)}/${tot}` : (active ? `${cur || 0}/—` : '0/0');
  // 게이지는 홈페이지 진행·개수만 표시
  const siteName = data.name || data.siteName || '';
  const displayLabel = tot > 0
    ? (siteName ? `홈페이지 ${countText} · ${siteName}` : `홈페이지 ${countText}`)
    : (active ? '홈페이지 진행 중' : '홈페이지 대기');

  if (data.stopped || data.phase === 'stopped') {
    setRunControls({ active: false, paused: false });
  }

  // 상단 전역 게이지
  const globalBox = $('globalProgress');
  if (globalBox) {
    const hideGlobal = data.hidden === true || (!active && !data.keepVisible && data.phase !== 'done' && data.phase !== 'stopped' && data.phase !== 'error');
    if (hideGlobal) {
      globalBox.hidden = true;
    } else {
      globalBox.hidden = false;
      globalBox.classList.toggle('is-paused', false); // 보호조치 일시정지 표시 제거
      globalBox.classList.toggle('is-error', statusText === '실패');
      globalBox.classList.toggle('is-done', statusText === '완료' || statusText === '정지');
      if ($('globalProgressCount')) $('globalProgressCount').textContent = countText;
      if ($('globalProgressStatus')) $('globalProgressStatus').textContent = statusText;
      if ($('globalProgressLabel')) $('globalProgressLabel').textContent = displayLabel;
      if ($('globalProgressPct')) $('globalProgressPct').textContent = `${pct}%`;
      if ($('globalProgressFill')) $('globalProgressFill').style.width = `${pct}%`;
    }
  }

  // 설정 탭 내 기존 게이지도 동기화
  const box = $('runProgress');
  if (box) {
    const hide = data.hidden === true || (!active && !data.keepVisible);
    if (hide && data.phase !== 'done' && data.phase !== 'stopped' && data.phase !== 'error') {
      box.hidden = true;
    } else {
      box.hidden = false;
      if ($('runProgressFill')) $('runProgressFill').style.width = `${pct}%`;
      if ($('runProgressPct')) $('runProgressPct').textContent = tot > 0 ? `${countText} · ${pct}%` : `${pct}%`;
      if ($('runProgressLabel')) {
        $('runProgressLabel').textContent = tot > 0 && active
          ? `${countText} ${statusText}`
          : (data.label || data.name || (active ? '실행 중…' : '대기 중'));
      }
      if ($('runProgressMeta')) {
        const bits = [];
        if (data.job) bits.push(jobNameLabel(data.job));
        if (data.phase && data.phase !== 'paused') bits.push(data.phase);
        if (tot > 0) bits.push(`${countText}`);
        if (data.url) bits.push(data.url);
        if (data.status) bits.push(data.status);
        $('runProgressMeta').textContent = bits.filter(Boolean).join(' · ');
      }
    }
  }

  if (!active && (data.phase === 'done' || data.phase === 'stopped' || data.phase === 'error')) {
    setTimeout(() => {
      if ($('startBtn')?.disabled || seoBusy) return;
      const label = $('globalProgressStatus')?.textContent || $('runProgressLabel')?.textContent || '';
      if (/완료|정지|실패/.test(label) || data.phase === 'error') {
        if ($('runProgress')) $('runProgress').hidden = true;
        if ($('globalProgress')) $('globalProgress').hidden = true;
      }
    }, 8000);
  }
}

async function startRun() {
  const cfg = collectConfig();
  if (!cfg.netlifyTokens.length) return alert('Netlify 토큰을 하나 이상 입력하세요.');
  if (!cfg.naverAccounts.length) return alert('네이버 계정을 하나 이상 입력하세요.');

  if (!hasDeploySources(cfg)) {
    return alert('배포할 ZIP/폴더 소스를 하나 이상 선택하세요.');
  }
  logLine(`📦 ZIP/폴더 소스 ${cfg.deploySources.length}개 배포 시작`);

  setRunControls({ active: true });
  const runTotal = Array.isArray(cfg.deploySources) ? cfg.deploySources.length : 0;
  setJobProgress({
    active: true,
    job: 'run',
    phase: 'start',
    current: 0,
    total: runTotal,
    label: runTotal > 0 ? `전체 실행 시작… 0/${runTotal}` : '전체 실행 시작…',
    percent: 2,
  });
  clearAppLogs('config');

  await window.electronAPI.saveConfig(cfg);
  const result = await window.electronAPI.startRun(cfg);

  setRunControls({ active: false });
  setJobProgress({
    active: false,
    job: 'run',
    phase: result?.error ? 'error' : (result?.stopped ? 'stopped' : 'done'),
    label: result?.error ? result.error : (result?.stopped ? '정지됨' : '완료'),
    percent: 100,
    keepVisible: true,
  });

  // 성공 ZIP이 「성공」폴더로 이동된 경우 — 선택 목록에서 제거
  const moved = Array.isArray(result?.movedZips) ? result.movedZips : [];
  if (moved.length) {
    const movedFrom = new Set(moved.map((m) => String(m.from || '').toLowerCase()));
    const before = deploySources.length;
    deploySources = deploySources.filter((s) => !movedFrom.has(String(s.path || '').toLowerCase()));
    if (deploySources.length !== before) {
      updateDeploySourcesUI(
        deploySources.length
          ? `남은 소스 ${deploySources.length}개 (성공 ${moved.length}개 이동됨)`
          : '',
      );
      const cfgAfter = collectConfig();
      await window.electronAPI.saveConfig(cfgAfter).catch(() => {});
    }
    logLine(`📦 성공 ZIP ${moved.length}개 → 「성공」폴더로 이동됨`);
  }

  if (result.error) {
    logLine(`❌ 오류: ${result.error}`);
  } else if (result.stopped) {
    logLine('⏹ 배포가 정지되었습니다. (완료된 항목까지 저장됨)');
  } else {
    logLine('✨ 실행 완료');
  }
  // 디스크(배포결과) 기준으로 다시 로드 — 실시간 저장분 누락/중복 방지
  await loadSavedResults();
  await loadCreatedSites(true);
  if (!result.error) switchTab('results');
}

async function pauseRun() {
  await window.electronAPI.pauseRun();
  setRunControls({ active: true, paused: true });
}

async function resumeRun() {
  await window.electronAPI.resumeRun();
  setRunControls({ active: true, paused: false });
}

async function stopRun() {
  if (!confirm('배포를 정지하시겠습니까? 완료된 항목까지만 저장됩니다.')) return;
  $('stopRunBtn').disabled = true;
  logLine('⏹ 정지 요청... 현재 단계가 끝나면 중단합니다.');
  await window.electronAPI.stopRun();
}

async function loadSavedResults() {
  savedResults = await window.electronAPI.loadResults();
  renderResultsTable(savedResults);
}

function parseGenAccountsFromBulk() {
  const ids = parseLines($('bulkGenNaverIds')?.value || '');
  const pws = parseLines($('bulkGenNaverPws')?.value || '');
  const max = Math.max(ids.length, pws.length);
  const accounts = [];
  for (let i = 0; i < max; i += 1) {
    if (!ids[i] && !pws[i]) continue;
    const naverId = ids[i] || '';
    accounts.push({
      id: naverId,
      naverId,
      naverPw: pws[i] || '',
      email: '',
      netlifyPassword: '',
    });
  }
  return accounts;
}

function syncBulkGenTextareasFromConfig() {
  const accs = config.netlifyGenAccounts || [];
  if (!$('bulkGenNaverIds')) return;
  $('bulkGenNaverIds').value = accs.map((a) => a.naverId || a.id || '').join('\n');
  $('bulkGenNaverPws').value = accs.map((a) => a.naverPw || '').join('\n');
}

async function saveGeneratedTokensToDisk() {
  await window.electronAPI.saveGeneratedTokens(generatedTokens);
}

function upsertGeneratedToken(entry) {
  if (!entry?.token) return;
  const displayId = entry.naverId || entry.id || '';
  const exists = generatedTokens.some((t) => t.token === entry.token);
  if (exists) return;
  generatedTokens.push({
    token: entry.token,
    id: displayId,
    naverId: displayId,
    email: entry.email || '',
    createdAt: new Date().toISOString(),
    used: false,
    usedCount: 0,
  });
  saveGeneratedTokensToDisk();
  renderGeneratedTokens();
}

function mergeGeneratedTokens(list) {
  for (const t of list || []) upsertGeneratedToken(t);
}

function removeGeneratedToken(i) {
  generatedTokens.splice(i, 1);
  saveGeneratedTokensToDisk();
  renderGeneratedTokens();
}

function renderNetlifyGenAccounts() {
  const el = $('netlifyGenAccounts');
  if (!el) return;
  const accounts = parseGenAccountsFromBulk();
  const ids = parseLines($('bulkGenNaverIds')?.value || '');
  const pws = parseLines($('bulkGenNaverPws')?.value || '');
  const mismatch = ids.length > 0 && pws.length > 0 && ids.length !== pws.length;

  if (!accounts.length) {
    el.innerHTML = '<p class="empty-hint">위에 네이버 아이디·비밀번호를 한 줄에 하나씩 입력하세요.</p>';
    return;
  }

  el.innerHTML = `
    ${mismatch ? '<p class="bulk-hint" style="color:var(--warning);margin-bottom:8px;">⚠ 아이디와 비밀번호 줄 수가 다릅니다. 순서대로 짝지어집니다.</p>' : ''}
    <div class="gen-account-list">
      ${accounts.map((acc, i) => `
        <div class="gen-account-row ${activeGenAccountIdx === i ? 'active' : ''} ${activeGenAccountIdx === i && tokenGenWaitingLogin ? 'waiting' : ''}" data-idx="${i}">
          <span class="gen-account-num">${i + 1}</span>
          <span class="gen-account-id" title="${escapeHtml(acc.naverId || '')}">${escapeHtml(acc.naverId || '(아이디 없음)')}</span>
          <span class="gen-account-pw" title="비밀번호 입력됨">${acc.naverPw ? escapeHtml(acc.naverPw) : '<span style="color:var(--danger)">비밀번호 없음</span>'}</span>
          ${activeGenAccountIdx === i ? '<span class="gen-account-status">▶ 진행 중</span>' : ''}
          ${activeGenAccountIdx === i && tokenGenWaitingLogin ? '<span class="gen-account-status" style="color:var(--warning)">⏳ 로그인 대기</span>' : ''}
        </div>
      `).join('')}
    </div>
  `;
}

function getTokenGenMode() {
  return $('tokenGenModeLogin')?.checked ? 'login' : 'signup';
}

function updateTokenGenButtonLabel() {
  const btn = $('startTokenGenBtn');
  if (!btn) return;
  btn.textContent = getTokenGenMode() === 'signup'
    ? '▶ 회원가입 · 인증 · 토큰 생성'
    : '▶ 로그인 · 토큰 생성';
}

function renderGeneratedTokens() {
  const el = $('generatedTokensList');
  if (!el) return;
  if (!generatedTokens.length) {
    el.innerHTML = '<p class="empty-hint">아직 생성된 토큰이 없습니다.</p>';
    if ($('applyGenTokensBtn')) $('applyGenTokensBtn').disabled = true;
    return;
  }
  if ($('applyGenTokensBtn')) $('applyGenTokensBtn').disabled = false;
  el.innerHTML = generatedTokens.map((t, i) => {
    const displayId = t.naverId || t.id || `토큰 ${i + 1}`;
    const when = t.createdAt ? `<span style="font-size:11px;color:var(--text-dim);margin-left:8px;">${formatDate(t.createdAt)}</span>` : '';
    return `
    <div class="item expanded" data-idx="${i}">
      <div class="item-header">
        <span class="item-title">${escapeHtml(displayId)}${when}</span>
        <button type="button" class="btn btn-danger btn-sm" data-action="remove-gen-token" data-idx="${i}">삭제</button>
      </div>
      <div class="item-body" style="display:block;">
        <div class="form-group"><label>토큰</label><input type="text" class="token-plain" readonly value="${escapeHtml(t.token)}"></div>
      </div>
    </div>`;
  }).join('');
}

function tokenGenLog(line) {
  appendAppLog('config', line);
}

let netlifyRecording = false;

async function startRecordNetlify() {
  const mode = getTokenGenMode();
  const cfg = collectConfig();
  const btn = $('recordNetlifyBtn');

  if (netlifyRecording) {
    btn.disabled = true;
    const out = await window.electronAPI.recordNetlifyFlowStop();
    btn.disabled = false;
    netlifyRecording = false;
    btn.textContent = '📼 Netlify 동작 기록 (학습)';

    if (out.error) {
      tokenGenLog(`❌ ${out.error}`);
      alert(out.error);
      return;
    }
    tokenGenLog(`📼 기록 저장: ${out.recordPath}`);
    tokenGenLog(`   이벤트 ${out.eventCount}개 — 이제 「토큰 생성」을 실행하세요.`);
    alert(`동작 기록 완료 (${out.eventCount}개 이벤트)\n\n다음 토큰 생성 시 이 패턴을 재생합니다.`);
    return;
  }

  if (!confirm('Chrome이 열립니다. 직접 가입/로그인하면 클릭·입력이 기록됩니다.\n완료 후 [기록 완료] 버튼을 다시 누르세요.\n\n시작할까요?')) return;

  btn.disabled = true;

  const out = await window.electronAPI.recordNetlifyFlowStart({
    mode,
    outputRoot: cfg.outputRoot || './output',
  });

  btn.disabled = false;

  if (out.error) {
    tokenGenLog(`❌ ${out.error}`);
    alert(out.error);
    return;
  }

  netlifyRecording = true;
  btn.textContent = '✅ 기록 완료 (클릭하여 저장)';
  tokenGenLog(`📼 기록 시작 — Chrome에서 ${mode === 'login' ? '로그인' : '가입'}을 직접 완료하세요.`);
  tokenGenLog(`   저장 경로: ${out.recordPath}`);
}

function setTokenGenRunning(running) {
  tokenGenRunning = running;
  $('startTokenGenBtn').disabled = running;
  $('stopTokenGenBtn').disabled = !running;
  if (!running) {
    tokenGenWaitingLogin = false;
    activeGenAccountIdx = -1;
    renderNetlifyGenAccounts();
  }
}

async function stopTokenGen() {
  if (!tokenGenRunning) return;
  $('stopTokenGenBtn').disabled = true;
  tokenGenLog('⏹ 정지 요청... 현재 단계가 끝나면 중단합니다.');
  await window.electronAPI.stopTokenGen();
}

async function startTokenGen() {
  const mode = getTokenGenMode();
  const accounts = parseGenAccountsFromBulk()
    .map(a => ({
      id: (a.naverId || a.id || '').trim(),
      naverId: (a.naverId || a.id || '').trim(),
      naverPw: (a.naverPw || '').trim(),
      email: (a.email || '').trim(),
      netlifyPassword: '',
      password: (a.naverPw || '').trim(),
    }))
    .filter(a => a.naverId || a.email);

  if (!accounts.length) return alert('네이버 아이디(또는 메일)를 하나 이상 입력하세요.');

  const cfg = collectConfig();
  if (mode === 'signup') {
    const invalid = accounts.find(a => !a.naverId || !a.naverPw);
    if (invalid) return alert('회원가입 모드: 모든 계정에 네이버 아이디·비밀번호가 필요합니다.');
    if (!cfg.openaiApiKey) {
      return alert('회원가입 모드: 네이버 캡챠 자동 해결을 위해 설정 탭의 OpenAI API Key를 입력하세요.');
    }
  }

  const descriptionPrefix = $('tokenGenDesc').value.trim() || 'landing-auto-deploy';

  const prevLabel = $('startTokenGenBtn').textContent;
  $('startTokenGenBtn').textContent = '⏳ 진행 중...';
  clearAppLogs('config');
  tokenGenWaitingLogin = false;
  setTokenGenRunning(true);

  await window.electronAPI.saveConfig(cfg);

  const out = await window.electronAPI.generateTokens({
    accounts,
    descriptionPrefix,
    mode,
    openaiApiKey: cfg.openaiApiKey,
    yesCaptchaClientKey: cfg.yesCaptchaClientKey || '',
    outputRoot: cfg.outputRoot || './output',
  });

  setTokenGenRunning(false);
  $('startTokenGenBtn').textContent = prevLabel;
  updateTokenGenButtonLabel();

  if (out.error) {
    tokenGenLog(`❌ ${out.error}`);
    alert(out.error);
    return;
  }

  if (out.stopped) {
    mergeGeneratedTokens(out.tokens);
    tokenGenLog(`⏹ 정지됨 — 누적 ${generatedTokens.length}개 토큰 저장됨`);
    return;
  }

  mergeGeneratedTokens(out.tokens);
  tokenGenLog(`✨ 이번 실행 ${(out.tokens || []).length}개 생성 · 누적 ${generatedTokens.length}개 저장됨`);
}

async function applyGenTokens() {
  if (!generatedTokens.length) return;
  for (const t of generatedTokens) {
    const exists = config.netlifyTokens.some(x => (typeof x === 'string' ? x : x.token) === t.token);
    if (!exists) {
      config.netlifyTokens.push({
        token: t.token,
        id: t.naverId || t.id || '',
        used: false,
        usedCount: 0,
        expanded: false,
      });
    }
  }
  renderNetlifyTokens();
  const cfg = collectConfig();
  await window.electronAPI.saveConfig(cfg);
  alert(`${generatedTokens.length}개 토큰을 설정 탭 목록에 추가했습니다.`);
  switchTab('config');
}

const ACCOUNT_MEMO_LABELS = ['이메일', '아이디', '비번', '이름'];
const ACCOUNT_MEMO_COPY_NAMES = ['이메일', '네이버아이디', '비밀번호', '이름'];
let accountMemoSaveTimer = null;

function parseAccountMemo(text) {
  const line = String(text || '').replace(/\r/g, '\n').split('\n').map((s) => s.trim()).find(Boolean) || '';
  if (!line) return ['', '', '', ''];
  const parts = line.includes('\t')
    ? line.split('\t').map((s) => s.trim())
    : line.split(/\s+/).filter(Boolean);
  while (parts.length < 4) parts.push('');
  return parts.slice(0, 4);
}

function applyActiveAccountMemo(account) {
  if (!account?.id) return;
  const next = [
    String(account.kakaoId || '').trim(),
    String(account.id || '').trim(),
    String(account.pw || '').trim(),
    String(account.name || '').trim(),
  ];
  if (!next[1]) return;
  const cur = parseAccountMemo($('accountMemoInput')?.value || '');
  if (next.every((value, index) => value === String(cur[index] || ''))) return;
  const input = $('accountMemoInput');
  if (input && document.activeElement === input) return;
  const line = next.join('\t');
  if (input) input.value = line;
  config.accountMemo = line;
  refreshAccountMemoButtons();
  scheduleAccountMemoSave();
}

function refreshAccountMemoButtons() {
  const parts = parseAccountMemo($('accountMemoInput')?.value || '');
  document.querySelectorAll('.account-memo-copy').forEach((btn) => {
    const index = Number(btn.dataset.memoIndex);
    const title = ACCOUNT_MEMO_LABELS[index] || '';
    const value = parts[index] || '';
    let shown = value ? `${title} ${value}` : title;
    if (shown.length > 16) shown = `${shown.slice(0, 15)}…`;
    btn.textContent = shown;
    btn.title = value ? `${ACCOUNT_MEMO_COPY_NAMES[index] || title} 복사` : `${title} 복사`;
  });
}

function scheduleAccountMemoSave() {
  clearTimeout(accountMemoSaveTimer);
  accountMemoSaveTimer = setTimeout(() => {
    window.electronAPI?.saveConfig?.(collectConfig()).catch(() => {});
  }, 400);
}

async function copyAccountMemoIndex(index) {
  const parts = parseAccountMemo($('accountMemoInput')?.value || '');
  const text = String(parts[index] || '').trim();
  if (!text) return;
  const name = ACCOUNT_MEMO_COPY_NAMES[index] || '항목';
  const ok = await copyToClipboard(text, '');
  if (ok) logLine(`${name} 항목을 복사했습니다.`);
}

async function load() {
  // 설정 로드 전에 탭 클릭부터 연결 (DNS/동기화 대기에 탭이 먹통 되지 않게)
  setupEvents();
  try {
  config = await window.electronAPI.loadConfig();
  config.netlifyTokens = (config.netlifyTokens || []).map(t =>
    typeof t === 'string'
      ? { token: t, id: '', used: false, usedCount: 0, expanded: false }
      : { ...t, used: !!t.used, usedCount: t.usedCount || 0, expanded: false }
  );
  config.naverAccounts = (config.naverAccounts || []).map((a) => ({
    ...a,
    siteCount: a.siteCount != null && Number.isFinite(Number(a.siteCount)) ? Number(a.siteCount) : null,
    siteCountAt: a.siteCountAt || '',
    expanded: false,
  }));
  config.netlifyGenAccounts = (config.netlifyGenAccounts || []).map(a => {
    const naverId = a.naverId || (a.email && !a.email.includes('@') ? a.email : '') || a.id || '';
    return {
      id: naverId,
      naverId,
      naverPw: a.naverPw || a.password || '',
      email: a.email?.includes('@') ? a.email : '',
      netlifyPassword: a.netlifyPassword || '',
    };
  });
  config.services = config.services || [];

  generatedTokens = await window.electronAPI.loadGeneratedTokens();
  generatedTokens = (generatedTokens || []).map((t) => ({
    ...t,
    id: t.naverId || t.id || '',
    naverId: t.naverId || t.id || '',
  }));

  if ($('accountMemoInput')) {
    $('accountMemoInput').value = config.accountMemo || '';
    refreshAccountMemoButtons();
  }
  $('openaiApiKey').value = config.openaiApiKey || '';
  if ($('yesCaptchaClientKey')) $('yesCaptchaClientKey').value = config.yesCaptchaClientKey || '';
  if ($('crawlNaverId')) $('crawlNaverId').value = config.urlCrawlNaver?.id || '';
  if ($('crawlNaverPw')) $('crawlNaverPw').value = config.urlCrawlNaver?.pw || '';
  if ($('crawlHomeUrls')) {
    const homes = Array.isArray(config.urlCrawlHomes) ? config.urlCrawlHomes : [];
    $('crawlHomeUrls').value = homes.join('\n');
  }
  const savedSites = Array.isArray(config.urlCrawlSites) ? config.urlCrawlSites : [];
  crawlSiteStatus = savedSites.map((s) => ({
    url: s.url || '',
    status: s.status || '대기',
    message: s.message || '',
    at: s.at || s.registeredAt || '',
  })).filter((s) => s.url);
  const opts = config.urlCrawlOpts || {};
  if ($('crawlOptFast')) $('crawlOptFast').checked = opts.fast !== false;
  if ($('crawlOptRobots')) $('crawlOptRobots').checked = opts.robots !== false;
  if ($('crawlOptSitemap')) $('crawlOptSitemap').checked = opts.sitemap !== false;
  if ($('crawlOptRss')) $('crawlOptRss').checked = opts.rss !== false;
  if ($('crawlOptWebpage')) $('crawlOptWebpage').checked = opts.webpage !== false;
  syncBulkGenTextareasFromConfig();
  if ($('generateSitemap')) $('generateSitemap').checked = config.seoOptions?.generateSitemap !== false;
  if ($('generateRobots')) $('generateRobots').checked = config.seoOptions?.generateRobots !== false;
  if ($('deployGapMinMin')) {
    const gmin = Number(config.deployGapMinMin);
    $('deployGapMinMin').value = String(Number.isFinite(gmin) && gmin >= 0 ? gmin : 1);
  }
  if ($('deployGapMaxMin')) {
    const gmax = Number(config.deployGapMaxMin);
    $('deployGapMaxMin').value = String(Number.isFinite(gmax) && gmax >= 0 ? gmax : 5);
  }
  syncHeadlessUi(!!config.headless);
  if ($('metaInjectOnly')) $('metaInjectOnly').checked = !!config.metaInjectOnly;

  if ($('cursorApiKey')) $('cursorApiKey').value = config.cursorApiKey || '';
  if ($('seoBuilderPath')) $('seoBuilderPath').value = config.kkangBuilderPath || '';
  if ($('seoFastAi')) $('seoFastAi').checked = config.kkangFastAi !== false;
  if ($('seoOutputDir')) $('seoOutputDir').value = config.kkangOutputDir || '';
  if ($('seoImageDir')) $('seoImageDir').value = config.kkangImageDir || '';
  if ($('seoBrand') && config.kkangBrand) $('seoBrand').value = config.kkangBrand;
  if ($('seoPhone') && config.kkangPhone) $('seoPhone').value = config.kkangPhone;
  randomSeoSlug(false);
  updateSeoPreviewUrl();
  unlockSeoInputs();
  if (config.netlifyCreditsLast) {
    renderNetlifyCreditBadge({
      ok: config.netlifyCreditsLast.credits != null,
      status: 'saved',
      credits: config.netlifyCreditsLast.credits,
      creditsText: config.netlifyCreditsLast.creditsText,
      teamSlug: config.netlifyCreditsLast.teamSlug || config.netlifyCreditsTeam || '',
    });
  }

  const cf = config.cloudflare || {};
  if ($('cfAccountId')) $('cfAccountId').value = cf.accountId || '';
  if ($('cfApiToken')) $('cfApiToken').value = cf.apiToken || '';
  if ($('cfBrand')) $('cfBrand').value = cf.brand || '';
  if ($('cfPhone')) $('cfPhone').value = cf.phone || '';
  if ($('cfNaver')) $('cfNaver').value = cf.naver || '';
  if ($('cfOutputDir')) $('cfOutputDir').value = cf.outputDir || '';
  if ($('cfKeywords')) $('cfKeywords').value = cf.keywords || '';
  if ($('cfNotes')) $('cfNotes').value = cf.notes || '';
  if ($('cfDeploy')) $('cfDeploy').checked = cf.deploy !== false;
  if ($('cfCreateProject')) $('cfCreateProject').checked = cf.createProject !== false;
  if ($('cfRegisterNaver')) $('cfRegisterNaver').checked = cf.registerNaver !== false;
  if ($('cfGapAfterDone')) $('cfGapAfterDone').checked = cf.gapAfterDone !== false;
  if ($('cfGapMinSec')) $('cfGapMinSec').value = String(cf.gapMinSec > 0 ? cf.gapMinSec : 100);
  if ($('cfGapMaxSec')) $('cfGapMaxSec').value = String(cf.gapMaxSec > 0 ? cf.gapMaxSec : 300);
  if (cf.projectName && $('cfProjectName')) $('cfProjectName').value = cf.projectName;
  cfDeploySources = Array.isArray(cf.deploySources)
    ? cf.deploySources.filter((s) => s?.type === 'zip' && s?.path).map((s) => ({ ...s }))
    : [];
  const vc = config.vercel || {};
  if ($('vcProjectName') && vc.projectName) $('vcProjectName').value = vc.projectName;
  if ($('vcRegisterNaver')) $('vcRegisterNaver').checked = vc.registerNaver !== false;
  vcDeploySources = Array.isArray(vc.deploySources)
    ? vc.deploySources.filter((s) => s?.type === 'zip' && s?.path).map((s) => ({ ...s }))
    : [];
  renderVercelAccount(vc);
  updateVcZipUi();
  if ((vc.accounts || []).some((a) => a?.token)) {
    window.electronAPI.vercelAccountStatus?.().then((out) => {
      if (!out?.vercel) return;
      config.vercel = out.vercel;
      renderVercelAccount(out.vercel);
    }).catch(() => {});
  }
  updateCfZipUi();
  updateCfPreviewUrl();

  const dh = config.dothome || {};
  if ($('dhEmailLocal')) $('dhEmailLocal').value = dh.emailLocal || '';
  if ($('dhMailKakaoId')) {
    $('dhMailKakaoId').value = dh.mailKakaoId || dh.mailNaverId || dh.emailLocal || '';
  }
  if ($('dhMailKakaoPw')) {
    $('dhMailKakaoPw').value = dh.mailKakaoPw || dh.mailNaverPw || '';
  }
  if ($('dhFixedPw')) $('dhFixedPw').value = 'dlwkdrns12435!';
  if ($('dhHostId')) $('dhHostId').value = dh.hostId || '';
  if ($('dhExternalUrl')) $('dhExternalUrl').value = dh.externalUrl || '';
  if ($('dhPhone')) $('dhPhone').value = dh.phone || '010-6338-7124';
  if ($('dhImageDir')) $('dhImageDir').value = dh.imageDir || '';
  if ($('dhGoogleVerifyFile')) $('dhGoogleVerifyFile').value = dh.googleVerifyFile || '';
  if ($('dhGapAfterDone')) $('dhGapAfterDone').checked = dh.gapAfterDone !== false;
  if ($('dhGapMinMin')) $('dhGapMinMin').value = String(dh.gapMinMin > 0 ? dh.gapMinMin : 15);
  if ($('dhGapMaxMin')) $('dhGapMaxMin').value = String(dh.gapMaxMin > 0 ? dh.gapMaxMin : 20);
  if ($('dhFtpHost')) {
    const h = dh.ftpHost || '';
    $('dhFtpHost').value = h === 'ftp.dothome.co.kr' ? '' : h;
  }
  dhDeploySources = Array.isArray(dh.deploySources)
    ? dh.deploySources.filter((s) => s?.path && s.type === 'zip').map((s) => ({
      type: 'zip',
      path: String(s.path),
      name: s.name || String(s.path).split(/[\\/]/).pop(),
    }))
    : [];
  updateDhZipUi();
  updateDhPreviewUrl();
  renderDhAccounts();

  if ($('naverSheetProgramId')) {
    $('naverSheetProgramId').value = config.naverSheetProgramId || '';
  }
  if (($('naverSheetProgramId')?.value || '').trim()) {
    await refreshNaverAccountsFromSheet({ quiet: true });
  }
  renderNetlifyTokens();
  renderNaverAccounts();
  renderServices();
  renderCrawlUrls();
  await restoreDeployFolder(config.deployFolder, config.deploySources);
  await loadSavedResults();
  await loadCreatedSites(true);
  } catch (e) {
    console.error('[load]', e);
    try { appendAppLog('system', `초기 로드 오류: ${e?.message || e}`); } catch { /* ignore */ }
  } finally {
    setupEvents();
  }
}

let eventsBound = false;
function setupEvents() {
  if (eventsBound) return;
  eventsBound = true;
  document.querySelectorAll('.nav-btn[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('addTokenBtn')?.addEventListener('click', addNetlifyToken);
  $('addAccountBtn').addEventListener('click', addNaverAccount);
  $('addServiceBtn')?.addEventListener('click', addService);
  $('selectFolderBtn').addEventListener('click', selectDeployFolder);
  $('selectZipsBtn')?.addEventListener('click', selectDeployZips);
  $('clearDeploySourcesBtn')?.addEventListener('click', clearDeploySources);
  $('startBtn').addEventListener('click', startRun);
  $('pauseRunBtn').addEventListener('click', pauseRun);
  $('resumeRunBtn').addEventListener('click', resumeRun);
  $('stopRunBtn').addEventListener('click', stopRun);
  $('headlessMode')?.addEventListener('change', async () => {
    syncHeadlessUi($('headlessMode').checked);
    await window.electronAPI.saveConfig(collectConfig());
  });
  for (const id of ['headlessToggleBtn', 'crawlHeadlessToggleBtn', 'dhHeadlessToggleBtn']) {
    $(id)?.addEventListener('click', async () => {
      syncHeadlessUi(!$('headlessMode')?.checked);
      await window.electronAPI.saveConfig(collectConfig());
    });
  }
  $('metaInjectOnly')?.addEventListener('change', async () => {
    await window.electronAPI.saveConfig(collectConfig());
  });
  $('resultsSearch').addEventListener('input', filterResults);
  $('clearAllResultsBtn').addEventListener('click', clearAllResults);
  $('checkIndexBtn').addEventListener('click', () => runIndexCheck());

  // 생성 사이트 통합
  $('sitesSearch')?.addEventListener('input', filterCreatedSites);
  $('sitesCopyUrlsBtn')?.addEventListener('click', copyCreatedSiteUrls);
  $('sitesCheckIndexBtn')?.addEventListener('click', () => runSitesIndexCheck());
  $('sitesSyncBtn')?.addEventListener('click', () => loadCreatedSites(true));
  $('sitesClearBtn')?.addEventListener('click', clearCreatedSites);
  $('sitesSelectRedeployableBtn')?.addEventListener('click', () => toggleSelectRedeployableSites());
  $('sitesRedeploySelectedBtn')?.addEventListener('click', () => redeploySelectedDothomeSites());
  $('sitesSelectCaptchaBtn')?.addEventListener('click', () => toggleSelectCaptchaSites());
  $('sitesAutoCaptchaBtn')?.addEventListener('click', () => runSelectedSiteAutoCaptcha());
  $('sitesList')?.addEventListener('change', (e) => {
    const redeployBox = e.target.closest('[data-sites-select]');
    if (redeployBox) {
      const id = redeployBox.dataset.id || '';
      if (!id) return;
      const site = createdSites.find((s) => s.id === id);
      if (redeployBox.checked && canBulkRedeploySite(site)) selectedRedeployIds.add(id);
      else selectedRedeployIds.delete(id);
      updateSitesRedeployBtn();
      return;
    }
    const captchaBox = e.target.closest('[data-sites-captcha]');
    if (!captchaBox) return;
    const id = captchaBox.dataset.id || '';
    if (!id) return;
    const site = createdSites.find((s) => s.id === id);
    if (captchaBox.checked && canBulkAutoCaptchaSite(site)) selectedSiteCaptchaIds.add(id);
    else selectedSiteCaptchaIds.delete(id);
    updateSitesCaptchaButtons();
  });
  $('sitesFilters')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sites-filter]');
    if (!btn) return;
    sitesFilter = btn.dataset.sitesFilter || 'all';
    $('sitesFilters').querySelectorAll('.chip').forEach((el) => {
      el.classList.toggle('active', el.dataset.sitesFilter === sitesFilter);
    });
    renderCreatedSites();
  });
  $('keywordsSearch')?.addEventListener('input', () => renderKeywordsResults());
  $('keywordsRefreshBtn')?.addEventListener('click', async () => {
    await loadCreatedSites(true);
    renderKeywordsResults();
  });
  $('keywordsCopyBtn')?.addEventListener('click', () => copyKeywordsSummary());
  $('keywordsCheckIndexBtn')?.addEventListener('click', () => runKeywordsIndexCheck());
  $('keywordsDeleteFailedBtn')?.addEventListener('click', () => deleteFailedKeywordSites());
  $('keywordsList')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-kw-action]');
    if (!btn) return;
    const action = btn.dataset.kwAction;
    if (action === 'check-index') {
      const id = btn.dataset.id;
      if (!id) return;
      await runKeywordsIndexCheck([id]);
    }
  });
  $('sitesList')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-sites-action]');
    if (!btn) return;
    const action = btn.dataset.sitesAction;
    if (action === 'copy') {
      let url = '';
      try {
        url = btn.dataset.urlEnc ? decodeURIComponent(btn.dataset.urlEnc) : (btn.dataset.url || '');
      } catch {
        url = btn.dataset.url || '';
      }
      await copyToClipboard(url, '📋 URL 복사됨', { sitesTab: true });
    } else if (action === 'delete') {
      await deleteCreatedSite(btn.dataset.id);
    } else if (action === 'discard-dead') {
      await discardDeadDothomeSite(btn.dataset.id);
    } else if (action === 'check-index') {
      await checkSiteIndexOne(btn.dataset.id);
    } else if (action === 'retry-naver') {
      await retrySiteNaver(btn.dataset.id);
    } else if (action === 'manual-captcha' || action === 'retry-naver-index') {
      await siteManualCaptcha(btn.dataset.id);
    } else if (action === 'redeploy-dothome') {
      await redeployDothomeCreatedSite(btn.dataset.id);
    } else if (action === 'check-hosting') {
      await checkDothomeHostingForSite(btn.dataset.id);
    } else if (action === 'set-naver-id') {
      await setManualNaverId(btn.dataset.id);
    }
  });
  $('manualNaverIdModal')?.addEventListener('click', (e) => {
    if (e.target?.closest?.('[data-manual-naver-close]')) closeManualNaverIdModal();
  });
  $('manualNaverIdSaveBtn')?.addEventListener('click', () => saveManualNaverIdFromModal());
  $('manualNaverIdInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveManualNaverIdFromModal();
    } else if (e.key === 'Escape') {
      closeManualNaverIdModal();
    }
  });
  $('startCrawlBtn')?.addEventListener('click', startUrlCrawl);
  $('submitNaverCollectBtn')?.addEventListener('click', submitNaverCollect);
  $('stopCrawlBtn')?.addEventListener('click', stopCrawlJob);
  $('restartCrawlBtn')?.addEventListener('click', restartCrawlJob);
  $('resetCrawlStatusBtn')?.addEventListener('click', resetCrawlStatus);
  $('crawlHomeUrls')?.addEventListener('input', () => {
    renderCrawlStatusTable();
  });
  $('copyCrawlUrlsBtn')?.addEventListener('click', copyCrawlUrls);
  $('clearCrawlUrlsBtn')?.addEventListener('click', clearCrawlUrls);
  for (const id of ['crawlOptFast', 'crawlOptRobots', 'crawlOptSitemap', 'crawlOptRss', 'crawlOptWebpage']) {
    $(id)?.addEventListener('change', async () => {
      await window.electronAPI.saveConfig(collectConfig());
    });
  }

  // 넷리파이 생성
  $('seoNetlifyLoginBtn')?.addEventListener('click', startNetlifyCreditsLogin);
  $('seoNetlifyLoginBtn2')?.addEventListener('click', startNetlifyCreditsLogin);
  $('accountMemoInput')?.addEventListener('input', () => {
    refreshAccountMemoButtons();
    scheduleAccountMemoSave();
  });
  document.querySelectorAll('.account-memo-copy').forEach((btn) => {
    btn.addEventListener('click', () => copyAccountMemoIndex(Number(btn.dataset.memoIndex)));
  });
  $('naverSheetProgramId')?.addEventListener('change', () => refreshNaverAccountsFromSheet({ quiet: false }));
  $('naverSheetProgramId')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      refreshNaverAccountsFromSheet({ quiet: false });
    }
  });
  $('naverLoginBtn')?.addEventListener('click', (e) => startNaverLogin(e));
  $('naverIndexAuditBtn')?.addEventListener('click', () => startAdvisorIndexAudit());
  $('naverSiteCountResetBtn')?.addEventListener('click', () => resetNaverSiteCountAndLogin());
  $('naverSiteCountRefreshBtn')?.addEventListener('click', refreshNaverSiteCount);
  $('resultsSelectCaptchaBtn')?.addEventListener('click', () => toggleSelectResultCaptcha());
  $('resultsAutoCaptchaBtn')?.addEventListener('click', () => runSelectedResultAutoCaptcha());
  $('seoNetlifyCreditRefreshBtn')?.addEventListener('click', refreshNetlifyCreditsUi);
  $('seoRandomSlugBtn')?.addEventListener('click', () => randomSeoSlug(true));
  $('seoSiteSlug')?.addEventListener('input', updateSeoPreviewUrl);
  bindSeoInputFocusGuards();
  $('seoBrowseOutBtn')?.addEventListener('click', browseSeoOutputDir);
  $('seoBrowseImageBtn')?.addEventListener('click', browseSeoImageDir);
  $('logChannelTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-log-channel]');
    if (!btn) return;
    setLogFilterChannel(btn.dataset.logChannel);
  });
  $('logsClearChannelBtn')?.addEventListener('click', () => {
    clearAppLogs(logFilterChannel === 'all' ? 'all' : logFilterChannel);
  });
  $('logsClearAllBtn')?.addEventListener('click', () => clearAppLogs('all'));
  $('logsCopyBtn')?.addEventListener('click', async () => {
    const text = getFilteredLogEntries().map(formatLogEntry).join('\n');
    if (!text) return alert('복사할 로그가 없습니다.');
    await copyToClipboard(text, '로그 복사됨');
  });
  $('seoBrowseBuilderBtn')?.addEventListener('click', browseSeoBuilderPath);
  $('seoSelectAllBtn')?.addEventListener('click', () => seoSelectVisible(true));
  $('seoClearKwBtn')?.addEventListener('click', () => seoSelectVisible(false));
  $('seoRandomKwBtn')?.addEventListener('click', () => seoRandomSelect({ updateSlug: true, updateBrand: true }));
  $('seoReloadKwBtn')?.addEventListener('click', () => loadSeoKeywords(true));
  $('seoDeleteKwBtn')?.addEventListener('click', deleteSelectedSeoKeywords);
  $('seoKwSearch')?.addEventListener('input', renderSeoKeywords);
  $('seoAddKwBtn')?.addEventListener('click', addSeoKeywords);
  $('seoGenerateBtn')?.addEventListener('click', startSeoGenerate);
  $('seoStopBtn')?.addEventListener('click', stopSeoGenerate);

  // Cloudflare Pages ZIP 배포
  $('cfRandomSlugBtn')?.addEventListener('click', () => randomCfSlug(true));
  $('cfProjectName')?.addEventListener('input', updateCfPreviewUrl);
  $('cfBrowseOutBtn')?.addEventListener('click', browseCfOutputDir);
  $('cfSelectZipsBtn')?.addEventListener('click', selectCfZips);
  $('cfClearZipsBtn')?.addEventListener('click', clearCfZips);
  $('cfGenerateBtn')?.addEventListener('click', startCfGenerate);
  $('cfStopBtn')?.addEventListener('click', stopCfGenerate);

  // 닷홈 호스팅 생성
  $('dhHostId')?.addEventListener('input', updateDhPreviewUrl);
  $('dhBrowseImageBtn')?.addEventListener('click', browseDhImageDir);
  $('dhBrowseGoogleBtn')?.addEventListener('click', browseDhGoogleFile);
  $('dhEmailLocal')?.addEventListener('change', () => {
    const local = ($('dhEmailLocal')?.value || '').trim().replace(/@.*$/, '');
    const mailEl = $('dhMailKakaoId');
    if (local && mailEl && !String(mailEl.value || '').trim()) mailEl.value = local;
  });
  $('dhSelectZipsBtn')?.addEventListener('click', selectDhZips);
  $('dhClearZipsBtn')?.addEventListener('click', clearDhZips);
  $('dhMailLoginBtn')?.addEventListener('click', () => startDhMailLogin(false));
  $('dhMailReloginBtn')?.addEventListener('click', () => startDhMailLogin(true));
  $('dhMailCloseBtn')?.addEventListener('click', closeDhMailSession);
  $('dhGenerateBtn')?.addEventListener('click', startDhGenerate);
  $('dhFullPipelineBtn')?.addEventListener('click', startDhFullPipeline);
  $('dhStopBtn')?.addEventListener('click', stopDhGenerate);
  $('dhAccountsList')?.addEventListener('click', (e) => {
    if (dhBusy) return;
    const genBtn = e.target?.closest?.('[data-dh-seo-gen]');
    if (genBtn) {
      startDhSeoGenerate(genBtn.getAttribute('data-dh-seo-gen') || '');
      return;
    }
    const depBtn = e.target?.closest?.('[data-dh-deploy]');
    if (depBtn) {
      startDhDeploy(depBtn.getAttribute('data-dh-deploy') || '', true);
    }
  });

  $('copySelectedUrlsBtn')?.addEventListener('click', copySelectedResultUrls);
  $('copyAllResultUrlsBtn')?.addEventListener('click', copyAllResultUrls);
  // Cursor API Key (설정 탭)
  const persistCursorApiKey = async () => {
    try {
      config = { ...config, ...collectConfig() };
      await window.electronAPI.saveConfig(config);
    } catch { /* ignore */ }
  };
  $('cursorApiKey')?.addEventListener('change', persistCursorApiKey);
  $('cursorApiKey')?.addEventListener('blur', persistCursorApiKey);

  $('netlifyTokens').addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const idx = parseInt(t.dataset.idx, 10);
    if (Number.isNaN(idx)) return;
    if (t.dataset.action === 'remove-token') { e.stopPropagation(); removeNetlifyToken(idx); }
    else if (t.dataset.action === 'toggle-token') { e.stopPropagation(); toggleToken(idx); }
  });
  $('netlifyTokens').addEventListener('change', (e) => {
    const t = e.target;
    if (t.tagName !== 'INPUT') return;
    const idx = parseInt(t.dataset.idx, 10);
    const field = t.dataset.field;
    if (Number.isNaN(idx) || !field) return;
    updateNetlifyToken(idx, field, t.type === 'checkbox' ? t.checked : t.value);
  });

  $('naverAccounts').addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const idx = parseInt(t.dataset.idx, 10);
    if (Number.isNaN(idx)) return;
    if (t.dataset.action === 'remove-account') { e.stopPropagation(); removeNaverAccount(idx); }
    else if (t.dataset.action === 'reset-account-count') {
      e.stopPropagation();
      const acc = config.naverAccounts?.[idx];
      resetNaverSiteCountAndLogin(acc?.id || '');
    }
    else if (t.dataset.action === 'toggle-account') { e.stopPropagation(); toggleAccount(idx); }
  });
  $('naverAccounts').addEventListener('change', (e) => {
    const t = e.target;
    if (t.tagName !== 'INPUT') return;
    const idx = parseInt(t.dataset.idx, 10);
    const field = t.dataset.field;
    if (Number.isNaN(idx) || !field) return;
    updateNaverAccount(idx, field, t.value);
  });
  // PW는 타이핑 중에도 실시간 반영
  $('naverAccounts').addEventListener('input', (e) => {
    const t = e.target;
    if (t.tagName !== 'INPUT' || t.dataset.field !== 'pw') return;
    const idx = parseInt(t.dataset.idx, 10);
    if (Number.isNaN(idx)) return;
    updateNaverAccount(idx, 'pw', t.value);
  });

  $('services')?.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t || t.dataset.action !== 'remove-service') return;
    removeService(parseInt(t.dataset.idx, 10));
  });
  $('services')?.addEventListener('change', (e) => {
    const t = e.target;
    if (!t.dataset.idx) return;
    updateService(parseInt(t.dataset.idx, 10), t.dataset.field, t.value);
  });

  $('resultsList').addEventListener('change', (e) => {
    const box = e.target.closest('.result-captcha-check');
    if (!box) return;
    const idx = parseInt(box.dataset.idx, 10);
    if (Number.isNaN(idx)) return;
    const row = savedResults[idx];
    if (box.checked && canBulkAutoCaptchaResult(row)) selectedResultCaptchaIdx.add(idx);
    else selectedResultCaptchaIdx.delete(idx);
    updateResultsCaptchaButtons();
  });
  $('resultsList').addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    if (t.dataset.action === 'copy-url') {
      e.preventDefault();
      const url = t.dataset.url || '';
      copyToClipboard(url, '📋 URL 복사됨');
      return;
    }
    const idx = parseInt(t.dataset.idx, 10);
    if (t.dataset.action === 'delete-result') deleteResult(idx);
    else if (t.dataset.action === 'manual-captcha' || t.dataset.action === 'mark-manual') markManualCaptcha(idx);
    else if (t.dataset.action === 'check-index-one') checkIndexOne(idx, { force: true });
    else if (t.dataset.action === 'reinject-index') reinjectIndexOne(idx);
  });
}

window.electronAPI.onReinjectLog((line) => {
  setIndexProgress(line, true);
});

window.electronAPI.onIndexProgress((p) => {
  if (p.phase === 'checking') {
    setIndexProgress(`인덱싱 확인 ${p.current}/${p.total}: ${p.url}`);
  }
});

window.electronAPI.onIndexUpdated((p) => {
  if (p.index != null && savedResults[p.index]) {
    savedResults[p.index] = p.result;
    filterResults();
  }
});

window.electronAPI.onSitesIndexProgress((p) => {
  if (p.phase === 'checking') {
    const msg = `인덱싱 확인 ${p.current}/${p.total}: ${p.url}`;
    setSitesIndexProgress(msg);
    if (currentTabName === 'keywords') setKeywordsIndexProgress(msg);
  }
});

window.electronAPI.onSitesIndexUpdated((p) => {
  if (p.index != null && createdSites[p.index]) {
    createdSites[p.index] = p.result;
    renderCreatedSites();
    if (currentTabName === 'keywords') renderKeywordsResults();
  } else if (p.result?.id) {
    const idx = createdSites.findIndex((s) => s.id === p.result.id);
    if (idx >= 0) {
      createdSites[idx] = { ...createdSites[idx], ...p.result };
      renderCreatedSites();
      if (currentTabName === 'keywords') renderKeywordsResults();
    }
  }
});

async function logLine(line, channel) {
  appendAppLog(channel || resolveLogChannel(), line);

  if (line.includes('[RUN_STOPPED]')) setRunControls({ active: false, paused: false });
  if (line.includes('[RUN_PAUSED]') && !/\uBCF4\uD638\uC870\uCE58/.test(line)) setRunControls({ active: true, paused: true });
  if (line.includes('[RUN_RESUMED]')) setRunControls({ active: true, paused: false });

  const usedMatch = line.match(/\[TOKEN_USED\]\s*(\d+)/);
  if (usedMatch) {
    const idx = parseInt(usedMatch[1], 10);
    if (config.netlifyTokens[idx]) {
      config.netlifyTokens[idx].used = true;
      renderNetlifyTokens();
      await window.electronAPI.saveConfig(collectConfig());
    }
  }

  const countMatch = line.match(/\[TOKEN_COUNT\]\s*(\d+)\s+(\d+)/);
  if (countMatch) {
    const idx = parseInt(countMatch[1], 10);
    const count = parseInt(countMatch[2], 10);
    if (config.netlifyTokens[idx]) {
      config.netlifyTokens[idx].usedCount = count;
      renderNetlifyTokens();
      await window.electronAPI.saveConfig(collectConfig());
    }
  }
}

function seoLog(line) {
  appendAppLog('seo-gen', line);
}

function updateSeoPreviewUrl() {
  const raw = $('seoSiteSlug')?.value || '';
  const slug = raw.trim() ? clampHomepageSlug(raw) : '';
  const el = $('seoPreviewUrl');
  if (el) el.textContent = `https://${slug || 'appleusage42'}.netlify.app`;
}

function sanitizeSeoSlug(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || '';
}

function randomSeoDigits(len = 2) {
  let out = '';
  for (let i = 0; i < len; i++) out += String(Math.floor(Math.random() * 10));
  return out;
}

/** 홈페이지 주소: 영문 10자 이하, 숫자 2자 이하. 빈 값은 빈 문자열 */
function clampHomepageSlug(raw, { digits } = {}) {
  const source = String(raw || '').trim();
  if (!source && digits == null) return '';
  const letters = source.toLowerCase().replace(/[^a-z]/g, '').slice(0, 10);
  const stem = letters || 'site';
  const nums = String(digits != null ? digits : source.replace(/\D/g, '')).replace(/\D/g, '').slice(0, 2);
  return `${stem}${nums}`;
}

/** 이미 쓴 Netlify 사이트명 (생성 사이트 + 배치 중) */
const seoBatchUsedSlugs = new Set();

function collectUsedSeoSlugs() {
  const used = new Set(seoBatchUsedSlugs);
  for (const s of createdSites || []) {
    const url = String(s.url || s.domain || '');
    const m = url.match(/https?:\/\/([a-z0-9-]+)\.netlify\.app/i);
    if (m?.[1]) used.add(m[1].toLowerCase());
    const name = sanitizeSeoSlug(s.name || s.siteSlug || s.site_slug || '');
    if (name) used.add(name);
  }
  return used;
}

/** 선택된(또는 인자로 받은) 키워드 슬러그에서 Netlify 사이트명 prefix 추출 (짧게) */
function pickSeoSlugPrefix(preferredItems) {
  const pool = (preferredItems && preferredItems.length)
    ? preferredItems
    : seoKeywords.filter((k) => seoSelected.has(k.kw));
  if (!pool.length) return '';
  const item = pool[Math.floor(Math.random() * pool.length)];
  let base = sanitizeSeoSlug(item.slug || '');
  if (!base) {
    const folder = String(item.folder || item.cat || '').toLowerCase();
    const folderMap = {
      kkang: 'kkang', cash: 'cash', mobile: 'mobile', gift: 'gift',
      loan: 'loan', card: 'card', fee: 'fee', other: 'site',
    };
    base = folderMap[folder] || 'site';
  }
  const letters = base.replace(/[^a-z]/g, '').slice(0, 10);
  return letters || 'site';
}

/**
 * 사이트명: 영문 10자 이하 + 숫자 2자
 * 예: appleusage42
 */
function randomSeoSlug(logIt = true, preferredItems) {
  const prefix = pickSeoSlugPrefix(preferredItems) || 'site';
  const used = collectUsedSeoSlugs();
  let slug = '';
  for (let attempt = 0; attempt < 90; attempt++) {
    slug = `${prefix}${randomSeoDigits(2)}`;
    if (!used.has(slug)) break;
  }
  seoBatchUsedSlugs.add(slug);
  const el = $('seoSiteSlug');
  if (el) {
    el.readOnly = false;
    el.disabled = false;
    el.value = slug;
  }
  updateSeoPreviewUrl();
  if (logIt) seoLog(`사이트명 랜덤: ${slug}`);
  return slug;
}

function unlockSeoInputs() {
  for (const id of ['seoSiteSlug', 'seoBrand', 'seoPhone', 'seoNaver']) {
    const el = $(id);
    if (!el) continue;
    el.readOnly = false;
    el.disabled = false;
    el.removeAttribute('readonly');
    el.removeAttribute('disabled');
  }
}

/** 생성 완료 배너 (alert 대신 — 네이티브 alert는 포커스를 깨뜨려 업체명 입력이 막힘) */
function showSeoDoneBanner(message, { focusId = 'seoBrand' } = {}) {
  const el = $('seoDoneBanner');
  const text = $('seoDoneBannerText');
  if (!el || !text) {
    // 폴백: alert 없이 로그만
    seoLog(String(message || '').replace(/\n/g, ' · '));
    return;
  }
  text.textContent = String(message || '').trim();
  el.hidden = false;
  const hide = () => { el.hidden = true; };
  const btn = $('seoDoneBannerOk');
  if (btn) {
    btn.onclick = async () => {
      hide();
      await restoreSeoFormEditability(focusId);
    };
  }
}

function hideSeoDoneBanner() {
  const el = $('seoDoneBanner');
  if (el) el.hidden = true;
}

/** 생성 완료/알림 후 입력란이 먹통 되지 않도록 포커스·잠금 해제 재시도 */
async function restoreSeoFormEditability(focusId = 'seoBrand') {
  unlockSeoInputs();
  try { await window.electronAPI.focusMainWindow?.(); } catch { /* ignore */ }
  const focusTarget = () => {
    unlockSeoInputs();
    const el = $(focusId) || $('seoBrand') || $('seoSiteSlug');
    if (!el) return;
    try {
      el.focus({ preventScroll: true });
      // 커서가 보이도록 끝으로
      const v = el.value || '';
      try { el.setSelectionRange(v.length, v.length); } catch { /* ignore */ }
    } catch {
      try { el.focus(); } catch { /* ignore */ }
    }
  };
  focusTarget();
  await new Promise((r) => setTimeout(r, 0));
  focusTarget();
  await new Promise((r) => setTimeout(r, 80));
  focusTarget();
  await new Promise((r) => setTimeout(r, 250));
  try { await window.electronAPI.focusMainWindow?.(); } catch { /* ignore */ }
  focusTarget();
  await new Promise((r) => setTimeout(r, 500));
  focusTarget();
}

/** 입력란 클릭 시 Chrome이 포커스를 가져가도 즉시 앱으로 복구 */
function bindSeoInputFocusGuards() {
  for (const id of ['seoSiteSlug', 'seoBrand', 'seoPhone', 'seoNaver']) {
    const el = $(id);
    if (!el || el.dataset.focusGuardBound === '1') continue;
    el.dataset.focusGuardBound = '1';
    const reclaim = async () => {
      unlockSeoInputs();
      try { await window.electronAPI.focusMainWindow?.(); } catch { /* ignore */ }
      // disabled가 다시 붙는 레이스 방지
      setTimeout(() => {
        unlockSeoInputs();
        try { el.focus({ preventScroll: true }); } catch { try { el.focus(); } catch { /* ignore */ } }
      }, 30);
    };
    el.addEventListener('pointerdown', reclaim);
    el.addEventListener('focus', () => unlockSeoInputs());
  }
}

async function browseSeoOutputDir() {
  const dir = await window.electronAPI.selectFolder();
  if (dir && $('seoOutputDir')) $('seoOutputDir').value = dir;
}

async function browseSeoBuilderPath() {
  const dir = await window.electronAPI.selectFolder();
  if (dir && $('seoBuilderPath')) $('seoBuilderPath').value = dir;
  await pingSeoEngine();
}

function setSeoBusy(busy) {
  seoBusy = busy;
  if ($('seoGenerateBtn')) $('seoGenerateBtn').disabled = busy;
  if ($('seoStopBtn')) $('seoStopBtn').disabled = !busy;
  // 생성 중에도 사이트명·업체명은 수정 가능해야 함 (입력 잠금 방지)
  unlockSeoInputs();
}

function visibleSeoKeywords() {
  const q = ($('seoKwSearch')?.value || '').trim().toLowerCase();
  return seoKeywords.filter((item) => {
    if (seoFolder !== 'all' && item.folder !== seoFolder) return false;
    if (!q) return true;
    return item.kw.toLowerCase().includes(q) || item.slug.toLowerCase().includes(q);
  });
}

function updateSeoKwHint() {
  const hint = $('seoKwHint');
  if (hint) hint.textContent = `선택 ${seoSelected.size}개 · 목록 ${seoKeywords.length}개`;
}

function renderSeoFolderTabs() {
  const wrap = $('seoFolderTabs');
  if (!wrap) return;
  const folders = seoFolders.length
    ? seoFolders
    : [
        { label: '전체', key: 'all' },
        { label: '카드깡', key: 'kkang' },
        { label: '현금화', key: 'cash' },
        { label: '소액결제', key: 'mobile' },
        { label: '상품권', key: 'gift' },
        { label: '대출·한도', key: 'loan' },
        { label: '기타', key: 'other' },
      ];
  wrap.innerHTML = folders.map(({ label, key }) => {
    const count = seoCounts[key] ?? (key === 'all' ? seoKeywords.length : 0);
    const active = seoFolder === key ? ' active' : '';
    return `<button type="button" class="seo-folder-tab${active}" data-folder="${escapeHtml(key)}">${escapeHtml(label)} <span>${count}</span></button>`;
  }).join('');
  wrap.querySelectorAll('.seo-folder-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      seoFolder = btn.dataset.folder || 'all';
      renderSeoFolderTabs();
      renderSeoKeywords();
    });
  });
}

function renderSeoKeywords() {
  const list = $('seoKwList');
  if (!list) return;
  const items = visibleSeoKeywords();
  if (!items.length) {
    list.innerHTML = '<p class="empty-hint">표시할 키워드가 없습니다.</p>';
    updateSeoKwHint();
    return;
  }
  list.innerHTML = items.map((item) => {
    const checked = seoSelected.has(item.kw) ? ' checked' : '';
    const custom = item.custom ? ' <span class="seo-kw-custom">추가</span>' : '';
    const delBtn = item.custom
      ? `<button type="button" class="btn btn-ghost btn-sm seo-kw-del" data-del-kw="${escapeHtml(item.kw)}" title="삭제">×</button>`
      : '';
    return `<label class="seo-kw-item"><input type="checkbox" data-kw="${escapeHtml(item.kw)}"${checked}><span>${escapeHtml(item.kw)} <code>/${escapeHtml(item.slug)}/</code>${custom}</span>${delBtn}</label>`;
  }).join('');
  list.querySelectorAll('input[type="checkbox"]').forEach((el) => {
    el.addEventListener('change', () => {
      const kw = el.dataset.kw;
      if (el.checked) seoSelected.add(kw);
      else seoSelected.delete(kw);
      updateSeoKwHint();
    });
  });
  list.querySelectorAll('[data-del-kw]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      deleteSeoKeywords([btn.dataset.delKw]);
    });
  });
  updateSeoKwHint();
}

function seoSelectVisible(on) {
  for (const item of visibleSeoKeywords()) {
    if (on) seoSelected.add(item.kw);
    else seoSelected.delete(item.kw);
  }
  renderSeoKeywords();
}

function seoRandomSelect(opts = {}) {
  const updateSlug = opts.updateSlug !== false;
  const updateBrand = opts.updateBrand === true; // 기본: 업체명 유지 (수동 수정 덮어쓰기 방지)
  const n = parseInt($('seoTopicCount')?.value || '12', 10) || 12;
  const pool = visibleSeoKeywords();
  if (!pool.length) return alert('현재 탭에 선택할 키워드가 없습니다.');
  seoSelectVisible(false);
  const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, Math.min(n, pool.length));
  for (const item of shuffled) seoSelected.add(item.kw);
  renderSeoKeywords();
  seoLog(`랜덤 선택: ${shuffled.length}개`);
  if (updateSlug) {
    // 선택한 키워드 슬러그 기반으로 사이트명 자동 설정
    randomSeoSlug(true, shuffled);
  }
  // 업체명은 명시 요청 시에만, 그리고 비어 있거나 기본값일 때만 제안
  if (updateBrand) {
    const brandEl = $('seoBrand');
    if (brandEl) {
      brandEl.readOnly = false;
      brandEl.disabled = false;
      brandEl.removeAttribute('readonly');
      brandEl.removeAttribute('disabled');
      const cur = (brandEl.value || '').trim();
      if (!cur || cur === '카드깡전문') {
        const primary = shuffled[0];
        if (primary?.kw) brandEl.value = primary.kw;
      }
    }
  }
}

async function pingSeoEngine() {
  const hint = $('seoEngineHint');
  if (hint) hint.textContent = '엔진 연결 확인 중…';
  // Save path first
  await window.electronAPI.saveConfig(collectConfig());
  const out = await window.electronAPI.kkangPing();
  if (hint) {
    if (out?.ok) {
      const where = out.bundled ? '내장 엔진' : '사용자 경로';
      hint.textContent = `연결됨 (${where}) · AI ${out.ai_available ? '가능' : '키 필요'} · ${out.builderRoot || ''}`;
    } else {
      hint.textContent = `연결 실패: ${out?.error || 'Python 설치 또는 엔진 동기화(npm run sync:engine) 필요'}`;
    }
  }
  return out;
}

async function loadSeoKeywords(force = false) {
  if (seoKeywordsLoaded && !force) return;
  seoLog('키워드 목록 불러오는 중…');
  await window.electronAPI.saveConfig(collectConfig());
  const out = await window.electronAPI.kkangListKeywords();
  if (out?.error) {
    seoLog(`✖ ${out.error}`);
    if ($('seoEngineHint')) $('seoEngineHint').textContent = `연결 실패: ${out.error}`;
    return;
  }
  seoKeywords = out.keywords || [];
  seoFolders = out.folders || [];
  seoCounts = out.counts || {};
  seoKeywordsLoaded = true;
  // Keep existing selections that still exist
  const valid = new Set(seoKeywords.map((k) => k.kw));
  seoSelected = new Set([...seoSelected].filter((k) => valid.has(k)));
  renderSeoFolderTabs();
  renderSeoKeywords();
  seoLog(`키워드 ${seoKeywords.length}개 로드`);
  await pingSeoEngine();
}

async function addSeoKeywords() {
  const kws = parseLines($('seoBulkKw')?.value || '');
  const slugs = parseLines($('seoBulkSlug')?.value || '');
  if (!kws.length) return alert('키워드를 1개 이상 입력하세요.');
  const items = kws.map((kw, i) => ({ kw, slug: slugs[i] || '' }));
  const out = await window.electronAPI.kkangAddKeywords(items);
  if (out?.error) return alert(out.error);
  if ($('seoBulkKw')) $('seoBulkKw').value = '';
  if ($('seoBulkSlug')) $('seoBulkSlug').value = '';
  const added = out.added || [];
  for (const a of added) seoSelected.add(a.kw);
  seoLog(`키워드 ${added.length}개 추가`);
  await loadSeoKeywords(true);
}

async function deleteSeoKeywords(keywords) {
  const list = (keywords || []).map((k) => String(k || '').trim()).filter(Boolean);
  if (!list.length) return;

  // 기본 키워드는 삭제 불가 — 추가(custom)만
  const customMap = new Map(seoKeywords.map((k) => [k.kw, !!k.custom]));
  const deletable = list.filter((kw) => customMap.get(kw));
  const builtin = list.filter((kw) => !customMap.get(kw));
  if (!deletable.length) {
    return alert('기본 키워드는 삭제할 수 없습니다.\n직접 추가한 [추가] 키워드만 삭제됩니다.');
  }
  const msg = builtin.length
    ? `[추가] 키워드 ${deletable.length}개를 삭제할까요?\n(기본 키워드 ${builtin.length}개는 제외)`
    : `[추가] 키워드 ${deletable.length}개를 삭제할까요?\n${deletable.slice(0, 8).join(', ')}${deletable.length > 8 ? ' …' : ''}`;
  if (!confirm(msg)) return;

  const out = await window.electronAPI.kkangRemoveKeywords(deletable);
  if (out?.error) return alert(out.error);
  const removed = out.removed || [];
  for (const kw of removed) seoSelected.delete(kw);
  seoLog(`키워드 ${removed.length}개 삭제${out.skipped?.length ? ` · 제외 ${out.skipped.length}` : ''}`);
  await loadSeoKeywords(true);
}

async function deleteSelectedSeoKeywords() {
  if (!seoSelected.size) return alert('삭제할 키워드를 먼저 선택하세요.');
  await deleteSeoKeywords([...seoSelected]);
}

async function startSeoGenerate() {
  if (seoBusy) return;
  const deployCount = Math.max(1, Math.min(50, parseInt($('seoDeployCount')?.value || '1', 10) || 1));
  const deploy = !!$('seoDeploy')?.checked;
  const naver = ($('seoNaver')?.value || '').trim();
  if (!naver && !deploy) {
    return alert('네이버 인증을 자동으로 넣으려면 「생성 후 Netlify 배포」를 켜거나, 인증 코드를 직접 입력하세요.');
  }
  if (!naver && !(config.naverAccounts || []).some((a) => a?.id && a?.pw)) {
    return alert('네이버 인증 자동 추출을 쓰려면 설정 탭에 네이버 계정을 등록하세요.\n(또는 인증 코드를 직접 입력)');
  }
  // 현재 태그(폴더)에 키워드가 있어야 랜덤 재선택 가능
  if (!visibleSeoKeywords().length) {
    return alert('현재 선택된 키워드 태그에 키워드가 없습니다.');
  }

  setSeoBusy(true);
  seoStopRequested = false;
  hideSeoDoneBanner();
  seoBatchUsedSlugs.clear();
  for (const s of collectUsedSeoSlugs()) seoBatchUsedSlugs.add(s);
  clearAppLogs('seo-gen');
  await window.electronAPI.saveConfig(collectConfig());
  setJobProgress({
    active: true,
    job: 'kkang',
    phase: 'batch',
    current: 0,
    total: deployCount,
    label: `SEO 생성 준비… 0/${deployCount}`,
    percent: 2,
  });

  let okCount = 0;
  let failCount = 0;
  let lastDoneMsg = '';
  let lastOkDomain = '';

  try {
    for (let i = 0; i < deployCount; i++) {
      if (seoStopRequested) {
        seoLog(`⏹ 배치 중단 (${i}/${deployCount})`);
        break;
      }

      seoLog(`═══ 배포 ${i + 1}/${deployCount} ═══`);
      setJobProgress({
        active: true,
        job: 'kkang',
        phase: 'generate',
        current: i + 1,
        total: deployCount,
        label: `SEO 생성 ${i + 1}/${deployCount}`,
        percent: Math.round(((i) / deployCount) * 100),
      });
      // 1개째: 화면에 입력한 업체명·사이트명·키워드 그대로 사용
      // 2개째부터(배치): 키워드·사이트명만 랜덤 재선택 (업체명은 유지)
      if (i > 0) {
        seoRandomSelect({ updateSlug: true, updateBrand: false });
      } else if (!seoSelected.size) {
        // 키워드가 하나도 없을 때만 랜덤 선택 (사이트명·업체명은 건드리지 않음)
        seoRandomSelect({ updateSlug: false, updateBrand: false });
      }
      unlockSeoInputs();
      const typed = sanitizeSeoSlug($('seoSiteSlug')?.value || '');
      const slug = typed ? clampHomepageSlug(typed) : randomSeoSlug(true);
      if ($('seoSiteSlug') && slug) $('seoSiteSlug').value = slug;
      if (!slug) {
        seoLog('✖ 사이트명 생성 실패');
        failCount += 1;
        continue;
      }
      if (!seoSelected.size) {
        seoLog('✖ 키워드 선택 실패');
        failCount += 1;
        continue;
      }

      const netlifyCreds = pickPrimaryNetlifyCreds();
      const job = {
        site_slug: slug,
        brand: ($('seoBrand')?.value || '').trim() || '카드깡전문',
        phone: ($('seoPhone')?.value || '').trim() || '010-6338-7124',
        naver_code: ($('seoNaver')?.value || '').trim(),
        google_code: ($('seoGoogle')?.value || '').trim(),
        topic_count: Math.max(4, Math.min(8, parseInt($('seoTopicCount')?.value || '6', 10) || 6)),
        use_ai: !!$('seoUseAi')?.checked,
        fast_ai: !!$('seoFastAi')?.checked,
        cursor_api_key: ($('cursorApiKey')?.value || config.cursorApiKey || '').trim(),
        netlify_token: netlifyCreds.token,
        netlify_account_id: netlifyCreds.id,
        deploy,
        create_site: !!$('seoCreateSite')?.checked,
        output_dir: ($('seoOutputDir')?.value || '').trim(),
        image_dir: ($('seoImageDir')?.value || config.kkangImageDir || '').trim(),
        kkangBuilderPath: ($('seoBuilderPath')?.value || '').trim(),
        keywords: [...seoSelected],
      };

      try {
        const result = await window.electronAPI.kkangGenerate(job);
        if (seoStopRequested || result?.cancelled) {
          seoLog('⏹ 생성이 중지되었습니다.');
          break;
        }
        if (result?.rateLimited || /API 한도에 걸렸습니다|NETLIFY_RATE_LIMIT/i.test(String(result?.error || result?.deployError || result?.naverAutoError || ''))) {
          seoLog('⏹ Netlify API 한도 — 남은 생성을 멈춥니다.');
          seoStopRequested = true;
          break;
        }
        if (result?.ok) {
          okCount += 1;
          seoBatchUsedSlugs.add(slug);
          lastOkDomain = result.domain || `https://${slug}.netlify.app`;
          seoLog(`✔ 완료 (${okCount}/${deployCount}): ${result.pages || '?'}페이지 · ${result.domain || ''}`);
          const naverSt = String(result.naverAuto?.status || '').toLowerCase();
          const naverDone = ['success', 'already', 'manual'].includes(naverSt)
            && !result.naverAuto?.partial
            && !result.naverAutoError;
          const metaDeployed = !!(result.naverAuto?.metaContent || result.naverAuto?.metaDeployed);
          if (naverDone) {
            const acct = result.naverAuto?.naverAccountId || result.naverAccountId || '';
            seoLog(`✔ 네이버 소유확인 완료${acct ? ` · 계정 ${acct}` : ''}${result.title ? ` · ${result.title}` : ''}`);
          } else if (naverSt === 'captcha' || /캡챠|captcha|보안절차/i.test(String(result.naverAutoError || ''))) {
            seoLog(`⚠ 네이버 소유확인 캡챠 실패${metaDeployed ? ' · 메타는 이미 배포됨' : ''} → 「수동캡챠」로 이어가세요`);
            if (result.naverAutoError) seoLog(`   ${String(result.naverAutoError).slice(0, 160)}`);
          } else if (result.naverAutoError) {
            seoLog(`⚠ 네이버 소유확인 미완료: ${result.naverAutoError}`);
            if (metaDeployed) seoLog('   (메타 태그는 사이트에 배포됨 — 수동캡챠/인증재시도 가능)');
          } else if (metaDeployed) {
            seoLog('⚠ 메타는 배포됐지만 네이버 소유확인이 끝나지 않았습니다 → 「수동캡챠」');
          }
          if ($('seoNaver') && (job.naver_code || naverDone)) $('seoNaver').value = '';
          if (result.results) savedResults = result.results;
          if (result.createdSites) createdSites = result.createdSites;
          else await loadCreatedSites(true);
          renderCreatedSites();
        } else {
          failCount += 1;
          seoLog(`✖ ${result?.error || '생성 실패'}`);
        }
      } catch (e) {
        failCount += 1;
        seoLog(`✖ ${e.message}`);
      }
    }

    if (okCount > 0) {
      lastDoneMsg = deployCount > 1
        ? `배치 완료\n성공 ${okCount}개 · 실패 ${failCount}개\n마지막: ${lastOkDomain}`
        : `완료\n${lastOkDomain}`;
    } else if (!seoStopRequested) {
      lastDoneMsg = failCount ? `생성 실패 (${failCount}건)` : '생성 실패';
    }
  } finally {
    setSeoBusy(false);
    unlockSeoInputs();
    setJobProgress({
      active: false,
      job: 'kkang',
      phase: seoStopRequested ? 'stopped' : 'done',
      label: seoStopRequested ? '배치 정지' : `배치 완료 · 성공 ${okCount}`,
      percent: 100,
      keepVisible: true,
    });
    try { await window.electronAPI.focusMainWindow?.(); } catch { /* ignore */ }
  }

  // alert() 사용 금지 — 네이티브 알림이 포커스를 깨서 업체명/사이트명 입력이 막힘
  unlockSeoInputs();
  if (okCount > 0) {
    // 다음 생성용 미리보기 사이트명만 갱신 (업체명은 사용자가 수정한 값 유지)
    randomSeoSlug(false);
  }
  await restoreSeoFormEditability(okCount > 0 ? 'seoBrand' : 'seoSiteSlug');
  try { await window.electronAPI.saveConfig(collectConfig()); } catch { /* ignore */ }
  if (lastDoneMsg) {
    showSeoDoneBanner(
      `${lastDoneMsg}\n\n업체명·사이트명을 바로 수정한 뒤 다시 생성할 수 있습니다.`,
      { focusId: okCount > 0 ? 'seoBrand' : 'seoSiteSlug' },
    );
  }
}

async function stopSeoGenerate() {
  if (!seoBusy) return;
  seoStopRequested = true;
  seoLog('⏹ 정지 요청…');
  if ($('seoStopBtn')) $('seoStopBtn').disabled = true;
  await window.electronAPI.kkangStop();
}

/* ── Cloudflare Pages ZIP → 네이버 ── */
function cfLog(line) {
  appendAppLog('cf-pages', line);
}

function sanitizeCfSlug(raw) {
  return clampHomepageSlug(String(raw || '').replace(/\.zip$/i, ''));
}

function updateCfPreviewUrl() {
  const manual = sanitizeCfSlug($('cfProjectName')?.value || '');
  const zips = cfZipSources();
  const fromZip = zips[0]
    ? sanitizeCfSlug(String(zips[0].name || zips[0].path || '').replace(/\.zip$/i, ''))
    : '';
  const slug = manual || fromZip || '{zip-name}';
  const el = $('cfPreviewUrl');
  if (el) el.textContent = `https://${slug}.pages.dev`;
}

function randomCfSlug(logIt = true) {
  const name = clampHomepageSlug('landing', { digits: randomSeoDigits(2) });
  if ($('cfProjectName')) $('cfProjectName').value = name;
  updateCfPreviewUrl();
  if (logIt) cfLog(`프로젝트명 랜덤: ${name}`);
}

async function browseCfOutputDir() {
  const dir = await window.electronAPI.selectFolder?.();
  if (dir && $('cfOutputDir')) $('cfOutputDir').value = dir;
}

function cfZipSources() {
  return (cfDeploySources || []).filter((s) => s?.type === 'zip' && s?.path);
}

function updateCfZipUi() {
  const zips = cfZipSources();
  const label = $('cfZipLabel');
  const info = $('cfZipInfo');
  const list = $('cfZipList');
  if (label) {
    label.textContent = zips.length
      ? `ZIP ${zips.length}개 선택됨`
      : 'ZIP 없음';
  }
  if (info) {
    if (!zips.length) {
      info.style.display = 'none';
      info.textContent = '';
    } else {
      const names = zips.slice(0, 6).map((s) => s.name || s.path).join(', ');
      const more = zips.length > 6 ? ` 외 ${zips.length - 6}개` : '';
      info.style.display = 'block';
      info.textContent = `${names}${more}`;
    }
  }
  if (list) {
    list.innerHTML = zips.length
      ? zips.map((s) => `<li>${escapeHtml(s.name || s.path)}</li>`).join('')
      : '<li style="list-style:none;color:var(--text-muted);">선택된 ZIP이 없습니다.</li>';
  }
  const btn = $('cfGenerateBtn');
  if (btn && !cfBusy) {
    btn.textContent = zips.length
      ? `▶ ZIP → Pages 배포 + 네이버 (${zips.length}개)`
      : '▶ ZIP → Pages 배포 + 네이버';
  }
  updateCfPreviewUrl();
}

async function selectCfZips() {
  if (!window.electronAPI?.selectFiles) {
    alert('ZIP 선택 기능을 사용할 수 없습니다. 앱을 최신 버전으로 업데이트하세요.');
    return;
  }
  const paths = await window.electronAPI.selectFiles({
    title: 'Cloudflare Pages에 배포할 ZIP 선택 (여러 개 가능)',
    filters: [
      { name: 'ZIP 파일', extensions: ['zip'] },
      { name: '모든 파일', extensions: ['*'] },
    ],
  });
  if (!paths?.length) return;

  const seen = new Set(cfDeploySources.map((s) => String(s.path || '').toLowerCase()));
  let added = 0;
  const skipped = [];
  for (const filePath of paths) {
    const p = String(filePath || '').trim();
    if (!p || !p.toLowerCase().endsWith('.zip')) continue;
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    const name = p.split(/[\\/]/).pop() || p;
    if (window.electronAPI?.validateZipIndex) {
      try {
        const check = await window.electronAPI.validateZipIndex(p);
        if (!check?.ok) {
          skipped.push(`${name}: ${check?.error || 'index.html 없음'}`);
          continue;
        }
      } catch (e) {
        skipped.push(`${name}: ${e.message || '검사 실패'}`);
        continue;
      }
    }
    seen.add(key);
    cfDeploySources.push({ type: 'zip', path: p, name });
    added += 1;
  }
  if (skipped.length) {
    alert(`index.html이 없는 ZIP ${skipped.length}개 제외:\n\n${skipped.slice(0, 8).join('\n')}${skipped.length > 8 ? `\n…외 ${skipped.length - 8}개` : ''}`);
  }
  if (!added) {
    alert(skipped.length
      ? '추가된 ZIP이 없습니다. (index.html 없는 파일만 선택됨)'
      : '새로 추가할 ZIP이 없습니다. (이미 선택된 파일일 수 있습니다)');
    return;
  }
  updateCfZipUi();
  await window.electronAPI.saveConfig(collectConfig());
  cfLog(`📦 Cloudflare ZIP ${added}개 추가 (총 ${cfZipSources().length}개)`);
}

function clearCfZips() {
  cfDeploySources = [];
  updateCfZipUi();
  window.electronAPI.saveConfig(collectConfig()).catch(() => {});
  cfLog('📦 Cloudflare ZIP 목록 비움');
}

function dropCfZipPath(zipPath) {
  const key = String(zipPath || '').toLowerCase();
  if (!key) return;
  cfDeploySources = cfDeploySources.filter((s) => String(s.path || '').toLowerCase() !== key);
  updateCfZipUi();
}

function setCfBusy(busy) {
  cfBusy = busy;
  if ($('cfGenerateBtn')) $('cfGenerateBtn').disabled = busy;
  if ($('cfStopBtn')) $('cfStopBtn').disabled = !busy;
  if ($('cfSelectZipsBtn')) $('cfSelectZipsBtn').disabled = busy;
  if ($('cfClearZipsBtn')) $('cfClearZipsBtn').disabled = busy;
  if (!busy) updateCfZipUi();
}

/** 배포 1건 완료 후 다음 ZIP까지 랜덤 대기 (초) */
function cfGapConfig() {
  const enabled = !!$('cfGapAfterDone')?.checked;
  let minS = Math.max(1, parseInt($('cfGapMinSec')?.value || '100', 10) || 100);
  let maxS = Math.max(1, parseInt($('cfGapMaxSec')?.value || '300', 10) || 300);
  if (maxS < minS) {
    const t = minS;
    minS = maxS;
    maxS = t;
  }
  return { enabled, minS, maxS };
}

/** 정지 가능하도록 쪼개서 대기. 다음 ZIP이 없으면 스킵 */
async function waitCfGapAfterDeploy({ hasMore = true } = {}) {
  const gap = cfGapConfig();
  if (!gap.enabled || !hasMore) return;
  if (cfStopRequested) return;
  const seconds = gap.minS + Math.random() * (gap.maxS - gap.minS);
  const totalMs = Math.round(seconds * 1000);
  const endAt = Date.now() + totalMs;
  cfLog(`⏳ 다음까지 약 ${Math.round(seconds)}초 대기 (${gap.minS}~${gap.maxS}초 랜덤, 성공·실패 동일)`);
  let lastLogAt = Date.now();
  while (Date.now() < endAt) {
    if (cfStopRequested) {
      cfLog('⏹ 대기 중 정지 요청');
      return;
    }
    if (Date.now() - lastLogAt >= 30_000) {
      lastLogAt = Date.now();
      const leftSec = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      cfLog(`⏳ 대기 남음 약 ${leftSec}초…`);
    }
    await new Promise((r) => setTimeout(r, Math.min(2000, Math.max(0, endAt - Date.now()))));
  }
  cfLog('▶ 대기 종료 — 다음 ZIP 진행');
}

async function startCfGenerate() {
  if (cfBusy) return;
  const zips = cfZipSources();
  if (!zips.length) return alert('배포할 ZIP을 선택하세요.');

  const accountId = ($('cfAccountId')?.value || '').trim();
  const apiToken = ($('cfApiToken')?.value || '').trim();
  if (!accountId || !apiToken) {
    return alert('Cloudflare Account ID와 API Token을 입력하세요.\n토큰 권한: Account · Cloudflare Pages · Edit');
  }

  const registerNaver = $('cfRegisterNaver') ? !!$('cfRegisterNaver').checked : true;
  if (registerNaver) {
    const naverOk = (config.naverAccounts || []).some((a) => a?.id && a?.pw);
    if (!naverOk) return alert('설정 탭에 네이버 계정(아이디/비밀번호)을 등록하세요.');
  }

  const manualProject = sanitizeCfSlug($('cfProjectName')?.value || '');
  const createProject = $('cfCreateProject') ? !!$('cfCreateProject').checked : true;
  const doDeploy = $('cfDeploy') ? !!$('cfDeploy').checked : true;
  if (!doDeploy) return alert('「Pages 배포」를 체크하세요.');

  cfStopRequested = false;
  setCfBusy(true);
  const gap = cfGapConfig();
  cfLog(`☁ Cloudflare Pages ZIP 배치 시작 — ${zips.length}개`
    + (gap.enabled ? ` · 건당 대기 ${gap.minS}~${gap.maxS}초` : ''));

  let okCount = 0;
  let failCount = 0;
  let naverLimitStop = false;

  try {
    await window.electronAPI.saveConfig(collectConfig());

    // 루프 중 목록이 줄어들 수 있으므로 시작 시점 스냅샷 사용
    const queue = [...zips];
    for (let i = 0; i < queue.length; i++) {
      if (cfStopRequested) {
        cfLog('⏹ 정지됨');
        break;
      }
      const zip = queue[i];
      const zipPath = zip.path;
      const zipName = zip.name || zipPath.split(/[\\/]/).pop() || zipPath;
      cfLog(`─── [${i + 1}/${queue.length}] ${zipName} ───`);

      if (window.electronAPI?.validateZipIndex) {
        try {
          const check = await window.electronAPI.validateZipIndex(zipPath);
          if (!check?.ok) {
            cfLog(`✖ ZIP 없음/무효: ${check?.error || 'index.html 없음'}`);
            dropCfZipPath(zipPath);
            failCount += 1;
            await window.electronAPI.saveConfig(collectConfig()).catch(() => {});
            await waitCfGapAfterDeploy({ hasMore: i < queue.length - 1 && !cfStopRequested && !naverLimitStop });
            continue;
          }
        } catch (e) {
          cfLog(`✖ ZIP 검사 실패: ${e.message}`);
          dropCfZipPath(zipPath);
          failCount += 1;
          await waitCfGapAfterDeploy({ hasMore: i < queue.length - 1 && !cfStopRequested && !naverLimitStop });
          continue;
        }
      }

      try {
        const out = await window.electronAPI.cloudflareDeployZip({
          zipPath,
          projectName: manualProject,
          accountId,
          apiToken,
          registerNaver,
          reuseProject: !createProject && !!manualProject,
        });
        if (out?.createdSites) createdSites = out.createdSites;
        if (Array.isArray(out?.deploySources)) {
          cfDeploySources = out.deploySources;
          updateCfZipUi();
        } else {
          dropCfZipPath(zipPath);
          if (out?.movedZip?.to) dropCfZipPath(out.movedZip.to);
        }
        await window.electronAPI.saveConfig(collectConfig()).catch(() => {});

        if (out?.ok) {
          okCount += 1;
          cfLog(`✔ 완료: ${out.siteUrl || out.projectName}`);
          if (out.movedZip?.to) {
            cfLog(`📦 성공 ZIP → 성공\\${String(out.movedZip.to).split(/[/\\]/).pop()}`);
          }
        } else {
          failCount += 1;
          cfLog(`✖ 실패: ${out?.error || '알 수 없음'}`);
          if (out?.zipMissing) dropCfZipPath(zipPath);
          if (/계정을 추가하거나 변경/.test(String(out?.error || ''))) {
            naverLimitStop = true;
            cfLog('⏹ 네이버 계정 한도 — 남은 ZIP은 진행하지 않습니다.');
            break;
          }
        }
      } catch (e) {
        failCount += 1;
        cfLog(`✖ 예외: ${e.message}`);
      }
      renderCreatedSites();

      const hasMore = i < queue.length - 1 && !cfStopRequested && !naverLimitStop;
      await waitCfGapAfterDeploy({ hasMore });
    }

    await loadCreatedSites(true);
    renderCreatedSites();
    cfLog(`☁ 배치 종료 — 성공 ${okCount} / 실패 ${failCount}`);
    if (!cfStopRequested && !naverLimitStop) {
      alert(`Cloudflare Pages ZIP 배포 완료\n성공 ${okCount} · 실패 ${failCount}`);
    }
  } catch (e) {
    cfLog(`✖ ${e.message}`);
    alert(e.message);
  } finally {
    setCfBusy(false);
  }
}

async function stopCfGenerate() {
  if (!cfBusy) return;
  cfStopRequested = true;
  cfLog('⏹ 정지 요청… (현재 ZIP 끝나면 중단)');
}

/* ── Vercel ZIP → 네이버 HTML 파일 ── */
function vcLog(line) {
  appendAppLog('vercel', line);
}

function renderVercelAccount(vercel) {
  const el = $('vcAccountStatus');
  if (!el) return;
  const accounts = Array.isArray(vercel?.accounts) ? vercel.accounts : (config.vercel?.accounts || []);
  const active = accounts.find((a) => a?.userId && a.userId === (vercel?.activeUserId || config.vercel?.activeUserId))
    || accounts.find((a) => !a.full) || accounts[0];
  if (!active) {
    el.textContent = '로그인하면 프로젝트 수를 확인합니다. 100개 또는 오늘 100회면 다음 아이디로 로그인합니다.';
    return;
  }
  const projects = Number(active.projectCount) || 0;
  const day = Number(active.deployCount) || 0;
  const name = active.teamSlug || active.username || active.userId;
  const full = active.full || projects >= 100 || day >= 100;
  el.textContent = full
    ? `${name} · 프로젝트 ${projects}/100 · 오늘 ${day}/100 · 한도 도달. 다음 아이디로 로그인하세요.`
    : `${name} · 프로젝트 ${projects}/100 · 오늘 ${day}/100`;
}

function vcZipSources() {
  return (vcDeploySources || []).filter((s) => s?.type === 'zip' && s?.path);
}

function updateVcZipUi() {
  const zips = vcZipSources();
  const label = $('vcZipLabel');
  const info = $('vcZipInfo');
  const list = $('vcZipList');
  if (label) label.textContent = zips.length ? `ZIP ${zips.length}개 선택됨` : 'ZIP 없음';
  if (info) {
    info.style.display = zips.length ? 'block' : 'none';
    info.textContent = zips.slice(0, 6).map((s) => s.name || s.path).join(', ');
  }
  if (list) {
    list.innerHTML = zips.length
      ? zips.map((s) => `<li>${escapeHtml(s.name || s.path)}</li>`).join('')
      : '<li style="list-style:none;color:var(--text-muted);">선택된 ZIP이 없습니다.</li>';
  }
  const btn = $('vcGenerateBtn');
  if (btn && !vcBusy) {
    btn.textContent = zips.length
      ? `▶ ZIP → Vercel 배포 + 네이버 (${zips.length}개)`
      : '▶ ZIP → Vercel 배포 + 네이버';
  }
  const preview = $('vcPreviewUrl');
  if (preview) {
    const manual = ($('vcProjectName')?.value || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
    const fromZip = zips[0] ? String(zips[0].name || '').replace(/\.zip$/i, '') : '';
    if (manual && !/[가-힣]/.test($('vcProjectName')?.value || '')) {
      preview.textContent = `https://${manual}.vercel.app`;
    } else if (/[가-힣]/.test(fromZip) || /[가-힣]/.test($('vcProjectName')?.value || '')) {
      preview.textContent = '한글 제목은 관련 영문과 숫자로 주소가 만들어집니다. 예: phone-content-fee-cash-4821';
    } else if (fromZip) {
      const slug = fromZip.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'site';
      preview.textContent = `https://${slug}.vercel.app`;
    } else {
      preview.textContent = '한글 ZIP 제목은 관련 영문과 숫자로 주소가 만들어집니다.';
    }
  }
}

async function selectVcZips() {
  const paths = await window.electronAPI.selectFiles({
    title: 'Vercel에 배포할 ZIP 선택 (여러 개 가능)',
    filters: [
      { name: 'ZIP 파일', extensions: ['zip'] },
      { name: '모든 파일', extensions: ['*'] },
    ],
  });
  if (!paths?.length) return;
  const seen = new Set(vcDeploySources.map((s) => String(s.path || '').toLowerCase()));
  let added = 0;
  for (const filePath of paths) {
    const p = String(filePath || '').trim();
    if (!p.toLowerCase().endsWith('.zip')) continue;
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    if (window.electronAPI?.validateZipIndex) {
      const check = await window.electronAPI.validateZipIndex(p);
      if (!check?.ok) {
        vcLog(`제외: ${p.split(/[\\/]/).pop()} — ${check?.error || 'index.html 없음'}`);
        continue;
      }
    }
    seen.add(key);
    vcDeploySources.push({ type: 'zip', path: p, name: p.split(/[\\/]/).pop() || p });
    added += 1;
  }
  updateVcZipUi();
  await window.electronAPI.saveConfig(collectConfig());
  if (added) vcLog(`📦 ZIP ${added}개 추가 (총 ${vcZipSources().length}개)`);
}

function setVcBusy(busy) {
  vcBusy = busy;
  if ($('vcGenerateBtn')) $('vcGenerateBtn').disabled = busy;
  if ($('vcStopBtn')) $('vcStopBtn').disabled = !busy;
  if ($('vcSelectZipsBtn')) $('vcSelectZipsBtn').disabled = busy;
  if ($('vcLoginBtn')) $('vcLoginBtn').disabled = busy;
}

async function startVcLogin() {
  vcLog('Vercel 로그인 시작…');
  const out = await window.electronAPI.vercelLogin();
  if (out?.vercel) {
    config.vercel = out.vercel;
    renderVercelAccount(out.vercel);
  }
  if (!out?.ok) {
    vcLog(`✖ 로그인 실패: ${out?.error || '알 수 없음'}`);
    alert(out?.error || 'Vercel 로그인에 실패했습니다.');
    return;
  }
  const a = out.account;
  vcLog(`✔ ${a?.teamSlug || a?.username} · 프로젝트 ${a?.projectCount}/100 · 오늘 ${a?.deployCount}/100`);
  if (a?.full) alert('이 계정은 한도에 도달했습니다. 다음 아이디로 다시 로그인하세요.');
}

async function startVcGenerate() {
  if (vcBusy) return;
  const zips = vcZipSources();
  if (!zips.length) return alert('배포할 ZIP을 선택하세요.');
  const registerNaver = $('vcRegisterNaver') ? !!$('vcRegisterNaver').checked : true;
  if (registerNaver && !(config.naverAccounts || []).some((a) => a?.id && a?.pw)) {
    return alert('설정 탭에 네이버 계정(아이디/비밀번호)을 등록하세요.');
  }
  vcStopRequested = false;
  setVcBusy(true);
  vcLog(`▲ Vercel ZIP 배치 시작 — ${zips.length}개`);
  let okCount = 0;
  let failCount = 0;
  try {
    await window.electronAPI.saveConfig(collectConfig());
    for (let i = 0; i < zips.length; i++) {
      if (vcStopRequested) {
        vcLog('⏹ 정지됨');
        break;
      }
      const zip = zips[i];
      const zipName = zip.name || zip.path;
      vcLog(`─── [${i + 1}/${zips.length}] ${zipName} ───`);
      const out = await window.electronAPI.vercelDeployZip({
        zipPath: zip.path,
        projectName: ($('vcProjectName')?.value || '').trim(),
        registerNaver,
      });
      if (out?.vercel) {
        config.vercel = out.vercel;
        renderVercelAccount(out.vercel);
      }
      if (Array.isArray(out?.deploySources)) {
        vcDeploySources = out.deploySources;
        updateVcZipUi();
      }
      if (out?.createdSites) createdSites = out.createdSites;
      renderCreatedSites();
      if (out?.ok) {
        okCount += 1;
        vcLog(`✔ 완료: ${out.siteUrl || out.projectName}`);
      } else {
        failCount += 1;
        vcLog(`✖ 실패: ${out?.error || '알 수 없음'}`);
        if (out?.needLogin) {
          vcLog('다음 Vercel 아이디 로그인이 필요합니다.');
          alert(out.error || '다음 Vercel 아이디로 로그인하세요.');
          break;
        }
      }
      await window.electronAPI.saveConfig(collectConfig()).catch(() => {});
    }
    await loadCreatedSites(true);
    renderCreatedSites();
    vcLog(`▲ 배치 종료 — 성공 ${okCount} / 실패 ${failCount}`);
  } catch (e) {
    vcLog(`✖ ${e.message}`);
    alert(e.message);
  } finally {
    setVcBusy(false);
    updateVcZipUi();
  }
}

$('vcLoginBtn')?.addEventListener('click', () => { startVcLogin().catch((e) => alert(e.message)); });
$('vcSelectZipsBtn')?.addEventListener('click', () => { selectVcZips().catch((e) => alert(e.message)); });
$('vcClearZipsBtn')?.addEventListener('click', () => {
  vcDeploySources = [];
  updateVcZipUi();
  window.electronAPI.saveConfig(collectConfig()).catch(() => {});
});
$('vcGenerateBtn')?.addEventListener('click', () => { startVcGenerate().catch((e) => alert(e.message)); });
$('vcStopBtn')?.addEventListener('click', () => {
  vcStopRequested = true;
  vcLog('⏹ 정지 요청… (현재 ZIP 끝나면 중단)');
});
$('vcProjectName')?.addEventListener('input', updateVcZipUi);

/* ── 닷홈 호스팅 회원가입 ── */
function dhLog(line) {
  appendAppLog('dothome', line);
}

function updateDhPreviewUrl() {
  const id = ($('dhHostId')?.value || '').trim() || '(FTP아이디)';
  const el = $('dhPreviewUrl');
  if (el) el.textContent = `https://${id}.dothome.co.kr`;
}

function dhSiteUrlForAccount(a) {
  const ftpId = (a?.ftpId || '').trim();
  if (ftpId) return `https://${ftpId}.dothome.co.kr/`;
  return (a?.url || '').trim();
}

function dhZipSources() {
  return (dhDeploySources || []).filter((s) => s?.type === 'zip' && s?.path);
}

function updateDhZipUi() {
  const zips = dhZipSources();
  const label = $('dhZipLabel');
  const info = $('dhZipInfo');
  if (label) {
    label.textContent = zips.length
      ? `ZIP ${zips.length}개 선택됨`
      : 'ZIP 없음 → AI SEO 생성';
  }
  if (info) {
    if (!zips.length) {
      info.style.display = 'none';
      info.textContent = '';
    } else {
      const names = zips.slice(0, 6).map((s) => s.name || s.path).join(', ');
      const more = zips.length > 6 ? ` 외 ${zips.length - 6}개` : '';
      info.style.display = 'block';
      info.textContent = `${names}${more}`;
    }
  }
  const btn = $('dhFullPipelineBtn');
  if (btn) {
    btn.textContent = zips.length
      ? `▶ 회원가입 → ZIP 배포 (한번에 · ${zips.length}개)`
      : '▶ 회원가입 → 생성 → 배포 (한번에)';
  }
}

async function selectDhZips() {
  if (!window.electronAPI?.selectFiles) {
    alert('ZIP 선택 기능을 사용할 수 없습니다. 앱을 최신 버전으로 업데이트하세요.');
    return;
  }
  const paths = await window.electronAPI.selectFiles({
    title: '닷홈에 배포할 ZIP 선택 (여러 개 가능)',
    filters: [
      { name: 'ZIP 파일', extensions: ['zip'] },
      { name: '모든 파일', extensions: ['*'] },
    ],
  });
  if (!paths?.length) return;

  const seen = new Set(dhDeploySources.map((s) => String(s.path || '').toLowerCase()));
  let added = 0;
  const skipped = [];
  for (const filePath of paths) {
    const p = String(filePath || '').trim();
    if (!p || !p.toLowerCase().endsWith('.zip')) continue;
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    const name = p.split(/[\\/]/).pop() || p;
    if (window.electronAPI?.validateZipIndex) {
      try {
        const check = await window.electronAPI.validateZipIndex(p);
        if (!check?.ok) {
          skipped.push(`${name}: ${check?.error || 'index.html 없음'}`);
          continue;
        }
      } catch (e) {
        skipped.push(`${name}: ${e.message || '검사 실패'}`);
        continue;
      }
    }
    seen.add(key);
    dhDeploySources.push({ type: 'zip', path: p, name });
    added += 1;
  }
  if (skipped.length) {
    alert(`index.html이 없는 ZIP ${skipped.length}개 제외:\n\n${skipped.slice(0, 8).join('\n')}${skipped.length > 8 ? `\n…외 ${skipped.length - 8}개` : ''}`);
  }
  if (!added) {
    alert(skipped.length
      ? '추가된 ZIP이 없습니다. (index.html 없는 파일만 선택됨)'
      : '새로 추가할 ZIP이 없습니다. (이미 선택된 파일일 수 있습니다)');
    return;
  }
  updateDhZipUi();
  await window.electronAPI.saveConfig(collectConfig());
  dhLog(`📦 닷홈 ZIP ${added}개 추가 (총 ${dhZipSources().length}개)`);
}

function clearDhZips() {
  dhDeploySources = [];
  updateDhZipUi();
  window.electronAPI.saveConfig(collectConfig()).catch(() => {});
}

function takeNextDhZip() {
  const zips = dhZipSources();
  if (!zips.length) return null;
  // peek only — 성공/실패(ZIP없음) 시 removeDhZipPath로 제거
  return zips[0];
}

function removeDhZipPath(zipPath) {
  const key = String(zipPath || '').toLowerCase();
  if (!key) return;
  dhDeploySources = dhDeploySources.filter((s) => String(s.path || '').toLowerCase() !== key);
  updateDhZipUi();
}

/** 디스크에 없는 ZIP은 큐에서 빼고 null. 가입 전에 호출해 계정 낭비 방지 */
async function peekValidDhZipOrDrop() {
  while (true) {
    const zip = takeNextDhZip();
    if (!zip?.path) return null;
    let exists = false;
    try {
      const st = await window.electronAPI.getFileStat(zip.path);
      exists = !!(st && st.isFile);
    } catch {
      exists = false;
    }
    if (exists) return zip;
    dhLog(`⚠ ZIP 없음(대기열 제거): ${zip.name || zip.path}`);
    removeDhZipPath(zip.path);
    try {
      const cfg = collectConfig();
      if (Array.isArray(cfg?.dothome?.deploySources)) {
        cfg.dothome.deploySources = cfg.dothome.deploySources.filter(
          (s) => String(s?.path || '').toLowerCase() !== String(zip.path).toLowerCase(),
        );
        await window.electronAPI.saveConfig(cfg);
      }
    } catch { /* ignore */ }
  }
}

function dhSeoInputsOrAlert({ allowZipOnly = false, zipPath = '' } = {}) {
  const zips = dhZipSources();
  const ownZip = String(zipPath || '').trim();
  const useZip = !!ownZip || (allowZipOnly && zips.length > 0);
  const imageDir = ($('dhImageDir')?.value || '').trim();
  const cursorApiKey = ($('cursorApiKey')?.value || config.cursorApiKey || '').trim();
  // AI 모드: ZIP명·이미지 폴더명으로 키워드 대체 (핵심키워드 입력란 제거됨)
  let keyword = '';
  if (useZip && ownZip) {
    keyword = ownZip.split(/[/\\]/).pop().replace(/\.zip$/i, '').replace(/[_-]+/g, ' ').trim();
  } else if (useZip && zips[0]?.name) {
    keyword = String(zips[0].name).replace(/\.zip$/i, '').replace(/[_-]+/g, ' ').trim();
  } else if (imageDir) {
    keyword = String(imageDir).split(/[/\\]/).filter(Boolean).pop() || '';
  }
  if (!keyword) keyword = '닷홈사이트';

  if (!useZip) {
    if (!imageDir) {
      alert('이미지 폴더(PNG/JPG 8장 이상)를 지정하세요.\n(또는 위에서 배포용 ZIP을 선택하세요)');
      return null;
    }
    if (!cursorApiKey) {
      alert('Cursor API Key가 필요합니다.\n설정 탭 → Cursor API Key에 입력하세요.\n(ZIP 배포 모드면 이미지·Cursor 키 없이 진행됩니다)');
      return null;
    }
  }
  return {
    keyword,
    imageDir,
    externalUrl: ($('dhExternalUrl')?.value || '').trim(),
    phoneDisplay: ($('dhPhone')?.value || '010-6338-7124').trim() || '010-6338-7124',
    ftpHost: ($('dhFtpHost')?.value || '').trim(),
    googleVerifyFile: ($('dhGoogleVerifyFile')?.value || '').trim(),
    cursorApiKey,
    useZip,
  };
}

/** 호스팅 1건 완료 후 다음 건까지 랜덤 대기 설정 */
function dhGapConfig() {
  const enabled = !!$('dhGapAfterDone')?.checked;
  let minM = Math.max(1, parseInt($('dhGapMinMin')?.value || '15', 10) || 15);
  let maxM = Math.max(1, parseInt($('dhGapMaxMin')?.value || '20', 10) || 20);
  if (maxM < minM) {
    const t = minM;
    minM = maxM;
    maxM = t;
  }
  return { enabled, minM, maxM };
}

/** 정지 가능하도록 쪼개서 대기. 다음 건이 없으면 스킵 */
async function waitDhGapAfterHostingDone({ hasMore = true } = {}) {
  const gap = dhGapConfig();
  if (!gap.enabled || !hasMore) return;
  if (dhStopRequested) return;
  const minutes = gap.minM + Math.random() * (gap.maxM - gap.minM);
  const totalMs = Math.round(minutes * 60_000);
  const endAt = Date.now() + totalMs;
  dhLog(`⏳ 다음까지 약 ${minutes.toFixed(1)}분 대기 (${gap.minM}~${gap.maxM}분 랜덤, 성공·실패 동일)`);
  let lastLogAt = Date.now();
  while (Date.now() < endAt) {
    if (dhStopRequested) {
      dhLog('⏹ 대기 중 정지 요청');
      return;
    }
    if (Date.now() - lastLogAt >= 60_000) {
      lastLogAt = Date.now();
      const leftSec = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      dhLog(`⏳ 대기 남음 약 ${Math.ceil(leftSec / 60)}분…`);
    }
    await new Promise((r) => setTimeout(r, Math.min(5000, Math.max(0, endAt - Date.now()))));
  }
  dhLog('▶ 대기 종료 — 다음 호스팅 진행');
}

function renderDhAccounts() {
  const list = $('dhAccountsList');
  const hint = $('dhAccountsHint');
  const accounts = Array.isArray(config.dothome?.accounts) ? config.dothome.accounts : [];
  const zipN = dhZipSources().length;
  if (hint) {
    hint.textContent = zipN
      ? `${accounts.length}개 · ZIP ${zipN}개 대기 / 배포`
      : `${accounts.length}개 · 사이트 생성 / 생성 후 배포`;
  }
  if (!list) return;
  if (!accounts.length) {
    list.innerHTML = '<p class="empty-hint">아직 생성된 계정이 없습니다.</p>';
    return;
  }
  list.innerHTML = [...accounts].reverse().map((a) => {
    const siteUrl = dhSiteUrlForAccount(a);
    const canDeploy = !!(a.ftpId && (a.ftpPw || a.pw || a.dbPw));
    const deployed = a.deployedAt
      ? `<div style="font-size:11px;color:#2e7d32;margin-top:4px;">배포됨 ${escapeHtml(a.deployedAt)}</div>`
      : '';
    const generated = a.generatedAt
      ? `<div style="font-size:11px;color:#1565c0;margin-top:4px;">생성됨 ${escapeHtml(a.generatedAt)}</div>`
      : '';
    return `
    <div class="item-card" style="padding:10px 12px;">
      <div style="font-weight:700;">${escapeHtml(a.id || '-')}</div>
      <div style="font-size:12px;color:var(--text-muted);margin-top:4px;">
        ${escapeHtml(a.email || '')}<br>
        ${escapeHtml(a.phone || '')} · ${escapeHtml(a.name || '')}<br>
        FTP: ${escapeHtml(a.ftpId || '-')} · CMS: ${escapeHtml(a.cms || 'none')}<br>
        <a href="${escapeHtml(siteUrl || '#')}" target="_blank" rel="noopener">${escapeHtml(siteUrl || '')}</a>
      </div>
      <div style="font-size:11px;color:var(--text-dim);margin-top:4px;">${escapeHtml(a.createdAt || '')}</div>
      ${generated}${deployed}
      <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px;">
        <button type="button" class="btn btn-ghost btn-sm" data-dh-seo-gen="${escapeHtml(a.ftpId || '')}" ${canDeploy && !dhBusy && !dhZipSources().length ? '' : 'disabled'} title="${dhZipSources().length ? 'ZIP 모드에서는 AI 생성 생략' : 'AI SEO 사이트 생성'}">
          사이트 생성
        </button>
        <button type="button" class="btn btn-success btn-sm" data-dh-deploy="${escapeHtml(a.ftpId || '')}" ${canDeploy && !dhBusy ? '' : 'disabled'}>
          ${dhZipSources().length ? 'ZIP 배포' : '생성 후 배포'}
        </button>
        ${siteUrl ? `<a class="btn btn-ghost btn-sm" href="${escapeHtml(siteUrl)}" target="_blank" rel="noopener">열기</a>` : ''}
      </div>
    </div>`;
  }).join('');
}

async function browseDhImageDir() {
  const dir = await window.electronAPI.selectFolder();
  if (dir && $('dhImageDir')) $('dhImageDir').value = dir;
}

async function browseSeoImageDir() {
  const dir = await window.electronAPI.selectFolder();
  if (dir && $('seoImageDir')) $('seoImageDir').value = dir;
}

async function browseDhGoogleFile() {
  const file = await window.electronAPI.selectFile([
    { name: 'Google 인증 HTML', extensions: ['html', 'htm'] },
    { name: 'All Files', extensions: ['*'] },
  ]);
  if (file && $('dhGoogleVerifyFile')) $('dhGoogleVerifyFile').value = file;
}

function setDhBusy(busy) {
  dhBusy = busy;
  if ($('dhGenerateBtn')) $('dhGenerateBtn').disabled = busy;
  if ($('dhFullPipelineBtn')) $('dhFullPipelineBtn').disabled = busy;
  if ($('dhStopBtn')) $('dhStopBtn').disabled = !busy;
  if ($('dhMailLoginBtn')) $('dhMailLoginBtn').disabled = busy || dhMailLoginBusy;
  if ($('dhMailReloginBtn')) $('dhMailReloginBtn').disabled = busy || dhMailLoginBusy;
  renderDhAccounts();
}

let dhMailSessionState = { status: 'idle', accountId: '', loggedIn: false, error: '' };
let dhMailLoginBusy = false;

function updateDhMailSessionBadge(data) {
  if (data) dhMailSessionState = { ...dhMailSessionState, ...data };
  const badge = $('dhMailSessionBadge');
  const hint = $('dhMailSessionHint');
  if (!badge) return;
  const st = dhMailSessionState.status || 'idle';
  const loggedIn = !!dhMailSessionState.loggedIn;
  const id = dhMailSessionState.accountId || '';

  badge.className = 'status-pill';
  if (st === 'starting' || dhMailLoginBusy) {
    badge.classList.add('indexed-pending');
    badge.textContent = '메일 로그인 중…';
  } else if (loggedIn) {
    badge.classList.add('indexed-yes');
    badge.textContent = `메일 로그인됨 · ${id}`;
  } else if (st === 'error') {
    badge.classList.add('indexed-no');
    badge.textContent = '메일 로그인 실패';
  } else {
    badge.classList.add('indexed-pending');
    badge.textContent = '메일 미로그인';
  }

  if (hint) {
    hint.textContent = loggedIn
      ? `메일 로그인 유지 중 (${id}). 메일 Chrome 창은 닫지 마세요. 인증코드는 이 창에서만 조회합니다.`
      : '「카카오 메일 로그인」 1회 후 사용. mail.kakao.com 창을 유지하면 계속 인증코드를 읽습니다.';
  }
}

function dhMailCredsOrAlert() {
  const emailLocal = ($('dhEmailLocal')?.value || '').trim().replace(/@.*$/, '');
  const mailKakaoId = ($('dhMailKakaoId')?.value || '').trim() || emailLocal;
  const mailKakaoPw = ($('dhMailKakaoPw')?.value || '').trim();
  if (!mailKakaoId || !mailKakaoPw) {
    alert('닷홈 탭에 카카오 메일 아이디·비밀번호를 입력하세요.');
    return null;
  }
  return {
    emailLocal: emailLocal || String(mailKakaoId).replace(/@.*$/, ''),
    mailKakaoId,
    mailKakaoPw,
    // 구버전 IPC 호환
    mailNaverId: mailKakaoId,
    mailNaverPw: mailKakaoPw,
  };
}

async function startDhMailLogin(forceRelogin = false) {
  if (dhBusy || dhMailLoginBusy) return;
  const creds = dhMailCredsOrAlert();
  if (!creds) return;
  await window.electronAPI.saveConfig(collectConfig());
  dhMailLoginBusy = true;
  if ($('dhMailLoginBtn')) $('dhMailLoginBtn').disabled = true;
  if ($('dhMailReloginBtn')) $('dhMailReloginBtn').disabled = true;
  updateDhMailSessionBadge({ status: 'starting' });
  dhLog(forceRelogin ? '📧 카카오 메일 다시 로그인…' : '📧 카카오 메일 로그인…');
  try {
    const res = await window.electronAPI.dothomeMailSessionLogin({
      emailLocal: creds.emailLocal,
      mailKakaoId: creds.mailKakaoId,
      mailKakaoPw: creds.mailKakaoPw,
      mailNaverId: creds.mailKakaoId,
      mailNaverPw: creds.mailKakaoPw,
      forceRelogin: !!forceRelogin,
    });
    updateDhMailSessionBadge(res || {});
    if (res?.ok && res.loggedIn) {
      dhLog(`✔ 카카오 메일 로그인 완료: ${res.accountId || creds.mailKakaoId} (창 유지)`);
    } else {
      dhLog(`✖ 메일 로그인 실패: ${res?.error || 'unknown'}`);
      alert(res?.error || '카카오 메일 로그인 실패');
    }
  } catch (e) {
    dhLog(`✖ ${e.message}`);
    alert(e.message);
  } finally {
    dhMailLoginBusy = false;
    if ($('dhMailLoginBtn')) $('dhMailLoginBtn').disabled = !!dhBusy;
    if ($('dhMailReloginBtn')) $('dhMailReloginBtn').disabled = !!dhBusy;
    updateDhMailSessionBadge();
  }
}

async function closeDhMailSession() {
  if (dhBusy) return alert('가입/배포 진행 중에는 메일 창을 닫을 수 없습니다.');
  if (!confirm('카카오 메일 창을 닫을까요?\n다음에 가입하려면 다시 로그인해야 합니다.')) return;
  try {
    const res = await window.electronAPI.dothomeMailSessionClose();
    updateDhMailSessionBadge(res || { status: 'idle', loggedIn: false, accountId: '' });
    dhLog('카카오 메일 창 닫음');
  } catch (e) {
    alert(e.message);
  }
}

async function ensureDhMailLoggedInOrAlert() {
  if (dhMailSessionState.loggedIn) return true;
  // 연결만 끊긴 경우 — 상태 조회로 쿠키/포트 복구 시도
  try {
    const st = await window.electronAPI.dothomeMailSessionStatus?.();
    if (st) updateDhMailSessionBadge(st);
    if (st?.loggedIn) return true;
  } catch { /* ignore */ }
  alert('먼저 「카카오 메일 로그인」을 완료하세요.\n메일 Chrome 창을 닫지 않으면 한 번 로그인으로 계속 사용됩니다.');
  return false;
}

async function startDhSeoGenerate(ftpId) {
  if (dhBusy) return;
  if (dhZipSources().length) {
    return alert('ZIP이 선택되어 있습니다.\nAI 사이트 생성 대신 「ZIP 배포」를 사용하세요.\n(ZIP을 지우면 AI 생성 모드로 돌아갑니다)');
  }
  const inputs = dhSeoInputsOrAlert({ allowZipOnly: false });
  if (!inputs) return;
  const accounts = Array.isArray(config.dothome?.accounts) ? config.dothome.accounts : [];
  const account = accounts.find((a) => a?.ftpId === ftpId);
  if (!account?.ftpId) return alert('FTP 아이디가 있는 계정이 필요합니다.');

  setDhBusy(true);
  dhLog(`📄 정적 SEO 생성: ${account.ftpId} / ${inputs.keyword}`);
  try {
    await window.electronAPI.saveConfig(collectConfig());
    const out = await window.electronAPI.dothomeSeoGenerate({
      ftpId: account.ftpId,
      ...inputs,
    });
    const fresh = await window.electronAPI.loadConfig();
    if (fresh) config = fresh;
    renderDhAccounts();
    if (out?.ok) {
      dhLog(`✔ 생성 완료: ${out.siteDir || ''}`);
      if (out.createdSites) createdSites = out.createdSites;
      else await loadCreatedSites(true);
      renderCreatedSites();
      alert(`사이트 생성 완료\n${out.siteDir || ''}`);
    } else {
      dhLog(`✖ ${out?.error || '생성 실패'}`);
      alert(out?.error || '생성 실패');
    }
  } catch (e) {
    dhLog(`✖ ${e.message}`);
    alert(e.message);
  } finally {
    setDhBusy(false);
  }
}

async function startDhDeploy(ftpId, generate = true) {
  if (dhBusy) return;
  const zip = await peekValidDhZipOrDrop();
  const inputs = dhSeoInputsOrAlert({ allowZipOnly: !!zip });
  if (!inputs) return;
  const accounts = Array.isArray(config.dothome?.accounts) ? config.dothome.accounts : [];
  const account = accounts.find((a) => a?.ftpId === ftpId);
  if (!account) return alert('계정을 찾을 수 없습니다.');
  if (!account.ftpId) return alert('FTP 아이디가 없습니다. 무료호스팅까지 완료된 계정인지 확인하세요.');

  setDhBusy(true);
  if (zip) {
    dhLog(`🚀 ZIP 배포: ${account.ftpId} ← ${zip.name || zip.path}`);
  } else {
    dhLog(`🚀 정적 사이트 ${generate ? '생성 후 배포' : '배포'}: ${account.ftpId}`);
  }

  try {
    await window.electronAPI.saveConfig(collectConfig());
    const out = await window.electronAPI.dothomeDeploy({
      ftpId: account.ftpId,
      generate: zip ? false : !!generate,
      zipPath: zip?.path || '',
      sourcePath: zip?.path || '',
      siteDir: zip ? '' : (account.siteDir || ''),
      ...inputs,
    });

    const fresh = await window.electronAPI.loadConfig();
    if (fresh) config = fresh;
    if (Array.isArray(out?.deploySources)) {
      dhDeploySources = out.deploySources;
    } else if (zip?.path && (out?.ok || out?.movedZip || out?.ftpOk)) {
      removeDhZipPath(zip.path);
      if (out.movedZip?.from) removeDhZipPath(out.movedZip.from);
      if (out.movedZip?.to) removeDhZipPath(out.movedZip.to);
    }
    updateDhZipUi();
    renderDhAccounts();

    if (out?.ok) {
      dhLog(`✔ 배포 완료: ${out.siteUrl || ''}`);
      if (out.naver?.status) dhLog(`✔ 네이버 등록: ${out.naver.status}`);
      if (out.googleVerifyFile) dhLog(`✔ 구글 인증 파일: ${out.googleVerifyFile}`);
      if (out.movedZip?.to && !out.movedZip.skipped) {
        dhLog(`📦 성공 ZIP → 성공\\${String(out.movedZip.to).split(/[/\\]/).pop()}`);
      }
      if (out.createdSites) createdSites = out.createdSites;
      else await loadCreatedSites(true);
      renderCreatedSites();
      const naverLine = out.naver?.status ? `\n네이버: ${out.naver.status}` : '';
      alert(`배포 완료\n${out.siteUrl || ''}${naverLine}`);
    } else {
      dhLog(`✖ ${out?.error || '배포 실패'}`);
      if (out?.zipMissing || /ZIP 파일이 없습니다/i.test(String(out?.error || ''))) {
        dhLog('🗑 없는 ZIP — 대기열에서 제거');
        if (zip?.path) removeDhZipPath(zip.path);
      }
      if (out?.movedZip?.to && !out.movedZip.skipped) {
        dhLog(`📦 FTP는 성공 — ZIP → 성공\\${String(out.movedZip.to).split(/[/\\]/).pop()}`);
      }
      if (out?.createdSites) {
        createdSites = out.createdSites;
        renderCreatedSites();
      }
      alert(out?.error || '배포 실패');
    }
  } catch (e) {
    dhLog(`✖ ${e.message}`);
    alert(e.message);
  } finally {
    setDhBusy(false);
  }
}

async function startDhGenerate() {
  if (dhBusy) return;
  const creds = dhMailCredsOrAlert();
  if (!creds) return;
  if (!creds.emailLocal) return alert('닷홈 가입용 카카오 이메일을 입력하세요.');
  if (!(await ensureDhMailLoggedInOrAlert())) return;
  if (!($('openaiApiKey')?.value || '').trim()) {
    return alert('설정 탭에 OpenAI API Key를 입력하세요. (보안문자 인식용)');
  }
  const yesKey = ($('yesCaptchaClientKey')?.value || '').trim();
  if (yesKey && /^sk-/i.test(yesKey)) {
    return alert('YesCaptcha Client Key 칸에 OpenAI 키(sk-…)가 들어가 있습니다.\n설정 탭에서 YesCaptcha 클라이언트 키로 바꿔 주세요.');
  }
  if (!yesKey) {
    if (!confirm('YesCaptcha 키가 없습니다. reCAPTCHA는 수동으로 풀어야 합니다. 계속할까요?')) return;
  }

  const count = 1;
  setDhBusy(true);
  dhStopRequested = false;
  if ($('dhLog')) $('dhLog').textContent = '';
  dhLog('🏠 닷홈 회원가입 시작…');
  dhLog(`이메일: ${creds.emailLocal}@kakao.com · 메일계정: ${creds.mailKakaoId}`);

  let okCount = 0;
  try {
    for (let i = 0; i < count; i++) {
      if (dhStopRequested) {
        dhLog(`⏹ 중단 (${i}/${count})`);
        break;
      }
      dhLog(`═══ 가입 ${i + 1}/${count} ═══`);
      await window.electronAPI.saveConfig(collectConfig());
      const out = await window.electronAPI.dothomeSignup({
        emailLocal: creds.emailLocal,
        mailKakaoId: creds.mailKakaoId,
        mailKakaoPw: creds.mailKakaoPw,
        mailNaverId: creds.mailKakaoId,
        mailNaverPw: creds.mailKakaoPw,
        headless: !!$('headlessMode')?.checked,
      });
      const fresh = await window.electronAPI.loadConfig();
      if (fresh) config = fresh;

      if (out?.account) {
        if ($('dhHostId')) $('dhHostId').value = out.account.id || '';
        updateDhPreviewUrl();
        renderDhAccounts();
        dhLog(`계정: ${out.account.id} / FTP ${out.account.ftpId || '-'}`);
        dhLog(`URL: ${out.account.url || ''}`);
        if (out.createdSites) createdSites = out.createdSites;
        else await loadCreatedSites(true);
        renderCreatedSites();
      }

      if (out?.ok) {
        okCount += 1;
        dhLog(`✔ 가입 ${i + 1} 완료`);
        const hasMore = i + 1 < count && !dhStopRequested;
        await waitDhGapAfterHostingDone({ hasMore });
      } else {
        dhLog(`✖ ${out?.error || '가입 실패'}`);
        if (count === 1) alert(out?.error || '가입 실패');
      }
    }
    if (count > 1) alert(`회원가입 배치\n성공 ${okCount}/${count}`);
  } catch (e) {
    dhLog(`✖ ${e.message}`);
    alert(e.message);
  } finally {
    setDhBusy(false);
  }
}

/** 회원가입 → (ZIP 또는 AI SEO) → FTP·네이버 배포 연속 */
async function startDhFullPipeline() {
  if (dhBusy) return;
  const creds = dhMailCredsOrAlert();
  if (!creds) return;
  if (!creds.emailLocal) return alert('닷홈 가입용 카카오 이메일을 입력하세요.');
  if (!(await ensureDhMailLoggedInOrAlert())) return;
  const zipMode = dhZipSources().length > 0;
  const inputs = dhSeoInputsOrAlert({ allowZipOnly: zipMode });
  if (!inputs) return;
  if (!($('openaiApiKey')?.value || '').trim()) {
    return alert('설정 탭에 OpenAI API Key를 입력하세요.');
  }
  if (!(config.naverAccounts || []).some((a) => a?.id && a?.pw)) {
    return alert('설정 탭에 네이버 계정을 등록하세요. (서치어드바이저 등록용)');
  }

  const zipCount = dhZipSources().length;
  const count = zipCount > 0 ? Math.min(30, zipCount) : 1;
  setDhBusy(true);
  dhStopRequested = false;
  if ($('dhLog')) $('dhLog').textContent = '';
  dhLog(zipCount
    ? `🚀 가입→ZIP 배포 시작 (${count}개 ZIP)`
    : '🚀 가입→AI생성→배포 시작');
  dhLog(`이메일: ${creds.emailLocal}@kakao.com · 메일계정: ${creds.mailKakaoId}`);

  let okCount = 0;
  let mailFailStreak = 0;
  let captchaPreserveStreak = 0;
  let naverLimitStop = false;
  let dnsAbandonLeft = Math.max(count * 2, 3);
  try {
    for (let i = 0; i < count; i++) {
      if (dhStopRequested) {
        dhLog(`⏹ 중단 (${i}/${count})`);
        break;
      }
      const zip = zipMode ? await peekValidDhZipOrDrop() : null;
      if (zipMode && !zip) {
        dhLog('⏹ 남은 ZIP이 없습니다. (없거나 경로 무효)');
        break;
      }
      dhLog(`═══ 풀파이프라인 ${i + 1}/${count}${zip ? ` · ${zip.name}` : ''} ═══`);
      if (zip?.path) dhLog(`ZIP 경로 확인 OK: ${zip.path}`);
      await window.electronAPI.saveConfig(collectConfig());

      let signup = await window.electronAPI.dothomeSignup({
        emailLocal: creds.emailLocal,
        mailKakaoId: creds.mailKakaoId,
        mailKakaoPw: creds.mailKakaoPw,
        mailNaverId: creds.mailKakaoId,
        mailNaverPw: creds.mailKakaoPw,
        headless: !!$('headlessMode')?.checked,
      });

      // 메일 세션 실패 시 1회 재로그인 후 같은 ZIP으로 재시도
      if (!signup?.ok && isDhMailSessionError(signup?.error)) {
        dhLog('⚠ 메일 세션 오류 — 재로그인 후 같은 ZIP 재시도…');
        try {
          const relog = await window.electronAPI.dothomeMailSessionRelogin?.({
            emailLocal: creds.emailLocal,
            mailKakaoId: creds.mailKakaoId,
            mailKakaoPw: creds.mailKakaoPw,
            mailNaverId: creds.mailKakaoId,
            mailNaverPw: creds.mailKakaoPw,
            waitMs: 1500,
          });
          updateDhMailSessionBadge(relog || {});
        } catch { /* ignore */ }
        signup = await window.electronAPI.dothomeSignup({
          emailLocal: creds.emailLocal,
          mailKakaoId: creds.mailKakaoId,
          mailKakaoPw: creds.mailKakaoPw,
          mailNaverId: creds.mailKakaoId,
          mailNaverPw: creds.mailKakaoPw,
          headless: !!$('headlessMode')?.checked,
        });
      }

      let fresh = await window.electronAPI.loadConfig();
      if (fresh) config = fresh;
      renderDhAccounts();

      const ftpId = signup?.account?.ftpId;
      if (!signup?.ok || !ftpId) {
        dhLog(`✖ 가입 실패: ${signup?.error || 'FTP 없음'}`);
        if (isDhSignupCaptchaPreserve(signup)) {
          captchaPreserveStreak += 1;
          dhLog('↩ 가입 전 보안문자 실패 — ZIP과 생성 횟수는 차감하지 않습니다. 생성 사이트에도 남기지 않습니다.');
          if (captchaPreserveStreak >= 2) {
            dhLog('⏹ 가입 보안문자가 계속 실패해 배치를 멈춥니다. ZIP은 대기열에 그대로 있습니다.');
            break;
          }
          i -= 1;
          await waitDhGapAfterHostingDone({ hasMore: !dhStopRequested });
          continue;
        }
        captchaPreserveStreak = 0;
        if (isDhOpenAiCreditsError(signup?.error)) {
          dhLog('⏹ OpenAI 크레딧 소진 — 배치 중단. platform.openai.com 에서 충전하거나 설정 탭 YesCaptcha 키를 확인하세요.');
          break;
        }
        if (isDhMailSessionError(signup?.error)) {
          mailFailStreak += 1;
          if (mailFailStreak >= 2) {
            dhLog('⏹ 메일 세션 오류가 연속 2회 — 배치 중단. 「카카오 메일 다시 로그인」 후 재실행하세요.');
            break;
          }
        } else {
          mailFailStreak = 0;
        }
        await waitDhGapAfterHostingDone({ hasMore: (i + 1 < count) && !dhStopRequested });
        continue;
      }
      mailFailStreak = 0;
      captchaPreserveStreak = 0;
      dhLog(`✔ 가입 완료 · FTP ${ftpId}`);
      if ($('dhHostId')) $('dhHostId').value = signup.account.id || '';

      const out = await window.electronAPI.dothomeDeploy({
        ftpId,
        generate: !zip,
        zipPath: zip?.path || '',
        sourcePath: zip?.path || '',
        ...inputs,
      });
      fresh = await window.electronAPI.loadConfig();
      if (fresh) config = fresh;
      if (Array.isArray(out?.deploySources)) {
        dhDeploySources = out.deploySources;
      } else if (zip?.path && (out?.ok || out?.movedZip || out?.ftpOk)) {
        removeDhZipPath(zip.path);
        if (out.movedZip?.from) removeDhZipPath(out.movedZip.from);
        if (out.movedZip?.to) removeDhZipPath(out.movedZip.to);
      }
      updateDhZipUi();
      renderDhAccounts();
      if (out?.createdSites) createdSites = out.createdSites;
      else await loadCreatedSites(true);
      renderCreatedSites();

      if (out?.ok) {
        okCount += 1;
        dhLog(`✔ 배포 완료: ${out.siteUrl || ftpId}`);
        if (out.movedZip?.to && !out.movedZip.skipped) {
          dhLog(`📦 성공 ZIP → 성공\\${String(out.movedZip.to).split(/[/\\]/).pop()}`);
        }
        const hasMore = zipMode
          ? dhZipSources().length > 0
          : (i + 1 < count);
        await waitDhGapAfterHostingDone({ hasMore: hasMore && !dhStopRequested });
      } else if (out?.dnsMissing === true) {
        dhLog(`🛑 호스팅 미개통(DNS·FTP 모두 실패) — ${ftpId} 계정 폐기, 같은 ZIP으로 재가입`);
        try {
          const disc = await window.electronAPI.dothomeDiscardAccount({
            ftpId: out.ftpId || ftpId,
            url: `http://${ftpId}.dothome.co.kr/`,
          });
          if (disc?.createdSites) createdSites = disc.createdSites;
          if (disc?.dothomeAccounts && config.dothome) {
            config.dothome.accounts = disc.dothomeAccounts;
          }
          renderDhAccounts();
          renderCreatedSites();
        } catch { /* ignore */ }
        if (dnsAbandonLeft > 0) {
          dnsAbandonLeft -= 1;
          i -= 1; // 같은 슬롯·같은 ZIP으로 재시도 (ZIP은 성공 시에만 제거됨)
          dhLog(`↻ 재가입 재시도 남음 ${dnsAbandonLeft}`);
          await waitDhGapAfterHostingDone({ hasMore: !dhStopRequested });
        } else {
          dhLog('⏹ DNS 미개통 재시도 한도 초과 — 배치 중단');
          break;
        }
      } else {
        dhLog(`✖ 배포 실패: ${out?.error || ''}`);
        if (/계정을 추가하거나 변경/.test(String(out?.error || ''))) {
          naverLimitStop = true;
          dhLog('⏹ 네이버 계정 한도 — 남은 ZIP은 진행하지 않습니다.');
          break;
        }
        if (out?.zipMissing || /ZIP 파일이 없습니다/i.test(String(out?.error || ''))) {
          dhLog('🗑 없는 ZIP — 대기열에서 제거 (같은 파일로 재가입하지 않음)');
          if (zip?.path) removeDhZipPath(zip.path);
        }
        if (out?.movedZip?.to && !out.movedZip.skipped) {
          dhLog(`📦 FTP는 성공 — ZIP → 성공\\${String(out.movedZip.to).split(/[/\\]/).pop()}`);
        }
        const hasMoreFail = zipMode
          ? dhZipSources().length > 0
          : (i + 1 < count);
        await waitDhGapAfterHostingDone({ hasMore: hasMoreFail && !dhStopRequested && !naverLimitStop });
      }
    }
    if (!naverLimitStop) alert(`풀파이프라인 완료\n성공 ${okCount}/${count}`);
  } catch (e) {
    dhLog(`✖ ${e.message}`);
    alert(e.message);
  } finally {
    setDhBusy(false);
  }
}

async function stopDhGenerate() {
  if (!dhBusy) return;
  dhStopRequested = true;
  dhLog('⏹ 정지 요청…');
  await window.electronAPI.dothomeSignupStop();
}

function isDhSignupCaptchaPreserve(signup) {
  if (signup?.ok || signup?.account?.id) return false;
  const stage = String(signup?.stage || '');
  if (stage === 'signup_auth_expired' || stage === 'signup_captcha') return true;
  return /가입 보안문자|가입 폼 세션/.test(String(signup?.error || ''));
}

function isDhMailSessionError(err) {
  const m = String(err || '');
  return /메일\s*세션|메일\s*로그인|IP보안|IP\s*보안|카카오\s*메일|네이버 메일 로그인/i.test(m);
}

function isDhOpenAiCreditsError(err) {
  const m = String(err || '');
  return /no credits remaining|OpenAI API 크레딧|insufficient[_ ]quota|exceeded.*quota|credit balance|platform\.openai\.com.*billing/i.test(m);
}

window.electronAPI.onLogLine(logLine);
window.electronAPI.onTokenGenLog(tokenGenLog);
window.electronAPI.onCrawlUrlLog(crawlLog);
window.electronAPI.onNaverCollectProgress(onNaverCollectProgress);
window.electronAPI.onKkangLog(seoLog);
window.electronAPI.onJobProgress?.((data) => setJobProgress(data || {}));
window.electronAPI.onResultsUpdated?.((list) => {
  if (!Array.isArray(list)) return;
  savedResults = list;
  renderResultsTable(savedResults);
});
window.electronAPI.onSitesUpdated?.((data) => {
  if (Array.isArray(data?.createdSites)) {
    createdSites = data.createdSites;
  } else if (data?.site) {
    const id = data.site.id || data.site.url;
    const idx = (createdSites || []).findIndex((s) => (s.id || s.url) === id);
    if (idx >= 0) createdSites[idx] = { ...createdSites[idx], ...data.site };
    else createdSites = [data.site, ...(createdSites || [])];
  }
  renderCreatedSites();
});
window.electronAPI.onNetlifyCreditsUpdate((data) => {
  renderNetlifyCreditBadge(data || {});
  if (data?.ok && data.credits != null) {
    config.netlifyCreditsTeam = data.teamSlug || config.netlifyCreditsTeam || '';
    config.netlifyCreditsLast = {
      credits: data.credits,
      creditsText: data.creditsText,
      teamSlug: data.teamSlug,
      at: data.at,
    };
  }
});
window.electronAPI.onNaverSessionUpdate?.((data) => {
  updateNaverSessionBadge(data || {});
  // 배지 사이트 수 → 현재 로그인 계정 행에도 반영
  const id = String(data?.accountId || '').trim();
  const n = data?.siteCount;
  if (id && Array.isArray(config.naverAccounts)) {
    const acc = config.naverAccounts.find((a) => String(a?.id || '').trim().toLowerCase() === id.toLowerCase());
    if (acc && n != null && acc.siteCount !== n) {
      acc.siteCount = Number(n);
      acc.siteCountAt = new Date().toISOString();
      renderNaverAccounts();
    }
    if (acc && data?.status === 'ready') applyActiveAccountMemo(acc);
  }
});
window.electronAPI.onNaverAccountsUpdated?.((data) => {
  if (!Array.isArray(data?.naverAccounts)) return;
  const expandedMap = new Map(
    (config.naverAccounts || []).map((a, i) => [String(a?.id || '').trim() || `#${i}`, a.expanded]),
  );
  config.naverAccounts = data.naverAccounts.map((a, i) => ({
    ...a,
    expanded: expandedMap.has(String(a?.id || '').trim())
      ? expandedMap.get(String(a.id).trim())
      : false,
  }));
  renderNaverAccounts();
  if (data.sheetSync) {
    const skipped = Number(data.skipped) || 0;
    logLine(`[네이버] 시트에서 ${data.count || (data.naverAccounts || []).length}개 계정 인식 · H열 ${data.programId || ''}${skipped ? ` · I열 제외 ${skipped}개` : ''}`);
    const loggedId = String(naverSessionState?.accountId || '').trim().toLowerCase();
    if (loggedId && naverSessionState?.status === 'ready') {
      const acc = (config.naverAccounts || []).find((a) => String(a?.id || '').trim().toLowerCase() === loggedId);
      if (acc) applyActiveAccountMemo(acc);
    }
  } else if (data.removedAccountId) {
    logLine(`[네이버] 대량생성 ID 목록에서 삭제: ${data.removedAccountId}`);
  } else if (data.accountId != null && data.siteCount != null) {
    logLine(`[네이버] ${data.accountId} 등록 수 기록: ${data.siteCount}개`);
  }
});
window.electronAPI.naverSessionStatus?.().then((s) => {
  if (s) updateNaverSessionBadge(s);
}).catch(() => {});
window.electronAPI.getAppVersion?.().then((v) => {
  const el = $('appVersionTag');
  if (el && v) el.textContent = `v${v}`;
}).catch(() => {});
window.electronAPI.onDothomeLog(dhLog);
window.electronAPI.onCloudflareLog?.(cfLog);
window.electronAPI.onVercelLog?.(vcLog);
window.electronAPI.onDothomeMailSessionUpdate?.((data) => {
  updateDhMailSessionBadge(data || {});
});
window.electronAPI.dothomeMailSessionStatus?.().then((s) => {
  if (s) updateDhMailSessionBadge(s);
}).catch(() => {});
window.electronAPI.onTokenGenProgress((data) => {
  if (data.status === 'processing') {
    activeGenAccountIdx = data.index;
    tokenGenWaitingLogin = false;
    renderNetlifyGenAccounts();
    return;
  }
  if (data.status === 'waiting_login') {
    activeGenAccountIdx = data.index;
    tokenGenWaitingLogin = true;
    renderNetlifyGenAccounts();
    return;
  }
  if (data.status === 'token_created' && data.token) {
    upsertGeneratedToken({
      token: data.token,
      naverId: data.naverId || data.label || '',
      id: data.naverId || data.label || '',
    });
    return;
  }
  if (data.status === 'done') {
    tokenGenWaitingLogin = false;
    activeGenAccountIdx = -1;
    renderNetlifyGenAccounts();
  }
});
setupEvents();
load();

document.addEventListener('click', (e) => {
  const btn = e.target.closest?.('[data-topup-url]');
  if (!btn) return;
  const url = String(btn.getAttribute('data-topup-url') || '').trim();
  if (!url) return;
  e.preventDefault();
  if (window.electronAPI?.openExternal) {
    window.electronAPI.openExternal(url).catch(() => {
      window.open(url, '_blank', 'noopener,noreferrer');
    });
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
});
