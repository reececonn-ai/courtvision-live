/* The front page at a glance: every owner's games under their name on the
   leaderboard, one-line games with a tip, and the league leaders. Everyone sees
   the same page. It only reads, and it saves nothing. */
(()=>{
  "use strict";
  const SYDNEY="Australia/Sydney",DAY=86400000;
  // Closer than this is a coin toss, so no team is tipped.
  const CLEAR=3;
  const STATS=[["points","Points"],["rebounds","Rebounds"],["assists","Assists"],["threes","Threes made"],["steals","Steals"],["blocks","Blocks"]];
  const esc=v=>String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const nick=name=>/Trail Blazers$/.test(name)?"Trail Blazers":String(name).split(" ").at(-1);
  const logo=(name,alt="")=>{const t=typeof teamByName==="function"?teamByName(name):null;return t?'<img src="'+esc(logoUrl(t[1]))+'" alt="'+esc(alt)+'" width="24" height="24">':'<i>'+esc(alt)+'</i>'};
  const dayKey=d=>new Date(d).toLocaleDateString("en-CA",{timeZone:SYDNEY});
  const clock=d=>new Date(d).toLocaleTimeString("en-AU",{timeZone:SYDNEY,hour:"numeric",minute:"2-digit"});
  const $=id=>document.getElementById(id);

  let now={rows:[],games:[],tomorrow:[],recent:[],chance:()=>null},leaders=null,openStat=null;
  const ownerOf=team=>now.rows.find(r=>r.teams.some(t=>t.name===team))?.name||null;

  /* ---------- Tips and one-line games ---------- */

  // The home team's chance, and which side is tipped. A finished game is judged on
  // what ESPN said beforehand, because our own ratings already include the result.
  function tip(g,chance=now.chance){
    let home=null;
    if(g.status==="FINAL"){const espn=g.sample?null:window.cvLeagueData?.espnChance(g.id);if(espn>0)home=espn}
    else home=chance(g)?.home??null;
    if(home===null)return {home:null,side:null};
    return {home,side:home>=50+CLEAR?"home":home<=50-CLEAR?"away":null};
  }

  function rowParts(g,{owner=ownerOf,chance=now.chance}={}){
    const t=tip(g,chance),played=g.status==="FINAL"||g.status==="IN",waiting=g.status==="SCHEDULED";
    const line=side=>{
      const name=g[side],won=g.status==="FINAL"&&g[side+"Winner"],lost=g.status==="FINAL"&&!won;
      const value=played?g[side+"Score"]:t.home===null||!waiting?"":(side==="home"?t.home:100-t.home)+"%";
      return '<span class="cv-row-team'+(won||(waiting&&t.side===side)?" is-ahead":lost?" is-behind":"")+'">'+logo(name)+'<b>'+esc(nick(name))+'</b><small>'+esc(owner(name)||"")+'</small>'+
        (t.side===side?'<em'+(g.status==="FINAL"?' class="is-done"':'')+'>TIP</em>':'')+'<strong>'+esc(value)+'</strong></span>';
    };
    const upset=g.status==="FINAL"&&t.home!==null&&(g.homeWinner?t.home:100-t.home)<=40;
    const when=waiting?(g.timeTbd?"Time to come":clock(g.date)):g.status==="IN"?(g.detail||"Live"):g.status==="FINAL"?"Final":g.status.charAt(0)+g.status.slice(1).toLowerCase();
    const note=upset?"Upset":waiting&&t.home!==null&&!t.side?"Toss-up":"";
    return '<span class="cv-row-teams">'+line("away")+line("home")+'</span>'+
      '<span class="cv-row-side'+(g.status==="IN"?" is-live":"")+'"><b>'+esc(when)+'</b>'+(note?'<small>'+note+'</small>':"")+'</span>';
  }

  // How the day's tips went. Left out until a few games have finished.
  function tipsLine(games){
    const judged=games.filter(g=>g.status==="FINAL"&&!g.sample).map(g=>({g,t:tip(g)})).filter(x=>x.t.side);
    if(judged.length<3)return "";
    return "ESPN’s tips got "+judged.filter(x=>x.g[x.t.side+"Winner"]).length+" of "+judged.length+" right.";
  }

  /* ---------- Each owner's games, under their name ---------- */

  // Today's games. On a day without any, tomorrow's.
  function shownDay(){
    const real=list=>(list||[]).filter(g=>["SCHEDULED","IN","FINAL"].includes(g.status));
    const today=real(now.games);
    return today.length?{word:"today",games:today}:{word:"tomorrow",games:real(now.tomorrow)};
  }
  function ownerGames(row,day=shownDay()){
    const own=new Set(row.teams.map(t=>t.name));
    return [...day.games].sort((a,b)=>new Date(a.date)-new Date(b.date)).flatMap(g=>["away","home"].filter(side=>own.has(g[side])).map(side=>{
      const home=g.status==="SCHEDULED"?tip(g).home:null;
      const ahead=side==="home"?g.homeScore-g.awayScore:g.awayScore-g.homeScore;
      return {team:g[side],ahead,state:g.status==="FINAL"?(g[side+"Winner"]?"won":"lost"):g.status==="IN"?"live":"next",chance:home===null?null:side==="home"?home:100-home,time:clock(g.date)};
    }));
  }
  function ownerLine(row,day=shownDay()){
    const list=ownerGames(row,day);
    if(!list.length)return '<span class="cv-mini-none">No games '+day.word+'</span>';
    return list.map(x=>'<span class="cv-mini is-'+x.state+'">'+logo(x.team,nick(x.team))+'<b>'+(x.state==="won"?"W":x.state==="lost"?"L":x.state==="live"?(x.ahead>0?"+"+x.ahead:x.ahead<0?"−"+-x.ahead:"Level"):x.chance===null?esc(x.time):x.chance+"%")+'</b></span>').join("");
  }
  function legend(day=shownDay()){
    if(!day.games.length)return "";
    const waiting=day.games.some(g=>g.status==="SCHEDULED"),Day=day.word==="today"?"Today’s":"Tomorrow’s";
    if(day.games.some(g=>g.status==="IN"))return "Gold numbers are games on now, and how many points that team is up or down.";
    return (waiting?Day+" games are under each name, with the chance of winning.":Day+" results are under each name.")+" The coloured bar is their wins, team by team.";
  }

  /* ---------- League leaders ---------- */

  // The single best points, rebounds and assists from the latest day with results.
  function bestOfDay(at=Date.now()){
    const all=[...(now.games||[]),...(now.recent||[])].filter(g=>!g.sample&&g.best?.length&&at-new Date(g.date)<2.5*DAY);
    const key=all.map(g=>dayKey(g.date)).sort().at(-1);if(!key)return null;
    const pool=all.filter(g=>dayKey(g.date)===key).flatMap(g=>g.best);
    const top=STATS.slice(0,3).map(([stat,label])=>({label,...pool.filter(b=>b.stat===stat).sort((a,b)=>b.value-a.value)[0]})).filter(b=>b.name);
    const word=key===dayKey(at)?"today":key===dayKey(at-DAY)?"yesterday":"on "+new Date(key+"T12:00:00Z").toLocaleDateString("en-AU",{weekday:"long",timeZone:"UTC"});
    return top.length?{word,top}:null;
  }
  const face=p=>/^\d+$/.test(p.id||"")?'<img class="cv-face" src="https://a.espncdn.com/combiner/i?img=/i/headshots/nba/players/full/'+p.id+'.png&amp;w=130&amp;h=95" alt="" width="65" height="48" loading="lazy" onerror="this.style.visibility=\'hidden\'">':"";
  const whose=team=>{const o=ownerOf(team);return esc(nick(team))+(o?' · <b>'+esc(o)+'</b>':"")};

  const edge=team=>window.cvTeamColours?' style="--tc:'+window.cvTeamColours.mark(team)+'"':"";

  function leadersMarkup(){
    const best=bestOfDay();
    if(!leaders&&!best)return "";
    let html='<div class="comp-section-head"><div><span class="comp-section-kicker">AROUND THE NBA</span><strong>LEAGUE LEADERS</strong></div></div>';
    if(best)html+='<h4>Best '+esc(best.word)+'</h4><div class="cv-best">'+best.top.map(b=>'<div'+edge(b.team)+'><b>'+b.value+'</b><small>'+b.label.toLowerCase()+'</small><strong>'+esc(b.name)+'</strong><span>'+whose(b.team)+'</span></div>').join("")+'</div>';
    if(leaders){
      const tally={};for(const [stat] of STATS){const o=ownerOf(leaders[stat]?.[0]?.team);if(o)tally[o]=(tally[o]||0)+1}
      const most=Object.entries(tally).sort((a,b)=>b[1]-a[1]),clear=most[0]?.[1]>1&&most[0][1]>(most[1]?.[1]||0);
      html+='<h4>This season, per game</h4>'+(clear?'<p class="cv-say">'+esc(most[0][0])+' has '+most[0][1]+' of the 6 leaders.</p>':"")+
        '<div class="cv-leader-grid">'+STATS.filter(([stat])=>leaders[stat]?.length).map(([stat,label])=>{
          const p=leaders[stat][0],open=openStat===stat;
          return '<button type="button" class="cv-leader"'+edge(p.team)+' data-stat="'+stat+'" aria-expanded="'+open+'"><span class="cv-leader-top">'+face(p)+'<span><b>'+p.value.toFixed(1)+'</b><small>'+label+'</small></span></span><strong>'+esc(p.name)+'</strong><span class="cv-whose">'+whose(p.team)+'</span></button>'+
            (open?'<ol class="cv-leader-list" aria-label="Top five, '+label.toLowerCase()+' a game">'+leaders[stat].map(x=>'<li><span><strong>'+esc(x.name)+'</strong><small>'+whose(x.team)+'</small></span><b>'+x.value.toFixed(1)+'</b></li>').join("")+'</ol>':"");
        }).join("")+'</div><p class="cv-note">Tap one for the top five.</p>';
    }
    return html;
  }

  /* ---------- Drawing ---------- */

  function draw(){
    const day=shownDay();
    document.querySelectorAll("#competitionRace [data-games-for]").forEach(el=>{
      const row=now.rows.find(r=>r.name===el.dataset.gamesFor);el.innerHTML=row&&day.games.length?ownerLine(row,day):"";
    });
    const note=$("cvRaceLegend");if(note)note.textContent=legend(day);
    const board=$("cvLeaders");if(!board)return;
    const html=leadersMarkup();
    if(board.cvHtml!==html){board.cvHtml=html;board.innerHTML=html}
    board.hidden=!html;
  }

  function render(data){
    now={...now,...data};draw();
    if(data.demo||!window.cvLeagueData)return;
    void window.cvLeagueData.loadLeaders().then(found=>{if(found&&found!==leaders){leaders=found;draw()}});
    const ids=shownDay().games.filter(g=>!g.sample&&/^\d+$/.test(String(g.id))).map(g=>g.id);
    if(ids.length)void window.cvLeagueData.loadChances(ids).then(changed=>{if(changed)draw()});
  }

  document.addEventListener("click",e=>{
    const board=e.target.closest?.("#cvLeaders"),tile=board&&e.target.closest("[data-stat]");if(!tile)return;
    const stat=tile.dataset.stat;openStat=openStat===stat?null:stat;draw();
    board.querySelector('[data-stat="'+stat+'"]')?.focus({preventScroll:true});
  });

  window.cvToday={render,draw,rowParts,tipsLine,math:{tip,ownerGames,ownerLine,legend,bestOfDay,leadersMarkup,use:data=>{now={...now,...data};if("leaders" in data)leaders=data.leaders}}};
})();
