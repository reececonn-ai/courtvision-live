/* CourtVision season model: team strength, win projections and title odds.

   How it works
   - Each team starts at its preseason win line. Every game played adds evidence,
     and after about 11 games results count for more than the preseason line.
   - The evidence is average scoring margin, which predicts future wins better
     than the win-loss record. Without margins it falls back to the record.
   - Beating strong teams counts for more, and the games still to play are the
     real ones: an easy run home is worth more wins than a hard one.
   - We never know a team's true strength exactly, so that doubt is included.
     Leaving it out is what made the old title odds far too confident.

   Tested on 10 past NBA seasons (300 team-seasons) with 600 pretend leagues.
   About 38% into a season:       old model        this model
     favourite: said and won      71% / 56%        63% / 61%
     error score, lower is better 1.237            0.989
     winners picked, single game  63.9%            66.3%                       */
(() => {
  const GAMES=82;
  const GAME_SPREAD=13;        // points a single result typically strays from true strength
  const RECORD_SPREAD=17.1;    // the same, when only wins and losses are known
  const WIN_PCT_PER_POINT=.0292;
  const LINE_WINS_PER_POINT=2.6;
  const PRESEASON_DOUBT=4;     // points of doubt in a preseason line
  const DRIFT=2;               // points a team can change over a full season (injuries, trades)
  const OPPONENT_SPREAD=4.5;   // how much opponents vary in strength
  const HOME_POINTS=2.3;
  const DRAWS=12000;

  // Every 2026-27 regular season game in tip-off order, two letters each: home
  // then away, from the alphabetical team list (A = Atlanta ... 3 = Washington).
  // The NBA Cup final is left out because it does not count in the standings.
  const LETTERS="ABCDEFGHIJKLMNOPQRSTUVWXYZ0123";
  const FIXTURES=
    "IBTW0UVA3QPRCD1EO2SLKGNJYXMZWFUHQEBTDALGVR31PI0K2SJONMZYDPFCWQE3G0AKHSXJ2NCLTVR1UMWIZOD3FRBEPGQLUXKA2OHJBCTI0ZNYAPF3IDLW"+
    "1VETQKRJSH20GUMNAFSZYO3DBECIWT1VPLGKRMJNXH2YDWSAOZQF0RKUVBLCJMN1FUDILATCV3WEGZOSRQKB02HYJXM1NPIW3ABQCDTEOLS2UFKRH1XY0GZN"+
    "MPXVJPA3DBFWG2OUQ1SRNYZ0LHACFTU3JVXKY0EWINR2GCQBMSZPANDFI31OGLKHX0JSTQWBXM2PZVYUL3TF1BE0OHQNSC2VKJYUW13IRGXDLTVQPFEASOK2"+
    "0JZYMUSHFGPIOCREWLXNMD20BG1T3KQAZUBVFE3OCWPKRYSJHX1TRY0IM2NDFOLKPQVWCE13SIUAGJHBN2ZXOJQYRT0MADCVFLI1E3US2XHKNZWQTYGMRO0S"+
    "ZBAIPU3VEH2GTLJBDOWYLU1QRCEFSXKMN2Z0VI3BHGWPDETFUROMQCKXJZY0TPIQLW1CBAROXG0N2HMSYJ3VDCELQUKWFPON0B2XIVTA1HYSJMZRD3IHCUKN"+
    "GBQ0ZSFLWOPAETK1XMJ2YRIOWHBDGVQTSNUCAL01XZMRP3EFY2AWG0IBYOKX2QFVT3RMUNHZLP1DECSJABO0DTVE3LWICSPFQ1GYXUJHN2ZRMKOQ3DWVFJPT"+
    "XR2HYACBU1LIEK0MZSD1ICVWB3EPGQOJKTXA2RNSF0YHB3DMIXLJVFCG10E2OPSTUZKQRNLYWGHADU3T1JB2CVIFPMOKQXRNSZ0EDYAVGEHNC31KOXF2PZAU"+
    "S0BIQJMLDWFTVZCYPERXSO0QNLMH31UIJGAIVD3FBYC0PET2WKO1QRSUXLNHZGMJT0BPNWRUJH3YAD2LCSV1EIGXMOKUF3PDTCVQZ2IY0AHLJRMWNO1SBFXJ"+
    "HRAEDVLMGPO0UQYCZWNKIS13EBXW2TJKD0AQFMLVRHZCSNUPXT30IV1MQWKG2BDFHTLRSPAGENU2JCXZYBHIQDVO1N3MKFR0UZLEWASGXB2CYTDAF1VM3NPO"+
    "EQKRHXZIC2WUSY0LJTALDHVF3UCP1RGYQMKOJINBZEWP3R12SV0OGXNIZTFHCKLQJEYDMBA0I2PSVU1WOGXEZDLC3ATHBKRFMNPC1IW3OGQH2EJZYVAFBTLQ"+
    "1XUKJDYN0SIGWCTPERHO2DNVZMAJLX1PQFU2K3YZMVWRBCTGOFKIHDS03LE1UY2ZPJHVNQFIAW3BTROKGUMXVJWL1EPYGDH2ZNAYCEBLT1RKSUXO2M0PZQBW"+
    "CFH3JNATDKVYILSGUOX20RJQNZM3EWC1BDPAGFHQ0YX2N3IRVKTMJUB1DVWMCPEGORSFHZIALETX0K2QY3NUFIWZBMCX1G0DKSRHYJLNTAVE3ZSWUO2JQP1F"+
    "BXCMGIKVRDPWUHJ0L3FSQATN2OIZVC1BRXUEDNHYGKA3WSCTLPQO2FJ0IEVSPDBNG1HUM0YRITLAOWXFK2MJ3SCNDBPQT1EU0VHGYFZRABDJWIHMXKULG2RP"+
    "OYC3FV1QES0NZXAHIJR2GM1DWBUTZKAPLSWC3EOYQVXNF1BHCRTDEJG0QZUY2KMIASLF3PBJOVXINMDQL2WTGYKZHEU0AXVP3C1FBROMSKNHLZDGYIUWV03Q"+
    "TJAZB1FXPCKHSMYEDRGWP03XJLOTUV2IFQA1NEYSMKD1FQITVGWX3PCAO0H2UBJSZLMER0OBNKYLFZIPVDCWTUEAQ3SXJGM2BF1ARL0OKDHNYG23IUECOZTW"+
    "XS0HGNL1VADZRBTQKPMYFWIES2KJHCX3LBVNP1TOGJQIURZ3YMAEWDP1Q2KSXCH0FYVLWNAOGTJ3ZUMCIBV21YSQXRK0PLEDFA32OSNUZMBWHREY0TJKNCLD"+
    "W2PXOARSUGZHMKVXCQIFEBGO03JYDSPV1U2KRAYHZJMTDLIQBO0WACEXG3NTMFBUQPS12ZHJNFAVICKLDXEOGSRWYMTBU01IZFHPR3NJW1CLEVOXGA3TBZLI"+
    "QVSRUDK0JFYNMHWETZUGKC2AJONXYPL13WBVQISD0CHF2RMO1ZSK0GJYNAXPT3VHFEIDOUQLMABSCZ21XYPHW0NGFKVLEZODQ3RIJAMGCBTSPN2WY1XUDILO"+
    "3HB0TKEVRGJWXUZAMQFNIKL0CHP2OEJ1DTGSRVUMXQYWI0A23JPBEMYQZ1VTCOKND23GSBRUX1HWARFPIMCJELQG0XZHDPLBVTON2UYKAMI1WJ3ECFQSRZ0X"+
    "GHYKFBLVTDUN3WBPCTRJEIGZQD1AKOXHY2M0USV3WAQCFDIPGR1LKEMXHO2YZJTBN0FCVPS3DL1WATOIQE0ZHS2UNGMRJXILVB1C0FEDO3KZNRYGPWQTHM2S"+
    "UJABDCLFTIV1P3EQUJKY0H2MNRXOZGBQC1FAPVTLWD3ISEGORK0YHUJ2MZNX";
  const pairs=text=>Array.from({length:text.length/2},(_,i)=>[LETTERS.indexOf(text[2*i]),LETTERS.indexOf(text[2*i+1])]);
  const SEASON=pairs(FIXTURES);

  const density=x=>.3989423*Math.exp(-x*x/2);
  function below(x){
    const t=1/(1+.2316419*Math.abs(x));
    const p=density(x)*t*(.3193815+t*(-.3565638+t*(1.781478+t*(-1.821256+t*1.330274))));
    return x>0?1-p:p;
  }

  // records: {team:{w,l,margin?}}   lines: {team:preseason wins}
  // Returns {team:{rating,doubt,expected,variance,left},...}. Rating is points per
  // game better than an average team; expected is wins at the end of the season.
  function teams(records,lines,season=SEASON){
    const names=Object.keys(lines).sort(),size=names.length||1;
    const line=n=>Number.isFinite(lines[n])?lines[n]:GAMES/2;
    const meanLine=names.reduce((s,n)=>s+line(n),0)/size;
    const list=names.map(n=>{
      const r=records?.[n]||{},w=Number(r.w)||0,l=Number(r.l)||0,played=w+l,hasMargin=Number.isFinite(r.margin);
      const spread=(hasMargin?GAME_SPREAD:RECORD_SPREAD)**2,before=1/PRESEASON_DOUBT**2,start=(line(n)-meanLine)/LINE_WINS_PER_POINT;
      return {w,l,played,left:Math.max(0,GAMES-played),start,before,spread,rating:start,doubt:1/(before+played/spread),
        points:hasMargin?r.margin*played:(w-played/2)/WIN_PCT_PER_POINT,met:[],count:0,wins:0,slope:0,flips:0};
    });
    // A team's first games in fixture order are the ones it has played.
    const toPlay=[],usable=size===30&&season.length>0;
    if(usable)for(const [h,a] of season){
      const home=list[h],away=list[a],homeDone=home.count++<home.played,awayDone=away.count++<away.played;
      if(homeDone&&awayDone){home.met.push(a);home.points-=HOME_POINTS;away.met.push(h);away.points+=HOME_POINTS}
      else toPlay.push([h,a]);
    }
    // Strength depends on opponents' strength, so settle them all together.
    for(let pass=0;pass<(usable?12:1);pass++)for(const t of list){
      const faced=t.met.reduce((s,o)=>s+list[o].rating,0)*(t.met.length?t.played/t.met.length:0);
      t.rating=(t.start*t.before+(t.points+faced)/t.spread)*t.doubt;
    }
    const mean=list.reduce((s,t)=>s+t.rating,0)/size,change=DRIFT**2*list.reduce((s,t)=>s+t.left,0)/(GAMES*size);
    for(const t of list){t.rating-=mean;t.unsure=t.doubt+change}
    const games=[];
    for(const [h,a] of toPlay){
      const home=list[h],away=list[a],gap=home.rating-away.rating+HOME_POINTS;
      const win=below(gap/Math.sqrt(GAME_SPREAD**2+home.unsure+away.unsure)),slope=density(gap/GAME_SPREAD)/GAME_SPREAD;
      home.wins+=win;away.wins+=1-win;
      for(const t of [home,away]){t.slope+=slope;t.flips+=win*(1-win);t.ahead=(t.ahead||0)+1}
      games.push([names[h],names[a],win*(1-win)]);
    }
    const out={};
    list.forEach((t,i)=>{
      let win,flips,slope;
      if(t.ahead){const scale=t.left/t.ahead;win=t.wins/t.ahead;flips=t.flips*scale;slope=t.slope*scale}
      else{
        const spread=Math.sqrt(GAME_SPREAD**2+OPPONENT_SPREAD**2);
        win=below(t.rating/Math.sqrt(spread**2+t.unsure));flips=t.left*win*(1-win);slope=t.left*density(t.rating/spread)/spread;
      }
      out[names[i]]={w:t.w,l:t.l,left:t.left,rating:t.rating,doubt:t.doubt,expected:t.w+t.left*win,variance:flips+slope**2*t.unsure};
    });
    Object.defineProperty(out,"toPlay",{value:games}); // hidden from loops over teams
    return out;
  }

  // Add up one owner's teams. When two of them still play each other, exactly one
  // win is certain, so those games add no uncertainty.
  function squad(forecast,names){
    const own=new Set(names);let expected=0,variance=0,left=0;
    for(const n of names){const t=forecast[n];if(t){expected+=t.expected;variance+=t.variance;left+=t.left}}
    for(const [h,a,swing] of forecast.toPlay||[])if(own.has(h)&&own.has(a))variance-=2*swing;
    return {expected,variance:Math.max(0,variance),left};
  }

  // Chance the home team wins, from two results of teams().
  function gameChance(home,away){
    return below((home.rating-away.rating+HOME_POINTS)/Math.sqrt(GAME_SPREAD**2+home.doubt+away.doubt));
  }

  // The same random draws are used every time, so odds only move when results do.
  const columns=[];
  function column(i){
    if(columns[i])return columns[i];
    let a=(0x9e3779b9^Math.imul(i+1,0x85ebca6b))>>>0;
    const next=()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
    const c=new Float32Array(DRAWS);
    for(let k=0;k<DRAWS;k+=2){
      let u=0;while(!u)u=next();
      const size=Math.sqrt(-2*Math.log(u)),angle=2*Math.PI*next();
      // Mirrored pairs keep the average of every column at exactly zero.
      c[k]=size*Math.cos(angle);c[k+1]=-c[k];
    }
    return columns[i]=c;
  }

  // owners: [{expected,variance,games}], in the same order every time. The title
  // goes to the best final win rate, like the competition table. Returns percentages.
  function titleOdds(owners){
    const wins=new Float64Array(owners.length);
    if(!owners.length)return [];
    const mean=owners.map(o=>o.expected/(o.games||1)),sd=owners.map(o=>Math.sqrt(Math.max(0,o.variance))/(o.games||1));
    const draws=owners.map((_,i)=>column(i));
    for(let k=0;k<DRAWS;k++){
      let best=-1,shared=1,who=0;
      for(let i=0;i<owners.length;i++){
        const x=mean[i]+sd[i]*draws[i][k];
        if(x>best+1e-9){best=x;who=i;shared=1}
        else if(Math.abs(x-best)<=1e-9)shared++;
      }
      if(shared===1){wins[who]++;continue}
      for(let i=0;i<owners.length;i++)if(Math.abs(mean[i]+sd[i]*draws[i][k]-best)<=1e-9)wins[i]+=1/shared;
    }
    return [...wins].map(w=>w/DRAWS*100);
  }

  // How often each owner finishes in each place (percentages, first place first),
  // and the final win rate that takes the title half the time. Same draws as titleOdds.
  function finishOdds(owners){
    const n=owners.length,places=owners.map(()=>new Array(n).fill(0)),best=new Float64Array(DRAWS);
    if(!n)return {places,mark:null};
    const mean=owners.map(o=>o.expected/(o.games||1)),sd=owners.map(o=>Math.sqrt(Math.max(0,o.variance))/(o.games||1));
    const draws=owners.map((_,i)=>column(i)),order=owners.map((_,i)=>i),rate=new Float64Array(n);
    for(let k=0;k<DRAWS;k++){
      for(let i=0;i<n;i++)rate[i]=mean[i]+sd[i]*draws[i][k];
      order.sort((a,b)=>rate[b]-rate[a]||a-b);
      for(let p=0;p<n;){ // owners dead level share the places between them
        let q=p+1;while(q<n&&rate[order[p]]-rate[order[q]]<=1e-9)q++;
        for(let a=p;a<q;a++)for(let b=p;b<q;b++)places[order[a]][b]+=1/(q-p);
        p=q;
      }
      best[k]=rate[order[0]];
    }
    best.sort();
    return {places:places.map(row=>row.map(c=>c/DRAWS*100)),mark:(best[DRAWS/2-1]+best[DRAWS/2])/2};
  }

  window.cvModel={teams,squad,gameChance,titleOdds,finishOdds,GAMES,fixtures:SEASON};
})();
