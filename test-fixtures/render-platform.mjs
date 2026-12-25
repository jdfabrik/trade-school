// Renders charts with TradingView's open-source engine, with exact ground truth.
// Needs lightweight-charts installed somewhere: LWC_DIR=/that/folder node test-fixtures/render-platform.mjs <out dir> <how many> <seed>
import {readFileSync,writeFileSync} from "node:fs"; import {createRequire} from "node:module";
const outDir=process.argv[2], N=+process.argv[3], SEED=+(process.argv[4]||1), DEG=process.argv[5]!=="clean";
const {chromium}=createRequire("/Users/jamesfabrikant/drberwald/package.json")("playwright-core");
const sharp=createRequire(import.meta.url)("sharp");
let s=SEED*7919; const R=()=>{s=(s+0x6d2b79f5)>>>0;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;}; const pick=a=>a[Math.floor(R()*a.length)];
const lib=readFileSync(process.env.LWC_DIR+"/node_modules/lightweight-charts/dist/lightweight-charts.standalone.production.js","utf8");
const SIZES=[[1280,720,1],[1440,820,2],[900,480,1],[1100,640,1.5],[390,640,3],[414,560,2]];
const BASES=[["AAPL",187,2],["F",11.4,2],["SPY",512,2],["EURUSD",1.0842,4],["NQ1!",18250,2],["BTCUSD",61240,1],["TSLA",242,2],["AMD",98,2]];
const KINDS=["titles","position","lefttags","panel","none","position","titles"];
const b=await chromium.launch(); const truth=[];
for(let i=0;i<N;i++){const [w,h,dpr]=SIZES[i%SIZES.length],[sym,base,dec]=pick(BASES),kind=KINDS[i%KINDS.length],dark=R()<.6,long=R()<.6,hasT=R()<.8,seed=Math.floor(R()*1e9);
 const p=await b.newPage({viewport:{width:w,height:h},deviceScaleFactor:dpr});await p.setContent(`<body style="margin:0;background:${dark?"#131722":"#fff"}"><div id=c style="position:relative;width:${w}px;height:${h}px"></div>`);await p.addScriptTag({content:lib});
 const t=await p.evaluate(async a=>{const {w,h,sym,base,dec,kind,dark,long,hasT,seed}=a;let s=seed;const R=()=>{s=(s+0x6d2b79f5)>>>0;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};
  const L=LightweightCharts,el=document.getElementById("c"),fg=dark?"#b2b5be":"#131722",grid=dark?"#1e222d":"#e8eaf0",up="#089981",dn="#f23645";
  const ch=L.createChart(el,{width:w,height:h,layout:{background:{color:dark?"#131722":"#ffffff"},textColor:fg,fontSize:12,attributionLogo:false},grid:{vertLines:{color:grid},horzLines:{color:grid}},timeScale:{timeVisible:true}});
  const n=w<500?55:Math.floor(w/11),vol=base*.0016,bars=[];let c=base;for(let i=0;i<n;i++){const o=c;c=o+(R()-.49)*vol*2;const r=x=>+x.toFixed(dec);bars.push({time:1765000000+i*300,open:r(o),high:r(Math.max(o,c)+R()*vol),low:r(Math.min(o,c)-R()*vol),close:r(c)});}
  const min=10**-dec,se=ch.addSeries(L.CandlestickSeries,{upColor:up,downColor:dn,borderVisible:false,wickUpColor:up,wickDownColor:dn,priceFormat:{type:"price",precision:dec,minMove:min},lastValueVisible:R()<.8,priceLineVisible:R()<.7});se.setData(bars);
  const hi=Math.max(...bars.map(b=>b.high)),lo=Math.min(...bars.map(b=>b.low)),rg=hi-lo,rr=x=>+x.toFixed(dec);
  const entry=rr(lo+rg*(.35+R()*.3)),risk=rg*(.1+R()*.18),mult=.8+R()*1.6,d=long?1:-1,stop=rr(entry-d*risk),target=hasT?rr(entry+d*risk*mult):null;
  ch.timeScale().fitContent();
  const marks=[entry,stop,...(target!==null?[target]:[])];se.applyOptions({autoscaleInfoProvider:o=>{const r=o();if(r&&r.priceRange){r.priceRange.minValue=Math.min(r.priceRange.minValue,...marks);r.priceRange.maxValue=Math.max(r.priceRange.maxValue,...marks);}return r;}});
  const fmt=x=>x.toFixed(dec);
  if(kind==="titles"){const N=[["Entry","Stop","Target"],["ENTRY","SL","TP"],["Avg price","Stop loss","Take profit"]][Math.floor(R()*3)];const pl=(p,c,t)=>se.createPriceLine({price:p,color:c,lineWidth:1,lineStyle:2,axisLabelVisible:true,title:t});pl(entry,"#2962ff",N[0]);pl(stop,dn,N[1]);if(target!==null)pl(target,up,N[2]);}
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const y=p=>se.priceToCoordinate(p),axisW=ch.priceScale("right").width(),pw=w-axisW,add=(css,txt="")=>{const e=document.createElement("div");e.style.cssText="position:absolute;z-index:5;font-family:Arial;"+css;e.textContent=txt;el.append(e);return e;};
  add(`left:10px;top:8px;font-size:14px;color:${fg};font-weight:600`,`${sym} · 5 · NASDAQ`);
  let tr=target;
  if(kind==="position"){if(tr===null)tr=rr(entry+d*risk);const x0=pw*(.35+R()*.2),x1=pw*(.75+R()*.15),box=(a,b,c)=>{const t=Math.min(y(a),y(b)),hh=Math.abs(y(a)-y(b));add(`left:${x0}px;width:${x1-x0}px;top:${t}px;height:${hh}px;background:${c}`)};box(entry,tr,"rgba(8,153,129,.2)");box(entry,stop,"rgba(242,54,69,.2)");add(`left:${x0}px;width:${x1-x0}px;top:${y(entry)-.5}px;height:1px;background:#787b86`);}
  if(kind==="lefttags"){const tg=(p,c,t)=>{add(`left:0;width:${pw}px;top:${y(p)-.5}px;border-top:1px dashed ${c}`);add(`left:6px;top:${y(p)-9}px;height:18px;line-height:18px;padding:0 6px;font-size:11px;font-weight:700;background:${c};color:#fff`,`${t} ${fmt(p)}`)};tg(entry,"#2962ff","ENTRY");tg(stop,dn,"STOP");if(target!==null)tg(target,up,"TARGET");}
  let size=null;if(kind==="panel"){size=[50,100,150,240,1200][Math.floor(R()*5)];const e=add(`left:${Math.max(8,pw-220)}px;top:44px;width:200px;padding:8px;font-size:12px;line-height:19px;background:${dark?"#1e222d":"#f8f9fd"};color:${fg};border:1px solid ${grid}`);e.innerHTML=[["Side",long?"BUY":"SELL"],["Qty",size.toLocaleString("en-US")],["Entry",fmt(entry)],["Stop",fmt(stop)],...(target!==null?[["Target",fmt(target)]]:[])].map(r=>`<div style="display:flex;justify-content:space-between"><span>${r[0]}</span><span>${r[1]}</span></div>`).join("");}
  const none=kind==="none";
  return {kind,dec,direction:kind==="panel"||kind==="position"?(long?"long":"short"):null,entry:none?null:entry,stop:none?null:stop,target:none?null:tr,size,scale:[[y(entry)/h,entry],[y(stop)/h,stop]],px:Math.abs((entry-stop)/(y(entry)-y(stop)))};
 },{w,h,sym,base,dec,kind,dark,long,hasT,seed});
 let buf=await p.screenshot(),deg="none";await p.close();
 if(DEG){deg=pick(["none","none","jpeg60","shrink70","shrink55"]);if(deg==="jpeg60")buf=await sharp(await sharp(buf).jpeg({quality:60}).toBuffer()).png().toBuffer();if(deg.startsWith("shrink"))buf=await sharp(buf).resize(Math.round(w*dpr*(+deg.slice(6))/100)).png().toBuffer();}
 const name=`${String(i).padStart(3,"0")}-${kind}`;writeFileSync(`${outDir}/${name}.png`,buf);truth.push({name,symbol:sym,w,h,dpr,dark,deg,...t});}
writeFileSync(`${outDir}/truth.json`,JSON.stringify(truth,null,1));await b.close();console.log(truth.length,"charts");
