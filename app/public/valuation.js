'use strict';

const $ = (s) => document.querySelector(s);
const out = $('#out');
const input = $('#q');
const btn = $('#go');

const fmt = (n, d = 0) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmt2 = (n) => {
  const v = Number(n || 0);
  return v % 1 === 0 ? fmt(v) : v.toLocaleString('en-US', { maximumFractionDigits: 2 });
};
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SOURCE_LABEL = {
  'official-port': '官方港口 · 已授权',
  'official-snapshot': '港口快照',
  'official-played': '官方战绩船池 · 仅出击过',
};

const md = (ts) => {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  return d.toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short' });
};

/** 授权状态条：状态 + 共享意愿 + 两个出口，不写说明性文案 */
function renderAuth(a) {
  const bar = $('#authbar');
  if (!bar) return;
  const to = encodeURIComponent(location.pathname + location.search);
  if (!a || !a.authorized) {
    const st = a && a.expired ? '授权已过期' : '未授权';
    bar.innerHTML = `<span class="aadot${a && a.expired ? ' warn' : ''}"></span><span>${st}</span>` +
      `<a class="aabtn" href="/api/port/login?to=${to}">授权WG账号</a>`;
    return;
  }

  const exp = md(a.expiresAt);
  let share;
  if (a.share === 'on') {
    share = `<span class="ashare on">公开港口数据${a.snapshotAt ? ' · ' + md(a.snapshotAt) : ''}</span>` +
      `<a class="aabtn ghost sm" href="/api/port/share?on=0">撤回</a>`;
  } else if (a.share === 'off') {
    share = `<span class="ashare off">不公开港口数据</span>` +
      `<a class="aabtn ghost sm" href="/api/port/share?on=1">公开</a>`;
  } else {
    share = `<span class="ashare ask">公开港口数据？</span>` +
      `<a class="aabtn sm" href="/api/port/share?on=1">允许</a>` +
      `<a class="aabtn ghost sm" href="/api/port/share?on=0">不允许</a>`;
  }

  bar.innerHTML = `<span class="aadot on"></span>` +
    `<span>已授权 · ${esc(a.nickname || a.accountId)}${exp ? ' · 至 ' + exp : ''}</span>` +
    share +
    `<a class="aabtn ghost" href="/api/port/logout">退出授权</a>`;
}

function loadAuth() {
  fetch('/api/port/status', { cache: 'no-store' })
    .then((r) => r.json())
    .then((a) => {
      renderAuth(a);
      // 已授权、已同意公开、但平台还没有快照（多半是上次 WG 抽风）→ 自动补一次
      if (a.authorized && a.share === 'on' && !a.snapshotAt) {
        // 优先让服务端自己读；失败就等这次查询把船池拿回来后再推上去
        fetch('/api/port/sync', { cache: 'no-store' })
          .then((r) => r.json())
          .then((r) => { if (r && r.ok) loadAuth(); })
          .catch(() => {});
      }
    })
    .catch(() => {});
}

let DATA = null;
let FILTER = '';
let BUSY = false;

const PAGE_SIZE = 20;
let PAGE = 1;

btn.addEventListener('click', () => search(input.value));
input.addEventListener('keydown', (e) => { if (e.key === 'Enter') search(input.value); });

(function init() {
  const sp = new URLSearchParams(location.search);
  if (sp.get('auth')) {
    // 授权回调完清掉地址栏参数，避免刷新时重复提示
    sp.delete('auth');
    sp.delete('code');
    const rest = sp.toString();
    history.replaceState(null, '', location.pathname + (rest ? '?' + rest : ''));
  }
  const q = sp.get('q');
  loadAuth();
  if (q) { input.value = q; search(q); }
})();

