
/* CourtVision extra statistics. Read-only, optional feeds; no draft state writes. */
(()=>{
  const esc=v=>String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const table=(head,rows)=>'<table class="cv-extra-table"><thead><tr>'+head.map(x=>'<th scope="col">'+esc(x)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map((x,i)=>i?'<td>'+esc(x)+'</td>':'<th scope="row">'+esc(x)+'</th>').join("")+'</tr>').join("")+'</tbody></table>';
  function lineChart(points,away,home){
    const valid=points.filter(p=>Number.isFinite(p.home)&&Number.isFinite(p.away));
    if(valid.length<2)return "";
    const max=Math.max(5,...valid.map(p=>Math.abs(p.home-p.away))),x=i=>45+i/(valid.length-1)*430,y=n=>110-n/max*75;
    const path=valid.map((p,i)=>x(i)+","+y(p.home-p.away)).join(" ");
    return '<h5>How the game swung</h5><p class="cv-extra-caption">Score margin · above the line favours '+esc(home)+', below favours '+esc(away)+'.</p><svg class="cv-momentum" viewBox="0 0 520 225" role="img" aria-label="Game score margin. Final plotted margin '+(valid.at(-1).home-valid.at(-1).away)+' points for '+esc(home)+'"><line x1="45" y1="110" x2="475" y2="110" class="cv-zero"/><text x="37" y="39" text-anchor="end">+'+max+'</text><text x="37" y="114" text-anchor="end">0</text><text x="37" y="189" text-anchor="end">−'+max+'</text><text x="45" y="215">Start</text><text x="475" y="215" text-anchor="end">Latest</text><polyline class="cv-margin" points="'+path+'"/></svg>';
  }
  function espnGameExtras(data,g){
    if(g.sample||String(g.id).startsWith("demo-"))return "";
    const competitors=data.header?.competitions?.[0]?.competitors||[];
    const home=competitors.find(x=>x.homeAway==="home"),away=competitors.find(x=>x.homeAway==="away");
    const count=Math.max(home?.linescores?.length||0,away?.linescores?.length||0);
    let html='';
    if(count)html+='<h5>Quarter by quarter</h5>'+table(["Period",g.away,g.home],Array.from({length:count},(_,i)=>[i<4?"Q"+(i+1):"OT"+(i-3),away?.linescores?.[i]?.displayValue??away?.linescores?.[i]?.value??"—",home?.linescores?.[i]?.displayValue??home?.linescores?.[i]?.value??"—"]));
    const plays=(data.plays||[]).filter(p=>Number.isFinite(p.homeScore)&&Number.isFinite(p.awayScore));
    if(plays.length)html+=lineChart([{home:0,away:0},...plays.map(p=>({home:p.homeScore,away:p.awayScore}))],g.away,g.home);
    return html;
  }
  window.cvInsights={espnGameExtras};
})();
