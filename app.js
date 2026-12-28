'use strict';

// ================= 常數 =================
const CATS = [
  ['餐飲', '🍜'], ['超商', '🏪'], ['日用品', '🧻'], ['交通', '🚇'], ['停車', '🅿️'], ['購物', '🛍️'],
  ['娛樂', '🎬'], ['訂閱', '🔁'], ['居家', '🏠'], ['醫療', '💊'], ['社交', '🎁'], ['寵物', '🐱'], ['其他', '📦'], ['信用卡帳單', '💳'],
];
const EMO = Object.fromEntries(CATS);
const SOURCES = { applepay: 'Apple Pay', cash: '現金', linepay: 'LINE Pay', jkopay: '街口', card: '信用卡', manual: '手動', import: '匯入', other: '其他' };
const ADD_SOURCES = ['cash', 'linepay', 'jkopay', 'card', 'other'];
const KINDS = ['訂閱', '年費', '分期', '其他固定'];

// ================= 小工具 =================
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n || 0).toLocaleString('en-US');
const sum = (a) => a.reduce((s, x) => s + (Number(x) || 0), 0);
const pad = (n) => String(n).padStart(2, '0');
const ymNow = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const nowLocal = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
// 記一筆的預設時間：看的是本月就用現在；看的是別的月份就用那個月的最後一天中午
const defaultAddDate = () => {
  const now = nowLocal();
  if (!state.month || state.month === now.slice(0, 7)) return now;
  const [y, m] = state.month.split('-').map(Number);
  return `${state.month}-${pad(new Date(y, m, 0).getDate())}T12:00`;
};
const toLocalInput = (s) => String(s || '').replace(' ', 'T').slice(0, 16);
const fromLocalInput = (s) => String(s || '').replace('T', ' ');
const addMonth = (ym, n) => { let [y, m] = ym.split('-').map(Number); m += n - 1; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12 + 1; return `${y}-${pad(m)}`; };
const daysIn = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
const monthLabel = (ym) => `${ym.slice(0, 4)} 年 ${Number(ym.slice(5))} 月`;
const parseNum = (v) => { const m = String(v ?? '').replace(/,/g, '').match(/\d+(\.\d+)?/); return m ? Math.round(Number(m[0])) : 0; };
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
function dayLabel(dateStr) {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((today - dt) / 86400000);
  const base = `${m}/${d}（${WEEK[dt.getDay()]}）`;
  return diff === 0 ? `今天 ${base}` : diff === 1 ? `昨天 ${base}` : base;
}
const shortWhen = (s) => { const d = String(s || ''); return `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} ${d.slice(11, 16)}`; };

// ================= 狀態 =================
const state = {
  cfg: JSON.parse(localStorage.getItem('myfin:cfg') || 'null'),
  month: ymNow(),
  tab: 'home',
  data: null,
  offline: false,
  listFilter: '',
};

// ================= API =================
let busy = 0;
function setBusy(d) { busy += d; $('#loading').hidden = busy <= 0; }

async function api(action, payload = {}, cfg = state.cfg) {
  setBusy(1);
  try {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // text/plain 可避開 CORS 預檢
      body: JSON.stringify({ ...payload, action, token: cfg.token }),
    });
    const j = await res.json();
    if (!j.ok) throw new Error(j.error || '伺服器錯誤');
    return j;
  } finally {
    setBusy(-1);
  }
}

async function load(month = state.month, { silent = false } = {}) {
  state.month = month;
  const cacheKey = `myfin:cache:${month}`;
  if (!state.data || state.data.month !== month) {
    const cached = localStorage.getItem(cacheKey);
    state.data = cached ? JSON.parse(cached) : null;
    render();
  }
  try {
    const d = await api('month', { month });
    if (state.month !== month) return; // 使用者已經切到別的月份
    state.data = d;
    state.offline = false;
    localStorage.setItem(cacheKey, JSON.stringify(d));
  } catch (e) {
    state.offline = true;
    if (!silent) toast(`讀取失敗：${e.message}`);
  }
  render();
}

// 寫入後重新讀取
async function mutate(action, payload, okMsg) {
  try {
    const r = await api(action, payload);
    if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg);
    await load(state.month, { silent: true });
    return r;
  } catch (e) {
    toast(`失敗：${e.message}`);
    throw e;
  }
}

// ================= 計算 =================
function compute(d) {
  const m = d.month;
  const fixedItems = d.recurring.filter((r) => r.startMonth <= m && (!r.endMonth || m <= r.endMonth));
  const fixed = sum(fixedItems.map((r) => r.monthly));
  const variable = sum(d.transactions.map((t) => t.myShare));
  const total = fixed + variable;
  const now = ymNow();
  const days = daysIn(m);
  const isCurrent = m === now;
  const today = isCurrent ? new Date().getDate() : days;
  // 預估月底：大筆一次性消費（≥3,000）不拿來外推，只把日常小額照目前速度推算
  const big = sum(d.transactions.filter((t) => t.myShare >= 3000).map((t) => t.myShare));
  const projection = isCurrent ? fixed + big + ((variable - big) / today) * days : total;
  const daysLeft = isCurrent ? days - today + 1 : 0;
  const byCat = {};
  d.transactions.forEach((t) => { if (t.myShare) byCat[t.category] = (byCat[t.category] || 0) + t.myShare; });
  fixedItems.forEach((r) => { byCat[r.category] = (byCat[r.category] || 0) + r.monthly; });
  const owed = sum(d.receivables.filter((r) => !r.settled).map((r) => r.amount));
  return { fixedItems, fixed, variable, total, projection, isCurrent, today, days, daysLeft, byCat, owed, future: m > now };
}

// ================= 畫面 =================
function render() {
  const view = $('#view');
  const ready = !!state.cfg;
  $('#tabs').hidden = !ready;
  $('#fab').hidden = !ready || state.tab === 'settings';
  if (!ready) { view.innerHTML = setupView(); return; }
  $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === state.tab));
  const pend = state.data?.pending?.length || 0;
  const homeBtn = $('#tabs [data-tab=home]');
  homeBtn.querySelector('.badge')?.remove();
  if (pend) homeBtn.insertAdjacentHTML('beforeend', `<i class="badge">${pend}</i>`);

  if (state.tab === 'settings') { view.innerHTML = settingsView(); return; }
  if (!state.data) { view.innerHTML = header() + `<div class="empty">${state.offline ? '無法連線，請檢查設定' : '載入中…'}</div>`; return; }
  const v = ({ home: homeView, list: listView, fixed: fixedView }[state.tab]) || homeView;
  view.innerHTML = v();
}

function header(title = 'MyFin') {
  return `
  <div class="top">
    <h1>${title}</h1>
    <div class="month-switch">
      <button data-act="month" data-d="-1" aria-label="上個月">‹</button>
      <span data-act="refresh">${monthLabel(state.month)}</span>
      <button data-act="month" data-d="1" aria-label="下個月">›</button>
    </div>
  </div>
  ${state.offline ? '<div class="offline">目前離線，顯示的是上次的資料</div>' : ''}`;
}