function search(q) {
  q = (q || '').trim();
  if (!q || BUSY) return;
  BUSY = true;
  btn.disabled = true;
  out.innerHTML = `<div class="card"><div class="loading"><span class="spinner"></span>正在计算 ${esc(q)} 的港口价值…</div></div>`;

  fetch('/api/valuation?q=' + encodeURIComponent(q), { signal: AbortSignal.timeout(45000) })
    .then((r) => r.json())
    .then((d) => {
      if (!d.ok) throw new Error(d.error || '查询失败');
      DATA = d;
      FILTER = '';
      render(d);
    })
    .catch((e) => {
      const msg = e.name === 'TimeoutError' ? '查询超时，请稍后重试' : e.message;
      out.innerHTML = `<div class="error" role="alert">${esc(msg)} <button class="aabtn sm" type="button">重试</button></div>`;
      out.querySelector('button').onclick = () => search(q);
    })
    .finally(() => { btn.disabled = false; BUSY = false; });
}

function item(cls, label, raw, dub) {
  return `<div class="vitem ${cls}">
    <div class="k">${label}</div>
    <div class="n">${fmt2(raw)}</div>
    <div class="c">${fmt2(dub)} 达布隆</div>
  </div>`;
}

function kindLabel(r) {
  if (r.kind === 'resource') return r.resourceLabel;
  if (r.kind === 'gold') return '达布隆';
  if (r.kind === 'credit') return '银币';
  return '无价';
}

function priceText(r) {
  if (r.kind === 'resource') return fmt(r.resourcePrice);
  if (r.kind === 'gold') return fmt(r.gold);
  if (r.kind === 'credit') return fmt(r.credit);
  return '—';
}

function rarityCell(r) {
  if (!r.rarity) return '<span class="vx none">未知</span>';
  return `<span class="vx">${esc(r.rarity)}</span>`;
}

function rowHtml(r) {
  return `<tr data-r="${esc(r.rarity || '')}">
    <td>${esc(r.name)}<div class="dim" style="font-size:11px">${esc(r.nationCn)}</div></td>
    <td class="dim">${r.tier}</td>
    <td>${rarityCell(r)}</td>
    <td class="dim">${esc(r.typeCn)}</td>
    <td><span class="vkind ${r.kind}">${esc(kindLabel(r))}</span></td>
    <td class="num dim">${priceText(r)}</td>
    <td class="num"><b>${r.dv ? fmt2(r.dv) : '<span class="dim">—</span>'}</b></td>
  </tr>`;
}

function filtered() {
  const all = (DATA && DATA.ships) || [];
  if (!FILTER) return all;
  return all.filter((r) => String(r.name || '').toLowerCase().includes(FILTER)
    || String(r.typeCn || '').toLowerCase().includes(FILTER)
    || String(r.nationCn || '').toLowerCase().includes(FILTER));
}

/* 舰船明细：分页（与 PR 页同一套样式与交互） */
function paintTable() {
  const list = filtered();
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  PAGE = Math.min(Math.max(1, PAGE), pages);
  const start = (PAGE - 1) * PAGE_SIZE;
  const rows = $('#rows');
  if (rows) {
    rows.innerHTML = list.length
      ? list.slice(start, start + PAGE_SIZE).map(rowHtml).join('')
      : '<tr><td colspan="7" class="dim" style="text-align:center;padding:26px">没有匹配的舰船</td></tr>';
  }
  const pager = $('#pager');
  if (pager) {
    pager.innerHTML = `
      <button data-p="prev"${PAGE <= 1 ? ' disabled' : ''}>上一页</button>
      <span>第 ${PAGE} / ${pages} 页 · 共 ${fmt(list.length)} 艘</span>
      <button data-p="next"${PAGE >= pages ? ' disabled' : ''}>下一页</button>`;
  }
}

/**
 * 授权用户看到的是「本人实时的完整港口」，这时把 ship id 主动交回服务端落快照：
 * 机器人那边没有浏览器会话，只能靠这份快照拿到同一批船。
 * 只在 share=on 且这次查询确实是 live 港口时推。
 */
