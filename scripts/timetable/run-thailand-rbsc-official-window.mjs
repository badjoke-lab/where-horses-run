import fs from 'node:fs';
import path from 'node:path';
import {
  THAILAND_AUTHORITY_ID,THAILAND_SOURCE_ID,THAILAND_SOURCE_URL,THAILAND_SYSTEM_ID,THAILAND_TIMEZONE,
  buildThailandMeetingRecord,parseRbscRacingCalendarPage,isRbscIncompleteResponse,THAILAND_EVENTS_URL,discoverRbscMonthlyNoticeUrls,parseRbscMonthlyNotice,parseRbscEventIndexNotices
} from './thailand-rbsc-calendar-core.mjs';

function arg(n,f=null){const p='--'+n+'=';const v=process.argv.find(x=>x.startsWith(p));return v?v.slice(p.length):f;}
function plusDays(date,count){const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+count);return d.toISOString().slice(0,10);}
function localDate(now=new Date()){const p=new Intl.DateTimeFormat('en-CA',{timeZone:THAILAND_TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now),v=Object.fromEntries(p.filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));return v.year+'-'+v.month+'-'+v.day;}
function write(file,value){const t=path.resolve(file);fs.mkdirSync(path.dirname(t),{recursive:true});fs.writeFileSync(t,JSON.stringify(value,null,2)+'\n');}
function ranks(records){return Object.fromEntries(['C','B','B+','A','A+'].map(rank=>[rank,records.filter(r=>r.capability_rank===rank).length]));}
function completions(records){return Object.fromEntries(['promoted','complete_current_best_available','pending_publication','retry_required','implementation_gap','not_applicable'].map(n=>[n,records.filter(r=>r.acquisition_completion?.disposition===n).length]));}

async function getHtml(url,{timeoutMs=30000}={}){
  const r=await fetch(url,{redirect:'follow',headers:{
    'user-agent':'Mozilla/5.0 (compatible; WhereHorsesRun/1.0; +https://whr.badjoke-lab.com/)',
    'accept':'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
    'accept-language':'en-US,en;q=0.9,th;q=0.7'
  },signal:AbortSignal.timeout(timeoutMs)});
  if(!r.ok) throw new Error('HTTP '+r.status+' '+url);
  return {html:await r.text(),url:r.url||url};
}