function txRow(t) {
  const tags = [];
  if (t.status === 'pending') tags.push('<span class="tag pending">待確認</span>');
  if (t.installmentMonths) tags.push(`<span class="tag">分期 ${t.installmentMonths} 期</span>`);
  else if (t.myShare !== t.amount) tags.push('<span class="tag split">分帳</span>');
  const sub = [shortWhen(t.date).split(' ')[1], SOURCES[t.source] || t.source, t.note].filter(Boolean).join(' · ');
  const amt = t.installmentMonths
    ? `${fmt(t.amount)}<small>攤到固定支出</small>`
    : t.myShare !== t.amount ? `${fmt(t.myShare)}<small>共 ${fmt(t.amount)}</small>` : fmt(t.amount);
  return `
  <button class="tx" data-act="openTx" data-id="${t.id}">
    <span class="ico">${EMO[t.category] || '📦'}</span>
    <span style="min-width:0"><div class="m">${esc(t.merchant || t.category)}${tags.join('')}</div><div class="sub">${esc(sub)}</div></span>
    <span class="a num">${amt}</span>
  </button>`;
}

function homeView() {
  const d = state.data, c = compute(d);
  const pct = d.budget ? (c.total / d.budget) * 100 : 0;
  const cls = pct > 100 ? 'bad' : pct > 80 ? 'warn' : '';
  const left = d.budget - c.total;
  let status;
  if (c.future) status = '這個月還沒開始';
  else if (left < 0) status = `<span class="status bad">已超支 ${fmt(-left)}</span>`;
  else if (c.isCurrent) status = `還可以花 <b class="num">${fmt(left)}</b>，剩 ${c.daysLeft} 天，每天約 <b class="num">${fmt(left / c.daysLeft)}</b>`;
  else status = `比預算少花 <b class="num">${fmt(left)}</b> 👍`;
  const projLine = c.isCurrent && c.today >= 3
    ? `<div class="proj-line">照目前速度，月底約 <b class="num" style="color:${c.projection > d.budget ? 'var(--bad)' : 'inherit'}">${fmt(c.projection)}</b></div>` : '';
  const projMark = c.isCurrent && c.today >= 3 && d.budget ? `<span class="proj" style="left:${Math.min(99, (c.projection / d.budget) * 100)}%"></span>` : '';

  const pending = d.pending || [];
  const pendingCard = pending.length ? `
  <div class="card">
    <h2>待確認 <small>${pending.length} 筆不認得的商店</small></h2>
    ${pending.slice(0, 6).map((t) => `
      <div class="pending-item">
        <div class="head"><b>${esc(t.merchant || '(沒有商店名稱)')}</b><b class="num">${fmt(t.amount)}</b></div>
        <div class="when">${shortWhen(t.date)} · ${esc(SOURCES[t.source] || t.source)} <button class="link" data-act="openTx" data-id="${t.id}">詳細／分帳</button></div>
        <div class="chips">${CATS.filter(([n]) => n !== '其他').map(([n, e]) => `<button class="chip" data-act="quickCat" data-id="${t.id}" data-cat="${n}">${e} ${n}</button>`).join('')}<button class="chip" data-act="quickCat" data-id="${t.id}" data-cat="其他">📦 其他</button></div>
      </div>`).join('')}
    ${pending.length > 6 ? `<p class="hint">還有 ${pending.length - 6} 筆</p>` : ''}
  </div>` : '';

  const cats = Object.entries(c.byCat).sort((a, b) => b[1] - a[1]);
  const maxCat = cats[0]?.[1] || 1;
  const catCard = cats.length ? `
  <div class="card">
    <h2>分類</h2>
    ${cats.map(([n, v]) => `
      <div class="cat-row" data-act="filterCat" data-cat="${esc(n)}">
        <span class="emo">${EMO[n] || '📦'}</span>
        <span><div class="name">${esc(n)}</div><div class="mini"><i style="width:${(v / maxCat) * 100}%"></i></div></span>
        <span class="amt num">${fmt(v)}</span>
      </div>`).join('')}
  </div>` : '';

  const recent = [...d.transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const recentCard = `
  <div class="card">
    <h2>最近消費 ${d.transactions.length > 5 ? '<button class="link" data-act="tab" data-tab="list">看全部</button>' : ''}</h2>
    ${recent.length ? recent.map(txRow).join('') : '<div class="empty">這個月還沒有消費紀錄<br>用 Apple Pay 付款會自動出現在這裡</div>'}
  </div>`;

  return `${header()}
  <div class="card hero">
    <div class="label">本月花費</div>
    <div class="big num">${fmt(c.total)} <small>/ ${fmt(d.budget)}</small></div>
    <div class="bar ${cls}"><i style="width:${Math.min(100, pct)}%"></i>${projMark}</div>
    <div class="status">${status}</div>
    ${projLine}
    <div class="split3">
      <div>日常消費<b class="num">${fmt(c.variable)}</b></div>
      <div>固定支出<b class="num">${fmt(c.fixed)}</b></div>
      <div>消費筆數<b class="num">${d.transactions.length}</b></div>
    </div>
  </div>
  ${pendingCard}${catCard}${recentCard}`;
}

function listView() {
  const d = state.data;
  const used = [...new Set(d.transactions.map((t) => t.category))];
  const f = state.listFilter;
  const txs = d.transactions.filter((t) => !f || t.category === f).sort((a, b) => b.date.localeCompare(a.date));
  const groups = {};
  txs.forEach((t) => { (groups[t.date.slice(0, 10)] ||= []).push(t); });
  const chips = `<div class="chips scroll">
    <button class="chip ${!f ? 'on' : ''}" data-act="filterCat" data-cat="">全部</button>
    ${CATS.filter(([n]) => used.includes(n)).map(([n, e]) => `<button class="chip ${f === n ? 'on' : ''}" data-act="filterCat" data-cat="${n}">${e} ${n}</button>`).join('')}
  </div>`;
  const body = Object.keys(groups).length
    ? Object.entries(groups).map(([day, list]) => `
      <div class="day-head"><span>${dayLabel(day)}</span><span class="num">${fmt(sum(list.map((t) => t.myShare)))}</span></div>
      <div class="card" style="padding:4px 16px">${list.map(txRow).join('')}</div>`).join('')
    : '<div class="empty">沒有紀錄</div>';
  const total = sum(txs.map((t) => t.myShare));
  return `${header('明細')}${chips}<p class="hint" style="margin:0 4px">${txs.length} 筆，我的花費 <b class="num">${fmt(total)}</b>（不含固定支出）</p>${body}`;
}

function splitView() {
  const d = state.data;
  const open = d.receivables.filter((r) => !r.settled);
  const byPerson = {};
  open.forEach((r) => { (byPerson[r.person] ||= []).push(r); });
  const people = Object.entries(byPerson).sort((a, b) => sum(b[1].map((r) => r.amount)) - sum(a[1].map((r) => r.amount)));
  const settled = d.receivables.filter((r) => r.settled);
  const recvRow = (r) => `
    <div class="recv">
      <span class="d">${esc(r.merchant || '消費')} · ${shortWhen(r.date).split(' ')[0]}</span>
      <span style="display:flex;gap:8px;align-items:center;flex:none"><b class="num">${fmt(r.amount)}</b>
      ${r.settled ? `<button class="btn small ghost" data-act="settle" data-id="${r.id}" data-v="0">復原</button>` : `<button class="btn small" data-act="settle" data-id="${r.id}" data-v="1">已收</button>`}</span>
    </div>`;
  return `${header('分帳')}
  <div class="card">
    <h2>還沒還你的 <small class="num">共 ${fmt(sum(open.map((r) => r.amount)))}</small></h2>
    ${people.length ? people.map(([p, list]) => `
      <div class="person">
        <div class="ph"><b>${esc(p)}</b><span><b class="num">${fmt(sum(list.map((r) => r.amount)))}</b>
        ${list.length > 1 ? `<button class="link" style="margin-left:8px" data-act="settlePerson" data-p="${esc(p)}">全部已收</button>` : ''}</span></div>
        ${list.map(recvRow).join('')}
      </div>`).join('') : '<div class="empty">沒有人欠你錢 🎉<br><span class="hint">點任何一筆消費 →「分帳」就能記錄誰要還你</span></div>'}
  </div>
  ${settled.length ? `<div class="card"><h2>這個月已收回</h2>${settled.map((r) => recvRow({ ...r, merchant: `${r.person} · ${r.merchant}` })).join('')}</div>` : ''}
  <p class="hint" style="margin:0 4px">分帳的消費只把「你自己那份」算進花費；朋友還錢時按「已收」，不會被當成收入。</p>`;
}

function fixedView() {
  const d = state.data, m = state.month;
  const items = [...d.recurring].sort((a, b) => b.monthly - a.monthly);
  const active = (r) => r.startMonth <= m && (!r.endMonth || m <= r.endMonth);
  const total = sum(items.filter(active).map((r) => r.monthly));
  const row = (r) => {
    let sub = r.kind;
    if (r.kind === '年費') sub += ` · 一年 ${fmt(r.monthly * 12)}`;
    if (r.endMonth) sub += ` · 到 ${r.endMonth.replace('-', '/')}`;
    if (!active(r)) sub += r.startMonth > m ? ' · 尚未開始' : ' · 已結束';
    return `
    <button class="tx" data-act="openRecurring" data-id="${r.id}" style="${active(r) ? '' : 'opacity:.5'}">
      <span class="ico">${EMO[r.category] || '🔁'}</span>
      <span style="min-width:0"><div class="m">${esc(r.name)}</div><div class="sub">${esc(sub)}</div></span>
      <span class="a num">${fmt(r.monthly)}<small>每月</small></span>
    </button>`;
  };
  return `${header('固定支出')}
  <div class="card">
    <h2>本月固定支出 <small class="num">${fmt(total)}</small></h2>
    ${items.length ? items.map(row).join('') : '<div class="empty">還沒有固定支出<br><span class="hint">例如 Netflix、Spotify、手機費、年費、分期付款</span></div>'}
    <button class="btn ghost" data-act="openRecurring">＋ 新增固定支出</button>
  </div>
  <p class="hint" style="margin:0 4px">年費會自動 ÷12、分期會依期數平均攤到每個月。這些通常不是用 Apple Pay 付的，所以要在這裡設定一次。</p>`;
}

function setupView() {
  return `
  <div class="top"><h1>MyFin</h1></div>
  <div class="card">
    <h2>第一次設定</h2>
    <p style="margin:0 0 4px">貼上 Google Apps Script 的網址和 TOKEN（照設定說明做完就會有）。</p>
    ${cfgForm()}
  </div>`;
}

function cfgForm() {
  const c = state.cfg || {};
  return `
    <label class="f">Apps Script 網址</label>
    <input class="in" id="cfgUrl" placeholder="https://script.google.com/macros/s/.../exec" value="${esc(c.url || '')}" autocapitalize="off" autocorrect="off">
    <label class="f">TOKEN</label>
    <input class="in" id="cfgToken" value="${esc(c.token || '')}" autocapitalize="off" autocorrect="off">
    <button class="btn" data-act="saveCfg">連線並儲存</button>`;
}

function settingsView() {
  const d = state.data;
  return `
  <div class="top"><h1>設定</h1></div>
  <div class="card">
    <h2>每月預算</h2>
    <div style="display:flex;gap:8px"><input class="in num" id="budgetIn" inputmode="numeric" value="${d ? d.budget : 40000}"><button class="btn small" data-act="saveBudget" style="flex:none">儲存</button></div>
  </div>
  <div class="card">
    <h2>信用卡帳單對帳</h2>
    <p class="hint">讀取中信電子帳單，找出沒記到的消費（實體刷卡、網購、LINE Pay、街口、訂閱），一鍵補進來。</p>
    <button class="btn" data-act="openStmt">開始對帳</button>
  </div>
  <div class="card">
    <h2>連線</h2>
    ${cfgForm()}
  </div>
  <div class="card">
    <h2>捷徑要用的資料</h2>
    <p class="hint">設定 Apple Pay 自動化和街口捷徑時，需要這兩個值。長按可以拷貝。</p>
    <label class="f">網址</label><div class="code">${esc(state.cfg?.url || '')}</div>
    <label class="f">TOKEN</label><div class="code">${esc(state.cfg?.token || '')}</div>
  </div>
  <p class="hint" style="text-align:center">MyFin 第一階段</p>`;
}

// ================= Sheet（底部彈出視窗） =================
function openSheet(html) {
  const wrap = $('#sheet');
  $('.sheet', wrap).innerHTML = `<div class="grip"></div>${html}`;
  wrap.hidden = false;
  $('.sheet', wrap).scrollTop = 0;
}
function closeSheet() {
  const s = $('#sheet .sheet');
  if (s) { s.style.transition = ''; s.style.transform = ''; }
  $('#sheet').hidden = true;
}

// 往下滑關閉：內容已經捲到最上面時，手指往下拉超過 90px（或快速下滑）就關掉
(function swipeToClose() {
  let y0 = 0, t0 = 0, dy = 0, drag = false, ok = false;
  document.addEventListener('touchstart', (e) => {
    const s = e.target.closest?.('#sheet .sheet');
    ok = !!s && s.scrollTop <= 0 && !e.target.closest('select');
    drag = false; dy = 0; y0 = e.touches[0].clientY; t0 = Date.now();
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!ok) return;
    const s = $('#sheet .sheet');
    dy = e.touches[0].clientY - y0;
    if (!drag) {
      if (dy > 8 && s.scrollTop <= 0) { drag = true; document.activeElement?.blur?.(); }
      else if (dy < -4) { ok = false; return; } // 往上滑＝捲內容，不處理
      else return;
    }
    e.preventDefault();
    s.style.transition = 'none';
    s.style.transform = `translateY(${Math.max(0, dy)}px)`;
  }, { passive: false });
  document.addEventListener('touchend', () => {
    if (!drag) return;
    drag = false;
    const s = $('#sheet .sheet');
    const fast = dy > 40 && dy / (Date.now() - t0) > 0.5;
    s.style.transition = 'transform .2s ease-out';
    if (dy > 90 || fast) {
      s.style.transform = 'translateY(100%)';
      setTimeout(closeSheet, 180);
    } else {
      s.style.transform = '';
    }
  });
})();

