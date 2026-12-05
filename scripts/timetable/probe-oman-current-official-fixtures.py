import urllib.request, urllib.error, urllib.robotparser, json, re, datetime
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse
from zoneinfo import ZoneInfo

# Independent first-party pages only. No legacy API, alternate host, or retry.
ORIGINS = {
    'https://rhrc.om': ['/Fixture.aspx','/ar/Calendar.aspx'],
    'https://oerf.om': ['/ar'],
}
UA = 'WhereHorsesRun/1.0 (calendar source feasibility)'
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None
opener = urllib.request.build_opener(NoRedirect())
def fetch(url):
    try:
        with opener.open(urllib.request.Request(url, headers={'User-Agent':UA}), timeout=15) as res:
            data=res.read(2000001)
            if len(data)>2000000: return None,'oversize'
            return data.decode('utf-8','replace'),'ok'
    except urllib.error.HTTPError as exc:
        return None,'http_'+str(exc.code)
    except (OSError, ValueError) as exc:
        return None,type(exc).__name__

class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts=[]; self.links=[]; self.hidden=0
    def handle_starttag(self,tag,attrs):
        if tag in ('script','style'): self.hidden+=1
        if tag=='a':
            href=dict(attrs).get('href')
            if href: self.links.append(href)
    def handle_endtag(self,tag):
        if tag in ('script','style') and self.hidden: self.hidden-=1
    def handle_data(self,data):
        if not self.hidden: self.parts.append(data.strip())
def inspect(body,url):
    page=Page(); page.feed(body)
    text=' '.join(page.parts)
    today=datetime.datetime.now(ZoneInfo('Asia/Muscat')).date()
    dates=set()
    for m in re.finditer(r'(?<!\d)(\d{1,2})[/-](\d{1,2})[/-](20\d{2})(?!\d)',text):
        try: dates.add(datetime.date(int(m[3]),int(m[2]),int(m[1])))
        except ValueError: pass
    for m in re.finditer(r'(?<!\d)(20\d{2})-(\d{2})-(\d{2})(?!\d)',text):
        try: dates.add(datetime.date(int(m[1]),int(m[2]),int(m[3])))
        except ValueError: pass
    # Date tokens alone do not establish racing or venue identity.
    # No observations emitted from generic calendar text.
    links=[]
    for href in page.links:
        target=urljoin(url,href)
        if urlparse(target).netloc!=urlparse(url).netloc: continue
        if re.search(r'term|privacy|policy|copyright|شروط|خصوصية',target,re.I):
            links.append(target)
    return {'visible_date_count':len(dates),
      'latest_visible_date':max(dates).isoformat() if dates else None,
      'window_date_tokens':sum(today<=d<today+datetime.timedelta(days=30) for d in dates),
      'flat_racing_cue':bool(re.search(r'horse racing|flat racing|race calendar|سباقات الخيل|سباق الخيل',text,re.I)),
      'rahba_cue':bool(re.search(r'al[\s-]*rahba|الرحبة',text,re.I)),
      'terms_link_count':len(set(links)),
      'explicit_meeting_identity_verified':False}
results=[]
for origin, paths in ORIGINS.items():
    robots,status=fetch(origin+'/robots.txt')
    if status not in ('ok','http_404','http_410'):
        results.append({'origin':origin,'robots':status,'pages':[]}); continue
    rp=urllib.robotparser.RobotFileParser()
    rp.parse((robots or '').splitlines())
    pages=[]
    for path in paths:
        url=origin+path
        if not rp.can_fetch(UA,url):
            pages.append({'url':url,'status':'robots_disallowed'}); continue
        body,status=fetch(url)
        row={'url':url,'status':status}
        if body is not None: row.update(inspect(body,url))
        pages.append(row)
    results.append({'origin':origin,'robots':status if robots is None else 'ok','pages':pages})
print('OMAN_SOURCE_PROBE '+json.dumps({'sources':results,'production_writes':False,'raw_body_retained':False,'recovery_verified':False},ensure_ascii=False))
# This reconnaissance cannot satisfy a release gate.
raise SystemExit('No verified date/venue observations; do not treat probe as recovery')
