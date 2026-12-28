/* Lightweight, read-only NBA headlines shared with Daily TL:DR. */
(function(){
  "use strict";
  const TTL=5*60*1000;
  let articles=[],last=0,loading=null;
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const sourceName=url=>/^https:\/\/(www\.)?espn\.com\/nba\/story\//i.test(url||'')?'ESPN':/^https:\/\/www\.cbssports\.com\/nba\/news\//i.test(url||'')?'CBS Sports':/^https:\/\/basketball\.realgm\.com\/wiretap\/\d+\//i.test(url||'')?'RealGM':null;
  const clean=a=>a&&typeof a.headline==="string"&&sourceName(a.url);
  function getNews(){
    if(Date.now()-last<TTL)return Promise.resolve(articles);
    if(loading)return loading;
    loading=fetch("/api/nba/news",{credentials:"same-origin"}).then(r=>r.ok?r.json():null).then(async data=>{
      let found=Array.isArray(data?.articles)?data.articles:[];
      // ESPN sometimes refuses the server but not a phone, so fill that gap from here.
      if(!found.some(a=>a.source==="ESPN"))found=found.concat(await window.cvLeagueData?.direct(async(feeds,get)=>feeds.espnNews(await get(feeds.ESPN_NEWS_URL))).catch(()=>[])||[]).sort((a,b)=>Date.parse(b.published)-Date.parse(a.published));
      if(!found.length)throw new Error("News unavailable");
      articles=found.filter(clean).slice(0,100);
      last=Date.now();
      return articles;
    }).catch(()=>{last=0;return articles}).finally(()=>{loading=null});
    return loading;
  }
  function card(a){
    const type=/INJURY|ROSTER/.test(a.category||"")?a.category:"NBA NEWS";
    const date=a.published?new Date(a.published):null;
    const stamp=date&&!isNaN(+date)?date.toLocaleDateString("en-AU",{day:"numeric",month:"short"}):"";
    return '<a class="cv-news-item" target="_blank" rel="noopener noreferrer" href="'+esc(a.url)+'"><span class="cv-news-tag">'+esc(type)+'</span><strong>'+esc(a.headline)+'</strong><small>'+esc(sourceName(a.url))+(stamp?" · "+esc(stamp):"")+' · READ ORIGINAL ↗</small></a>';
  }

  async function team(){
    const el=document.getElementById("cvTeamNews");if(!el)return;
    const name=document.getElementById("mastheadName")?.textContent?.trim()||"";
    if(!document.body.classList.contains("teams-profile-view")||!name){el.innerHTML="";return}
    const list=await getNews();
    if(!document.body.classList.contains("teams-profile-view"))return;
    const teamWords=name.replace(/^(Los Angeles|New York|Golden State|New Orleans|Oklahoma City|Portland|San Antonio|Salt Lake City)\s+/i,"").split(/\s+/);
    const nickname=teamWords[teamWords.length-1]||"";
    const matches=list.filter(a=>(a.headline+" "+(a.summary||"")).toLowerCase().includes(name.toLowerCase())||(nickname.length>3&&(a.headline+" "+(a.summary||"")).toLowerCase().includes(nickname.toLowerCase()))).slice(0,3);
    el.innerHTML='<div class="comp-section-head"><div><span class="comp-section-kicker">NBA WIRE</span><strong>TEAM NEWS & AVAILABILITY</strong></div></div>'+(matches.length?matches.map(card).join(""):'<p class="cv-news-status">No current team-specific headlines in the feed. Injuries are not confirmed unless linked to a dated report.</p>');
  }
  const original=window.openTeamFromHub;
  if(typeof original==="function")window.openTeamFromHub=function(name){original(name);queueMicrotask(team)};
  const originalRefresh=window.refreshCompetitionBoard;
  if(typeof originalRefresh==="function")window.refreshCompetitionBoard=function(force){const result=originalRefresh(force);if(force)last=0;return result};
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&Date.now()-last>TTL)team()});
  const NICKNAMES={"76ers":"76ers|Sixers","Cavaliers":"Cavaliers|Cavs","Mavericks":"Mavericks|Mavs","Timberwolves":"Timberwolves|Wolves","Blazers":"Blazers"};
  const nickname=name=>name.split(" ").at(-1);
  const mentions=(text,name)=>new RegExp("\\b(?:"+(NICKNAMES[nickname(name)]||nickname(name))+")\\b").test(text);
  // The teams a story is about. An opponent ("vs. Magic", "Hawks matchup") is not one of them.
  function relatedTeams(a){
    if(typeof TEAM_DATA==="undefined")return [];
    const headline=String(a.headline||"").replace(/\b(?:[Vv]s\.?|[Vv]ersus|[Aa]gainst|[Aa]t|[Ff]acing|[Ll]oss [Tt]o|[Ww]in [Oo]ver|[Rr]eturn [Tt]o)\s+(?:[Tt]he\s+)?(?:[A-Z0-9][\w']*\s?)+/g," ").replace(/\b(?:Trail )?[A-Z0-9][\w']*\s+(?:matchup|game|clash|contest|rematch|opener)\b/g," ");
    const tags=a.teams||[],index=t=>tags.findIndex(tag=>tag.name?.toLowerCase()===t[0].toLowerCase()||(tag.id&&typeof espnTeamId==="function"&&String(espnTeamId(t[0]))===tag.id));
    const named=TEAM_DATA.filter(t=>mentions(headline,t[0])).sort((x,y)=>headline.search(nickname(x[0]))-headline.search(nickname(y[0])));
    const tagged=TEAM_DATA.filter(t=>index(t)>=0).sort((x,y)=>index(x)-index(y));
    if(named.length)return named.length<=3?named:[];
    if(tagged.length)return tagged.length<=3?tagged.slice(0,1):[];
    // Some reports name only the player. The injury list knows who they play for.
    const club=window.cvLeagueData?.teamOfPlayer(headline);
    return TEAM_DATA.filter(t=>t[0]===club);
  }
  // Only real events get a label. Opinion, quotes, previews, recaps and fantasy tips return null.
  function newsKind(a){
    const h=String(a.headline||"");
    if(/fantasy|betting|\bbets?\b|\bodds\b|mock|rankings?\b|ranking |grad(?:e|es|ing)\b|predict|expert picks|trade ideas|trade targets|winners and losers|highlights|\bbest\b|\bworst\b|gift|\bwhy\b|\bwhat\b|\bhow\b|\bwhich\b|reasons|report card|power \w+|buzz:|rumou?rs:|\breflects?\b|\bresponds?\b|\bresponse\b|\bexplains?\b|\btalks (?:up|about)\b|\bsays?\b|\btells?\b|\bhop(?:es|ing) (?:for|to)\b|\bto play (?:some|more)\b|look(?:s|ing)? back|:\s*['"‘“]/i.test(h))return null;
    if(/\bsuspen(?:d|ds|ded|sion)\b|\bbanned\b/i.test(h))return "SUSPENSION";
    if(/trade request|requests? (?:a )?trade|trade talks|in talks|\bexplor(?:es?|ed|ing)\b|interested in|interest in|could be traded|on the trade block|rumou?r/i.test(h))return "RUMOUR";
    if(/\breturn(?:s|ed|ing)? (?:to|from|for|vs|against|tonight)\b(?! (?:L\.?A|home|court))|\bin return from\b|cleared to (?:play|return)|activated|upgraded to|\breturning on\b|(?:will|to|set to|expected to) (?:return|play(?! (?:some|more|at|as|with|alongside|center|guard|forward)\b)|make (?:his )?(?:season )?debut)\b|season debut|back in (?:the )?lineup/i.test(h)&&!/\bnot (?:expected|cleared|ready)|won't|\bno (?:timetable|return)/i.test(h))return "BACK IN ACTION";
    if(/injur|fractur|\btorn\b|\btear\b|sprain|strain|surgery|concussion|rul(?:e|es|ed|ing) out|\b(?:is |remains |listed )?out (?:for|at least|indefinitely|tonight|vs\.?|against|with)|(?:to|will|could|may|expected to) miss\b|\bmiss(?:es|ing)? (?:time|\w+ (?:games?|weeks?|months?))|sit(?:s|ting)? out|sidelined|questionable|doubtful|won't play|will not play|day-to-day|exits?\b|leaves game|stretcher|helped off/i.test(h))return "INJURY";
    if(/\btrade(?:s|d)?\b|\bacquir(?:e|es|ed)\b/i.test(h)&&!/\bdeadline\b/i.test(h))return "TRADE";
    if(/\b(?:signs?|signed|re-signs?|waives?|waived|released?|releases|claims?|claimed)\b|agree(?:s|d)? to|extension|buyout/i.test(h))return "ROSTER MOVE";
    return null;
  }
  // How much a story could change results, 0 to 100, and whether it is only about one game.
  function severity(a,kind){
    const text=String(a.headline||"")+" "+String(a.summary||"").split(/\.\s/)[0],h=String(a.headline||"");
    if(kind==="INJURY"){
      if(/season.ending|rest of (?:the )?season|out for (?:the )?(?:season|year)|torn (?:acl|achilles)|achilles tear/i.test(text))return {severity:100,oneGame:false};
      if(/surgery|indefinitely|\btorn\b|fractur|\bmonths?\b/i.test(text))return {severity:88,oneGame:false};
      if(/\bweeks?\b|multiple games|\b(?:two|three|four|five|six|seven|eight|nine|ten|\d+)(?: more)? games\b/i.test(text))return {severity:78,oneGame:false};
      if(/\bexit|leaves|stretcher|helped off|carried off/i.test(h))return {severity:66,oneGame:false};
      if(/questionable|day-to-day/i.test(h))return {severity:40,oneGame:true};
      return {severity:58,oneGame:/\bvs\b|against|tonight|matchup|\bgame\b|rul(?:e|es|ed) out|sit(?:s|ting)? out/i.test(h)};
    }
    if(kind==="BACK IN ACTION")return {severity:52,oneGame:false};
    return {severity:{SUSPENSION:80,TRADE:85,"ROSTER MOVE":48,RUMOUR:30}[kind]||0,oneGame:false};
  }
  // Names in a headline, used to spot two reports about the same player.
  function nameWords(a){
    const teams=new Set((typeof TEAM_DATA==="undefined"?[]:TEAM_DATA).flatMap(t=>t[0].split(" ").concat((NICKNAMES[nickname(t[0])]||"").split("|"))));
    return [...new Set(String(a.headline||"").replace(/['’]s?\b/g,"").match(/\b[A-Z][\wÀ-ž-]{3,}/g)||[])].filter(w=>!teams.has(w)&&!/^(?:Sources?|Reports?|Star|Guard|Forward|Center|Coach|Christmas|Day|Game|With|After|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/.test(w));
  }
  window.cvNews={getNews,relatedTeams,newsKind,severity,nameWords,sourceName};
  window.dispatchEvent(new Event('cv-news-ready'));
})();
