"""Read-only source feasibility. Do not persist the page or publish observations."""
import datetime as dt
import json
import re
import unicodedata
from collections import Counter
import urllib.request
import urllib.error
import urllib.robotparser
from html.parser import HTMLParser
from zoneinfo import ZoneInfo

ORIGIN = 'https://www.dostihyjc.cz'
UA = 'WhereHorsesRun/1.0 (calendar source feasibility)'
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None
opener = urllib.request.build_opener(NoRedirect())

def get(url):
    try:
        with opener.open(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=15) as response:
            data = response.read(2_000_001)
            if len(data) > 2_000_000:
                return None, 'oversize'
            charset = response.headers.get_content_charset() or 'utf-8'
            return data.decode(charset, 'replace'), 'ok'
    except urllib.error.HTTPError as exc:
        return None, 'http_' + str(exc.code)
    except (OSError, ValueError, LookupError) as exc:
        return None, type(exc).__name__

class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows = []
        self.text = []
        self.row = None
        self.cell = None
    def handle_starttag(self, tag, attrs):
        if tag == 'tr': self.row = []
        if tag in ('td', 'th') and self.row is not None: self.cell = []
    def handle_endtag(self, tag):
        if tag in ('td', 'th') and self.row is not None and self.cell is not None:
            self.row.append(' '.join(' '.join(self.cell).split()))
            self.cell = None
        if tag == 'tr' and self.row is not None:
            self.rows.append(self.row)
            self.row = None
    def handle_data(self, data):
        self.text.append(data)
        if self.cell is not None: self.cell.append(data)

# Normalize only exact venue aliases; unknown labels stay unresolved.
def normalized(value):
    return ' '.join(''.join(c for c in unicodedata.normalize('NFD',value.lower()) if not unicodedata.combining(c)).split())
VENUES = {
    'praha':'chuchle-arena-praha','praha - velka chuchle':'chuchle-arena-praha','velka chuchle':'chuchle-arena-praha',
    'pardubice':'pardubice-racecourse','most':'hipodrom-most','karlovy vary':'karlovy-vary-racecourse',
    'slusovice':'slusovice-racecourse','lysa nad labem':'lysa-nad-labem-racecourse',
    'brno':'brno-dvorska-racecourse','brno-dvorska':'brno-dvorska-racecourse',
    'kolesa':'kolesa-racecourse','netolice':'netolice-racecourse',
}
def venue(value):
    return VENUES.get(normalized(value))
assert venue('Slušovice') == 'slusovice-racecourse'
assert venue('Lysá nad Labem') == 'lysa-nad-labem-racecourse'
assert venue('Praha unknown') is None

today = dt.datetime.now(ZoneInfo('Europe/Prague')).date()
end = today + dt.timedelta(days=30)
years = sorted({(today + dt.timedelta(days=i)).year for i in range(30)})
robots, status = get(ORIGIN + '/robots.txt')
if status not in ('ok', 'http_404', 'http_410'):
    print('CZECH_SEASON_PROBE ' + json.dumps({'robots': status, 'observations': 0}))
    raise SystemExit(1)
rp = urllib.robotparser.RobotFileParser()
rp.parse((robots or '').splitlines())
reports = []
for year in years:
    url = ORIGIN + '/index.php?page=1&rok=' + str(year) + '&typ=all&zav=0'
    if not rp.can_fetch(UA, url):
        reports.append({'year': year, 'status': 'robots_disallowed'})
        continue
    body, access = get(url)
    report = {'year': year, 'source_url': url, 'status': access}
    if body is not None:
        page = Page()
        page.feed(body)
        text = ' '.join(' '.join(page.text).split())
        fingerprint = bool(re.search(r'Termínová\s+listina\s+' + str(year) + r'\b', text))
        header = any(len(row)>=4 and row[0].lower()=='datum' and row[1].lower()=='den' and row[3].lower()=='závodiště' for row in page.rows)
        rows = []
        for row in page.rows:
            if len(row)<5 or not re.fullmatch(r'\d{1,2}\.\d{1,2}\.\d{4}', row[0]):
                continue
            try: date = dt.datetime.strptime(row[0], '%d.%m.%Y').date()
            except ValueError: continue
            if date.year == year and row[3]: rows.append((date, row[3]))
        report.update({'year_fingerprint': fingerprint, 'table_header': header,
                       'dated_row_count': len(rows), 'latest_date': max((d for d,v in rows),default=None).isoformat() if rows else None,
                       'window_date_venue_rows': len({(d,v) for d,v in rows if today<=d<end}),
                       'structure_verified': fingerprint and header and bool(rows),
                       'mapped_date_venue_rows':len({(d,venue(v)) for d,v in rows if venue(v)}),
                       'unknown_venue_labels':dict(Counter(v for d,v in rows if not venue(v))),
                       'mapped_window_date_venue_rows':len({(d,venue(v)) for d,v in rows if venue(v) and today<=d<end}),
                       'duplicate_date_venue_rows':len(rows)-len(set(rows))})
    reports.append(report)
print('CZECH_SEASON_PROBE '+json.dumps({'window_start':today.isoformat(),'window_end_exclusive':end.isoformat(),'sources':reports,'raw_body_retained':False,'production_writes':False},ensure_ascii=False))
# This checks structural feasibility, not production rights or full coverage.
if not any(r.get('structure_verified') for r in reports): raise SystemExit(1)
