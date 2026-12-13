'use strict';

/* 船坞估值 PK：两个玩家的「按计价货币」圆形资产图并排，圆的面积正比于港区总价值 */

const $ = (s) => document.querySelector(s);
const out = $('#out');
const qa = $('#qa');
const qb = $('#qb');
const btn = $('#go');

const fmt = (n, d = 0) => Number(n || 0).toLocaleString('en-US', {
  minimumFractionDigits: d, maximumFractionDigits: d,
});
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

/**
 * 口径是否含「港内未出击的船」
 *   port / snapshot 含     → full
 *   played 只含出击过的     → 不含
 * 两边 full 不一致时，总值、差值、占比、半径比都不能直接比。
 */
const FULL = (d) => d.source === 'official-port' || d.source === 'official-snapshot';

const md = (ts) => {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  return d.toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short' });
};

function srcBadge(d) {
  if (d.source === 'official-port') return '<i class="vsrc port">港口</i>';
  if (d.source === 'official-snapshot') {
    return `<i class="vsrc snap">快照${d.snapshotAt ? ' ' + md(d.snapshotAt) : ''}</i>`;
  }
  return '<i class="vsrc played">战绩</i>';
}

// 原始数量用中式单位，避免一屏全是长数字
function cn(n) {
  const v = Number(n || 0);
  if (!v) return '0';
  if (v >= 1e8) return (v / 1e8).toFixed(2) + ' 亿';
  if (v >= 1e4) return (v / 1e4).toFixed(v >= 1e6 ? 0 : 1) + ' 万';
  return fmt(v);
}

const KINDS = [
  { key: 'credit', label: '银币', dub: 'creditDub', raw: 'credit' },
  { key: 'coal', label: '煤炭', dub: 'coalDub', raw: 'coal' },
  { key: 'steel', label: '钢铁', dub: 'steelDub', raw: 'steel' },
  { key: 'research', label: '研发点', dub: 'researchDub', raw: 'research' },
  { key: 'gold', label: '达布隆', dub: 'goldDub', raw: 'gold' },
];

let BUSY = false;

btn.addEventListener('click', () => run());
[qa, qb].forEach((el) => el.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); }));

(function init() {
  const p = new URLSearchParams(location.search);
  const a = (p.get('a') || '').trim();
  const b = (p.get('b') || '').trim();
  if (a) qa.value = a;
  if (b) qb.value = b;
  if (a && b) run();
})();

function fail(msg) {
  out.innerHTML = `<div class="error">${esc(msg)}</div>`;
}

function fetchVal(q) {
  return fetch('/api/valuation?q=' + encodeURIComponent(q), { signal: AbortSignal.timeout(45000) })
    .then((r) => r.json())
    .catch(e => ({ ok: false, error: e.name === 'TimeoutError' ? '查询超时，请重试' : '网络请求失败，请重试' }));
}

function run() {
  const A = qa.value.trim();
  const B = qb.value.trim();
  if (BUSY) return;
  if (!A || !B) { fail('请填两位玩家的昵称'); return; }
  if (A.toLowerCase() === B.toLowerCase()) { fail('两边的玩家是同一个人，换一个再来'); return; }

  BUSY = true;
  btn.disabled = true;
  out.innerHTML = `<div class="card"><div class="loading"><span class="spinner"></span>
    正在分别估算 ${esc(A)} 与 ${esc(B)} 的港区…</div></div>`;

  Promise.all([fetchVal(A), fetchVal(B)])
    .then(([a, b]) => {
      const errs = [];
      if (!a || !a.ok) errs.push(`${A}：${(a && a.error) || '查询失败'}`);
      if (!b || !b.ok) errs.push(`${B}：${(b && b.error) || '查询失败'}`);
      if (errs.length) throw new Error(errs.join('；'));
      render(a, b);
    })
    .catch((e) => fail(e.message))
    .finally(() => { BUSY = false; btn.disabled = false; });
}

/* ---------- 小工具 ---------- */

function srcText(d) {
  const s = SOURCE_LABEL[d.source] || '官方战绩船池';
  const miss = d.summary.missingCount ? ` · ${d.summary.missingCount} 艘缺单价` : '';
  return s + miss;
}

function deltaCell(a, b, mixed) {
  // 口径不同时差值没有意义，用 ≈ 代替具体数字，避免被当成结论
  if (mixed) return '<td class="eq mix">≈</td>';
  const d = a - b;
  if (!d) return '<td class="eq">—</td>';
  const cls = d > 0 ? 'up' : 'dn';
  return `<td class="${cls}">${d > 0 ? '+' : '−'}${fmt(Math.abs(d))}</td>`;
}

function row(label, aHtml, bHtml, deltaHtml) {
  return `<tr><td>${label}</td><td>${aHtml}</td><td>${bHtml}</td>${deltaHtml}</tr>`;
}

/* ---------- 渲染 ---------- */

