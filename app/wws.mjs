// OneBot 唯一指令入口。帮助文本与解析器共用英文指令表。
export const commands = [
  ['help', 'help', '查看指令'],
  ['bind', 'bind asia <ID>', '绑定亚服账号'],
  ['binding', 'me bind', '查看绑定', 'mebind'],
  ['unbind', 'unbind', '解除绑定'],
  ['me', 'me', '查询自己的战绩', 'my'],
  ['player', 'asia <ID>', '查询玩家战绩', 'pr', 'rating', 'ps'],
  ['recent', 'recent on', '开启近期记录，off 关闭'],
  ['history', 'me recent 7', '近 7 天，省略天数查 1 天'],
  ['rankHistory', 'me rank recent 7', '近期排位'],
  ['valuation', 'value <A>', '港口估值', 'valuation', 'zd'],
  ['pk', 'pk <A> <B>', '战绩对比', 'vs', 'compare'],
  ['vpk', 'vpk <A> <B>', '估值对比'],
];
const names = new Map();
for (const [cmd, syntax, , ...aliases] of commands) {
  if (['recent','history','rankHistory'].includes(cmd)) continue;
  names.set(cmd === 'binding' ? syntax : syntax.split(' ')[0], cmd);
  for (const alias of aliases) names.set(alias, cmd);
}

export function helpWws(origin) {
  return [...commands.map(([, syntax, label]) => `wws ${syntax}  ${label}`),
    'A、B 可填游戏ID、me 或 @群友。仅支持亚服。', origin || ''].join('\n').trim();
}

export function parseWws(text) {
  const [prefix, ...args] = text.trim().split(/\s+/);
  if (prefix.toLowerCase() !== 'wws') return null;
  if (!args.length) return { cmd: 'help', rest: '' };
  let key = args.shift().toLowerCase();
  if (key === 'recent' && /^keep (on|off|status)$/i.test(args.join(' ')))
    return { cmd:'keep', rest:args[1].toLowerCase() };
  if (key === 'recent' && args.length === 1 && /^(on|off)$/i.test(args[0]))
    return { cmd: 'recent', rest: args[0].toLowerCase() };
  if (key === 'recent' || key === 'me' || (key === 'asia' && args.length > 1)) {
    const target = key === 'asia' ? args.shift() : 'me';
    const tail = (key === 'recent' ? ['recent', ...args] : args).join(' ');
    const match = /^(?:(pvp|rank) )?recent(?: ([1-9]\d{0,5}|\d{8}-\d{8}))?$/i.exec(tail);
    if (match && /^\w+$/.test(target))
      return { cmd: 'recent', rest: [target, match[1]?.toLowerCase() || 'pvp', match[2] || '1'].join(' ') };
    if (key === 'asia') return null;
  }
  if (key === 'me' && args[0]?.toLowerCase() === 'bind') {
    key = 'me bind';
    args.shift();
  }
  // 原生 QQ @群友由 OneBot 转成占位符。
  if (/^\u2063\d+\u2063$/.test(key) && !args.length) return { cmd: 'player', rest: key };
  const cmd = names.get(key);
  if (!cmd || args.some(x => !/^(?:[A-Za-z0-9_]+|\u2063\d+\u2063)$/.test(x))) return null;
  if (cmd === 'pk' || cmd === 'vpk') {
    if (args.length === 3 && args[1].toLowerCase() === 'vs') args.splice(1, 1);
    if (args.length !== 2) return null;
  } else if (cmd === 'bind') {
    if (args.length !== 2 || !/^[a-z]+$/i.test(args[0]) || !/^\w+$/.test(args[1])) return null;
  } else if (cmd === 'player' || cmd === 'valuation') {
    if (args.length !== 1 || (key === 'pr' && /^(on|off)$/i.test(args[0]))) return null;
  } else if (args.length) return null;
  return { cmd, rest: args.join(' ') };
}
