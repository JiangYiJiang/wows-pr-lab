'use strict';
/**
 * 港口资产 Voronoi 树图
 *
 * 整圆按「大类」先切，再在大类内部按「单船」二次切割，
 * 每一块的面积严格正比于该船 / 该类的达布隆等值。
 *
 * 依赖 vendor/ 下的 d3 UMD 包（顺序加载，全部挂在 window.d3 上）：
 *   d3-dispatch → d3-timer → d3-array → d3-polygon → d3-hierarchy
 *   → d3-weighted-voronoi → d3-voronoi-map → d3-voronoi-treemap
 */
(function () {
  const VB = 1000;            // viewBox 边长
  const CX = VB / 2;
  const CY = VB / 2;
  const R = 494;
  const ITERATIONS = 20;      // 528 个叶子节点时的实测耗时拐点：20 次 ≈ 0.8s，50 次 ≈ 1.8s

  const PALETTE = {
    '银币': '#3f9c78',
    '煤炭': '#8b78c9',
    '钢铁': '#4a86c8',
    '研发点': '#d4794a',
    '达布隆': '#d9a441',
    '白': '#93a3ba',
    '绿': '#5cb387',
    '蓝': '#5599dd',
    '红': '#dd6363',
    '金': '#d9a441',
    '未知': '#6f7a8c',
  };

  const KIND_ORDER = ['银币', '煤炭', '钢铁', '研发点', '达布隆'];
  const RARITY_ORDER = ['白', '绿', '蓝', '红', '金', '未知'];

  /* ---------- 归类 ---------- */

  function kindOf(s) {
    if (s.kind === 'resource') return s.resourceLabel || '其他';
    if (s.kind === 'gold') return '达布隆';
    if (s.kind === 'credit') return '银币';
    return '无价';
  }

  function rarityOf(s) {
    return ['白', '绿', '蓝', '红', '金'].indexOf(s.rarity) >= 0 ? s.rarity : '未知';
  }

  /* ---------- 几何工具 ---------- */

  function circlePolygon(cx, cy, r, n) {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return pts;
  }

  function toPath(poly) {
    let d = 'M' + poly[0][0].toFixed(1) + ',' + poly[0][1].toFixed(1);
    for (let i = 1; i < poly.length; i++) {
      d += 'L' + poly[i][0].toFixed(1) + ',' + poly[i][1].toFixed(1);
    }
    return d + 'Z';
  }

  function centroidOf(poly) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const f = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
      a += f;
      cx += (poly[j][0] + poly[i][0]) * f;
      cy += (poly[j][1] + poly[i][1]) * f;
    }
    a *= 0.5;
    if (!a) return [poly[0][0], poly[0][1]];
    return [cx / (6 * a), cy / (6 * a)];
  }

  /* ---------- 配色：主色 + 明度阶梯 ---------- */

  function hexToHsl(hex) {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const l = (mx + mn) / 2;
    if (mx === mn) return [0, 0, l * 100];
    const d = mx - mn;
    const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    let h;
    if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (mx === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
    return [h * 360, s * 100, l * 100];
  }

  // 明度阶梯：相邻两层差 6~9，随机错开避免同色相邻
  const STEPS = [0, 7, -6, 14, -12, 21, -19, 28, -26, 35, -33, 42, -40];

  function shade(hex, i) {
    const hsl = hexToHsl(hex);
    const d = STEPS[i % STEPS.length];
    return 'hsl(' + hsl[0].toFixed(0) + ' ' + Math.max(22, hsl[1] * 0.78).toFixed(0) + '% ' +
      Math.max(28, Math.min(58, hsl[2] + d)).toFixed(0) + '%)';
  }

  /* ---------- 固定随机源，保证同一份数据每次布局一致 ---------- */

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------- 建树 ---------- */

  function buildTree(ships, order, keyFn) {
    const buckets = new Map();
    for (let i = 0; i < ships.length; i++) {
      const s = ships[i];
      if (!(s.dv > 0)) continue;
      const k = keyFn(s);
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(s);
    }

    const keys = order.filter((k) => buckets.has(k));
    buckets.forEach((_, k) => { if (keys.indexOf(k) < 0) keys.push(k); });

    const children = keys.map((k) => {
      const arr = buckets.get(k).slice().sort((a, b) => b.dv - a.dv);
      return {
        name: k,
        children: arr.map((s) => ({
          name: s.name,
          value: s.dv,
          tier: s.tier,
          dv: s.dv,
        })),
      };
    });

    return { name: 'root', children: children };
  }

  /* ---------- 布局 + 渲染 ---------- */

  function drawCircle(tree) {
    const root = d3.hierarchy(tree).sum((d) => d.value || 0);
    d3.voronoiTreemap()
      .clip(circlePolygon(CX, CY, R, 96))
      .maxIterationCount(ITERATIONS)
      .convergenceRatio(0.01)
      .prng(mulberry32(20261201))(root);

    const cells = [];
    const borders = [];
    const labels = [];
    const legend = [];
    const total = root.value;

    for (let gi = 0; gi < root.children.length; gi++) {
      const group = root.children[gi];
      if (!group.polygon) continue;

      const base = PALETTE[group.data.name] || '#6f7a8c';
      const pct = (group.value / total) * 100;
      const count = group.children ? group.children.length : 0;

      borders.push('<path d="' + toPath(group.polygon) +
        '" fill="none" stroke="#080d16" stroke-width="8" stroke-linejoin="round"/>');

      if (group.children) {
        for (let ci = 0; ci < group.children.length; ci++) {
          const c = group.children[ci];
          if (!c.polygon) continue;
          const tip = c.data.name + ' · T' + c.data.tier + ' · ' + Math.round(c.data.dv).toLocaleString('en-US') + ' 达布隆';
          cells.push('<path d="' + toPath(c.polygon) + '" fill="' + shade(base, ci) +
            '" stroke="#0b1220" stroke-width="1.5" stroke-linejoin="round"><title>' + tip + '</title></path>');
        }
      }

      if (pct >= 4) {
        const p = centroidOf(group.polygon);
        const fs = pct >= 12 ? 34 : (pct >= 7 ? 28 : 23);
        labels.push('<text x="' + p[0].toFixed(0) + '" y="' + (p[1] - fs * 0.16).toFixed(0) +
          '" text-anchor="middle" fill="#ffffff" font-size="' + fs + '" font-weight="700">' + group.data.name + '</text>');
        labels.push('<text x="' + p[0].toFixed(0) + '" y="' + (p[1] + fs * 0.86).toFixed(0) +
          '" text-anchor="middle" fill="rgba(255,255,255,.72)" font-size="' + (fs * 0.66).toFixed(0) + '">' + pct.toFixed(1) + '%</text>');
      }

      legend.push(
        '<span class="vlg"><i style="background:' + base + '"></i>' +
        group.data.name + ' <b>' + pct.toFixed(1) + '%</b>' +
        '<em>' + count + ' 艘</em></span>'
      );
    }

    return {
      svg: '<svg viewBox="0 0 ' + VB + ' ' + VB + '" xmlns="http://www.w3.org/2000/svg" role="img">' +
        '<defs><radialGradient id="vbg" cx="50%" cy="42%" r="58%">' +
        '<stop offset="0%" stop-color="#16223a"/><stop offset="100%" stop-color="#0a111d"/>' +
        '</radialGradient></defs>' +
        '<circle cx="' + CX + '" cy="' + CY + '" r="' + R + '" fill="url(#vbg)"/>' +
        cells.join('') + borders.join('') + labels.join('') +
        '</svg>',
      legend: legend.join(''),
      sectors: cells.length,
    };
  }

  /* ---------- 对外入口：两圆依次绘制，中间让出主线程 ---------- */

  function render(ships) {
    const stageA = document.getElementById('vc-kind');
    const stageB = document.getElementById('vc-rarity');
    const lgA = document.getElementById('lg-kind');
    const lgB = document.getElementById('lg-rarity');
    if (!stageA || !stageB) return;

    if (!window.d3 || !d3.voronoiTreemap) {
      stageA.innerHTML = '<div class="vchartfail">图表组件未加载</div>';
      stageB.innerHTML = '<div class="vchartfail">图表组件未加载</div>';
      return;
    }

    const treeA = buildTree(ships, KIND_ORDER, kindOf);
    const treeB = buildTree(ships, RARITY_ORDER, rarityOf);

    const jobs = [
      { tree: treeA, stage: stageA, legend: lgA },
      { tree: treeB, stage: stageB, legend: lgB },
    ];

    let i = 0;
    function step() {
      if (i >= jobs.length) return;
      const job = jobs[i++];
      try {
        const res = drawCircle(job.tree);
        job.stage.innerHTML = res.svg;
        if (job.legend) job.legend.innerHTML = res.legend;
      } catch (err) {
        job.stage.innerHTML = '<div class="vchartfail">绘制失败：' + (err && err.message ? err.message : err) + '</div>';
      }
      setTimeout(step, 24);
    }
    setTimeout(step, 24);
  }

  window.VoronoiChart = { render: render };
})();