const catChips = (sel, group = 'cat') => `<div class="chips" data-group="${group}">${CATS.map(([n, e]) => `<button class="chip ${n === sel ? 'on' : ''}" data-act="pick" data-val="${n}">${e} ${n}</button>`).join('')}</div>`;
const picked = (group) => $(`#sheet .chips[data-group="${group}"] .chip.on`)?.dataset.val || '';

function findTx(id) {
  const d = state.data;
  return d.transactions.find((t) => t.id === id) || (d.pending || []).find((t) => t.id === id);
}

// 「我的份額」：刷卡總額裡算進我花費的部分。按「全部／一半／三分之一」快速帶入，也可以直接打數字
const shareField = (p, amount, share) => `
    <label class="f">我的份額 <span class="hint">（跟別人分攤時，只算我出的部分）</span></label>
    <div style="display:flex;gap:6px;align-items:center">
      <input class="in num" id="${p}Share" inputmode="numeric" placeholder="全部" value="${share && share !== amount ? share : ''}" style="flex:1;min-width:0;width:auto">
      <button class="chip" data-act="share" data-p="${p}" data-f="1">全部</button>
      <button class="chip" data-act="share" data-p="${p}" data-f="2">一半</button>
      <button class="chip" data-act="share" data-p="${p}" data-f="3">⅓</button>
    </div>`;

