// 홈 · 캘린더 · 변환기 · 대회 상세(race.html)가 같이 쓰는 도우미. platform.js 바로 다음에 불러온다.
const DAY_MS = 86400000;
// 구간 변환기 주로영상 검색은 오늘부터 이 날수 전까지 열린 대회만 (그보다 오래된 대회는 목록에서 빼고 링크를 직접 붙여넣게 안내) (유튜브 검색 할당량 절약). api/race_videos.py 와 맞춘다
const COURSE_SEARCH_DAYS = 21;
const pad2 = n => String(n).padStart(2, '0');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// 'YYYY-MM-DD'(뒤에 시각이 붙어도 됨) → 그 날 0시(로컬)
const dayOf = s => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };

// 종목 배지 색 클래스
function distClass(d) {
  const t = String(d).toLowerCase().replace(/\s/g, '');
  return { '5km': 'd5', '10km': 'd10', '하프': 'dhalf', half: 'dhalf', '풀': 'dfull', full: 'dfull' }[t] || '';
}

// 접수 상태: open | upcoming | closed | unknown. 날짜만 있는 마감일은 그날 끝까지 접수중으로 본다
function regStatus(r) {
  const reg = r.registration || {};
  if (reg.closed) return 'closed';
  const parse = s => s ? new Date(s.length <= 10 ? s + 'T00:00:00' : s) : null;
  const now = new Date();
  const opens = parse(reg.opensAt);
  let closes = parse(reg.closesAt);
  if (closes && String(reg.closesAt).length <= 10) closes = new Date(closes.getTime() + DAY_MS - 1);
  if (!opens && !closes) return 'unknown';
  if (opens && now < opens) return 'upcoming';
  if (closes && now > closes) return 'closed';
  if (new Date(r.date + 'T23:59:59') < now) return 'closed';
  return 'open';
}
const REG_LABEL = { open: '접수중', upcoming: '접수예정', closed: '접수마감', unknown: '접수정보 없음' };

// data/calendar 의 전체 대회 목록(월 파일 합본). 여러 탭이 불러도 한 번만 받는다
let _racesPromise = null;
function loadRaces() {
  if (!_racesPromise) {
    const get = async f => {
      const res = await fetch(Platform.dataUrl('calendar/' + f), { cache: 'no-cache' });
      if (!res.ok) throw new Error(res.status);
      return res.json();
    };
    _racesPromise = (async () => {
      const { months = [] } = await get('index.json');
      const files = await Promise.all(months.map(m => get(m + '.json').catch(() => ({ races: [] }))));
      return files.flatMap(f => f.races || []);
    })();
    _racesPromise.catch(() => { _racesPromise = null; });  // 실패하면 다음 호출에서 다시 시도
  }
  return _racesPromise;
}

// 짧은 알림 토스트 (index.html · race.html 공통 동작하도록 스타일을 한 번만 주입)
let _toastTimer = null;
function showToast(msg, ms = 2200) {
  let el = document.getElementById('mnToast');
  if (!el) {
    if (!document.getElementById('mnToastStyle')) {
      const style = document.createElement('style');
      style.id = 'mnToastStyle';
      style.textContent =
        '#mnToast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,12px);z-index:9999;' +
        'background:var(--card-bg,#131b2e);color:var(--text-main,#f1f5f9);' +
        'border:1px solid var(--accent-neon,#10b981);border-radius:999px;padding:10px 18px;' +
        'font-size:0.86rem;font-weight:600;box-shadow:0 8px 24px rgba(0,0,0,.45);' +
        'opacity:0;pointer-events:none;transition:opacity .18s ease,transform .18s ease;max-width:calc(100vw - 32px);text-align:center;}' +
        '#mnToast.show{opacity:1;transform:translate(-50%,0);}';
      document.head.appendChild(style);
    }
    el = document.createElement('div');
    el.id = 'mnToast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// 클립보드 복사 (보안 컨텍스트에서는 Clipboard API, 미지원 환경은 textarea fallback)
async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) { /* 권한 거부 등: 아래 fallback 시도 */ }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) {
    return false;
  }
}

// 버튼 문구를 잠시 바꿨다가 원래대로 되돌린다
function flashButtonLabel(button, label, ms = 1800) {
  if (!button) return;
  if (!button.dataset.origLabel) button.dataset.origLabel = button.textContent;
  button.textContent = label;
  clearTimeout(button._flashTimer);
  button._flashTimer = setTimeout(() => {
    if (button.dataset.origLabel) button.textContent = button.dataset.origLabel;
  }, ms);
}

