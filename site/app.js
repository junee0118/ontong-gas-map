'use strict';
const $ = id => document.getElementById(id);
const cashStates={
 yes:{label:'지급',color:'#18704f'},
 no:{label:'미지급',color:'#a44232'},
 unknown:{label:'미확인',color:'#637084'}
};
const cashKeys=Object.keys(cashStates);
const number = new Intl.NumberFormat('ko-KR');
const map = $('map'), canvas = $('pins'), ctx = canvas.getContext('2d');
const home = [36.351,127.385];
const clamp = (n,min,max) => Math.max(min,Math.min(max,n));
const xOf = lon => (lon+180)/360;
const yOf = lat => (1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2;
let center=[xOf(home[1]),yOf(home[0])], zoom=12, items=[], results=[], chosen=null, drawn=[], page=0, pending=false, loadState='loading';
const screenPixelRatio = () => window.devicePixelRatio || 1;
let baseMap;
function initializeBaseMap(){
  try {
    baseMap=new maplibregl.Map({container:'tiles',style:'https://tiles.openfreemap.org/styles/liberty',center:[home[1],home[0]],zoom:11,interactive:false,attributionControl:false,renderWorldCopies:false,pixelRatio:screenPixelRatio(),canvasContextAttributes:{antialias:true}});
    baseMap.on('render', drawPins);
    baseMap.on('error',()=>{$('tileMsg').hidden=false});
    baseMap.on('idle',()=>{if(baseMap.areTilesLoaded()&&baseMap.queryRenderedFeatures().length)$('tileMsg').hidden=true});
  } catch { $('tileMsg').hidden=false; }
}
initializeBaseMap();
const world=()=>256*2**zoom;
let listTimer,viewSignature='';
function requestDraw(){if(!pending){pending=true;requestAnimationFrame(()=>{pending=false;draw()})}}
function draw(){
  const view=[...center,zoom,map.clientWidth,map.clientHeight].join(',');
  if(view!==viewSignature){viewSignature=view;clearTimeout(listTimer);listTimer=setTimeout(updateVisibleList,120)}
  if(!baseMap){drawPins();return}
  baseMap.resize();
  const lng=center[0]*360-180,lat=Math.atan(Math.sinh(Math.PI*(1-2*center[1])))*180/Math.PI;
  baseMap.jumpTo({center:[lng,lat],zoom:zoom-1});
  baseMap.triggerRepaint();
}
let clusterCache=null;
function clusters(level){
  if(clusterCache?.results===results&&clusterCache.level===level)return clusterCache.groups;
  const size=level>=18?9:level>=16?32:88, scale=256*2**level/size;
  const cells=new Map();
  for(const m of results){
    if(m.x===null)continue;
    const key=Math.floor(m.x*scale)+','+Math.floor(m.y*scale);
    let g=cells.get(key);
    if(!g){g={x:0,y:0,items:[],counts:{yes:0,no:0,unknown:0}};cells.set(key,g)}
    g.x+=m.x;g.y+=m.y;g.items.push(m);g.counts[m.cash]++;
  }
  const groups=Array.from(cells.values());
  for(const g of groups){g.x/=g.items.length;g.y/=g.items.length}
  clusterCache={results,level,groups};
  return groups;
}
function drawPins(){
  const w=map.clientWidth,h=map.clientHeight;
  if(!w||!h)return;
  const camera=baseMap?.getCenter(),level=baseMap?baseMap.getZoom()+1:zoom;
  const s=256*2**level;
  const left=(camera?xOf(camera.lng):center[0])*s-w/2;
  const top=(camera?yOf(camera.lat):center[1])*s-h/2;
  const dpr=screenPixelRatio();
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);canvas.style.width=w+'px';canvas.style.height=h+'px'}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
  const textLayer=document.createDocumentFragment();
  drawn=[];
  for(const group of clusters(Math.floor(level+1e-8))){
    const x=group.x*s-left,y=group.y*s-top;
    if(x< -24||x>w+24||y< -24||y>h+24)continue;
    const n=group.items.length;
    const g={x,y,items:group.items,counts:group.counts,r:n===1?7:Math.min(22,12+Math.log2(n)*1.3)};
    drawn.push(g);
    const statuses=cashKeys.filter(k=>g.counts[k]>0);
    ctx.beginPath();ctx.arc(x,y,g.r,0,2*Math.PI);
    ctx.fillStyle=statuses.length===1?cashStates[statuses[0]].color:'#29413b';
    ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#fff';ctx.stroke();
    if(statuses.length>1){
      let angle=-Math.PI/2;
      // Keep rare statuses visible even in groups of hundreds of merchants.
      const minimumArc=.40,remaining=Math.PI*2-statuses.length*minimumArc;
      for(const k of statuses){
        const end=angle+minimumArc+remaining*g.counts[k]/n;
        ctx.beginPath();ctx.arc(x,y,g.r-3,angle,end);
        ctx.strokeStyle=cashStates[k].color;ctx.lineWidth=5;ctx.stroke();angle=end;
      }
    }
    if(n>1) placeMapText(textLayer,'cluster-count',String(n),x-g.r,y-g.r,2*g.r,2*g.r);
  }
  drawFuelLabels(w,h,textLayer);
  $('mapText').replaceChildren(textLayer);
  if(chosen?.x!=null){
    const x=chosen.x*s-left,y=chosen.y*s-top;
    ctx.beginPath();ctx.arc(x,y,9,0,2*Math.PI);ctx.fillStyle=cashStates[chosen.cash].color;ctx.fill();
    ctx.lineWidth=2;ctx.strokeStyle='white';ctx.stroke();ctx.beginPath();ctx.arc(x,y,12,0,2*Math.PI);
    ctx.strokeStyle='#173d34';ctx.stroke();
  }
}
function placeMapText(layer,cls,text,x,y,w,h){
  const label=node('span',text,cls);
  Object.assign(label.style,{left:Math.round(x)+'px',top:Math.round(y)+'px',width:Math.ceil(w)+'px',height:Math.ceil(h)+'px'});
  layer.append(label);
}
function drawFuelLabels(w,h,textLayer){
  const boxes=drawn.map(g=>({x:g.x-g.r,y:g.y-g.r,w:2*g.r,h:2*g.r}));
  const labels=drawn.map(g=>{
    const prices=g.items.map(m=>fuelStations[m.fuelId]).filter(r=>r && Date.now()-Date.parse(r.checked)<48*3600000)
      .map(r=>r.prices?.[selectedFuel]).filter(p=>Number.isFinite(p)&&p>0);
    return {g,price:Math.min(...prices)};
  }).filter(l=>Number.isFinite(l.price)).sort((a,b)=>a.price-b.price);
  ctx.font='bold 13px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
  for(const {g,price} of labels){
    const text=(g.items.length>1?'최저 ':'')+number.format(price)+'원';
    const width=Math.ceil(ctx.measureText(text).width)+16,height=24;
    for(const [x,y] of [[g.x-width/2,g.y-g.r-height-2],[g.x-width/2,g.y+g.r+2],[g.x+g.r+2,g.y-height/2],[g.x-g.r-width-2,g.y-height/2]]){
      if(x<0||y<0||x+width>w||y+height>h||boxes.some(b=>x<b.x+b.w+1 && x+width+1>b.x && y<b.y+b.h+1 && y+height+1>b.y))continue;
      g.label={x,y,w:width,h:height};boxes.push(g.label);
      placeMapText(textLayer,'price-label',text,x,y,width,height);break;
    }
  }
}
function onMap(x,y){return [center[0]+(x-map.clientWidth/2)/world(),center[1]+(y-map.clientHeight/2)/world()]}
function bound(){center=[clamp(center[0],xOf(127.18),xOf(127.57)),clamp(center[1],yOf(36.51),yOf(36.18))]}
function setZoom(next,x=map.clientWidth/2,y=map.clientHeight/2){const anchor=onMap(x,y);zoom=clamp(next,10,19);center=[anchor[0]-(x-map.clientWidth/2)/world(),anchor[1]-(y-map.clientHeight/2)/world()];bound();requestDraw()}
function resetView(){center=[xOf(home[1]),yOf(home[0])];const compact=map.clientWidth<550||map.clientHeight<420;
  zoom=(compact?11:12)+(window.matchMedia('(max-width:700px), (pointer:coarse) and (max-height:550px)').matches?1:0);requestDraw()}