const output=arg('output'),days=Number(arg('days','30')),start=arg('as-of',localDate());
if(!output) throw new Error('--output=<path> is required');
if(!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new Error('--as-of must be YYYY-MM-DD');
if(!Number.isInteger(days)||days<1||days>120) throw new Error('--days must be 1..120');
const end=plusDays(start,days),generatedAt=new Date().toISOString(),sourceErrors=[],parseFailures=[],sourceWarnings=[];
let allRows=[],sourceUrl=THAILAND_SOURCE_URL;
try{
  const page=await getHtml(THAILAND_SOURCE_URL); sourceUrl=page.url||THAILAND_SOURCE_URL;
  if(isRbscIncompleteResponse(page.html)) throw new Error('RBSC official racing content missing: HTTP 200 short placeholder; no meeting absence inferred');
  try{allRows=parseRbscRacingCalendarPage(page.html,{sourceUrl});}
  catch(e){parseFailures.push({stage:'rbsc_racing_calendar_parse',source_url:sourceUrl,error:String(e?.message??e)});}
}catch(e){sourceErrors.push({stage:'rbsc_racing_calendar_fetch',source_url:THAILAND_SOURCE_URL,error:String(e?.message??e)});}
let fallbackUsed=false;
if(sourceErrors.length||parseFailures.length){
  const months=new Set(),monthKeys=new Set();
  for(let i=0;i<days;i++){
    const date=plusDays(start,i);
    months.add(new Intl.DateTimeFormat('en-US',{month:'long',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z')).toLowerCase());
    monthKeys.add(date.slice(0,7));
  }
  try{
    // These reviewed, first-party notice URLs are only candidates, never cached
    // meeting observations. A fresh response must pass the explicit date parser.
    const reviewedNoticeUrls={
      '2026-12':[
        'https://www.rbsc.org/events/horse-racing-in-december-7/?from=1',
        'https://www.rbsc.org/events/horse-racing-in-december-8/'
      ]
    };
    let discovered=[];
    let indexUrl=THAILAND_EVENTS_URL;
    let byMonth=new Map();
    try{
      const index=await getHtml(THAILAND_EVENTS_URL);
      indexUrl=index.url;
      byMonth=parseRbscEventIndexNotices(index.html,{sourceUrl:index.url,monthKeys:[...monthKeys]});
      discovered=discoverRbscMonthlyNoticeUrls(index.html,{months:[...months],sourceUrl:index.url});
    }catch(e){sourceWarnings.push({stage:'rbsc_monthly_index',source_url:THAILAND_EVENTS_URL,error:String(e?.message??e)});}
    const urls=[...new Set([...monthKeys].flatMap(key=>reviewedNoticeUrls[key]??[]).concat(discovered))];
    for(const url of urls){
      try{
        const page=await getHtml(url);
        const rows=parseRbscMonthlyNotice(page.html,{sourceUrl:page.url});
        const key=rows[0].date.slice(0,7);
        if(!monthKeys.has(key)) continue;
        const previous=byMonth.get(key);
        const dates=rows.map(r=>r.date).join(',');
        if(previous&&(previous.conflict||previous.dates!==dates)) byMonth.set(key,{conflict:true});
        else if(!previous) byMonth.set(key,{dates,rows});
      }catch(e){sourceWarnings.push({stage:'rbsc_monthly_notice',source_url:url,error:String(e?.message??e)});}
    }
    const recovered=[...byMonth.values()].filter(v=>!v.conflict).flatMap(v=>v.rows);
    if(!recovered.some(r=>r.date>=start&&r.date<end)) throw new Error('No in-window unambiguous positive notice dates');
    sourceWarnings.push(...sourceErrors.map(e=>({...e,stage:'primary_'+e.stage})),...parseFailures.map(e=>({...e,stage:'primary_'+e.stage})));
    for(const key of monthKeys) if(!byMonth.has(key)||byMonth.get(key).conflict) sourceWarnings.push({stage:'rbsc_monthly_notice_coverage',month:key,error:'No unambiguous monthly notice evidence; no absence inferred'});
    sourceErrors.length=0;parseFailures.length=0;
    allRows=recovered;sourceUrl=indexUrl;fallbackUsed=true;
  }catch(e){sourceWarnings.push({stage:'rbsc_monthly_notice_fallback',error:String(e?.message??e)});}
}
const status=sourceErrors.length?'network_error':(parseFailures.length?'parser_failure':'success');
const visible=allRows.filter(r=>r.date>=start&&r.date<end);
const records=status==='success'?visible.map(r=>buildThailandMeetingRecord(r,{checkedAt:generatedAt})):[];
const artifact={
  schema_version:'thailand-rbsc-official-window-candidates-v1',generated_at:generatedAt,country_id:'thailand',
  authority_id:THAILAND_AUTHORITY_ID,racing_system_id:THAILAND_SYSTEM_ID,timezone:THAILAND_TIMEZONE,source_id:THAILAND_SOURCE_ID,
  collection_target_rank:'best_available',raw_body_retained:false,
  acquisition_attempt:{attempted_at:generatedAt,status,source_id:THAILAND_SOURCE_ID,route_id:'rbsc-racing-calendar-official-window',error_code:status==='network_error'?'rbsc_racing_calendar_fetch_failed':(status==='parser_failure'?'rbsc_racing_calendar_parse_failed':null)},
  discovery:{method:fallbackUsed?'official_rbsc_monthly_notice_positive_only':'official_rbsc_racing_calendar',fallback_used:fallbackUsed,source_url:sourceUrl,source_visible_rows:allRows.length,window_visible_rows:visible.length,rank_counts:ranks(records),completion_counts:completions(records)},
  window:{start_date:start,end_date_exclusive:end,days,coverage_claim:status==='success'?(fallbackUsed?'source_visible_partial':'official_racing_calendar_window'):'acquisition_failed_preserve_verified_state',coverage_note:'Automatic route emits only source-visible RBSC meeting dates; monthly notices provide positive-only partial evidence at the fixed physical racecourse. General racing-hours guidance is not promoted to meeting-specific times. Source absence, fetch failure or parser failure is not cancellation/non-running evidence.'},
  records,
  diagnostics:{source_errors:sourceErrors,parse_failures:parseFailures,unknown_venues:[],source_warnings:sourceWarnings}
};
write(output,artifact);
console.log(JSON.stringify({output,start_date:start,end_date_exclusive:end,source_visible_rows:allRows.length,window_rows:visible.length,meetings_emitted:records.length,dates:records.map(r=>r.date),rank_counts:ranks(records),completion_counts:completions(records),source_errors:sourceErrors.length,parse_failures:parseFailures.length,fallback_used:fallbackUsed,source_warnings:sourceWarnings,raw_body_retained:false}));
