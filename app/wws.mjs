// OneBot 唯一指令入口。帮助文本与解析器共用英文指令表。
export const commands = [
  ['help', 'help', '查看指令'],
  ['bind', 'bind asia <ID>', '绑定亚服账号'],
  ['binding', 'me bind', '查看绑定', 'mebind'],
  ['unbind', 'unbind', '解除绑定'],
  ['me', 'me', '查询自己的战绩', 'my'],
  ['player', 'asia <ID>', '查询玩家战绩', 'pr', 'rating', 'ps'],
  ['ship', 'me ship 大和', '查询单船战绩'],
  ['info','me info','4K 横版详细战绩'],
  ['rank','me rank','排位总表，追加 s32 查赛季'],
  ['ships','me ships 10 dd','筛选出战舰船'],
  ['oper','me oper','剧情战绩'],
  ['cw','me cw','个人军团战'],
  ['clan','me clan','军团资料与成员'],
  ['online','online','服务器在线人数'],
  ['search','search 10 bb','搜索舰船'],
  ['shipHistory','me ship 大和 recent 7','单船近期战绩'],
  ['aliases', 'name', '查看全部俗名'],
  ['directory', 'name info', '查看全部舰名'],
  ['name', 'name 晴风', '查询译名与俗名'],
  ['recent', 'recent on', '开启近期记录，off 关闭'],
  ['history', 'me recent 7', '近 7 天，省略天数查 1 天'],
  ['rankHistory', 'me rank recent 7', '近期排位'],
  ['valuation', 'value <A>', '港口估值', 'valuation', 'zd'],
  ['pk', 'pk <A> <B>', '战绩对比', 'vs', 'compare'],
  ['vpk', 'vpk <A> <B>', '估值对比'],
];
const names = new Map();
for (const [cmd, syntax, , ...aliases] of commands) {
  if (['info','rank','ships','oper','cw','clan','online','search','shipHistory','name','aliases','directory','ship','recent','history','rankHistory'].includes(cmd)) continue;
  names.set(cmd === 'binding' ? syntax : syntax.split(' ')[0], cmd);
  for (const alias of aliases) names.set(alias, cmd);
}

export const guide = [
  ['首次使用', [
    ['wws bind asia 昵称', '填亚服完整昵称，重新绑定会替换原账号。'],
    ['wws me bind', '核对昵称、账号 ID、区服和近期记录状态。绑定后可用 me 代表自己。'],
    ['wws recent on', '绑定后需单独开启。收到开启成功的回复后，打几场随机战再查近期战绩。'],
    ['wws unbind', '解除当前 QQ 与游戏账号的绑定。换号后请重新检查近期记录状态。'],
  ]],
  ['随机战总表', [
    ['wws me', '查看累计随机战绩和五维表现。排位 PR 参照随机战基准，不计入总分。'],
    ['wws me ship 大和', '查询单船战绩。舰名可填中文、英文或舰船 ID。'],
    ['wws asia 昵称 ship Slava', '查询指定玩家的单船战绩。英文舰名可带空格。'],
    ['wws asia 昵称', '免绑定查询其他玩家公开战绩。'],
    ['wws @群友', '从 QQ 成员列表选择已绑定的群友。'],
  ]],
  ['战绩查询', [
    ['wws me info','查看 4K 横版战绩、命中率和单场纪录。'],
    ['wws me rank','查看排位总表，追加 s32 查第 32 赛季。排位 PR 仅供参考。'],
    ['wws me ships 10 dd japan','按等级、舰种和国家筛选。可加单排、双排、三排或排位，50+ 表示至少 50 场。','默认按场次排列，也可加 pr、wr 或 dmg 按评分、胜率或伤害排序。'],
    ['wws me oper','查看剧情的胜率、经验和存活率。'],
    ['wws me cw','查看个人军团战表现，追加 s24 查看指定赛季。'],
    ['wws me clan','查看所属军团，wws asia STCN clan 查指定军团。'],
    ['wws search 10 bb','按等级、舰种和国家搜索舰船。舰种可填 bb、ca、dd、cv、ss 或中文。'],
    ['wws online','查看服务器在线人数。'],
  ]],
  ['舰名与俗名', [
    ['wws name 巴赞', '查询原名、亚服和国服译名及俗名，另发亚服译名方便复制。'],
    ['wws me ship 晴风', '支持简称和俗名。多艘匹配时，30 秒内只回复编号。'],
    ['wws name', '查看共享俗名。wws name info 查看全部舰船，加页码可单独查看。'],
    ['wws name 黎塞留 黎姐', '授权用户用全名添加俗名，改用 wws dename 黎塞留 黎姐 删除。'],
  ]],
  ['近期战绩', [
    ['wws me recent', '从最近一次北京时间凌晨 4 点查到现在。省略天数等同于填 1。',
      '凌晨 1 点查询，从昨天凌晨 4 点算起。填 2 则再往前推 24 小时。'],
    ['wws me recent 7', '把 7 换成 1～360 的任意整数。记录不足时，从区间内最早的快照算起。'],
    ['wws me rank recent 30', '查询近 30 天单人排位。随机战用 pvp 替换 rank，也可直接省略。'],
    ['wws asia 昵称 recent 14', '对方开启记录后即可查。将 recent 换成 rank recent 可查排位。'],
    ['wws me recent 20261201-20261207', '从 12 月 1 日凌晨 4 点到 12 月 8 日凌晨 4 点，包含 7 日游戏日。',
      '需要区间两端的快照。末日为当前游戏日时，统计到查询时刻。'],
    ['wws me ship 大和 recent 7','单船近期战绩也支持日期范围，省略天数查当前游戏日。'],
    ['wws recent off', '关闭此绑定的记录。普通账号完全停采后重新开启，记录会从头开始。'],
  ]],
  ['港口估值与双人对比', [
    ['wws value me', '查看港口估值。没有港口快照时，只统计有出击记录的舰船。'],
    ['wws pk me 昵称', '对比两名玩家的战绩。双方均可填游戏昵称、me 或在 QQ 中选择群友。'],
    ['wws vpk 昵称A 昵称B', '对比双方港口估值。'],
  ]],
  ['使用提示', [
    ['如何确认启动成功？', '等待开启成功的回复，或发送 wws me bind 查看近期记录状态。'],
    ['为什么没有近期数据？', '每天保存首份快照，按累计值变化统计。首次记录前的数据无法追溯。',
      '起止时间见卡片。随机和排位分别列出区间内的全部出战舰船。'],
    ['wws help   /   wws help info', '查看速查卡或本指南，无需 @机器人。'],
  ]],
];

