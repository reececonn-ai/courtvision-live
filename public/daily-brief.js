/* Daily TL;DR: up to five things that matter to the competition today.
   Every candidate gets a score for how much it affects the title race, and
   only the best few are shown. Read-only; uses data the page already has. */
(()=>{
  "use strict";
  const MOST=5,NEWS_MOST=2,HOUR=3600000,DAY=86400000,SYDNEY="Australia/Sydney";
  const esc=v=>String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const dayKey=d=>new Date(d).toLocaleDateString("en-CA",{timeZone:SYDNEY});
  const clock=d=>new Date(d).toLocaleTimeString("en-AU",{timeZone:SYDNEY,hour:"numeric",minute:"2-digit"});
  const list=names=>names.length<2?names.join(""):names.slice(0,-1).join(", ")+" and "+names.at(-1);
  const pct=n=>n>0&&n<1?"under 1%":Math.round(n)+"%";
  const short=name=>name==="Portland Trail Blazers"?"Trail Blazers":String(name).split(" ").at(-1);
  const ownerOf=(rows,team)=>rows.find(r=>r.teams.some(t=>t.name===team));

  function dayName(key,now){
    if(key===dayKey(now))return "today";
    if(key===dayKey(now-DAY))return "yesterday";
    return "on "+new Date(key+"T12:00:00Z").toLocaleDateString("en-AU",{weekday:"long",day:"numeric",month:"short",timeZone:"UTC"});
  }
  function mergeGames(...lists){
    const map=new Map();
    for(const g of lists.flat())if(g&&!g.sample)map.set(String(g.id||[g.date,g.home,g.away].join("|")),g);
    return [...map.values()].sort((a,b)=>new Date(a.date)-new Date(b.date));
  }
  const isFinal=g=>g.status==="FINAL"&&!!(g.homeWinner||g.awayWinner);

  // How every owner's teams went on the latest day. A day that has only just
  // started waits until three games are done, so one result is not the headline.
  function resultsItem(rows,games,now){
    const days=[...new Set(games.filter(g=>isFinal(g)&&now-new Date(g.date)<2*DAY).map(g=>dayKey(g.date)))].sort().reverse().map(key=>{
      const all=games.filter(g=>dayKey(g.date)===key);
      return {key,done:all.filter(isFinal),waiting:all.filter(g=>["SCHEDULED","IN"].includes(g.status)).length};
    });
    const day=days.find(d=>!d.waiting||d.done.length>=3)||days[0];if(!day)return null;
    const {key,done,waiting}=day;
    const tally=rows.map(r=>{
      const own=new Set(r.teams.map(t=>t.name));let w=0,l=0;
      for(const g of done)for(const side of ["home","away"])if(own.has(g[side])){if(g[side+"Winner"])w++;else l++}
      return {name:r.name,w,l};
    }).filter(r=>r.w+r.l).sort((a,b)=>(b.w-b.l)-(a.w-a.l)||b.w-a.w);
    if(!tally.length)return null;
    const best=tally.filter(r=>r.w-r.l===tally[0].w-tally[0].l&&r.w===tally[0].w),when=dayName(key,now);
    return {tag:waiting?"RESULTS SO FAR":"LATEST RESULTS",title:tally[0].w?list(best.map(r=>r.name))+" "+(waiting?"lead":"had the best day")+(waiting&&best.length===1?"s":"")+", "+tally[0].w+"–"+tally[0].l:"A rough day all round",
      copy:tally.map(r=>r.name+" "+r.w+"–"+r.l).join(" · ")+". "+done.length+" game"+(done.length===1?"":"s")+" finished "+when+(waiting?", "+waiting+" to go.":"."),
      teams:[],score:100};
  }

  // Who gained and lost title chance. Small daily moves are normal, so they are left out.
  function raceItem(rows,snapshots,now){
    const today=dayKey(now),past=(snapshots||[]).filter(s=>s?.model===2&&!s.demo&&s.key<today).sort((a,b)=>a.key<b.key?1:-1);
    const compare=(snap,least)=>{
      if(!snap)return null;
      const moves=rows.map(r=>({name:r.name,now:r.probability,change:r.probability-snap.rows.find(p=>p.name===r.name)?.probability})).filter(m=>Number.isFinite(m.change)).sort((a,b)=>Math.abs(b.change)-Math.abs(a.change));
      return moves[0]&&Math.abs(moves[0].change)>=least?{moves:moves.filter(m=>Math.abs(m.change)>=2),top:moves[0]}:null;
    };
    const say=(found,since,tag)=>({tag,title:found.top.name+" "+(found.top.change>0?"up":"down")+" to "+pct(found.top.now),
      copy:"Title chance since "+since+": "+found.moves.map(m=>m.name+" "+(m.change>0?"+":"−")+Math.abs(m.change).toFixed(0)+" to "+pct(m.now)).join(", ")+".",teams:[],score:70+Math.min(25,Math.abs(found.top.change)*3)});
    const recent=past[0]&&now-Date.parse(past[0].key+"T12:00:00Z")<3*DAY?past[0]:null,daily=compare(recent,3);
    if(daily)return say(daily,dayName(recent.key,now).replace(/^on /,""),"TITLE RACE");
    const old=past.find(s=>Date.parse(today)-Date.parse(s.key)>=7*DAY),weekly=old&&Date.parse(today)-Date.parse(old.key)<=9*DAY?compare(old,8):null;
    return weekly?say(weekly,"last week","TITLE RACE THIS WEEK"):null;
  }

  // The upcoming game that would move the title race most.
  function watchItem(rows,games,forecast,now){
    if(!forecast||rows.length<2)return null;
    const base=rows.map(r=>({expected:r.projected,variance:r.variance,games:r.w+r.l+(r.left||0)}));
    const next=games.filter(g=>g.status==="SCHEDULED"&&new Date(g.date)-now>0&&new Date(g.date)-now<30*HOUR).slice(0,14);
    let best=null;
    for(const g of next){
      const h=rows.indexOf(ownerOf(rows,g.home)),a=rows.indexOf(ownerOf(rows,g.away));
      if(h<0||a<0||h===a||!forecast[g.home]||!forecast[g.away])continue;
      const p=cvModel.gameChance(forecast[g.home],forecast[g.away]);
      const odds=home=>cvModel.titleOdds(base.map((o,i)=>i===h?{...o,expected:o.expected+home-p}:i===a?{...o,expected:o.expected-home+p}:o));
      const win=odds(1),lose=odds(0);
      for(const [i,up,down,team] of [[h,win[h],lose[h],g.home],[a,lose[a],win[a],g.away]])if(!best||up-down>best.swing)best={g,i,up,down,team,swing:up-down};
    }
    if(!best||best.swing<1)return null;
    const {g}=best,other=best.team===g.home?g.away:g.home,name=rows[best.i].name;
    return {tag:"BIGGEST GAME "+(dayKey(g.date)===dayKey(now)?"TODAY":"TOMORROW"),title:short(g.away)+" at "+short(g.home),
      copy:clock(g.date)+" Sydney · "+ownerOf(rows,g.away).name+" v "+ownerOf(rows,g.home).name+". "+name+"’s title chance goes to "+pct(best.up)+" if the "+short(best.team)+" win, or "+pct(best.down)+" if the "+short(other)+" do.",
      teams:[g.away,g.home],score:50+Math.min(35,best.swing*6)};
  }

  // The best single game story of the latest day: an upset, a comeback or a thriller.
  function gameStory(g,data,forecast,now){
    if(!isFinal(g))return null;
    const home=g.homeWinner,winner=home?g.home:g.away,loser=home?g.away:g.home,sign=home?1:-1;
    const ws=Number(home?g.homeScore:g.awayScore),ls=Number(home?g.awayScore:g.homeScore),margin=ws-ls;
    if(!Number.isFinite(margin)||margin<=0)return null;
    const good=q=>Array.isArray(q)&&q.length>=4&&q.every(Number.isFinite),h=g.homeQuarters,a=g.awayQuarters;
    const half=good(h)&&good(a)?sign*(h[0]+h[1]-a[0]-a[1]):null,overtimes=good(h)?h.length-4:0;
    // Largest deficit needs the full scoring order, so it is only used when all four quarters are there.
    const plays=(data?.plays||data?.scoringPlays||[]).filter(p=>p?.homeScore!=null&&p?.awayScore!=null&&Number(p.period?.number)>0);
    const whole=plays.some(p=>Number(p.period.number)===1)&&plays.some(p=>Number(p.period.number)>=4);
    const deficit=Math.max(0,half===null?0:-half,...(whole?plays.map(p=>-sign*(Number(p.homeScore)-Number(p.awayScore))):[]));
    const ours=forecast?.[g.home]&&forecast?.[g.away]?cvModel.gameChance(forecast[g.home],forecast[g.away]):null;
    // ESPN's chance was set before tip-off, so it knew who was out.
    const chance=ours===null?null:window.cvLeagueData?.homeChance(g.id,ours)??ours,p=chance===null?null:home?chance:1-chance;
    const line="Beat the "+short(loser)+" "+ws+"–"+ls+" "+dayName(dayKey(g.date),now),teams=[winner,loser];
    if(p!==null&&p<=.33)return {tag:"UPSET",title:winner,copy:line+", with only about a "+Math.round(p*100)+"% chance going in.",teams,score:58+(.33-p)*120};
    if(deficit>=15)return {tag:"COMEBACK",title:winner,copy:line+", after trailing by "+deficit+".",teams,score:52+Math.min(15,deficit-15)};
    if(overtimes>0)return {tag:"OVERTIME",title:winner,copy:line+", in "+(overtimes===1?"overtime":overtimes+" overtimes")+".",teams,score:50};
    if(margin<=2)return {tag:"DOWN TO THE WIRE",title:winner,copy:line+".",teams,score:45};
    if(margin>=30)return {tag:"BLOWOUT",title:winner,copy:line+", by "+margin+".",teams,score:44};
    return null;
  }

  // One slower-moving stat a day, taken in turn so the same card is not there every day.
  function statOfTheDay(rows,recent,now){
    const lab=window.cvNerdStudio?.math;if(!lab?.teamNumbers)return null;
    const teams=lab.teamNumbers(rows,recent).filter(t=>t.played>=10),pool=[],top=(f,ok=()=>true)=>teams.filter(t=>Number.isFinite(f(t))&&ok(t)).sort((a,b)=>f(b)-f(a))[0];
    const add=(tag,t,copy)=>pool.push({tag,title:t.name,copy,teams:[t.name],owner:t.owner,score:20});
    const bargain=lab.pricedOrder(rows)[0];
    if(bargain?.over>0)add("BEST VALUE",bargain,"On track for "+bargain.projected.toFixed(0)+" wins. Teams at "+(bargain.barrel?"$0":"$"+bargain.cost)+" were tipped for about "+bargain.par.toFixed(0)+".");
    const hot=top(t=>t.formN>=10?t.form/t.formN:NaN,t=>t.form/t.formN>=.8);if(hot)add("RED HOT",hot,hot.form+"–"+(hot.formN-hot.form)+" in its last "+hot.formN+" games.");
    const over=top(t=>t.delta,t=>t.delta>=1);if(over)add("BEATING THE TIPS",over,over.delta.toFixed(1)+" more wins than tipped by this stage of the season.");
    const cold=top(t=>t.formN>=10?-t.form/t.formN:NaN,t=>t.form/t.formN<=.2);if(cold)add("ICE COLD",cold,cold.form+"–"+(cold.formN-cold.form)+" in its last "+cold.formN+" games.");
    // Points per 100 possessions when we have them: fast teams score more simply by playing faster.
    const extra=window.cvLeagueData,rate=(t,key)=>extra?.rankOf(t.name,key)?.value??NaN,rated=teams.every(t=>Number.isFinite(rate(t,"attack")));
    const attack=top(t=>rated?rate(t,"attack"):t.pf);if(attack)add("BEST ATTACK",attack,rated?rate(attack,"attack").toFixed(1)+" points per 100 possessions, the most of any team.":attack.pf.toFixed(1)+" points a game, the most of any team.");
    const luck=teams.map(t=>({t,luck:lab.luckGap(t)})).filter(x=>x.luck),lucky=[...luck].sort((a,b)=>b.luck.gap-a.luck.gap)[0],stiff=[...luck].sort((a,b)=>a.luck.gap-b.luck.gap)[0];
    if(lucky?.luck.gap>=3)add("LIVING DANGEROUSLY",lucky.t,lucky.t.w+"–"+lucky.t.l+", but its scoring usually earns about "+lucky.luck.earned.toFixed(0)+" wins. Expect it to cool off.");
    const under=top(t=>-t.delta,t=>t.delta<=-1);if(under)add("BELOW THE TIPS",under,Math.abs(under.delta).toFixed(1)+" fewer wins than tipped by this stage of the season.");
    const defence=top(t=>rated?-rate(t,"defence"):-t.pa);if(defence)add("BEST DEFENCE",defence,rated?rate(defence,"defence").toFixed(1)+" points allowed per 100 possessions, the fewest of any team.":defence.pa.toFixed(1)+" points allowed a game, the fewest of any team.");
    const hurt=rows.map(r=>({r,m:extra?.missing(r.teams.map(t=>t.name))})).filter(x=>x.m?.regulars.length>=2).sort((a,b)=>b.m.points-a.m.points)[0];
    if(hurt){const {regulars,points}=hurt.m,last=p=>p.name.replace(/\s+(?:Jr\.?|Sr\.?|II|III|IV)$/,"").split(" ").at(-1);
      pool.push({tag:"MISSING STARS",title:list(regulars.slice(0,2).map(last).concat(regulars.length>2?[regulars.length-2+" more"]:[])),copy:hurt.r.name+" has the most scoring on the injury list: "+regulars.length+" regular players who average "+points.toFixed(0)+" points a game between them.",
        teams:[...new Set(regulars.map(p=>p.team))].slice(0,2),owner:hurt.r.name,score:20})}
    if(stiff?.luck.gap<=-3)add("BETTER THAN IT LOOKS",stiff.t,stiff.t.w+"–"+stiff.t.l+", but its scoring usually earns about "+stiff.luck.earned.toFixed(0)+" wins. Expect more wins to come.");
    return pool.length?pool[Math.floor(Date.parse(dayKey(now))/DAY)%pool.length]:null;
  }

  function firstSentences(text,most=170){
    const clean=String(text||"").replace(/\s+/g," ").trim();if(clean.length<=most)return clean;
    const cut=clean.slice(0,most),stop=Math.max(cut.lastIndexOf(". "),cut.lastIndexOf("! "));
    return stop>60?cut.slice(0,stop+1):cut.slice(0,cut.lastIndexOf(" "))+"…";
  }
  // At most two stories: serious, recent and about a team that can still win somebody the title.
  function newsItems(rows,articles,games,now){
    const wire=window.cvNews;if(!wire)return [];
    const found=(articles||[]).flatMap(a=>{
      const stamp=Date.parse(a.published||""),source=wire.sourceName(a.url),kind=wire.newsKind(a);
      if(!Number.isFinite(stamp)||now-stamp>2*DAY||stamp>now+300000||!source||!kind)return [];
      const teams=wire.relatedTeams(a).map(t=>t[0]).filter(t=>ownerOf(rows,t));if(!teams.length)return [];
      const {severity,oneGame}=wire.severity(a,kind);
      // "Out tonight" is old news once that game has been played.
      if(oneGame&&games.some(g=>g.status==="FINAL"&&(g.home===teams[0]||g.away===teams[0])&&new Date(g.date)>stamp-3*HOUR))return [];
      const owners=[...new Set(teams.map(t=>ownerOf(rows,t)))],stake=Math.min(1,Math.max(...owners.map(o=>o.probability||0))/25);
      return [{tag:kind,title:a.headline,copy:(kind==="RUMOUR"?"Not confirmed. ":"")+firstSentences(a.summary),teams,owner:list(owners.map(o=>o.name)),
        report:{url:a.url,published:a.published,source},stamp,names:wire.nameWords(a),score:severity*(.8+.4*stake)-(now-stamp)/HOUR/2}];
    }).sort((a,b)=>b.stamp-a.stamp),kept=[];
    // Newest report wins when two are about the same player. Then one story per team.
    for(const a of found)if(!kept.some(b=>a.teams[0]===b.teams[0]&&a.names.some(n=>b.names.includes(n))))kept.push(a);
    const seen=new Set();
    return kept.filter(a=>a.score>=35).sort((a,b)=>b.score-a.score).filter(a=>!seen.has(a.teams[0])&&seen.add(a.teams[0])).slice(0,NEWS_MOST);
  }

  function pick({rows,games=[],recent=[],tomorrow=[],records,demo=false,articles=[],summaries=new Map(),snapshots=[],now=Date.now()}){
    if(!rows?.length)return [];
    const all=mergeGames(recent,tomorrow||[],games),forecast=records?window.cvCompetition?.forecast(records):null;
    const last=all.filter(isFinal).at(-1),latest=last&&now-new Date(last.date)<2*DAY?all.filter(g=>isFinal(g)&&dayKey(g.date)===dayKey(last.date)):[];
    const story=latest.map(g=>gameStory(g,summaries.get(String(g.id)),forecast,now)).filter(Boolean).sort((a,b)=>b.score-a.score)[0];
    if(story){story.owner=ownerOf(rows,story.title)?.name;story.game=latest.find(g=>story.teams.includes(g.home)&&story.teams.includes(g.away))}
    return [resultsItem(rows,all,now),demo?null:raceItem(rows,snapshots,now),...(demo?[]:newsItems(rows,articles,all,now)),story,watchItem(rows,all,forecast,now),statOfTheDay(rows,recent,now)]
      .filter(Boolean).sort((a,b)=>b.score-a.score).slice(0,MOST);
  }

  const COLOURS=[[/INJURY|DANGEROUSLY/,"#f2bb63"],[/SUSPEN|TRADE|SIGN|RUMOUR|MOVE/,"#b49bff"],[/UPSET/,"#c7a0ff"],[/BELOW|COLD/,"#f18ba3"],[/BACK|VALUE|HOT|BEATING/,"#77d8b6"]];
  function card(item){
    const label=COLOURS.find(([test])=>test.test(item.tag))?.[1]||"#63c8ff";
    const clubs=[...new Set(item.teams)].map(n=>typeof teamByName==="function"?teamByName(n):null).filter(Boolean).slice(0,2);
    const logos=clubs.map(t=>'<img src="'+esc(logoUrl(t[1]))+'" alt="'+esc(t[0])+'" loading="lazy" onerror="this.hidden=true">').join("");
    const watch=item.game?window.cvLeagueData?.videoFor(item.game):null,stamp=item.report?new Date(item.report.published).toLocaleString("en-AU",{timeZone:SYDNEY,weekday:"short",hour:"numeric",minute:"2-digit"}):"";
    return '<article class="cv-digest-card" style="--digest-accent:'+esc(clubs.length===1?window.cvTeamColours?.mark(clubs[0][0])||clubs[0][2]:label)+';--digest-label:'+label+'"><div class="cv-digest-top"><small>'+esc(item.tag+(item.owner?" · "+item.owner:""))+'</small>'+(logos?'<div class="cv-digest-logos">'+logos+'</div>':'')+'</div><strong>'+esc(item.title)+'</strong><p>'+esc(item.copy)+'</p>'+
      (item.report?'<a class="cv-digest-source" href="'+esc(item.report.url)+'" target="_blank" rel="noopener noreferrer">'+esc(item.report.source)+' · '+esc(stamp)+' · Read report</a>':'')+(watch?'<a class="cv-digest-source" href="'+esc(watch)+'" target="_blank" rel="noopener noreferrer">► Watch the highlights</a>':'')+'</article>';
  }

  let context=null,articles=[],newsAt=0,loadingGames=false;const summaries=new Map();
  async function refreshNews(){
    if(!window.cvNews||Date.now()-newsAt<300000)return;
    newsAt=Date.now();
    const extra=window.cvLeagueData;
    // The injury list tells us which team a player named in a headline is on.
    await Promise.allSettled([window.cvNews.getNews().then(list=>{articles=list}),extra?.loadOut(),extra?.loadLeague(),extra?.loadHighlights()]);
    draw();
  }
  // Play-by-play is only needed to find comebacks in close games: three at most.
  async function refreshGames(){
    if(loadingGames||!window.cvCompetition?.loadGameSummary)return;
    const finals=mergeGames(context.recent||[],context.games||[]).filter(isFinal),last=finals.at(-1);if(!last)return;
    const close=finals.filter(g=>dayKey(g.date)===dayKey(last.date)&&/^\d+$/.test(String(g.id))).map(g=>({g,by:Math.abs(g.homeScore-g.awayScore)})).filter(x=>x.by<=8).sort((a,b)=>a.by-b.by).slice(0,3).filter(x=>!summaries.has(String(x.g.id)));
    if(!close.length)return;
    loadingGames=true;
    await Promise.all(close.map(async({g})=>{let data=null;try{data=await window.cvCompetition.loadGameSummary(g)}catch(_){}summaries.set(String(g.id),data)}));
    loadingGames=false;draw();
  }
  function draw(){
    const root=document.getElementById("competitionDailyNumbers");if(!root||!context)return;
    const items=pick({...context,articles,summaries,snapshots:state.competitionSnapshots}),position=root.querySelector(".cv-daily-highlights")?.scrollLeft||0;
    const date=new Date().toLocaleDateString("en-AU",{weekday:"short",day:"numeric",month:"short",timeZone:SYDNEY});
    root.innerHTML='<div class="cv-daily-head"><h3>Daily TL;DR</h3><span>'+esc(date)+(context.demo?' · SAMPLE':'')+'</span><button type="button" class="cv-daily-deep-link">Stats for Nerds →</button></div>'+
      (items.length?'<div id="cvDailyCarousel" class="cv-daily-highlights" tabindex="0" role="group" aria-label="'+items.length+' things to know today">'+items.map(card).join("")+'</div>'+
      (items.length>1?'<div class="cv-daily-navigation"><button type="button" class="cv-daily-prev" aria-label="Previous" aria-controls="cvDailyCarousel">←</button><button type="button" class="cv-daily-next" aria-label="Next" aria-controls="cvDailyCarousel">→</button></div>':''):
      '<p class="cv-daily-empty">The daily TL;DR fills in once results arrive.</p>');
    root.querySelector(".cv-daily-deep-link")?.addEventListener("click",()=>window.openStatsForNerds());
    const track=root.querySelector(".cv-daily-highlights"),prev=root.querySelector(".cv-daily-prev"),next=root.querySelector(".cv-daily-next");
    if(!track)return;
    track.scrollLeft=position;
    const update=()=>{if(prev)prev.disabled=track.scrollLeft<=2;if(next)next.disabled=track.scrollLeft+track.clientWidth>=track.scrollWidth-2};
    const move=way=>track.scrollBy({left:way*((track.querySelector("article")?.getBoundingClientRect().width||track.clientWidth)+20),behavior:window.matchMedia?.("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
    prev?.addEventListener("click",()=>move(-1));next?.addEventListener("click",()=>move(1));
    track.addEventListener("scroll",update,{passive:true});
    track.addEventListener("keydown",e=>{if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();move(e.key==="ArrowRight"?1:-1)}});
    if(typeof ResizeObserver!=="undefined"){root._dailyResize?.disconnect();root._dailyResize=new ResizeObserver(update);root._dailyResize.observe(track)}
    update();
  }
  function render(next){context=next;draw();if(!next.demo){void refreshNews();void refreshGames()}}
  window.addEventListener("cv-news-ready",()=>{if(context&&!context.demo)void refreshNews()});
  window.cvDailyBrief={render,pick};
})();
