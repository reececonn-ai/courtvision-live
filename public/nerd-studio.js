
/* Stats for Nerds: owner comparisons, title history and team performance. */
(()=>{
  const esc=v=>String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const palette=["#63c8ff","#f2bb63","#b49bff","#77d8b6","#f18ba3","#c9d878"];
  let latest=null,classic=false;
  const colour=(name,rows)=>palette[Math.max(0,[...rows].map(r=>r.name).sort().indexOf(name))%palette.length];
  // Each owned team's last 10 games added together, plus season scoring margin.
  function formFor(r){
    const teams=r?.teams||[],ten=teams.filter(t=>t.last10),scored=teams.filter(t=>Number.isFinite(t.margin)&&t.w+t.l>0);
    const w=ten.reduce((n,t)=>n+t.last10.w,0),l=ten.reduce((n,t)=>n+t.last10.l,0),games=scored.reduce((n,t)=>n+t.w+t.l,0);
    return {w,l,n:w+l,margin:games?scored.reduce((n,t)=>n+t.margin*(t.w+t.l),0)/games:null};
  }
  function currentRace(rows){
    const max=Math.max(1,...rows.map(r=>r.probability));
    return '<div class="ns-current">'+[...rows].sort((a,b)=>b.probability-a.probability).map(r=>'<div class="ns-owner-bar"><strong>'+esc(r.name)+'</strong><div><i style="width:'+r.probability/max*100+'%;background:'+colour(r.name,rows)+'"></i></div><b>'+r.probability.toFixed(1)+'%</b></div>').join("")+'</div>';
  }
  function historyChart(rows,demo,width){
    const snapshots=(state.competitionSnapshots||[]).filter(s=>!!s.demo===!!demo&&Array.isArray(s.rows)&&s.rows.length&&s.key&&(!rows.some(r=>r.w+r.l>0)||s.key>="2026-10-21")).sort((a,b)=>String(a.key).localeCompare(String(b.key))).slice(-45);
    if(snapshots.length<2)return '<p class="ns-note">The title-chance trend will appear after two saved Sydney days. Your current chances are shown in the comparison above.</p>';
    const w=Math.max(320,width),left=44,right=w-18,top=28,bottom=235;
    const x=i=>left+i/(snapshots.length-1)*(right-left),y=p=>bottom-p/100*(bottom-top);
    let svg='<svg viewBox="0 0 '+w+' 280" role="img" aria-label="Projected title chances across '+snapshots.length+' saved Sydney days"><text x="'+left+'" y="16">Title chance (%)</text>';
    for(const p of [0,25,50,75,100])svg+='<line class="ns-gridline" x1="'+left+'" y1="'+y(p)+'" x2="'+right+'" y2="'+y(p)+'"/><text x="'+(left-9)+'" y="'+(y(p)+4)+'" text-anchor="end">'+p+'</text>';
    for(const r of rows){
      let segments=[],segment=[];
      snapshots.forEach((snap,i)=>{const point=snap.rows.find(p=>p.name===r.name);if(point&&Number.isFinite(point.probability))segment.push(x(i)+","+y(point.probability));else if(segment.length){segments.push(segment);segment=[]}});
      if(segment.length)segments.push(segment);
      for(const points of segments)svg+='<polyline fill="none" stroke="'+colour(r.name,rows)+'" stroke-width="2.5" points="'+points.join(" ")+'"><title>'+esc(r.name)+'</title></polyline>';
    }
    const ticks=[...new Set([0,Math.round((snapshots.length-1)/2),snapshots.length-1])];
    for(const i of ticks)svg+='<text x="'+x(i)+'" y="260" text-anchor="'+(i===0?'start':i===snapshots.length-1?'end':'middle')+'">'+esc(snapshots[i].key.slice(5))+'</text>';
    return '<div class="ns-legend">'+rows.map(r=>'<span><i style="background:'+colour(r.name,rows)+'"></i>'+esc(r.name)+'</span>').join("")+'</div>'+svg+'</svg><p class="ns-note">Sydney day (MM-DD) · simulated title chances, not betting odds. Missing owner observations are left as gaps.</p>';
  }

  const plus=n=>{const value=Math.abs(n)<.05?0:n;return (value>0?"+":"")+value.toFixed(1)};
  function teamNumbers(rows,recent){
    const finals=[...recent].filter(g=>g.status==="FINAL"&&(g.homeWinner||g.awayWinner)).sort((a,b)=>new Date(b.date)-new Date(a.date));
    return rows.flatMap(r=>r.teams.map(t=>{
      const seen=new Set(),games=finals.filter(g=>{
        if(g.home!==t.name&&g.away!==t.name)return false;
        const key=g.id||[g.date,g.home,g.away].join("|");if(seen.has(key))return false;seen.add(key);return true;
      }).map(g=>{const h=g.home===t.name;return {won:!!g[h?"homeWinner":"awayWinner"],pf:Number(g[h?"homeScore":"awayScore"]),pa:Number(g[h?"awayScore":"homeScore"])}});
      const scored=games.filter(g=>Number.isFinite(g.pf)&&Number.isFinite(g.pa)),last=games.slice(0,5),played=t.w+t.l;
      const season=Number.isFinite(t.margin)&&played>0,avg=f=>scored.length?scored.reduce((n,g)=>n+f(g),0)/scored.length:null;
      // Season figures come from the standings. The loaded days of games are only a fallback.
      return {...t,owner:r.name,played,delta:played&&Number.isFinite(t.line)?t.w-played*t.line/82:null,form:t.last10?t.last10.w:last.filter(g=>g.won).length,formN:t.last10?t.last10.w+t.last10.l:last.length,n:games.length,scoredN:season?played:scored.length,pf:season?t.pf:avg(g=>g.pf),pa:season?t.pa:avg(g=>g.pa),margin:season?t.margin:avg(g=>g.pf-g.pa),close:scored.filter(g=>Math.abs(g.pf-g.pa)<=5),blowouts:scored.filter(g=>g.pf-g.pa>=15).length};
    }));
  }


  // Draft value, read-only; no extra API calls.
  let valueMode="price";
  // Trades swap prices between roster slots. Walk them back so each team keeps
  // the price and owner it had on draft night.
  function draftBoard(assignments,events){
    const board={};
    for(const [name,a] of Object.entries(assignments||{}))board[name]={owner:a?.player,price:a?.barrel?0:Number(a?.amount),barrel:!!a?.barrel};
    for(const e of [...(events||[])].reverse()){
      const one=board[e.offeredTeam],two=board[e.requestedTeam];
      if(one&&two){board[e.offeredTeam]=two;board[e.requestedTeam]=one;}
    }
    return board;
  }
  // What each price bought in this league: a straight line through all the
  // draft prices and the preseason win tips.
  function priceLine(points){
    const n=points.length;if(n<8)return null;
    const mx=points.reduce((s,p)=>s+p.price,0)/n,my=points.reduce((s,p)=>s+p.line,0)/n;
    const spread=points.reduce((s,p)=>s+(p.price-mx)**2,0);if(!spread)return null;
    const perDollar=points.reduce((s,p)=>s+(p.price-mx)*(p.line-my),0)/spread;
    return {base:my-perDollar*mx,perDollar};
  }
  function draftValue(rows){
    const board=draftBoard(state.assignments,state.tradeLedger?.events),teams=[];
    for(const r of rows)for(const t of r.teams||[]){
      const d=board[t.name];if(!d||!Number.isFinite(d.price))continue;
      teams.push({name:t.name,owner:d.owner||r.name,cost:d.price,barrel:d.barrel,actual:Number(t.w),projected:Number(t.liveExpected??t.expected),line:t.line});
    }
    const fit=priceLine(teams.filter(t=>Number.isFinite(t.line)).map(t=>({price:t.cost,line:t.line})));
    for(const t of teams){t.par=fit?fit.base+fit.perDollar*t.cost:null;t.over=fit&&Number.isFinite(t.projected)?t.projected-t.par:null;}
    return teams;
  }
  function pricedOrder(rows){return draftValue(rows).filter(t=>t.over!==null).sort((a,b)=>b.over-a.over||a.name.localeCompare(b.name))}
  function paidTeamValue(rows,mode){
    return draftValue(rows).filter(t=>t.cost>0&&!t.barrel).map(t=>{
      const wins=mode==="current"?t.actual:t.projected;
      return {...t,score:wins/t.cost,perWin:t.cost/wins};
    }).filter(t=>Number.isFinite(t.score)&&t.score>0).sort((a,b)=>b.score-a.score||a.cost-b.cost||a.name.localeCompare(b.name));
  }

  function bestValueLab(rows){
    const byPrice=pricedOrder(rows);
    if(valueMode==="price"&&!byPrice.length)valueMode="projected";
    const priced=valueMode==="price",ranked=priced?byPrice:paidTeamValue(rows,valueMode);
    const tab=(mode,label)=>'<button type="button" data-value-mode="'+mode+'" aria-pressed="'+(valueMode===mode)+'">'+label+'</button>';
    const buttons='<div class="ns-bargain-controls" role="group" aria-label="Value metric">'+(byPrice.length?tab("price","Wins vs price"):'')+tab("projected","Projected per $")+tab("current","So far per $")+'</div>';
    const card=(v,i)=>{
      const team=typeof teamByName==="function"?teamByName(v.name):null;
      const img=team?'<img src="'+esc(logoUrl(team[1]))+'" loading="lazy" alt="">':'<span></span>';
      const cost=v.barrel?'Barrel pick':'$'+v.cost;
      const count=priced?'on track for '+v.projected.toFixed(0)+' wins':valueMode==="current"?v.actual+" wins so far":v.projected.toFixed(1)+" projected wins";
      const metric=priced?'<strong class="'+(v.over>=0?'positive':'negative')+'">'+plus(v.over)+' <span>wins</span></strong><small>'+v.par.toFixed(0)+' expected at '+(v.barrel?'$0':cost)+'</small>':
        '<strong>'+v.score.toFixed(2)+' <span>W/$</span></strong><small>$'+v.perWin.toFixed(2)+' per win</small>';
      return '<article class="ns-bargain-row"><span class="ns-bargain-rank">'+(i+1)+'</span>'+img+
        '<div class="ns-bargain-name"><strong>'+esc(v.name)+'</strong><small>'+esc(v.owner)+' · '+cost+' · '+count+'</small></div>'+
        '<div class="ns-bargain-metric">'+metric+'</div></article>';
    };
    const totals=new Map();
    if(priced)for(const v of ranked){const x=totals.get(v.owner)||{over:0,cost:0};x.over+=v.over;x.cost+=v.cost;totals.set(v.owner,x);}
    const scores=priced?'<h4 class="ns-draft-head">Who drafted best?<small>Wins above or below what the money should have bought</small></h4><div class="ns-draft-scores">'+[...totals].sort((a,b)=>b[1].over-a[1].over).map(([name,x])=>'<div><small>'+esc(name)+'</small><strong class="'+(x.over>=0?'positive':'negative')+'">'+plus(x.over)+'</strong><span>$'+x.cost+' spent</span></div>').join("")+'</div><h4 class="ns-draft-head">Every pick, best to worst</h4>':'';
    const shown=priced?5:10;
    const main=ranked.length?'<div class="ns-bargain-list">'+ranked.slice(0,shown).map(card).join("")+'</div>':'<p class="ns-note">No paid teams with '+(valueMode==="current"?'wins':'projected wins')+' yet.</p>';
    const more=ranked.length>shown?'<details class="ns-bargain-more"><summary>View all '+ranked.length+' teams</summary><div class="ns-bargain-list">'+ranked.slice(shown).map((v,i)=>card(v,i+shown)).join("")+'</div></details>':'';
    const note='<p class="ns-note">'+(priced?'Compares each team’s projected wins with what teams at that price were tipped to win on draft night. Plus means a bargain. Prices are the original draft prices, even after a trade.':
      'Wins divided by draft price. Cheap teams nearly always top this list, even bad ones, so use “Wins vs price” to judge a pick. Barrel and $0 picks cannot be ranked here.')+'</p>';
    return buttons+scores+main+more+note;
  }
  function bindValueTabs(root,rows){
    if(!root)return;
    root.querySelectorAll('[data-value-mode]').forEach(button=>button.addEventListener('click',()=>{
      const mode=button.dataset.valueMode;
      if(!["price","current","projected"].includes(mode)||mode===valueMode)return;
      valueMode=mode;root.innerHTML=bestValueLab(rows);bindValueTabs(root,rows);
      root.querySelector('[data-value-mode="'+mode+'"]')?.focus({preventScroll:true});
    }));
  }

  function performanceLab(rows,recent){
    const teams=teamNumbers(rows,recent).filter(t=>t.delta!==null);
    const better=teams.filter(t=>t.delta>=.05).sort((a,b)=>b.delta-a.delta||a.name.localeCompare(b.name)).slice(0,3);
    const worse=teams.filter(t=>t.delta<=-.05).sort((a,b)=>a.delta-b.delta||a.name.localeCompare(b.name)).slice(0,3);
    const picked=[...better,...worse],max=Math.max(1,...picked.map(t=>Math.abs(t.delta)));
    if(!picked.length)return '<p class="ns-note">No teams meaningfully ahead or behind expectation yet. The graph appears as results arrive.</p>';
    return '<div class="ns-performance-graph"><div class="ns-performance-axis"><span>← Below expectation</span><span>Above expectation →</span></div><ul>'+picked.map(t=>'<li><div class="ns-performance-name"><img src="'+logoUrl(teamByName(t.name)?.[1]||"")+'" alt=""><span>'+esc(t.name)+'<small>'+t.played+' games · '+esc(t.owner)+'</small></span></div><div class="ns-performance-track" aria-hidden="true"><i style="left:'+(t.delta<0?50-Math.abs(t.delta)/max*50:50)+'%;width:'+Math.abs(t.delta)/max*50+'%;background:'+(t.delta>0?'#77d8b6':'#f18ba3')+'"></i></div><b>'+plus(t.delta)+'<small>wins</small></b></li>').join("")+'</ul></div><p class="ns-note">Top three above and below preseason win pace. Gap = actual wins − (preseason win line × games played ÷ 82). Full team numbers are below.</p>';
  }
  let squadOwner="",rivalOwner="";
  const preferenceKey="cv-nerd-owner:"+(new URLSearchParams(location.search).get('room')||'default');
  try{squadOwner=localStorage.getItem(preferenceKey)||''}catch(e){}
  function rememberOwner(name){squadOwner=name;try{localStorage.setItem(preferenceKey,name)}catch(e){}}
  const projectedOrder=rows=>[...rows].sort((a,b)=>b.projected-a.projected||a.name.localeCompare(b.name));

  function faceToFace(mine,other,recent){
    const own=new Set(mine.teams.map(t=>t.name)),opp=new Set(other.teams.map(t=>t.name));
    const seen=new Set(),direct=[];
    for(const g of [...recent].sort((a,b)=>b.date-a.date)){
      if(g.status!=="FINAL"||!((own.has(g.home)&&opp.has(g.away))||(own.has(g.away)&&opp.has(g.home))))continue;
      if(!g.homeWinner&&!g.awayWinner)continue;
      const key=g.id||[g.date,g.home,g.away].join("|");if(seen.has(key))continue;seen.add(key);
      const home=own.has(g.home),won=home?g.homeWinner:g.awayWinner;
      direct.push({g,won,margin:(home?g.homeScore:g.awayScore)-(home?g.awayScore:g.homeScore)});
    }
    const wins=direct.filter(x=>x.won).length,margin=direct.reduce((n,x)=>n+(Number.isFinite(x.margin)?x.margin:0),0);
    const form=r=>{const f=formFor(r);return f.n?f.w+"–"+f.l+" in teams’ last 10":"No recent results";};
    const teamTable=r=>'<article class="ns-duel-squad"><h5>'+esc(r.name)+'</h5>'+[...r.teams].sort((a,b)=>b.expected-a.expected).map(t=>'<div class="ns-duel-team" style="'+teamStyle(t.name)+'">'+teamMark(t.name)+'<span><strong>'+esc(shortTeam(t.name))+'</strong><small>'+t.w+'–'+t.l+' NBA</small></span><b>'+(Number.isFinite(t.expected)?t.expected.toFixed(1):'—')+'<small>season forecast</small></b></div>').join('')+'</article>';
    const top=r=>[...r.teams].map(t=>t.expected).filter(Number.isFinite).sort((a,b)=>b-a).slice(0,2).reduce((a,b)=>a+b,0);
    const gap=mine.projected-other.projected;
    return '<div class="ns-face"><h4>'+esc(mine.name)+' <span>vs</span> '+esc(other.name)+'</h4><p class="ns-duel-verdict">'+(Math.abs(gap)<.05?'Your forecasts are level.':esc(gap>0?mine.name:other.name)+' has a '+Math.abs(gap).toFixed(1)+' projected-win edge.')+'</p><div class="ns-duel-metrics">'+
      [['Projected wins',mine.projected.toFixed(1),other.projected.toFixed(1)],['Actual record',mine.w+'–'+mine.l,other.w+'–'+other.l],['Title chance',mine.probability.toFixed(1)+'%',other.probability.toFixed(1)+'%'],['Recent form',form(mine),form(other)],['Top two · team forecasts',top(mine).toFixed(1),top(other).toFixed(1)]].map(c=>'<div class="ns-duel-metric"><small>'+c[0]+'</small><span><b><em>'+esc(mine.name)+'</em>'+c[1]+'</b><b><em>'+esc(other.name)+'</em>'+c[2]+'</b></span></div>').join("")+'</div>'+
      '<h5>When your teams meet</h5>'+
      '<p>'+(direct.length?'Your direct record: <strong>'+wins+'–'+(direct.length-wins)+'</strong> · combined scoring margin '+(margin>0?'+':'')+margin+' points across '+direct.length+' games.':'No completed meetings in the loaded results window.')+'</p>'+
      (direct.length?'<ul class="ns-face-results">'+direct.slice(0,5).map(({g,won})=>'<li><span>'+esc(new Date(g.date).toLocaleDateString("en-AU",{day:"numeric",month:"short",timeZone:"Australia/Sydney"}))+' · '+esc(g.away)+' '+g.awayScore+' – '+g.homeScore+' '+esc(g.home)+'</span><b>'+ (won?'Your win':'Your loss')+'</b></li>').join("")+'</ul>':'')+
      '<p class="ns-note">Recent form and direct meetings use current squads within the loaded results window. Team forecasts cover full NBA seasons; owner forecasts retain banked wins after trades.</p><h5>The teams behind the numbers</h5><div class="ns-face-teams">'+teamTable(mine)+teamTable(other)+'</div></div>';
  }

  function squadComparison(rows){
    if(!rows.length)return '<p class="ns-note">Comparisons appear once owners have teams.</p>';
    if(!rows.some(r=>r.name===squadOwner))squadOwner="";
    const buttons='<div class="ns-compare-names" aria-label="Choose your owner">'+rows.map((r,i)=>'<button type="button" data-owner-index="'+i+'" aria-pressed="'+(r.name===squadOwner)+'" style="--owner:'+colour(r.name,rows)+'">'+esc(r.name)+'</button>').join("")+'</div>';
    const mine=rows.find(r=>r.name===squadOwner);
    if(!mine)return buttons+'<p class="ns-note">Tap your name to see everyone compared with you.</p>';
    const ranked=projectedOrder(rows),rank=1+rows.filter(r=>r.projected>mine.projected+.000001).length,pct=r=>r.w+r.l?(r.w/(r.w+r.l)*100).toFixed(1)+'%':'—',maxGap=Math.max(1,...rows.map(r=>Math.abs(r.projected-mine.projected)));
    return buttons+'<div class="ns-compare-result" aria-live="polite"><div class="ns-me-strip" style="--owner:'+colour(mine.name,rows)+'"><div><small>YOUR BASELINE</small><strong>'+esc(mine.name)+'</strong></div><div><b>'+pct(mine)+'</b><small>winning %</small></div><div><b>'+mine.w+'–'+mine.l+'</b><small>actual record</small></div><div><b>'+mine.projected.toFixed(1)+'</b><small>projected wins · #'+rank+'</small></div></div><div class="ns-rivals-head"><h4>You vs everyone</h4><span>Tap a rival for the full matchup</span></div><div class="ns-rival-list">'+
      ranked.filter(r=>r.name!==mine.name).map(r=>{const gap=r.projected-mine.projected,label=Math.abs(gap)<.05?'Level with you':Math.abs(gap).toFixed(1)+' projected wins '+(gap>0?'ahead of you':'behind you'),idx=rows.indexOf(r),open=rivalOwner===r.name,tone=Math.abs(gap)<.05?'even':gap>0?'negative':'positive',width=Math.abs(gap)/maxGap*50;return '<article class="ns-rival-card '+tone+'" style="--owner:'+colour(r.name,rows)+'"><button class="ns-rival-row" type="button" data-rival-index="'+idx+'" aria-expanded="'+open+'" aria-controls="nsRival'+idx+'"><span class="ns-rival-identity"><strong>'+esc(r.name)+'</strong><span class="ns-rival-logos">'+r.teams.map(t=>teamMark(t.name)).join('')+'</span></span><span class="ns-rival-record"><b>'+pct(r)+'</b><small>'+r.w+'–'+r.l+' actual</small></span><span class="ns-rival-gap"><strong>'+label+'</strong><span class="ns-gap-track" aria-hidden="true"><i style="left:'+(gap>0?50:50-width)+'%;width:'+width+'%"></i></span><small>'+r.projected.toFixed(1)+' projected total</small></span><span class="ns-rival-expand" aria-hidden="true">'+(open?'−':'+')+'</span></button><div id="nsRival'+idx+'"'+(open?'':' hidden')+'>'+ (open?faceToFace(mine,r,latest?.recent||[]):'')+'</div></article>'}).join('')+
      '</div>'+(rows.length===1?'<p class="ns-note">Other owners appear once available.</p>':'')+'<p class="ns-note">Green: your forecast leads. Pink: the rival leads. Bar lengths show the relative forecast gap; the centre means level.</p><div class="ns-integrated-corner"><h4>Your teams &amp; the chase</h4><div id="nsPersonal">'+personalLab(rows,latest?.games||[],latest?.recent||[])+'</div></div></div>';
  }
  function bindSquad(root,rows){
    root.querySelectorAll("[data-owner-index]").forEach(button=>button.addEventListener("click",()=>{
      const index=Number(button.dataset.ownerIndex);
      if(!rows[index])return;
      rememberOwner(rows[index].name);rivalOwner="";
      root.querySelector("#nsSquadContent").innerHTML=squadComparison(rows);
      bindSquad(root,rows);
      const value=root.querySelector("#nsValueContent");if(value)value.innerHTML=performanceLab(rows,latest?.recent||[]);
      const personal=root.querySelector('#nsPersonal');if(personal)personal.innerHTML=personalLab(rows,latest?.games||[],latest?.recent||[]);
      root.querySelector('[data-owner-index="'+index+'"]')?.focus({preventScroll:true});
    }));

    root.querySelectorAll("[data-rival-index]").forEach(button=>button.addEventListener("click",()=>{
      const index=Number(button.dataset.rivalIndex),r=rows[index];if(!r||r.name===squadOwner)return;
      rivalOwner=rivalOwner===r.name?"":r.name;
      root.querySelector("#nsSquadContent").innerHTML=squadComparison(rows);
      bindSquad(root,rows);
      root.querySelector('[data-rival-index="'+index+'"]')?.focus({preventScroll:true});
    }));
  }


  const deepSort={};
  function deepData(rows,recent){
    return teamNumbers(rows,recent).map(t=>{
      const seen=new Set();
      const games=[...recent].filter(g=>g.status==="FINAL"&&(g.homeWinner||g.awayWinner)&&(g.home===t.name||g.away===t.name)).sort((a,b)=>new Date(b.date)-new Date(a.date)).filter(g=>{const k=g.id||[g.date,g.home,g.away].join("|");if(seen.has(k))return false;seen.add(k);return true}).map(g=>{const h=g.home===t.name,pf=Number(g[h?"homeScore":"awayScore"]),pa=Number(g[h?"awayScore":"homeScore"]);return {home:h,won:!!g[h?"homeWinner":"awayWinner"],margin:Number.isFinite(pf)&&Number.isFinite(pa)?pf-pa:null}});
      const record=gs=>gs.length?gs.filter(g=>g.won).length+"–"+gs.filter(g=>!g.won).length:"—",margins=games.map(g=>g.margin).filter(Number.isFinite),avg=t.margin;
      let streak=0;for(const g of games){if(g.won!==games[0].won)break;streak++}
      return {...t,winPct:t.played?t.w/t.played*100:null,pace:t.played?t.w/t.played*82:null,remaining:Math.max(0,82-t.played),expectedNow:Number.isFinite(t.line)?t.played*t.line/82:null,
        recentRecord:record(games),last5:record(games.slice(0,5)),last10:record(games.slice(0,10)),homeRecord:record(games.filter(g=>g.home)),awayRecord:record(games.filter(g=>!g.home)),streak:games.length?(games[0].won?"W":"L")+streak:"—",
        closeRecord:record(games.filter(g=>g.margin!==null&&Math.abs(g.margin)<=5)),bigRecord:record(games.filter(g=>g.margin!==null&&Math.abs(g.margin)>=15)),best:margins.length?Math.max(...margins):null,worst:margins.length?Math.min(...margins):null,spread:margins.length?Math.sqrt(margins.reduce((n,m)=>n+(m-avg)**2,0)/margins.length):null};
    });
  }
  function deepTable(id,title,note,columns,data){
    const sort=deepSort[id]||{key:columns[0][0],dir:1};
    const ordered=[...data].sort((a,b)=>{const av=a[sort.key],bv=b[sort.key];if(av===null||av===undefined)return bv==null?0:1;if(bv==null)return -1;return sort.dir*(typeof av==="number"?av-bv:String(av).localeCompare(String(bv)))});
    return '<article class="ns-deep-group" id="'+id+'"><h4>'+title+'</h4><p class="ns-note">'+note+'</p><div class="ns-table-scroll" tabindex="0" role="region" aria-label="'+title+'"><table class="ns-table"><thead><tr>'+columns.map(([key,label])=>'<th scope="col"'+(key===sort.key?' aria-sort="'+(sort.dir===1?'ascending':'descending')+'"':'')+'><button type="button" data-deep-table="'+id+'" data-deep-key="'+key+'">'+label+(key===sort.key?(sort.dir===1?' ↑':' ↓'):' ↕')+'</button></th>').join("")+'</tr></thead><tbody>'+ordered.map(t=>'<tr>'+columns.map(([key,label],i)=>{let v=t[key];if(v===null||v===undefined)v="—";else if(typeof v==="number")v=Number.isInteger(v)?String(v):v.toFixed(1);return '<'+(i===0?'th scope="row"':'td')+'>'+esc(v)+'</'+(i===0?'th':'td')+'>'}).join("")+'</tr>').join("")+'</tbody></table></div></article>';
  }
  function teamMark(name){
    const meta=typeof teamByName==="function"?teamByName(name):null;
    return '<img src="'+logoUrl(meta?.[1]||"")+'" alt="" loading="lazy">';
  }
  function shortTeam(name){
    const meta=typeof teamByName==="function"?teamByName(name):null;
    return meta?.[1]||name;
  }
  function teamStyle(name){
    const meta=typeof teamByName==="function"?teamByName(name):null;
    return "--team1:"+(meta?.[2]||"#63c8ff")+";--team2:"+(meta?.[3]||"#a9e3ff")+";";
  }
  const nick=name=>/Trail Blazers$/.test(name)?"Trail Blazers":String(name).split(" ").pop();
  const net=n=>n>0?"+"+n:n<0?"−"+Math.abs(n):"0";
  // One yardstick for both ends: wins minus losses earned for this owner. The top
  // must be positive and the bottom negative, so a team can never be both.
  function squadBalance(r){
    const teams=(r.teams||[]).map(t=>{const w=t.ownerW??t.w,l=t.ownerL??t.l;return {...t,w,l,nbaW:t.w,nbaL:t.l,net:w-l}})
      .sort((a,b)=>b.net-a.net||b.w-a.w||a.name.localeCompare(b.name));
    const top=teams.length?teams[0].net:0,bottom=teams.length?teams[teams.length-1].net:0;
    return {teams,total:r.w-r.l,banked:{w:r.bankedW||0,l:r.bankedL||0,net:(r.bankedW||0)-(r.bankedL||0)},
      carrying:top>0?teams.filter(t=>t.net===top):[],holding:bottom<0?teams.filter(t=>t.net===bottom):[]};
  }
  function squadStory(r,numbers){
    const b=squadBalance({...r,teams:numbers});
    if(!(r.w+r.l))return '<article class="ns-portfolio-story"><header><strong>'+esc(r.name)+'</strong></header><p class="ns-squad-words">Fills in once this squad has played.</p></article>';
    const max=Math.max(1,...b.teams.map(t=>Math.abs(t.net)),Math.abs(b.banked.net));
    const bar=n=>'<div class="ns-balance-track" aria-hidden="true"><i class="'+(n<0?'down':'up')+'" style="left:'+(n<0?50-Math.abs(n)/max*50:50)+'%;width:'+Math.abs(n)/max*50+'%"></i></div>';
    const lines=b.teams.map(t=>{
      const tag=b.carrying.includes(t)?'<em class="positive">CARRYING</em>':b.holding.includes(t)?'<em class="negative">HOLDING BACK</em>':'';
      return '<li>'+teamMark(t.name)+'<span><strong>'+esc(shortTeam(t.name))+'</strong><small>'+t.w+'–'+t.l+'</small></span><div>'+tag+bar(t.net)+'</div><b class="'+(t.net>0?'positive':t.net<0?'negative':'')+'">'+net(t.net)+'</b></li>';
    }).join("")+(b.banked.w+b.banked.l?'<li><span class="ns-balance-bank">↺</span><span><strong>Traded</strong><small>'+b.banked.w+'–'+b.banked.l+'</small></span>'+bar(b.banked.net)+'<b>'+net(b.banked.net)+'</b></li>':'');
    // The labels say it all unless one end of the scale is empty.
    const words=(b.carrying.length?'':'Nobody is carrying this squad: no team has a winning record. ')+(b.holding.length?'':'Nobody is holding this squad back: no team has a losing record.');
    // A team that only just arrived by trade is not this owner's surprise or letdown.
    const judged=b.teams.filter(t=>t.w+t.l>=Math.min(10,t.nbaW+t.nbaL)&&Number.isFinite(t.delta)&&Number.isFinite(t.line)),best=[...judged].sort((x,y)=>y.delta-x.delta)[0],worst=[...judged].sort((x,y)=>x.delta-y.delta)[0];
    const tips=[];
    if(best&&best.delta>=1)tips.push('<li><small>BEST SURPRISE</small><span><b>'+esc(nick(best.name))+'</b> '+best.delta.toFixed(1)+' wins ahead of their preseason tip'+(best.nbaW<best.nbaL?'. Still losing, but tipped for only '+best.line+' wins.':'.')+'</span></li>');
    if(worst&&worst.delta<=-1)tips.push('<li><small>BIGGEST LETDOWN</small><span><b>'+esc(nick(worst.name))+'</b> '+Math.abs(worst.delta).toFixed(1)+' wins behind their preseason tip'+(worst.nbaW>worst.nbaL?'. Still winning, but tipped for '+worst.line+' wins.':'.')+'</span></li>');
    return '<article class="ns-portfolio-story"><header><strong>'+esc(r.name)+'</strong><b>'+r.w+'–'+r.l+' <span class="'+(b.total>=0?'positive':'negative')+'">'+net(b.total)+'</span></b></header>'+(words?'<p class="ns-squad-words">'+words.trim()+'</p>':'')+'<ul class="ns-balance">'+lines+'</ul>'+(tips.length?'<ul class="ns-tips">'+tips.join("")+'</ul>':'')+'</article>';
  }

  // Over 300 team seasons (2014-15 to 2025-26), each point of average scoring
  // margin was worth 0.029 of winning percentage.
  const WIN_PCT_PER_POINT=.029;
  function luckGap(t){
    const played=t.w+t.l;if(played<10||!Number.isFinite(t.margin))return null;
    const earned=played*Math.max(0,Math.min(1,.5+t.margin*WIN_PCT_PER_POINT));
    return {earned,gap:t.w-earned};
  }
  function luckLab(rows,recent){
    const teams=teamNumbers(rows,recent).map(t=>({...t,luck:luckGap(t)})).filter(t=>t.luck&&Math.abs(t.luck.gap)>=1.5);
    const lucky=teams.filter(t=>t.luck.gap>0).sort((a,b)=>b.luck.gap-a.luck.gap).slice(0,3),unlucky=teams.filter(t=>t.luck.gap<0).sort((a,b)=>a.luck.gap-b.luck.gap).slice(0,3);
    const card=t=>{
      const size=Math.abs(t.margin).toFixed(1),scores=size==="0.0"?'dead level on points':t.margin>0?'outscoring opponents by '+size+' a game':'outscored by '+size+' a game';
      return '<article class="ns-pressure-card" style="'+teamStyle(t.name)+'"><header>'+teamMark(t.name)+'<div><small>'+esc(t.owner)+'</small><strong>'+esc(nick(t.name))+' · '+t.w+'–'+t.l+'</strong></div><b>'+plus(t.luck.gap)+'<small>wins of luck</small></b></header><p>'+scores[0].toUpperCase()+scores.slice(1)+'. That usually earns about '+t.luck.earned.toFixed(0)+' wins, not '+t.w+'.</p></article>';
    };
    const group=(title,list,empty)=>'<h4 class="ns-draft-head">'+title+'</h4>'+(list.length?'<div class="ns-pressure-grid">'+list.map(card).join("")+'</div>':'<p class="ns-note">'+empty+'</p>');
    return '<section class="ns-section ns-feed-block ns-pressure"><div class="ns-section-title"><span class="ns-kicker">LUCKY OR LEGIT?</span><h3>Whose record is telling the truth?</h3><p>Compares each team’s wins with what its scoring usually earns.</p></div>'+
      group('Better record than they’ve earned',lucky,'No team is clearly riding its luck right now.')+group('Better than their record',unlucky,'No team is clearly unlucky right now.')+
      '<p class="ns-note">Luck tends to fade. Over 10 past seasons, the 60 luckiest teams won 57% of their first 32 games, then 49% of the rest.</p></section>';
  }

  function numbersLab(rows,games,recent){
    const ownerForm=rows.map(r=>({r,f:formFor(r)}));
    const ordered=[...ownerForm].sort((a,b)=>b.r.projected-a.r.projected);
    const maxProjected=Math.max(1,...ordered.map(x=>x.r.projected));
    const power=ordered.map((x,i)=>{
      const teams=[...x.r.teams].sort((a,b)=>b.expected-a.expected);
      return '<article class="ns-power-card" style="--owner:'+colour(x.r.name,rows)+'"><header><b>#'+(i+1)+'</b><strong>'+esc(x.r.name)+'</strong><em>'+x.r.probability.toFixed(1)+'%<small>title chance</small></em></header><div class="ns-power-total"><b>'+x.r.projected.toFixed(1)+'</b><span>projected wins</span></div><div class="ns-power-logos">'+teams.map(t=>teamMark(t.name)).join("")+'</div><div class="ns-visual-track"><i style="width:'+(x.r.projected/maxProjected*100)+'%"></i></div><footer><span>'+x.r.w+'–'+x.r.l+' actual</span><span>'+(x.f.n?x.f.w+'–'+x.f.l+' in teams’ last 10':'')+'</span></footer></article>';
    }).join("");

    const portfolios=rows.map(r=>squadStory(r,teamNumbers([r],recent))).join("");

    return '<div class="ns-scroll-feed">'+
      '<section class="ns-section ns-feed-block ns-power"><div class="ns-section-title"><span class="ns-kicker">POWER BOARD</span><h3>Who has the strongest forecast?</h3><p>Ranked by projected finish. Title chance is simulated; actual W–L is earned.</p></div><div class="ns-power-grid">'+power+'</div></section>'+
      forecastLab(rows,recent)+
      '<section class="ns-section ns-feed-block ns-portfolios"><div class="ns-section-title"><span class="ns-kicker">CARRYING / HOLDING BACK</span><h3>Who’s helping, who’s hurting?</h3><p>Wins minus losses for each team. They add up to the owner’s total.</p></div><div class="ns-portfolio-story-grid">'+portfolios+'</div></section>'+
    '</div>';
  }

  function forecastLab(rows,recent){
    const ordered=projectedOrder(rows),max=Math.max(1,...rows.map(r=>Math.max(r.projected,r.teams.reduce((n,t)=>n+(Number.isFinite(t.line)?t.line:0),0))));
    const forecasts=ordered.map(r=>{
      const complete=r.teams.length&&r.teams.every(t=>Number.isFinite(t.line)),baseline=complete?r.teams.reduce((n,t)=>n+t.line,0):null,gap=baseline===null?null:r.projected-baseline;
      const teams=[...r.teams].filter(t=>Number.isFinite(t.expected)).sort((a,b)=>b.expected-a.expected),total=teams.reduce((n,t)=>n+t.expected,0),top=teams[0];
      return '<article class="ns-forecast-row" style="--owner:'+colour(r.name,rows)+'"><header><strong>'+esc(r.name)+'</strong><b>'+r.projected.toFixed(1)+' <small>live forecast</small></b><em class="'+(gap===null?'':gap>=0?'positive':'negative')+'">'+(gap===null?'No baseline':plus(gap)+' vs preseason')+'</em></header><div class="ns-forecast-track" role="img" aria-label="'+esc(r.name)+' projected '+r.projected.toFixed(1)+' wins'+(baseline===null?'':', preseason '+baseline.toFixed(1))+'"><i style="width:'+Math.max(0,r.projected/max*100)+'%"></i>'+(baseline===null?'':'<b style="left:'+baseline/max*100+'%" title="Preseason '+baseline.toFixed(1)+'"></b>')+'</div><div class="ns-forecast-teams">'+teams.map(t=>'<span>'+teamMark(t.name)+'<b>'+t.expected.toFixed(1)+'</b><small>'+esc(shortTeam(t.name))+'</small></span>').join('')+'</div><footer>'+(baseline===null?'Preseason baseline unavailable.':'Preseason '+baseline.toFixed(1)+' wins · ')+(top&&total?esc(shortTeam(top.name))+' supplies '+(top.expected/total*100).toFixed(0)+'% of this squad’s team forecast.':'Team contributions unavailable.')+'</footer></article>';
    }).join('');
    const pulse=rows.map(r=>({r,f:formFor(r)})).sort((a,b)=>(b.f.n?b.f.w/b.f.n:-1)-(a.f.n?a.f.w/a.f.n:-1)||(b.f.margin??-99)-(a.f.margin??-99));
    return '<section class="ns-section ns-feed-block ns-forecast"><div class="ns-section-title"><span class="ns-kicker">FORECAST TRACKER</span><h3>Who’s changing expectations?</h3><p>Coloured bar: current forecast. White marker: preseason. Team numbers show each current team’s projected season wins.</p></div><div class="ns-forecast-grid">'+forecasts+'</div><p class="ns-note">Owner forecasts retain wins earned before trades. Current team totals can differ from the owner total after a swap.</p></section>'+
      '<section class="ns-section ns-feed-block ns-pulse"><div class="ns-section-title"><span class="ns-kicker">FORM CHECK</span><h3>Who’s hot right now?</h3><p>Each team’s last 10 games, added together for every owner.</p></div><div class="ns-pulse-grid">'+pulse.map(x=>'<article class="ns-pulse-card" style="--owner:'+colour(x.r.name,rows)+'"><header><strong>'+esc(x.r.name)+(x.f.margin===null?'':'<small>'+plus(x.f.margin)+' points a game this season</small>')+'</strong><b class="'+(!x.f.n?'':x.f.w>=x.f.l?'positive':'negative')+'">'+(x.f.n?x.f.w+'–'+x.f.l:'—')+'<small>teams’ last 10</small></b></header><div class="ns-forecast-teams ns-form-teams">'+[...x.r.teams].filter(t=>t.last10).sort((a,b)=>b.last10.w-a.last10.w||a.last10.l-b.last10.l).map(t=>'<span>'+teamMark(t.name)+'<b>'+t.last10.w+'–'+t.last10.l+'</b><small class="'+(t.streak?.type==="W"?'positive':'negative')+'">'+esc(shortTeam(t.name))+(t.streak?' '+t.streak.type+t.streak.n:'')+'</small></span>').join('')+'</div></article>').join('')+'</div></section>';
  }

  function strengthMatrix(rows){
    const ordered=projectedOrder(rows);
    const cells=ordered.map(a=>'<tr><th>'+esc(a.name)+'</th>'+ordered.map(b=>{
      if(a.name===b.name)return '<td class="self">—</td>';
      const gap=a.projected-b.projected,cls=gap>.05?'positive':gap<-.05?'negative':'even';
      return '<td class="'+cls+'" title="'+esc(a.name)+' is '+(gap>=0?'+':'')+gap.toFixed(1)+' projected wins versus '+esc(b.name)+'">'+(gap>=0?'+':'')+gap.toFixed(1)+'</td>';
    }).join("")+'</tr>').join("");
    return '<section class="ns-section ns-strength"><div class="ns-section-title"><span class="ns-kicker">STRENGTH MATRIX</span><h3>How everyone stacks up.</h3></div><p class="ns-note">Each cell is the projected-win advantage of the owner on the left over the owner above. Green leads; pink trails.</p><div class="ns-table-scroll" tabindex="0"><table class="ns-matrix"><thead><tr><th>OWNER</th>'+ordered.map(r=>'<th>'+esc(r.name)+'</th>').join("")+'</tr></thead><tbody>'+cells+'</tbody></table></div></section>';
  }

  let deepView="season";
  function deepShell(){
    return '<details class="ns-section ns-deep" id="nsDeep" data-deep-lazy><summary><span><small>DEEP ARCHIVE</small><strong>Open every team statistic</strong></span><b>EXPAND +</b></summary><div class="ns-deep-body"><p class="ns-note">Detailed tables load when you open this section.</p></div></details>';
  }

  function deepStats(rows,recent){
    const teams=deepData(rows,recent),id=[["name","Team"],["owner","Owner"]];
    const season=deepTable("nsDeepSeason","Season & expectations","Win pace = current win rate × 82. Expected wins so far = preseason line × games played ÷ 82. Gap = actual wins − expected wins so far. Pace is descriptive; projected finish is the existing competition forecast.",[...id,["played","GP"],["w","W"],["l","L"],["winPct","Win %"],["remaining","Left"],["line","Preseason"],["expectedNow","Expected so far"],["delta","Gap"],["pace","82-game pace"],["expected","Projected finish"]],teams);
    const score=deepTable("nsDeepScore","Scoring & consistency","PPG and allowed are per scored game. Margin is points per game, not per 100 possessions. Margin SD measures game-to-game variation (lower = more consistent). Best and worst are single-game margins.",[...id,["scoredN","Scored GP"],["pf","PPG"],["pa","Allowed"],["margin","Avg margin"],["spread","Margin SD"],["best","Best margin"],["worst","Worst margin"],["blowouts","Wins by 15+"]],teams);
    const form=deepTable("nsDeepForm","Form, venue & pressure games","All splits cover available recent finals. L5/L10 use up to five/ten games. Close = decided by 5 or fewer; big = decided by at least 15.",[...id,["n","Window GP"],["recentRecord","Window W–L"],["last5","L5"],["last10","L10"],["streak","Streak*"],["homeRecord","Home W–L"],["awayRecord","Away W–L"],["closeRecord","Close W–L"],["bigRecord","Big W–L"]],teams);
    const option=(value,label)=>'<option value="'+value+'"'+(deepView===value?' selected':'')+'>'+label+'</option>';
    const panel=(value,html)=>'<div class="ns-deep-panel" data-deep-panel="'+value+'"'+(deepView===value?'':' hidden')+'>'+html+'</div>';
    return '<details class="ns-section ns-deep" id="nsDeep"><summary><span><small>DEEP ARCHIVE</small><strong>Open every team statistic</strong></span><b>EXPAND +</b></summary><div class="ns-deep-body"><p class="ns-note">Choose one category at a time. Sort any column. — means unavailable, never zero.</p><label class="ns-deep-picker"><span>STAT CATEGORY</span><select data-deep-view>'+option("season","Season & expectations")+option("score","Scoring & consistency")+option("form","Form, venue & pressure")+'</select></label>'+panel("season",season)+panel("score",score)+panel("form",form)+'<details class="ns-deep-defs"><summary>How to read the numbers</summary><p>Streak is the current run within the available window. Missing scoring results are excluded. Margin SD measures game-to-game variation. Possession-based ratings and lineup on/off are not inferred from final scores.</p></details></div></details>';
  }
  function bindDeep(root,rows,recent){
    const lazy=root.querySelector("#nsDeep[data-deep-lazy]");
    if(lazy)lazy.addEventListener("toggle",()=>{
      if(!lazy.open)return;
      const slot=root.querySelector("#nsDeepSlot");if(!slot)return;
      slot.innerHTML=deepStats(rows,recent);
      const loaded=slot.querySelector("#nsDeep");if(loaded)loaded.open=true;
      bindDeep(root,rows,recent);
    },{once:true});
    root.querySelector("[data-deep-view]")?.addEventListener("change",event=>{
      deepView=event.target.value;
      root.querySelectorAll("[data-deep-panel]").forEach(panel=>panel.hidden=panel.dataset.deepPanel!==deepView);
    });
    root.querySelectorAll("[data-deep-table]").forEach(button=>button.addEventListener("click",()=>{
      const id=button.dataset.deepTable,key=button.dataset.deepKey,old=deepSort[id];
      deepSort[id]={key,dir:old?.key===key?-old.dir:1};
      root.querySelector("#nsDeepSlot").innerHTML=deepStats(rows,recent);
      const details=root.querySelector("#nsDeep");if(details)details.open=true;
      bindDeep(root,rows,recent);
      root.querySelector('[data-deep-table="'+id+'"][data-deep-key="'+key+'"]')?.focus({preventScroll:true});
    }));
  }

  function personalLab(rows,games,recent){
    const mine=rows.find(r=>r.name===squadOwner);
    if(!mine)return '<p class="ns-note">Choose your name above to unlock your five-team breakdown and the chase. This browser remembers your choice for this room.</p>';
    const actual=[...rows].sort((a,b)=>(b.w/(b.w+b.l||1))-(a.w/(a.w+a.l||1))||b.w-a.w||b.projected-a.projected),position=actual.indexOf(mine),target=position>0?actual[position-1]:actual[1];
    const upcoming=(games||[]).filter(g=>!['FINAL','POSTPONED','CANCELED'].includes(g.status)&&new Date(g.date)>=new Date()&&new Date(g.date)<Date.now()+3*86400000);
    const count=r=>upcoming.reduce((n,g)=>n+Number(r.teams.some(t=>t.name===g.home))+Number(r.teams.some(t=>t.name===g.away)),0);
    const myPct=mine.w+mine.l?mine.w/(mine.w+mine.l)*100:null,targetPct=target&&target.w+target.l?target.w/(target.w+target.l)*100:null;
    const chase=target?'<article class="ns-chase"><small>'+ (position?'YOUR NEXT TARGET':'THE NEAREST CHASER')+'</small><h4>'+esc(mine.name)+' <span>vs</span> '+esc(target.name)+'</h4><div class="ns-chase-numbers"><strong>'+(myPct===null?'—':myPct.toFixed(1)+'%')+'<small>Your winning %</small></strong><b>'+(targetPct===null?'—':targetPct.toFixed(1)+'%')+'<small>'+esc(target.name)+'</small></b></div><p>'+(myPct!==null&&targetPct!==null?Math.abs(myPct-targetPct).toFixed(1)+' percentage points '+(position?'behind your next rival.':'ahead of your nearest rival.'):'The race starts once results arrive.')+'</p><p>'+count(mine)+' upcoming team games for you · '+count(target)+' for '+esc(target.name)+' in the loaded three-day window.</p><p class="ns-note">Different games played means a win gap alone does not determine rank. Current portfolios are used for upcoming games.</p></article>':'';
    const teams=teamNumbers([mine],recent).sort((a,b)=>(b.ownerW??b.w)-(a.ownerW??a.w)),max=Math.max(1,...teams.map(t=>t.ownerW??t.w));
    return '<div class="ns-personal-grid"><article class="ns-contribution"><header><small>YOUR FIVE TEAMS</small><h4>'+esc(mine.name)+' · who’s carrying you?</h4></header>'+teams.map(t=>{const wins=t.ownerW??t.w;return '<div class="ns-contribution-row" style="'+teamStyle(t.name)+'">'+teamMark(t.name)+'<div><strong>'+esc(shortTeam(t.name))+'</strong><small>'+t.w+'–'+t.l+' NBA · '+(t.delta===null?'pace unavailable':plus(t.delta)+' wins vs preseason pace')+'</small><div class="ns-contribution-track"><i style="width:'+wins/max*100+'%"></i></div></div><b>'+wins+'<small>wins earned</small></b></div>'}).join('')+'<p class="ns-note">Wins earned while you owned each team. '+(mine.bankedW||0)+' earlier wins are banked from previous ownership. Pace compares the NBA team’s full record with its preseason line.</p></article>'+chase+'</div>';
  }

  let tradeFrom='',tradeTo='';
  function tradeLens(rows,recent){
    const teams=teamNumbers(rows,recent).sort((a,b)=>a.name.localeCompare(b.name));
    if(teams.length<2)return '<p class="ns-note">Team comparisons appear once at least two teams are owned.</p>';
    if(!teams.some(t=>t.name===tradeFrom))tradeFrom=teams.find(t=>t.owner===squadOwner)?.name||teams[0].name;
    if(!teams.some(t=>t.name===tradeTo)||tradeTo===tradeFrom)tradeTo=teams.find(t=>t.name!==tradeFrom&&t.owner!==teams.find(x=>x.name===tradeFrom)?.owner)?.name||teams.find(t=>t.name!==tradeFrom).name;
    const a=teams.find(t=>t.name===tradeFrom),b=teams.find(t=>t.name===tradeTo);
    const options=selected=>teams.map(t=>'<option value="'+esc(t.name)+'"'+(t.name===selected?' selected':'')+'>'+esc(t.name)+' · '+esc(t.owner)+'</option>').join('');
    const remaining=t=>Math.max(0,82-t.w-t.l),future=t=>Number.isFinite(t.expected)?Math.max(0,t.expected-t.w):null,af=future(a),bf=future(b),delta=af!==null&&bf!==null?bf-af:null;
    const metric=(label,one,two)=>'<tr><th scope="row">'+label+'</th><td>'+one+'</td><td>'+two+'</td></tr>';
    const form=t=>t.formN?t.form+'–'+(t.formN-t.form):'—';
    return '<div class="ns-trade-controls"><label>Your outgoing team<select data-trade-from>'+options(tradeFrom)+'</select></label><span aria-hidden="true">⇄</span><label>Team you’re considering<select data-trade-to>'+options(tradeTo)+'</select></label></div><div class="ns-trade-result"><div class="ns-trade-badges">'+teamMark(a.name)+'<span>→</span>'+teamMark(b.name)+'</div><strong class="'+(delta!==null&&delta<0?'negative':'positive')+'">'+(delta===null?'Forecast unavailable':plus(delta)+' estimated future wins')+'</strong><p>'+(a.owner===b.owner?'Both teams currently belong to '+esc(a.owner)+'. This is a comparison only.':'For '+esc(a.owner)+' if '+esc(shortTeam(a.name))+' is exchanged for '+esc(shortTeam(b.name))+'.')+' Wins already earned stay with their current owner.</p></div><div class="ns-table-scroll"><table class="ns-table ns-trade-table"><thead><tr><th>Measure</th><th>'+esc(shortTeam(a.name))+'</th><th>'+esc(shortTeam(b.name))+'</th></tr></thead><tbody>'+metric('NBA record',a.w+'–'+a.l,b.w+'–'+b.l)+metric('Remaining games',remaining(a),remaining(b))+metric('Estimated remaining wins',af===null?'—':af.toFixed(1),bf===null?'—':bf.toFixed(1))+metric('Projected season wins',Number.isFinite(a.expected)?a.expected.toFixed(1):'—',Number.isFinite(b.expected)?b.expected.toFixed(1):'—')+metric('Last 10 games',form(a),form(b))+metric('Scoring margin per game',a.margin===null?'—':plus(a.margin),b.margin===null?'—':plus(b.margin))+'</tbody></table></div><p class="ns-note">A read-only comparison, not a trade proposal. Estimated future wins = current season forecast minus wins already earned. No title-chance change is implied. Remaining fixtures and injuries can change the outlook.</p>';
  }

  function extraLabs(rows,recent,demo){
    const teams=teamNumbers(rows,recent);
    const day=key=>{const d=new Date(key+'T12:00:00Z');return Number.isFinite(+d)?d.toLocaleDateString('en-AU',{day:'numeric',month:'short',timeZone:'UTC'}):key};
    const snaps=(state.competitionSnapshots||[]).filter(s=>!!s.demo===!!demo&&Array.isArray(s.rows)&&s.rows.length>1&&s.key>='2026-10-21').sort((a,b)=>String(a.key).localeCompare(String(b.key)));
    let biggest=null,closest=null;
    for(const s of snaps){const ranked=s.rows.filter(r=>Number.isFinite(r.projected)).sort((a,b)=>b.projected-a.projected);if(ranked.length<2)continue;const gap=ranked[0].projected-ranked[1].projected,item={gap,first:ranked[0].name,second:ranked[1].name,key:s.key};if(!biggest||gap>biggest.gap)biggest=item;if(!closest||gap<closest.gap)closest=item;}
    const record=(label,value,note)=>'<article class="ns-record-card"><small>'+label+'</small><strong>'+esc(value)+'</strong><p>'+esc(note)+'</p></article>';
    const bestRanks=rows.map(r=>{const ranks=snaps.flatMap(s=>{const ordered=s.rows.filter(x=>Number.isFinite(x.projected)).sort((a,b)=>b.projected-a.projected),entry=ordered.find(x=>x.name===r.name);return entry?[1+ordered.filter(x=>x.projected>entry.projected+.00001).length]:[]});return record(r.name,ranks.length?'#'+Math.min(...ranks):'—','Best saved forecast rank · '+ranks.length+' daily observations')}).join('');
    const longest=teams.filter(t=>t.streak?.type==='W').sort((a,b)=>b.streak.n-a.streak.n||b.w-a.w)[0],finals=[...recent].filter(g=>g.status==='FINAL'&&(g.homeWinner||g.awayWinner)).sort((a,b)=>new Date(a.date)-new Date(b.date));
    const closeFinish=finals.filter(g=>Number.isFinite(Number(g.homeScore))&&Number.isFinite(Number(g.awayScore))).sort((a,b)=>Math.abs(a.homeScore-a.awayScore)-Math.abs(b.homeScore-b.awayScore))[0];
    return luckLab(rows,recent)+
      '<section class="ns-section ns-feed-block ns-trade"><div class="ns-section-title"><span class="ns-kicker">TRADE LENS</span><h3>Is the swap worth a look?</h3><p>Compare the wins still ahead. Your banked wins stay yours.</p></div><div id="nsTradeLens">'+tradeLens(rows,recent)+'</div></section>'+
      '<section class="ns-section ns-feed-block ns-records"><div class="ns-section-title"><span class="ns-kicker">THE RECORD SHELF</span><h3>A little competition history.</h3><p>From the forecasts saved each day this season.</p></div><div class="ns-record-grid">'+record('BIGGEST SAVED FORECAST LEAD',biggest?plus(biggest.gap)+' wins':'—',biggest?biggest.first+' over '+biggest.second+' · '+day(biggest.key):'Needs saved forecasts')+record('CLOSEST SAVED FORECAST RACE',closest?closest.gap.toFixed(1)+' wins':'—',closest?closest.first+' / '+closest.second+' · '+day(closest.key):'Needs saved forecasts')+record('LONGEST ACTIVE WINNING RUN',longest?shortTeam(longest.name)+' · '+longest.streak.n+' wins':'—',longest?longest.owner+' · still going':'No team is on a winning run')+record('CLOSEST FINISH, LAST FEW DAYS',closeFinish?Math.abs(closeFinish.homeScore-closeFinish.awayScore)+' points':'—',closeFinish?shortTeam(closeFinish.away)+' '+closeFinish.awayScore+'–'+closeFinish.homeScore+' '+shortTeam(closeFinish.home):'Needs a scored final')+bestRanks+'</div></section>';
  }

  function bindTradeLens(root,rows,recent){
    root.querySelectorAll('[data-trade-from],[data-trade-to]').forEach(select=>select.addEventListener('change',()=>{
      const kind=select.hasAttribute('data-trade-from')?'from':'to';if(kind==='from')tradeFrom=select.value;else{tradeTo=select.value;if(tradeTo===tradeFrom)tradeFrom='';}
      root.querySelector('#nsTradeLens').innerHTML=tradeLens(rows,recent);bindTradeLens(root,rows,recent);
      root.querySelector(kind==='from'?'[data-trade-from]':'[data-trade-to]')?.focus({preventScroll:true});
    }));
  }

  function render(rows,games,recent,demo){
    latest={rows,games,recent,demo};
    const root=document.getElementById("nerdStudio");if(!root)return;
    document.getElementById("nerdClassic")?.remove();
    root.innerHTML=numbersLab(rows,games,recent)+
      '<section class="ns-section ns-bargain" id="nsBestValue"><div class="ns-section-title"><span class="ns-kicker">DRAFT ECONOMICS</span><h3>Who got the best value?</h3></div><div id="nsBestValueBody">'+bestValueLab(rows)+'</div></section>'+
      extraLabs(rows,recent,demo)+
      '<section class="ns-section ns-momentum"><div class="ns-section-title"><span class="ns-kicker">OWNER MOMENTUM</span><h3>Every twist. Every contender.</h3></div>'+historyChart(rows,demo,root.clientWidth||960)+'</section>'+
      '<section class="ns-section" id="nsTeamLab"><div class="ns-section-title"><span class="ns-kicker">EXPECTATION TRACKER</span><h3>Who’s beating the line?</h3></div><div id="nsValueContent">'+performanceLab(rows,recent)+'</div></section>'+
      strengthMatrix(rows);
    bindValueTabs(root.querySelector('#nsBestValueBody'),rows);
    bindDeep(root,rows,recent);
    bindTradeLens(root,rows,recent);
  }

  function toggle(){
    classic=!classic;
    const modern=document.getElementById("nerdStudio"),old=document.getElementById("nerdClassic"),button=document.getElementById("nerdLayoutToggle");
    if(modern)modern.hidden=classic;if(old)old.hidden=!classic;
    if(button){button.textContent=classic?"New view":"Classic view";button.setAttribute("aria-pressed",String(classic))}
    if(!classic&&latest)render(latest.rows,latest.games,latest.recent,latest.demo);
  }
  window.cvNerdStudio={render,toggle,math:{squadBalance,luckGap,priceLine,draftBoard,formFor,teamNumbers,pricedOrder}};
})();
