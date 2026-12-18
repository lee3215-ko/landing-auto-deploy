/** 서치어드바이저 보드: 소유확인 진행 링크 유무 분기 + HTML태그 소유확인(캡챠) */
import {
  solveCaptcha,
  refreshCaptchaImage,
  detectCaptcha,
  isPlausibleCaptchaCode,
  captchaImageStillFresh,
} from './captcha-solver.js';
import { log as sharedLog } from './logger.js';
import { attachSafeDialogHandler } from './dialog-guard.js';

const BOARD = 'https://searchadvisor.naver.com/console/board';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function relay(sendLog, msg) {
  // setLogger≡sendLog 이면 이중 로그 — 한 경로만
  if (typeof sendLog === 'function') sendLog(msg);
  else sharedLog(`[NAVER-OWN] ${msg}`);
}

export function normalizeAdvisorSiteUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    if (!/^https?:$/i.test(u.protocol)) return String(raw || '').trim();
    u.hash = '';
    let href = u.href;
    if (href.endsWith('/') && u.pathname !== '/') href = href.slice(0, -1);
    return href;
  } catch {
    return String(raw || '').trim();
  }
}

export function toBoardHostUrl(siteUrl) {
  try {
    const u = new URL(String(siteUrl || '').trim());
    return `${u.protocol}//${u.host}`;
  } catch {
    return String(siteUrl || '').trim().replace(/\/+$/, '');
  }
}

function buildVerifyUrl(siteUrl) {
  return `https://searchadvisor.naver.com/console/verify?site=${encodeURIComponent(siteUrl)}`;
}

function buildSummaryUrl(siteUrl) {
  return `https://searchadvisor.naver.com/console/site/summary?site=${encodeURIComponent(siteUrl)}`;
}

async function hasVerifyPageUi(page) {
  return page.evaluate(() => {
    const url = location.href || '';
    if (/\/console\/board/i.test(url) && !/verify/i.test(url)) {
      const body = document.body?.innerText || '';
      if (/사이트\s*목록|최대\s*100개\s*사이트/i.test(body)
        && !document.querySelector('input[type="radio"][value="meta"]')) {
        return false;
      }
    }
    if (document.querySelector('input[type="radio"][value="meta"]')) return true;
    for (const lbl of document.querySelectorAll('label')) {
      if (/HTML\s*태그/i.test(lbl.textContent || '')) return true;
    }
    const text = document.body?.innerText || '';
    if (/naver-site-verification/i.test(text)) return true;
    if (/HTML\s*태그/.test(text) && /소유\s*확인/.test(text) && !/사이트\s*목록/.test(text)) return true;
    return false;
  }).catch(() => false);
}

/** 사이트 목록「검색」입력란 마킹 */
async function waitForBoardSearchInput(page, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (/nid\.naver\.com/i.test(page.url())) {
      await sleep(1500);
      continue;
    }
    const marked = await page.evaluate(() => {
      document.querySelectorAll('[data-nrc-board-search]').forEach((el) => {
        el.removeAttribute('data-nrc-board-search');
      });

      const isRegisterField = (el) => {
        const id = el.id || '';
        const label = id ? document.querySelector(`label[for="${id}"]`) : null;
        const labelText = (label?.textContent || '').replace(/\s+/g, ' ').trim();
        const ph = (el.placeholder || '').trim();
        const meta = `${labelText} ${ph} ${el.className || ''}`;
        if (/이곳에\s*URL|example\.com|URL을\s*입력/i.test(meta)) return true;
        if (/등록/.test(meta) && /URL|http/i.test(meta)) return true;
        return false;
      };

      const isSearchField = (el) => {
        if (isRegisterField(el)) return false;
        const id = el.id || '';
        const label = id ? document.querySelector(`label[for="${id}"]`) : null;
        const labelText = (label?.textContent || '').replace(/\s+/g, ' ').trim();
        const ph = (el.placeholder || '').trim();
        if (labelText === '검색' || /^검색$/.test(labelText)) return true;
        if (ph === '검색') return true;
        let p = el.parentElement;
        for (let i = 0; i < 10 && p; i++, p = p.parentElement) {
          const t = (p.innerText || '').slice(0, 80);
          if (/사이트\s*목록/.test(t) && /검색/.test(labelText || ph || t)) {
            if (/삭제/.test(t)) return true;
          }
        }
        return false;
      };

      const inputs = Array.from(document.querySelectorAll(
        'input[type="text"], input[type="search"], input:not([type])',
      ));
      let best = null;
      let bestScore = -1;
      for (const el of inputs) {
        const r = el.getBoundingClientRect();
        if (r.width < 40 || r.height < 10) continue;
        if (el.disabled || el.readOnly) continue;
        if (isRegisterField(el)) continue;
        if (!isSearchField(el)) continue;
        let score = r.width + (r.top > 200 ? 500 : 0);
        const id = el.id || '';
        const label = id ? document.querySelector(`label[for="${id}"]`) : null;
        const labelText = (label?.textContent || '').trim();
        if (labelText === '검색') score += 2000;
        if (score > bestScore) {
          bestScore = score;
          best = el;
        }
      }
      if (!best) return false;
      best.setAttribute('data-nrc-board-search', '1');
      return true;
    }).catch(() => false);
    if (marked) return true;
    await sleep(250);
  }
  return false;
}

