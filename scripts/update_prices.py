from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
from pathlib import Path
import re
from urllib.parse import quote, urlsplit
from urllib.request import urlopen

from bs4 import BeautifulSoup

DIST = Path(__file__).resolve().parents[1] / 'site'
BASE = 'https://www.oilnow.co.kr'


def get_station(path):
    with urlopen(BASE + quote(path, safe='/%'), timeout=12) as response:
        soup = BeautifulSoup(response.read(), 'html.parser')
    heading = soup.find('h1')
    address = soup.select_one('img[alt="주소"]')
    prices = {}
    section = soup.find('h2', string='주유 가격')
    if section:
        for label in section.parent.parent.find_all('p'):
            if label.get_text(strip=True) in ('휘발유', '경유'):
                value = label.find_next_sibling('p')
                if value and re.fullmatch(r'[\d,]+원', value.get_text(strip=True)):
                    prices[label.get_text(strip=True)] = int(value.get_text(strip=True)[:-1].replace(',', ''))
    canonical = soup.select_one('link[rel="canonical"]')
    if not heading or not address or not canonical or urlsplit(canonical['href']).path.split('/')[2] != path.split('/')[2]:
        raise ValueError('Station identity unavailable')
    brand = heading.parent.find('img')
    return {'name': heading.get_text(strip=True), 'address': address.parent.get_text(strip=True),
            'brand': brand.get('alt', '') if brand else '', 'prices': prices,
            'checked': datetime.now(timezone.utc).isoformat(timespec='seconds'),
            'neighbors': [a['href'].split('?')[0] for a in soup.select('a[href^="/gas-station/"]')]}



def refresh():
    path = DIST / 'fuel.json'
    catalog = json.loads(path.read_text())
    station_ids = {site['id'] for site in catalog['sites'].values() if site['aliases'] and site.get('id')}
    def fetch(sid):
        try:
            result = get_station(catalog['stations'][sid]['path'])
            if result['prices']:
                return sid, result
        except Exception as error:
            print(f'{sid}: {type(error).__name__}')
        return sid, None
    updated = 0
    with ThreadPoolExecutor(max_workers=3) as pool:
        for sid, result in pool.map(fetch, sorted(station_ids)):
            if result:
                catalog['stations'][sid].update(prices=result['prices'], checked=result['checked'], daily=False)
                updated += 1
    print(f'Updated {updated}/{len(station_ids)} stations')
    if not updated:
        raise SystemExit('No prices available')
    path.write_text(json.dumps(catalog, ensure_ascii=False, separators=(',', ':')))

if __name__ == '__main__':
    refresh()