function openAdd() {
  openSheet(`
    <h3>記一筆 <button data-close>取消</button></h3>
    <input class="in amount-in num" id="addAmt" inputmode="numeric" placeholder="0" autocomplete="off">
    <label class="f">分類</label>${catChips('餐飲')}
    <label class="f">付款方式</label>
    <div class="chips" data-group="src">${ADD_SOURCES.map((s, i) => `<button class="chip ${i === 0 ? 'on' : ''}" data-act="pick" data-val="${s}">${SOURCES[s]}</button>`).join('')}</div>
    <label class="f">商店／說明（可不填）</label>
    <input class="in" id="addMerchant" placeholder="例如：停車場、早餐店">
    <label class="f">時間${state.month !== nowLocal().slice(0, 7) ? `<span class="hint">（正在看 ${monthLabel(state.month)}，預設記在這個月）</span>` : ''}</label>
    <input class="in" id="addDate" type="datetime-local" value="${defaultAddDate()}">
    ${shareField('add')}
    <button class="btn" data-act="saveAdd">儲存</button>`);
  setTimeout(() => $('#addAmt')?.focus(), 250);
}

function openTx(id) {
  const t = findTx(id);
  if (!t) return;
  const instSec = t.installmentMonths
    ? `<p class="hint">已轉成 ${t.installmentMonths} 期，每月約 ${fmt(t.amount / t.installmentMonths)} 計入「固定支出」。要取消請到固定支出刪掉那一筆。</p>`
    : t.myShare !== t.amount ? '<p class="hint">有分攤的消費不能轉分期</p>'
    : `<div style="display:flex;gap:8px;align-items:center;margin-top:8px"><input class="in num" id="instMonths" inputmode="numeric" placeholder="期數，例如 12" style="flex:1"><button class="btn small" data-act="installment" data-id="${id}" style="flex:none">轉成分期</button></div>`;
  openSheet(`
    <h3>消費明細 <button data-close>關閉</button></h3>
    <label class="f">金額</label>
    <input class="in num" id="txAmt" inputmode="numeric" value="${t.amount}">
    ${shareField('tx', t.amount, t.myShare)}
    <label class="f">商店</label>
    <input class="in" id="txMerchant" value="${esc(t.merchant)}">
    <label class="f">分類</label>${catChips(t.status === 'pending' ? '' : t.category)}
    <label class="check"><input type="checkbox" id="txRemember" checked> 以後這家店都自動歸到這個分類</label>
    <label class="f">備註</label>
    <input class="in" id="txNote" value="${esc(t.note)}" placeholder="例如：跟同事聚餐">
    <label class="f">時間</label>
    <input class="in" id="txDate" type="datetime-local" value="${toLocalInput(t.date)}">
    <p class="hint">來源：${esc(SOURCES[t.source] || t.source)}${t.card ? ` · ${esc(t.card)}` : ''}</p>
    <button class="btn" data-act="saveTx" data-id="${id}">儲存</button>
    <div class="section"><b>分期付款</b>${instSec}</div>
    <button class="btn danger" data-act="deleteTx" data-id="${id}">🗑 刪除這筆</button>`);
}

function openSplit(id) {
  const t = findTx(id);
  if (!t) return;
  const existing = state.data.receivables.filter((r) => r.txId === id);
  const names = [...new Set(state.data.receivables.map((r) => r.person))];
  splitState = {
    id, total: t.amount,
    people: existing.length ? existing.map((r) => ({ person: r.person, amount: r.amount, settled: r.settled })) : [{ person: '', amount: 0 }],
    custom: existing.length > 0,
  };
  if (!existing.length) evenSplit();
  openSheet(`
    <h3>分帳 <button data-act="openTx" data-id="${id}">返回</button></h3>
    <p class="hint">${esc(t.merchant)} · 你先付了 <b class="num">${fmt(t.amount)}</b></p>
    <label class="f">總共幾個人（含你）</label>
    <div class="stepper"><button data-act="splitN" data-d="-1">−</button><b id="splitN">${splitState.people.length + 1}</b><button data-act="splitN" data-d="1">＋</button>
      <button class="link" data-act="splitEven" style="margin-left:auto">平分</button></div>
    <label class="f">誰要還你多少</label>
    <div id="splitPeople"></div>
    <datalist id="nameList">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
    <p style="margin:14px 0 0">你自己的份額：<b class="num" id="splitMine"></b></p>
    <button class="btn" data-act="saveSplit">儲存分帳</button>
    ${existing.length ? '<button class="btn danger" data-act="clearSplit">取消分帳（全部算我的）</button>' : ''}`);
  renderSplitPeople();
}

let splitState = null;
function evenSplit() {
  const n = splitState.people.length + 1;
  const each = Math.round(splitState.total / n);
  splitState.people.forEach((p) => { p.amount = each; });
  splitState.custom = false;
}
function renderSplitPeople() {
  $('#splitN').textContent = splitState.people.length + 1;
  $('#splitPeople').innerHTML = splitState.people.map((p, i) => `
    <div class="person-row">
      <input class="in" data-split-name="${i}" list="nameList" placeholder="朋友 ${i + 1}" value="${esc(p.person)}">
      <input class="in num" data-split-amt="${i}" inputmode="numeric" value="${p.amount}">
    </div>`).join('');
  updateMine();
}
function updateMine() {
  const mine = splitState.total - sum(splitState.people.map((p) => p.amount));
  const el = $('#splitMine');
  el.textContent = fmt(mine);
  el.style.color = mine < 0 ? 'var(--bad)' : '';
}

