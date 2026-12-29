import assert from 'node:assert/strict';
import { resolveQrecRacecourse } from './qatar-qrec-calendar-core.mjs';

// Distinct official seasonal publication, not the blocked live API.
// Probe only; no authentication, alternate hosts, raw retention or publication.
const SOURCE='https://www.qrec.gov.qa/race-calendar-2026-2027';
const ROBOTS='https://www.qrec.gov.qa/robots.txt';
const WEEKDAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

export function parseSeasonSchedule(text,{expectedCount=70}={}){
  const rows=[];
  const pattern=/\b(AL\s+RAYYAN|AL\s+UQDA)\s+.{1,250}?\s+(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)\s+(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(2026|2027)\s+(\d{1,2})(?!\d)/gi;
  for(const m of String(text).replace(/\s+/g,' ').matchAll(pattern)){
    const day=Number(m[3]),month=Number(m[4]),year=Number(m[5]),number=Number(m[6]);
    const dt=new Date(Date.UTC(year,month-1,day)),date=dt.toISOString().slice(0,10);
    if(dt.getUTCMonth()!==month-1||dt.getUTCDate()!==day||WEEKDAYS[dt.getUTCDay()].toLowerCase()!==m[2].toLowerCase()) throw Error('Invalid season row date or weekday');
    if(date<'2026-10-01'||date>'2027-05-31') throw Error('Outside verified season');
    const venue=resolveQrecRacecourse(m[1]);
    if(!venue)throw Error('Unknown venue');
    rows.push({date,meeting_number:number,racecourse_id:venue.id});
  }
  if(rows.length!==expectedCount||!rows.every((r,i)=>r.meeting_number===i+1&&(!i||r.date>=rows[i-1].date))) throw Error('Season sequence incomplete or out of order: '+rows.length);
  if(new Set(rows.map(r=>r.date+'|'+r.racecourse_id)).size!==rows.length) throw Error('Duplicate meeting');
  return rows;
}
const fixture='AL RAYYAN TEST CUP Wednesday 2/12/2026 1 AL UQDA TEST CUP Thursday 3/12/2026 2 AL UQDA TEST CUP Saturday 5/12/2026 3';
assert.equal(parseSeasonSchedule(fixture,{expectedCount:3}).length,3);
assert.throws(()=>parseSeasonSchedule(fixture.replace('Thursday','Friday'),{expectedCount:3}),/weekday/);
assert.throws(()=>parseSeasonSchedule(fixture.replace('2026 2','2026 3'),{expectedCount:3}),/sequence/);
assert.throws(()=>parseSeasonSchedule(fixture,{expectedCount:70}),/incomplete/);
console.log('QREC_SEASON_FIXTURE: pass');

if(process.argv.includes('--live')){
  const fetchPublic=(url,accept)=>fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000),headers:{'user-agent':'WhereHorsesRun-source-verification/1.0',accept}});
  try{
    const robots=await fetchPublic(ROBOTS,'text/plain');
    if(!robots.ok&&robots.status!==404) throw Error('robots unavailable HTTP '+robots.status);
    if(robots.ok){
      const body=await robots.text();
      if(/<html\b/i.test(body)||body.split(/\r?\n/).some(x=>/^\s*Disallow\s*:\s*[^\s#]/i.test(x))) throw Error('robots requires review; no programme request');
    }
    const response=await fetchPublic(SOURCE,'text/html');
    if(!response.ok)throw Error('season programme HTTP '+response.status);
    const html=await response.text();
    const visible=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ');
    const pdfLinks=[...new Set([...html.matchAll(/(?:href|src)\s*=\s*["']([^"']+\.pdf(?:\?[^"']*)?)["']/gi)].map(m=>{try{const u=new URL(m[1],SOURCE);return u.protocol==='https:'&&u.origin===new URL(SOURCE).origin?u.origin+u.pathname:null;}catch{return null;}}).filter(Boolean))];
    console.log('QREC_SEASON_LAYOUT: '+JSON.stringify({http:response.status,content_type:response.headers.get('content-type'),visible_chars:visible.length,season_marker:/Racing Season Program 2026[-–]27/i.test(visible),pdf_links:pdfLinks.slice(0,10)}));
    const rows=parseSeasonSchedule(visible);
    const start=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Qatar',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const end=new Date(Date.parse(start+'T00:00:00Z')+30*86400000).toISOString().slice(0,10);
    const window=rows.filter(r=>r.date>=start&&r.date<end);
    console.log('QREC_SEASON_LIVE: '+JSON.stringify({status:'verified_schedule_only',source:SOURCE,season_count:rows.length,start,end,window_count:window.length,window,raw_body_retained:false}));
  }catch(e){console.log('QREC_SEASON_LIVE: '+JSON.stringify({status:'unverified',source:SOURCE,error:String(e.message)}));process.exitCode=1;}
}
