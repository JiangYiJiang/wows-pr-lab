import {periodScore} from './pr3.js';
export function windowRows(a,b,random) {
  if (!a.scoring || !b.scoring) return null;
  const ships=[];
  for (const [sid,stats] of random) {
    const [battles,wins,dmg,frags,xp,surv]=stats;
    const row={sid,b:battles,wins,dmg,frags,xp,surv};
    if (b.rows?.[sid]?.length>=4) {
      row.split={};
      for (const [i,key] of ['pvp_solo','pvp_div2','pvp_div3'].entries()) {
        const prev=a.rows[sid]?.[i+1];
        const [n,w,d,k,,s]=b.rows[sid][i+1].map((v,j)=>v-(prev?.[j]??0));
        if (!n) continue;
        const extra=(b.modeStats?.[sid]?.[i]||[]).map((v,j)=>{
          const old=prev?.[0]?a.modeStats?.[sid]?.[i]?.[j]:0;
          return Number.isFinite(v)&&Number.isFinite(old)&&v>=old?v-old:null;
        });
        const [scout,pot,capture_points,team_capture_points,dropped_capture_points,
          team_dropped_capture_points,battles_since_510]=extra;
        row.split[key]={b:n,wins:w,dmg:d,frags:k,surv:s,scout,pot,capture_points,
          team_capture_points,dropped_capture_points,team_dropped_capture_points,battles_since_510};
      }
    } else {
      const old=a.rows[sid]?.[0]?.[0]?a.scoring[sid]?.[0]:[0,0];
      const current=b.scoring[sid]?.[0];
      if (![0,1].every(i=>Number.isFinite(current?.[i])&&Number.isFinite(old?.[i])&&current[i]>=old[i])) return null;
      row.scout=current[0]-old[0];row.pot=current[1]-old[1];
    }
    ships.push(row);
  }
  return ships;
}
export function windowPR(a,b,random,meta,recent=false) {
  const ships=windowRows(a,b,random);
  return ships?periodScore(ships,meta,recent):null;
}