async function typeBoardSearch(page, url) {
  const value = toBoardHostUrl(url);
  const typed = await page.evaluate((v) => {
    const el = document.querySelector('[data-nrc-board-search="1"]');
    if (!el) return false;
    el.focus();
    el.click();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (setter) setter.call(el, v);
    else el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }, value);
  if (!typed) {
    const input = await page.$('[data-nrc-board-search="1"]');
    if (input) {
      await input.click({ clickCount: 3 });
      await page.keyboard.down('Control');
      await page.keyboard.press('KeyA');
      await page.keyboard.up('Control');
      await page.keyboard.press('Backspace');
      await input.type(value, { delay: 12 });
    }
  }
}

async function hasOwnershipProgressLink(page) {
  return page.evaluate(() => {
    for (const el of document.querySelectorAll('a.api_link, a, button, span')) {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!/소유\s*확인\s*진행/.test(t)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
      if (el.getAttribute('aria-disabled') === 'true' || el.disabled) continue;
      if (el.classList.contains('v-btn--disabled') || el.classList.contains('disabled')) continue;
      return true;
    }
    return false;
  }).catch(() => false);
}

async function clickOwnershipProgressLink(page) {
  return page.evaluate(() => {
    for (const el of document.querySelectorAll('a.api_link, a, button, span')) {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (/소유\s*확인\s*진행/.test(t)) {
        el.scrollIntoView({ block: 'center' });
        el.click();
        return t.substring(0, 40);
      }
    }
    return '';
  }).catch(() => '');
}

