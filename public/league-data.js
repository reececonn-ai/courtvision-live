/* Extra free NBA data: highlights, ESPN's game chances and season forecast,
   attack and defence ratings, and who is out. Read-only. Every part of the page
   that uses this still works without it, so a feed being down never breaks anything. */
(()=>{
  "use strict";
  const MINUTE=60000,DAY=86400000,kept=new Map(),chances=new Map();
  let videos=[],league=null,out=null,leaders=null;
  const esc=v=>String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const nick=name=>/Trail Blazers$/.test(name)?"Trail Blazers":String(name).split(" ").at(-1);
  const logo=name=>{const t=typeof teamByName==="function"?teamByName(name):null;return t?'<img src="'+esc(logoUrl(t[1]))+'" alt="" loading="lazy">':'<span></span>'};

  // ESPN sometimes refuses the server but lets any phone ask, so ask from here when that happens.
  const get=url=>fetch(url,{signal:AbortSignal.timeout(9000)}).then(r=>{if(!r.ok)throw new Error("HTTP "+r.status);return r.json()});
  const direct=ask=>import("/nba-feeds.js?v=1").then(feeds=>ask(feeds,get));

  function load(path,ttl,fallback){
    const old=kept.get(path);if(old&&Date.now()<old.until)return old.promise;
    const server=fetch(path,{signal:AbortSignal.timeout(12000)}).then(r=>{if(!r.ok)throw new Error("HTTP "+r.status);return r.json()}).then(d=>{if(!d?.ok)throw new Error("Unavailable");return d});
    const promise=fallback?server.catch(()=>direct(fallback)):server;
    const entry={promise,until:Date.now()+ttl};kept.set(path,entry);
    promise.catch(()=>{entry.until=Math.min(entry.until,Date.now()+3*MINUTE)}); // try again soon
    return promise;
  }
  const loadHighlights=()=>load("/api/nba/highlights",10*MINUTE).then(d=>videos=Array.isArray(d.videos)?d.videos:[]).catch(()=>videos);
  const loadLeague=()=>load("/api/nba/league",60*MINUTE,(feeds,get)=>feeds.askLeague(get)).then(d=>league=d.teams||null).catch(()=>league);
  const loadLeaders=()=>load("/api/nba/leaders",60*MINUTE,(feeds,get)=>feeds.askLeaders(get)).then(d=>leaders=d.leaders||null).catch(()=>leaders);
  const loadOut=()=>load("/api/nba/out",15*MINUTE).then(d=>out=Array.isArray(d.players)?d.players:null).catch(()=>out);
  // Ask for a whole day of games at once, so everyone shares the same saved answer.
  async function loadChances(ids){
    const list=[...new Set((ids||[]).map(String).filter(id=>/^\d{6,12}$/.test(id)))].sort().slice(0,16);if(!list.length)return false;
    try{
      const d=await load("/api/nba/chances?games="+list.join(","),30*MINUTE,(feeds,get)=>feeds.askChances(list,get));let changed=false;
      for(const [id,home] of Object.entries(d.chances||{}))if(home>0&&home<100&&chances.get(id)!==home){chances.set(id,home);changed=true}
      return changed;
    }catch(_){return false}
  }

  // Over 4,923 games in four past seasons our model alone picked 65.8% of winners,
  // ESPN's 67.8%. Three parts ESPN to one part ours had the smallest error of all.
  const ESPN_SHARE=.75;
  function mixChance(ours,espn){
    if(!(espn>0&&espn<1))return ours;
    if(!(ours>0&&ours<1))return espn;
    const odds=p=>Math.log(p/(1-p)),mixed=ESPN_SHARE*odds(espn)+(1-ESPN_SHARE)*odds(ours);
    return 1/(1+Math.exp(-mixed));
  }
  // What ESPN alone gave the home team, as a percentage. Used to look back at finished games.
  const espnChance=id=>chances.get(String(id))??null;
  const homeChance=(id,ours)=>mixChance(ours,chances.has(String(id))?chances.get(String(id))/100:NaN);

  // Videos are filed under the date in the United States, where the game was played.
  const usDay=date=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(date));
  function videoFor(g){
    if(!g?.home||!g?.away||!Number.isFinite(+new Date(g.date)))return null;
    const day=usDay(g.date),v=videos.find(v=>v.kind==="game"&&v.home===g.home&&v.away===g.away&&v.day===day);
    return v?watchUrl(v):null;
  }
  const watchUrl=v=>/^[\w-]{11}$/.test(v?.id||"")?"https://www.youtube.com/watch?v="+v.id:null;
  function watchRow(now=Date.now()){
    const link=(kind,label)=>{
      const v=videos.find(v=>v.kind===kind&&now-Date.parse(v.published)<2*DAY),url=watchUrl(v);if(!url)return "";
      const when=new Date(v.published).toLocaleDateString("en-AU",{timeZone:"Australia/Sydney",weekday:"short",day:"numeric",month:"short"});
      return '<a href="'+url+'" target="_blank" rel="noopener noreferrer"><span aria-hidden="true">▶</span><b>'+label+'</b><small>'+esc(when)+'</small></a>';
    };
    return link("recap","Nightly recap")+link("top10","Top 10 plays");
  }

  /* ---------- Who is out ---------- */
  const letters=text=>String(text||"").normalize("NFD").replace(/[\u0300-\u036f.'’]/g,"").toLowerCase();
  const noSuffix=name=>name.replace(/\s+(?:jr|sr|ii|iii|iv)$/i,"");
  // Which team an unavailable player is on, when a headline names the player but not the team.
  function teamOfPlayer(text){
    const words=letters(text),hits=(out||[]).map(p=>({p,at:words.indexOf(noSuffix(letters(p.name)))})).filter(x=>x.at>=0).sort((a,b)=>a.at-b.at);
    return hits[0]?.p.team||null;
  }
  // Regular players only: someone who barely plays is not a loss.
  function missing(teamNames,players=out){
    const own=new Set(teamNames),listed=(players||[]).filter(p=>own.has(p.team));
    const regulars=listed.filter(p=>p.games>0&&(p.points>=10||p.minutes>=22)).sort((a,b)=>b.points-a.points||a.name.localeCompare(b.name));
    return {regulars,waiting:listed.filter(p=>!p.games),points:regulars.reduce((n,p)=>n+p.points,0)};
  }
  const outRow=p=>'<li>'+logo(p.team)+'<span><strong>'+esc(p.name)+'</strong><small>'+esc(nick(p.team))+'</small></span><b>'+p.points.toFixed(1)+'<small>points a game</small></b></li>';
  const waitingLine=list=>list.length?'<p class="cv-out-waiting">Yet to play this season: '+list.slice(0,4).map(p=>esc(p.name)+" ("+esc(nick(p.team))+")").join(", ")+(list.length>4?" and "+(list.length-4)+" more":"")+'.</p>':'';
  function ownerOut(teamNames){
    if(!out)return "";
    const m=missing(teamNames),shown=m.regulars.slice(0,6),rest=m.regulars.slice(6);
    return (shown.length?'<ul class="cv-out-list">'+shown.map(outRow).join("")+'</ul>'+(rest.length?'<p class="cv-out-waiting">Also out: '+rest.map(p=>esc(p.name)+" ("+p.points.toFixed(0)+")").join(", ")+'.</p>':''):'<p class="cv-out-none">No regular players are listed as out right now.</p>')+waitingLine(m.waiting);
  }

  /* ---------- ESPN's forecast beside ours ---------- */
  // Wins already earned stay with the owner. ESPN's forecast only fills in the games left.
  function espnTotal(row,teams=league){
    let total=row.w;
    for(const t of row.teams||[]){const wins=teams?.[t.name]?.espnWins;if(!Number.isFinite(wins))return null;total+=Math.max(0,wins-t.w)}
    return total;
  }

  /* ---------- One team against the league ---------- */
  function rankOf(name,key,low=false,teams=league){
    const value=teams?.[name]?.[key];if(!Number.isFinite(value))return null;
    const all=Object.values(teams).map(t=>t[key]).filter(Number.isFinite);
    return {value,rank:1+all.filter(v=>low?v<value:v>value).length,average:all.reduce((a,b)=>a+b,0)/all.length,of:all.length};
  }
  const ordinal=n=>n+(n%100>10&&n%100<14?"th":["th","st","nd","rd"][n%10]||"th");
  function teamTable(name){
    if(!league?.[name])return "";
    const rows=[["Attack","attack",false,"points per 100 possessions"],["Defence","defence",true,"points allowed per 100"],["Shooting","shooting",false,"threes count extra, %"],["Opponents’ shooting","allowed",true,"lower is better, %"],["Pace","pace",false,"possessions a game"],["ESPN’s forecast","espnWins",false,"final wins"]]
      .map(([label,key,low,note])=>({label,note,judged:key!=="pace",r:rankOf(name,key,low)})).filter(x=>x.r);
    if(!rows.length)return "";
    return '<table class="cv-extra-table cv-rank-table"><thead><tr><th scope="col">Against the league</th><th scope="col">Team</th><th scope="col">Average</th><th scope="col">Rank</th></tr></thead><tbody>'+
      rows.map(({label,note,judged,r})=>'<tr><th scope="row">'+label+'<small>'+note+'</small></th><td>'+r.value.toFixed(1)+'</td><td>'+r.average.toFixed(1)+'</td><td class="'+(!judged?'':r.rank<=10?'positive':r.rank>20?'negative':'')+'">'+ordinal(r.rank)+'</td></tr>').join("")+
      '</tbody></table><p class="cv-extra-caption">Counting points per possession is fairer than points per game, because fast teams score and concede more. Pace is not good or bad.</p>';
  }

  // Fill a placeholder once its feed arrives. It stays hidden if there is nothing to show.
  function fill(element,ready,markup){
    if(!element)return;
    const show=()=>{const html=markup();if(html&&element.isConnected){element.innerHTML=html;element.hidden=false}return !!html};
    if(!show())void ready().then(show);
  }
  window.cvLeagueData={loadHighlights,loadLeague,loadLeaders,loadOut,loadChances,homeChance,espnChance,direct,videoFor,watchRow,teamOfPlayer,missing,ownerOut,teamTable,rankOf,fill,
    math:{mixChance,missing,espnTotal,rankOf,usDay},use:data=>{if("videos" in data)videos=data.videos;if("league" in data)league=data.league;if("out" in data)out=data.out;if("chances" in data)for(const [id,home] of Object.entries(data.chances))chances.set(id,home)}};
})();
