/* 重算 fresh.js：每家店最後一次「真的有人確認過」的月份。大約一年跑一次就好。
   用法：node tools/fresh.js              （從 OpenStreetMap 抓全台灣的店，約 2 分鐘）
         node tools/fresh.js 店家.json     （用已經存好的店家資料） */
const fs=require('fs'),path=require('path'),MONTHS=36,UA={'User-Agent':'eat-this-fresh'};
const F='["amenity"~"^(restaurant|fast_food|cafe|food_court)$"]["name"]';
const BOX=['21.8,119.9,25.4,122.2','23.1,119.3,23.9,119.9','24.35,118.15,24.55,118.55','25.9,119.85,26.4,120.55']; // 本島、澎湖、金門、馬祖
const wait=n=>new Promise(r=>setTimeout(r,n)),digits=s=>(s||'').replace(/\D/g,'');
const shopName=g=>(g.name||'').replace(/[\s()（）·・\-]/g,'').toLowerCase();
/* 這些有變，才算有人看過這家店；只改地址、網址、分類、翻譯不算 */
const KEYS=['check_date','check_date:opening_hours','opening_hours:check_date','survey:date','disused:name','internet_access','wheelchair','payment:cash','indoor_seating','outdoor_seating','air_conditioning','level'];
const sig=g=>JSON.stringify([shopName(g),g.amenity,digits(g.opening_hours),digits(g.phone||g['contact:phone']).slice(-8),...KEYS.map(k=>g[k]||'')]);

async function shops(){
  const q=`[out:json][timeout:240][maxsize:1000000000];(${BOX.map(b=>`nwr${F}(${b});`).join('')});out meta;`;
  for(let k=0;k<6;k++){
    try{const r=await fetch('https://overpass-api.de/api/interpreter',{method:'POST',headers:UA,body:new URLSearchParams({data:q})});const j=JSON.parse(await r.text());if(j.remark||j.elements.length<30000)throw Error(j.remark||'太少');return j}
    catch(e){console.log('地圖伺服器忙，等一下再試：',String(e.message).slice(0,60));await wait(15000*(k+1))}
  }
  throw Error('抓不到店家');
}
async function versions(type,want){
  for(let k=0;k<5;k++){
    try{
      const r=await fetch(`https://api.openstreetmap.org/api/0.6/${type}s.json?${type}s=${want.join(',')}`,{headers:UA,signal:AbortSignal.timeout(60000)});
      if(r.status===404){if(want.length<2)return[];const h=want.length>>1;return[...await versions(type,want.slice(0,h)),...await versions(type,want.slice(h))]}
      if(!r.ok)throw Error(r.status);return(await r.json()).elements;
    }catch{await wait(2000*2**k)}
  }
  throw Error('查不到修改紀錄');
}
(async()=>{
  const j=process.argv[2]?JSON.parse(fs.readFileSync(process.argv[2],'utf8')):await shops(),L=j.elements;
  const at=j.osm3s.timestamp_osm_base.slice(0,10),d=new Date(at);d.setMonth(d.getMonth()-MONTHS);const cut=d.toISOString().slice(0,7);
  const count={};for(const e of L)if(e.version>1)count[e.changeset]=(count[e.changeset]||0)+1;
  const seen=new Map(),todo={node:[],way:[],relation:[]};
  for(const e of L){if(e.timestamp<cut)continue;if(e.version===1)seen.set(e,e.timestamp);else todo[e.type].push({e,cur:e,v:e.version-1})}
  for(const type of Object.keys(todo))for(let q=todo[type];q.length;){
    const next=[],B=[];for(let i=0;i<q.length;i+=450)B.push(q.slice(i,i+450));
    const run=async()=>{for(let b;b=B.shift();){
      const got=new Map((await versions(type,b.map(x=>x.e.id+'v'+x.v))).map(o=>[o.id+'v'+o.version,o]));
      for(const x of b){
        const o=got.get(x.e.id+'v'+x.v);
        if(!o?.tags){if(--x.v>0)next.push(x);continue}
        if(!(count[x.cur.changeset]>=100)&&sig(o.tags)!==sig(x.cur.tags)){seen.set(x.e,x.cur.timestamp);continue}
        if(o.timestamp<cut)continue;
        if(o.version===1){seen.set(x.e,o.timestamp);continue}
        x.cur=o;x.v=o.version-1;next.push(x);
      }}};
    await Promise.all([run(),run()]);q=next;
  }
  const by={};for(const[e,t]of seen)((by[t.slice(0,7)]??={})[e.type[0]]??=[]).push(e.id);
  const g=Object.fromEntries(Object.entries(by).sort().map(([m,o])=>[m,Object.entries(o).sort().map(([k,a])=>k+':'+a.sort((x,y)=>x-y).map((x,i)=>(i?x-a[i-1]:x).toString(36)).join(',')).join(';')]));
  fs.writeFileSync(path.join(__dirname,'..','fresh.js'),`/* 店家資料 © OpenStreetMap contributors，由 tools/fresh.js 產生 */\nwindow.FRESH=${JSON.stringify({at,g})};\n`);
  console.log(`${at}：${L.length} 家店，${seen.size} 家在 ${cut} 以後有人確認過`);
})();