async function openSiteManagement(page, siteUrl, { preferClick = false, sendLog = null } = {}) {
  const normalized = normalizeAdvisorSiteUrl(siteUrl);
  const host = (() => {
    try { return new URL(normalized).host; } catch { return normalized; }
  })();

  if (preferClick) {
    const clicked = await page.evaluate((h) => {
      const links = Array.from(document.querySelectorAll('a[href], td a, .v-data-table a'));
      for (const a of links) {
        const href = a.getAttribute('href') || '';
        const t = (a.textContent || '').trim();
        if (t.includes(h) || href.includes(h) || href.includes(encodeURIComponent(h))) {
          if (/소유\s*확인/.test(t)) continue;
          a.click();
          return t.substring(0, 60) || href.substring(0, 60);
        }
      }
      return '';
    }, host).catch(() => '');
    if (clicked) {
      relay(sendLog, `사이트 관리 링크 클릭: ${clicked}`);
      await sleep(2000);
      const url = page.url() || '';
      if (/\/console\/site\//i.test(url) || !/verify/i.test(url)) return true;
    }
  }

  const summary = buildSummaryUrl(normalized);
  relay(sendLog, `사이트 관리 이동: ${summary}`);
  try {
    const { ensureAdvisorPage } = await import('./naver-register.js');
    await ensureAdvisorPage(page, summary, { settleMs: 1500, label: '사이트 요약' });
    return true;
  } catch (e) {
    relay(sendLog, `⚠ 사이트 관리 이동 실패: ${e.message}`);
    return false;
  }
}

async function selectVerifyMethod(page, sendLog, kind) {
  const wantFile = kind === 'file';
  const label = wantFile ? 'HTML 파일' : 'HTML 태그';
  const radioValue = wantFile ? 'file' : 'meta';
  const hit = await page.evaluate((labelText, radioVal) => {
    const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
    let titleEl = null;
    for (const el of document.querySelectorAll('.title.black--text, .title, div.title, label, span, div')) {
      const t = norm(el.textContent);
      if (t === labelText) { titleEl = el; break; }
    }
    const radio = document.querySelector(`input[type="radio"][value="${radioVal}"]`)
      || document.querySelector(`input[type="radio"][value="${radioVal === 'file' ? 'html' : radioVal}"]`);
    if (radio) {
      radio.click();
      radio.checked = true;
      radio.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const target = titleEl
      ? (titleEl.closest('label, .v-radio, .v-card, [role="radio"], .v-list-item') || titleEl)
      : radio;
    if (!target) return null;
    target.scrollIntoView({ block: 'center' });
    const r = target.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return null;
    try { target.click(); } catch { /* ignore */ }
    return {
      how: titleEl ? 'title' : `radio[value=${radioVal}]`,
      x: r.left + r.width / 2,
      y: r.top + r.height / 2,
    };
  }, label, radioValue).catch(() => null);

  if (hit) {
    try { await page.mouse.click(hit.x, hit.y, { delay: 40 }); } catch { /* ignore */ }
    relay(sendLog, `${label} 선택: ${hit.how}`);
    return true;
  }
  relay(sendLog, `⚠ ${label} 미감지`);
  return false;
}

async function selectHtmlMetaMethod(page, sendLog) {
  const ok = await selectVerifyMethod(page, sendLog, 'meta');
  await sleep(1500);
  for (let i = 0; i < 8; i++) {
    const ready = await page.evaluate(() => {
      const t = document.body?.innerText || '';
      return /naver-site-verification/i.test(t)
        || !!document.querySelector('meta[name="naver-site-verification"]')
        || Array.from(document.querySelectorAll('code, pre, textarea')).some((el) =>
          /naver-site-verification|content=/i.test(el.textContent || el.value || ''));
    }).catch(() => false);
    if (ready) break;
    await sleep(700);
  }
  return ok;
}

async function selectHtmlFileMethod(page, sendLog) {
  const ok = await selectVerifyMethod(page, sendLog, 'file');
  await sleep(1200);
  return ok;
}

async function clickOwnershipConfirmButton(page) {
  return page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll(
      'button, a, div[role="button"], .v-btn',
    ));
    const scored = [];
    for (const el of buttons) {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!/^소유\s*확인$/.test(t) && t !== '소유확인') continue;
      if (/진행|취소/.test(t)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 20 || r.height < 10) continue;
      scored.push({ el, t, y: r.top });
    }
    scored.sort((a, b) => b.y - a.y);
    if (!scored.length) return '';
    scored[0].el.scrollIntoView({ block: 'center' });
    scored[0].el.click();
    return scored[0].t;
  }).catch(() => '');
}

/**
 * HTML 태그 선택 → 소유확인 클릭 → 캡챠 OCR 해결
 */