function render(a, b) {
  const sa = a.summary;
  const sb = b.summary;
  const ta = Number(sa.total) || 0;
  const tb = Number(sb.total) || 0;
  const maxT = Math.max(ta, tb, 1);
  const minT = Math.max(Math.min(ta, tb), 1);
  const ratio = Math.sqrt(maxT / minT);          // 圆半径之比
  const win = ta === tb ? 0 : (ta > tb ? 1 : 2);
  const MIX = FULL(a) !== FULL(b);               // 两边口径不同：差值/占比不作数

  const pctA = ta + tb > 0 ? (ta / (ta + tb)) * 100 : 50;
  const pctB = 100 - pctA;

  const sidsA = new Set(a.ships.map((s) => s.sid));
  const sidsB = new Set(b.ships.map((s) => s.sid));
  const shared = [...sidsA].filter((id) => sidsB.has(id)).length;
  const onlyA = a.ships.filter((s) => !sidsB.has(s.sid));
  const onlyB = b.ships.filter((s) => !sidsA.has(s.sid));
  const topA = onlyA.slice(0, 5);   // ships 已按 dv 降序
  const topB = onlyB.slice(0, 5);

  const avgA = sa.shipsCount ? ta / sa.shipsCount : 0;
  const avgB = sb.shipsCount ? tb / sb.shipsCount : 0;
  const bestA = a.ships[0];
  const bestB = b.ships[0];

  const kindRows = KINDS.map((k) => {
    const va = Number(sa[k.dub]) || 0;
    const vb = Number(sb[k.dub]) || 0;
    const ra = Number(sa[k.raw]) || 0;
    const rb = Number(sb[k.raw]) || 0;
    if (!va && !vb && !ra && !rb) return '';
    return row(
      k.label,
      `<b>${fmt2(va)}</b><span class="raw">${cn(ra)}</span>`,
      `<b>${fmt2(vb)}</b><span class="raw">${cn(rb)}</span>`,
      deltaCell(va, vb, MIX)
    );
  }).join('');

  const sideHtml = (d, cls, isWin) => `
    <div class="vpk-side ${cls}${isWin ? ' win' : ''}">
      <div class="vpk-nm">${esc(d.player.name || '')}</div>
      <div class="vpk-total">${fmt(d.summary.total)}<span>达布隆</span></div>
      <div class="vpk-sub">${d.summary.shipsCount} 艘 ${srcBadge(d)}</div>
    </div>`;

  out.innerHTML = `
  <div class="card">
    <div class="vpk-summary">
      ${sideHtml(a, 'a', win === 1 && !MIX)}
      <div class="vpk-mid">
        <div class="vpk-vs">VS</div>
        <div class="vpk-ratio">${MIX ? '≈' : '×'}${(maxT / minT).toFixed(2)}</div>
        <div class="vpk-dlt${MIX ? ' mix' : ''}">${MIX
          ? '口径不同'
          : `差 ${fmt(Math.abs(ta - tb))}<br />半径比 ${ratio.toFixed(2)}`}</div>
      </div>
      ${sideHtml(b, 'b', win === 2 && !MIX)}
    </div>
    ${MIX ? '' : `<div class="vpk-share" title="按港区总价值占比">
      <i class="a" style="width:${pctA.toFixed(2)}%">${pctA >= 14 ? pctA.toFixed(1) + '%' : ''}</i>
      <i class="b" style="width:${pctB.toFixed(2)}%">${pctB >= 14 ? pctB.toFixed(1) + '%' : ''}</i>
    </div>`}
  </div>

  <div class="card">
    <div class="sec-title">数据总览</div>
    <div class="vpk-tblwrap">
      <table class="vpkt">
        <colgroup><col /><col /><col /><col /></colgroup>
        <thead><tr>
          <th>项目</th>
          <th>${esc(a.player.name || 'A')} ${srcBadge(a)}</th>
          <th>${esc(b.player.name || 'B')} ${srcBadge(b)}</th>
          <th>差值</th>
        </tr></thead>
        <tbody>
          <tr class="sum">
            <td>港区总价值</td>
            <td><b>${fmt(ta)}</b></td>
            <td><b>${fmt(tb)}</b></td>
            ${deltaCell(ta, tb, MIX)}
          </tr>
          ${kindRows}
          ${row('舰船数', `${sa.shipsCount}<span class="raw">有价 ${sa.pricedCount}</span>`,
            `${sb.shipsCount}<span class="raw">有价 ${sb.pricedCount}</span>`, deltaCell(sa.shipsCount, sb.shipsCount, MIX))}
          ${row('平均每艘', `<b>${fmt(avgA)}</b>`, `<b>${fmt(avgB)}</b>`, deltaCell(Math.round(avgA), Math.round(avgB), MIX))}
          ${row('最贵单船',
            bestA ? `${esc(bestA.name)}<span class="raw">${fmt(bestA.dv)}</span>` : '—',
            bestB ? `${esc(bestB.name)}<span class="raw">${fmt(bestB.dv)}</span>` : '—',
            deltaCell(bestA ? bestA.dv : 0, bestB ? bestB.dv : 0, MIX))}
          ${row('船池', `${onlyA.length}<span class="raw">仅 A 持有</span>`,
            `${onlyB.length}<span class="raw">仅 B 持有</span>`,
            `<td class="eq">共同 ${shared}</td>`)}
        </tbody>
      </table>
    </div>
  </div>

  <div class="card">
    <div class="sec-title">资产图 · 按计价货币（圆面积 ∝ 港区总价值）</div>
    <div class="vpk-charts">
      <div class="vpk-col">
        <div class="vpk-stage vchartstage" id="vpk-a"><div class="vchartload">正在划分资产…</div></div>
        <div class="vpk-cap"><b>${esc(a.player.name || 'A')}</b>${fmt(ta)} 达布隆 · ${sa.shipsCount} 艘 ${srcBadge(a)}</div>
      </div>
      <div class="vpk-col">
        <div class="vpk-stage vchartstage" id="vpk-b"><div class="vchartload">正在划分资产…</div></div>
        <div class="vpk-cap"><b>${esc(b.player.name || 'B')}</b>${fmt(tb)} 达布隆 · ${sb.shipsCount} 艘 ${srcBadge(b)}</div>
      </div>
    </div>
    <div class="vchartlegend" id="vpk-lg">${legendHtml(a, b)}</div>
  </div>

  <div class="card">
    <div class="sec-title">船池差异</div>
    <div class="vpk-cols2">
      <div>
        <div class="vpk-r"><span class="n">仅 ${esc(a.player.name || 'A')} 持有 · ${onlyA.length} 艘</span>
          <span class="v">${fmt(sumDv(onlyA))}</span></div>
        ${topA.length ? topA.map((s) => `
          <div class="vpk-r"><span class="n">${esc(s.name)} <span class="raw">T${s.tier} ${esc(s.typeCn)}</span></span>
            <span class="v">${fmt(s.dv)}</span></div>`).join('') : '<div class="vpk-empty">没有独有的船</div>'}
      </div>
      <div>
        <div class="vpk-r"><span class="n">仅 ${esc(b.player.name || 'B')} 持有 · ${onlyB.length} 艘</span>
          <span class="v">${fmt(sumDv(onlyB))}</span></div>
        ${topB.length ? topB.map((s) => `
          <div class="vpk-r"><span class="n">${esc(s.name)} <span class="raw">T${s.tier} ${esc(s.typeCn)}</span></span>
            <span class="v">${fmt(s.dv)}</span></div>`).join('') : '<div class="vpk-empty">没有独有的船</div>'}
      </div>
    </div>
    <div class="vpk-empty" style="margin-top:12px">
      共同持有 ${shared} 艘，合计 ${fmt(sumDv(a.ships.filter((s) => sidsB.has(s.sid))))} 达布隆（同一批船，两边计价一致）
    </div>
  </div>`;

  paintCharts(a, b, ta, tb);
}

