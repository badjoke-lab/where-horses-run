import { deriveBestAvailableRank } from './best-available-rank.mjs';
import { classifyAcquisitionCompletion } from './acquisition-completion.mjs';

export const THAILAND_TIMEZONE='Asia/Bangkok';
export const THAILAND_AUTHORITY_ID='rbsc';
export const THAILAND_SYSTEM_ID='thailand-rbsc-system';
export const THAILAND_SOURCE_ID='rbsc-racing-calendar';
export const THAILAND_SOURCE_URL='https://www.rbsc.org/racing/';
export const THAILAND_RACECOURSE_ID='thailand--royal-bangkok-sports-club-racecourse';

const MONTHS=Object.freeze({
  january:'01',february:'02',march:'03',april:'04',may:'05',june:'06',
  july:'07',august:'08',september:'09',october:'10',november:'11',december:'12'
});

function decodeHtml(v){
  return String(v??'')
    .replace(/&nbsp;|&#160;/gi,' ')
    .replace(/&amp;/gi,'&')
    .replace(/&quot;/gi,'"')
    .replace(/&#39;|&apos;/gi,"'")
    .replace(/&#x([0-9a-f]+);/gi,(_,c)=>String.fromCodePoint(Number.parseInt(c,16)))
    .replace(/&#(\d+);/g,(_,c)=>String.fromCodePoint(Number(c)));
}
export function visibleText(html){
  return decodeHtml(String(html??''))
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ')
    .replace(/<[^>]+>/g,' ')
    .replace(/\s+/g,' ')
    .trim();
}
const pad=v=>String(Number(v)).padStart(2,'0');

// A successful HTTP status can still contain only a tiny placeholder rather
// than the official racing calendar. This is missing source content, not
// evidence that RBSC has no upcoming meetings or that its dates changed.
export function isRbscIncompleteResponse(html){
  if(typeof html!=='string'||!html.trim()) return true;
  const text=visibleText(html);
  return text.length<80&&!/\bUPCOMING\s+RACE\s+DAYS\b|\bRACING\s+CALENDAR\s+20\d{2}\b/i.test(text);
}

export function parseRbscRacingCalendarPage(html,{sourceUrl=THAILAND_SOURCE_URL}={}){
  if(typeof html!=='string'||!html.trim()) throw new Error('RBSC racing HTML must be non-empty');
  const text=visibleText(html);
  // RBSC replaced the full-year "RACING CALENDAR 2026" block with a
  // rolling "UPCOMING RACE DAYS" list on its official racing page.
  // Parse only dated month sections before FEATURE RACES/CONTACT; do not
  // interpret general racing hours, feature-race notices, or race cards as
  // additional meeting observations.
  const upcomingStart=text.search(/\bUPCOMING\s+RACE\s+DAYS\b/i);
  if(upcomingStart>=0){
    const tail=text.slice(upcomingStart);
    const boundary=tail.search(/\b(?:FEATURE\s+RACES|CONTACT|RACE\s+CARD)\b/i);
    if(boundary<0) throw new Error('RBSC upcoming race-days end boundary missing');
    const block=tail.slice(0,boundary);
    const monthRx=/\b(JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER)\s+(20\d{2})\s*[-–—:]?/gi;
    const sections=[...block.matchAll(monthRx)];
    if(!sections.length) throw new Error('RBSC upcoming race-days month/year sections missing');
    const rows=[];
    for(let i=0;i<sections.length;i++){
      const entry=sections[i];
      const year=Number(entry[2]);
      const month=MONTHS[entry[1].toLowerCase()];
      const section=block.slice(entry.index+entry[0].length,sections[i+1]?.index??block.length);
      const days=[...section.matchAll(/\b(?:MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY)\s*,?\s*(\d{1,2})\b|(?:&|,)\s*(\d{1,2})\b/gi)];
      for(const hit of days){
        const day=Number(hit[1]??hit[2]);
        if(day<1||day>31) continue;
        const date=year+'-'+month+'-'+pad(day);
        if(new Date(Date.UTC(year,Number(month)-1,day)).toISOString().slice(0,10)!==date) continue;
        rows.push({
          date,racecourse_id:THAILAND_RACECOURSE_ID,
          venue_name:'The Royal Bangkok Sports Club Racecourse',source_url:sourceUrl,
        });
      }
    }
    const out=[...new Map(rows.map(row=>[row.date,row])).values()].sort((a,b)=>a.date.localeCompare(b.date));
    if(!out.length) throw new Error('RBSC upcoming race-days block contains no parseable meeting dates');
    return out;
  }
  const start=text.search(/RACING\s+CALENDAR\s+2026/i);
  if(start<0) throw new Error('RBSC 2026 racing-calendar fingerprint missing');
  const tail=text.slice(start);
  const end=tail.search(/\sENTRANCE\s+FEE/i);
  if(end<0) throw new Error('RBSC racing-calendar end boundary missing');
  const block=tail.slice(0,end);

  const rows=[];
  const rx=/(\d{1,2}(?:\s*(?:&|,)\s*\d{1,2})*)\s+(JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER)\b/gi;
  for(const m of block.matchAll(rx)){
    const month=MONTHS[m[2].toLowerCase()];
    const days=[...m[1].matchAll(/\d{1,2}/g)].map(x=>Number(x[0]));
    for(const day of days){
      if(day<1||day>31) continue;
      rows.push({
        date:'2026-'+month+'-'+pad(day),
        racecourse_id:THAILAND_RACECOURSE_ID,
        venue_name:'The Royal Bangkok Sports Club Racecourse',
        source_url:sourceUrl
      });
    }
  }
  const out=[...new Map(rows.map(r=>[r.date,r])).values()].sort((a,b)=>a.date.localeCompare(b.date));
  if(out.length<24) throw new Error('RBSC 2026 racing calendar parsed fewer than 24 meetings');
  return out;
}


export const THAILAND_EVENTS_URL='https://www.rbsc.org/events/';

// Monthly notices are positive-only evidence, not a complete annual fixture list.
export function discoverRbscMonthlyNoticeUrls(html,{months,sourceUrl=THAILAND_EVENTS_URL}={}){
  const wanted=new Set(months??[]);
  const result=new Map();
  for(const hit of String(html??'').matchAll(/href\s*=\s*["']([^"']+)["']/gi)){
    let url;
    try{url=new URL(decodeHtml(hit[1]),sourceUrl);}catch{continue;}
    if(url.protocol!=='https:'||url.hostname!=='www.rbsc.org') continue;
    const match=url.pathname.match(/^\/events\/horse-racing-in-([a-z]+)(?:-\d+)?\/?$/i);
    if(!match) continue;
    const month=match[1].toLowerCase();
    if(!wanted.has(month)) continue;
    url.search='';url.hash='';
    const urls=result.get(month)??[];
    if(!urls.includes(url.href)&&urls.length<4) urls.push(url.href);
    result.set(month,urls);
  }
  return [...result.values()].flat();
}

export function parseRbscMonthlyNotice(html,{sourceUrl}={}){
  const url=new URL(sourceUrl);
  const slug=url.pathname.match(/^\/events\/horse-racing-in-([a-z]+)(?:-\d+)?\/?$/i);
  if(url.protocol!=='https:'||url.hostname!=='www.rbsc.org'||!slug) throw new Error('Not an RBSC monthly racing notice');
  const month=slug[1].toLowerCase(),monthNo=MONTHS[month];
  if(!monthNo) throw new Error('Unknown RBSC notice month');
  const text=visibleText(html).replace(/(\d)\s+(st|nd|rd|th)\b/gi,'$1$2').replace(/\b(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)\s*,\s*(?=\d)/gi,'$1 ');
  const sentence=text.match(/\bThe upcoming horse racing will be on\s+([^.!?]+)\./i);
  if(!sentence) throw new Error('Explicit RBSC racing dates missing');
  const body=sentence[1].trim();
  const yearMatch=body.match(/\b(20\d{2})\s*$/);
  if(!yearMatch) throw new Error('Explicit RBSC notice year missing');
  const year=Number(yearMatch[1]);
  const dateText=body.slice(0,yearMatch.index).trim();
  const part=dateText.split(/\s*(?:,|\band\b|&)\s*/i).filter(Boolean);
  const rows=[];
  const weekdays=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  for(let i=0;i<part.length;i++){
    const m=part[i].match(/^(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s+([a-z]+))?$/i);
    if(!m|| (m[3]&&m[3].toLowerCase()!==month) || (i===part.length-1&&!m[3])) throw new Error('Ambiguous RBSC monthly notice date');
    const day=Number(m[2]),date=year+'-'+monthNo+'-'+pad(day),dt=new Date(Date.UTC(year,Number(monthNo)-1,day));
    if(dt.toISOString().slice(0,10)!==date||weekdays[dt.getUTCDay()]!==m[1].toLowerCase()) throw new Error('RBSC notice date/weekday mismatch');
    rows.push({date,racecourse_id:THAILAND_RACECOURSE_ID,venue_name:'The Royal Bangkok Sports Club Racecourse',source_url:sourceUrl,extraction_method:'official_rbsc_monthly_racing_notice'});
  }
  if(!rows.length) throw new Error('No explicit RBSC notice dates');
  return [...new Map(rows.map(r=>[r.date,r])).values()].sort((a,b)=>a.date.localeCompare(b.date));
}

// Reuse the already-fetched official event index, which can contain the
// complete date sentence even when the linked individual notice is unavailable.
// Validate year, month, weekday and conflicting notices; never infer absence.
export function parseRbscEventIndexNotices(html,{sourceUrl=THAILAND_EVENTS_URL,monthKeys=[]}={}){
  const url=new URL(sourceUrl);
  if(url.origin!==new URL(THAILAND_EVENTS_URL).origin||url.pathname.replace(/\/$/,'')!=='/events') throw Error('Unexpected RBSC event index URL');
  const wanted=new Set(monthKeys), groups=new Map();
  const text=visibleText(html);
  for(const match of text.matchAll(/\bThe upcoming horse racing will be on\s+([^.!?]{1,250})\./gi)){
    const tail=match[1].match(/\b([a-z]+)\s+(20\d{2})\s*$/i);
    if(!tail)continue;
    const month=tail[1].toLowerCase(),monthNo=MONTHS[month];
    const key=tail[2]+'-'+monthNo;
    if(!monthNo||!wanted.has(key))continue;
    try{
      // The temporary URL selects the existing strict month parser only;
      // provenance always points to the actual event index response.
      const rows=parseRbscMonthlyNotice(match[0],{sourceUrl:new URL('horse-racing-in-'+month+'/',THAILAND_EVENTS_URL).href}).map(row=>({...row,source_url:url.href,extraction_method:'official_rbsc_event_index_notice'}));
      const dates=rows.map(row=>row.date).join(',');
      const prev=groups.get(key);
      if(prev&&(prev.conflict||prev.dates!==dates))groups.set(key,{conflict:true});
      else if(!prev)groups.set(key,{dates,rows});
    }catch{groups.set(key,{conflict:true});}
  }
  return groups;
}

function evidence(url,checkedAt){
  return {source_id:THAILAND_SOURCE_ID,official_source_url:url,observed_at:checkedAt,successfully_verified_at:checkedAt,acquisition_method:'automatic'};
}

export function buildThailandMeetingRecord(row,{checkedAt}={}){
  const meetingId='thailand-rbsc-'+row.date;
  const e=evidence(row.source_url,checkedAt);
  const record={
    candidate_id:meetingId,meeting_id:meetingId,country_id:'thailand',
    authority_id:THAILAND_AUTHORITY_ID,racing_system_id:THAILAND_SYSTEM_ID,
    racecourse_id:THAILAND_RACECOURSE_ID,date:row.date,timezone:THAILAND_TIMEZONE,
    racing_type:'thoroughbred-flat',
    first_race_time_local:null,last_race_time_local:null,timetable_rows:[],
    source:{source_id:THAILAND_SOURCE_ID,official_url:row.source_url,checked_at:checkedAt,extraction_method:row.extraction_method??'official_rbsc_racing_calendar'},
    route_id:'rbsc-racing-calendar-official-window',confidence:'high',review_status:'needs_review',
    notes:'An official RBSC racing calendar or monthly notice confirms the meeting date at the fixed Royal Bangkok Sports Club racecourse. General racing-hours guidance is not interpreted as meeting-specific first/last post time; automatic publication remains rank C.',
    detail_observation:{status:'not_applicable',evaluated_capability_rank:'C',race_count:0,calendar_url:row.source_url},
    acquisition_attempt:{attempted_at:checkedAt,status:'success',source_id:THAILAND_SOURCE_ID,route_id:'rbsc-racing-calendar-official-window',error_code:null},
    evidence_support:{meeting_identity:e,meeting_date:e}
  };
  const capability_rank=deriveBestAvailableRank(record,[]);
  record.acquisition_completion=classifyAcquisitionCompletion({...record,capability_rank},{technical_capability_rank:'C'});
  return {...record,capability_rank};
}