export async function completeHtmlTagOwnership(page, {
  openaiApiKey = '',
  yesCaptchaClientKey = '',
  outputFolder = './output',
  sendLog = null,
  method = 'meta',
} = {}) {
  const dlg = attachSafeDialogHandler(page, {
    log: (m) => relay(sendLog, m),
  });

  try {
    if (method === 'file') await selectHtmlFileMethod(page, sendLog);
    else await selectHtmlMetaMethod(page, sendLog);
    await sleep(600);

    if (dlg) {
      dlg.ownershipDone = false;
      dlg.lastMsg = '';
    }
    const acceptedAtClick = dlg?.accepted || 0;
    const clicked = await clickOwnershipConfirmButton(page);
    if (clicked) relay(sendLog, `소유확인 버튼 클릭: ${clicked}`);
    else {
      relay(sendLog, '⚠ 소유확인 버튼 없음');
      return { ok: false, reason: 'no_confirm_button' };
    }
    await sleep(2000);

    const freshPopup = () => (dlg?.accepted || 0) > acceptedAtClick;
    const freshMsg = () => (freshPopup() ? (dlg?.lastMsg || '') : '');
    const alreadyOwned = () => freshPopup() && (
      !!dlg?.ownershipDone
      || /완료되었습니다|소유\s*확인이\s*완료|사이트\s*소유\s*확인이\s*완료/i.test(freshMsg())
    );

    let captchaSuccess = false;
    const markOk = (why) => {
      captchaSuccess = true;
      relay(sendLog, `✅ 소유확인 성공! (${why})`);
    };

    const maxAttempts = 6;
    for (let captchaAttempts = 0; captchaAttempts < maxAttempts; captchaAttempts++) {
      if (alreadyOwned()) {
        markOk('팝업');
        break;
      }
      try {
        const u = page.url();
        if (/\/console\/site\/(summary|request|option)/i.test(u)) {
          markOk(`페이지 이동: ${u}`);
          break;
        }
      } catch { /* ignore */ }

      const hasCaptcha = await detectCaptcha(page);
      if (!hasCaptcha) {
        await sleep(1500);
        if (alreadyOwned() || /\/console\/site\//i.test(page.url())) {
          markOk('캡챠 없음');
        } else {
          relay(sendLog, '캡챠 없음 — 소유확인 결과 대기');
          await sleep(2500);
          if (alreadyOwned() || /\/console\/site\//i.test(page.url())) markOk('재확인');
          else relay(sendLog, '캡챠와 완료 팝업이 없습니다 — 소유확인 미완료');
        }
        break;
      }

      const attemptLevel = captchaAttempts;
      relay(sendLog, `캡챠 감지 (시도 ${captchaAttempts + 1}/${maxAttempts}, OCR 단계 ${attemptLevel})`);
      if (!openaiApiKey && !yesCaptchaClientKey) {
        relay(sendLog, '⚠ OpenAI/YesCaptcha 키 없음 — 캡챠 자동 해결 불가');
        return { ok: false, reason: 'no_captcha_key' };
      }

      const captchaResult = await solveCaptcha(page, outputFolder, openaiApiKey, {
        attemptLevel,
        refreshCompare: true,
        context: 'naver-ownership-board',
      });
      if (alreadyOwned()) {
        markOk('OCR 중 완료 팝업');
        break;
      }

      const candidates = (captchaResult?.alternatives?.length
        ? captchaResult.alternatives
        : [captchaResult?.answer])
        .filter(Boolean)
        .filter((a) => isPlausibleCaptchaCode(a, false));

      if (!candidates.length) {
        const detail = captchaResult?.detail ? `: ${captchaResult.detail}` : '';
        const why = captchaResult?.failReason === 'no_image_src'
          ? '이미지를 못 찾음'
          : captchaResult?.failReason === 'capture_failed'
            ? '화면 캡처 실패'
            : captchaResult?.failReason === 'gpt_error'
              ? `OpenAI 오류${detail}`
              : captchaResult?.failReason === 'gpt_refused'
                ? `GPT가 글자 읽기를 거절함${detail}`
                : `읽은 답이 없음${detail}`;
        if (captchaResult?.failReason === 'gpt_error' || captchaResult?.failReason === 'gpt_refused') {
          relay(sendLog, `캡챠 OCR 중단 (${why})`);
          return { ok: false, reason: captchaResult.failReason };
        }
        relay(sendLog, `캡챠 OCR 실패 (${why}) — 새로고침 후 재시도`);
        try {
          const { logCaptchaFailure } = await import('./captcha-learn.js');
          logCaptchaFailure({
            context: 'naver-ownership-board',
            solver: captchaResult?.solver || 'unknown',
            answers: [],
            reason: 'empty_ocr',
            captchaKey: captchaResult?.captchaKey || '',
            imageHash: captchaResult?.imageHash || '',
            attemptLevel,
          });
        } catch { /* ignore */ }
        await refreshCaptchaImage(page);
        await sleep(800);
        continue;
      }

      let roundSuccess = false;
      for (let ci = 0; ci < candidates.length && !roundSuccess; ci++) {
        if (alreadyOwned()) {
          markOk('후보 입력 전 완료');
          roundSuccess = true;
          break;
        }
        const answer = candidates[ci];
        if (ci > 0) relay(sendLog, `대안 답변 시도: "${answer}"`);

        const allFrames = [page, ...page.frames()];
        const targetFrame = allFrames[captchaResult?.frameIndex || 0] || page;
        const targetInputId = captchaResult?.inputId || '';
        const inputSelector = captchaResult?.inputSelector || '';

        const submitted = await targetFrame.evaluate((id, sel, ans) => {
          function findInput() {
            let inp = id ? document.getElementById(id) : null;
            if (!inp && sel) { try { inp = document.querySelector(sel); } catch { /* */ } }
            if (!inp) {
              const sels = [
                'input#captcha', 'input[name="captcha"]', 'input[data-detect="code"]',
                'input[placeholder*="정답"]', 'input[placeholder*="보안"]',
                '.captcha_wrap input[type="text"]', '[class*="captcha"] input[type="text"]',
              ];
              for (const s of sels) {
                try {
                  const el = document.querySelector(s);
                  if (el) { inp = el; break; }
                } catch { /* */ }
              }
            }
            if (!inp) {
              const dialog = document.querySelector('[role="dialog"], .v-dialog, .modal, .ly_pop');
              if (dialog) {
                const di = dialog.querySelector('input[type="text"],input:not([type])');
                if (di && di.type !== 'password' && di.type !== 'hidden') inp = di;
              }
            }
            return inp;
          }
          function findConfirm(inp) {
            let container = inp;
            while (container && container !== document.body) {
              if (container.matches?.('[role="dialog"], .v-dialog, .modal, .ly_pop')) break;
              container = container.parentElement;
            }
            const scope = container || document.querySelector('.v-dialog--active') || document.body;
            const list = [];
            for (const btn of scope.querySelectorAll('button, a, input[type="submit"]')) {
              const txt = (btn.textContent || btn.value || '').replace(/\s+/g, ' ').trim();
              if (/취소|닫기|close/i.test(txt)) continue;
              if (!/^(확\s*인|확인)$/.test(txt)) continue;
              const r = btn.getBoundingClientRect();
              if (r.width <= 0 || r.height <= 0) continue;
              list.push(btn);
            }
            // 취소/확인 둘 다 flex-grow-1 → accent(확인) 또는 오른쪽 확인만
            return list.find((b) => b.classList.contains('accent')) || list[list.length - 1] || null;
          }
          const inp = findInput();
          if (!inp) return { ok: false, reason: 'no_input' };
          const btn = findConfirm(inp);
          if (!btn) return { ok: false, reason: 'no_confirm' };
          const btnTxt = (btn.textContent || '').replace(/\s+/g, ' ').trim();
          if (/취소|닫기/i.test(btnTxt) || !/확인/.test(btnTxt)) {
            return { ok: false, reason: 'wrong_btn', text: btnTxt };
          }
          inp.focus();
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
          if (setter) setter.call(inp, ans);
          else inp.value = ans;
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          inp.dispatchEvent(new Event('change', { bubbles: true }));
          btn.click();
          return { ok: true, text: btnTxt };
        }, targetInputId, inputSelector, answer).catch(() => ({ ok: false, reason: 'eval' }));
        if (!submitted?.ok) {
          relay(sendLog, `확인 버튼/입력 없음 (${submitted?.reason || 'unknown'}) — 대안 중단, 재인식`);
          break;
        }

        // 고정 3.5초 대신 짧게 폴링
        for (let w = 0; w < 10; w++) {
          if (alreadyOwned() || freshMsg()) break;
          await sleep(300);
        }
        const msg = freshMsg();
        const currentUrl = page.url() || '';

        if (/완료되었습니다|소유\s*확인이\s*완료/i.test(msg) || alreadyOwned()) {
          markOk('캡챠 제출 후 완료');
          try {
            const { logCaptchaSuccess } = await import('./captcha-learn.js');
            logCaptchaSuccess({
              context: 'naver-ownership-board',
              solver: captchaResult?.solver || '',
              answer,
              captchaKey: captchaResult?.captchaKey || '',
              imageHash: captchaResult?.imageHash || '',
            });
          } catch { /* ignore */ }
          roundSuccess = true;
          break;
        }
        if (/\/console\/site\//i.test(currentUrl)) {
          markOk(`콘솔 이동: ${currentUrl}`);
          roundSuccess = true;
          break;
        }
        if (/실패|보안절차|자동등록|잘못\s*입력/.test(msg)) {
          const nextAlt = candidates[ci + 1];
          let stillSame = false;
          try {
            stillSame = await captchaImageStillFresh(
              page,
              captchaResult?.captchaKey || '',
              captchaResult?.imgSrc || '',
            );
          } catch { stillSame = false; }
          if (nextAlt && stillSame) {
            relay(sendLog, `캡챠 오답 "${answer}" — 대안 시도: ${nextAlt}`);
            await sleep(400);
            continue;
          }
          relay(sendLog, `캡챠/검증 실패 — ${nextAlt ? '이미지 변경됨·' : ''}대안 중단, 새로고침`);
          break;
        }
      }

      if (captchaSuccess) break;
      if (alreadyOwned()) {
        markOk('라운드 종료');
        break;
      }
      try {
        const { logCaptchaFailure } = await import('./captcha-learn.js');
        logCaptchaFailure({
          context: 'naver-ownership-board',
          solver: captchaResult?.solver || 'unknown',
          answers: candidates,
          reason: 'submit_rejected',
          captchaKey: captchaResult?.captchaKey || '',
          imageHash: captchaResult?.imageHash || '',
          attemptLevel,
        });
      } catch { /* ignore */ }
      relay(sendLog, '캡챠 새로고침 후 재시도');
      await refreshCaptchaImage(page);
      await sleep(700);
      await clickOwnershipConfirmButton(page);
      await sleep(900);
    }

    const finalUrl = (() => { try { return page.url(); } catch { return ''; } })();
    if (captchaSuccess || alreadyOwned() || /\/console\/site\//i.test(finalUrl)) {
      return { ok: true, url: finalUrl };
    }
    return { ok: false, reason: 'ownership_unconfirmed', url: finalUrl };
  } catch (e) {
    return { ok: false, reason: e.message || 'ownership_error' };
  }
}

/**
 * 보드 검색 → 소유확인 진행 있으면 자동 소유확인, 없으면 사이트 관리로.
 * @returns {{ ok: boolean, owned: boolean, neededVerify: boolean, message: string }}
 */
async function waitUntilDashboard(page, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    let url = '';
    try { url = page.url() || ''; } catch { url = ''; }
    if (/searchadvisor\.naver\.com\/console\/(board|site)\//i.test(url) && !/\/verify/i.test(url)) {
      return url;
    }
    await sleep(400);
  }
  try { return page.url() || ''; } catch { return ''; }
}

