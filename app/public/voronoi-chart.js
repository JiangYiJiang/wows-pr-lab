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

  // 字号下限（viewBox 单位）。整圆直径 988 单位，页面上实际约 650px，
  // 缩放比约 0.66，所以 20 单位 ≈ 屏幕上 13px，再小就糊了。
  // 宁可让极小的分类名溢出到邻块，也不做进一步压缩——看不清比压边更糟。
  const MIN_FONT = 20;
  const MIN_PCT = 13;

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
    // 舰种：沿用游戏内识别习惯，潜青 / 驱黄 / 巡蓝 / 战红 / 航紫
    '潜艇': '#3f9a86',
    '驱逐': '#c9a227',
    '巡洋': '#4a86c8',
    '战列': '#c25b4e',
    '航母': '#8b78c9',
    // 国家：13 个系别取色相环上互不重叠的站位，保证相邻大块可辨
    '美国': '#4479ae',
    '德国': '#8e8f96',
    '日本': '#b5534f',
    '法国': '#5b68b0',
    '苏联': '#a8506e',
    '英国': '#3f9784',
    '意大利': '#6f9c46',
    '泛亚': '#a89140',
    '欧洲': '#3d8da8',
    '泛美': '#b5703f',
    '英联邦': '#7959a8',
    '西班牙': '#95569a',
    '荷兰': '#a85280',
    '其他': '#6f7a8c',
  };

  const KIND_ORDER = ['银币', '煤炭', '钢铁', '研发点', '达布隆'];
  const RARITY_ORDER = ['白', '绿', '蓝', '红', '金', '未知'];
  const TYPE_ORDER = ['潜艇', '驱逐', '巡洋', '战列', '航母', '其他'];
  const NATION_ORDER = ['美国', '德国', '日本', '法国', '苏联', '英国', '意大利',
    '泛亚', '欧洲', '泛美', '英联邦', '西班牙', '荷兰', '其他'];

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

  function nationOf(s) {
    return s.nationCn && NATION_ORDER.indexOf(s.nationCn) >= 0 ? s.nationCn : '其他';
  }

  // 全称缩成两个字，色块里的标签才放得下
  const TYPE_SHORT = {
    '潜艇': '潜艇', '驱逐舰': '驱逐', '巡洋舰': '巡洋',
    '战列舰': '战列', '航空母舰': '航母',
  };

  function typeOf(s) {
    const t = TYPE_SHORT[s.typeCn];
    return t && TYPE_ORDER.indexOf(t) >= 0 ? t : '其他';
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

  /**
   * 近似「最大内接圆心」：在包围盒内做网格采样，取离多边形边界最远的那个点。
   * 一级分类名就摆在这个点上——比面积质心稳，凹形、狭长条也不会把字甩到块外。
   */
  function poleOfInaccessibility(poly) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < poly.length; i++) {
      const q = poly[i];
      if (q[0] < x0) x0 = q[0];
      if (q[0] > x1) x1 = q[0];
      if (q[1] < y0) y0 = q[1];
      if (q[1] > y1) y1 = q[1];
    }
    const N = 24;
    let best = 0;
    let bp = [(x0 + x1) / 2, (y0 + y1) / 2];

    for (let i = 1; i < N; i++) {
      const x = x0 + ((x1 - x0) * i) / N;
      for (let j = 1; j < N; j++) {
        const y = y0 + ((y1 - y0) * j) / N;
        if (!pointInPolygon(x, y, poly)) continue;
        const d = distToEdges(x, y, poly);
        if (d > best) { best = d; bp = [x, y]; }
      }
    }
    return { p: bp, r: best, bw: x1 - x0, bh: y1 - y0 };
  }

  function pointInPolygon(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1];
      const xj = poly[j][0], yj = poly[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  /**
   * 把标签锚点往圆心方向收，直到文字包围盒四角都落在圆内。
   * 极小的贴边色块（如占比 0.1%）标签必然大于色块本身，
   * 允许它压到邻块上，但不允许飘到圆外的背景上——那样看着像渲染出错。
   */
  function pullInsideCircle(p, halfW, halfH) {
    let x = p[0], y = p[1];
    const lim = R - 3;
    for (let it = 0; it < 12; it++) {
      let worst = 0;
      for (let sx = -1; sx <= 1; sx += 2) {
        for (let sy = -1; sy <= 1; sy += 2) {
          const d = Math.hypot(x + sx * halfW - CX, y + sy * halfH - CY);
          if (d > worst) worst = d;
        }
      }
      const over = worst - lim;
      if (over <= 0.5) break;
      const dx = CX - x, dy = CY - y;
      const len = Math.hypot(dx, dy);
      if (len < 0.5) break;
      const step = Math.min(over, len);
      x += (dx / len) * step;
      y += (dy / len) * step;
    }
    return [x, y];
  }

  function distToEdges(x, y, poly) {    let best = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const ax = poly[j][0], ay = poly[j][1];
      const bx = poly[i][0], by = poly[i][1];
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      let t = len2 ? ((x - ax) * dx + (y - ay) * dy) / len2 : 0;
      t = t < 0 ? 0 : (t > 1 ? 1 : t);
      const px = ax + dx * t, py = ay + dy * t;
      const d = Math.hypot(x - px, y - py);
      if (d < best) best = d;
    }
    return best;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function fmtNum(n) {
    return Math.round(Number(n) || 0).toLocaleString('en-US');
  }

  /**
   * 一级分类名的二次适配：插入 DOM 后用 getBBox 量真实文字宽度，
   * 超出可用宽度就缩字号，但只缩到 MIN_FONT 为止——再小就放弃收缩、任其压边。
   */
  function fitLabels(scope) {
    const gs = scope.querySelectorAll('.vglabel');
    if (!gs.length) return;
    // 圆在窄屏上会缩小，viewBox 单位换算到屏幕像素的比值随之变小。
    // 按实际渲染宽度反推下限，保证屏幕上不小于 10px（上限 32 单位，防止小屏字号爆炸）
    let k = 0;
    try {
      const rect = scope.querySelector('svg').getBoundingClientRect();
      const w = rect.width || scope.getBoundingClientRect().width;
      if (w > 0) k = w / VB;
    } catch (e) { k = 0; }
    const floor = k > 0 ? Math.min(MIN_FONT * 1.6, Math.max(MIN_FONT, 10 / k)) : MIN_FONT;

    for (let i = 0; i < gs.length; i++) {
      const g = gs[i];
      const aw = parseFloat(g.getAttribute('data-aw'));
      if (!(aw > 0)) continue;
      const texts = g.querySelectorAll('text');

      for (let pass = 0; pass < 3; pass++) {
        let w = 0;
        for (let t = 0; t < texts.length; t++) {
          let bb;
          try { bb = texts[t].getBBox(); } catch (e) { w = 0; break; }
          if (bb.width > w) w = bb.width;
        }
        if (!w || w <= aw) break;
        const s = Math.max(0.5, aw / w);
        for (let t = 0; t < texts.length; t++) {
          const cur = parseFloat(texts[t].getAttribute('font-size')) || 12;
          const isName = t === 0;
          texts[t].setAttribute('font-size',
            Math.max(isName ? floor : Math.max(MIN_PCT, floor * 0.65), cur * s).toFixed(1));
        }
      }
    }
  }

  /**
   * 悬停放大倍数：按色块的线性尺寸 s（viewBox 单位）自适应，
   * 让大小块的「弹起」绝对位移一致——小块的相对放大更夸张，大块只轻微抬起。
   *   s = 100 → 1.16 倍，s = 75 → 1.21 倍，s ≤ 38 → 封顶 1.5 倍
   */
  function popScaleOf(size) {
    const s = Math.max(size || 0, 1);
    return Math.max(1.08, Math.min(1.5, 1 + 16 / s));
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
    // 饱和度下限只做「防止完全失色」，不能拉高：德国是刻意选的钢灰，
    // 强行提到 22% 会变成与法国同色相的蓝紫，13 个系别里就分不出来了
    return 'hsl(' + hsl[0].toFixed(0) + ' ' + Math.max(8, hsl[1] * 0.78).toFixed(0) + '% ' +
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
          typeCn: s.typeCn || '',
          nationCn: s.nationCn || '',
          rarity: rarityOf(s),
          pay: kindOf(s),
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
    const leaves = [];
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
          const frac = c.value / total;
          const p = centroidOf(c.polygon);
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          for (let pi = 0; pi < c.polygon.length; pi++) {
            const q = c.polygon[pi];
            if (q[0] < x0) x0 = q[0];
            if (q[0] > x1) x1 = q[0];
            if (q[1] < y0) y0 = q[1];
            if (q[1] > y1) y1 = q[1];
          }
          const idx = leaves.length;
          leaves.push({
            name: c.data.name,
            tier: c.data.tier,
            dv: c.data.dv,
            typeCn: c.data.typeCn,
            nationCn: c.data.nationCn,
            rarity: c.data.rarity,
            groupLabel: group.data.name,
            pay: c.data.pay,
            pct: frac * 100,
            cx: p[0],
            cy: p[1],
            bh: y1 - y0,
            bw: x1 - x0,
            k: popScaleOf(Math.sqrt((x1 - x0) * (y1 - y0))),
          });
          cells.push('<path class="vcell" data-i="' + idx + '" d="' + toPath(c.polygon) +
            '" fill="' + shade(base, ci) + '" stroke="#0b1220" stroke-width="1.5" stroke-linejoin="round"/>');
        }
      }

      // 一级分类名一律标注，直接压在块内：位置取最大内接圆心，字号按内接圆
      // 直径估一档，插进 DOM 后再由 fitLabels 量真实文字宽度收紧
      const pole = poleOfInaccessibility(group.polygon);
      // 面积极小的狭条多边形（自相交）会让采样出的内接半径偏大，
      // 用「占比换算出的等效圆半径」兜一层，字号才不会离谱
      const rEq = Math.sqrt((pct / 100) * R * R);
      const gr = Math.max(3, Math.min(pole.r, rEq));
      const gname = String(group.data.name);
      // 面积质心落在块内就用质心，它比「最大内接圆心」更靠块中段；
      // 凹形/月牙形质心跑到块外时再退回内接圆心
      const cen = centroidOf(group.polygon);
      let lp = pointInPolygon(cen[0], cen[1], group.polygon) ? cen : pole.p;
      const aw = Math.max(10, gr * 1.7);          // 标签可用宽度
      const fs0 = Math.min(34, Math.max(MIN_FONT, Math.min(aw / Math.max(1, gname.length), gr * 1.15)));
      const showPct = gr >= 14;
      const fsP = Math.max(MIN_PCT, fs0 * 0.62);
      // 文字比色块还大时（贴边小分类），把锚点往圆心收，别飘到圆外
      const hw = Math.max(gname.length * fs0 * 0.52, showPct ? fs0 * 1.9 : 0);
      const hh = showPct ? fs0 * 0.88 : fs0 * 0.62;
      lp = pullInsideCircle(lp, hw / 2, hh / 2);
      // 深色描边垫在字下面：字压到邻块上时仍有轮廓，白字不会糊进亮色块
      const halo = ' stroke="#0a111d" stroke-opacity=".55" paint-order="stroke"';
      labels.push(
        '<g class="vglabel" data-g="' + esc(gname) + '" data-aw="' + aw.toFixed(1) + '">' +
        '<text x="' + lp[0].toFixed(1) + '" y="' +
        (lp[1] - (showPct ? fs0 * 0.34 : 0)).toFixed(1) +
        '" text-anchor="middle" dominant-baseline="middle" fill="#ffffff"' +
        ' stroke-width="' + (fs0 * 0.16).toFixed(1) + '"' + halo +
        ' font-size="' + fs0.toFixed(1) + '" font-weight="700">' + esc(gname) + '</text>' +
        (showPct
          ? '<text x="' + lp[0].toFixed(1) + '" y="' + (lp[1] + fs0 * 0.78).toFixed(1) +
            '" text-anchor="middle" dominant-baseline="middle" fill="rgba(255,255,255,.8)"' +
            ' stroke-width="' + (fsP * 0.16).toFixed(1) + '"' + halo +
            ' font-size="' + fsP.toFixed(1) + '">' + pct.toFixed(1) + '%</text>'
          : '') +
        '</g>'
      );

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
        '<g class="lay-cells">' + cells.join('') + '</g>' +
        '<g class="lay-hover" pointer-events="none"></g>' +
        '<g class="lay-borders">' + borders.join('') + '</g>' +
        '<g class="lay-labels">' + labels.join('') + '</g>' +
        '</svg>',
      legend: legend.join(''),
      sectors: cells.length,
      leaves: leaves,
    };
  }

  /* ---------- 悬停：色块弹起放大 + 高亮 + 浮出船名与价值 ---------- */

  function bindHover(stage, leaves) {
    const svg = stage.querySelector('svg');
    if (!svg || !leaves || !leaves.length) return;

    const layer = svg.querySelector('.lay-hover');
    if (!layer) return;

    // 常驻一张高亮副本，切换色块时只换形状，避免闪烁
    const hot = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    hot.setAttribute('class', 'vhot');
    hot.setAttribute('pointer-events', 'none');
    layer.appendChild(hot);

    let tip = stage.querySelector('.vtip');
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'vtip';
      stage.appendChild(tip);
    }

    let hotIdx = -1;

    // 一级分类名：鼠标进入某个分类的色块区域就把该分类的名字淡出，
    // 免得正好压住鼠标下的单船；换到别的分类时恢复上一个、隐掉当前这个
    const glabels = svg.querySelectorAll('.vglabel');
    let offGroup = null;

    function setGroupLabel(name) {
      if (offGroup === name) return;
      offGroup = name;
      for (let i = 0; i < glabels.length; i++) {
        glabels[i].classList.toggle('off', glabels[i].getAttribute('data-g') === name);
      }
    }

    function clearGroupLabel() {
      if (offGroup === null) return;
      offGroup = null;
      for (let i = 0; i < glabels.length; i++) glabels[i].classList.remove('off');
    }

    function tipHtml(L) {
      const meta = ['T' + L.tier, L.typeCn, L.nationCn].filter(Boolean).join(' · ');
      const rare = L.rarity && L.rarity !== '未知'
        ? ' · <i class="vtiprare" data-r="' + esc(L.rarity) + '">' + esc(L.rarity) + '</i>'
        : '';
      // 大类已经说明了计价货币时就不再重复（按计价货币那张图）
      const pay = L.pay && L.pay !== L.groupLabel ? '计价 ' + esc(L.pay) + ' · ' : '';
      return '<b>' + esc(L.name) + '</b>' +
        '<div class="vtipmeta">' + esc(meta) + rare + '</div>' +
        '<div class="vtipval">' + fmtNum(L.dv) + '<em>达布隆</em></div>' +
        '<div class="vtipbar"><i style="width:' + Math.min(100, L.pct).toFixed(2) + '%"></i></div>' +
        '<div class="vtipsub">' + pay + '占港区 ' + L.pct.toFixed(2) + '%</div>';
    }

    function placeTip(L) {
      const sr = stage.getBoundingClientRect();
      const vr = svg.getBoundingClientRect();
      const kx = vr.width / VB;
      const ky = vr.height / VB;
      const x = (vr.left - sr.left) + L.cx * kx;
      const y = (vr.top - sr.top) + L.cy * ky;
      const halfH = ((L.bh || 0) * ky) / 2;
      const tw = tip.offsetWidth;
      const th = tip.offsetHeight;
      let left = x - tw / 2;
      let top = y - halfH - th - 8;
      let below = false;
      if (top < 4) { top = y + halfH + 8; below = true; }
      const maxLeft = Math.max(4, stage.clientWidth - tw - 4);
      left = Math.max(4, Math.min(maxLeft, left));
      top = Math.max(4, Math.min(stage.clientHeight - th - 4, top));
      tip.style.left = left.toFixed(1) + 'px';
      tip.style.top = top.toFixed(1) + 'px';
      tip.style.transformOrigin =
        (Math.max(0, Math.min(100, ((x - left) / Math.max(tw, 1)) * 100))).toFixed(0) + '% ' +
        (below ? '0%' : '100%');
    }

    function show(idx) {
      if (idx === hotIdx) return;
      const L = leaves[idx];
      if (!L) return;
      hotIdx = idx;
      setGroupLabel(L.groupLabel);

      const src = svg.querySelector('.vcell[data-i="' + idx + '"]');
      if (!src) return;
      hot.setAttribute('d', src.getAttribute('d'));
      hot.setAttribute('fill', src.getAttribute('fill'));
      hot.style.transformOrigin = L.cx.toFixed(1) + 'px ' + L.cy.toFixed(1) + 'px';

      // 先归位再放大：每次切块都重新「弹」一次
      hot.style.transition = 'none';
      hot.style.transform = 'scale(1)';
      hot.classList.add('on');
      void hot.getBoundingClientRect();
      hot.style.transition = '';
      hot.style.transform = 'scale(' + L.k.toFixed(3) + ')';

      tip.innerHTML = tipHtml(L);
      placeTip(L);
      tip.classList.add('on');
    }

    function hide() {
      hotIdx = -1;
      hot.classList.remove('on');
      tip.classList.remove('on');
      clearGroupLabel();
    }

    const cellOf = (t) => (t && t.closest ? t.closest('.vcell') : null);

    svg.addEventListener('mouseover', (e) => {
      const el = cellOf(e.target);
      if (el) show(Number(el.getAttribute('data-i')));
    });

    svg.addEventListener('mouseout', (e) => {
      if (!cellOf(e.target)) return;
      if (cellOf(e.relatedTarget)) return;   // 移到相邻色块，交给下一次 mouseover
      hide();
    });

    svg.addEventListener('mouseleave', hide);
  }

  /* ---------- 四张图：同一份数据，换一种切法 ---------- */

  const CHARTS = [
    { key: 'kind', label: '按计价货币', order: KIND_ORDER, keyFn: kindOf },
    { key: 'type', label: '按舰种', order: TYPE_ORDER, keyFn: typeOf },
    { key: 'rarity', label: '按稀有度', order: RARITY_ORDER, keyFn: rarityOf },
    { key: 'nation', label: '按国家', order: NATION_ORDER, keyFn: nationOf },
  ];

  const STATE = { ships: [], cache: {}, active: 'kind' };

  function chartOf(key) {
    for (let i = 0; i < CHARTS.length; i++) if (CHARTS[i].key === key) return CHARTS[i];
    return CHARTS[0];
  }

  function mount(stage, legend, res) {
    stage.innerHTML = res.svg;
    if (legend) legend.innerHTML = res.legend;
    fitLabels(stage);
    bindHover(stage, res.leaves);
  }

  // 只画当前选中的那张；画过的缓存下来，来回切换不再重算布局
  function paint(key) {
    const cfg = chartOf(key);
    const stage = document.getElementById('vc-stage');
    const legend = document.getElementById('lg');
    if (!stage) return;

    const cached = STATE.cache[cfg.key];
    if (cached) { mount(stage, legend, cached); return; }

    stage.innerHTML = '<div class="vchartload">正在划分资产…</div>';
    if (legend) legend.innerHTML = '';

    setTimeout(() => {
      if (STATE.active !== cfg.key) return;   // 期间切走了，放弃这次布局
      let res;
      try {
        res = drawCircle(buildTree(STATE.ships, cfg.order, cfg.keyFn));
      } catch (err) {
        stage.innerHTML = '<div class="vchartfail">绘制失败：' +
          esc(err && err.message ? err.message : err) + '</div>';
        return;
      }
      STATE.cache[cfg.key] = res;
      if (STATE.active !== cfg.key) return;
      mount(stage, legend, res);
    }, 24);
  }

  function syncTabs() {
    const btns = document.querySelectorAll('#vc-tabs .vtab');
    for (let i = 0; i < btns.length; i++) {
      const on = btns[i].getAttribute('data-k') === STATE.active;
      btns[i].classList.toggle('on', on);
      btns[i].setAttribute('aria-selected', on ? 'true' : 'false');
    }
  }

  function wireTabs() {
    const box = document.getElementById('vc-tabs');
    if (!box || box.getAttribute('data-wired')) return;
    box.setAttribute('data-wired', '1');
    box.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('.vtab') : null;
      if (!btn) return;
      const key = btn.getAttribute('data-k');
      if (!key || key === STATE.active) return;
      STATE.active = key;
      syncTabs();
      paint(key);
    });
  }

  /* ---------- 对外入口 ---------- */

  function render(ships) {
    const stage = document.getElementById('vc-stage');
    if (!stage) return;

    STATE.ships = ships || [];
    STATE.cache = {};   // 换了数据，旧布局作废；标签页之间的缓存仍然复用

    if (!window.d3 || !d3.voronoiTreemap) {
      stage.innerHTML = '<div class="vchartfail">图表组件未加载</div>';
      return;
    }

    wireTabs();
    syncTabs();
    paint(STATE.active);
  }

  // 把指定切法画进任意容器（/vpk 的两个圆用这个），不碰标签页与缓存
  function drawInto(el, ships, key, done) {
    if (!el) return;
    const cfg = chartOf(key || 'kind');
    el.innerHTML = '<div class="vchartload">正在划分资产…</div>';
    setTimeout(() => {
      let res;
      try {
        res = drawCircle(buildTree(ships || [], cfg.order, cfg.keyFn));
      } catch (err) {
        el.innerHTML = '<div class="vchartfail">绘制失败：' +
          esc(err && err.message ? err.message : err) + '</div>';
        if (done) done(null);
        return;
      }
      mount(el, null, res);
      if (done) done(res);
    }, 24);
  }

  window.VoronoiChart = { render: render, drawInto: drawInto, palette: PALETTE, kindOrder: KIND_ORDER };
})();