// 원클릭 공유: Web Share API 우선, 미지원/실패 시 클립보드 복사 fallback (AbortError 는 사용자 취소이므로 무시)
async function shareContent({ title = document.title, text = '', url = location.href, button = null } = {}) {
  const shareUrl = url || location.href;
  if (typeof Platform !== 'undefined' && typeof Platform.share === 'function') {
    const res = await Platform.share({ title, text, url: shareUrl });
    if (res && res.handled) return res;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url: shareUrl });
      Platform?.track?.('share', { method: 'web_share' });
      return { ok: true, method: 'share' };
    } catch (err) {
      if (err && err.name === 'AbortError') return { ok: false, method: 'cancelled' };
    }
  }
  const payload = text && !text.includes(shareUrl) ? `${text}\n${shareUrl}` : (text || shareUrl);
  const copied = await copyText(payload);
  if (copied) {
    showToast('공유 내용을 클립보드에 복사했어요');
    flashButtonLabel(button, '✓ 복사됨');
    Platform?.track?.('share', { method: 'clipboard' });
    return { ok: true, method: 'clipboard' };
  }
  showToast('공유에 실패했어요. 주소창 링크를 복사해 주세요.');
  return { ok: false, method: 'failed' };
}

// PWA 하단 설치 안내 배너 (웹 환경 전용 · 이미 설치된 standalone 실행 중이거나 최근 닫은 경우 미노출)
(function initPwaInstallBanner() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (typeof Platform !== 'undefined' && Platform.name !== 'web') return;

  const DISMISS_KEY = 'mn_pwa_dismissed_until';
  const DISMISS_DAYS = 7;

  // Service Worker 등록 (Chromium 계열 beforeinstallprompt 조건 충족)
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(new URL('sw.js', document.baseURI).pathname).catch(() => {});
    });
  }

  const isStandalone = () =>
    window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

  const isDismissed = () => {
    try {
      const until = Number(localStorage.getItem(DISMISS_KEY) || 0);
      return until > Date.now();
    } catch (e) {
      return false;
    }
  };

  const markDismissed = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now() + DISMISS_DAYS * DAY_MS));
    } catch (e) { /* private mode 등 무시 */ }
  };

  const isIosSafari = () => {
    const ua = navigator.userAgent || '';
    const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isOtherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|NAVER|KAKAOTALK|Instagram|FBAN|FBAV/.test(ua);
    return isIos && /Safari/.test(ua) && !isOtherBrowser;
  };

  let deferredPrompt = null;
  let bannerEl = null;

  function injectBannerStyle() {
    if (document.getElementById('mnPwaBannerStyle')) return;
    const style = document.createElement('style');
    style.id = 'mnPwaBannerStyle';
    style.textContent =
      '#mnPwaBanner{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom,0px));transform:translate(-50%,120%);z-index:9990;' +
      'width:min(460px,calc(100vw - 24px));background:rgba(19,27,46,0.96);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);' +
      'border:1px solid rgba(16,185,129,0.45);border-radius:16px;padding:12px 14px;box-shadow:0 12px 32px rgba(0,0,0,0.55);' +
      'display:flex;align-items:center;gap:12px;color:var(--text-main,#f1f5f9);opacity:0;transition:transform .28s cubic-bezier(.22,1,.36,1),opacity .22s ease;}' +
      '#mnPwaBanner.show{transform:translate(-50%,0);opacity:1;}' +
      '#mnPwaBanner .pwa-icon{width:40px;height:40px;border-radius:10px;flex-shrink:0;object-fit:cover;border:1px solid rgba(255,255,255,0.1);}' +
      '#mnPwaBanner .pwa-body{flex:1;min-width:0;}' +
      '#mnPwaBanner .pwa-title{font-size:0.9rem;font-weight:700;line-height:1.3;color:#f8fafc;}' +
      '#mnPwaBanner .pwa-desc{font-size:0.78rem;line-height:1.35;color:var(--text-muted,#94a3b8);margin-top:2px;}' +
      '#mnPwaBanner .pwa-actions{display:flex;align-items:center;gap:6px;flex-shrink:0;}' +
      '#mnPwaBanner .pwa-install-btn{background:var(--accent-neon,#10b981);color:#04130d;border:none;border-radius:10px;' +
      'padding:8px 13px;font-size:0.82rem;font-weight:700;cursor:pointer;white-space:nowrap;transition:filter .15s ease;}' +
      '#mnPwaBanner .pwa-install-btn:hover{filter:brightness(1.08);}' +
      '#mnPwaBanner .pwa-close-btn{background:transparent;color:var(--text-muted,#94a3b8);border:1px solid rgba(255,255,255,0.12);' +
      'border-radius:10px;width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;font-size:0.95rem;cursor:pointer;line-height:1;}' +
      '#mnPwaBanner .pwa-close-btn:hover{color:#f8fafc;border-color:rgba(255,255,255,0.28);}' +
      '@media (max-width:420px){#mnPwaBanner{padding:11px 12px;gap:10px;}#mnPwaBanner .pwa-title{font-size:0.85rem;}#mnPwaBanner .pwa-desc{font-size:0.74rem;}}';
    document.head.appendChild(style);
  }

  function hideBanner(dismiss) {
    if (dismiss) markDismissed();
    if (!bannerEl) return;
    bannerEl.classList.remove('show');
    const target = bannerEl;
    bannerEl = null;
    setTimeout(() => target.remove(), 300);
  }

  function showBanner(mode) {
    if (bannerEl || !document.body) return;
    injectBannerStyle();
    const iconUrl = new URL('assets/apple-touch-icon.png', document.baseURI).href;
    const isIos = mode === 'ios';
    const desc = isIos
      ? '하단 공유(⎙) → "홈 화면에 추가"를 눌러 앱처럼 쓰세요'
      : '홈 화면에 추가하고 앱처럼 빠르게 열어보세요';

    const el = document.createElement('aside');
    el.id = 'mnPwaBanner';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', '앱 설치 안내');
    el.innerHTML =
      `<img class="pwa-icon" src="${esc(iconUrl)}" alt="마라톤노트">` +
      `<div class="pwa-body">` +
        `<div class="pwa-title">마라톤노트 앱으로 설치</div>` +
        `<div class="pwa-desc">${esc(desc)}</div>` +
      `</div>` +
      `<div class="pwa-actions">` +
        (isIos ? '' : `<button type="button" class="pwa-install-btn">설치</button>`) +
        `<button type="button" class="pwa-close-btn" aria-label="설치 안내 닫기">✕</button>` +
      `</div>`;

    el.querySelector('.pwa-close-btn').addEventListener('click', () => {
      Platform?.track?.('pwa_banner_dismiss', { mode });
      hideBanner(true);
    });

    const installBtn = el.querySelector('.pwa-install-btn');
    if (installBtn) {
      installBtn.addEventListener('click', async () => {
        if (!deferredPrompt) {
          showToast('브라우저 메뉴에서 "앱 설치" 또는 "홈 화면에 추가"를 눌러주세요');
          return;
        }
        installBtn.disabled = true;
        try {
          await deferredPrompt.prompt();
          const choice = await deferredPrompt.userChoice;
          Platform?.track?.('pwa_install_choice', { outcome: choice?.outcome || 'unknown' });
          if (choice && choice.outcome === 'accepted') {
            showToast('마라톤노트가 홈 화면에 추가되었어요');
            hideBanner(false);
          } else {
            hideBanner(true);
          }
        } catch (e) {
          hideBanner(false);
        } finally {
          deferredPrompt = null;
        }
      });
    }

    document.body.appendChild(el);
    bannerEl = el;
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
  }

  // Chromium 계열: beforeinstallprompt 수신 시 하단 설치 배너 노출
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (isStandalone() || isDismissed()) return;
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => showBanner('prompt'), { once: true });
    } else {
      showBanner('prompt');
    }
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    hideBanner(false);
    Platform?.track?.('pwa_installed', {});
  });

  // iOS Safari: beforeinstallprompt 가 없으므로 1.8초 후 수동 추가 안내 배너 노출
  if (isIosSafari() && !isStandalone() && !isDismissed()) {
    window.addEventListener('load', () => {
      setTimeout(() => {
        if (!isStandalone() && !isDismissed()) showBanner('ios');
      }, 1800);
    });
  }

  // 테스트/미리보기용 훅 (?pwa_preview=1 또는 ?pwa_preview=ios)
  const preview = new URLSearchParams(location.search).get('pwa_preview');
  if (preview === '1' || preview === 'ios') {
    const runPreview = () => showBanner(preview === 'ios' ? 'ios' : 'prompt');
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', runPreview, { once: true });
    } else {
      runPreview();
    }
  }
})();
