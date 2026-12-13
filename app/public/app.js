'use strict';

const $ = (sel) => document.querySelector(sel);
const out = $('#out');
const input = $('#q');
const btn = $('#go');

const DIMS = [
  ['wr', '胜率'], ['dmg', '伤害'], ['frags', '击杀'], ['scout', '侦察'],
  ['cap', '占点'], ['pot', '抗伤'], ['surv', '存活'],
];
const CLASSES = [
  ['Battleship', '战列舰'], ['Cruiser', '巡洋舰'], ['Destroyer', '驱逐舰'],
  ['AirCarrier', '航母'], ['Submarine', '潜艇'],
];
const CLASS_NAME = Object.fromEntries(CLASSES);

const BANDS = [
  [2500, '战舰仙人', '#d946ef'],
  [2250, '神佬水平', '#7c3aed'],
  [2000, '大佬水平', '#a855f7'],
  [1800, '非常好', '#3b82f6'],
  [1600, '很好', '#16a34a'],
  [1350, '好', '#4ade80'],
  [1000, '平均水平', '#eab308'],
  [600, '低于平均', '#f97316'],
  [-999, '还需努力', '#ef4444'],
];
const bandOf = (t) => BANDS.find((b) => t >= b[0]);
const fmt = (n, d = 0) => Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

let CURRENT_Q = '';
let DIST = null;

/* ---------- 启动 ---------- */
(async function init() {
  try {
    const m = await (await fetch('/api/meta')).json();
    DIST = m.dist || null;
    $('#m-time').textContent = `v${m.calibration.version} · ${new Date(m.calibration.generatedAt).toLocaleDateString('zh-CN')}`;
  } catch (e) { /* 校准信息不可用时忽略 */ }
  const q = new URLSearchParams(location.search).get('q');
  if (q) { input.value = q; search(q); }
})();

btn.addEventListener('click', () => search(input.value));
input.addEventListener('keydown', (e) => { if (e.key === 'Enter') search(input.value); });

let BUSY = false;

