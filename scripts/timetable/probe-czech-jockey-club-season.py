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

def parse_season(body, year, today, end, source_url, checked_at):
    page = Page()
    page.feed(body)
    text = ' '.join(' '.join(page.text).split())
    fingerprint = bool(re.search(r'Termínová\s+listina\s+' + str(year) + r'\b', text))
    def is_header(row):
        return len(row) >= 4 and normalized(row[0]) == 'datum' and normalized(row[1]) == 'den' and normalized(row[3]) == 'zavodiste'
    header = any(is_header(row) for row in page.rows)
    rows = []
    invalid_rows = 0
    table_started = False
    for row in page.rows:
        if is_header(row):
            table_started = True
            continue
        if not table_started or not row or not re.fullmatch(r'\d{1,2}\.\d{1,2}\.\d{4}', row[0]):
            continue
        if len(row) < 5 or not row[3]:
            invalid_rows += 1
            continue
        try:
            date = dt.datetime.strptime(row[0], '%d.%m.%Y').date()
        except ValueError:
            invalid_rows += 1
            continue
        if date.year != year:
            invalid_rows += 1
            continue
        rows.append((date, row[3]))
    structure_verified = fingerprint and header and bool(rows) and not invalid_rows
    mapped = [(d, venue(v)) for d,v in rows if venue(v)]
    candidates = {}
    if structure_verified:
        for date, racecourse in mapped:
            if not today <= date < end:
                continue
            iso = date.isoformat()
            racecourse_id = 'czech-republic--' + racecourse
            meeting_id = 'czech-national-' + racecourse + '-' + iso
            candidates[meeting_id] = {
                'meeting_id': meeting_id, 'candidate_id': meeting_id,
                'country_id': 'czech-republic',
                'authority_id': 'czech-racing-calendar',
                'racing_system_id': 'czech-national-calendar-system',
                'date': iso, 'racecourse_id': racecourse_id,
                'timezone': 'Europe/Prague',
                'first_race_time_local': None, 'last_race_time_local': None,
                'timetable_rows': [],
                'evidence': {'official_source_url':source_url, 'observed_at':checked_at},
                'candidate_status':'staging_only_rights_review_required',
            }
    report = {
        'year': year, 'source_url':source_url, 'status':'ok',
        'year_fingerprint':fingerprint, 'table_header':header,
        'dated_row_count':len(rows), 'invalid_rows':invalid_rows,
        'latest_date':max((d for d,v in rows),default=None).isoformat() if rows else None,
        'window_date_venue_rows':len({(d,v) for d,v in rows if today<=d<end}),
        'structure_verified':structure_verified,
        'mapped_date_venue_rows':len(set(mapped)),
        'unknown_venue_labels':dict(Counter(v for d,v in rows if not venue(v))),
        'mapped_window_date_venue_rows':len({(d,v) for d,v in mapped if today<=d<end}),
        'duplicate_date_venue_rows':len(rows)-len(set(rows)),
        'duplicate_normalized_rows':len(mapped)-len(set(mapped)),
        'publication_state':'source_visible_rows' if structure_verified else 'empty_or_unverified',
        'staging_candidate_count':len(candidates),
    }
    return report, list(candidates.values())

def self_test():
    # Synthetic parser tests only; live dates are always derived at runtime.
    date = dt.date(2099,4,1)
    end = date + dt.timedelta(days=30)
    base = '<h2>Termínová listina 2099</h2><table><tr><th>Datum</th><th>Den</th><th>Čas</th><th>Závodiště</th><th>Program</th></tr>'
    row = '<tr><td>02.04.2099</td><td>čt</td><td>14:00</td><td>Praha</td><td>test</td></tr>'
    unknown = row.replace('Praha','Unknown')
    url = ORIGIN+'/index.php?page=1&rok=2099&typ=all&zav=0'
    report, records = parse_season(base+row+row+unknown+'</table>',2099,date,end,url,'synthetic')
    assert report['structure_verified'] and report['duplicate_normalized_rows']==1
    assert report['unknown_venue_labels']=={'Unknown':1} and len(records)==1
    assert records[0]['meeting_id']=='czech-national-chuchle-arena-praha-2099-04-02'
    assert records[0]['first_race_time_local'] is None and records[0]['timetable_rows']==[]
    assert not parse_season(base.replace('2099','2098')+row+'</table>',2099,date,end,url,'synthetic')[1]
    assert not parse_season(base+row.replace('02.04.2099','31.04.2099')+'</table>',2099,date,end,url,'synthetic')[1]
    assert not parse_season(base+row.replace('02.04.2099','02.06.2099')+'</table>',2099,date,end,url,'synthetic')[1]
    assert not parse_season(base+'</table>',2099,date,end,url,'synthetic')[1]
    print('CZECH_SEASON_STAGING_SELF_TEST: pass')

def main():
    self_test()
    today = dt.datetime.now(ZoneInfo('Europe/Prague')).date()
    end = today + dt.timedelta(days=30)
    checked_at = dt.datetime.now(dt.timezone.utc).isoformat()
    years = sorted({(today + dt.timedelta(days=i)).year for i in range(30)})
    robots, status = get(ORIGIN + '/robots.txt')
    if status not in ('ok', 'http_404', 'http_410'):
        print('CZECH_SEASON_PROBE ' + json.dumps({'robots':status,'observations':0}))
        return 1
    rp = urllib.robotparser.RobotFileParser()
    rp.parse((robots or '').splitlines())
    reports, candidates = [], []
    for year in years:
        url = ORIGIN + '/index.php?page=1&rok=' + str(year) + '&typ=all&zav=0'
        if not rp.can_fetch(UA,url):
            reports.append({'year':year,'status':'robots_disallowed'})
            continue
        body, access = get(url)
        if body is None:
            reports.append({'year':year,'source_url':url,'status':access})
            continue
        report, rows = parse_season(body,year,today,end,url,checked_at)
        reports.append(report)
        candidates.extend(rows)
    # Never publish or persist this source's candidate rows until rights review.
    # Only counts are reported. No empty year is asserted as non-running.
    print('CZECH_SEASON_PROBE '+json.dumps({
        'window_start':today.isoformat(),'window_end_exclusive':end.isoformat(),
        'sources':reports,'staging_candidate_count':len({r['meeting_id'] for r in candidates}),
        'rights_status':'REVIEW_REQUIRED','raw_body_retained':False,'production_writes':False,
        'coverage_claim':'none'},ensure_ascii=False))
    return 0 if any(r.get('structure_verified') for r in reports) else 1

if __name__ == '__main__':
    raise SystemExit(main())