$('home').onclick=resetView;$('plus').onclick=()=>setZoom(zoom+1);$('minus').onclick=()=>setZoom(zoom-1);
map.onkeydown=e=>{if(e.target!==map)return;
  if(e.key==='+'||e.key==='=')setZoom(zoom+1);else if(e.key==='-')setZoom(zoom-1);else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){center[0]+=((e.key==='ArrowRight')-(e.key==='ArrowLeft'))*80/world();center[1]+=((e.key==='ArrowDown')-(e.key==='ArrowUp'))*80/world();bound();requestDraw()}else return;e.preventDefault()};
const xy=e=>{const r=map.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]};
canvas.addEventListener('wheel',e=>{e.preventDefault();const px=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?map.clientHeight:1);if(px)setZoom(zoom-clamp(px/540,-0.28,0.28),...xy(e))},{passive:false});
const pointers=new Map();let start=null,hasMoved=false,pinchDist=0;
const distance=()=>{const [a,b]=Array.from(pointers.values());return Math.hypot(a[0]-b[0],a[1]-b[1])};
canvas.onpointerleave=()=>{$('groupHint').hidden=true};
canvas.onpointerdown=e=>{$('groupHint').hidden=true;const pt=xy(e);pointers.set(e.pointerId,pt);canvas.setPointerCapture(e.pointerId);if(pointers.size===1){start=pt;hasMoved=false}else if(pointers.size===2){hasMoved=true;pinchDist=distance()}};
canvas.onpointermove=e=>{const prev=pointers.get(e.pointerId);if(!prev){
    if(e.pointerType==='mouse'){
      const [x,y]=xy(e),g=groupAt(x,y),hint=$('groupHint');
      hint.hidden=!g||g.items.length<2;
      if(!hint.hidden){
        hint.textContent=breakdown(g);
        hint.style.left=clamp(x+14,4,Math.max(4,map.clientWidth-hint.offsetWidth-4))+'px';
        hint.style.top=clamp(y+14,4,Math.max(4,map.clientHeight-hint.offsetHeight-4))+'px';
      }
    }
    return;
  }const p=xy(e);pointers.set(e.pointerId,p);
  if(pointers.size===2){const d=distance();if(pinchDist&&d>0&&Math.abs(Math.log2(d/pinchDist))>.006){const [a,b]=Array.from(pointers.values());setZoom(zoom+Math.log2(d/pinchDist),(a[0]+b[0])/2,(a[1]+b[1])/2);pinchDist=d}return}
  if(start&&Math.hypot(p[0]-start[0],p[1]-start[1])>3)hasMoved=true;
  if(hasMoved){center=[center[0]-(p[0]-prev[0])/world(),center[1]-(p[1]-prev[1])/world()];bound();requestDraw()}};
