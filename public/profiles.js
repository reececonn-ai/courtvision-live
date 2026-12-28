/* Owner pages, the list of teams, and a page for each team. Every owner's page is
   laid out the same way. It only reads, and it saves nothing. */
(()=>{
  "use strict";
  const SYDNEY="Australia/Sydney",MINUTE=60000,DAY=86400000,SEASON=2027;
  const ESPN="https://site.api.espn.com/apis/site/v2/sports/basketball/nba/";
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const nick=name=>/Trail Blazers$/.test(name)?"Trail Blazers":String(name).split(" ").at(-1);
  const meta=name=>typeof teamByName==="function"?teamByName(name):null;
  const logo=name=>{const t=meta(name);return t?'<img src="'+esc(logoUrl(t[1]))+'" alt="" width="32" height="32" loading="lazy">':'<span></span>'};
  const api=()=>window.cvCompetition||{};
  const feeds=()=>window.cvLeagueData||null;
  const score=r=>r.w+"–"+r.l;
  const rate=r=>r.w+r.l?r.w/(r.w+r.l):0;
  const signed=n=>(n>=.05?"+":n<=-.05?"−":"")+Math.abs(n).toFixed(1);
  const tone=n=>n>=.05?"positive":n<=-.05?"negative":"";
  const place=n=>n+(n%100>10&&n%100<14?"th":["th","st","nd","rd"][n%10]||"th");
  const chanceText=p=>p>0&&p<1?"<1%":Math.round(p)+"%";
  const dayKey=d=>new Date(d).toLocaleDateString("en-CA",{timeZone:SYDNEY});
  const clock=g=>g.timeTbd?"Time to come":new Date(g.date).toLocaleTimeString("en-AU",{timeZone:SYDNEY,hour:"numeric",minute:"2-digit"});
  const dayName=(key,at=Date.now())=>key===dayKey(at)?"Today":key===dayKey(at+DAY)?"Tomorrow":key===dayKey(at-DAY)?"Yesterday":new Date(key+"T12:00:00Z").toLocaleDateString("en-AU",{timeZone:"UTC",weekday:"short",day:"numeric",month:"short"});
  const run=t=>t.streak?'<span class="'+(t.streak.type==="W"?"positive":"negative")+'">'+t.streak.type+t.streak.n+'</span>':"—";
  const card=(kicker,title,body,extra="")=>'<section class="pf-card"'+extra+'><header><span>'+kicker+'</span>'+(title?'<h3>'+title+'</h3>':"")+'</header>'+body+'</section>';
  const tiles=list=>'<dl class="pf-tiles">'+list.map(([label,value,note,cls])=>'<div><dt>'+label+'</dt><dd'+(cls?' class="'+cls+'"':"")+'>'+value+'</dd>'+(note?'<small>'+note+'</small>':"")+'</div>').join("")+'</dl>';

  /* ---------- Who is where ---------- */
  // Table order everywhere: win %, then wins, then where they are heading.
  const inOrder=rows=>[...rows].sort((a,b)=>b.winPct-a.winPct||b.w-a.w||b.projected-a.projected);
  const owners=()=>inOrder(api().rows?.()||[]);
  const ownerOf=team=>state.assignments?.[team]?.player||null;
  const allTeams=rows=>rows.flatMap(r=>r.teams.map(t=>({...t,owner:r.name}))).sort((a,b)=>rate(b)-rate(a)||b.w-a.w||(b.margin??0)-(a.margin??0)||a.name.localeCompare(b.name));

  function gapLine(rows,i){
    const gap=(a,b)=>{const n=Math.abs(a.winPct-b.winPct);return n<.05?null:n.toFixed(1)},me=rows[i],up=rows[i-1],down=rows[i+1];
    const say=(other,word)=>{const n=gap(me,other);return n===null?"level with "+other.name:n+" point"+(n==="1.0"?"":"s")+" "+word+" "+other.name};
    const parts=[up&&say(up,"behind"),down&&say(down,"ahead of")].filter(Boolean);
    if(!parts.length)return "";
    const text=parts.join(", ")+(parts.some(p=>/^[\d]/.test(p))?" on win %":"");
    return text[0].toUpperCase()+text.slice(1)+".";
  }
  // Each team's last 10 games added together.
  function lastTen(teams){
    const ten=teams.filter(t=>t.last10);
    return ten.length?{w:ten.reduce((n,t)=>n+t.last10.w,0),l:ten.reduce((n,t)=>n+t.last10.l,0)}:null;
  }

  /* ---------- Games in the next week, shared by every owner's page ---------- */
  let week={at:0,games:[],promise:null};
  function loadWeek(){
    if(week.promise)return week.promise;
    if(week.games.length&&Date.now()-week.at<10*MINUTE)return Promise.resolve(week.games);
    const {parseScoreboard,fetchNbaJson}=api();if(!parseScoreboard)return Promise.resolve([]);
    const days=Array.from({length:8},(_,i)=>new Date(Date.now()+(i-1)*DAY).toLocaleDateString("en-CA",{timeZone:"America/New_York"}).replace(/-/g,""));
    week.promise=Promise.allSettled(days.map(d=>fetchNbaJson("/api/nba/scoreboard?dates="+d,ESPN+"scoreboard?dates="+d,8000).then(j=>parseScoreboard(j,true)))).then(found=>{
      const games=[...new Map(found.flatMap(r=>r.status==="fulfilled"?r.value:[]).map(g=>[g.id,g])).values()].filter(open).sort((a,b)=>a.date-b.date);
      week={at:found.some(r=>r.status==="rejected")?Date.now()-9*MINUTE:Date.now(),games,promise:null};return games;
    });
    return week.promise;
  }
  const byDay=games=>{const days=new Map();for(const g of games){const key=dayKey(g.date);(days.get(key)||days.set(key,[]).get(key)).push(g)}return [...days]};

  // Lists of games are kept for a while. Today's scores are newer, so they win.
  function newest(games){
    const now=new Map([...(api().recentGames?.()||[]),...(api().todayGames?.()||[])].map(g=>[g.id,g]));
    return games.map(g=>now.get(g.id)||g);
  }
  const open=g=>["SCHEDULED","IN","DELAYED"].includes(g.status);

  // One game from one team's side of it.
  function gameRow(g,team,{day=false,about=false}={}){
    const home=g.home===team,rival=home?g.away:g.home,owner=ownerOf(rival),mine=g[home?"homeScore":"awayScore"],theirs=g[home?"awayScore":"homeScore"];
    // On a team's own page its name is a given, so only the other side is shown.
    const names=logo(about?rival:team)+'<span><strong>'+(about?"":esc(nick(team))+" ")+'<i>'+(home?"v":"at")+'</i> '+esc(nick(rival))+'</strong>';
    const own=owner&&owner===ownerOf(team),who=own?"both "+esc(owner):owner?esc(owner):"";
    if(g.status==="FINAL"){
      const won=g[home?"homeWinner":"awayWinner"],video=feeds()?.videoFor(g);
      return '<li class="pf-game">'+names+'<small>'+[who,day?esc(dayName(dayKey(g.date))):""].filter(Boolean).join(" · ")+'</small></span>'+
        (video?'<a class="pf-watch" href="'+video+'" target="_blank" rel="noopener noreferrer" aria-label="Watch highlights, '+esc(g.away)+' at '+esc(g.home)+'">►</a>':'<span></span>')+
        '<em class="'+(won?"positive":"negative")+'">'+(won?"W":"L")+" "+mine+"–"+theirs+'</em></li>';
    }
    const live=g.status==="IN",odds=live?null:api().gameWinChance?.(g),chance=odds?odds[home?"home":"away"]:null;
    const when=live?esc(g.detail||"Live"):g.status==="DELAYED"?"Delayed":(day?esc(dayName(dayKey(g.date)))+", ":"")+esc(clock(g));
    return '<li class="pf-game">'+names+'<small'+(live?' class="is-live"':'')+'>'+[who,when].filter(Boolean).join(" · ")+'</small></span><span></span>'+
      '<em>'+(live?mine+"–"+theirs:chance===null?"":chance+"%")+'</em></li>';
  }

  const theirs=name=>nick(name)+(/s$/.test(nick(name))?"’":"’s"); // the Bulls’, the Heat’s
  const colours=()=>window.cvTeamColours,edge=name=>colours()?' style="--tc:'+colours().mark(name)+'"':"";

  /* ---------- Owner page ---------- */
  let owner="",wholeWeek=false;

  function ownerMarkup(rows,name){
    const i=rows.findIndex(r=>r.name===name),row=rows[i];if(!row)return "";
    const teams=[...row.teams].sort((a,b)=>rate(b)-rate(a)||b.w-a.w||a.name.localeCompare(b.name)),own=new Set(teams.map(t=>t.name)),ten=lastTen(teams);
    const chips='<div class="pf-chips" role="group" aria-label="Choose an owner">'+rows.map((r,n)=>'<button type="button" data-owner="'+esc(r.name)+'" aria-pressed="'+(r.name===name)+'"><i>'+(n+1)+'</i>'+esc(r.name)+'</button>').join("")+'</div>';
    const head='<header class="pf-head"><div><span>'+place(i+1)+' of '+rows.length+'</span><h2>'+esc(row.name)+'</h2></div><b>'+row.winPct.toFixed(1)+'<small>%</small></b></header>'+(colours()?.bar(teams.map(t=>[t.name,1]),"pf-strip")||"")+'<p class="pf-lead">'+esc(gapLine(rows,i))+'</p>'+
      tiles([["Record",score(row),row.bankedW+row.bankedL?score({w:row.bankedW,l:row.bankedL})+" from traded teams":teams.length+" teams"],["Title chance",chanceText(row.probability),"to finish first"],["Heading for",row.liveProjected.toFixed(0)+" wins",row.preseasonProjected.toFixed(0)+" tipped in October"],["Last 10",ten?score(ten):"—","each team’s last 10"]]);
    const five='<div class="pf-table" role="table" aria-label="'+esc(row.name)+'’s teams"><div class="pf-row pf-row-head" role="row"><span role="columnheader">Team</span><span role="columnheader">Record</span><span role="columnheader">Last 10</span><span role="columnheader">Run</span></div>'+teams.map(t=>{
      const since=t.acquiredAtW+t.acquiredAtL>0;
      return '<button type="button" class="pf-row"'+edge(t.name)+' role="row" data-team="'+esc(t.name)+'"><span role="cell">'+logo(t.name)+'<span><strong>'+esc(nick(t.name))+'</strong><small>'+(since?t.ownerW+"–"+t.ownerL+" since the trade":"won "+(rate(t)*100).toFixed(0)+"%")+'</small></span></span><b role="cell">'+score(t)+'</b><span role="cell">'+(t.last10?score(t.last10):"—")+'</span><span role="cell">'+run(t)+'</span></button>';
    }).join("")+'</div>';
    const next=byDay(newest(week.games).filter(g=>open(g)&&(own.has(g.home)||own.has(g.away)))),shown=wholeWeek?next:next.slice(0,2),count=next.reduce((n,[,g])=>n+g.length,0);
    const line=g=>[g.away,g.home].filter(t=>own.has(t)).slice(0,1).map(t=>gameRow(g,t)).join("");
    const coming=!count?'<p class="pf-note">'+(week.at&&!week.promise?"No games in the next week.":"Loading games…")+'</p>':shown.map(([key,games])=>'<h4>'+esc(dayName(key))+'</h4><ul>'+games.map(line).join("")+'</ul>').join("")+
      (next.length>2?'<button type="button" class="pf-more" data-week>'+(wholeWeek?"Show less":"Show all "+count+" games this week")+'</button>':"")+'<p class="pf-note">The % is the chance of '+esc(row.name)+'’s team winning.</p>';
    const done=newest([...new Map([...(api().recentGames?.()||[]),...(api().todayGames?.()||[])].map(g=>[g.id,g])).values()]).filter(g=>g.status==="FINAL"&&(own.has(g.home)||own.has(g.away))).sort((a,b)=>b.date-a.date).slice(0,8);
    const results=done.length?'<ul>'+done.map(g=>gameRow(g,own.has(g.away)?g.away:g.home,{day:true})).join("")+'</ul>':'<p class="pf-note">No games in the last few days.</p>';
    return chips+head+'<div class="pf-cards">'+card("THE TEAMS","",five)+card("NEXT GAMES","",coming)+card("WHO’S OUT","",'<div data-out></div>',' hidden data-out-card')+card("LAST RESULTS","",results)+'</div>'+
      '<button type="button" class="pf-more" data-nerds>More on every owner in Stats for Nerds</button>';
  }

  function drawOwner(){
    const host=$("ownerPage"),rows=owners();if(!host)return;
    syncMenu(rows);
    if(!rows.some(r=>r.name===owner)){host.innerHTML='<p class="pf-note">Loading…</p>';return}
    const html=ownerMarkup(rows,owner);
    if(host.cvHtml!==html){
      const side=host.querySelector(".pf-chips")?.scrollLeft||0;
      host.cvHtml=html;host.innerHTML=html;
      const chips=host.querySelector(".pf-chips"),on=chips?.querySelector('[aria-pressed="true"]');
      if(chips)chips.scrollLeft=side;
      if(on&&(on.offsetLeft+on.offsetWidth>chips.scrollLeft+chips.clientWidth||on.offsetLeft<chips.scrollLeft))chips.scrollLeft=on.offsetLeft-20;
    }
    const box=host.querySelector("[data-out-card]"),name=owner,teams=rows.find(r=>r.name===owner).teams.map(t=>t.name);
    if(box&&feeds())feeds().fill(box.querySelector("[data-out]"),feeds().loadOut,()=>{const out=owner===name?feeds().ownerOut(teams):"";if(out)box.hidden=false;return out});
  }
  // The menu's own list of owners, and the name on its button.
  function syncMenu(rows=owners()){
    const here=document.body.dataset.screen==="ownerPortfolioScreen"?owner:"";
    document.querySelectorAll(".owner-profile-nav-select").forEach(select=>{
      const html='<option value="">OWNERS</option>'+rows.map(r=>'<option value="'+esc(r.name)+'">'+esc(r.name)+'</option>').join("");
      if(select.cvHtml!==html){select.cvHtml=html;select.innerHTML=html}
      select.value=here;
      const label=select.closest(".owner-profile-nav")?.querySelector(".nav-select-label");
      if(label)label.textContent=here?here.toUpperCase():"OWNERS";
    });
  }
  function openOwnerPortfolio(name){
    if(!state.players.some(p=>p.name===name))return;
    owner=name;wholeWeek=false;showScreenLocal("ownerPortfolioScreen");drawOwner();window.scrollTo(0,0);
    void ready().then(drawOwner);
    if(!sample())void loadWeek().then(()=>{if(owner===name)drawOwner();return feeds()?.loadChances(firstDay(name))}).then(changed=>{if(changed&&owner===name)drawOwner()});
    void feeds()?.loadHighlights().then(()=>{if(owner===name)drawOwner()});
    ticker(name.toUpperCase(),name+"’s teams, next games and results.");
  }
  // ESPN's chances for the first day only, which the front page has usually asked for already.
  function firstDay(name){
    const own=new Set(state.players.find(p=>p.name===name)?.teams||[]);
    return (byDay(week.games.filter(g=>own.has(g.home)||own.has(g.away)))[0]?.[1]||[]).map(g=>g.id);
  }
  const sample=()=>!!api().isDemo?.();
  const ticker=(title,text)=>{if(typeof setTicker==="function")setTicker([{tag:"NOW",text,kind:"draft"}],title)};
  // A page can be opened before the standings have arrived.
  const ready=()=>owners().some(r=>r.w+r.l)?Promise.resolve():Promise.resolve(api().refresh?.(false)).catch(()=>{});

  /* ---------- All 30 teams ---------- */
  const SORTS=[["record","Best record"],["owner","By owner"],["form","Last 10"],["name","A–Z"]];
  let sort="record",query="",team=null;

  function teamRow(t,rank,grouped=false){
    return '<li><button type="button" class="pf-row"'+edge(t.name)+' data-team="'+esc(t.name)+'"><span><i>'+rank+'</i>'+logo(t.name)+'<span><strong>'+esc(nick(t.name))+'</strong><small>'+(grouped?"won "+(rate(t)*100).toFixed(0)+"%":esc(t.owner||"No owner"))+'</small></span></span><b>'+score(t)+'</b><span>'+(t.last10?score(t.last10):"—")+'</span><span>'+run(t)+'</span></button></li>';
  }
  function listMarkup(rows){
    const ranked=allTeams(rows),rank=new Map(ranked.map((t,i)=>[t.name,i+1])),q=query.trim().toLowerCase();
    const found=ranked.filter(t=>!q||t.name.toLowerCase().includes(q)||String(t.owner).toLowerCase().includes(q));
    if(!found.length)return '<p class="pf-note">'+(rows.length?"No team or owner matches that.":"Loading…")+'</p>';
    const head='<div class="pf-row pf-row-head" aria-hidden="true"><span>Team</span><span>Record</span><span>Last 10</span><span>Run</span></div>',rowsOf=(list,grouped)=>'<ul>'+list.map(t=>teamRow(t,rank.get(t.name),grouped)).join("")+'</ul>';
    if(sort==="owner")return rows.filter(r=>found.some(t=>t.owner===r.name)).map(r=>'<section class="pf-card pf-group"><header><h3>'+esc(r.name)+'</h3><b>'+score(r)+'</b></header>'+head+rowsOf(found.filter(t=>t.owner===r.name),true)+'</section>').join("");
    if(sort==="form")found.sort((a,b)=>(b.last10?.w??-1)-(a.last10?.w??-1)||rank.get(a.name)-rank.get(b.name));
    if(sort==="name")found.sort((a,b)=>a.name.localeCompare(b.name));
    return '<section class="pf-card">'+head+rowsOf(found)+'</section>';
  }
  function drawList(){
    const host=$("teamsHubGrid");if(!host)return;
    const html=listMarkup(owners());
    if(host.cvHtml!==html){host.cvHtml=html;host.innerHTML=html}
    const chips=$("teamsHubSort");
    if(chips)chips.innerHTML=SORTS.map(([key,label])=>'<button type="button" data-sort="'+key+'" aria-pressed="'+(sort===key)+'">'+label+'</button>').join("");
  }
  function openTeamsHub(name){
    team=name&&meta(name)?name:null;
    const list=$("teamsHubList"),detail=$("teamsHubDetail");if(!list||!detail)return;
    showScreenLocal("teamsHubScreen");syncMenu();
    list.hidden=!!team;detail.hidden=!team;
    if(team)void openTeam(team,detail);else{drawList();void ready().then(()=>{if(!team)drawList()});ticker("TEAMS","All 30 teams and who owns them.")}
    window.scrollTo(0,0);
  }

  /* ---------- One team ---------- */
  const kept=new Map(),STAT_WORDS=[["PTS","points"],["REB","rebounds"],["AST","assists"]];
  let squadSort="points",fullSquad=false,allResults=false,detailData=null;

  function teamFeed(key,kind){
    const id=key+kind,old=kept.get(id);if(old&&Date.now()-old.at<5*MINUTE)return old.promise;
    const direct=kind==="injuries"?ESPN+"injuries":ESPN+"teams/"+key+(kind==="players"?"/athletes/statistics?season="+SEASON+"&seasontype=2":kind==="news"?"":"/"+kind+"?season="+SEASON);
    const promise=kind==="news"?api().fetchNbaJson("/api/nba/extra?kind=teamnews&team="+key,ESPN+"news?limit=6&team="+key,8000):api().fetchNbaJson("/api/nba/team-detail?team="+key+"&kind="+kind,direct,9000);
    kept.set(id,{at:Date.now(),promise});promise.catch(()=>kept.delete(id));
    return promise;
  }
  // Everyone on the roster, with season averages.
  function squadFrom(stats,roster,injuries){
    const out=new Map(),add=(id,x)=>out.set(String(id),{...(out.get(String(id))||{points:null,rebounds:null,assists:null,games:0}),...x});
    const walk=list=>{for(const p of list||[])if(p.items)walk(p.items);else if(p.displayName)add(p.id,{id:p.id,name:p.displayName,position:p.position?.abbreviation||"",here:true})};
    walk(roster?.athletes);
    const known=out.size>0;
    for(const l of (stats?.results||[]).find(r=>r.name==="game")?.leaders||[]){
      const id=String(l.athlete?.id||""),all=(l.statistics||[]).flatMap(s=>s.stats||[]),n=key=>{const v=Number(all.find(s=>s.name===key)?.value??NaN);return Number.isFinite(v)?v:null};
      if(!id||known&&!out.has(id))continue; // traded or waived
      add(id,{id,name:out.get(id)?.name||l.athlete.displayName,position:out.get(id)?.position||l.athlete.position?.abbreviation||"",games:n("gamesPlayed")||0,points:n("avgPoints"),rebounds:n("avgRebounds"),assists:n("avgAssists")});
    }
    for(const x of injuries||[]){const p=[...out.values()].find(p=>p.name===x.athlete?.displayName);if(p)p.status=x.status}
    return [...out.values()];
  }
  function injuriesFor(data,name){
    // ESPN leaves some "day to day" notes up for weeks after the player is back.
    const stale=x=>/day/i.test(x.status||"")&&(Date.now()-Date.parse(x.date||"")>10*DAY||/preseason|summer league/i.test(x.shortComment||""));
    return ((data?.injuries||[]).find(t=>t.displayName===name)?.injuries||[]).filter(x=>x.athlete?.displayName&&!stale(x));
  }
  const statusWord=s=>/out/i.test(s||"")?"Out":/day/i.test(s||"")?"Day to day":s||"";

  function squadMarkup(list){
    if(!list.length)return '<p class="pf-note">Players are not loading right now.</p>';
    const order=[...list].sort((a,b)=>(b[squadSort]??-1)-(a[squadSort]??-1)||a.name.localeCompare(b.name)),shown=fullSquad?order:order.slice(0,8);
    return '<div class="pf-scroll"><table class="pf-stats"><thead><tr><th scope="col">Per game</th>'+STAT_WORDS.map(([short,key])=>'<th scope="col" aria-sort="'+(squadSort===key?"descending":"none")+'"><button type="button" data-squad="'+key+'" aria-label="Sort by '+key+'">'+short+'</button></th>').join("")+'</tr></thead><tbody>'+shown.map(p=>
      '<tr><th scope="row"><span>'+(/^\d+$/.test(p.id||"")?'<img src="https://a.espncdn.com/combiner/i?img=/i/headshots/nba/players/full/'+p.id+'.png&amp;w=96&amp;h=70" alt="" width="48" height="35" loading="lazy" onerror="this.style.visibility=\'hidden\'">':"<i></i>")+'<span><strong>'+esc(p.name)+'</strong><small>'+(p.status?'<b class="'+(/out/i.test(p.status)?"negative":"warn")+'">'+esc(statusWord(p.status))+'</b> · ':"")+[p.position,p.games?p.games+" game"+(p.games===1?"":"s"):"yet to play"].filter(Boolean).map(esc).join(" · ")+'</small></span></span></th>'+
      STAT_WORDS.map(([,key])=>'<td'+(squadSort===key?' class="on"':"")+'>'+(p[key]===null?"—":p[key].toFixed(1))+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>'+
      (order.length>8?'<button type="button" class="pf-more" data-full-squad>'+(fullSquad?"Show less":"Show all "+order.length+" players")+'</button>':"");
  }
  function injuryMarkup(list,squad){
    const usual=name=>squad.find(p=>p.name===name)?.points??-1;
    return '<ul class="pf-injuries">'+[...list].sort((a,b)=>usual(b.athlete.displayName)-usual(a.athlete.displayName)).map(x=>{
      const back=x.details?.returnDate,due=back&&Date.parse(back)>Date.now()?" · est. back "+new Date(back.slice(0,10)+"T12:00:00Z").toLocaleDateString("en-AU",{timeZone:"UTC",day:"numeric",month:"short"}):"";
      return '<li><strong>'+esc(x.athlete.displayName)+'</strong><b class="'+(/out/i.test(x.status)?"negative":"warn")+'">'+esc(statusWord(x.status))+esc(due)+'</b><p>'+esc(x.shortComment||x.longComment||"No details given.")+'</p></li>';
    }).join("")+'</ul>';
  }
  // Wins so far against the pace the team was tipped for.
  function paceMarkup(name,finals,line){
    if(finals.length<2)return "";
    let w=0;const wins=[0,...[...finals].reverse().map(g=>w+=g[g.home===name?"homeWinner":"awayWinner"]?1:0)],n=finals.length,pace=Number.isFinite(line)?line/82*n:null;
    const top=Math.max(w,pace||0,1),X=i=>34+i/n*280,Y=v=>150-v/top*130,gap=pace===null?0:w-pace,far=pace!==null&&Math.abs(Y(w)-Y(pace))>16;
    return card("THE SEASON SO FAR",pace===null?w+" wins from "+n+" games.":Math.abs(gap)<.75?"Right where they were tipped to be.":Math.abs(gap).toFixed(0)+" win"+(Math.round(Math.abs(gap))===1?"":"s")+(gap>0?" better than tipped.":" short of what was tipped."),
      '<svg class="pf-pace"'+edge(name)+' viewBox="0 0 360 178" role="img" aria-label="'+w+' wins from '+n+' games'+(pace===null?"":", against "+pace.toFixed(1)+" expected before the season")+'"><path class="grid" d="M34 150H314M34 85H314M34 20H314"/><text x="28" y="154" text-anchor="end">0</text><text x="28" y="24" text-anchor="end">'+Math.round(top)+'</text><text x="34" y="172">Game 1</text><text x="314" y="172" text-anchor="end">Game '+n+'</text>'+
      (pace===null?"":'<path class="tip" d="M34 150L314 '+Y(pace)+'"/>')+'<polyline points="'+wins.map((v,i)=>X(i).toFixed(1)+","+Y(v).toFixed(1)).join(" ")+'"/><circle cx="314" cy="'+Y(w)+'" r="4"/>'+
      '<text class="now" x="322" y="'+(Y(w)+4)+'">'+w+'</text>'+(far?'<text x="322" y="'+(Y(pace)+4)+'">'+pace.toFixed(0)+'</text>':"")+'</svg><p class="pf-note"><i class="pf-key"'+edge(name)+'></i>Wins'+(pace===null?"":' <i class="pf-key tip"></i>What they were tipped for ('+line+' over the season)')+'</p>');
  }

  function teamMarkup(name,d){
    const rows=owners(),ranked=allTeams(rows),t=ranked.find(x=>x.name===name),mine=rows.find(r=>r.name===t?.owner),a=state.assignments?.[name],rank=ranked.findIndex(x=>x.name===name)+1;
    const attack=feeds()?.rankOf(name,"attack"),defence=feeds()?.rankOf(name,"defence",true),games=newest(d.games||[]),finals=games.filter(g=>g.status==="FINAL").sort((x,y)=>y.date-x.date);
    const next=games.filter(g=>open(g)&&g.date>Date.now()-6*3600000).sort((x,y)=>x.date-y.date).slice(0,5);
    const price=a?a.tradeId?"arrived by trade":a.barrel?"a barrel pick":"$"+a.amount+" at the draft":"";
    let html='<button type="button" class="pf-back" data-all-teams>← All teams</button><header class="pf-head pf-team-head"'+(colours()?' style="--tc:'+colours().mark(name)+';--tc2:'+colours().second(name)+';--deep:'+colours().deep(name)+'"':"")+'>'+logo(name)+'<div><span>'+(a?esc(a.player)+" · "+price:"No owner")+'</span><h2>'+esc(name)+'</h2></div>'+(t?'<b>'+score(t)+'</b>':"")+'</header>';
    if(t){
      const share=mine&&t.ownerW?t.ownerW+" of "+mine.name+"’s "+mine.w+" wins came from this team.":"";
      html+=(share?'<p class="pf-lead">'+esc(share)+'</p>':"")+tiles([["In the NBA",place(rank),"of 30, on win %"],["Heading for",t.liveExpected.toFixed(0)+" wins",Number.isFinite(t.line)?"tipped for "+t.line:""],["Last 10",t.last10?score(t.last10):"—",t.streak?(t.streak.type==="W"?"won":"lost")+" the last "+(t.streak.n===1?"one":t.streak.n):""],
        ["Average margin",Number.isFinite(t.margin)?signed(t.margin):"—","points a game",Number.isFinite(t.margin)?tone(t.margin):""],...(attack?[["Attack",place(attack.rank),"of 30"]]:[]),...(defence?[["Defence",place(defence.rank),"of 30"]]:[])]);
    }
    const none=d.scheduleFailed?"Games are not loading right now.":d.games?"":"Loading games…";
    html+='<div class="pf-cards">'+card("NEXT GAMES","",next.length?'<ul>'+next.map(g=>gameRow(g,name,{day:true,about:true})).join("")+'</ul><p class="pf-note">The % is the '+esc(theirs(name))+' chance of winning. Sydney time.</p>':'<p class="pf-note">'+(none||"No games coming up.")+'</p>')+
      card("LAST RESULTS","",finals.length?'<ul>'+finals.slice(0,allResults?99:5).map(g=>gameRow(g,name,{day:true,about:true})).join("")+'</ul>'+(finals.length>5?'<button type="button" class="pf-more" data-all-results>'+(allResults?"Show less":"Show all "+finals.length+" results")+'</button>':""):'<p class="pf-note">'+(none||"No games played yet.")+'</p>')+
      card("PLAYERS","",d.squad?squadMarkup(d.squad):'<p class="pf-note">Loading players…</p>')+
      (d.injuries?.length?card("INJURIES","",injuryMarkup(d.injuries,d.squad||[])):d.injuries?card("INJURIES","",'<p class="pf-note">Nobody is listed as injured.</p>'):"")+
      paceMarkup(name,finals,t?.line)+
      (feeds()?.teamTable(name)?card("AGAINST THE LEAGUE","",feeds().teamTable(name)):"")+
      (d.news?.length?card("TEAM NEWS","",'<ul class="pf-news">'+d.news.map(n=>'<li><a href="'+esc(n.url)+'" target="_blank" rel="noopener noreferrer"><strong>'+esc(n.headline)+'</strong><small>ESPN'+(n.date?" · "+esc(dayName(dayKey(n.date))):"")+'</small></a></li>').join("")+'</ul>'):"")+'</div>';
    return html;
  }
  function drawTeam(){
    const host=$("teamsHubDetail");if(!host||!team||!detailData||detailData.name!==team)return;
    const html=teamMarkup(team,detailData);
    if(host.cvHtml!==html){host.cvHtml=html;host.innerHTML=html}
  }
  async function openTeam(name,host){
    const d=detailData={name,games:null,squad:null,injuries:null,news:null},t=meta(name),key=typeof espnTeamKey==="function"?espnTeamKey(t[1]):String(t[1]).toLowerCase();
    squadSort="points";fullSquad=false;allResults=false;host.dataset.team=name;host.cvHtml="";drawTeam();ticker(nick(name).toUpperCase(),"The "+theirs(name)+" players, games and injuries.");
    const here=()=>detailData===d&&team===name,redraw=()=>{if(here())drawTeam()};
    void ready().then(redraw);
    if(!api().fetchNbaJson)return;
    void feeds()?.loadLeague().then(redraw);void feeds()?.loadHighlights().then(redraw);
    // Each part appears as soon as it arrives. A feed that is down only hides its own part.
    let stats=null,roster=null;
    const squad=()=>{d.squad=squadFrom(stats,roster,d.injuries)};
    const waiting=Promise.allSettled([teamFeed(key,"players").then(j=>{stats=j}),teamFeed(key,"roster").then(j=>{roster=j})]).then(()=>{squad();redraw()});
    const schedule=teamFeed(key,"schedule").then(j=>{d.games=api().parseScoreboard(j).filter(g=>g.home===name||g.away===name)}).catch(()=>{d.games=[];d.scheduleFailed=true}).then(redraw);
    void schedule.then(()=>feeds()?.loadChances(d.games.filter(g=>g.status==="SCHEDULED"&&g.date-Date.now()<2*DAY&&g.date>Date.now()-DAY/4).map(g=>g.id))).then(changed=>{if(changed)redraw()});
    void teamFeed(key,"news").then(j=>{d.news=(j.articles||[]).filter(a=>/^https:\/\/(www\.)?espn\.com\//i.test(a.links?.web?.href||"")).slice(0,4).map(a=>({headline:a.headline,url:a.links.web.href,date:a.published}));redraw()}).catch(()=>{});
    // The injury list covers the whole league and is the biggest download, so it comes last.
    await waiting;
    void teamFeed(key,"injuries").then(j=>{d.injuries=injuriesFor(j,name);squad();redraw()}).catch(()=>{});
  }

  /* ---------- Taps ---------- */
  document.addEventListener("click",e=>{
    const page=e.target.closest?.("#ownerPage,#teamsHubScreen");if(!page)return;
    const hit=name=>e.target.closest("["+name+"]");let el;
    if(el=hit("data-owner"))return openOwnerPortfolio(el.dataset.owner);
    if(el=hit("data-team"))if(el.matches("button"))return openTeamsHub(el.dataset.team);
    if(hit("data-all-teams"))return openTeamsHub();
    if(hit("data-nerds"))return void window.openStatsForNerds?.("owners");
    if(hit("data-week")){wholeWeek=!wholeWeek;return drawOwner()}
    if(el=hit("data-sort")){sort=el.dataset.sort;drawList();$("teamsHubSort").querySelector('[data-sort="'+sort+'"]').focus({preventScroll:true});return}
    if(el=hit("data-squad"))squadSort=el.dataset.squad;else if(hit("data-full-squad"))fullSquad=!fullSquad;else if(hit("data-all-results"))allResults=!allResults;else return;
    drawTeam();
  });
  document.addEventListener("input",e=>{if(e.target.id==="teamsHubSearch"){query=e.target.value;drawList()}});

  // Called after every refresh of the standings, so an open page stays up to date.
  function update(){
    const screen=document.body.dataset.screen;syncMenu();
    if(screen==="ownerPortfolioScreen")drawOwner();
    else if(screen==="teamsHubScreen"){if(team)drawTeam();else drawList()}
  }
  window.openOwnerPortfolio=openOwnerPortfolio;
  window.openTeamsHub=openTeamsHub;
  window.openTeamFromHub=name=>{if(meta(name))openTeamsHub(name)};
  window.chooseOwnerProfile=select=>{if(select?.value)openOwnerPortfolio(select.value)};
  window.cvProfiles={update,math:{inOrder,allTeams,gapLine,lastTen,squadFrom,injuriesFor,byDay},
    _test:{ownerMarkup,listMarkup,teamMarkup,paceMarkup,setWeek:games=>{week={at:Date.now(),games,promise:null}},setSort:s=>{sort=s}}};
})();