function search(q) {
  q = (q || '').trim();
  if (!q || BUSY) return;
  BUSY = true;
  CURRENT_Q = q;
  btn.disabled = true;
  out.innerHTML = `<div class="card"><div class="loading"><span class="spinner"></span>正在查询 ${escapeHtml(q)}…</div></div>`;
  fetch(`/api/player?q=${encodeURIComponent(q)}`)
    .then((r) => r.json())
    .then((data) => {
      if (!data.ok) throw new Error(data.error || '查询失败');
      render(data);
    })
    .catch((e) => {
      out.innerHTML = `<div class="error">${escapeHtml(e.message)}</div>`;
    })
    .finally(() => { btn.disabled = false; BUSY = false; });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------- 渲染 ---------- */
function render(d) {
  const p = d.player, s = d.score;
  const band = bandOf(s.T);

  const dims = DIMS.map(([k, label]) => {
    const z = s.dims[k] || 0;
    const w = Math.min(50, (Math.abs(z) / 3) * 50);
    const left = z >= 0 ? 50 : 50 - w;
    const col = z >= 0 ? `linear-gradient(90deg,#4cc9f0,#3ddc97)` : `linear-gradient(90deg,#ff8f5c,#ff6b6b)`;
    return `<div class="dimrow">
      <span class="name">${label}</span>
      <div class="track"><span class="mid"></span><i style="left:${left}%;width:${w}%;background:${col}"></i></div>
      <span class="val" style="color:${z >= 0 ? '#3ddc97' : '#ff8f5c'}">${z >= 0 ? '+' : ''}${z.toFixed(2)}</span>
    </div>`;
  }).join('');

  const classes = (s.classes || []).map((c) => {
    const z = c.zs || 0;
    const w = Math.min(50, (Math.abs(z) / 3) * 50);
    const left = z >= 0 ? 50 : 50 - w;
    const col = z >= 0 ? 'linear-gradient(90deg,#4cc9f0,#3ddc97)' : 'linear-gradient(90deg,#ff8f5c,#ff6b6b)';
    return `<div class="dimrow">
      <span class="name">${CLASS_NAME[c.type] || c.type}</span>
      <div class="track"><span class="mid"></span><i style="left:${left}%;width:${w}%;background:${col}"></i></div>
      <span class="val" style="color:${z >= 0 ? '#3ddc97' : '#ff8f5c'}">${z >= 0 ? '+' : ''}${z.toFixed(2)}</span>
    </div>`;
  }).join('');


  const hidden = p.hidden ? `<span class="chip warn">该玩家隐藏了战绩</span>` : '';
  const cand = d.candidates && d.candidates.length > 1
    ? `<div class="note" style="margin-top:8px">多个同名匹配：${d.candidates.slice(0, 6).map((n) => `<a href="#" data-q="${escapeHtml(n)}">${escapeHtml(n)}</a>`).join(' · ')}</div>`
    : '';

  out.innerHTML = `
  ${d.metaWarning ? `<p role="status">${escapeHtml(d.metaWarning)}</p>` : ''}
  <div class="card">
    <div class="score-main">
      <div class="gauge">
        <div class="T" style="color:${band[2]}">${fmt(s.T)}</div>
        <div class="band" style="color:${band[2]};background:${band[2]}1f">${band[1]}</div>
        <div class="sub">超过 ${s.percentile}% 的玩家</div>
      </div>
      <div class="who">
        <h2>${escapeHtml(p.name)}</h2>
        <div class="chips">
          <span class="chip">ASIA</span>
          <span class="chip">ID ${p.id}</span>
          <span class="chip">随机战 ${fmt(p.pvp.battles)} 场</span>
          <span class="chip">胜率 ${p.pvp.winrate.toFixed(2)}%</span>
          ${hidden}
        </div>
        <div class="kpis">
          <div class="kpi"><div class="k">计入船只</div><div class="v">${s.shipsCount}</div></div>
          <div class="kpi"><div class="k">计入场次</div><div class="v">${fmt(s.battles)}</div></div>
          <div class="kpi"><div class="k">场均伤害</div><div class="v">${fmt(p.pvp.avgDamage)}</div></div>
          <div class="kpi"><div class="k">场均击杀</div><div class="v">${p.pvp.avgFrags.toFixed(2)}</div></div>
        </div>
        ${cand}
      </div>
    </div>
  </div>

  <div class="card">
    <div class="sec-title">分数分布</div>
    ${distChart(s.T)}
  </div>

  <div class="card">
    <div class="sec-title">七维表现</div>
    <div class="dims">${dims}</div>
  </div>

  <div class="card">
    <div class="sec-title">按舰种</div>
    <div class="dims">${classes || '<div class="empty">无足够数据</div>'}</div>
  </div>

  <div class="card" id="shipcard">
    <div class="shipbar">
      <div class="sec-title" style="margin:0">全部舰船</div>
      <div class="sorts">
        <select id="tierFilter" class="tiersel" title="按等级筛选"></select>
        <select id="classFilter" class="tiersel" title="按舰种筛选"></select>
        <button data-sort="battles" class="active">场次</button>
        <button data-sort="tier">等级</button>
        <button data-sort="score">单船评分</button>
      </div>
    </div>
    <table>
      <thead><tr><th>舰船</th><th>场次</th><th>收缩权重</th><th>综合比值 C</th><th>单船分</th></tr></thead>
      <tbody id="shipBody"></tbody>
    </table>
    <div class="pager" id="shipPager"></div>
  </div>

  <div class="card">
    <details>
      <summary>分数怎么算的？</summary>
      <div class="inner">
        1. 每艘船、每个维度算 <code>z = clip(ln(实际/基准) / σ, −3, 3)</code>；σ 为设定的经验常数：
        ${DIMS.map(([k]) => `<code>${k}=${d.params.sigma[k].toFixed(3)}</code>`).join(' ')}<br>
        2. 按舰种权重加权成综合比值 <code>C</code>；<br>
        3. 小样本收缩 <code>C' = C × n/(n+30)</code>，1 场的新船只按 3.2% 权重计入；<br>
        4. 按场次加权成账号原始分 <code>Z</code>；<br>
        5. 用经验分布做映射（1500 = 全服中位，500 = 1 个标准差）：<code>T = 1500 + 500·(C + 0.084) / 0.244</code>。<br>
      </div>
    </details>
  </div>`;

  out.querySelectorAll('a[data-q]').forEach((a) => {
    a.addEventListener('click', (e) => { e.preventDefault(); input.value = a.dataset.q; search(a.dataset.q); });
  });
  bindShips(s.ships || []);
}

/* ---------- 分布曲线 ---------- */
function distChart(T) {
  const W = 1000, H = 260, PADL = 46, PADR = 16, PADT = 34, PADB = 34;
  const lo = 0, hi = 3000;
  const x = (v) => PADL + ((v - lo) / (hi - lo)) * (W - PADL - PADR);
  const y = (d) => PADT + (1 - d) * (H - PADT - PADB);

  // 实况分布：由 wowsdb 公开档位拟合出的密度曲线（不再是假设正态）
  let curve;
  if (DIST && Array.isArray(DIST.t) && DIST.t.length > 10) {
    curve = DIST.t.map((t, i) => [t, DIST.f[i]]);
  } else {
    curve = [];
    for (let v = lo; v <= hi; v += 10) curve.push([v, Math.exp(-0.5 * Math.pow((v - 1500) / 500, 2))]);
  }
  // 曲线两端补到坐标轴边沿，避免悬空
  if (curve[0][0] > lo) curve.unshift([lo, 0]);
  if (curve[curve.length - 1][0] < hi) curve.push([hi, 0]);

  const fAt = (t) => {
    const c = curve;
    if (t <= c[0][0]) return c[0][1];
    if (t >= c[c.length - 1][0]) return c[c.length - 1][1];
    let i = 0;
    while (i < c.length - 2 && t > c[i + 1][0]) i++;
    const [t0, f0] = c[i];
    const [t1, f1] = c[i + 1];
    return f0 + (f1 - f0) * ((t - t0) / Math.max(1e-9, t1 - t0));
  };

  const pts = curve.map(([t, f]) => [x(t), y(f)]);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');

  const clampT = Math.max(lo, Math.min(hi, T));
  const fillPts = pts.filter((p, i) => curve[i][0] >= clampT);
  const fill = fillPts.length
    ? `M${x(clampT).toFixed(1)},${y(0).toFixed(1)} L${x(clampT).toFixed(1)},${y(fAt(clampT)).toFixed(1)} `
      + fillPts.map((p) => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
      + ` L${pts[pts.length - 1][0].toFixed(1)},${y(0).toFixed(1)} Z`
    : '';

  const ticks = [0, 500, 1000, 1500, 2000, 2500, 3000].map((v) => {
    const px = x(v);
    const label = v === 1500 ? '1500 中位' : String(v);
    return `<line x1="${px.toFixed(1)}" y1="${H - PADB}" x2="${px.toFixed(1)}" y2="${H - PADB + 5}" stroke="rgba(255,255,255,.25)" />
      <text x="${px.toFixed(1)}" y="${H - PADB + 20}" fill="#65748c" font-size="11" text-anchor="middle">${label}</text>`;
  }).join('');

  const guide = Math.abs(T - 1500) > 1
    ? `<line x1="${x(1500)}" y1="${PADT}" x2="${x(1500)}" y2="${H - PADB}" stroke="rgba(255,255,255,.18)" stroke-dasharray="4 4" />`
    : '';

  return `<svg viewBox="0 0 ${W} ${H}" class="dist" preserveAspectRatio="none">
    <defs><linearGradient id="dg" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#4cc9f0" stop-opacity=".55"/>
      <stop offset="1" stop-color="#e8b455" stop-opacity=".35"/>
    </linearGradient></defs>
    <path d="${fill}" fill="url(#dg)" />
    <path d="${line}" fill="none" stroke="#4cc9f0" stroke-width="2.4" />
    ${guide}
    <line x1="${x(clampT).toFixed(1)}" y1="${PADT}" x2="${x(clampT).toFixed(1)}" y2="${H - PADB}" stroke="#e8b455" stroke-width="2" />
    <circle cx="${x(clampT).toFixed(1)}" cy="${y(fAt(clampT)).toFixed(1)}" r="4.5" fill="#e8b455" />
    <text x="${x(clampT).toFixed(1)}" y="14" fill="#e8b455" font-size="13" font-weight="700" text-anchor="middle">你 ${Math.round(T)}</text>
    <text x="8" y="14" fill="#65748c" font-size="11">玩家人数</text>
    ${ticks}
  </svg>`;
}
/* ---------- 舰船列表：排序 + 分页 ---------- */
const PAGE_SIZE = 20;
let SHIP_STATE = { list: [], sort: 'battles', dir: -1, page: 1 };

function bindShips(list) {
  SHIP_STATE = { list, sort: 'battles', dir: -1, page: 1, tier: 'all', cls: 'all' };
  const card = document.getElementById('shipcard');
  if (!card) return;

  const tierSel = card.querySelector('#tierFilter');
  const classSel = card.querySelector('#classFilter');

  // 两个下拉的计数互相联动：等级计数受舰种影响，舰种计数受等级影响
  const renderFilters = () => {
    const byClass = SHIP_STATE.cls === 'all' ? list : list.filter((s) => s.type === SHIP_STATE.cls);
    const byTier = SHIP_STATE.tier === 'all' ? list : list.filter((s) => String(s.tier) === SHIP_STATE.tier);

    const tiers = [...new Set(byClass.map((s) => s.tier))].sort((a, b) => a - b);
    tierSel.innerHTML = '<option value="all">全部等级</option>' + tiers.map((t) =>
      '<option value="' + t + '">' + t + ' 级 (' + byClass.filter((s) => s.tier === t).length + ')</option>',
    ).join('');
    if (!tiers.some((t) => String(t) === SHIP_STATE.tier)) SHIP_STATE.tier = 'all';
    tierSel.value = SHIP_STATE.tier;

    const classes = [...new Set(byTier.map((s) => s.type))];
    classSel.innerHTML = '<option value="all">全部舰种</option>' + classes.map((c) =>
      '<option value="' + c + '">' + (CLASS_NAME[c] || c) + ' (' + byTier.filter((s) => s.type === c).length + ')</option>',
    ).join('');
    if (!classes.includes(SHIP_STATE.cls)) SHIP_STATE.cls = 'all';
    classSel.value = SHIP_STATE.cls;
  };

  tierSel.addEventListener('change', () => {
    SHIP_STATE.tier = tierSel.value;
    SHIP_STATE.page = 1;
    renderFilters();
    drawShips();
  });

  classSel.addEventListener('change', () => {
    SHIP_STATE.cls = classSel.value;
    SHIP_STATE.page = 1;
    renderFilters();
    drawShips();
  });

  renderFilters();

  card.querySelectorAll('.sorts button').forEach((b) => {
    b.addEventListener('click', () => {
      const s = b.dataset.sort;
      if (SHIP_STATE.sort === s) SHIP_STATE.dir *= -1;
      else { SHIP_STATE.sort = s; SHIP_STATE.dir = -1; }
      SHIP_STATE.page = 1;
      drawShips();
    });
  });

  const pager = document.getElementById('shipPager');
  pager.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.p === 'prev') SHIP_STATE.page--;
    if (b.dataset.p === 'next') SHIP_STATE.page++;
    drawShips();
  });

  // 整行可点：新窗口打开该船详情（点名字走 <a>，这里兜住其余区域）
  document.getElementById('shipBody').addEventListener('click', (e) => {
    if (e.target.closest('a')) return;
    const tr = e.target.closest('tr[data-href]');
    if (!tr) return;
    window.open(tr.dataset.href, '_blank', 'noopener');
  });

  drawShips();
}

