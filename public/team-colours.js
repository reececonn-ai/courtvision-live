/* One colour for each team that is easy to see on the dark pages.

   Plenty of NBA colours are black or navy, which vanish on this background. This
   uses the team's first colour when it stands out, then its second one, and if
   neither does it brightens the first. It only ever marks a team: an edge, a bar
   or the top of that team's own page. Words keep their normal colour. */
(()=>{
  "use strict";
  const PAGE=[11,26,42],ENOUGH=3; // 3:1 is the accessibility standard for shapes
  const parts=hex=>[1,3,5].map(i=>parseInt(String(hex).slice(i,i+2),16));
  const light=rgb=>rgb.map(v=>(v/=255)<=.03928?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
  const contrast=rgb=>{const a=light(rgb),b=light(PAGE);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
  const colourful=rgb=>Math.max(...rgb)-Math.min(...rgb)>=60;
  // The same colour, only brighter.
  function brighten(rgb){
    const top=Math.max(...rgb);if(top<30)return [255,255,255];
    let c=rgb.map(v=>v*255/top),best=c;
    for(let k=top/255;k<=1;k+=.02){best=c.map(v=>v*k);if(contrast(best)>=ENOUGH)return best}
    for(let mix=.04;mix<1;mix+=.04){best=c.map(v=>v+(255-v)*mix);if(contrast(best)>=ENOUGH)return best}
    return best;
  }
  const hex=rgb=>"#"+rgb.map(v=>Math.round(v).toString(16).padStart(2,"0")).join("");
  function readable(first,second){
    const a=parts(first),b=parts(second);
    if(contrast(a)>=ENOUGH)return hex(a);
    if(contrast(b)>=ENOUGH&&(colourful(b)||!colourful(a)&&Math.max(...a)<30))return hex(b);
    return hex(brighten(a));
  }
  const kept={};
  function mark(name){
    if(kept[name])return kept[name];
    const t=typeof TEAM_DATA==="undefined"?null:TEAM_DATA.find(t=>t[0]===name);
    return t?kept[name]=readable(t[2],t[3]):"#6e8aa3";
  }
  // The other team colour where it can be seen too, for the top of a team's page.
  function second(name){
    const t=TEAM_DATA.find(t=>t[0]===name),first=mark(name);if(!t)return first;
    return [t[3],t[2]].map(c=>hex(parts(c))).find(c=>c!==first&&contrast(parts(c))>=ENOUGH)||first;
  }
  // The team's own first colour, dark enough for white words to sit on.
  function deep(name){
    const t=TEAM_DATA.find(t=>t[0]===name);let c=parts(t?t[2]:"#12283d");
    while(light(c)>.06)c=c.map(v=>v*.94);
    return hex(c);
  }
  // A bar split into pieces, one for each team. parts: [[team,size],...]
  const bar=(list,cls="")=>'<i class="tc-bar'+(cls?" "+cls:"")+'" aria-hidden="true">'+list.filter(x=>x[1]>0).map(([name,size])=>'<i style="flex-grow:'+size+';background:'+mark(name)+'"></i>').join("")+'</i>';
  window.cvTeamColours={mark,second,deep,bar,readable,contrast:c=>contrast(parts(c))};
})();
