'use strict';
{
/* ===== 設定 ===== */
const API = {
  btcCsv: 'https://raw.githubusercontent.com/rcaljouw/btc-price-history/main/data/btc-usd-daily.csv',
  btcCsvPage: 'https://github.com/rcaljouw/btc-price-history',
  coingecko: 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd,jpy,krw&include_24hr_change=true&include_last_updated_at=true',
  coinbase: 'https://api.exchange.coinbase.com/products/BTC-USD/stats',
  frankfurter: from => `https://api.frankfurter.dev/v1/${from}..?base=USD&symbols=JPY,KRW`,
};
const PHASE_DAYS = 30, PHASE_TH = 0.10, MERGE_GAP = 2, MAX_CMP = 3;
const CURS = ['jpy', 'usd', 'krw'], FXC = { jpy: 'JPY', krw: 'KRW' }, SYM = { usd: '$', jpy: '¥', krw: '₩' };
const LOC = { ja: 'ja-JP', en: 'en-US', ko: 'ko-KR' };
const EX = { jpy: '12,000,000', usd: '80,000', krw: '110,000,000' };
const DEMO_FX = { jpy: 145, krw: 1300 };

/* ===== 小道具 ===== */
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 864e5;
const LS = {
  get(k, d) { try { const v = localStorage.getItem('tk.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('tk.' + k, JSON.stringify(v)); } catch (e) { } },
};
let lang = 'ja';
const t = (k, v) => { let s = (I18N[lang] && I18N[lang][k]) ?? I18N.ja[k] ?? k; if (v) for (const x in v) s = s.split('{' + x + '}').join(v[x]); return s; };
const tE = (k, v) => { const o = {}; for (const x in v || {}) o[x] = esc(v[x]); return t(k, o); }; // HTMLを含む文言用（差し込み値はエスケープ）
const nloc = n => Number(n).toLocaleString(LOC[lang]);
const t0 = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const todayMs = () => { const t = new Date(); return Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()); };
const jpDate = ms => new Intl.DateTimeFormat(LOC[lang], { year: 'numeric', month: lang === 'en' ? 'short' : 'long', day: 'numeric', timeZone: 'UTC' }).format(ms);
const md = ms => { const d = new Date(ms); return lang === 'ko' ? `${d.getUTCMonth() + 1}.${d.getUTCDate()}` : `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
const elapsed = ms => Math.round((todayMs() - ms) / DAY);
function ymText(ms) {
  const a = new Date(ms), b = new Date(todayMs());
  let m = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  if (b.getUTCDate() < a.getUTCDate()) m--;
  if (m < 1) return t('ymLess');
  const y = Math.floor(m / 12); m %= 12;
  return [y ? t('ymY', { n: y }) : '', m ? t('ymM', { n: m }) : ''].filter(Boolean).join(lang === 'en' ? ' ' : '');
}
const fmt = (v, c) => {
  c = c || st.cur;
  if (v == null || !isFinite(v)) return '—';
  return SYM[c] + Math.round(v).toLocaleString('en-US');
};
const short = v => SYM[st.cur] + new Intl.NumberFormat(LOC[lang], { notation: 'compact', maximumSignificantDigits: 3 }).format(v);
const pct = v => v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v * 100).toFixed(1) + '%';

async function fetchT(url, ms) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms || 8000);
  try { const r = await fetch(url, { signal: c.signal, cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); return r; }
  finally { clearTimeout(t); }
}
const getJSON = async (u, ms) => (await fetchT(u, ms)).json();
const getText = async (u, ms) => (await fetchT(u, ms)).text();

/* ===== 状態 ===== */
const st = {
  cur: CURS.includes(LS.get('cur2', 'jpy')) ? LS.get('cur2', 'jpy') : 'jpy', tol: LS.get('tol', 1), win: LS.get('win', '7'), user: LS.get('user', ''),
  target: null, range: 'all', log: false, phase: 'all', sortNew: true, show: 24, cmp: [], sel: null, focus: null,
};
let D = null, R = null;

/* ===== データ読み込み ===== */
function parseCsv(txt) {
  const lines = txt.trim().split(/\r?\n/); const head = lines.shift().split(',');
  const di = head.indexOf('date'), ci = head.indexOf('close');
  let start = null, prev = null; const close = [];
  for (const ln of lines) {
    const p = ln.split(','); const ms = t0(p[di]); const v = +p[ci];
    if (!isFinite(v) || !isFinite(ms)) continue;
    if (start == null) start = ms;
    else while (ms - prev > DAY) { close.push(close[close.length - 1]); prev += DAY; }
    close.push(v); prev = ms;
  }
  if (close.length < 365) throw new Error('short');
  return { start, close };
}

function makeDemo(reason) {
  let s = 20240521; const rnd = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let x = Math.imul(s ^ s >>> 15, 1 | s); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
  const start = Date.UTC(2016, 0, 1), n = Math.round((todayMs() - start) / DAY);
  const usd = []; let v = 430, drift = 0;
  for (let i = 0; i < n; i++) {
    drift = drift * 0.985 + (rnd() - 0.5) * 0.004 + Math.sin(i / 230) * 0.00018;
    v *= Math.exp(drift + (rnd() - 0.5) * 0.06 + 0.0006); usd.push(Math.round(v * 100) / 100);
  }
  const last = usd[n - 1], ch = last / usd[n - 2] - 1;
  D = {
    mode: 'demo', start, usd, jpy: usd.map(x => x * DEMO_FX.jpy), krw: usd.map(x => x * DEMO_FX.krw),
    now: { usd: last, jpy: last * DEMO_FX.jpy, krw: last * DEMO_FX.krw, ch: { usd: ch, jpy: ch, krw: ch }, at: null, srcK: 'demoNow', label: 'chDay' },
    histSrc: { k: 'demoSrc', url: null, live: false }, fxK: ['fxDemo'], reasonK: reason,
  };
}

async function load() {
  if (location.hash === '#demo') return makeDemo();
  let snap = null, fxs = null;
  try { [snap, fxs] = await Promise.all([getJSON('data/btc-usd-daily.json', 8000), getJSON('data/usd-fx-daily.json', 8000)]); } catch (e) { }

  // 価格履歴：ライブ（GitHubの日次CSV）→ 同梱スナップショット
  let hist = null, histSrc = null;
  try { hist = parseCsv(await getText(API.btcCsv, 9000)); histSrc = { k: 'srcLive', url: API.btcCsvPage, live: true, end: hist.start + (hist.close.length - 1) * DAY }; } catch (e) { }
  if (!hist && snap) { hist = { start: t0(snap.start), close: snap.close }; histSrc = { k: 'srcSnap', url: snap.sourceUrl, live: false, end: t0(snap.end) }; }
  if (!hist) return makeDemo('demoErr');

  // 為替：同梱（FRB H.10）＋ Frankfurter（ECB）で直近を補完
  let fxStart = null; const rates = { jpy: [], krw: [] }; const fxK = [];
  if (fxs) { fxStart = t0(fxs.start); rates.jpy = fxs.JPY.slice(); rates.krw = fxs.KRW.slice(); fxK.push('fxNote'); }
  try {
    const from = fxStart != null ? iso(fxStart + rates.jpy.length * DAY) : iso(hist.start);
    const j = await getJSON(API.frankfurter(from), 7000);
    if (fxStart == null) fxStart = t0(from);
    const ds = Object.keys(j.rates || {}).sort();
    for (const d of ds) {
      const i = Math.round((t0(d) - fxStart) / DAY);
      for (const c of ['jpy', 'krw']) { const a = rates[c]; while (a.length < i) a.push(a[a.length - 1]); if (j.rates[d][FXC[c]]) a[i] = j.rates[d][FXC[c]]; }
    }
    if (ds.length) fxK.push('fxLive');
  } catch (e) { }
  if (!fxK.length) fxK.push('fxNone');
  const rateAt = (c, ms) => { const a = rates[c]; if (fxStart == null || !a.length) return null; let i = Math.round((ms - fxStart) / DAY); i = Math.max(0, Math.min(a.length - 1, i)); return a[i]; };
  const usd = hist.close, conv = c => usd.map((v, i) => { const r = rateAt(c, hist.start + i * DAY); return r ? v * r : null; });
  const jpy = conv('jpy'), krw = conv('krw');
  const lastRate = { jpy: rateAt('jpy', todayMs()), krw: rateAt('krw', todayMs()) };

  // 現在価格：CoinGecko → Coinbase → 最新終値
  let now = null;
  try {
    const b = (await getJSON(API.coingecko, 6000)).bitcoin;
    if (b && b.usd) now = { usd: b.usd, jpy: b.jpy, krw: b.krw, ch: { usd: b.usd_24h_change / 100, jpy: b.jpy_24h_change / 100, krw: b.krw_24h_change / 100 }, at: b.last_updated_at * 1000, src: 'CoinGecko', url: 'https://www.coingecko.com/ja/coins/bitcoin', label: 'ch24' };
  } catch (e) { }
  if (!now) try {
    const s = await getJSON(API.coinbase, 6000);
    const l = +s.last, o = +s.open, ch = l / o - 1;
    if (l) now = { usd: l, jpy: lastRate.jpy ? l * lastRate.jpy : null, krw: lastRate.krw ? l * lastRate.krw : null, ch: { usd: ch, jpy: ch, krw: ch }, at: Date.now(), srcK: 'cbSrc', url: 'https://exchange.coinbase.com/', label: 'ch24' };
  } catch (e) { }
  const n = usd.length;
  let mode = 'live';
  if (!now) {
    mode = 'snapshot';
    const dch = a => a[n - 1] / a[n - 2] - 1;
    now = { usd: usd[n - 1], jpy: jpy[n - 1], krw: krw[n - 1], ch: { usd: dch(usd), jpy: dch(jpy), krw: dch(krw) }, at: null, srcK: histSrc.k, url: histSrc.url, label: 'chDay', closeDay: hist.start + (n - 1) * DAY };
  }
  D = { mode, start: hist.start, usd, jpy, krw, now, histSrc, fxK };
}

/* ===== 検索 ===== */
function search(P, cur, tol) {
  const a = D[cur], n = a.length, groups = [];
  let g = null;
  for (let i = 0; i < n; i++) {
    const v = a[i]; if (v == null) continue;
    if (Math.abs(v - P) / P <= tol) {
      if (g && i - g.e <= MERGE_GAP + 1) g.e = i; else { g = { s: i, e: i }; groups.push(g); }
    }
  }
  for (const x of groups) {
    let best = x.s;
    for (let i = x.s; i <= x.e; i++) if (a[i] != null && Math.abs(a[i] - P) < Math.abs(a[best] - P)) best = i;
    x.rep = best; x.price = a[best]; x.diff = a[best] / P - 1;
    x.pre = best >= PHASE_DAYS && a[best - PHASE_DAYS] ? a[best] / a[best - PHASE_DAYS] - 1 : null;
    x.post = best + PHASE_DAYS < n && a[best + PHASE_DAYS] ? a[best + PHASE_DAYS] / a[best] - 1 : null;
    x.phase = x.pre == null ? 'flat' : x.pre > PHASE_TH ? 'up' : x.pre < -PHASE_TH ? 'down' : 'flat';
    x.ongoing = x.e >= n - 1 - MERGE_GAP;
  }
  const past = groups.filter(x => !x.ongoing);
  if (past.length) { past[0].first = true; past[past.length - 1].latest = true; }
  return { P, cur, tol, past, ongoing: groups.find(x => x.ongoing) || null, n };
}
const msOf = i => D.start + i * DAY;
const target = () => st.target != null ? st.target : D.now[st.cur];

/* ===== リンク生成 ===== */
function windowOf(g) {
  if (st.win === 'period') return [msOf(g.s), msOf(g.e)];
  const r = +st.win, c = msOf(g.rep); return [c - r * DAY, c + r * DAY];
}
const Q_BTC = { ja: 'ビットコイン', en: 'bitcoin', ko: '비트코인' };
const HL = { ja: 'ja', en: 'en', ko: 'ko' };
// 「自分のビットコインの話」用キーワード（表示言語ごと）
const KW_BTC = {
  ja: 'ビットコイン OR bitcoin OR BTC OR sats OR ライトニング OR lightning',
  en: 'bitcoin OR BTC OR sats OR lightning',
  ko: '비트코인 OR bitcoin OR BTC OR sats OR 라이트닝 OR lightning',
};
function links(sMs, eMs, cMs) {
  const since = iso(sMs), until = iso(eMs + DAY); // X の until は指定日を含まない
  const rng = ` since:${since} until:${until}`;
  const xs = (q, top) => `https://x.com/search?q=${encodeURIComponent(q)}&src=typed_query${top ? '' : '&f=live'}`;
  const gd = ms => { const d = new Date(ms); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`; };
  const gn = (q, hl) => `https://www.google.com/search?q=${encodeURIComponent(q)}&tbm=nws&hl=${hl}&tbs=${encodeURIComponent(`cdr:1,cd_min:${gd(sMs)},cd_max:${gd(eMs)}`)}`;
  const c = new Date(cMs), ymd = iso(cMs).replace(/-/g, '');
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const portal = { ja: 'https://www.yahoo.co.jp/', en: 'https://www.bbc.com/news', ko: 'https://www.naver.com/' }[lang];
  const u = st.user;
  return {
    self: u ? [
      [t('lSelfAll'), xs(`from:${u}${rng}`)],
      [t('lSelfImg'), xs(`from:${u} filter:images${rng}`)],
      [t('lSelfBtc'), xs(`from:${u} (${KW_BTC[lang]})${rng}`)],
      [t('lSelfVid'), xs(`from:${u} filter:videos${rng}`)],
    ] : null,
    scene: [
      [t('lJp'), xs(`(ビットコイン OR BTC) lang:ja min_faves:30${rng}`, true), 'X'],
      [t('lEn'), xs(`(bitcoin OR btc) lang:en min_faves:300${rng}`, true), 'X'],
      [t('lKo'), xs(`(비트코인 OR BTC) lang:ko min_faves:10${rng}`, true), 'X'],
    ],
    news: [
      [t('lNews'), gn(Q_BTC[lang], HL[lang]), 'Google'],
      lang === 'en' ? [t('lNewsEn'), gn(Q_BTC.ja, 'ja'), 'Google'] : [t('lNewsEn'), gn('bitcoin', 'en'), 'Google'],
      [t('lPortal'), `https://web.archive.org/web/${ymd}120000/${portal}`, t('nSaved')],
      [t('lWorldEv'), `https://en.wikipedia.org/wiki/Portal:Current_events/${c.getUTCFullYear()}_${months[c.getUTCMonth()]}_${c.getUTCDate()}`, 'Wikipedia'],
      [t('lYt'), `https://www.youtube.com/results?search_query=${encodeURIComponent(`${Q_BTC[lang]} after:${since} before:${until}`)}`, t('nYt')],
    ],
    range: `${since} – ${iso(eMs)}`,
  };
}
const pills = arr => `<div class="pills">${arr.map(([x, u, n]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(x)}${n ? `<span class="n">${esc(n)}</span>` : ''}</a>`).join('')}</div>`;
const ICON = {
  self: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.5 4.2-7 8-7s7 2.5 8 7"/></svg>',
  scene: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/></svg>',
  world: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.6 2.6 14.4 0 17M12 3.5c-2.6 2.6-2.6 14.4 0 17"/></svg>',
};
// リンクは「じぶん・界隈・世の中」の3タイル。タップしたグループだけ下に開く
function linkBlock(L) {
  const id = 'lk' + (++lkSeq); LKS.set(id, L);
  return `<div class="lk" data-lk="${id}"><div class="tiles">${['self', 'scene', 'world'].map(k =>
    `<button type="button" class="tile" data-tab="${k}" aria-expanded="false">${ICON[k]}<span>${esc(t('tab_' + k))}</span></button>`).join('')}</div><div class="lk-panel" hidden></div></div>`;
}
let lkSeq = 0; const LKS = new Map();
function panelHtml(L, k) {
  if (k === 'self' && !L.self) return `<p class="hint">${esc(t('lkSelfHint'))}</p><button type="button" class="link" data-setuser>${esc(t('setUser'))}</button>`;
  const arr = k === 'self' ? L.self : k === 'scene' ? L.scene : L.news;
  return `<p class="lk-r">${esc(L.range)}</p><ul class="lk-l">${arr.map(([x, u, n]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener"><span>${esc(x)}</span>${n ? `<small>${esc(n)}</small>` : ''}<i aria-hidden="true">↗</i></a></li>`).join('')}</ul>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('.tile');
  if (b) {
    const box = b.closest('.lk'), panel = box.querySelector('.lk-panel'), open = b.getAttribute('aria-expanded') === 'true';
    box.querySelectorAll('.tile').forEach(x => x.setAttribute('aria-expanded', 'false'));
    if (open) { panel.hidden = true; return; }
    b.setAttribute('aria-expanded', 'true'); panel.innerHTML = panelHtml(LKS.get(box.dataset.lk), b.dataset.tab); panel.hidden = false;
    return;
  }
  if (e.target.closest('[data-setuser]')) { $('#f-user').scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => $('#f-user').focus(), 400); }
});

/* ===== 描画：ヘッダー・ヒーロー ===== */
function renderNotice() {
  const el = $('#notice'); el.className = 'notice';
  if (D.mode === 'demo') { el.classList.add('demo'); el.textContent = t('nDemo') + (D.reasonK ? '（' + t(D.reasonK) + '）' : ''); return; }
  if (D.mode === 'snapshot') { el.textContent = t('nSnap', { d: jpDate(D.now.closeDay) }); return; }
  el.textContent = D.histSrc.live ? '' : t('nMix', { d: jpDate(D.histSrc.end) });
}
const nowSrc = () => D.now.src || t(D.now.srcK);
function renderHero() {
  const c = st.cur, v = D.now[c], ch = D.now.ch[c];
  $('#now-l').textContent = D.mode === 'snapshot' ? t('nowSnap', { d: jpDate(D.now.closeDay) }) : D.mode === 'demo' ? t('nowDemo') : t('nowLive');
  $('#now-p').textContent = fmt(v);
  const ce = $('#now-c'); ce.textContent = `${t(D.now.label)} ${pct(ch)}`; ce.className = 'now-c num ' + (ch > 0 ? 'up' : ch < 0 ? 'down' : '');
  const at = D.now.at ? new Date(D.now.at).toLocaleString(LOC[lang], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' ' + t('updated') : '';
  $('#now-m').textContent = `${t('srcPrefix')}${nowSrc()}${at ? ' · ' + at : ''}`;

  const custom = st.target != null;
  const last = R.past[R.past.length - 1], first = R.past[0];
  $('#ht-k').textContent = custom ? t('htCustom', { p: fmt(R.P), t: st.tol }) : t('htNow', { t: st.tol });
  if (last) {
    const ms = msOf(last.rep);
    $('#ht-d').innerHTML = `${esc(jpDate(ms))}<small>${esc(t('yuki'))}</small>`;
    $('#ht-a').innerHTML = tE('agoHero', { n: nloc(elapsed(ms)), ym: ymText(ms) });
    $('#ht-f').textContent = t('htCount', { n: R.past.length });
  } else {
    $('#ht-d').textContent = t('htNone');
    $('#ht-a').textContent = R.ongoing ? t('htNoneOngoing', { d: jpDate(msOf(R.ongoing.s)) }) : t('htNoneAll');
    $('#ht-f').textContent = t('htNoneHint');
  }
  const txt = last
    ? t('shareHit', { who: custom ? t('shareCustomWho', { p: fmt(R.P) }) : t('shareNowWho', { p: fmt(v) }), d: jpDate(msOf(last.rep)), n: nloc(elapsed(msOf(last.rep))) })
    : t('shareMiss', { p: fmt(R.P) });
  const url = /^https?:/.test(location.href) && !/claude\.ai|claudeusercontent/.test(location.href) ? location.href.split('#')[0] : '';
  $('#share-x').href = 'https://x.com/intent/post?text=' + encodeURIComponent(txt + (url ? '\n' + url : ''));
  $('#share-copy').dataset.text = txt + (url ? '\n' + url : '');
}

/* ===== 描画：チャート ===== */
const cv = $('#cv'), ov = $('#ov'), tip = $('#tip');
let geo = null;
function drawChart() {
  if (!D) return;
  const W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
  const a = D[st.cur], n = a.length, narrow = W < 520;
  let i0 = 0;
  const yrs = { '1y': 365, '3y': 1095, '5y': 1826 };
  if (yrs[st.range]) i0 = Math.max(0, n - yrs[st.range]);
  if (st.range === '2020') i0 = Math.max(0, Math.round((Date.UTC(2020, 0, 1) - D.start) / DAY));
  const P = R.P, tol = R.tol;
  let lo = Infinity, hi = -Infinity;
  for (let i = i0; i < n; i++) if (a[i] != null) { if (a[i] < lo) lo = a[i]; if (a[i] > hi) hi = a[i]; }
  lo = Math.min(lo, P * (1 - tol)); hi = Math.max(hi, P * (1 + tol));
  const log = st.log && hi / lo > 3;
  if (log) { lo /= 1.15; hi *= 1.15; } else { const pd = (hi - lo) * 0.06; lo = Math.max(0, lo - pd); hi += pd; }
  const pad = { l: 10, r: narrow ? 50 : 64, t: 14, b: 26 };
  const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
  const X = i => pad.l + (i - i0) / Math.max(1, n - 1 - i0) * pw;
  const Y = v => pad.t + ph - (log ? (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo)) : (v - lo) / (hi - lo)) * ph;
  geo = { X, Y, i0, n, pad, pw, W, H };

  // 目盛
  let ys = [];
  if (log) { for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) for (const m of [1, 2, 5]) { const v = m * 10 ** e; if (v >= lo && v <= hi) ys.push(v); } }
  else { const st0 = 10 ** Math.floor(Math.log10((hi - lo) / 4)); const step = [1, 2, 5, 10].map(k => k * st0).find(s => (hi - lo) / s <= 5); for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ys.push(v); }
  if (ys.length > 9) ys = ys.filter((_, k) => k % 2 === 0);
  const xs = []; const span = n - i0;
  for (let i = i0; i < n; i++) {
    const d = new Date(msOf(i));
    if (span > 800 ? d.getUTCMonth() === 0 && d.getUTCDate() === 1 : d.getUTCDate() === 1 && (span > 400 ? d.getUTCMonth() % 3 === 0 : true)) xs.push(i);
  }
  const maxX = Math.floor(pw / (narrow ? 46 : 60)); const xstep = Math.ceil(xs.length / Math.max(1, maxX));
  const xLab = i => { const d = new Date(msOf(i)); return span > 800 ? (narrow ? "'" + String(d.getUTCFullYear()).slice(2) : d.getUTCFullYear()) : (d.getUTCMonth() === 0 ? d.getUTCFullYear() + '/1' : new Intl.DateTimeFormat(LOC[lang], { month: 'short', timeZone: 'UTC' }).format(d)); };

  // 線（区間ごとに最小・最大を残して間引き）
  const bucket = Math.max(1, Math.floor(span / (pw * 1.2)));
  let path = '';
  for (let i = i0; i < n; i += bucket) {
    let mn = i, mx = i;
    for (let k = i; k < Math.min(n, i + bucket); k++) { if (a[k] < a[mn]) mn = k; if (a[k] > a[mx]) mx = k; }
    for (const k of mn < mx ? [mn, mx] : mn > mx ? [mx, mn] : [mn]) if (a[k] != null) path += (path ? 'L' : 'M') + X(k).toFixed(1) + ' ' + Y(a[k]).toFixed(1);
  }
  const area = path + `L${X(n - 1).toFixed(1)} ${pad.t + ph}L${X(i0).toFixed(1)} ${pad.t + ph}Z`;
  const yb1 = Y(P * (1 + tol)), yb2 = Y(P * (1 - tol)), yP = Y(P);
  const col = { up: 'var(--up)', down: 'var(--down)', flat: 'var(--flat)' };
  const mk = R.past.filter(g => g.rep >= i0).map(g => {
    const f = st.focus === g.rep;
    return `<circle cx="${X(g.rep).toFixed(1)}" cy="${Y(g.price).toFixed(1)}" r="${f ? 9 : 6}" fill="${col[g.phase]}" stroke="var(--paper)" stroke-width="${f ? 3 : 2}"/>`;
  }).join('');
  const og = R.ongoing && R.ongoing.e >= i0 ? `<path d="M${X(Math.max(i0, R.ongoing.s)).toFixed(1)} ${yP.toFixed(1)}H${X(n - 1).toFixed(1)}" stroke="var(--ink)" stroke-width="5" stroke-linecap="round" opacity=".35"/>` : '';
  const selM = st.sel != null && st.sel >= i0 && a[st.sel] != null ? `<path d="M${X(st.sel).toFixed(1)} ${pad.t}V${pad.t + ph}" stroke="var(--ink)" stroke-dasharray="3 4"/><circle cx="${X(st.sel).toFixed(1)}" cy="${Y(a[st.sel]).toFixed(1)}" r="7" fill="var(--ink)" stroke="var(--paper)" stroke-width="3"/>` : '';
  cv.innerHTML = `
    <defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".28"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
    ${ys.map(v => `<path d="M${pad.l} ${Y(v).toFixed(1)}H${pad.l + pw}" stroke="var(--line)"/><text x="${W - pad.r + 8}" y="${(Y(v) + 4).toFixed(1)}" font-size="12" fill="var(--sub)" class="num">${esc(short(v))}</text>`).join('')}
    ${xs.filter((_, k) => k % xstep === 0).map(i => `<text x="${X(i).toFixed(1)}" y="${H - 6}" font-size="12" fill="var(--sub)" text-anchor="middle">${esc(xLab(i))}</text>`).join('')}
    <rect x="${pad.l}" y="${Math.min(yb1, yb2).toFixed(1)}" width="${pw}" height="${Math.max(2, Math.abs(yb2 - yb1)).toFixed(1)}" fill="var(--accent)" opacity=".22"/>
    <path d="${area}" fill="url(#ag)"/>
    <path d="${path}" fill="none" stroke="var(--ink)" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M${pad.l} ${yP.toFixed(1)}H${pad.l + pw}" stroke="var(--accent)" stroke-width="2" stroke-dasharray="6 5"/>
    <rect x="${W - pad.r + 2}" y="${(yP - 11).toFixed(1)}" width="${pad.r - 4}" height="22" rx="11" fill="var(--accent)"/>
    <text x="${W - pad.r / 2}" y="${(yP + 4).toFixed(1)}" font-size="12" font-weight="700" fill="#2e2548" text-anchor="middle" class="num">${esc(short(P))}</text>
    ${og}${mk}${selM}`;
}
const drawRO = new ResizeObserver(() => drawChart()); drawRO.observe(cv);

function nearestIdx(ev) {
  const r = ov.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
  const { i0, n, pad, pw } = geo;
  const i = Math.round(i0 + (x - pad.l) / pw * (n - 1 - i0));
  return { i: Math.max(i0, Math.min(n - 1, i)), x, y };
}
function hitMarker(x, y) {
  let best = null, bd = 16;
  for (const g of R.past) { if (g.rep < geo.i0) continue; const d = Math.hypot(geo.X(g.rep) - x, geo.Y(g.price) - y); if (d < bd) { bd = d; best = g; } }
  return best;
}
ov.addEventListener('pointermove', ev => {
  if (!geo) return;
  const { i, x, y } = nearestIdx(ev); const a = D[st.cur];
  if (a[i] == null) return;
  const g = hitMarker(x, y);
  const px = geo.X(i), py = geo.Y(a[i]);
  ov.innerHTML = `<path d="M${px.toFixed(1)} ${geo.pad.t}V${geo.H - geo.pad.b}" stroke="var(--sub)" stroke-width="1"/><circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="5" fill="var(--accent)" stroke="var(--paper)" stroke-width="2"/>`;
  tip.style.display = 'block';
  tip.style.left = Math.max(70, Math.min(geo.W - 70, px)) + 'px'; tip.style.top = Math.max(40, py) + 'px';
  tip.textContent = g ? `${jpDate(msOf(g.rep))} · ${t(g.phase)} · ${fmt(g.price)}` : `${jpDate(msOf(i))}  ${fmt(a[i])}`;
});
ov.addEventListener('pointerleave', () => { ov.innerHTML = ''; tip.style.display = 'none'; });
ov.addEventListener('click', ev => {
  if (!geo) return;
  const { i, x, y } = nearestIdx(ev); const g = hitMarker(x, y);
  if (g) focusGroup(g.rep); else selectDay(i);
});

function selectDay(i) {
  st.sel = i; drawChart();
  const a = D[st.cur], ms = msOf(i);
  const pre = i >= PHASE_DAYS ? a[i] / a[i - PHASE_DAYS] - 1 : null;
  const w = st.win === 'period' ? 0 : +st.win;
  const L = links(ms - w * DAY, ms + w * DAY, ms);
  $('#sel').innerHTML = `<div class="lhd" style="margin-bottom:6px"><div><p class="tk-k">${esc(t('selK'))}</p><h3>${esc(jpDate(ms))}　<span class="num">${esc(fmt(a[i]))}</span></h3>
    <p class="small" style="margin:2px 0 0">${esc(t('selMeta', { n: nloc(elapsed(ms)), ym: ymText(ms), p: pct(pre) }))}</p></div>
    <div class="chips"><button type="button" id="sel-go">${esc(t('selGo'))}</button><button type="button" id="sel-x">${esc(t('close'))}</button></div></div>${linkBlock(L)}`;
  $('#sel-go').onclick = () => { setTarget(Math.round(a[i])); showFound(true); };
  $('#sel-x').onclick = () => { st.sel = null; $('#sel').innerHTML = ''; drawChart(); };
}

/* ===== 描画：一覧 ===== */
function visible() {
  const arr = R.past.filter(g => st.phase === 'all' || g.phase === st.phase);
  return st.sortNew ? arr.slice().reverse() : arr;
}
function card(g) {
  const ms = msOf(g.rep), L = links(...windowOf(g), ms), on = st.cmp.includes(g.rep);
  const days = g.e - g.s + 1;
  return `<article class="tk ph-${g.phase}${st.focus === g.rep ? ' hl' : ''}" id="g${g.rep}">
    <div class="tk-main">
      <div class="tags"><span class="tag ${g.phase}">${esc(t(g.phase))}</span>${g.first ? `<span class="tag b">${esc(t('firstB'))}</span>` : ''}${g.latest ? `<span class="tag b">${esc(t('latestB'))}</span>` : ''}</div>
      <h3>${esc(jpDate(ms))} <small>${esc(t('yuki'))}</small></h3>
      <p class="ago">${tE('agoCard', { n: nloc(elapsed(ms)), ym: ymText(ms) })}</p>
      <details class="more-d"><summary><span class="num">${esc(fmt(g.price))}</span><span>${esc(t('detail'))}</span></summary>
      <dl class="dl num">
        <div><dt>${esc(t('dPrice'))}</dt><dd>${esc(fmt(g.price))} <span class="small">${esc(pct(g.diff))}</span></dd></div>
        <div><dt>${esc(t('dSpan'))}</dt><dd>${esc(md(msOf(g.s)))}${days > 1 ? '–' + esc(md(msOf(g.e))) : ''} (${esc(t('days', { n: days }))})</dd></div>
        <div><dt>${esc(t('dPre'))}</dt><dd>${esc(pct(g.pre))}</dd></div>
        <div><dt>${esc(t('dPost'))}</dt><dd>${esc(pct(g.post))}</dd></div>
      </dl></details>
    </div>
    <div class="tk-stub">${linkBlock(L)}</div>
    <div class="tk-ft"><label><input type="checkbox" data-cmp="${g.rep}"${on ? ' checked' : ''}> ${esc(t('compare'))}</label><button class="link" type="button" data-go="${g.rep}">${esc(t('toChart'))}</button></div>
  </article>`;
}
function renderList() {
  if (LKS.size > 400) LKS.clear();
  const arr = visible();
  const first = R.past[0], last = R.past[R.past.length - 1];
  $('#ls-sum').textContent = R.past.length
    ? t('sumHit', { p: fmt(R.P), t: st.tol, n: R.past.length, a: jpDate(msOf(first.rep)), b: jpDate(msOf(last.rep)) })
    : t('sumMiss', { p: fmt(R.P), t: st.tol });
  $('#ongoing').textContent = R.ongoing ? t('ongoing', { d: jpDate(msOf(R.ongoing.s)) }) : '';
  $('#list').innerHTML = arr.length ? arr.slice(0, st.show).map(card).join('')
    : `<div class="empty">${esc(R.past.length ? t('emptyPhase') : t('emptyAll'))}</div>`;
  const mb = $('#morebtn'); mb.hidden = arr.length <= st.show; mb.textContent = t('more', { n: arr.length - st.show });
  document.querySelectorAll('#flt [data-p]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.p === st.phase)));
  $('#sortb').textContent = st.sortNew ? t('sortNew') : t('sortOld');
}
function focusGroup(rep) {
  st.focus = rep;
  const g = R.past.find(x => x.rep === rep); if (!g) return;
  if (st.phase !== 'all' && st.phase !== g.phase) st.phase = 'all';
  const pos = visible().findIndex(x => x.rep === rep); if (pos >= st.show) st.show = pos + 1;
  renderList(); drawChart();
  const el = document.getElementById('g' + rep); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

/* ===== 描画：くらべる ===== */
function spark(g) {
  const a = D[st.cur], s = Math.max(0, g.rep - 90), e = Math.min(a.length - 1, g.rep + 90);
  let lo = Infinity, hi = -Infinity; for (let i = s; i <= e; i++) { lo = Math.min(lo, a[i]); hi = Math.max(hi, a[i]); }
  const W = 300, H = 110, X = i => 6 + (i - s) / (e - s) * (W - 12), Y = v => 8 + (hi - v) / (hi - lo || 1) * (H - 16);
  let d = ''; for (let i = s; i <= e; i++) d += (d ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(a[i]).toFixed(1);
  const col = { up: 'var(--up)', down: 'var(--down)', flat: 'var(--flat)' }[g.phase];
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="${esc(t('sparkAria'))}"><path d="M0 ${Y(R.P).toFixed(1)}H${W}" stroke="var(--accent)" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/><path d="${d}" fill="none" stroke="${col}" stroke-width="2.5" vector-effect="non-scaling-stroke"/><path d="M${X(g.rep).toFixed(1)} ${Y(g.price).toFixed(1)}h0" stroke="${col}" stroke-width="11" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}
function renderCmp() {
  const gs = st.cmp.map(r => R.past.find(g => g.rep === r)).filter(Boolean);
  $('#cmp').innerHTML = gs.length ? gs.map(g => {
    const ms = msOf(g.rep), L = links(...windowOf(g), ms);
    return `<div class="cc ph-${g.phase}"><div class="hd2 tk-main"><span class="tag ${g.phase}">${esc(t(g.phase))}</span><h3>${esc(jpDate(ms))}</h3>
      <p class="small" style="margin:0">${esc(t('ago2', { n: nloc(elapsed(ms)) }))} · <span class="num">${esc(fmt(g.price))}</span></p></div>
      ${spark(g)}<p class="small" style="margin:2px 18px 0">${esc(t('spark'))}</p>
      <div class="bd"><dl class="dl num"><div><dt>${esc(t('dPre'))}</dt><dd>${esc(pct(g.pre))}</dd></div><div><dt>${esc(t('dPost'))}</dt><dd>${esc(pct(g.post))}</dd></div></dl>${linkBlock(L)}</div></div>`;
  }).join('') : `<div class="empty">${esc(st.cmpNone ? t('cpNone') : t('cpEmpty'))}</div>`;
}

/* ===== 言語 ===== */
function applyLang() {
  document.documentElement.lang = lang;
  document.title = t('docTitle');
  document.querySelectorAll('[data-i]').forEach(el => { el.textContent = t(el.dataset.i); });
  document.querySelectorAll('[data-ia]').forEach(el => el.setAttribute('aria-label', t(el.dataset.ia)));
  $('#lang').value = lang;
  priceLabel();
  if (D) renderAll();
}
function priceLabel() {
  $('#f-price-l').textContent = t('fPrice', { c: st.cur.toUpperCase() });
  $('#f-price').placeholder = t('pricePh', { e: EX[st.cur] });
}
function renderSrc() {
  const S = D.histSrc, a = (u, x) => u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(x)}</a>` : esc(x);
  $('#src').innerHTML = D.mode === 'demo' ? esc(t(S.k)) :
    `${esc(t('ftPast'))}: ${a(S.url, t(S.k))} (${esc(jpDate(D.start))} – ${esc(jpDate(msOf(D.usd.length - 1)))})<br>${esc(t('ftNow'))}: ${a(D.now.url, nowSrc())}<br>${esc(D.fxK.map(k => t(k)).join(''))}`;
  const dl = $('#demo-link'); dl.textContent = D.mode === 'demo' ? t('demoBack') : t('demoGo'); dl.href = D.mode === 'demo' ? '#' : '#demo';
}
function renderAll() {
  renderNotice(); renderSrc(); renderHero(); renderList(); renderCmp(); drawChart();
  if (st.sel != null) selectDay(st.sel);
  if (!$('#found').hidden) showFound(false);
}

/* ===== 操作 ===== */
function run() {
  R = search(target(), st.cur, st.tol / 100);
  st.cmp = st.cmp.filter(r => R.past.some(g => g.rep === r)); st.cmpNone = false;
  st.show = 24; st.focus = null;
  renderHero(); renderList(); renderCmp(); drawChart();
  $('#f-price').value = Math.round(target()).toLocaleString('en-US');
  priceLabel();
}
function setTarget(v) { st.target = v; st.cmp = []; run(); }

// 検索後のフィードバック：結果の件数を出し、きっぷ一覧へスクロール
let foundTimer = null;
function showFound(scroll, err) {
  const box = $('#found'), tx = $('#found-t'), go = $('#found-go');
  box.hidden = false; box.style.animation = 'none'; void box.offsetWidth; box.style.animation = '';
  if (err) { tx.textContent = t('badPrice', { e: EX[st.cur] }); go.hidden = true; return; }
  tx.textContent = R.past.length ? t('found', { p: fmt(R.P), t: st.tol, n: R.past.length }) : t('foundNone', { p: fmt(R.P), t: st.tol });
  go.hidden = !R.past.length;
  const ht = $('#hero-ticket'); ht.classList.remove('flash'); void ht.offsetWidth; ht.classList.add('flash');
  clearTimeout(foundTimer);
  if (scroll && R.past.length) foundTimer = setTimeout(() => $('#ls-h').scrollIntoView({ behavior: 'smooth', block: 'start' }), 900);
}
$('#found-go').addEventListener('click', () => $('#ls-h').scrollIntoView({ behavior: 'smooth', block: 'start' }));

document.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => {
  if (!D || st.cur === b.dataset.cur) return;
  const to = b.dataset.cur;
  if (st.target != null && D.now[st.cur] && D.now[to]) st.target = st.target * D.now[to] / D.now[st.cur];
  st.cur = to; LS.set('cur2', st.cur); st.cmp = []; syncSeg();
  run();
  if (st.sel != null) selectDay(st.sel);
  if (!$('#found').hidden) showFound(false);
}));
function syncSeg() { document.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cur === st.cur))); }
$('#lang').addEventListener('change', e => { lang = e.target.value; LS.set('lang', lang); applyLang(); });

$('#ctl').addEventListener('submit', ev => {
  ev.preventDefault(); if (!D) return;
  const v = parseFloat($('#f-price').value.replace(/[,，$¥￥₩円원\s]/g, ''));
  if (!(v > 0)) { showFound(false, true); $('#f-price').focus(); return; }
  setTarget(v); showFound(true);
});
$('#f-now').addEventListener('click', () => { if (D) { setTarget(null); showFound(true); } });
$('#f-tol').addEventListener('change', e => { st.tol = +e.target.value; LS.set('tol', st.tol); if (D) { run(); if (!$('#found').hidden) showFound(false); } });
$('#f-win').addEventListener('change', e => { st.win = e.target.value; LS.set('win', st.win); if (D) { renderList(); renderCmp(); if (st.sel != null) selectDay(st.sel); } });
$('#f-user').addEventListener('input', e => {
  const u = e.target.value.trim().replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, '').replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 15);
  st.user = u; LS.set('user', u); if (D) { renderList(); renderCmp(); if (st.sel != null) selectDay(st.sel); }
});
$('#rng').addEventListener('click', e => {
  const b = e.target.closest('button[data-r]'); if (!b) return;
  st.range = b.dataset.r; document.querySelectorAll('#rng button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); drawChart();
});
$('#logc').addEventListener('change', e => { st.log = e.target.checked; drawChart(); });
$('#flt').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !D) return;
  if (b.dataset.p) { st.phase = b.dataset.p; st.show = 24; }
  if (b.dataset.s) st.sortNew = !st.sortNew;
  renderList();
});
$('#morebtn').addEventListener('click', () => { st.show += 24; renderList(); });
$('#list').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) { focusGroup(+b.dataset.go); $('#ch-h').scrollIntoView({ behavior: 'smooth' }); } });
$('#list').addEventListener('change', e => {
  const c = e.target.closest('[data-cmp]'); if (!c) return;
  const r = +c.dataset.cmp;
  if (c.checked) { st.cmp.push(r); if (st.cmp.length > MAX_CMP) st.cmp.shift(); } else st.cmp = st.cmp.filter(x => x !== r);
  st.cmpNone = false; renderList(); renderCmp();
});
$('#auto-cmp').addEventListener('click', () => {
  if (!R) return;
  const up = [...R.past].reverse().find(g => g.phase === 'up'), dn = [...R.past].reverse().find(g => g.phase === 'down');
  st.cmp = [up, dn].filter(Boolean).map(g => g.rep); st.cmpNone = !st.cmp.length;
  renderList(); renderCmp();
});
$('#clr-cmp').addEventListener('click', () => { st.cmp = []; st.cmpNone = false; if (R) { renderList(); renderCmp(); } });
$('#share-copy').addEventListener('click', async e => {
  const b = e.currentTarget;
  try { await navigator.clipboard.writeText(b.dataset.text || ''); b.textContent = t('copied'); } catch (err) { b.textContent = t('copyFail'); }
  setTimeout(() => { b.textContent = t('copy'); }, 1800);
});
window.addEventListener('hashchange', () => { if (location.hash === '#demo' || (D && D.mode === 'demo')) location.reload(); });

/* ===== 起動 ===== */
(async () => {
  const nl = (navigator.language || 'ja').toLowerCase();
  lang = LS.get('lang', nl.startsWith('ko') ? 'ko' : nl.startsWith('ja') ? 'ja' : nl.startsWith('en') ? 'en' : 'ja');
  if (!I18N[lang]) lang = 'ja';
  $('#f-tol').value = String(st.tol); $('#f-win').value = st.win; $('#f-user').value = st.user; syncSeg();
  applyLang();
  try { await load(); } catch (e) { makeDemo('demoErr'); }
  if (D.now[st.cur] == null) { st.cur = 'usd'; syncSeg(); }
  $('#demo-link').addEventListener('click', ev => { if (D.mode === 'demo') { ev.preventDefault(); location.hash = ''; location.reload(); } });
  renderNotice(); renderSrc();
  run();
})();
}