function sortShips() {
  const keyOf = (x) => (SHIP_STATE.sort === 'battles' ? x.battles : SHIP_STATE.sort === 'tier' ? x.tier : x.tShip);
  const pool = SHIP_STATE.list.filter((s) =>
    (SHIP_STATE.tier === 'all' || String(s.tier) === SHIP_STATE.tier) &&
    (SHIP_STATE.cls === 'all' || s.type === SHIP_STATE.cls));
  return [...pool].sort((a, b) => {
    let d = (keyOf(a) - keyOf(b)) * SHIP_STATE.dir;
    if (d !== 0) return d;
    d = b.battles - a.battles;
    if (d !== 0) return d;
    return String(a.name).localeCompare(String(b.name), 'zh');
  });
}

function filterTag() {
  const tags = [];
  if (SHIP_STATE.tier !== 'all') tags.push(SHIP_STATE.tier + ' 级');
  if (SHIP_STATE.cls !== 'all') tags.push(CLASS_NAME[SHIP_STATE.cls] || SHIP_STATE.cls);
  return tags.length ? '（' + tags.join(' · ') + '）' : '';
}

function drawShips() {
  const card = document.getElementById('shipcard');
  if (!card) return;
  const sorted = sortShips();
  const total = sorted.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  SHIP_STATE.page = Math.min(Math.max(1, SHIP_STATE.page), pages);
  const start = (SHIP_STATE.page - 1) * PAGE_SIZE;
  const slice = sorted.slice(start, start + PAGE_SIZE);

  const rows = slice.map((sh) => {
    const b = bandOf(sh.tShip);
    const shrink = (sh.battles / (sh.battles + 30) * 100).toFixed(0);
    const href = `/ship.html?q=${encodeURIComponent(CURRENT_Q)}&sid=${sh.sid}`;
    return `<tr data-href="${escapeHtml(href)}" title="查看 ${escapeHtml(sh.name)} 的详细数据">
      <td><a class="shiplink" href="${escapeHtml(href)}" target="_blank" rel="noopener"><span class="tier">${sh.tier}</span>${escapeHtml(sh.name)}<span class="ext">↗</span></a></td>
      <td>${fmt(sh.battles)}</td>
      <td style="color:#65748c">${shrink}%</td>
      <td>${sh.C.toFixed(2)}</td>
      <td><span class="tpill" style="color:${b[2]};background:${b[2]}1f">${Math.round(sh.tShip)}</span></td>
    </tr>`;
  }).join('');

  document.getElementById('shipBody').innerHTML = rows ||
    '<tr><td colspan="5" class="empty">没有满足条件的舰船</td></tr>';

  card.querySelectorAll('.sorts button').forEach((b) => {
    const active = b.dataset.sort === SHIP_STATE.sort;
    b.classList.toggle('active', active);
    const arrow = active ? (SHIP_STATE.dir === -1 ? ' ↓' : ' ↑') : '';
    const label = { battles: '场次', tier: '等级', score: '单船评分' }[b.dataset.sort];
    b.textContent = label + arrow;
  });

  document.getElementById('shipPager').innerHTML = `
    <button data-p="prev" ${SHIP_STATE.page <= 1 ? 'disabled' : ''}>上一页</button>
    <span>第 ${SHIP_STATE.page} / ${pages} 页 · 共 ${fmt(total)} 艘${filterTag()}</span>
    <button data-p="next" ${SHIP_STATE.page >= pages ? 'disabled' : ''}>下一页</button>`;
}
