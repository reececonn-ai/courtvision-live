/* The weekly recap: who had the best week, who moved, and the games that mattered.
   It is worked out from results the site already saves each day, so it asks for
   nothing new. The NBA's week runs Monday to Sunday in the United States, which
   is Tuesday to Monday in Sydney, so each recap is ready on Monday afternoon. */
(()=>{
  "use strict";
  const DAY=86400000,SYDNEY="Australia/Sydney";
  const $=id=>document.getElementById(id);
  const esc=s=>escapeHtml(String(s??""));
  const api=()=>window.cvCompetition||{};
  const noon=key=>new Date(key+"T12:00:00Z");
  const shift=(key,n)=>new Date(+noon(key)+n*DAY).toISOString().slice(0,10);
  const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:SYDNEY,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const nick=name=>name==="Portland Trail Blazers"?"Trail Blazers":String(name||"").split(" ").pop();
  const place=n=>n+(["th","st","nd","rd"][n%100>10&&n%100<14?0:n%10]||"th");
  const score=r=>r.w+"–"+r.l;
  const rate=r=>r.w+r.l?r.w/(r.w+r.l):0;
  const andList=list=>list.length<2?list.join(""):list.slice(0,-1).join(", ")+" and "+list.at(-1);
  const chance=p=>p>0&&p<1?"under 1%":p.toFixed(0)+"%";

  /* ---------- The sums ---------- */

  // The Tuesday a week starts on, for any Sydney date in it.
  const weekOf=key=>shift(key,-((noon(key).getUTCDay()+5)%7));
  function weekLabel(week,long=false){
    const part=(key,o)=>noon(key).toLocaleDateString("en-AU",{timeZone:"UTC",...o}),month=long?"long":"short",end=shift(week,6);
    return week.slice(5,7)===end.slice(5,7)?Number(week.slice(8))+"–"+part(end,{day:"numeric",month}):part(week,{day:"numeric",month})+" – "+part(end,{day:"numeric",month});
  }

  // games: season-results.js games. before and after: owner standings either side
  // of the week, [{name,rank,probability}]. chanceOf(game): the home team's chance
  // before tip-off, or null. trades: this season's completed trades.
  function build({week,games,names,before,after,chanceOf,trades=[],done=true}){
    const end=shift(week,6),list=games.filter(g=>g.day>=week&&g.day<=end);if(!list.length)return null;
    const owners=Object.fromEntries(names.map(name=>[name,{name,w:0,l:0}])),teams={};
    for(const g of list)for(const side of ["home","away"]){
      const won=(side==="home")===g.homeWon,owner=owners[g[side+"Owner"]];
      const t=teams[g[side]]||(teams[g[side]]={name:g[side],owner:g[side+"Owner"],w:0,l:0,points:0});
      t.owner=g[side+"Owner"];t[won?"w":"l"]++;t.points+=(won?1:-1)*(g.margin||0);
      if(owner)owner[won?"w":"l"]++;
    }
    const was=new Map((before||[]).map(r=>[r.name,r])),now=new Map((after||[]).map(r=>[r.name,r]));
    const rows=names.map(name=>{
      const a=now.get(name),b=was.get(name);
      return {...owners[name],rank:a?.rank??null,moved:a&&b?b.rank-a.rank:0,from:b?.rank??null,title:a?.probability??null,change:a&&b?Math.round(a.probability)-Math.round(b.probability):null};
    }).sort((a,b)=>(a.rank??99)-(b.rank??99)||a.name.localeCompare(b.name));
    const ladder=[...rows].filter(r=>r.w+r.l).sort((a,b)=>rate(b)-rate(a)||b.w-a.w);
    const top=ladder.filter(r=>r.w===ladder[0].w&&r.l===ladder[0].l);
    const form=Object.values(teams).filter(t=>t.w+t.l>1).sort((a,b)=>rate(b)-rate(a)||(b.w-b.l)-(a.w-a.l)||b.points-a.points);
    const spread=form.length>1&&rate(form[0])>rate(form.at(-1));
    // Of the teams with nothing but losses, the one that lost most often had the worst week.
    const worst=spread?[...form].sort((a,b)=>rate(a)-rate(b)||(a.w-a.l)-(b.w-b.l)||a.points-b.points)[0]:null;
    const side=(g,won)=>{const s=g.homeWon===won?"home":"away";return {team:g[s],owner:g[s+"Owner"]}};
    const told=g=>({game:g,winner:side(g,true),loser:side(g,false),margin:g.margin});
    const upsets=chanceOf?list.map(g=>{const home=chanceOf(g);return Number.isFinite(home)?{...told(g),chance:(g.homeWon?home:1-home)*100}:null}).filter(x=>x&&x.chance<40).sort((a,b)=>a.chance-b.chance):[];
    const big=list.filter(g=>g.margin!==null).sort((a,b)=>b.margin-a.margin)[0];
    return {week,end,done,games:list.length,rows,top,best:spread?form[0]:null,worst,upset:upsets[0]||null,big:big?told(big):null,
      trades:trades.filter(e=>{const at=Date.parse(e.at);if(!at)return false;const key=new Intl.DateTimeFormat("en-CA",{timeZone:SYDNEY,year:"numeric",month:"2-digit",day:"2-digit"}).format(at);return key>=week&&key<=end})};
  }

  function headline(r){
    const names=r.top.map(x=>x.name),record=score(r.top[0]);
    if(names.length>1)return andList(names)+(r.done?" shared the best week, going ":" are sharing the best week at ")+record+".";
    return names[0]+(r.done?" had the best week, going ":" is having the best week at ")+record+".";
  }
  function movesLine(r){
    const leader=r.rows[0],moved=r.rows.filter(x=>x.moved),up=moved.filter(x=>x.moved>0),down=moved.filter(x=>x.moved<0);
    if(leader.rank===null)return "";
    if(!r.rows.some(x=>x.from))return leader.name+(r.done?" finished it in front.":" is in front.");
    const lead=leader.moved?leader.name+" took the lead.":leader.name+(r.done?" stayed in front.":" is still in front.");
    const said=(list,word)=>andList(list.filter(x=>x!==leader).map(x=>x.name+" "+word+" to "+place(x.rank)));
    const rest=[said(up,"climbed"),said(down,"dropped")].filter(Boolean).map(s=>s+".");
    return [lead,...(moved.length?rest:["Nobody changed places."])].join(" ");
  }
  // The five things worth telling, in one shape for the page, the picture and the text.
  function stories(r){
    const yours=x=>x.owner||"no owner",sides=x=>x.winner.owner===x.loser.owner?"both "+yours(x.winner)+"’s teams":yours(x.winner)+" over "+yours(x.loser),out=[];
    const run=t=>nick(t.name)+", "+score(t);
    if(r.best)out.push({label:"Best team",team:r.best.name,title:run(r.best),copy:yours(r.best)+(r.best.points?" · "+Math.abs(Math.round(r.best.points/(r.best.w+r.best.l)))+" points a game "+(r.best.points>0?"better":"worse")+" than their opponents":"")});
    if(r.worst)out.push({label:"Worst team",team:r.worst.name,title:run(r.worst),copy:yours(r.worst)+(r.worst.points?" · "+Math.abs(Math.round(r.worst.points/(r.worst.w+r.worst.l)))+" points a game "+(r.worst.points>0?"better":"worse")+" than their opponents":"")});
    if(r.upset)out.push({label:"Biggest upset",team:r.upset.winner.team,title:nick(r.upset.winner.team)+" beat the "+nick(r.upset.loser.team),copy:sides(r.upset)+" · had a "+Math.round(r.upset.chance)+"% chance"});
    if(r.big)out.push({label:"Biggest win",team:r.big.winner.team,title:nick(r.big.winner.team)+" by "+r.big.margin+" over the "+nick(r.big.loser.team),copy:sides(r.big)});
    for(const t of r.trades)out.push({label:"Trade",team:t.offeredTeam,title:nick(t.offeredTeam)+" for "+nick(t.requestedTeam),copy:t.requester+" swapped with "+t.partner});
    return out;
  }
  const changeText=c=>c?(c>0?"up ":"down ")+Math.abs(c):"no change";
  function plainText(r){
    return ["CourtVision weekly recap, "+weekLabel(r.week),headline(r)+" "+movesLine(r),"",
      ...r.rows.map((x,i)=>(x.rank??i+1)+". "+x.name+" "+score(x)+(x.title===null?"":" · title chance "+chance(x.title)+(x.change===null?"":" ("+changeText(x.change)+")"))),"",
      ...stories(r).map(s=>s.label+": "+s.title+" ("+s.copy+")")].join("\n");
  }

  /* ---------- What is saved ---------- */

  const kept=new Map();
  const isOpen=g=>["SCHEDULED","IN","DELAYED"].includes(g.status);
  // Weeks with results, oldest first, and the one to show: this week's once its
  // last game is over, otherwise the week before.
  function weeks(season,day=today(),games=api().todayGames?.()||[]){
    if(!season?.games.length)return {list:[],show:null,live:null};
    const list=[...new Set(season.games.map(g=>weekOf(g.day)))].sort(),live=weekOf(day);
    const over=day===shift(live,6)&&!games.some(isOpen)&&list.includes(live),show=over?live:list.filter(w=>w<live).at(-1)||list.at(-1);
    return {list,show,live:over?null:live};
  }
  function standingsAt(key,exact=true){
    const list=(state.competitionSnapshots||[]).filter(s=>!s.demo&&s.key<=key&&Array.isArray(s.rows)).sort((a,b)=>a.key.localeCompare(b.key)),found=list.at(-1);
    return found&&(!exact||+noon(key)-+noon(found.key)<=3*DAY)?found.rows:null;
  }
  function recap(week,withChances=false){
    const season=api().seasonResults?.();if(!season)return null;
    const w=weeks(season),rows=api().rows?.()||[],running=weekOf(today())===week,id=week+withChances+w.live;
    const last=kept.get(id),stamp=JSON.stringify(running?rows.map(r=>[r.name,r.w,r.l,r.probability]):[(state.competitionSnapshots||[]).length,rows.map(r=>r.name)]);
    if(last?.season===season&&last.stamp===stamp)return last.value;
    const days=api().history?.()||[];
    const chanceOf=withChances&&days.length?g=>{
      const eve=[...days].filter(d=>d.key<g.day).sort((a,b)=>a.key.localeCompare(b.key)).at(-1);if(!eve)return null;
      const model=api().forecast(eve.records);return model[g.home]&&model[g.away]?cvModel.gameChance(model[g.home],model[g.away]):null;
    }:null;
    const value=build({week,games:season.games,names:rows.map(r=>r.name),before:standingsAt(shift(week,-1)),
      after:running?rows.map((r,i)=>({name:r.name,rank:i+1,probability:r.probability})):standingsAt(shift(week,6)),
      chanceOf,trades:state.tradeLedger?.events||[],done:w.live!==week});
    kept.set(id,{season,stamp,value});return value;
  }

  /* ---------- On the page ---------- */

  const logo=(name,size=40)=>{const t=teamByName(name);return t?'<img src="'+esc(logoUrl(t[1]))+'" alt="" width="'+size+'" height="'+size+'" loading="lazy" onerror="this.style.visibility=\'hidden\'">':""};
  const edge=name=>window.cvTeamColours?' style="--tc:'+window.cvTeamColours.mark(name)+'"':"";
  const move=x=>!x.from?"":x.moved>0?'<small class="up">▲ up from '+place(x.from)+'</small>':x.moved<0?'<small class="down">▼ down from '+place(x.from)+'</small>':'<small>same place</small>';

  function cardMarkup(r){
    const names=[r.best,r.worst].filter(Boolean);
    return '<button type="button" class="wk-card" aria-haspopup="dialog"><span><small>WEEKLY RECAP · '+esc(weekLabel(r.week).toUpperCase())+'</small><strong>'+esc(headline(r))+'</strong>'+
      (names.length?'<span class="wk-card-teams">'+names.map((t,i)=>'<span>'+logo(t.name,24)+(i?"Worst":"Best")+": "+esc(nick(t.name))+" "+score(t)+'</span>').join("")+'</span>':"")+'</span><i aria-hidden="true">›</i></button>';
  }
  function sheetMarkup(r,w){
    const i=w.list.indexOf(r.week);
    return '<header><button type="button" data-week="'+esc(w.list[i-1]||"")+'"'+(i>0?"":" disabled")+' aria-label="Week before">‹</button><div><span>'+(r.done?"WEEKLY RECAP":"THIS WEEK SO FAR")+'</span><h2 id="wkTitle">'+esc(weekLabel(r.week,true))+'</h2></div>'+
      '<button type="button" data-week="'+esc(w.list[i+1]||"")+'"'+(w.list[i+1]?"":" disabled")+' aria-label="Week after">›</button><button type="button" data-close aria-label="Close">×</button></header>'+
      '<div class="wk-body"><h3>'+esc(headline(r))+'</h3><p>'+esc(movesLine(r))+'</p>'+
      '<table><thead><tr><th scope="col">#</th><th scope="col">Owner</th><th scope="col">'+(r.done?"The week":"So far")+'</th><th scope="col">Title %</th></tr></thead><tbody>'+
      r.rows.map((x,n)=>'<tr><td>'+(x.rank??n+1)+'</td><th scope="row">'+esc(x.name)+move(x)+'</th><td><b>'+score(x)+'</b></td><td><b>'+(x.title===null?"—":x.title>0&&x.title<1?"&lt;1":x.title.toFixed(0))+'</b>'+(x.change===null?"":'<small class="'+(x.change>0?"up":x.change<0?"down":"")+'">'+changeText(x.change)+'</small>')+'</td></tr>').join("")+'</tbody></table>'+
      '<ul>'+stories(r).map(s=>'<li'+edge(s.team)+'>'+logo(s.team)+'<div><small>'+esc(s.label)+'</small><strong>'+esc(s.title)+'</strong><p>'+esc(s.copy)+'</p></div></li>').join("")+'</ul></div>'+
      '<footer><button type="button" data-share>Share this recap</button></footer>';
  }

  let shown="";
  function sheet(){
    let box=$("wkSheet");if(box)return box;
    box=document.createElement("dialog");box.id="wkSheet";box.className="wk-sheet";box.setAttribute("aria-labelledby","wkTitle");document.body.appendChild(box);
    box.addEventListener("click",e=>{
      if(e.target===box)return box.close();
      const hit=e.target.closest("button");if(!hit)return;
      if("close" in hit.dataset)box.close();
      else if("share" in hit.dataset)void share();
      else if(hit.dataset.week){draw(hit.dataset.week);const again=box.querySelector('[aria-label="'+hit.getAttribute("aria-label")+'"]');(again&&!again.disabled?again:box.querySelector("[data-close]")).focus()}
    });
    box.addEventListener("close",()=>document.documentElement.classList.remove("wk-open"));
    return box;
  }
  function draw(week){
    const box=sheet(),r=recap(week,true);if(!r)return false;
    shown=week;box.innerHTML=sheetMarkup(r,weeks(api().seasonResults()));box.querySelector(".wk-body").scrollTop=0;
    picture=null;painting=paint(r).then(file=>{if(shown===week)picture=file}).catch(()=>{});
    return true;
  }
  function open(week){
    week=week||weeks(api().seasonResults?.()).show;if(!week||!draw(week))return;
    const box=sheet();document.documentElement.classList.add("wk-open");
    if(!box.open)box.showModal();
  }
  function render(){
    const host=$("cvWeekly");if(!host)return;
    const week=weeks(api().seasonResults?.()).show,r=week?recap(week):null,html=r?cardMarkup(r):"";
    if(host.cvHtml!==html){host.cvHtml=html;host.innerHTML=html}
    host.hidden=!html;
  }

  /* ---------- Sharing ---------- */

  // The picture is ready before anyone taps Share, because iPhones only open the
  // share menu straight after a tap.
  let picture=null,painting=null;
  const load=src=>new Promise(done=>{const i=new Image();i.crossOrigin="anonymous";i.onload=()=>done(i);i.onerror=()=>done(null);i.src=src;setTimeout(()=>done(null),6000)});
  async function paint(r){
    const W=1080,list=stories(r).slice(0,4),H=610+r.rows.length*84+list.length*122,c=document.createElement("canvas");c.width=W;c.height=H;
    // A size of its own, so the browser never reuses a copy it may not draw from.
    const logos=await Promise.all(list.map(s=>{const t=teamByName(s.team);return t?load(logoUrl(t[1]).replace(/([wh])=160/g,"$1=168")):null}));
    const x=c.getContext("2d");x.fillStyle="#07131f";x.fillRect(0,0,W,H);
    const text=(s,left,y,size,{weight=400,colour="#fff",align="left",max=W-120}={})=>{x.font=weight+" "+size+"px Arial, sans-serif";x.fillStyle=colour;x.textAlign=align;x.fillText(s,left,y,max);return Math.min(max,x.measureText(s).width)};
    const wrap=(s,y,size,o)=>{x.font=(o.weight||400)+" "+size+"px Arial, sans-serif";let line="";for(const word of s.split(" ")){if(line&&x.measureText(line+" "+word).width>W-120){text(line,60,y,size,o);y+=size*1.25;line=word}else line=line?line+" "+word:word}text(line,60,y,size,o);return y+size*1.25};
    text("COURTVISION WEEKLY RECAP",60,92,28,{weight:700,colour:"#7cc4ff"});text(weekLabel(r.week),W-60,92,28,{weight:700,colour:"#a9c1d4",align:"right"});
    let y=wrap(headline(r),176,56,{weight:800});y=wrap(movesLine(r),y+4,32,{colour:"#cfe0ee"});
    y=Math.max(y+36,392);text("Owner",130,y,26,{colour:"#a9c1d4"});text("The week",760,y,26,{colour:"#a9c1d4",align:"right"});text("Title %",W-60,y,26,{colour:"#a9c1d4",align:"right"});y+=16;
    r.rows.forEach((o,n)=>{
      x.fillStyle="#1f3850";x.fillRect(60,y,W-120,2);const base=y+56;
      text(String(o.rank??n+1),60,base,38,{weight:700,colour:"#a9c1d4"});const wide=text(o.name,130,base,40,{weight:800,max:330});
      if(o.moved)text((o.moved>0?"▲":"▼")+Math.abs(o.moved),150+wide,base-2,28,{weight:700,colour:o.moved>0?"#5fd3a2":"#ff8fa8"});
      text(score(o),760,base,40,{weight:800,align:"right"});
      const c=o.change?(o.change>0?"+":"−")+Math.abs(o.change):"";
      text(o.title===null?"—":o.title>0&&o.title<1?"<1":o.title.toFixed(0),W-60,base,40,{weight:800,align:"right"});
      if(c)text(c,W-140,base-2,28,{weight:700,align:"right",colour:o.change>0?"#5fd3a2":"#ff8fa8"});
      y+=84;
    });
    y+=30;
    list.forEach((s,n)=>{
      x.fillStyle="#0e2438";x.fillRect(60,y,W-120,108);x.fillStyle=window.cvTeamColours?.mark(s.team)||"#338ced";x.fillRect(60,y,10,108);
      if(logos[n])x.drawImage(logos[n],90,y+14,80,80);
      text(s.label.toUpperCase(),194,y+34,22,{weight:700,colour:"#7cc4ff"});text(s.title,194,y+68,34,{weight:800,max:800});text(s.copy,194,y+97,24,{colour:"#a9c1d4",max:800});
      y+=122;
    });
    const out=document.createElement("canvas");out.width=W;out.height=Math.min(H,Math.round(y+30));out.getContext("2d").drawImage(c,0,0);
    const blob=await new Promise(done=>out.toBlob(done,"image/png"));
    return blob?new File([blob],"courtvision-week-"+r.week+".png",{type:"image/png"}):null;
  }
  async function share(){
    const r=recap(shown,true);if(!r)return;
    const words=plainText(r),say=m=>{const b=$("wkSheet")?.querySelector("[data-share]");if(b){b.textContent=m;setTimeout(()=>{if(b.isConnected)b.textContent="Share this recap"},2500)}};
    try{
      if(!picture)await Promise.race([painting,new Promise(done=>setTimeout(done,1500))]);
      if(picture&&navigator.canShare?.({files:[picture]}))return await navigator.share({files:[picture]});
      if(navigator.share)return await navigator.share({text:words});
    }catch(e){if(e?.name==="AbortError")return}
    try{await navigator.clipboard.writeText(words);say("Copied. Paste it in the group chat.")}catch(_){say("Sharing is not available here.")}
  }

  document.addEventListener("click",e=>{if(e.target.closest?.("#cvWeekly .wk-card"))open()});
  window.cvWeekly={render,open,math:{build,weekOf,weekLabel,weeks,headline,movesLine,stories,plainText,paint}};
})();