function openRecurring(id) {
  const r = id ? state.data.recurring.find((x) => x.id === id) : null;
  const kind = r?.kind || '訂閱';
  let months = 12;
  if (r && r.kind === '分期' && r.endMonth) {
    const [y1, m1] = r.startMonth.split('-').map(Number), [y2, m2] = r.endMonth.split('-').map(Number);
    months = (y2 - y1) * 12 + (m2 - m1) + 1;
  }
  const amountVal = !r ? '' : r.kind === '年費' ? r.monthly * 12 : r.kind === '分期' ? r.monthly * months : r.monthly;
  openSheet(`
    <h3>${r ? '編輯' : '新增'}固定支出 <button data-close>取消</button></h3>
    <label class="f">名稱</label>
    <input class="in" id="recName" value="${esc(r?.name || '')}" placeholder="例如：Netflix、手機費、iPhone 分期">
    <label class="f">類型</label>
    <div class="chips" data-group="kind">${KINDS.map((k) => `<button class="chip ${k === kind ? 'on' : ''}" data-act="pickKind" data-val="${k}">${k}</button>`).join('')}</div>
    <label class="f" id="recAmtLabel"></label>
    <input class="in num" id="recAmt" inputmode="numeric" value="${amountVal}">
    <div id="recMonthsWrap"><label class="f">期數</label><input class="in num" id="recMonths" inputmode="numeric" value="${months}"></div>
    <p class="hint" id="recCalc"></p>
    <label class="f">分類</label>${catChips(r?.category || '訂閱')}
    <div class="row2">
      <div><label class="f">開始月份</label><input class="in" id="recStart" type="month" value="${r?.startMonth || state.month}"></div>
      <div id="recEndWrap"><label class="f">結束月份（可不填）</label><input class="in" id="recEnd" type="month" value="${r && r.kind !== '分期' ? r.endMonth || '' : ''}"></div>
    </div>
    <button class="btn" data-act="saveRecurring" data-id="${r?.id || ''}">儲存</button>
    ${r ? `<button class="btn danger" data-act="deleteRecurring" data-id="${r.id}">刪除</button>` : ''}`);
  updateRecForm();
}
function updateRecForm() {
  const kind = picked('kind');
  $('#recAmtLabel').textContent = { 訂閱: '每月金額', 其他固定: '每月金額', 年費: '一年的金額（會自動 ÷12）', 分期: '分期總金額' }[kind];
  $('#recMonthsWrap').hidden = kind !== '分期';
  $('#recEndWrap').hidden = kind === '分期';
  const amt = parseNum($('#recAmt').value), months = Math.max(1, parseNum($('#recMonths').value));
  const monthly = kind === '年費' ? amt / 12 : kind === '分期' ? amt / months : amt;
  $('#recCalc').textContent = amt ? `每月計入 ${fmt(monthly)}` : '';
}

// ================= 信用卡帳單對帳 =================
// PDF 在手機上用 pdf.js 解密與解析；密碼只存在這台裝置（可選），不會送到後端。
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/';
let pdfjsLib = null;
const stmt = { period: '', rows: [], results: [], skipped: [] };

async function loadPdfjs() {
  if (!pdfjsLib) {
    pdfjsLib = await import(PDFJS + 'build/pdf.min.mjs');
    pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'build/pdf.worker.min.mjs';
  }
  return pdfjsLib;
}

// 民國 115/12/04 → 2026-12-04
const rocDate = (s) => { const [y, m, d] = s.split('/'); return `${Number(y) + 1911}-${m}-${d}`; };

// 把 PDF 的文字依座標排成一行一行（保留位置，之後要截圖店名）
async function pdfRead(data, password) {
  const lib = await loadPdfjs();
  const doc = await lib.getDocument({ data, password, cMapUrl: PDFJS + 'cmaps/', cMapPacked: true, isEvalSupported: false }).promise;
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const rows = [];
    tc.items.forEach((it) => {
      if (!it.str || !it.str.trim()) return;
      const x = it.transform[4], y = it.transform[5];
      let row = rows.find((r) => Math.abs(r.y - y) < 2.5);
      if (!row) rows.push((row = { y, items: [] }));
      row.items.push({ x, w: it.width, s: it.str.trim(), h: Math.abs(it.transform[3]) || 8 });
    });
    rows.sort((a, b) => b.y - a.y).forEach((r) => {
      r.items.sort((a, b) => a.x - b.x);
      let s = '', end = null;
      r.items.forEach((it) => {
        if (end !== null) s += it.x - end > it.h * 0.25 ? ' ' : '';
        s += it.s;
        end = it.x + it.w;
      });
      lines.push({ text: s.replace(/\s+/g, ' ').trim(), page: p, y: r.y, items: r.items });
    });
  }
  return { doc, lines };
}

// 「L O U I S A」這種一字一格的名稱合回來
function tidyName(s) {
  const toks = s.trim().split(' ').filter(Boolean);
  const out = [];
  let run = '';
  toks.forEach((t) => {
    if (t.length === 1) { run += t; return; }
    if (run) { out.push(run); run = ''; }
    out.push(t);
  });
  if (run) out.push(run);
  return out.join(' ');
}

// 中信帳單：中文是 Type3 字型，PDF 只讀得到英數字。日期、金額、卡號、Apple Pay 標記（A）照樣可靠。
function parseStatement(lines) {
  const D = '(\\d{3}/\\d{2}/\\d{2})';
  const re = new RegExp(`^${D} ${D}(?: (.*?))? (-?[\\d,]+) (\\d{4})(?: ([A-Z]{2}))?(?: ${D})?(?: ([A-Z]{3}) ([\\d,.]+))?$`);
  const rows = [], skipped = [];
  let period = '', newCharges = 0;
  lines.forEach((ln) => {
    const l = typeof ln === 'string' ? ln : ln.text;
    const pm = l.match(/(\d{3})年\s*(\d{1,2})月/);
    if (!period && pm) period = pm[1] + pad(pm[2]);
    // 帳單摘要列：結帳日 上期 本期新增 循環息 已繳 調整 應繳
    const sm = l.match(/^(\d{3})\/(\d{2})\/\d{2} ([\d,]+) ([\d,]+) [\d,]+ [\d,]+ -?[\d,]+ [+-]?[\d,]+$/);
    if (sm) { newCharges = parseNum(sm[4]); if (!period) period = sm[1] + sm[2]; return; }
    const m = l.match(re);
    if (!m) return;
    const raw = (m[3] || '').trim();
    const applepay = raw === 'A' || / A$/.test(raw);
    const name = tidyName(applepay ? raw.slice(0, -1) : raw).replace(/股份有限公司|有限公司/g, '').trim();
    const amount = parseNum(m[4]) * (m[4].startsWith('-') ? -1 : 1);
    const date = rocDate(m[1]);
    const prev = rows[rows.length - 1];
    if (amount <= 0) { skipped.push({ date, name, amount }); return; }
    // 國外交易手續費（沒有消費地、緊接在國外消費後面）併到前一筆
    if (!m[6] && !m[8] && prev && prev.foreign && !applepay) { prev.amount += amount; prev.fee = (prev.fee || 0) + amount; return; }
    rows.push({ date, amount, merchant: name, applepay, foreign: m[8] ? `${m[8]} ${m[9]}` : '', line: typeof ln === 'string' ? null : ln, d2: m[2] });
  });
  return { period, rows, skipped, newCharges };
}

// 把每一筆的「店名」那一塊從 PDF 截出來：一張張小圖給畫面顯示，再拼成一張大圖送去 OCR
async function cropNames(doc, rows) {
  const SCALE = 3;
  const pages = {};
  for (const r of rows) {
    if (!r.line) continue;
    const pg = r.line.page;
    if (!pages[pg]) {
      const page = await doc.getPage(pg);
      const vp = page.getViewport({ scale: SCALE });
      const cv = document.createElement('canvas');
      cv.width = vp.width; cv.height = vp.height;
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      pages[pg] = { cv, vp };
    }
    const { cv, vp } = pages[pg];
    const it = r.line.items;
    const d2 = it.find((x, i) => i > 0 && /^\d{3}\/\d{2}\/\d{2}$/.test(x.s));
    const amt = it.find((x) => x.s.replace(/,/g, '') === String(r.amount - (r.fee || 0)) || x.s === fmt(r.amount - (r.fee || 0)));
    const h = it[0].h;
    const x0 = d2 ? d2.x + d2.w + 2 : it[0].x + 80, x1 = amt ? amt.x - 4 : x0 + 160;
    const [a, b, c, d] = vp.convertToViewportRectangle([x0, r.line.y - h * 0.35, x1, r.line.y + h * 1.05]);
    const sx = Math.min(a, c), sy = Math.min(b, d), sw = Math.abs(c - a), sh = Math.abs(d - b);
    const out = document.createElement('canvas');
    out.width = sw; out.height = sh;
    out.getContext('2d').drawImage(cv, sx, sy, sw, sh, 0, 0, sw, sh);
    r.crop = out;
  }
}

