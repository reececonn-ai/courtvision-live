/* Keeps every phone on the newest version, so nobody has to refresh by hand.
   version.txt changes with every release. When someone comes back to the page
   after a break and it has changed, the page reloads itself. */
(()=>{
  "use strict";
  const MINUTE=60000,AWAY=5*MINUTE,CHECK=15*MINUTE;
  let mine=null,hiddenAt=0,checkedAt=0,touchedAt=Date.now(),busy=false;

  const current=()=>fetch("/version.txt",{cache:"no-store",signal:AbortSignal.timeout(8000)}).then(r=>r.ok?r.text():"").then(t=>/^[0-9a-f]{12}$/.test(t.trim())?t.trim():null).catch(()=>null);
  // Never interrupt someone who is typing, building a trade or whose change is still being saved.
  function safe(){
    const field=document.activeElement?.matches?.("input,textarea,select"),screen=document.body.dataset.screen;
    if(field||screen==="tradeScreen"||document.querySelector(".modal.open"))return false;
    try{return cvSyncReady&&!cvSyncInFlight&&!cvSyncTimer&&cvSharedKey()===cvSyncedKey}catch(_){return false}
  }
  async function check(back){
    if(busy||document.hidden)return;
    if(!back&&Date.now()-checkedAt<CHECK)return;
    busy=true;checkedAt=Date.now();
    const newest=await current();busy=false;
    if(!newest)return;
    if(!mine){mine=newest;return}
    // Left open on a desk or TV: wait until nobody has touched it for a while.
    if(newest!==mine&&safe()&&(back||Date.now()-touchedAt>3*MINUTE))api.reload();
  }
  const api=window.cvAppUpdate={check,reload:()=>location.reload(),_test:{set:v=>{mine=v},safe}};
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden){hiddenAt=Date.now();return}
    const away=hiddenAt?Date.now()-hiddenAt:0;hiddenAt=0;
    if(away>AWAY)void check(true);
  });
  for(const kind of ["pointerdown","keydown","scroll"])addEventListener(kind,()=>{touchedAt=Date.now()},{passive:true,capture:true});
  setInterval(()=>void check(false),MINUTE);
  addEventListener("load",()=>void check(true),{once:true});
})();
