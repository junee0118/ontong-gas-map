'use strict';
let selectedFuel = '휘발유';
let fuelStations = {};

function stationRoad(addr) {
  const match = addr.match(/(대덕구|유성구|서구|중구|동구)\s+([^ ,()]+?(?:로|길|대로))\s*(\d+(?:-\d+)?)(?![\d가-힣])/);
  return match ? match.slice(1).join('|') : '';
}

function applyFuelCatalog(merchants, catalog) {
  fuelStations = catalog.stations;
  const display = [], emitted = new Set();
  for (const merchant of merchants) {
    if (merchant.industry !== '주유소') continue;
    const key = stationRoad(merchant.addr), site = catalog.sites[key];
    merchant.cat = '주유소';
    if (!site) { display.push(merchant); continue; }
    if (site.aliases.length && (merchant.cash === 'yes' || site.aliases.some(n => [merchant.name,merchant.originalName,merchant.appName].includes(n)))) continue;
    const group = key + '|' + merchant.cash;
    if (emitted.has(group)) continue;
    emitted.add(group);
    merchant.originalName ||= merchant.name;
    merchant.name = site.name;
    merchant.fuelId = site.id;
    merchant.search += ' ' + site.name.toLowerCase();
    display.push(merchant);
  }
  for (const [key,site] of Object.entries(catalog.sites)) {
    if (!site.aliases.length) continue;
    const [lat,lon] = site.loc;
    display.push({id:'gas-'+key, name:site.name, addr:site.addr, industry:'주유소',cat:'주유소',district:key.split('|')[0],
      cash:'yes',cashSource:'app',cashDate:'2026.11.29',fuelId:site.id,aliases:site.aliases,estimate:site.estimate,
      search:[site.name,...site.aliases,site.addr,'주유소'].join(' ').toLowerCase(),
      x:Number.isFinite(lon)?xOf(lon):null,y:Number.isFinite(lat)?yOf(lat):null});
  }
  return display;
}

function fuelText(record) {
  const price = record?.prices?.[selectedFuel];
  if (!Number.isFinite(price) || price<=0) return selectedFuel+' 가격 미확인';
  const older=record.checked && Date.now()-Date.parse(record.checked)>48*3600000;
  return (older?'과거 가격 · ':'')+selectedFuel+' '+price.toLocaleString('ko-KR')+'원'+' / L';
}

function writeFuel(box, record) {
  box.replaceChildren(node('b',fuelText(record)));
  if (!record?.checked) return;
  const when = new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(record.checked));
  box.append(node('small',(record.daily?'오피넷 일간 자료':'오일나우 조회')+' · '+when+(record.failed?' · 갱신 지연':'')));
}

function fuelLine(m) {
  const box = node('div','','fuel-line');
  if (m.fuelId) box.dataset.fuelId = m.fuelId;
  writeFuel(box, fuelStations[m.fuelId]);
  return box;
}