export function helpWws(origin, detailed=false) {
  if (detailed) return guide.map(([title,rows]) =>
    [title,...rows.map(row => row[0]+'  '+row[1].split('。')[0])].join('\n')).join('\n\n');
  return [...commands.map(([, syntax, label]) => `wws ${syntax.replace("<ID>", "昵称")}  ${label}`),
    'wws help info  完整使用指南',
    'A、B 可填游戏ID、me 或 @群友。仅支持亚服。', origin || ''].join('\n').trim();
}

export function parseWws(text) {
  const [prefix, ...args] = text.trim().split(/\s+/);
  if (prefix.toLowerCase() !== 'wws') return null;
  if (!args.length) return { cmd: 'help', rest: '' };
  let key = args.shift().toLowerCase();
  if (key==='online' && !args.length) return {cmd:key,rest:''};
  if (key==='search' && /^[\w\u4e00-\u9fff !+]{0,100}$/u.test(args.join(' '))) return {cmd:key,rest:args.join(' ')};
  if (key==='name'||key==='dename'){
    const rest=args.join(' ');
    return rest.length<=120&&!/[\p{C}]|\[CQ:/iu.test(rest)?{cmd:key,rest}:null;
  }
  if (key === 'help' && args.length === 1 && args[0].toLowerCase() === 'info')
    return { cmd:'help', rest:'info' };
  if (key === 'recent' && /^keep (on|off|status)$/i.test(args.join(' ')))
    return { cmd:'keep', rest:args[1].toLowerCase() };
  if (key === 'recent' && args.length === 1 && /^(on|off)$/i.test(args[0]))
    return { cmd: 'recent', rest: args[0].toLowerCase() };
  if (key === 'recent' || key === 'me' || (key === 'asia' && args.length > 1)) {
    const target = key === 'asia' ? args.shift() : 'me';
    const tail = (key === 'recent' ? ['recent', ...args] : args).join(' ');
    if (key!=='recent' && target && /^[\w-]+$/.test(target)) {
      const match=/^(info|oper|clan|rank|cw|ships)(?: (.+))?$/i.exec(tail);
      if(match&&!/^rank recent\b/i.test(tail)){
        const cmd=match[1].toLowerCase(),rest=match[2]||'';
        if(rest && !(cmd==='ships'?/^[\w\u4e00-\u9fff !+]{1,100}$/u.test(rest):
          ['rank','cw'].includes(cmd)&&/^s[1-9]\d{0,2}$/i.test(rest)))return null;
        return {cmd,rest,target:key==='me'?null:target};
      }
    }
    if (args[0]?.toLowerCase()==='ship' && key!=='recent' && /^\w+$/.test(target)) {
      const input=args.slice(1).join(' ');
      const recent=/^(.+) recent(?: ([1-9]\d{0,5}|\d{8}-\d{8}))?$/i.exec(input);
      const ship=recent?recent[1]:input;
      if (ship.length>80 || /[\p{C}]|\[CQ:/iu.test(ship) || /^(rank\b)|\brecent(s)?\b/i.test(ship)) return null;
      return {cmd:'ship',...(recent?{period:recent[2]||'1'}:{}),rest:[key,target,ship].join(' ').trim()};
    }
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
