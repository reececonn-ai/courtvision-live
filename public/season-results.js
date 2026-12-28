/* Every result this season, worked out from what the site already saves each day:
   each team's win-loss record and scoring margin. When a team goes from 8-3 to
   9-3 it won game 12, and the fixture list says who that was against. Both teams
   have to agree, so a result is only used when the two sides match. This needs
   no extra requests, and it covers the whole season instead of the last few days. */
(()=>{
  "use strict";
  const CLOSE=5; // points: a close game
  const none=()=>({w:0,l:0});

  // Each team's games in the order they were played: [{day,won,margin}, ...]
  function gamesByTeam(days,names){
    const out={};
    for(const name of names){
      const list=out[name]=[];let w=0,l=0,points=0;
      for(const d of days){
        const r=d.records?.[name];if(!r)continue;
        const wins=r.w-w,losses=r.l-l,n=wins+losses;
        if(wins<0||losses<0)continue; // an older copy of the standings
        const total=Number.isFinite(r.margin)?Math.round(r.margin*(r.w+r.l)):NaN;
        if(!n){
          // Same record, new points: the win was counted before the score was.
          if(list.length&&Number.isFinite(total-points)){list.at(-1).margin+=total-points;points=total}
          continue;
        }
        // Two games between saves: the results are only certain if they were the same.
        for(let i=0;i<n;i++)list.push({day:d.key,won:!losses?true:!wins?false:null,margin:n===1?total-points:NaN});
        w=r.w;l=r.l;points=total;
      }
    }
    return out;
  }

  // Who owned a team for its nth game. A trade records how many games it had played.
  function ownerAt(assignments,events){
    const past={},when=e=>Date.parse(e.at)||0;
    for(const e of [...(events||[])].sort((a,b)=>when(a)-when(b)))
      for(const [team,owner,r] of [[e.offeredTeam,e.requester,e.offeredRecord],[e.requestedTeam,e.partner,e.requestedRecord]])
        (past[team]||(past[team]=[])).push({until:(Number(r?.w)||0)+(Number(r?.l)||0),owner});
    return (team,n)=>past[team]?.find(p=>n<p.until)?.owner??assignments?.[team]?.player??null;
  }

  // days: [{key,records:{team:{w,l,margin}}}] oldest first. fixtures: [[home,away]] in order.
  // finals: real scores for the last few days, [{day,home,away,homeScore,awayScore}].
  function build({days,names,fixtures,assignments,events,finals}){
    const teams=gamesByTeam(days||[],names),owner=ownerAt(assignments,events),byDay=new Map(),games=[];
    for(const name of names)teams[name].forEach((g,n)=>{
      const day=byDay.get(g.day)||byDay.set(g.day,new Map()).get(g.day);
      (day.get(name)||day.set(name,[]).get(name)).push({...g,n});
    });
    const left=(fixtures||[]).map(f=>f),scores=new Map((finals||[]).map(g=>[g.day+g.home+g.away,Number(g.homeScore)-Number(g.awayScore)]).filter(x=>Number.isFinite(x[1])));
    // Surest matches first: a known score, then margins that agree, then the result alone.
    for(const day of [...byDay.keys()].sort())for(const pass of ["score","margin","result"]){
      const played=byDay.get(day);
      for(let i=0;i<left.length;i++){
        const f=left[i];if(!f)continue;
        const [home,away]=f,mine=played.get(home),theirs=played.get(away);if(!mine?.length||!theirs?.length)continue;
        const known=scores.get(day+home+away);if(pass==="score"&&!known)continue;
        let a=-1,b=-1;
        search:for(a=0;a<mine.length;a++)for(b=0;b<theirs.length;b++){
          const x=mine[a],y=theirs[b];
          if(x.won===null&&y.won===null||x.won!==null&&x.won===y.won)continue;
          if(pass==="score"&&(x.won??!y.won)!==known>0)continue;
          if(pass==="margin"&&Number.isFinite(x.margin)&&Number.isFinite(y.margin)&&(Math.abs(x.margin+y.margin)>1||!x.margin))continue;
          break search;
        }
        if(a>=mine.length)continue;
        const [x]=mine.splice(a,1),[y]=theirs.splice(b,1),margin=known||(pass==="result"?NaN:Number.isFinite(x.margin)?x.margin:-y.margin);
        games.push({day,home,away,homeWon:x.won??!y.won,margin:Number.isFinite(margin)?Math.abs(margin):null,
          homeOwner:owner(home,x.n),awayOwner:owner(away,y.n)});
        left[i]=null;
      }
    }
    const total=names.reduce((n,t)=>n+teams[t].length,0)/2;
    return {games,teams,total,complete:total>0&&games.length>=total*.98};
  }

  // Home, away and close-game records, plus every owner against every other.
  function ownerStats(games,owners){
    const out=Object.fromEntries(owners.map(o=>[o,{home:none(),away:none(),close:none(),days:{},against:Object.fromEntries(owners.filter(x=>x!==o).map(x=>[x,none()]))}]));
    for(const g of games)for(const side of ["home","away"]){
      const me=out[g[side+"Owner"]];if(!me)continue;
      const key=(side==="home")===g.homeWon?"w":"l",rival=g[side==="home"?"awayOwner":"homeOwner"];
      me[side][key]++;
      if(g.margin!==null&&g.margin<=CLOSE)me.close[key]++;
      (me.days[g.day]||(me.days[g.day]=none()))[key]++;
      if(me.against[rival])me.against[rival][key]++; // two of your own teams meeting is not a rivalry
    }
    return out;
  }
  function teamStats(games,names){
    const out=Object.fromEntries(names.map(n=>[n,{home:none(),away:none(),close:none()}]));
    for(const g of games)for(const side of ["home","away"]){
      const me=out[g[side]],key=(side==="home")===g.homeWon?"w":"l";if(!me)continue;
      me[side][key]++;if(g.margin!==null&&g.margin<=CLOSE)me.close[key]++;
    }
    return out;
  }

  // The longest run of wins or losses in one team's games.
  function longestRun(list,won){
    let best={n:0,from:null,to:null,live:false},n=0,from=null;
    list.forEach((g,i)=>{
      if(g.won!==won){n=0;return}
      if(!n)from=g.day;
      if(++n>best.n)best={n,from,to:g.day,live:i===list.length-1};
    });
    return best;
  }

  window.cvResults={build,ownerAt,ownerStats,teamStats,longestRun,CLOSE};
})();