function sumDv(list) {
  let n = 0;
  for (let i = 0; i < list.length; i++) n += Number(list[i].dv) || 0;
  return Math.round(n);
}

function legendHtml(a, b) {
  const names = [];
  const pa = a.ships;
  const pb = b.ships;
  const has = (kind) => pa.some((s) => kindOf(s) === kind) || pb.some((s) => kindOf(s) === kind);
  const order = (window.VoronoiChart && window.VoronoiChart.kindOrder) || ['银币', '煤炭', '钢铁', '研发点', '达布隆'];
  const pal = (window.VoronoiChart && window.VoronoiChart.palette) || {};
  order.forEach((k) => {
    if (!has(k)) return;
    names.push(`<span class="vlg"><i style="background:${pal[k] || '#888'}"></i>${k}</span>`);
  });
  return names.join('');
}

function kindOf(s) {
  if (s.kind === 'resource') return s.resourceLabel || '资源';
  if (s.kind === 'gold') return '达布隆';
  if (s.kind === 'credit') return '银币';
  return '无价';
}

/* ---------- 两个圆：面积 ∝ 总值 ---------- */

function paintCharts(a, b, ta, tb) {
  const elA = $('#vpk-a');
  const elB = $('#vpk-b');
  if (!elA || !elB) return;
  if (!window.VoronoiChart || !window.VoronoiChart.drawInto) {
    elA.innerHTML = '<div class="vchartfail">图表组件未加载</div>';
    return;
  }

  const maxT = Math.max(ta, tb, 1);
  const MAXW = 430;                                  // 大圆直径（px）
  const wa = Math.max(150, Math.round(MAXW * Math.sqrt(ta / maxT)));
  const wb = Math.max(150, Math.round(MAXW * Math.sqrt(tb / maxT)));
  elA.style.width = wa + 'px';
  elB.style.width = wb + 'px';

  if (!ta) { elA.innerHTML = '<div class="vchartfail">这家的船都没有单价</div>'; }
  else window.VoronoiChart.drawInto(elA, a.ships, 'kind', () => {
    if (!tb) { elB.innerHTML = '<div class="vchartfail">这家的船都没有单价</div>'; return; }
    window.VoronoiChart.drawInto(elB, b.ships, 'kind');
  });
}