async function forceDashboard(page, sendLog, reason = '캡챠 실패 — 대시보드로 이동') {
  relay(sendLog, reason);
  const { ensureAdvisorPage } = await import('./naver-register.js');
  await ensureAdvisorPage(page, BOARD, { settleMs: 800, force: true, label: '대시보드' });
}

export async function confirmOwnershipViaBoard(page, siteUrl, {
  openaiApiKey = '',
  yesCaptchaClientKey = '',
  outputFolder = './output',
  sendLog = null,
  /** 자동 캡챠: 성공 시 대시보드 복귀를 기다리고, 실패 시에만 대시보드로 이동 */
  autoCaptcha = false,
  verifyMethod = 'meta',
} = {}) {
  const normalized = normalizeAdvisorSiteUrl(siteUrl);
  const hostUrl = toBoardHostUrl(normalized);
  relay(sendLog, `소유확인 분기: ${normalized}`);

  relay(sendLog, '컨트롤보드 확인...');
  {
    const { ensureAdvisorPage } = await import('./naver-register.js');
    await ensureAdvisorPage(page, BOARD, { settleMs: 800, label: '보드' });
  }

  if (!(await waitForBoardSearchInput(page, 10000))) {
    relay(sendLog, '⚠ 사이트 목록 검색창 없음 — 사이트 관리로 이동');
    const ok = await openSiteManagement(page, normalized, { sendLog });
    return {
      ok,
      owned: true,
      neededVerify: false,
      message: ok ? '검색창 없음 → 사이트 관리' : '사이트 관리 실패',
    };
  }

  await typeBoardSearch(page, hostUrl);
  await sleep(200);
  await page.keyboard.press('Enter');
  await sleep(900);

  if (await hasOwnershipProgressLink(page)) {
    const progress = await clickOwnershipProgressLink(page);
    relay(sendLog, `소유확인 진행 클릭: ${progress || '소유확인 진행'}`);
    await sleep(1500);

    if (!(await hasVerifyPageUi(page)) && !/\/console\/verify/i.test(page.url() || '')) {
      await sleep(800);
    }
    if (!(await hasVerifyPageUi(page)) && !/\/console\/verify/i.test(page.url() || '')) {
      if (autoCaptcha) {
        relay(sendLog, '소유확인 화면 미진입 — 클릭만으로는 부족해 한 번만 이동');
      } else {
        relay(sendLog, '소유확인 화면 미진입 — verify 직접 이동');
      }
      await page.goto(buildVerifyUrl(normalized), { waitUntil: 'domcontentloaded', timeout: 30000 });
      await sleep(2000);
    }

    if (!(await hasVerifyPageUi(page))) {
      if (autoCaptcha) {
        await forceDashboard(page, sendLog, '소유확인 화면 없음 — 대시보드로 이동');
        return {
          ok: false,
          owned: false,
          neededVerify: true,
          message: '소유확인 UI 없음',
        };
      }
      relay(sendLog, '⚠ 소유확인 UI 없음 — 사이트 관리로 진행');
      const ok = await openSiteManagement(page, normalized, { sendLog });
      return {
        ok,
        owned: false,
        neededVerify: true,
        message: '소유확인 UI 없음',
      };
    }

    const result = await completeHtmlTagOwnership(page, {
      openaiApiKey,
      yesCaptchaClientKey,
      outputFolder,
      sendLog,
      method: verifyMethod === 'file' ? 'file' : 'meta',
    });
    if (result.ok) {
      if (autoCaptcha) {
        const landed = await waitUntilDashboard(page, 8000);
        if (/\/console\/(board|site)\//i.test(landed) && !/\/verify/i.test(landed)) {
          relay(sendLog, `캡챠 완료 — 대시보드에서 이어서 진행 (${landed})`);
        } else {
          relay(sendLog, '캡챠는 끝났지만 대시보드가 아니라 한 번만 이동');
          await forceDashboard(page, sendLog, '대시보드로 한 번 이동');
        }
      } else {
        await openSiteManagement(page, normalized, { sendLog });
      }
    } else {
      relay(sendLog, `⚠ 자동 소유확인 미완료 (${result.reason || 'unknown'})`);
      if (autoCaptcha) await forceDashboard(page, sendLog);
      else await openSiteManagement(page, normalized, { sendLog });
    }
    return {
      ok: !!result.ok,
      owned: !!result.ok,
      neededVerify: true,
      message: result.ok ? '소유확인 완료' : `소유확인 미완료: ${result.reason || ''}`,
    };
  }

  relay(sendLog, '「소유확인 진행」 없음 — 소유확인 화면으로 직접 이동');
  await page.goto(buildVerifyUrl(normalized), { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  await sleep(1500);
  if (await hasVerifyPageUi(page)) {
    const result = await completeHtmlTagOwnership(page, {
      openaiApiKey,
      yesCaptchaClientKey,
      outputFolder,
      sendLog,
      method: verifyMethod === 'file' ? 'file' : 'meta',
    });
    if (result.ok) await openSiteManagement(page, normalized, { sendLog });
    else relay(sendLog, `⚠ 자동 소유확인 미완료 (${result.reason || 'unknown'})`);
    return {
      ok: !!result.ok,
      owned: !!result.ok,
      neededVerify: true,
      message: result.ok ? '소유확인 완료' : `소유확인 미완료: ${result.reason || ''}`,
    };
  }
  relay(sendLog, '소유확인 화면 없음 — 수집으로 넘어가지 않고 보드로 돌아갑니다.');
  const { ensureAdvisorPage } = await import('./naver-register.js');
  await ensureAdvisorPage(page, BOARD, { settleMs: 600, force: true, label: '보드' }).catch(() => {});
  return {
    ok: false,
    owned: false,
    neededVerify: true,
    message: '소유확인 화면 없음',
  };
}