canvas.onpointerup=e=>{if(pointers.size===1&&!hasMoved)hit(...xy(e));pointers.delete(e.pointerId)};
canvas.onpointercancel=e=>{pointers.delete(e.pointerId);hasMoved=true};
function groupAt(x,y){return drawn.findLast(g=>Math.hypot(x-g.x,y-g.y)<=g.r+4 || (g.label && x>=g.label.x && x<=g.label.x+g.label.w && y>=g.label.y && y<=g.label.y+g.label.h))}
function breakdown(g){
  return cashKeys.filter(k=>g.counts[k]).map(k=>cashStates[k].label+' '+number.format(g.counts[k])+'곳').join(' · ');
}
function hit(x,y){
  const g=groupAt(x,y);
  if(!g){dismiss();return}
  if(g.items.length===1){showPlace(g.items[0],false);return}
  function zoomToGroup(){
    const total=g.items.reduce((sum,m)=>[sum[0]+m.x,sum[1]+m.y],[0,0]);
    center=total.map(value=>value/g.items.length);setZoom(Math.min(19,zoom+2));dismiss();
  }
  const mixed=cashKeys.filter(k=>g.counts[k]).length>1;
  if(zoom<19&&!mixed){zoomToGroup();return}
  chosen=null;requestDraw();
  const pop=popup();pop.append(node('strong','이 위치의 가맹점 '+number.format(g.items.length)+'곳'),node('p',breakdown(g)));
  if(zoom<19){
    const b=node('button','이 위치 확대','nearby');b.onclick=zoomToGroup;pop.append(b);return;
  }
  for(const m of g.items){
    const b=node('button',m.name+' · '+cashStates[m.cash].label,'nearby');
    b.onclick=()=>showPlace(m,false);pop.append(b);
  }
}
function node(tag,text,cls){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n}
function dismiss(){$('groupHint').hidden=true;chosen=null;$('popup').hidden=true;document.querySelector('.item.chosen')?.classList.remove('chosen');requestDraw()}
function popup(){$('groupHint').hidden=true;const pop=$('popup');pop.replaceChildren();pop.hidden=false;const close=node('button','×');close.setAttribute('aria-label','닫기');close.onclick=dismiss;pop.append(close);return pop}
const naverPlaceByRoad = {
  "대덕구|갑천도시고속도로|1084": "1735480556",
  "대덕구|동서대로|1811": "1076273074",
  "대덕구|산업단지로|107": "30938813",
  "대덕구|산업단지로|112": "20302211",
  "대덕구|신탄진로756번길|2": "13217066",
  "대덕구|신탄진로|383": "2033725942",
  "대덕구|신탄진로|386": "1896895303",
  "대덕구|신탄진로|519": "13222947",
  "대덕구|신탄진로|533": "33687473",
  "대덕구|아리랑로|135": "20301343",
  "대덕구|아리랑로|73": "13277334",
  "대덕구|오정로|53": "20302054",
  "대덕구|한밭대로|1036": "13277339",
  "대덕구|한밭대로|1180": "1822898701",
  "동구|계족로|126": "1091723606",
  "동구|대전로|264": "1395432014",
  "동구|대전로|287": "13285663",
  "동구|동대전로|118": "13219982",
  "동구|동대전로|253": "2024504915",
  "동구|동서대로|1627": "1197939556",
  "동구|동서대로|1664": "1890537780",
  "동구|산내로|562": "13207398",
  "동구|새울로|38": "13189759",
  "동구|우암로|247": "13189768",
  "동구|우암로|316": "950308570",
  "동구|우암로|365": "1785976030",
  "동구|은어송로|38": "13314239",
  "동구|중앙로|280": "1454077794",
  "서구|계룡로|344": "20302368",
  "서구|계백로|1176": "1642071934",
  "서구|괴정로|113": "36997929",
  "서구|구봉로|208": "1260400926",
  "서구|대덕대로|384": "13186834",
  "서구|동서대로|1068": "20301375",
  "서구|배재로|210": "1988927024",
  "서구|유등로|659": "1899817592",
  "유성구|계백로|139": "13278081",
  "유성구|계백로|324": "1031656935",
  "유성구|계백로|87": "13314318",
  "유성구|대덕대로|938": "2018214721",
  "유성구|유성대로654번길|1": "35608388",
  "유성구|유성대로654번길|32": "13278075",
  "유성구|유성대로|1495": "1466979671",
  "유성구|유성대로|1647": "2032031022",
  "유성구|테크노중앙로|139": "20300436",
  "유성구|학하서로|111": "515825242",
  "유성구|현충원로|177": "13186838",
  "유성구|현충원로|201": "2024352874",
  "중구|계룡로|756": "20301338",
  "중구|대전천서로|757": "20302117",
  "중구|대종로|103": "1117905922",
  "중구|대종로|166": "13270826",
  "중구|대흥로|80": "20300675",
  "중구|동서대로|1183": "1218083233",
  "중구|문화로|35": "13278201",
  "중구|보문로|117": "1963260748",
  "중구|보문산로|353": "1510217949",
  "중구|보문산로|86": "358789830",
  "동구|대전로|292": "1790828586",
  "대덕구|동서대로|1787": "2014594922",
  "대덕구|한밭대로|1186": "1080337760",
  "동구|삼정로|418": "13189561",
  "동구|옥천로|355-3": "1032877860",
  "동구|새울로|22": "16017505",
  "서구|계룡로|202": "1425980143",
  "서구|도솔5길|5": "13221880",
  "서구|변동로|114": "1198910221",
  "유성구|월드컵대로289번길|42": "15942554",
  "중구|문화로|97": "1209847444"
};
function showPlace(m,pan){chosen=m;if(pan&&m.x!==null){center=[m.x,m.y];zoom=17}requestDraw();
  document.querySelector('.item.chosen')?.classList.remove('chosen');$('m-'+m.id)?.classList.add('chosen');
  const p=popup();p.append(node('span','캐시백 '+cashStates[m.cash].label,'cash-tag '+m.cash),node('small',m.industry||m.cat),node('strong',m.name),node('p',m.addr));if(m.originalName)p.append(node('p','결제 가맹점명 · '+m.originalName));if(m.estimate)p.append(node('p','대략 위치 · '+m.estimate));if(m.x===null)p.append(node('p','위치 좌표 미확인'));
  if(m.cashSource==='app'){
    if(m.appName)p.append(node('p','앱 상호명 · '+m.appName));
    if(m.cashOrigin==='app-only')p.append(node('p','앱 가맹점 목록에서 추가한 업소'));
  }
  if(m.cat==='주유소'){
    p.append(fuelLine(m));
    const station=fuelStations[m.fuelId];
    if(station){const ref=node('a','오일나우 유가 확인 ↗');ref.href='https://www.oilnow.co.kr'+station.path;ref.target='_blank';ref.rel='noopener';p.append(ref);}
  }
  const placeId=naverPlaceByRoad[stationRoad(m.addr)];
  if(placeId){
    const link=node('a','네이버지도에서 보기 ↗');
    link.href='https://m.place.naver.com/place/'+placeId+'/home';
    link.target='_blank';link.rel='noopener';
    if(p.lastElementChild?.tagName==='A')p.append(document.createTextNode(' · '));
    p.append(link);
  }
}
let visibleItems=[];
function appendPage(){const el=$('list');el.querySelector('.more')?.remove();const end=Math.min(visibleItems.length,page+75);
 for(;page<end;page++){const m=visibleItems[page],b=node('button','','item');b.id='m-'+m.id;b.append(node('span','캐시백 '+cashStates[m.cash].label,'cash-tag '+m.cash),node('small',(m.industry||m.cat)+(m.estimate?' · 대략 위치':'')),node('strong',m.name),node('span',m.addr));if(m.cat==='주유소')b.append(fuelLine(m));b.onclick=()=>showPlace(m,true);el.append(b)}
 if(page<visibleItems.length){const b=node('button','더 보기','more');b.onclick=appendPage;el.append(b)}}