// OCR 結果整理：去掉結尾的 Apple Pay「A」、公司字尾、中文字之間多出來的空白
function cleanOcr(t) {
  // 結尾的 Apple Pay「A」：有空白，或直接黏在中文／括號後面
  return t.replace(/\s+A$/, '').replace(/([\u4e00-\u9fff）)])A$/, '$1').replace(/股份有限公司?|股份有限公|有限公司/g, '')
    .replace(/([\u4e00-\u9fff（）－])\s+(?=[\u4e00-\u9fff（）－])/g, '$1').replace(/\s+/g, ' ').trim();
}

// 拼成一張：每行前面畫上「#編號」，OCR 回來再依編號對回去
function stackCrops(list) {
  // 每筆：「#k」標籤獨立一行，下方放店名截圖，再留大段空白，OCR 才不會把相鄰兩筆讀成同一行
  const ch = Math.max(...list.map((r) => r.crop.height)), fs = Math.max(24, Math.round(ch * 0.6));
  const H = fs + 16 + ch + 50, W = Math.max(300, ...list.map((r) => r.crop.width)) + 40;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H * list.length;
  const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#000'; g.font = `bold ${fs}px Arial`; g.textBaseline = 'top';
  list.forEach((r, k) => {
    g.fillText(`#${k + 1}`, 20, H * k + 8);
    g.drawImage(r.crop, 20, H * k + fs + 16);
  });
  return cv.toDataURL('image/png').split(',')[1];
}

function openStmt() {
  openSheet(`
    <h3>信用卡帳單對帳 <button data-close>關閉</button></h3>
    <p class="hint">選一期帳單，輸入 PDF 密碼（身分證字號，英文大寫）。解密只在這台手機上進行。</p>
    <label class="f">PDF 密碼</label>
    <input class="in" id="stmtPw" type="password" autocapitalize="characters" autocomplete="off" value="${esc(localStorage.getItem('myfin:pdfpw') || '')}">
    <label class="hint" style="display:flex;gap:6px;align-items:center;margin-bottom:10px"><input type="checkbox" id="stmtRememberPw" ${localStorage.getItem('myfin:pdfpw') ? 'checked' : ''}> 在這台裝置記住密碼</label>
    <button class="btn" data-act="stmtGmail">從 Gmail 讀取帳單</button>
    <div id="stmtList"></div>
    <label class="btn ghost" style="display:block;text-align:center">或選擇 PDF 檔案<input type="file" id="stmtFile" accept="application/pdf" hidden></label>
    <div id="stmtOut"></div>`);
}

async function runStmt(data, period) {
  stmtOcrRaw = [];
  const pw = $('#stmtPw').value.trim();
  if ($('#stmtRememberPw').checked && pw) localStorage.setItem('myfin:pdfpw', pw); else localStorage.removeItem('myfin:pdfpw');
  const out = $('#stmtOut');
  const say = (t) => { out.innerHTML = `<p class="hint">${t}</p>`; };
  say('解密與解析中…');
  setBusy(1);
  try {
    let doc, lines;
    try {
      ({ doc, lines } = await pdfRead(data, pw));
    } catch (e) {
      return say(/password/i.test(e.name + e.message) ? '密碼不對，請再確認（身分證字號，英文大寫）' : '讀不了這個 PDF：' + esc(e.message));
    }
    const p = parseStatement(lines);
    if (!p.rows.length) return say('這份 PDF 裡找不到消費明細。是中信信用卡電子帳單嗎？');
    Object.assign(stmt, { period: period || p.period, rows: p.rows, skipped: p.skipped, newCharges: p.newCharges });
    say('比對已記錄的消費…');
    try { stmt.results = (await api('stmtMatch', { rows: p.rows.map(({ date, amount, merchant }) => ({ date, amount, merchant })) })).results; }
    catch (e) { return say('比對失敗：' + esc(e.message)); }
    // 沒對到的才需要店名：截圖 + OCR
    const miss = p.rows.filter((r, i) => !stmt.results[i].matched);
    if (miss.length) {
      say(`找到 ${miss.length} 筆漏記，正在辨識店名…`);
      try { await cropNames(doc, miss); } catch (e) { console.warn(e); }
      const withCrop = miss.filter((r) => r.crop);
      if (withCrop.length) {
        try {
          await ocrInto(withCrop);
          // 第一輪沒讀到的，單獨再拼一張讀一次（筆數少，比較不會讀錯行）
          const again = withCrop.filter((r) => !r.ocr);
          if (again.length && again.length < withCrop.length) await ocrInto(again);
          const hints = await api('stmtHints', { names: withCrop.map((r) => r.ocr || r.merchant) });
          withCrop.forEach((r, k) => { r.hint = hints.results[k]; });
        } catch (e) { console.warn('OCR 失敗', e); }
      }
    }
    renderStmt();
  } finally { setBusy(-1); }
}

