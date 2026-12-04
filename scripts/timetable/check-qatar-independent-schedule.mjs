import fs from 'node:fs';
import assert from 'node:assert/strict';
// Independent editorial schedule, NOT an official QREC observation.
// Only date and physical venue are extracted. No publication or raw retention.
const source='https://alraedracing.com/en/calendar/?venue=Al+Rayyan';
const origin='https://alraedracing.com';
const terms=origin+'/en/terms-and-conditions/';
const venueId='qatar--al-rayyan-racecourse';
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export function parseVisibleCalendar(html,year,month){
  const visible=String(html).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&middot;|&#183;/gi,'·').replace(/\s+/g,' ');
  const monthLabel=new Intl.DateTimeFormat('en',{month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(year,month-1,1)));
  if(!new RegExp('\\b'+monthLabel+'\\s*'+year+'\\b','i').test(visible))throw Error('Unverified visible month');
  const rows=new Map();
  const pattern=new RegExp('\\b(\\d{1,2})\\s+'+months[month-1]+'\\b\\s+.{1,200}?\\bQatar\\s*·\\s*Al Rayyan\\b','gi');
  for(const m of visible.matchAll(pattern)){
    const day=Number(m[1]);
    if(day<1||day>new Date(Date.UTC(year,month,0)).getUTCDate())throw Error('Invalid calendar day');
    const date=[year,String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
    rows.set(date,{date,racecourse_id:venueId});
  }
  if(!rows.size)throw Error('No independently visible date/venue rows');
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export function findGaps(rows,publicMeetings,start,end){
  const known=new Set(publicMeetings.filter(r=>r.country_id==='qatar').map(r=>r.date+'|'+r.racecourse_id));
  return rows.filter(r=>r.date>=start&&r.date<end&&!known.has(r.date+'|'+r.racecourse_id));
}
const sample='December 2026 <p>9 Dec Brooq Cup Qatar · Al Rayyan</p><p>23 Dec Muaither Cup Qatar · Al Rayyan</p><p>31 Dec End of Year Cup Qatar · Al Rayyan</p>';
const rows=parseVisibleCalendar(sample,2026,12);
assert.deepEqual(rows.map(r=>r.date),['2026-12-09','2026-12-23','2026-12-31']);
assert.equal(findGaps(rows,[{country_id:'qatar',date:'2026-12-09',racecourse_id:venueId}],'2026-12-05','2027-01-04').length,2);
assert.throws(()=>parseVisibleCalendar(sample,2027,12),/month/);
console.log('QATAR_INDEPENDENT_FIXTURE: pass');
if(process.argv.includes('--live')){
  const request=(url,accept)=>fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000),headers:{'user-agent':'WhereHorsesRun-source-verification/1.0',accept}});
  try{
    const robots=await request(origin+'/robots.txt','text/plain');
    if(!robots.ok&&robots.status!==404)throw Error('robots HTTP '+robots.status);
    if(robots.ok){const txt=await robots.text();if(/<html\b/i.test(txt)||txt.split(/\r?\n/).some(s=>/^\s*Disallow\s*:\s*[^\s#]/i.test(s)))throw Error('robots requires review');}
    const response=await request(source,'text/html');
    if(!response.ok)throw Error('calendar HTTP '+response.status);
    const html=await response.text();
    const visible=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/\s+/g,' ');
    console.log('QATAR_INDEPENDENT_LAYOUT: '+JSON.stringify({http:response.status,bytes:html.length,visible_chars:visible.length,title: /Horse Racing Calendar/i.test(visible),month:/December\s*2026/i.test(visible),season:/2026\s*\/\s*2027/.test(visible),venue:/Al Rayyan/i.test(visible),upcoming:/Upcoming Race Meetings/i.test(visible),framework:/__NEXT_DATA__|__next_f|data-reactroot/i.test(html)}));
    const observed=parseVisibleCalendar(html,2026,12);
    const publicList=JSON.parse(fs.readFileSync('data/generated/timetable/public/meeting-list.json','utf8'));
    const missing=findGaps(observed,publicList.meetings,'2026-12-05','2027-01-04');
    console.log('QATAR_INDEPENDENT_GAP_AUDIT: '+JSON.stringify({status:'independent_crosscheck_only',source,terms,observed,missing,raw_body_retained:false,coverage_claim:'positive_visible_rows_only',official_acquisition_success:false}));
  }catch(e){console.log('QATAR_INDEPENDENT_GAP_AUDIT: '+JSON.stringify({status:'unverified',source,error:String(e.message),official_acquisition_success:false}));process.exitCode=1;}
}