function filter(){if(loadState!=='ready')return;const q=$('query').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
 const groups=new Set();
 const matching=items.filter(m=>m.cash==='yes'&&q.every(t=>m.search.includes(t)));
 // The app may show one store for several registrations at the same address.
 results=matching.filter(m=>{if(!m.cashGroup)return true;if(groups.has(m.cashGroup))return false;groups.add(m.cashGroup);return true});dismiss();updateVisibleList();requestDraw()}
function updateVisibleList(){
 if(loadState!=='ready')return;
 const halfX=map.clientWidth/(2*world()),halfY=map.clientHeight/(2*world());
 visibleItems=results.filter(m=>m.x!==null&&Math.abs(m.x-center[0])<=halfX&&Math.abs(m.y-center[1])<=halfY);
 $('summary').textContent='현 지도 '+number.format(visibleItems.length)+'곳';
 $('list').replaceChildren();$('list').scrollTop=0;page=0;
 if(visibleItems.length)appendPage();else{
   const msg='현재 범위에 캐시백 지급으로 확인된 주유소가 없어요.';
   $('list').append(node('p',msg,'empty'));
 }
}
function fitResults(){
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const m of results){if(m.x===null)continue;minX=Math.min(minX,m.x);minY=Math.min(minY,m.y);maxX=Math.max(maxX,m.x);maxY=Math.max(maxY,m.y)}
  if(!Number.isFinite(minX))return;
  const sx=Math.max(120,map.clientWidth-70)/Math.max(maxX-minX,.000001),sy=Math.max(80,map.clientHeight-70)/Math.max(maxY-minY,.000001);
  zoom=clamp(Math.floor(Math.log2(Math.min(sx,sy)/256)),10,17);center=[(minX+maxX)/2,(minY+maxY)/2];bound();requestDraw();
}
const fuelButtons=$('fuelSwitch').querySelectorAll('button');
for(const button of fuelButtons) button.onclick=()=>{
  selectedFuel=button.textContent;
  for(const option of fuelButtons) option.setAttribute('aria-pressed',String(option===button));
  for(const box of document.querySelectorAll('.fuel-line')) writeFuel(box,fuelStations[box.dataset.fuelId]);
  requestDraw();
};
$('query').oninput=filter;
$('query').onkeydown=e=>{if(e.key==='Enter'){fitResults();e.target.blur()}};
new ResizeObserver(requestDraw).observe(map);resetView();
async function load(){try{
 const response=await fetch('gas-merchants.json');if(!response.ok)throw Error(response.status);const data=await response.json();
 items=data.rows.filter(r=>r[2]==='주유소').map(([name,addr,industry,cat,lat,lon,estimate,originalName,cashback,cashGroup,cashSource,cashDate,cashOrigin,appName],id)=>{const coords=typeof lat==='number'&&typeof lon==='number'&&lat>36.1&&lat<36.6&&lon>127.1&&lon<127.7;return {id,name,cashGroup,cashSource,cashDate,cashOrigin,appName,cash:cashSource==='app'&&(cashback==='yes'||cashback==='no')?cashback:'unknown',originalName,addr,industry,estimate,cat:cat||'기타',district:(addr||'').match(/(?:^|\s)(대덕구|유성구|서구|중구|동구)(?=\s|$)/)?.[1],search:[name,originalName,appName,addr,industry,cat].join(' ').toLowerCase(),x:coords?xOf(lon):null,y:coords?yOf(lat):null}});
 const fuelResponse=await fetch('fuel.json',{cache:'no-cache'});if(!fuelResponse.ok)throw Error(fuelResponse.status);
 items=applyFuelCatalog(items,await fuelResponse.json());
 const checked=items.filter(m=>m.cash==='yes').map(m=>Date.parse(fuelStations[m.fuelId]?.checked)).filter(Number.isFinite);
 const date=checked.length?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'numeric',day:'numeric'}).format(Math.max(...checked)):'미확인';
 $('fuelDate').textContent='기름값 확인일 · '+date;
 loadState='ready';filter()
 }catch{loadState='error';$('summary').textContent='가맹점 자료를 불러오지 못했어요.';const b=node('button','다시 시도','more');b.onclick=()=>{b.remove();load()};$('list').append(b)}}
load();
