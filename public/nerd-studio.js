/* Stats for Nerds. Five short pages instead of one endless one, each built around
   a question. Everyone is treated the same: owners are listed in table order or by
   the stat itself. Nothing here saves or changes anything. */
(()=>{
  "use strict";
  const esc=v=>String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const nick=name=>/Trail Blazers$/.test(name)?"Trail Blazers":String(name).split(" ").pop();
  // For tight spots on a phone.
  const tiny=name=>({Timberwolves:"Wolves","Trail Blazers":"Blazers"}[nick(name)]||nick(name));
  const meta=name=>typeof teamByName==="function"?teamByName(name):null;
  const logoOf=name=>typeof logoUrl==="function"?logoUrl(meta(name)?.[1]||""):"";
  const logo=name=>'<img src="'+esc(logoOf(name))+'" alt="" loading="lazy">';
  const signed=(n,digits=1)=>{const v=Number(n.toFixed(digits));return (v>0?"+":v<0?"−":"")+Math.abs(v).toFixed(digits)};
  const net=n=>n>0?"+"+n:n<0?"−"+Math.abs(n):"0";
  const tone=n=>n>.0499?"positive":n<-.0499?"negative":"";
  const score=r=>r.w+"–"+r.l;
  const rate=r=>r.w+r.l?r.w/(r.w+r.l):NaN;
  const pct=n=>(n*100).toFixed(1)+"%";
  const chance=p=>p<1?"<1%":p>99?">99%":Math.round(p)+"%";
  const place=n=>n+(["th","st","nd","rd"][n]||"th");
  const list=a=>a.length<2?a.join(""):a.slice(0,-1).join(", ")+" and "+a.at(-1);
  const day=key=>{const d=new Date(key+"T12:00:00Z");return Number.isFinite(+d)?d.toLocaleDateString("en-AU",{day:"numeric",month:"short",timeZone:"UTC"}):String(key)};
  const api=()=>window.cvCompetition||{};
  const feeds=()=>window.cvLeagueData||null;

  /* ---------- The sums ---------- */
  // Each owned team's last 10 games added together, plus season scoring margin.
  function formFor(r){
    const teams=r?.teams||[],ten=teams.filter(t=>t.last10),scored=teams.filter(t=>Number.isFinite(t.margin)&&t.w+t.l>0);
    const w=ten.reduce((n,t)=>n+t.last10.w,0),l=ten.reduce((n,t)=>n+t.last10.l,0),games=scored.reduce((n,t)=>n+t.w+t.l,0);
    return {w,l,n:w+l,margin:games?scored.reduce((n,t)=>n+t.margin*(t.w+t.l),0)/games:null};
  }
  // Season figures come from the standings. The loaded days of games are only a fallback.
  function teamNumbers(rows,recent){
    const finals=[...(recent||[])].filter(g=>g.status==="FINAL"&&(g.homeWinner||g.awayWinner)).sort((a,b)=>new Date(b.date)-new Date(a.date));
    return rows.flatMap(r=>r.teams.map(t=>{
      const seen=new Set(),games=finals.filter(g=>{
        if(g.home!==t.name&&g.away!==t.name)return false;
        const key=g.id||[g.date,g.home,g.away].join("|");if(seen.has(key))return false;seen.add(key);return true;
      }).map(g=>{const h=g.home===t.name;return {won:!!g[h?"homeWinner":"awayWinner"],pf:Number(g[h?"homeScore":"awayScore"]),pa:Number(g[h?"awayScore":"homeScore"])}});
      const scored=games.filter(g=>Number.isFinite(g.pf)&&Number.isFinite(g.pa)),last=games.slice(0,5),played=t.w+t.l;
      const season=Number.isFinite(t.margin)&&played>0,avg=f=>scored.length?scored.reduce((n,g)=>n+f(g),0)/scored.length:null;
      return {...t,owner:r.name,played,delta:played&&Number.isFinite(t.line)?t.w-played*t.line/82:null,form:t.last10?t.last10.w:last.filter(g=>g.won).length,formN:t.last10?t.last10.w+t.last10.l:last.length,
        pf:season?t.pf:avg(g=>g.pf),pa:season?t.pa:avg(g=>g.pa),margin:season?t.margin:avg(g=>g.pf-g.pa)};
    }));
  }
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
  const pricedOrder=rows=>draftValue(rows).filter(t=>t.over!==null).sort((a,b)=>b.over-a.over||a.name.localeCompare(b.name));
  // One yardstick for both ends: wins minus losses earned for this owner. The top
  // must be positive and the bottom negative, so a team can never be both.
  function squadBalance(r){
    const teams=(r.teams||[]).map(t=>{const w=t.ownerW??t.w,l=t.ownerL??t.l;return {...t,w,l,nbaW:t.w,nbaL:t.l,net:w-l}})
      .sort((a,b)=>b.net-a.net||b.w-a.w||a.name.localeCompare(b.name));
    const top=teams.length?teams[0].net:0,bottom=teams.length?teams[teams.length-1].net:0;
    return {teams,total:r.w-r.l,banked:{w:r.bankedW||0,l:r.bankedL||0,net:(r.bankedW||0)-(r.bankedL||0)},
      carrying:top>0?teams.filter(t=>t.net===top):[],holding:bottom<0?teams.filter(t=>t.net===bottom):[]};
  }
  // Over 300 team seasons (2014-15 to 2025-26), each point of average scoring
  // margin was worth 0.029 of winning percentage.
  const WIN_PCT_PER_POINT=.029;
  function luckGap(t){
    const played=t.w+t.l;if(played<10||!Number.isFinite(t.margin))return null;
    const earned=played*Math.max(0,Math.min(1,.5+t.margin*WIN_PCT_PER_POINT));
    return {earned,gap:t.w-earned};
  }
  // How often the teams still to be played have won so far, one figure per team.
  function runHome(model,records){
    const met={};
    for(const [h,a] of model?.toPlay||[]){(met[h]||(met[h]=[])).push(a);(met[a]||(met[a]=[])).push(h)}
    return Object.fromEntries(Object.entries(met).map(([team,rivals])=>{
      const known=rivals.map(n=>rate(records?.[n]||{w:0,l:0})).filter(Number.isFinite);
      return [team,known.length?{games:rivals.length,rate:known.reduce((a,b)=>a+b,0)/known.length}:null];
    }));
  }
  // Both owners keep the wins they have. Only the games still to come change hands.
  function swapTeams(rows,model,give,take){
    const has=(r,name)=>r.teams.some(t=>t.name===name),from=rows.find(r=>has(r,give)),to=rows.find(r=>has(r,take));
    if(!from||!to||from===to||!model?.[give]||!model?.[take])return null;
    const rebuild=(r,out,into)=>{
      const names=r.teams.map(t=>t.name===out?into:t.name),squad=window.cvModel.squad(model,names);
      return {...r,projected:r.w+names.reduce((n,t)=>n+model[t].expected-model[t].w,0),variance:squad.variance,left:squad.left};
    };
    return {from,to,rows:rows.map(r=>r===from?rebuild(r,give,take):r===to?rebuild(r,take,give):{...r})};
  }
  // What each result would do to everyone's title chance.
  function swings(rows,records,games,summarise,typical=12){
    const now=Object.fromEntries(rows.map(r=>[r.name,r.probability]));
    const after=(winner,loser)=>{
      const next={...records};
      for(const [team,won] of [[winner,1],[loser,0]]){
        const r=records[team]||{w:0,l:0},n=r.w+r.l;
        next[team]={...r,w:r.w+won,l:r.l+1-won};
        if(Number.isFinite(r.margin))next[team].margin=(r.margin*n+(won?typical:-typical))/(n+1);
      }
      return Object.fromEntries(summarise(next).map(r=>[r.name,r.probability]));
    };
    return games.map(g=>{
      const home=after(g.home,g.away),away=after(g.away,g.home),change=rows.map(r=>({name:r.name,home:home[r.name]-now[r.name],away:away[r.name]-now[r.name]}));
      return {g,change,size:Math.max(...change.map(c=>Math.abs(c.home-c.away)))};
    }).sort((a,b)=>b.size-a.size);
  }

  /* ---------- What is on screen ---------- */
  const TABS=[["race","Race"],["owners","Owners"],["teams","Teams"],["draft","Draft"],["whatif","What if"]];
  // In name order so a colour always means the same person. Checked for colour blindness.
  const COLOURS=["#338ced","#e76624","#00a888","#d28e05","#e24d8b","#9887ef"];
  const view={tab:"race",trend:"title",lit:new Set(),ownerStat:"last10",pair:null,teamStat:"record",owner:"",team:"",allTeams:false,allPicks:false,pick:"",give:"",take:"",open:new Set()};
  let data=null,drawn="",shownAt="";

  const colour=name=>COLOURS[Math.max(0,data.rows.map(r=>r.name).sort().indexOf(name))%COLOURS.length];
  const card=(kicker,title,body,{wide=false,sub="",cls=""}={})=>'<section class="nx-card'+(wide?' wide':'')+(cls?' '+cls:'')+'"><header><span class="nx-kicker">'+kicker+'</span><h3>'+title+'</h3>'+(sub?'<p>'+sub+'</p>':'')+'</header>'+body+'</section>';
  const note=text=>'<p class="nx-note">'+text+'</p>';
  const more=(key,label,body)=>'<details class="nx-more" data-more="'+key+'"'+(view.open.has(key)?' open':'')+'><summary>'+label+'</summary>'+body+'</details>';
  const chips=(kind,options,active)=>'<div class="nx-chips" role="group" aria-label="Pick a stat">'+options.map(o=>'<button type="button" data-'+kind+'="'+o.key+'" aria-pressed="'+(o.key===active)+'">'+esc(o.label)+'</button>').join("")+'</div>';
  // A bar that grows right from the middle for good and left for bad.
  const bar=(v,max,plain=false)=>{const size=Math.min(50,Math.abs(v)/(max||1)*50);return '<i class="nx-bar" aria-hidden="true"><i class="'+(plain?'plain':v<0?'down':'up')+'" style="left:'+(v<0?50-size:50).toFixed(1)+'%;width:'+size.toFixed(1)+'%"></i></i>'};
  const meter=(v,max)=>'<i class="nx-meter" aria-hidden="true"><i style="width:'+Math.max(0,Math.min(100,v/(max||1)*100)).toFixed(1)+'%"></i></i>';
  const position=name=>data.rows.findIndex(r=>r.name===name)+1;
  const heading=r=>{const games=r.w+r.l+(r.left||0),wins=Math.round(r.projected);return wins+"–"+Math.max(0,games-wins)};
  const restRate=r=>r.left?(r.projected-r.w)/r.left:NaN;

  /* ---------- Race ---------- */
  function raceTab(){
    const {rows,started}=data,order=[...rows].sort((a,b)=>b.probability-a.probability||b.projected-a.projected),fav=order[0],lead=rows[0],second=order[1];
    const title=!started?fav.name+" starts as the favourite.":fav===lead?(fav.probability>=60?fav.name+" is in control.":fav.name+" leads and is the favourite."):fav.name+" is the favourite, but "+lead.name+" is in front.";
    const rival=fav===lead?second:lead,a=restRate(fav),b=rival?restRate(rival):NaN;
    const why=!started||!Number.isFinite(a)||!Number.isFinite(b)?"":
      Math.abs(a-b)<.005?"Both should win about "+Math.round(a*100)+"% of the games they have left.":
      fav.name+"’s teams should win "+pct(a)+" of their games left. "+rival.name+"’s should win "+pct(b)+".";
    const top=Math.max(1,fav.probability);
    const chances='<ol class="nx-list nx-title">'+order.map((r,i)=>'<li><b>'+(i+1)+'</b><div><strong>'+esc(r.name)+'</strong><small>'+(started?place(position(r.name))+' now · ':'')+'heading for '+heading(r)+'</small>'+meter(r.probability,top)+'</div><em>'+chance(r.probability)+'</em></li>').join("")+'</ol>';
    return card("WHO WINS IT?",esc(title),chances+note("Chance of finishing the season with the best win %. Worked out from results, winning margins and the real games left. Not betting odds."),{sub:esc(why)})+
      mattersCard()+finishCard()+needsCard()+trendCard()+espnCard(order);
  }
  function mattersCard(){
    const next=data.next,found=data.swings;
    if(!data.started||!next?.games.length)return "";
    if(!found)return card("NEXT UP","Working out which games matter most…","",{cls:"nx-wait"});
    const nice=g=>nick(g.away)+" v "+nick(g.home),when=next.day==="today"?"today":"tomorrow",top=found[0];
    const side=(x,which,team)=>{const good=x.change.filter(c=>c[which]>=.25).sort((a,b)=>b[which]-a[which]);return '<p><span>'+logo(team)+esc(nick(team))+' win</span>'+(good.length?good.map(c=>'<b>'+esc(c.name)+' <em class="positive">'+signed(c[which])+'</em></b>').join(""):'<small>Hardly changes anything</small>')+'</p>'};
    const row=x=>'<li><div class="nx-game-head"><strong>'+esc(nice(x.g))+'</strong><small>'+esc(typeof x.g.owners==="string"?x.g.owners:"")+'</small></div>'+side(x,"away",x.g.away)+side(x,"home",x.g.home)+'</li>';
    return card("NEXT UP",top.size<.5?"No game "+when+" changes much.":"Biggest game "+when+": "+esc(nice(top.g))+".",
      '<ul class="nx-games">'+found.slice(0,3).map(row).join("")+'</ul>'+(found.length>3?more("games","All "+found.length+" games",'<ul class="nx-games">'+found.slice(3).map(row).join("")+'</ul>'):"")+note("Points of title chance each owner gains from each result."),{sub:"Who each result helps in the title race."});
  }
  function finishCard(){
    const {rows,finish}=data;if(!finish||rows.length<2)return "";
    const last=rows.length-1,spoon=[...rows].sort((a,b)=>finish.places[b.name][last]-finish.places[a.name][last]),worst=spoon[0],share=finish.places[worst.name][last];
    const cell=p=>'<td style="--p:'+(p/100).toFixed(3)+'">'+(p<.5?'<span class="nx-none">–</span>':Math.round(p)+'<small>%</small>')+'</td>';
    return card("WHERE WILL EVERYONE FINISH?",esc(worst.name)+(share>=99?" has the wooden spoon.":" is the most likely wooden spoon: "+chance(share)+"."),
      '<div class="nx-scroll"><table class="nx-heat"><thead><tr><th scope="col">Owner</th>'+rows.map((_,i)=>'<th scope="col">'+place(i+1)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>'<tr><th scope="row">'+esc(r.name)+'</th>'+finish.places[r.name].map(cell).join("")+'</tr>').join("")+'</tbody></table></div>'+note("Chance of each finishing spot. Darker means less likely."));
  }
  function needsCard(){
    const {rows,finish,started}=data;if(!started||!finish?.mark||!rows.some(r=>r.left))return "";
    const line=r=>{
      const games=r.w+r.l+r.left,wins=Math.max(0,Math.ceil(finish.mark*games-r.w)),need=r.left?wins/r.left:1,now=rate(r),gone=need>1||!r.left&&now<finish.mark;
      return '<tr><th scope="row">'+esc(r.name)+'</th><td>'+pct(now)+'</td><td><b class="'+(gone?'negative':need<=now?'positive':'')+'">'+(gone?"Out of reach":wins?pct(need):"Done")+'</b>'+(gone||!wins?'':'<small>'+wins+' of '+r.left+' left</small>')+'</td></tr>';
    };
    return card("WHAT IT TAKES","It should take about "+pct(finish.mark)+" to win.",'<table class="nx-table"><thead><tr><th scope="col">Owner</th><th scope="col">Winning now</th><th scope="col">Needs from here</th></tr></thead><tbody>'+rows.map(line).join("")+'</tbody></table>',{sub:"How well each owner must go in the games left to get there."});
  }

  /* The season as a line for each owner. */
  const METRICS={title:{label:"Title chance",get:s=>s.probability},wins:{label:"Win %",get:s=>s.w+s.l?s.w/(s.w+s.l)*100:NaN}};
  function trendDays(){
    // The first few days swing wildly, so start once everyone has played 15 games.
    return (state.competitionSnapshots||[]).filter(s=>!!s.demo===!!data.demo&&Array.isArray(s.rows)&&s.key>="2026-10-21"&&data.rows.every(r=>{const x=s.rows.find(y=>y.name===r.name);return x&&x.w+x.l>=15&&Number.isFinite(x.probability)}))
      .sort((a,b)=>String(a.key).localeCompare(String(b.key)));
  }
  function trendShape(days,width){
    const get=METRICS[view.trend].get,height=width<600?230:300,left=36,right=width-10,top=10,bottom=height-24;
    const lines=data.rows.map(r=>({name:r.name,values:days.map(s=>get(s.rows.find(x=>x.name===r.name)))})),all=lines.flatMap(l=>l.values);
    const step=view.trend==="title"?20:5,high=Math.ceil(Math.max(...all)/step)*step||step,low=view.trend==="title"?0:Math.floor(Math.min(...all)/step)*step;
    const x=i=>left+i/(days.length-1)*(right-left),y=v=>bottom-(v-low)/((high-low)||1)*(bottom-top);
    return {width,height,left,right,top,bottom,lines,high,low,step,x,y};
  }
  function trendSvg(days,width){
    const s=trendShape(days,width),lit=n=>!view.lit.size||view.lit.has(n);let svg='';
    for(let v=s.low;v<=s.high+.001;v+=s.step)svg+='<line class="grid" x1="'+s.left+'" x2="'+s.right+'" y1="'+s.y(v)+'" y2="'+s.y(v)+'"/><text x="'+(s.left-6)+'" y="'+(s.y(v)+4)+'" text-anchor="end">'+v+'%</text>';
    for(const l of [...s.lines].sort((a,b)=>lit(a.name)-lit(b.name))){
      const end=l.values.length-1;
      svg+='<polyline points="'+l.values.map((v,i)=>s.x(i).toFixed(1)+","+s.y(v).toFixed(1)).join(" ")+'" style="stroke:'+(lit(l.name)?colour(l.name):'#4a5d70')+'" class="'+(lit(l.name)?'':'dim')+'"/>'+(lit(l.name)?'<circle cx="'+s.x(end)+'" cy="'+s.y(l.values[end])+'" r="4" style="fill:'+colour(l.name)+'"/>':'');
    }
    [0,Math.round((days.length-1)/2),days.length-1].forEach((i,n)=>svg+='<text x="'+s.x(i)+'" y="'+(s.height-6)+'" text-anchor="'+["start","middle","end"][n]+'">'+day(days[i].key)+'</text>');
    return '<svg viewBox="0 0 '+width+' '+s.height+'" width="'+width+'" height="'+s.height+'" role="img" aria-label="'+METRICS[view.trend].label+' for each owner from '+day(days[0].key)+' to '+day(days.at(-1).key)+'">'+svg+'<line class="cross" y1="'+s.top+'" y2="'+s.bottom+'" x1="0" x2="0" hidden/></svg>';
  }
  function daysOnTop(){
    const count=Object.fromEntries(data.rows.map(r=>[r.name,0]));let n=0;
    for(const s of state.competitionSnapshots||[])if(!!s.demo===!!data.demo&&s.key>="2026-10-21"){const first=[...(s.rows||[])].filter(r=>r.w+r.l).sort((a,b)=>rate(b)-rate(a)||b.w-a.w)[0];if(first&&first.name in count){count[first.name]++;n++}}
    return {n,list:Object.entries(count).filter(x=>x[1]).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))};
  }
  function trendCard(){
    if(!data.started)return "";
    const days=trendDays(),top=daysOnTop();
    if(days.length<2)return data.demo?"":card("THE SEASON SO FAR","The race, day by day.",note("The chart appears once a few days of results are in."));
    const names=[...data.rows].map(r=>r.name),get=METRICS[view.trend].get,weeks=days.filter((_,i)=>(days.length-1-i)%7===0);
    return card("THE SEASON SO FAR",top.list.length?esc(top.list[0][0])+" has spent the most days in 1st: "+top.list[0][1]+".":"The race, day by day.",
      '<div class="nx-chips nx-two" role="group" aria-label="What to show">'+Object.entries(METRICS).map(([k,m])=>'<button type="button" data-trend="'+k+'" aria-pressed="'+(k===view.trend)+'">'+m.label+'</button>').join("")+'</div>'+
      '<div class="nx-legend" role="group" aria-label="Pick owners to highlight">'+names.map(n=>'<button type="button" data-lit="'+esc(n)+'" aria-pressed="'+view.lit.has(n)+'"><i style="background:'+colour(n)+'"></i>'+esc(n)+'</button>').join("")+'</div>'+
      '<div class="nx-chart" id="nxTrend">'+trendSvg(days,chartWidth())+'<div class="nx-tip" hidden></div></div>'+
      note("Tap a name to pick it out. Slide across the chart to see any day.")+
      '<p class="nx-top-days"><strong>Days in 1st</strong>'+top.list.map(([n,d])=>'<span>'+esc(n)+' <b>'+d+'</b></span>').join("")+'</p>'+
      more("weeks","See the numbers by week",'<div class="nx-scroll"><table class="nx-table nx-weeks"><thead><tr><th scope="col">Day</th>'+names.map(n=>'<th scope="col">'+esc(n)+'</th>').join("")+'</tr></thead><tbody>'+weeks.reverse().map(s=>'<tr><th scope="row">'+day(s.key)+'</th>'+names.map(n=>'<td>'+get(s.rows.find(x=>x.name===n)).toFixed(view.trend==="title"?0:1)+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>'),{wide:true});
  }
  const chartWidth=()=>{const root=document.getElementById?.("nerdStudio"),w=root?.clientWidth||360;return Math.max(280,Math.min(1160,w-(w<700?28:44)))};
  function espnCard(order){
    const espn=feeds()?.math?.espnTotal,league=data.league;if(!espn||!league)return "";
    const rows=data.rows.map(r=>({r,espn:espn(r,league)})).filter(x=>x.espn!==null).sort((a,b)=>b.espn-a.espn);if(rows.length<data.rows.length)return "";
    const ours=[...data.rows].sort((a,b)=>b.projected-a.projected)[0],same=ours===rows[0].r;
    return card("SECOND OPINION",same?"ESPN also has "+esc(ours.name)+" winning the most games.":"ESPN has "+esc(rows[0].r.name)+" winning the most games. We have "+esc(ours.name)+".",
      '<table class="nx-table"><thead><tr><th scope="col">Final wins</th><th scope="col">Us</th><th scope="col">ESPN</th></tr></thead><tbody>'+rows.map(x=>'<tr><th scope="row">'+esc(x.r.name)+'</th><td>'+x.r.projected.toFixed(0)+'</td><td>'+x.espn.toFixed(0)+'</td></tr>').join("")+'</tbody></table>'+note("ESPN’s figures come from its Basketball Power Index. The title chances above are ours alone."));
  }

  /* ---------- Owners ---------- */
  const winRate=r=>r&&r.w+r.l?{v:rate(r)-.5,text:score(r)}:null;
  const OWNER_STATS=[
    {key:"last10",label:"Last 10",max:.3,note:"Each team’s last 10 games, added together. The middle line is even.",get:r=>winRate(formFor(r)),say:(a,z)=>a.name+" is the hottest: "+a.text+"."},
    {key:"margin",label:"Winning margin",note:"Average points won or lost by, per game, across all their teams.",get:r=>{const m=formFor(r).margin;return m===null?null:{v:m,text:signed(m)}},say:a=>a.name+"’s teams win by the most."},
    {key:"close",label:"Close games",max:.3,season:true,note:"Games decided by five points or less. Mostly luck: in past seasons a good start in close games rarely lasted.",get:(r,d)=>winRate(d.owners?.[r.name]?.close),say:a=>a.name+" wins the tight ones: "+a.text+"."},
    {key:"home",label:"At home",max:.3,season:true,note:"Record in home games.",get:(r,d)=>winRate(d.owners?.[r.name]?.home),say:a=>a.name+" is best at home: "+a.text+"."},
    {key:"away",label:"Away",max:.3,season:true,note:"Record in away games.",get:(r,d)=>winRate(d.owners?.[r.name]?.away),say:a=>a.name+" is best on the road: "+a.text+"."},
    {key:"run",label:"Run home",note:"How often the teams they still have to play have won so far. Lower is easier. Bars show easier or harder than an even run.",get:(r,d)=>{
      let games=0,sum=0;for(const t of r.teams){const x=d.run[t.name];if(x){games+=x.games;sum+=x.rate*x.games}}
      return games?{v:.5-sum/games,text:pct(sum/games)}:null},say:a=>a.name+" has the easiest games left."},
    {key:"out",label:"Injuries",meter:true,feed:"out",note:"Points a game usually scored by regular players who are out now. Teammates pick up some of it. From ESPN’s injury list.",get:(r,d)=>{
      if(!d.out)return null;const m=feeds().missing(r.teams.map(t=>t.name),d.out);
      return {v:m.points,text:m.points.toFixed(0),sub:m.regulars.length?m.regulars.slice(0,3).map(p=>p.name.replace(/\s+(?:Jr\.?|Sr\.?|II|III|IV)$/,"").split(" ").at(-1)).join(", ")+(m.regulars.length>3?" +"+(m.regulars.length-3):""):"Nobody"}},say:a=>a.name+" is missing the most scoring."}
  ];
  const waiting=stat=>note(stat.season&&!data.season?.games.length?(data.demo||!data.started?"Fills in once the season’s results are saved.":"Loading the season’s results…"):stat.feed?"Injury list isn’t available right now.":"Fills in once games have been played.");
  function ownersTab(){
    const stat=OWNER_STATS.find(s=>s.key===view.ownerStat)||OWNER_STATS[0];
    const items=data.rows.map(r=>({name:r.name,...stat.get(r,data)})).filter(x=>Number.isFinite(x.v)).sort((a,b)=>b.v-a.v||a.name.localeCompare(b.name));
    const max=stat.max||Math.max(.001,...items.map(x=>Math.abs(x.v)));
    const body=chips("owner-stat",OWNER_STATS,stat.key)+(items.length?'<ol class="nx-list nx-stat">'+items.map((x,i)=>'<li><b>'+(i+1)+'</b><div><strong>'+esc(x.name)+'</strong>'+(x.sub?'<small>'+esc(x.sub)+'</small>':'')+'</div>'+(stat.meter?meter(x.v,max):bar(x.v,max))+'<em>'+esc(x.text)+'</em></li>').join("")+'</ol>'+note(stat.note):waiting(stat));
    return card("COMPARE EVERYONE",items.length?esc(stat.say(items[0],items.at(-1))):"Pick a stat.",body)+rivalCards()+squadCard()+bragCard();
  }
  function pairNow(){
    const names=data.rows.map(r=>r.name);
    if(!view.pair||!view.pair.every(n=>names.includes(n))||view.pair[0]===view.pair[1])view.pair=null;
    return view.pair||names.slice(0,2);
  }
  function rivalCards(){
    const {rows,owners,season}=data;if(rows.length<2)return "";
    if(!season?.games.length)return card("HEAD TO HEAD","Who beats who?",waiting({season:true}));
    const names=rows.map(r=>r.name),edges=names.flatMap(a=>names.filter(b=>b!==a).map(b=>({a,b,...owners[a].against[b]}))).filter(x=>x.w>x.l).sort((x,y)=>(y.w-y.l)-(x.w-x.l)),top=edges[0],[one,two]=pairNow();
    const brief=n=>names.filter(x=>x.slice(0,3)===n.slice(0,3)).length>1?n:n.slice(0,3);
    const cell=(a,b)=>{if(a===b)return '<td class="self" aria-hidden="true"></td>';const r=owners[a].against[b];return '<td><button type="button" data-pair="'+esc(a)+'|'+esc(b)+'" class="'+(r.w>r.l?'up':r.w<r.l?'down':'')+'" aria-pressed="'+(a===one&&b===two)+'" aria-label="'+esc(a)+' '+score(r)+' against '+esc(b)+'">'+score(r)+'</button></td>'};
    const grid='<div class="nx-scroll"><table class="nx-grid"><thead><tr><td></td>'+names.map(n=>'<th scope="col" aria-label="'+esc(n)+'"><span class="full">'+esc(n)+'</span><span class="short">'+esc(brief(n))+'</span></th>').join("")+'</tr></thead><tbody>'+names.map(a=>'<tr><th scope="row">'+esc(a)+'</th>'+names.map(b=>cell(a,b)).join("")+'</tr>').join("")+'</tbody></table></div>';
    return card("HEAD TO HEAD",top?esc(top.a)+" owns "+esc(top.b)+": "+score(top)+".":"All square.",grid+note("Read across: each row is that owner’s record against the name at the top. Tap a score to compare the two.")+(season.complete?'':note("A few results are still being matched.")))+tape(one,two);
  }
  function tape(one,two){
    const a=data.rows.find(r=>r.name===one),b=data.rows.find(r=>r.name===two);if(!a||!b)return "";
    const o=data.owners,own=r=>new Set(r.teams.map(t=>t.name)),A=own(a),B=own(b),left=(data.model?.toPlay||[]).filter(([h,v])=>A.has(h)&&B.has(v)||A.has(v)&&B.has(h)).length;
    const best=r=>{const t=squadBalance(r).teams[0];return t?tiny(t.name):"–"},fa=formFor(a),fb=formFor(b);
    const lines=[["Between them",score(o[one].against[two]),score(o[two].against[one]),o[one].against[two].w-o[one].against[two].l],["Win %",pct(rate(a)),pct(rate(b)),rate(a)-rate(b)],["Title chance",chance(a.probability),chance(b.probability),a.probability-b.probability],
      ["Last 10",score(fa),score(fb),rate(fa)-rate(fb)],["Winning margin",fa.margin===null?"–":signed(fa.margin),fb.margin===null?"–":signed(fb.margin),fa.margin-fb.margin],["Close games",score(o[one].close),score(o[two].close),rate(o[one].close)-rate(o[two].close)],["Best team",best(a),best(b),0]];
    const wins=lines.filter(l=>l[3]>1e-9).length,losses=lines.filter(l=>l[3]<-1e-9).length;
    return card("ONE ON ONE",esc(one)+" v "+esc(two),'<div class="nx-tape" id="nxTape"><h4><span>'+esc(one)+'</span><small>v</small><span>'+esc(two)+'</span></h4><table>'+
      lines.map(([label,x,y,d])=>'<tr><td class="'+(d>1e-9?'win':'')+'">'+esc(x)+'</td><th scope="row">'+label+'</th><td class="'+(d<-1e-9?'win':'')+'">'+esc(y)+'</td></tr>').join("")+'</table></div>',
      {sub:(wins===losses?"Nothing between them.":esc(wins>losses?one:two)+" is ahead on "+Math.max(wins,losses)+" of "+(wins+losses)+".")+" Their teams still meet "+(left?left+" more time"+(left===1?"":"s"):"no more times")+"."});
  }
  function squadCard(){
    if(!data.started)return "";
    const squads=data.rows.map(r=>({r,b:squadBalance(r)})),best=squads.flatMap(s=>s.b.carrying.map(t=>({t,o:s.r.name}))).sort((x,y)=>y.t.net-x.t.net)[0];
    const item=(t,b)=>{const tag=b.carrying.includes(t)?'<em class="positive">Carrying</em>':b.holding.includes(t)?'<em class="negative">Holding back</em>':'<em></em>';return '<li>'+logo(t.name)+'<b class="'+(t.net>0?'positive':t.net<0?'negative':'')+'">'+net(t.net)+'</b><small>'+esc(tiny(t.name))+'</small>'+tag+'</li>'};
    return card("WHO’S CARRYING WHO?",best?"The "+esc(nick(best.t.name))+" are doing the most for their owner: "+net(best.t.net)+".":"Nobody is carrying anybody yet.",
      '<div class="nx-squads">'+squads.map(({r,b})=>'<article><h4>'+esc(r.name)+' <span>'+score(r)+'</span><b class="'+(b.total>0?'positive':b.total<0?'negative':'')+'">'+net(b.total)+'</b></h4><ul>'+b.teams.map(t=>item(t,b)).join("")+(b.banked.w+b.banked.l?'<li><span class="nx-traded" aria-hidden="true">⇄</span><b>'+net(b.banked.net)+'</b><small>Traded</small><em></em></li>':'')+'</ul></article>').join("")+'</div>'+note("Wins minus losses. The teams add up to the owner’s total."),{wide:true,cls:"last"});
  }
  function bragList(){
    const {season,owners,rows,names}=data,out=[],top=daysOnTop();if(!season?.games.length)return out;
    const ownerNow=n=>state.assignments?.[n]?.player||"",runs=won=>names.map(n=>({n,...window.cvResults.longestRun(season.teams[n]||[],won)})).sort((a,b)=>b.n-a.n||0);
    const longest=won=>names.map(n=>({team:n,run:window.cvResults.longestRun(season.teams[n]||[],won)})).sort((a,b)=>b.run.n-a.run.n)[0];
    const when=r=>r.live?"since "+day(r.from)+", still going":day(r.from)+" to "+day(r.to);
    if(top.list.length)out.push(["Most days in 1st",top.list[0][1]+" of "+top.n,top.list[0][0],""]);
    const hot=longest(true),cold=longest(false);
    if(hot?.run.n>2)out.push(["Longest winning run",hot.run.n+" in a row",nick(hot.team)+" · "+ownerNow(hot.team),when(hot.run)]);
    if(cold?.run.n>2)out.push(["Longest losing run",cold.run.n+" in a row",nick(cold.team)+" · "+ownerNow(cold.team),when(cold.run)]);
    const big=[...season.games].filter(g=>g.margin!==null).sort((a,b)=>b.margin-a.margin)[0];
    if(big){const w=big.homeWon,win=w?big.home:big.away,lose=w?big.away:big.home;out.push(["Biggest win","By "+big.margin,nick(win)+" · "+(w?big.homeOwner:big.awayOwner),"v "+nick(lose)+" ("+(w?big.awayOwner:big.homeOwner)+"), "+day(big.day)])}
    const tight=rows.map(r=>({o:r.name,...owners[r.name].close})).filter(x=>x.w+x.l>=10).sort((a,b)=>rate(b)-rate(a))[0];
    if(tight)out.push(["Best in close games",score(tight),tight.o,"Decided by five points or less"]);
    const all=rows.flatMap(r=>Object.entries(owners[r.name].days).map(([k,v])=>({o:r.name,day:k,...v}))),bestDay=[...all].sort((a,b)=>(b.w-b.l)-(a.w-a.l)||b.day.localeCompare(a.day))[0],worstDay=[...all].sort((a,b)=>(a.w-a.l)-(b.w-b.l)||b.day.localeCompare(a.day))[0];
    const times=(x)=>{const n=all.filter(y=>y.w===x.w&&y.l===x.l).length;return n>1?"Happened "+n+" times. Latest "+day(x.day):day(x.day)};
    if(bestDay?.w>1)out.push(["Best day",score(bestDay),bestDay.o,times(bestDay)]);
    if(worstDay?.l>1)out.push(["Worst day",score(worstDay),worstDay.o,times(worstDay)]);
    return out;
  }
  function bragCard(){
    const items=bragList();if(!items.length)return "";
    return card("BRAGGING RIGHTS","Season records so far.",'<div class="nx-brags">'+items.map(([label,value,who,extra])=>'<article><small>'+label+'</small><strong>'+esc(value)+'</strong><b>'+esc(who)+'</b>'+(extra?'<span>'+esc(extra)+'</span>':'')+'</article>').join("")+'</div>');
  }

  /* ---------- Teams ---------- */
  const rated=(d,key,low)=>t=>{const r=d.league?feeds().rankOf(t.name,key,low,d.league):null;return r?{v:low?r.average-r.value:r.value-r.average,text:r.value.toFixed(1)}:null};
  const TEAM_STATS=[
    {key:"record",label:"Record",max:.4,note:"Wins and losses so far. The middle line is even.",get:t=>winRate(t),say:a=>"The "+a.nick+" have the best record: "+a.text+"."},
    {key:"last10",label:"Last 10",max:.5,note:"Each team’s last 10 games.",get:t=>t.formN?{v:t.form/t.formN-.5,text:t.form+"–"+(t.formN-t.form)}:null,say:a=>"The "+a.nick+" are the hottest: "+a.text+"."},
    {key:"strength",label:"Strength",note:"Our rating: points better or worse than an average team. Counts winning margins, who they’ve played and the preseason tips. The title chances use this.",get:t=>Number.isFinite(t.rating)?{v:t.rating,text:signed(t.rating)}:null,say:a=>"The "+a.nick+" are the strongest team."},
    {key:"tips",label:"Beating the tips",note:"Wins ahead of or behind where the preseason tip had them by now.",get:t=>t.delta===null?null:{v:t.delta,text:signed(t.delta)},say:(a,z)=>"Biggest surprise: "+a.nick+". Biggest letdown: "+z.nick+"."},
    {key:"luck",label:"Luck",plain:true,note:"Wins above or below what a team’s scoring usually earns. Luck fades: over 10 past seasons, the 60 luckiest teams won 57% of their first 32 games, then 49% of the rest.",get:t=>{const l=luckGap(t);return l?{v:l.gap,text:signed(l.gap)}:null},say:(a,z)=>"Luckiest: "+a.nick+". Better than they look: "+z.nick+"."},
    {key:"attack",label:"Attack",feed:"league",note:"Points scored per 100 possessions, so fast and slow teams compare fairly. Bars show better or worse than average.",get:(t,d)=>rated(d,"attack",false)(t),say:a=>"The "+a.nick+" have the best attack."},
    {key:"defence",label:"Defence",feed:"league",note:"Points allowed per 100 possessions. Lower is better. Bars show better or worse than average.",get:(t,d)=>rated(d,"defence",true)(t),say:a=>"The "+a.nick+" have the best defence."},
    {key:"close",label:"Close games",max:.5,season:true,note:"Games decided by five points or less. Mostly luck: in past seasons a good start in close games rarely lasted. Teams need five to be ranked.",get:(t,d)=>{const c=d.teamStats?.[t.name]?.close;return c&&c.w+c.l>4?winRate(c):null},say:a=>"The "+a.nick+" are best in tight games: "+a.text+"."},
    {key:"run",label:"Run home",note:"How often the teams they still have to play have won so far. Lower is easier.",get:(t,d)=>{const x=d.run[t.name];return x?{v:.5-x.rate,text:pct(x.rate)}:null},say:(a,z)=>"Easiest games left: "+a.nick+". Hardest: "+z.nick+"."},
    {key:"out",label:"Injuries",meter:true,feed:"out",note:"Points a game usually scored by regular players who are out now. From ESPN’s injury list.",get:(t,d)=>{if(!d.out)return null;const m=feeds().missing([t.name],d.out);return {v:m.points,text:m.points.toFixed(0)}},say:a=>"The "+a.nick+" are missing the most scoring."}
  ];
  function teamFacts(t){
    const d=data,s=d.teamStats?.[t.name],luck=luckGap(t),pick=d.picks.find(p=>p.name===t.name),run=d.run[t.name],out=d.out?feeds().missing([t.name],d.out):null,streak=t.streak?.n>1?(t.streak.type==="W"?"Won ":"Lost ")+t.streak.n+" in a row":"";
    const facts=[["Last 10",t.formN?t.form+"–"+(t.formN-t.form)+(streak?" · "+streak.toLowerCase():""):null],["Home and away",s&&s.home.w+s.home.l+s.away.w+s.away.l?score(s.home)+" and "+score(s.away):null],["Close games",s&&s.close.w+s.close.l?score(s.close):null],["Winning margin",Number.isFinite(t.margin)?signed(t.margin)+" points":null],
      ["Heading for",Number.isFinite(t.expected)?t.expected.toFixed(0)+" wins"+(Number.isFinite(t.line)?", tipped for "+t.line:""):null],["Luck",luck?signed(luck.gap)+" wins":null],["Run home",run?"Rivals have won "+pct(run.rate):null],["Draft price",pick?(pick.barrel?"Barrel pick":"$"+pick.cost):null],["Out now",out?(out.regulars.length?out.regulars.slice(0,3).map(p=>p.name).join(", ")+(out.regulars.length>3?" and "+(out.regulars.length-3)+" more":""):"No regular players"):null]];
    return '<div class="nx-facts"><dl>'+facts.filter(f=>f[1]).map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+esc(v)+'</dd></div>').join("")+'</dl><button type="button" data-page="'+esc(t.name)+'">Open team page</button></div>';
  }
  function teamsTab(){
    const stat=TEAM_STATS.find(s=>s.key===view.teamStat)||TEAM_STATS[0],owners=data.rows.map(r=>r.name);if(view.owner&&!owners.includes(view.owner))view.owner="";
    const all=data.teams.map(t=>({t,name:t.name,nick:nick(t.name),...stat.get(t,data)})).filter(x=>Number.isFinite(x.v)).sort((a,b)=>b.v-a.v||b.t.w-a.t.w||a.name.localeCompare(b.name)).map((x,i)=>({...x,rank:i+1}));
    const max=stat.max||Math.max(.001,...all.map(x=>Math.abs(x.v))),mine=view.owner?all.filter(x=>x.t.owner===view.owner):all,shown=view.owner||view.allTeams?mine:mine.slice(0,10);
    const row=x=>'<li><button type="button" class="nx-team"'+(window.cvTeamColours?' style="--tc:'+window.cvTeamColours.mark(x.name)+'"':'')+' data-team="'+esc(x.name)+'" aria-expanded="'+(view.team===x.name)+'"><b>'+x.rank+'</b>'+logo(x.name)+'<span><strong>'+esc(tiny(x.name))+'</strong><small>'+esc(x.t.owner)+'</small></span>'+(stat.meter?meter(x.v,max):bar(x.v,max,stat.plain))+'<em>'+esc(x.text)+'</em></button>'+(view.team===x.name?teamFacts(x.t):'')+'</li>';
    return card("RANK ALL "+data.teams.length+" TEAMS",all.length?esc(stat.say(all[0],all.at(-1))):"Pick a stat.",
      chips("team-stat",TEAM_STATS,stat.key)+'<label class="nx-pick">Show <select data-owner><option value="">all teams</option>'+owners.map(o=>'<option value="'+esc(o)+'"'+(o===view.owner?' selected':'')+'>'+esc(o)+'’s teams</option>').join("")+'</select></label>'+
      (all.length?'<ol class="nx-teams">'+shown.map(row).join("")+'</ol>'+(!view.owner&&all.length>10?'<button type="button" class="nx-all" data-all="teams">'+(view.allTeams?"Show the top 10":"Show all "+all.length)+'</button>':'')+note(stat.note+" Tap a team for more."):waiting(stat)),{wide:true});
  }

  /* ---------- Draft ---------- */
  function scatter(picks,width){
    const height=width<600?300:380,left=30,right=width-14,top=14,bottom=height-30,maxPrice=Math.max(1,...picks.map(p=>p.cost)),wins=picks.flatMap(p=>[p.projected,p.par]),low=Math.floor(Math.min(...wins)/10)*10,high=Math.ceil(Math.max(...wins)/10)*10;
    const x=v=>left+14+v/maxPrice*(right-left-28),y=v=>bottom-(v-low)/((high-low)||1)*(bottom-top),size=width<600?22:28,placed=[];let svg='';
    for(let v=low;v<=high;v+=10)svg+='<line class="grid" x1="'+left+'" x2="'+right+'" y1="'+y(v)+'" y2="'+y(v)+'"/><text x="'+(left-6)+'" y="'+(y(v)+4)+'" text-anchor="end">'+v+'</text>';
    for(let v=0;v<=maxPrice;v+=maxPrice>15?5:2)svg+='<text x="'+x(v)+'" y="'+(height-10)+'" text-anchor="middle">$'+v+'</text>';
    const slope=(picks.find(p=>p.cost===maxPrice).par-picks.reduce((a,b)=>b.cost<a.cost?b:a).par)/((maxPrice-Math.min(...picks.map(p=>p.cost)))||1),base=picks[0].par-slope*picks[0].cost;
    svg+='<line class="par" x1="'+x(0)+'" y1="'+y(base)+'" x2="'+x(maxPrice)+'" y2="'+y(base+slope*maxPrice)+'"/>';
    // Same price, same wins: nudge sideways so no logo hides another.
    for(const p of [...picks].sort((a,b)=>Math.abs(b.over)-Math.abs(a.over))){
      const cy=y(p.projected),at=[0,.75,-.75,1.5,-1.5,2.2,-2.2].map(n=>x(p.cost)+n*size).filter(cx=>cx>left+size/2-6&&cx<right-size/2+8).find(cx=>placed.every(q=>Math.hypot(q[0]-cx,q[1]-cy)>size*.72))??x(p.cost);
      placed.push([at,cy]);
      svg+='<g data-pick="'+esc(p.name)+'" class="'+(view.pick===p.name?'on':'')+'"><circle cx="'+at.toFixed(1)+'" cy="'+cy.toFixed(1)+'" r="'+(size/2+3)+'"/><image href="'+esc(logoOf(p.name))+'" x="'+(at-size/2).toFixed(1)+'" y="'+(cy-size/2).toFixed(1)+'" width="'+size+'" height="'+size+'"/></g>';
    }
    return '<svg viewBox="0 0 '+width+' '+height+'" width="'+width+'" height="'+height+'" role="img" aria-label="Draft price against the wins each team is heading for">'+svg+'</svg>';
  }
  const cost=p=>p.barrel?"Barrel pick":"$"+p.cost;
  function draftTab(){
    const picks=data.picks;if(!picks.length)return card("WHO DRAFTED BEST?","Waiting for the draft.",note("Fills in once teams have been drafted."));
    const totals={};for(const p of picks){const t=totals[p.owner]||(totals[p.owner]={over:0,cost:0});t.over+=p.over;t.cost+=p.cost}
    const order=Object.entries(totals).sort((a,b)=>b[1].over-a[1].over),max=Math.max(1,...order.map(x=>Math.abs(x[1].over))),best=picks[0],worst=picks.at(-1);
    if(!picks.some(p=>p.name===view.pick))view.pick=best.name;
    const p=picks.find(x=>x.name===view.pick),row=(x,i)=>'<li><b>'+(i+1)+'</b>'+logo(x.name)+'<div><strong>'+esc(tiny(x.name))+'</strong><small>'+esc(x.owner)+' · '+cost(x)+' · heading for '+x.projected.toFixed(0)+'</small></div><em class="'+tone(x.over)+'">'+signed(x.over)+'</em></li>';
    const rows=(from,to)=>'<ol class="nx-list nx-picks">'+picks.map((x,i)=>[x,i]).slice(from,to).map(([x,i])=>row(x,i)).join("")+'</ol>',half=Math.min(5,Math.floor(picks.length/2));
    return card("WHO DRAFTED BEST?",esc(order[0][0])+" got the most for the money.",'<ol class="nx-list nx-stat">'+order.map(([name,t],i)=>'<li><b>'+(i+1)+'</b><div><strong>'+esc(name)+'</strong><small>$'+t.cost+' spent</small></div>'+bar(t.over,max)+'<em class="'+tone(t.over)+'">'+signed(t.over)+'</em></li>').join("")+'</ol>'+note("Wins above or below what the money should have bought. “Should” is what teams at each price were tipped to win on draft night."))+
      card("PRICE V WINS","Above the line is a bargain.",'<div class="nx-chart nx-scatter"><small>Wins each team is heading for</small>'+scatter(picks,Math.min(620,chartWidth()))+'<small class="x">Draft price</small></div><p class="nx-picked">'+logo(p.name)+'<span><strong>'+esc(p.name)+'</strong> '+esc(p.owner)+' · '+cost(p)+'. Heading for '+p.projected.toFixed(0)+' wins. '+(p.barrel?"$0":"$"+p.cost)+' should buy '+p.par.toFixed(0)+'.</span></p>'+note("Tap a logo. Uses draft-night prices and owners, even after a trade."))+
      card("BEST BUYS","The "+esc(nick(best.name))+" were the steal of the draft.",rows(0,half))+
      card("WORST BUYS","The "+esc(nick(worst.name))+" cost too much.",rows(picks.length-half,picks.length))+
      (picks.length>10?'<div class="nx-card wide nx-plain">'+more("picks","See all "+picks.length+" picks, best to worst",rows(0,picks.length))+'</div>':'');
  }

  /* ---------- What if ---------- */
  function whatIfTab(){
    const {rows,model,teams}=data,strongest=r=>[...r.teams].sort((a,b)=>(b.rating??0)-(a.rating??0))[0]?.name||"",owner=n=>teams.find(t=>t.name===n)?.owner;
    if(rows.length<2||!rows[0].teams.length||!rows[1].teams.length)return card("WHAT IF THEY TRADED?","Waiting for the draft.",note("Fills in once teams have been drafted."));
    if(!owner(view.give))view.give=strongest(rows[0]);
    if(!owner(view.take)||owner(view.take)===owner(view.give))view.take=strongest(rows.find(r=>r.name!==owner(view.give)));
    const options=(chosen,skip)=>rows.filter(r=>r.name!==skip).map(r=>'<optgroup label="'+esc(r.name)+'">'+[...r.teams].sort((a,b)=>b.w-a.w||a.name.localeCompare(b.name)).map(t=>'<option value="'+esc(t.name)+'"'+(t.name===chosen?' selected':'')+'>'+esc(nick(t.name))+' ('+score(t)+')</option>').join("")+'</optgroup>').join("");
    const swap=swapTeams(rows,model,view.give,view.take);if(!swap)return card("WHAT IF THEY TRADED?","Forecast isn’t available right now.","");
    const after=Object.fromEntries(api().calculateProbabilities(swap.rows).map(r=>[r.name,r.probability])),change=r=>after[r.name]-r.probability,A=swap.from,B=swap.to,a=change(A),b=change(B);
    const verdict=Math.abs(a)<.5&&Math.abs(b)<.5?"It hardly changes the title race.":a>0&&b>0?"Good for both of them. Everyone else should vote no.":a<0&&b<0?"Bad for both of them.":a>b?"Good for "+A.name+", bad for "+B.name+".":"Good for "+B.name+", bad for "+A.name+".";
    const big=(r,out,into,d)=>'<article><h4>'+esc(r.name)+'</h4><p>'+logo(out)+'<span aria-hidden="true">→</span>'+logo(into)+'</p><strong>'+chance(r.probability)+' <span aria-hidden="true">→</span><span class="nx-sr"> to </span> '+chance(after[r.name])+'</strong><small class="'+tone(d)+'">'+signed(d)+' points of title chance</small></article>';
    const one=teams.find(t=>t.name===view.give),two=teams.find(t=>t.name===view.take),out=t=>data.out?feeds().missing([t.name],data.out).points.toFixed(0):null,line=(label,x,y)=>x===null||y===null?'':'<tr><td>'+esc(x)+'</td><th scope="row">'+label+'</th><td>'+esc(y)+'</td></tr>';
    const others=rows.filter(r=>r!==A&&r!==B);
    return card("WHAT IF THEY TRADED?",esc(verdict),'<div class="nx-trade"><label>One team<select data-give>'+options(view.give)+'</select></label><span aria-hidden="true">⇄</span><label>For another<select data-take>'+options(view.take,A.name)+'</select></label></div><div class="nx-swap">'+big(A,view.give,view.take,a)+big(B,view.take,view.give,b)+'</div><p class="nx-top-days"><strong>Everyone else</strong>'+others.map(r=>'<span>'+esc(r.name)+' <b class="'+tone(change(r))+'">'+signed(change(r))+'</b></span>').join("")+'</p>'+note("Only a sum. Nothing is traded. Wins already earned stay with the old owner, so only the games left count."),{sub:"Pick any two teams and see what happens to the title race."})+
      card("SIDE BY SIDE",esc(nick(one.name))+" v "+esc(nick(two.name)),'<div class="nx-tape"><h4><span>'+logo(one.name)+esc(nick(one.name))+'</span><small>v</small><span>'+logo(two.name)+esc(nick(two.name))+'</span></h4><table>'+
        line("Record",score(one),score(two))+line("Last 10",one.formN?one.form+"–"+(one.formN-one.form):null,two.formN?two.form+"–"+(two.formN-two.form):null)+line("Strength",Number.isFinite(one.rating)?signed(one.rating):null,Number.isFinite(two.rating)?signed(two.rating):null)+line("Wins still to come",(one.expected-one.w).toFixed(1),(two.expected-two.w).toFixed(1))+line("Rivals’ win %",data.run[one.name]?pct(data.run[one.name].rate):null,data.run[two.name]?pct(data.run[two.name].rate):null)+line("Points out injured",out(one),out(two))+
        '</table></div>'+(typeof window.openTradeDesk==="function"?'<button type="button" class="nx-all" data-desk>Open the trade desk</button>':''));
  }

  /* ---------- Drawing ---------- */
  const DRAW={race:raceTab,owners:ownersTab,teams:teamsTab,draft:draftTab,whatif:whatIfTab};
  function gather(rows,games,recent,demo){
    const a=api(),records=demo?Object.fromEntries(rows.flatMap(r=>r.teams.map(t=>[t.name,{w:t.w,l:t.l,margin:t.margin}]))):a.records?.()||{},names=TEAM_DATA.map(t=>t[0]).sort();
    const model=a.forecast?.(records)||null,season=demo?null:a.seasonResults?.()||null,ownerNames=rows.map(r=>r.name),teams=teamNumbers(rows,recent);
    return {rows,games,recent,demo,records,names,model,season,teams,started:rows.some(r=>r.w+r.l>0),run:runHome(model,records),picks:pricedOrder(rows),
      owners:season?window.cvResults.ownerStats(season.games,ownerNames):null,teamStats:season?window.cvResults.teamStats(season.games,names):null,
      finish:a.finishOdds?.(rows)||null,next:demo?null:a.nextGames?.()||null,swings:null,league:demo?null:data?.league||null,out:demo?null:data?.out||null};
  }
  function page(){return '<nav class="nx-tabs" role="tablist" aria-label="Stats for Nerds pages">'+TABS.map(([k,label])=>'<button type="button" role="tab" data-tab="'+k+'" id="nxTab-'+k+'" aria-selected="'+(k===view.tab)+'" aria-controls="nxPanel" tabindex="'+(k===view.tab?0:-1)+'">'+label+'</button>').join("")+'</nav><div class="nx-panel nx-'+view.tab+'" id="nxPanel" role="tabpanel" aria-labelledby="nxTab-'+view.tab+'">'+DRAW[view.tab]()+'</div>'}
  function draw(focus){
    const root=document.getElementById("nerdStudio");if(!root||!data)return;
    const html=page();if(html===drawn&&root.firstElementChild?.classList.contains("nx-tabs"))return;
    const scrolls=[...root.querySelectorAll(".nx-chips,.nx-scroll")].map(e=>e.scrollLeft);
    root.innerHTML=drawn=html;
    if(!focus?.fresh)[...root.querySelectorAll(".nx-chips,.nx-scroll")].forEach((e,i)=>{if(scrolls[i])e.scrollLeft=scrolls[i]});
    // Only someone using a keyboard needs their place kept. A tap would leave a ring behind.
    if(focus?.selector&&typing)root.querySelector(focus.selector)?.focus({preventScroll:true});
    stick(root);
  }
  // The page menu above may stay on screen while scrolling. Sit right below it.
  function stick(root){
    const menu=document.querySelector("#statsForNerdsScreen .competition-hub-tabs"),fixed=menu&&getComputedStyle(menu).position==="sticky";
    root.style.setProperty("--nx-top",(fixed?menu.offsetHeight:0)+"px");
  }
  // The slower sums wait until the page is on screen, and are kept until a result changes them.
  let swingKey="",swingDone=null;
  function workOutSwings(){
    if(!data?.next?.games.length||!data.started)return;
    const key=JSON.stringify([data.next.games.map(g=>g.id||g.home),data.rows.map(r=>[r.name,r.w,r.l,r.teams.map(t=>t.name)])]);
    if(key===swingKey){data.swings=swingDone;return}
    const mine=data;setTimeout(()=>{
      if(data!==mine)return;
      const a=api(),margins=(data.season?.games||[]).map(g=>g.margin).filter(Number.isFinite),typical=margins.length>50?margins.reduce((x,y)=>x+y,0)/margins.length:12;
      const owner=n=>state.assignments?.[n]?.player||"";
      swingDone=swings(data.rows,data.records,data.next.games.map(g=>({...g,owners:owner(g.away)+" v "+owner(g.home)})),r=>a.calculateProbabilities(a.ownerSummaries(r)),typical);
      swingKey=key;data.swings=swingDone;if(view.tab==="race")draw();
    },60);
  }
  function render(rows,games,recent,demo){
    const root=document.getElementById("nerdStudio");if(!root||!rows?.length)return;
    data=gather(rows,games,recent,demo);workOutSwings();draw();bind(root);
    const extra=feeds();if(!extra||demo)return;
    void extra.loadLeague().then(x=>{if(x&&data.league!==x){data.league=x;draw()}});
    void extra.loadOut().then(x=>{if(x&&data.out!==x){data.out=x;draw()}});
  }
  function go(tab){
    if(!DRAW[tab]||tab===view.tab)return;
    view.tab=tab;draw({selector:'[data-tab="'+tab+'"]',fresh:true});
    const root=document.getElementById("nerdStudio"),top=root.getBoundingClientRect().top-(parseFloat(root.style.getPropertyValue("--nx-top"))||0);
    if(top<0)window.scrollBy(0,top); // start each page at its top
  }
  let bound=null,typing=false;
  function bind(root){
    if(bound===root)return;bound=root;
    document.addEventListener("keydown",()=>{typing=true},true);document.addEventListener("pointerdown",()=>{typing=false},true);
    root.addEventListener("click",e=>{
      const hit=e.target.closest("[data-tab],[data-owner-stat],[data-team-stat],[data-trend],[data-lit],[data-pair],[data-team],[data-page],[data-all],[data-desk],[data-pick]");if(!hit)return;
      const d=hit.dataset,again=s=>draw({selector:s});
      if(d.tab)return go(d.tab);
      if(d.ownerStat){view.ownerStat=d.ownerStat;return again('[data-owner-stat="'+d.ownerStat+'"]')}
      if(d.teamStat){view.teamStat=d.teamStat;return again('[data-team-stat="'+d.teamStat+'"]')}
      if(d.trend){view.trend=d.trend;return again('[data-trend="'+d.trend+'"]')}
      if(d.lit){view.lit.has(d.lit)?view.lit.delete(d.lit):view.lit.add(d.lit);return again('[data-lit="'+CSS.escape(d.lit)+'"]')}
      if(d.pair){view.pair=d.pair.split("|");again('[data-pair="'+CSS.escape(d.pair)+'"]');const t=document.getElementById("nxTape"),r=t?.getBoundingClientRect();if(r&&r.bottom>innerHeight-60)t.scrollIntoView({block:"center",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});return}
      if(d.team){view.team=view.team===d.team?"":d.team;return again('[data-team="'+CSS.escape(d.team)+'"]')}
      if(d.pick){view.pick=d.pick;return draw()}
      if(d.page)return window.previewTeamFromCompetition?.(d.page);
      if(d.all){view.allTeams=!view.allTeams;return again('[data-all]')}
      if("desk" in d)window.openTradeDesk?.();
    });
    root.addEventListener("change",e=>{
      const s=e.target;
      if(s.matches("[data-owner]")){view.owner=s.value;draw({selector:"[data-owner]"})}
      if(s.matches("[data-give]")){view.give=s.value;draw({selector:"[data-give]"})}
      if(s.matches("[data-take]")){view.take=s.value;draw({selector:"[data-take]"})}
    });
    root.addEventListener("keydown",e=>{
      if(e.target.getAttribute?.("role")!=="tab"||!["ArrowLeft","ArrowRight"].includes(e.key))return;
      const i=TABS.findIndex(t=>t[0]===view.tab);go(TABS[(i+(e.key==="ArrowRight"?1:TABS.length-1))%TABS.length][0]);e.preventDefault();
    });
    root.addEventListener("toggle",e=>{const k=e.target.dataset?.more;if(k)view.open[e.target.open?"add":"delete"](k)},true);
    const hover=e=>{
      const box=e.target.closest?.("#nxTrend"),tip=root.querySelector("#nxTrend .nx-tip"),cross=root.querySelector("#nxTrend .cross");if(!tip)return;
      if(!box||e.type==="pointerleave"){tip.hidden=true;cross?.setAttribute("hidden","");return}
      const days=trendDays(),svg=box.querySelector("svg"),width=Number(svg.getAttribute("width")),s=trendShape(days,width),r=svg.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*width;
      const i=Math.max(0,Math.min(days.length-1,Math.round((x-s.left)/(s.right-s.left)*(days.length-1)))),at=s.x(i);
      cross.removeAttribute("hidden");cross.setAttribute("x1",at);cross.setAttribute("x2",at);
      tip.innerHTML='<strong>'+day(days[i].key)+'</strong>'+[...s.lines].sort((a,b)=>b.values[i]-a.values[i]).map(l=>'<span><i style="background:'+colour(l.name)+'"></i><b>'+l.values[i].toFixed(view.trend==="title"?0:1)+'%</b>'+esc(l.name)+'</span>').join("");
      tip.hidden=false;tip.style.left=(at>width/2?at-tip.offsetWidth-12:at+12)+"px";
    };
    root.addEventListener("pointermove",hover);root.addEventListener("pointerdown",hover);root.addEventListener("pointerleave",hover);
    let last=0;window.addEventListener("resize",()=>{const w=root.clientWidth;if(w&&Math.abs(w-last)>8){last=w;drawn="";draw()}});
  }
  window.cvNerdStudio={render,open:go,math:{squadBalance,luckGap,priceLine,draftBoard,formFor,teamNumbers,pricedOrder,runHome,swapTeams,swings},
    _test:{view,html:tab=>{view.tab=tab;return DRAW[tab]()},gather:(...x)=>(data=gather(...x)),data:()=>data}};
})();
