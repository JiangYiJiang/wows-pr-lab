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

let DATA = null;
let FILTER = '';
let BUSY = false;

btn.addEventListener('click', () => search(input.value));
input.addEventListener('keydown', (e) => { if (e.key === 'Enter') search(input.value); });

(function init() {
  const q = new URLSearchParams(location.search).get('q');
  if (q) { input.value = q; search(q); }
})();

function search(q) {
  q = (q || '').trim();
  if (!q || BUSY) return;
  BUSY = true;
  btn.disabled = true;
  out.innerHTML = `<div class="card"><div class="loading"><span class="spinner"></span>正在计算 ${esc(q)} 的港口价值…</div></div>`;

  fetch('/api/valuation?q=' + encodeURIComponent(q))
    .then((r) => r.json())
    .then((d) => {
      if (!d.ok) throw new Error(d.error || '查询失败');
      DATA = d;
      FILTER = '';
      render(d);
    })
    .catch((e) => { out.innerHTML = `<div class="error">${esc(e.message)}</div>`; })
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

function rowsHtml(ships) {
  const list = ships.filter((r) => {
    if (!FILTER) return true;
    return String(r.name || '').toLowerCase().includes(FILTER)
      || String(r.typeCn || '').toLowerCase().includes(FILTER)
      || String(r.nationCn || '').toLowerCase().includes(FILTER);
  });
  if (!list.length) {
    return '<tr><td colspan="7" class="dim" style="text-align:center;padding:26px">没有匹配的舰船</td></tr>';
  }
  return list.map((r) => `<tr data-r="${esc(r.rarity || '')}">
    <td>${esc(r.name)}<div class="dim" style="font-size:11px">${esc(r.nationCn)}</div></td>
    <td class="dim">${r.tier}</td>
    <td>${rarityCell(r)}</td>
    <td class="dim">${esc(r.typeCn)}</td>
    <td><span class="vkind ${r.kind}">${esc(kindLabel(r))}</span></td>
    <td class="num dim">${priceText(r)}</td>
    <td class="num"><b>${r.dv ? fmt2(r.dv) : '<span class="dim">—</span>'}</b></td>
  </tr>`).join('');
}

function render(d) {
  const s = d.summary;
  const src = d.source === 'yuyuko' ? '第三方船池快照' : '官方战绩船池';
  const cover = s.missingCount ? ` · ${s.missingCount} 艘未收录单价` : '';
  const note = d.note ? `<div class="vnote">${esc(d.note)}</div>` : '';

  out.innerHTML = `
  <div class="card">
    <div class="vtotal">
      <div class="vlabel">港区总价值</div>
      <div class="vnum">${fmt(s.total)}<span>达布隆</span></div>
      <div class="vsub">${esc(d.player.name || '')} · ${s.shipsCount} 艘 · ${src}${cover}</div>
    </div>
    <div class="vgrid">
      ${item('credit', '银币', s.credit, s.creditDub)}
      ${item('coal', '煤炭', s.coal, s.coalDub)}
      ${item('steel', '钢铁', s.steel, s.steelDub)}
      ${item('research', '研发点', s.research, s.researchDub)}
      ${item('gold', '达布隆', s.gold, s.goldDub)}
    </div>
    ${note}
  </div>

  <div class="card vchartcard">
    <div class="vchartgrid">
      <div class="vchartbox">
        <div class="vcharttitle">按计价货币</div>
        <div class="vchartstage" id="vc-kind"><div class="vchartload">正在划分资产…</div></div>
        <div class="vchartlegend" id="lg-kind"></div>
      </div>
      <div class="vchartbox">
        <div class="vcharttitle">按稀有度</div>
        <div class="vchartstage" id="vc-rarity"><div class="vchartload">正在划分资产…</div></div>
        <div class="vchartlegend" id="lg-rarity"></div>
      </div>
    </div>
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
        <tbody id="rows">${rowsHtml(d.ships)}</tbody>
      </table>
    </div>
  </div>`;

  const f = $('#f');
  if (f) {
    f.addEventListener('input', () => {
      FILTER = f.value.trim().toLowerCase();
      $('#rows').innerHTML = rowsHtml(DATA.ships);
    });
  }

  if (window.VoronoiChart) window.VoronoiChart.render(d.ships);
}