function pushPortOnce(d) {
  try {
    if (!d || d.source !== 'official-port') return;
    if (!(d.auth && d.auth.authorized) || d.auth.share !== 'on') return;
    const ids = (d.ships || []).map((r) => Number(r.sid)).filter((x) => Number.isFinite(x) && x > 0);
    if (ids.length < 5) return;
    const sig = ids.length + ':' + ids[0] + ':' + ids[ids.length - 1];
    if (pushPortOnce.last === sig) return;
    pushPortOnce.last = sig;
    fetch('/api/port/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    }).then((r) => r.json()).then((r) => { if (r && r.ok) loadAuth(); }).catch(() => {});
  } catch (e) { /* 不打断渲染 */ }
}

function render(d) {
  const s = d.summary;
  pushPortOnce(d);
  let src = SOURCE_LABEL[d.source] || '官方战绩船池';
  if (d.source === 'official-snapshot' && d.snapshotAt) src += ' · ' + md(d.snapshotAt);
  const cover = s.missingCount ? ` · ${s.missingCount} 艘未收录单价` : '';

  out.innerHTML = `
  <div class="card">
    <div class="vtotal">
      <div class="vlabel">港区总价值</div>
      <div class="vnum">${fmt(s.total)}<span>达布隆</span></div>
      <div class="vsub">${esc(d.player.name || '')} · ${s.shipsCount} 艘${cover}</div>
      <div class="vsource" role="status">数据来源 · ${esc(src)}</div>
    </div>
    <div class="vgrid">
      ${item('credit', '银币', s.credit, s.creditDub)}
      ${item('coal', '煤炭', s.coal, s.coalDub)}
      ${item('steel', '钢铁', s.steel, s.steelDub)}
      ${item('research', '研发点', s.research, s.researchDub)}
      ${item('gold', '达布隆', s.gold, s.goldDub)}
    </div>
  </div>

  <div class="card vchartcard">
    <div class="vcharttabs" id="vc-tabs" role="tablist">
      <button class="vtab on" data-k="kind" role="tab" aria-selected="true">按计价货币</button>
      <button class="vtab" data-k="type" role="tab" aria-selected="false">按舰种</button>
      <button class="vtab" data-k="rarity" role="tab" aria-selected="false">按稀有度</button>
      <button class="vtab" data-k="nation" role="tab" aria-selected="false">按国家</button>
    </div>
    <div class="vchartstage" id="vc-stage"><div class="vchartload">正在划分资产…</div></div>
    <div class="vchartlegend" id="lg"></div>
  </div>

  <div class="card">
    <div class="sec-title">舰船明细 · ${s.shipsCount} 艘</div>
    <div class="vtools">
      <input id="f" placeholder="过滤舰船名称 / 舰种 / 系别" autocomplete="off" />
      <span class="cnt">${s.pricedCount} 有价${s.unpricedCount ? ` · ${s.unpricedCount} 无价` : ''}</span>
    </div>
    <div class="vscroll">
      <table class="vt">
        <colgroup>
          <col class="c1" /><col class="c2" /><col class="c3" /><col class="c4" />
          <col class="c5" /><col class="c6" /><col class="c7" />
        </colgroup>
        <thead><tr>
          <th>舰船</th><th>等级</th><th>稀有度</th><th>舰种</th><th>计价方式</th>
          <th class="num">单价</th><th class="num">达布隆等值</th>
        </tr></thead>
        <tbody id="rows"></tbody>
      </table>
    </div>
    <div class="pager" id="pager"></div>
  </div>`;

  const f = $('#f');
  if (f) {
    f.addEventListener('input', () => {
      FILTER = f.value.trim().toLowerCase();
      PAGE = 1;
      paintTable();
    });
  }

  const pager = $('#pager');
  if (pager) {
    pager.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-p]');
      if (!b) return;
      if (b.dataset.p === 'prev') PAGE--;
      if (b.dataset.p === 'next') PAGE++;
      paintTable();
    });
  }

  PAGE = 1;
  paintTable();

  if (window.VoronoiChart) window.VoronoiChart.render(d.ships);
}
