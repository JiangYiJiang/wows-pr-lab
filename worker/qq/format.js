/**
 * QQ 消息文本排版
 * 只用纯文本：QQ 客户端的等宽字体不可控，所以不做列对齐，一行一个短句。
 * 单条消息控制在 ~600 字符内（太长会命中 40054007 消息长度超限）。
 */

const DIM_LABEL = { wr: '胜率', dmg: '伤害', frags: '击杀', scout: '侦察', cap: '占点', pot: '抗伤', surv: '存活' };
const DIM_ORDER = ['wr', 'dmg', 'frags', 'scout', 'cap', 'pot', 'surv'];

function n(v) {
  const x = Number(v) || 0;
  return Math.round(x).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function signed(v) {
  const x = Number(v) || 0;
  return (x >= 0 ? '+' : '') + x.toFixed(2);
}

/** 原始数量 → 亿 / 万 */
function big(v) {
  const x = Number(v) || 0;
  if (x >= 1e8) return (x / 1e8).toFixed(1) + ' 亿';
  if (x >= 1e4) return (x / 1e4).toFixed(1) + ' 万';
  return n(x);
}

function link(url) {
  return url ? `\n网页：${url}` : '';
}

export function helpText(origin, opts = {}) {
  const lines = [
    'wws 昵称          评级 T 分与七维',
    'wws value 昵称    港区资产估值',
    'wws vpk 甲 乙     港区估值 PK',
    'wws pk A B        两个玩家对比',
  ];
  // @群成员 依赖绑定表，只有自建 OneBot 机器人有
  if (opts.mention) {
    lines.push(
      'wws bind asia 昵称  绑定你的账号',
      'wws me            查自己绑定的账号',
      'wws unbind        解除绑定',
    );
    lines.push('wws @群友         查 TA 绑定的账号');
    lines.push('wws pk @甲 @乙    比两位群友的绑定账号');
  }
  lines.push('wws 帮助          就是这条');
  lines.push('直接 @我 喊昵称也行，默认查评级');
  lines.push('');
  lines.push(`网页版：${origin || 'https://pr.wows-tool.top'}`);
  return lines.join('\n');
}

export function playerText(p, origin) {
  if (!p || !p.ok) return errorText(p);
  const s = p.score || {};
  const name = p.player.name || q2str(p.player.id);
  const dims = DIM_ORDER.filter((k) => s.dims && typeof s.dims[k] === 'number').map((k) => ({
    k, label: DIM_LABEL[k], z: s.dims[k],
  }));
  const best = dims.slice().sort((a, b) => b.z - a.z)[0];
  const worst = dims.slice().sort((a, b) => a.z - b.z)[0];

  const lines = [`【${name}】`];
  const head = [];
  if (typeof s.T === 'number') head.push(`T ${Math.round(s.T)}`);
  if (typeof s.percentile === 'number') head.push(`前 ${Math.max(1, Math.round(100 - s.percentile))}%`);
  if (s.battles) head.push(`${n(s.battles)} 场`);
  if (s.shipsCount) head.push(`${s.shipsCount} 艘`);
  if (head.length) lines.push(head.join(' · '));
  if (dims.length) lines.push('七维 ' + dims.map((d) => `${d.label} ${signed(d.z)}`).join(' '));
  if (best && worst && best.k !== worst.k) {
    lines.push(`最强 ${best.label} ${signed(best.z)} · 最弱 ${worst.label} ${signed(worst.z)}`);
  }
  if (p.metaWarning) lines.push('提示：' + p.metaWarning);
  return lines.join('\n') + link(origin ? `${origin}/?q=${encodeURIComponent(name)}` : '');
}

export function valuationText(v, origin) {
  if (!v || !v.ok) return errorText(v);
  const s = v.summary || {};
  const name = v.player.name || q2str(v.player.id);
  const lines = [`【${name}】港区估值`];
  lines.push(`合计 ${n(s.total)} 达布隆 · ${s.shipsCount || 0} 艘`);
  if (s.gold) lines.push(`达布隆 ${n(s.gold)}`);
  if (s.credit) lines.push(`银币 ${big(s.credit)} → ${n(s.creditDub)}`);
  if (s.coal) lines.push(`煤炭 ${big(s.coal)} → ${n(s.coalDub)}`);
  if (s.steel) lines.push(`钢铁 ${big(s.steel)}`);
  if (s.research) lines.push(`研发点 ${big(s.research)} → ${n(s.researchDub)}`);
  const tail = [];
  if (s.unpricedCount) tail.push(`${s.unpricedCount} 艘无价`);
  if (s.missingCount) tail.push(`${s.missingCount} 艘未收录`);
  if (tail.length) lines.push(tail.join(' · '));
  lines.push('数据来源：' + valuationSource(v));
  return lines.join('\n') + link(origin ? `${origin}/valuation?q=${encodeURIComponent(name)}` : '');
}

function valuationSource(v) {
  if (v.source === 'official-port') return '实时港口';
  if (v.source === 'official-snapshot') {
    const at = Number(v.snapshotAt);
    if (!at) return '港口快照';
    const date = new Date((at + 8 * 3600) * 1000);
    return '快照 ' + date.toISOString().slice(0, 16).replace('T', ' ') + ' 北京时间';
  }
  if (v.source === 'yuyuko') return '第三方船池快照';
  return '战绩（仅出战船只）';
}

export function valuationPkText(a, b, origin) {
  if (!a?.ok || !b?.ok) return errorText(!a?.ok ? a : b);
  if (a.player.id != null && String(a.player.id) === String(b.player.id)) return '请填写两位不同的玩家';
  const row = v => `${v.player.name} · ${v.summary.shipsCount} 艘 · ${n(v.summary.total)} 达布隆（${valuationSource(v)}）`;
  const full = v => ['official-port', 'official-snapshot'].includes(v.source);
  const gap = Math.abs(a.summary.total - b.summary.total);
  const comparison = full(a) !== full(b) ? '船池来源不同，不比较高低' : `相差 ${n(gap)} 达布隆`;
  const params = new URLSearchParams({ a: a.player.name, b: b.player.name });
  return ['港口估值 PK', row(a), row(b), comparison].join('\n') +
    link(origin ? `${origin}/vpk?${params}` : '');
}

export function pkText(pk, qa, qb, origin) {
  if (!pk || !pk.ok) return errorText(pk);
  const a = pk.a || {};
  const b = pk.b || {};
  const l1 = pk.l1 || {};
  const l2 = pk.l2 || {};
  const lines = [`【${a.name}】vs【${b.name}】`];
  lines.push(`${a.name} T ${Math.round(a.T)} · 前 ${Math.max(1, Math.round(100 - a.percentile))}%`);
  lines.push(`${b.name} T ${Math.round(b.T)} · 前 ${Math.max(1, Math.round(100 - b.percentile))}%`);
  if (typeof l1.gap === 'number') {
    const lead = l1.gap >= 0 ? a.name : b.name;
    lines.push(`差值 ${Math.abs(Math.round(l1.gap))}，${lead} 更高；维度 ${l1.dimWinsA || 0} : ${l1.dimWinsB || 0}`);
  }
  if (l2.commonCount) {
    lines.push(`同船对决 ${l2.commonCount} 艘 · ${l2.verdict ? l2.verdict.label : ''}${l2.confidence ? '（' + l2.confidence.label + '）' : ''}`);
  } else if (l2.available === false && l2.reason) {
    lines.push('同船对比样本不足');
  }
  if (pk.metaWarning) lines.push('提示：' + pk.metaWarning);
  return lines.join('\n') + link(origin ? `${origin}/pk?a=${encodeURIComponent(qa)}&b=${encodeURIComponent(qb)}` : '');
}

export function errorText(p) {
  const msg = (p && p.error) || '查询失败，稍后再试';
  return `⚠️ ${msg}`;
}

export function helpHint(origin) {
  return `没看懂这条指令。\n${helpText(origin)}`;
}

function q2str(id) {
  return id ? String(id) : '未知玩家';
}
