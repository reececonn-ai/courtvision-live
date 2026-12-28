
/* Daily availability is presentation-only. Current injury reports are not historical reports. */
(()=>{
  const esc=v=>String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  let latestArgs=null;
  let token=0,injuryCache=null;const summaries=new Map();
  const keyNow=()=>{const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Australia/Sydney",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).reduce((o,p)=>(o[p.type]=p.value,o),{});return parts.year+"-"+parts.month+"-"+parts.day};
  const dateText=date=>{const d=new Date(date);return Number.isFinite(+d)?new Intl.DateTimeFormat("en-AU",{timeZone:"Australia/Sydney",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}).format(d):"Date not supplied"};
  const owner=name=>state.assignments?.[name]?.player||"Unowned";
  const teamName=team=>TEAM_DATA.find(t=>t[0]===team?.displayName||t[1]===team?.abbreviation)?.[0];
  async function get(path){const r=await fetch(path,{signal:AbortSignal.timeout(9000)});if(!r.ok)throw Error("Unavailable");return r.json()}
  async function injuries(){
    if(injuryCache&&Date.now()-injuryCache.at<120000)return injuryCache.promise;
    const promise=get("/api/nba/team-detail?team=nba&kind=injuries");injuryCache={at:Date.now(),promise};
    try{return await promise}catch(e){injuryCache=null;throw e}
  }
  async function summary(id){
    if(!/^\d+$/.test(String(id)))throw Error("Invalid game");
    let item=summaries.get(id);if(item&&Date.now()-item.at<60000)return item.promise;
    item={at:Date.now(),promise:get("/api/nba/summary?event="+encodeURIComponent(id))};summaries.set(id,item);
    if(summaries.size>40)summaries.delete(summaries.keys().next().value);
    try{return await item.promise}catch(e){summaries.delete(id);throw e}
  }
  function startersIn(data,name){
    const entry=(data?.boxscore?.players||[]).find(x=>teamName(x.team)===name);
    const rows=entry?.statistics?.flatMap(group=>group.athletes||[])||[];
    return [...new Map(rows.filter(p=>p.starter===true).map(p=>[p.athlete?.id||p.athlete?.displayName,p])).values()];
  }
  // Lineups come out just before tip-off. Until then the last five that started is the honest guide.
  async function lastFive(name,before,load){
    const last=(window.cvCompetition?.recentGames?.()||[]).filter(x=>x.status==="FINAL"&&(x.home===name||x.away===name)&&/^\d+$/.test(String(x.id))&&new Date(x.date)<new Date(before)).sort((a,b)=>new Date(b.date)-new Date(a.date))[0];
    if(!last)return null;
    try{const five=startersIn(await load(last),name);return five.length===5?{five,last}:null}catch(e){return null}
  }
  function expected(name,found,injured){
    if(!found)return '<p class="availability-note">Not announced yet.</p>';
    const against=found.last.home===name?found.last.away:found.last.home,when=new Date(found.last.date).toLocaleDateString("en-AU",{timeZone:"Australia/Sydney",day:"numeric",month:"short"});
    const status=p=>(injured||[]).find(x=>(x.athlete?.id&&String(x.athlete.id)===String(p.athlete?.id))||(x.athlete?.displayName||x.player)===p.athlete?.displayName)?.status;
    return '<p class="availability-note">Not announced yet. Started last game, '+esc(when)+' v '+esc(against)+':</p><ul>'+found.five.map(p=>'<li>'+esc(p.athlete?.displayName||"Player")+(status(p)?' <strong class="availability-status">'+esc(status(p))+'</strong>':'')+'</li>').join("")+'</ul>';
  }
  function lineupTeam(data,name,status,historical,found,injured){
    const starters=startersIn(data,name);
    const confirmed=["IN","FINAL"].includes(status)&&starters.length===5;
    return '<section><h4>'+esc(name)+' <small>· '+esc(owner(name))+'</small></h4>'+
      (confirmed?'<p class="availability-confirmed">'+(status==="FINAL"?'Starting five · final box score':'Confirmed starters · game box score')+'</p><ul>'+starters.map(p=>'<li>'+esc(p.athlete?.displayName||"Player")+'</li>').join("")+'</ul>':
        historical?'<p>Historical starting five unavailable.</p>':expected(name,found,injured))+'</section>';
  }

  function injuryTeam(data,name){
    const entry=(Array.isArray(data?.injuries)?data.injuries:[]).find(x=>teamName(x.team||x)===name);
    return entry?entry.injuries||[]:null;
  }
  function injuryList(name,list){
    const reason=x=>x.shortComment||x.longComment||[x.details?.side,x.details?.type,x.details?.detail].filter(v=>v&&v!=='Not Specified').join(' · ');
    return '<section><h4>'+esc(name)+'</h4>'+(list?.length?list.map(x=>'<article class="game-availability-player"><strong>'+esc(x.athlete?.displayName||x.player||"Player")+'</strong> <span class="availability-status">'+esc(x.status||"Status not supplied")+'</span><p>'+esc(reason(x))+'</p>'+(x.date?'<small>Reported '+esc(dateText(x.date))+'</small>':'')+'</article>').join(""):'<p class="availability-note">'+(list===null?'No report returned for this team.':'No injuries listed. This does not confirm everyone is available.')+'</p>')+'</section>';
  }
  async function renderAbsences(panel,g,data){
    if(!panel)return;
    panel.innerHTML='<h4>Who’s out / availability</h4><p class="availability-note">Checking this matchup’s report…</p>';
    const gameSpecific=[g.away,g.home].some(name=>injuryTeam(data,name)!==null);
    const historical=new Date(g.date).toLocaleDateString('en-CA',{timeZone:'Australia/Sydney'})!==new Date().toLocaleDateString('en-CA',{timeZone:'Australia/Sydney'});
    let current=null;
    if(!gameSpecific&&!historical&&g.status!=='FINAL')try{current=await injuries()}catch(e){}
    if(!panel.isConnected)return;
    const source=gameSpecific?data:current;
    let html='<h4>Who’s out / availability</h4><p class="availability-note">'+(gameSpecific?'ESPN report attached to this game':current?'Latest ESPN report · not a confirmed in-game update':'No game-specific injury report available')+' · checked '+esc(dateText(Date.now()))+'</p>';
    html+='<div class="game-availability-columns">'+[g.away,g.home].map(name=>injuryList(name,injuryTeam(source,name))).join('')+'</div>';
    const benches=[g.away,g.home].map(name=>{
      const group=(data?.boxscore?.players||[]).find(t=>teamName(t.team)===name);
      const players=[...new Map((group?.statistics||[]).flatMap(s=>s.athletes||[]).filter(p=>p.didNotPlay).map(p=>[p.athlete?.id||p.athlete?.displayName,p])).values()];
      return players.length?'<section><h5>'+esc(name)+'</h5>'+players.map(p=>'<p><strong>'+esc(p.athlete?.displayName||'Player')+'</strong><small>'+esc(p.reason||'Reason not supplied')+'</small></p>').join('')+'</section>':'';
    }).join('');
    if(benches)html+='<details class="game-dnp"><summary>'+(g.status==='FINAL'?'Did not play':'Yet to play / DNP listings')+'</summary><p class="availability-note">A DNP or coach’s-decision listing does not mean a player is injured or ruled out.</p><div class="game-availability-columns">'+benches+'</div></details>';
    html+='<p class="availability-note">No assumption is made about a player’s availability when a report is missing. New in-game injuries may take time to appear.</p>';
    panel.innerHTML=html;
  }
  async function renderGame(panel,g,summaryProvider){
    // Guard here too: older callers must never put pregame content above a live box score.
    if(["IN","FINAL"].includes(g.status)){panel.innerHTML="";panel.hidden=true;return}
    panel.hidden=false;
    if(g.sample||String(g.id).startsWith("demo-")){panel.innerHTML="";return}
    const today=keyNow(),key=(()=>{const p=new Intl.DateTimeFormat("en-CA",{timeZone:"Australia/Sydney",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(g.date)).reduce((o,p)=>(o[p.type]=p.value,o),{});return p.year+"-"+p.month+"-"+p.day})();
    const historical=key<today,days=Math.round((Date.parse(key+"T12:00:00Z")-Date.parse(today+"T12:00:00Z"))/86400000);
    if(["POSTPONED","CANCELLED"].includes(g.status)){panel.innerHTML='<p class="availability-note">'+esc(g.status)+' · no confirmed lineup for this scheduled game.</p>';return}
    panel.innerHTML='<p class="availability-note">Loading starting fives and availability…</p>';
    const load=x=>summaryProvider?summaryProvider(x):summary(x.id),past=name=>historical?null:lastFive(name,g.date,load);
    const results=await Promise.allSettled([load(g),days>=0&&days<=1?injuries():Promise.resolve(null),past(g.away),past(g.home)]);
    if(!panel.isConnected)return;
    const data=results[0].status==="fulfilled"?results[0].value:null,current=results[1].status==="fulfilled"?results[1].value:null;
    const gameSpecific=[g.away,g.home].some(name=>injuryTeam(data,name)!==null);
    const source=gameSpecific?data:current,five=(name,i)=>lineupTeam(data,name,g.status,historical||g.status==="FINAL",results[i].value,injuryTeam(source,name));
    let html='<h4 class="game-lineup-heading">Starting lineups</h4><div class="availability-lineup">'+five(g.away,2)+five(g.home,3)+'</div><h4 class="game-lineup-heading">Who’s out / availability</h4>';
    if(source&&Array.isArray(source.injuries)){
      html+='<p class="availability-note">'+(gameSpecific?'ESPN game injury report':'Latest ESPN injury report · '+(days===0?'today’s slate':'current statuses, not confirmed for tomorrow'))+' · checked '+esc(dateText(Date.now()))+'</p><div class="game-availability-columns">'+[g.away,g.home].map(name=>injuryList(name,injuryTeam(source,name))).join("")+'</div>';
    }else html+='<p class="availability-note">'+(historical?'Historical injury reports unavailable.':days>1?'Game-day injury reports are not published this far ahead.':'Injury report temporarily unavailable. No availability assumptions made.')+'</p>';
    panel.innerHTML=html;
  }
  window.cvAvailability={renderGame,renderAbsences,invalidate:()=>{injuryCache=null}};
})();