// 把一批截圖拼起來送 OCR，讀到的店名寫回 r.ocr；原文留在 stmt.ocrRaw 方便除錯
async function ocrInto(list) {
  const png = stackCrops(list);
  let text;
  try { ({ text } = await api('ocr', { png })); } catch (e) { ({ text } = await api('ocr', { png })); } // 網路偶爾斷一次，重試一次
  stmtOcrRaw.push(String(text));
  const byNum = {};
  // OCR 回來是「#n」一行、店名在下一行；把每個標籤後面的文字收到下一個標籤為止。
  // 標籤可能被讀成全形「＃２」，數字也可能是全形
  let cur = 0;
  String(text).split(/\r?\n/).forEach((l) => {
    l = l.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    const m = l.match(/^\s*[#＃]\s*(\d+)\s*(.*)$/);
    if (m) { cur = Number(m[1]); l = m[2]; }
    l = l.trim();
    if (cur && l && !/^_+$/.test(l) && l.length > (byNum[cur] || '').length) byNum[cur] = l; // 同一標籤下有雜字時取最長那行
  });
  list.forEach((r, k) => { if (byNum[k + 1]) r.ocr = cleanOcr(byNum[k + 1]); });
}
let stmtOcrRaw = [];

function renderStmt() {
  const R = stmt.rows.map((r, i) => {
    const res = stmt.results[i] || {};
    const name = r.hint?.name || r.ocr || res.name || r.merchant || '';
    const category = r.hint?.category || res.category || '';
    return { ...r, matched: res.matched, maybe: res.maybe, name, category, i };
  });
  const miss = R.filter((r) => !r.matched), hit = R.filter((r) => r.matched);
  const total = sum(R.map((r) => r.amount));
  const check = stmt.newCharges
    ? total === stmt.newCharges ? `<p class="hint">✓ 合計和帳單「本期新增」${fmt(stmt.newCharges)} 相符</p>`
      : `<p class="hint">⚠️ 解析合計 ${fmt(total)}，帳單「本期新增」是 ${fmt(stmt.newCharges)}，可能有幾筆沒讀到</p>`
    : '';
  const catSel = (r) => `<select class="in" data-stmt-cat="${r.i}" style="padding:6px;font-size:14px">
    <option value="">待分類</option>${CATS.filter(([n]) => n !== '信用卡帳單').map(([n, e]) => `<option ${n === r.category ? 'selected' : ''} value="${n}">${e} ${n}</option>`).join('')}</select>`;
  const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
  $('#stmtOut').innerHTML = `
    <div class="card" style="margin-top:12px">
      <h2>${stmt.period ? `${stmt.period.slice(0, 3)} 年 ${Number(stmt.period.slice(3))} 月帳單` : '帳單'}</h2>
      <p>共 ${R.length} 筆，${fmt(total)} 元</p>${check}
      <p>✅ 已經記過 ${hit.length} 筆　⚠️ <b>漏記 ${miss.length} 筆，${fmt(sum(miss.map((r) => r.amount)))} 元</b></p>
    </div>
    ${miss.length ? `<h2>漏記的消費</h2>
    ${miss.map((r) => `<div class="card" style="padding:10px 12px;margin:8px 0">
      <div style="display:flex;gap:10px;align-items:center">
        <input type="checkbox" data-stmt-pick="${r.i}" ${r.maybe ? '' : 'checked'}>
        <span style="flex:1;min-width:0">${md(r.date)}${r.applepay ? ' · Apple Pay' : ''}${r.foreign ? ` · 國外 ${esc(r.foreign)}` : ''}${r.fee ? ` · 含手續費 ${r.fee}` : ''}</span>
        <b class="num">${fmt(r.amount)}</b>
      </div>
      ${r.maybe ? `<p class="hint" style="margin:6px 0 0;color:var(--warn)">⚠️ 可能已經記過：${md(r.maybe.date)} ${esc(r.maybe.merchant || r.maybe.category)}（記成現金）。如果是同一筆，就不要勾。</p>` : ''}
      ${r.crop ? `<img src="${r.crop.toDataURL()}" alt="" style="display:block;max-width:100%;height:28px;margin:6px 0;background:#fff;border-radius:4px">` : ''}
      <div style="display:flex;gap:6px;align-items:center;margin:4px 0">
        <input class="in" data-stmt-name="${r.i}" value="${esc(r.name)}" placeholder="記帳名稱（看上面的截圖填）" style="margin:0;flex:1;min-width:0;width:auto;padding:8px 10px;font-size:15px">
        ${r.name ? `<a aria-label="上網查這家店" style="flex:none;font-size:18px;line-height:1;padding:6px;text-decoration:none" target="_blank" rel="noopener" href="https://www.google.com/search?q=${encodeURIComponent(r.name.split(/[-－—–]/)[0] + ' ' + (r.name.split(/[-－—–]/)[1] || ''))}">🔍</a>` : ''}
      </div>
      ${catSel(r)}
    </div>`).join('')}
    <button class="btn" data-act="stmtImport">補進勾選的項目</button>` : '<p class="hint">全部都記過了 👍</p>'}
    ${hit.length ? `<details style="margin-top:12px"><summary class="hint">已經記過的 ${hit.length} 筆</summary>
      ${hit.map((r) => `<div class="hint" style="padding:4px 0">${md(r.date)} ${fmt(r.amount)} → ${esc(r.matched.merchant || r.matched.category)}（${esc(SOURCES[r.matched.source] || r.matched.source)}）</div>`).join('')}
    </details>` : ''}
    ${stmt.skipped.length ? `<p class="hint">另外有 ${stmt.skipped.length} 筆繳款／退款沒有算進去。</p>` : ''}
    ${stmtOcrRaw.length ? `<details style="margin-top:8px"><summary class="hint">店名辨識：${miss.filter((r) => r.name).length}／${miss.length} 筆有讀到（點開看辨識原文）</summary>
      <pre class="hint" style="white-space:pre-wrap;font-size:12px">${esc(stmtOcrRaw.join('\n=====\n'))}</pre></details>` : ''}`;
}

// ================= 動作 =================
const actions = {
  tab(el) { state.tab = el.dataset.tab; render(); window.scrollTo(0, 0); },
  month(el) { state.listFilter = ''; load(addMonth(state.month, Number(el.dataset.d))); },
  refresh() { load(state.month); },
  filterCat(el) { state.listFilter = el.dataset.cat; state.tab = 'list'; render(); },
  pick(el) {
    $$('.chip', el.parentElement).forEach((c) => c.classList.toggle('on', c === el));
  },
  pickKind(el) {
    actions.pick(el);
    updateRecForm();
  },

  async quickCat(el) {
    el.parentElement.querySelectorAll('.chip').forEach((c) => (c.disabled = true));
    el.classList.add('on');
    await mutate('update', { id: el.dataset.id, fields: { category: el.dataset.cat }, remember: true },
      (r) => r.applied ? `已分類，另外 ${r.applied} 筆同商店也一起分好了` : '已分類，下次同一家店會自動分類').catch(() => {});
  },

  async saveCfg() {
    const cfg = { url: $('#cfgUrl').value.trim(), token: $('#cfgToken').value.trim() };
    if (!cfg.url || !cfg.token) return toast('網址和 TOKEN 都要填');
    try {
      await api('ping', {}, cfg);
    } catch (e) {
      return toast(`連線失敗：${e.message}`);
    }
    state.cfg = cfg;
    localStorage.setItem('myfin:cfg', JSON.stringify(cfg));
    toast('連線成功');
    state.tab = 'home';
    load(state.month);
  },
  async saveBudget() {
    await mutate('setBudget', { budget: parseNum($('#budgetIn').value) }, '預算已更新').catch(() => {});
  },

  openAdd() { openAdd(); },
  share(el) {
    const p = el.dataset.p, f = Number(el.dataset.f);
    const total = parseNum($(p === 'add' ? '#addAmt' : '#txAmt').value);
    if (!total) return toast('先輸入金額');
    $(`#${p}Share`).value = f === 1 ? '' : Math.round(total / f);
  },
  async saveAdd(el) {
    const amount = parseNum($('#addAmt').value);
    if (!amount) return toast('請輸入金額');
    el.disabled = true;
    const share = Math.min(parseNum($('#addShare').value) || amount, amount);
    const payload = {
      amount, myShare: share, category: picked('cat') || '其他', source: picked('src') || 'cash',
      merchant: $('#addMerchant').value.trim(), date: fromLocalInput($('#addDate').value),
    };
    try {
      await mutate('add', payload, share !== amount ? `已記錄，我的份額 ${fmt(share)}` : `已記錄 ${fmt(amount)}`);
      closeSheet();
    } catch { el.disabled = false; }
  },

  openTx(el) { openTx(el.dataset.id); },
  async saveTx(el) {
    const id = el.dataset.id, t = findTx(id);
    const cat = picked('cat');
    const fields = {
      amount: parseNum($('#txAmt').value), merchant: $('#txMerchant').value.trim(),
      note: $('#txNote').value.trim(), date: fromLocalInput($('#txDate').value),
    };
    fields.myShare = Math.min(parseNum($('#txShare').value) || fields.amount, fields.amount);
    if (cat) fields.category = cat;
    el.disabled = true;
    try {
      const remember = !!cat && $('#txRemember').checked && (cat !== t.category || t.status !== 'ok');
      await mutate('update', { id, fields, remember }, '已儲存');
      closeSheet();
    } catch { el.disabled = false; }
  },
  async deleteTx(el) {
    if (el.dataset.confirm !== '1') { el.dataset.confirm = '1'; el.textContent = '⚠️ 再按一次確認刪除'; el.classList.add('confirm'); return; }
    await mutate('delete', { id: el.dataset.id }, '已刪除').catch(() => {});
    closeSheet();
  },
  async installment(el) {
    const months = parseNum($('#instMonths').value);
    if (months < 2) return toast('期數至少 2 期');
    await mutate('installment', { id: el.dataset.id, months }, `已轉成 ${months} 期，每月計入固定支出`).catch(() => {});
    closeSheet();
  },

  openSplit(el) { openSplit(el.dataset.id); },
  splitN(el) {
    const d = Number(el.dataset.d);
    if (d > 0) splitState.people.push({ person: '', amount: 0 });
    else if (splitState.people.length > 1) splitState.people.pop();
    if (!splitState.custom) evenSplit();
    renderSplitPeople();
  },
  splitEven() { evenSplit(); renderSplitPeople(); },
  async saveSplit(el) {
    const people = splitState.people.map((p, i) => ({ ...p, person: p.person.trim() || `朋友 ${i + 1}` }));
    const myShare = splitState.total - sum(people.map((p) => p.amount));
    if (myShare < 0) return toast('別人要還的加起來超過總金額了');
    el.disabled = true;
    try {
      await mutate('split', { id: splitState.id, people, myShare }, `已分帳，你的份額 ${fmt(myShare)}`);
      openTx(splitState.id);
    } catch { el.disabled = false; }
  },
  async clearSplit() {
    await mutate('split', { id: splitState.id, people: [] }, '已取消分帳').catch(() => {});
    openTx(splitState.id);
  },
  async settle(el) {
    const v = el.dataset.v === '1';
    await mutate('settle', { id: el.dataset.id, settled: v }, v ? '已收回 ✓' : '已復原').catch(() => {});
    if (el.dataset.tx && !$('#sheet').hidden) openTx(el.dataset.tx);
  },
  async settlePerson(el) {
    const list = state.data.receivables.filter((r) => !r.settled && r.person === el.dataset.p);
    try {
      for (const r of list) await api('settle', { id: r.id, settled: true });
      toast(`${el.dataset.p} 的 ${list.length} 筆都收回了`);
    } catch (e) { toast(`失敗：${e.message}`); }
    load(state.month, { silent: true });
  },

  openStmt() { openStmt(); },
  async stmtGmail() {
    const box = $('#stmtList');
    box.innerHTML = '<p class="hint">讀取 Gmail…</p>';
    try {
      const { statements } = await api('stmtList');
      box.innerHTML = statements.length ? statements.map((s) => `<button class="tx" data-act="stmtPick" data-id="${s.id}" data-period="${s.period}">
        <span class="ico">💳</span><span style="min-width:0"><div class="m">${s.period.slice(0, 3)} 年 ${Number(s.period.slice(3))} 月帳單</div><div class="sub">${s.date} 寄出${s.done ? ` · ${s.done} 已對帳` : ''}</div></span>
        <span class="stmt-go ${s.done ? 'done' : ''}">${s.done ? '✓ 再對一次' : '對帳 ›'}</span></button>`).join('') : '<p class="hint">Gmail 裡找不到中信電子帳單</p>';
    } catch (e) { box.innerHTML = `<p class="hint">讀取失敗：${esc(e.message)}</p>`; }
  },
  async stmtPick(el) {
    if (!$('#stmtPw').value.trim()) return toast('請先輸入 PDF 密碼');
    try {
      const f = await api('stmtFile', { id: el.dataset.id });
      const bin = atob(f.base64), data = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
      await runStmt(data, el.dataset.period);
    } catch (e) { toast(`失敗：${e.message}`); }
  },
  async stmtImport(el) {
    const items = $$('[data-stmt-pick]').filter((c) => c.checked).map((c) => {
      const i = Number(c.dataset.stmtPick), r = stmt.rows[i];
      const cat = $(`[data-stmt-cat="${i}"]`).value;
      const name = $(`[data-stmt-name="${i}"]`).value.trim() || '信用卡消費';
      return { date: r.date, amount: r.amount, merchant: name, category: cat, note: r.foreign ? `國外 ${r.foreign}` : '' };
    });
    if (!items.length) return toast('沒有勾選任何項目');
    el.disabled = true;
    try {
      await mutate('stmtImport', { items, period: stmt.period }, `已補進 ${items.length} 筆`);
      closeSheet();
    } catch { el.disabled = false; }
  },

  openRecurring(el) { openRecurring(el.dataset.id); },
  async saveRecurring(el) {
    const kind = picked('kind');
    const amt = parseNum($('#recAmt').value);
    const months = Math.max(1, parseNum($('#recMonths').value));
    const start = $('#recStart').value || state.month;
    const item = {
      id: el.dataset.id || undefined,
      name: $('#recName').value.trim(), kind, category: picked('cat') || '訂閱', startMonth: start,
      monthly: Math.round(kind === '年費' ? amt / 12 : kind === '分期' ? amt / months : amt),
      endMonth: kind === '分期' ? addMonth(start, months - 1) : $('#recEnd').value || '',
    };
    if (!item.name || !item.monthly) return toast('名稱和金額都要填');
    el.disabled = true;
    try { await mutate('saveRecurring', { item }, '已儲存'); closeSheet(); } catch { el.disabled = false; }
  },
  async deleteRecurring(el) {
    if (el.dataset.confirm !== '1') { el.dataset.confirm = '1'; el.textContent = '⚠️ 再按一次確認刪除'; el.classList.add('confirm'); return; }
    await mutate('deleteRecurring', { id: el.dataset.id }, '已刪除').catch(() => {});
    closeSheet();
  },
};

// ================= 事件 =================
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) { closeSheet(); return; }
  const tab = e.target.closest('#tabs button');
  if (tab) { actions.tab(tab); return; }
  if (e.target.closest('#fab')) { openAdd(); return; }
  const el = e.target.closest('[data-act]');
  if (el && actions[el.dataset.act]) actions[el.dataset.act](el);
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.splitName !== undefined) splitState.people[Number(t.dataset.splitName)].person = t.value;
  if (t.dataset.splitAmt !== undefined) {
    splitState.people[Number(t.dataset.splitAmt)].amount = parseNum(t.value);
    splitState.custom = true;
    updateMine();
  }
  if (t.id === 'recAmt' || t.id === 'recMonths') updateRecForm();
});

document.addEventListener('change', async (e) => {
  if (e.target.id !== 'stmtFile' || !e.target.files[0]) return;
  if (!$('#stmtPw').value.trim()) { toast('請先輸入 PDF 密碼，再選一次檔案'); e.target.value = ''; return; }
  const data = new Uint8Array(await e.target.files[0].arrayBuffer());
  const m = e.target.files[0].name.match(/(\d{5})/);
  e.target.value = '';
  runStmt(data, m ? m[1] : '');
});

// 從背景回到 App 時重新讀取（剛用 Apple Pay 付完就會看到）
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.cfg) load(state.month, { silent: true });
});

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2600);
}

// ================= 啟動 =================
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
render();
if (state.cfg) load(state.month);
if (new URLSearchParams(location.search).has('add') && state.cfg) openAdd();
