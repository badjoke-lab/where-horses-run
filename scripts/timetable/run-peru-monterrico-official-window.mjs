import fs from 'node:fs';
import path from 'node:path';
import {
  PERU_MONTERRICO_AUTHORITY_ID,
  PERU_MONTERRICO_DATE_API_PREFIX,
  PERU_MONTERRICO_REUNION_API_PREFIX,
  PERU_MONTERRICO_SOURCE_ID,
  PERU_MONTERRICO_SYSTEM_ID,
  PERU_MONTERRICO_TIMEZONE,
  buildMonterricoApiMeetingRecord,
  buildMonterricoFallbackRecord,
  extractMonterricoReunionIds,
} from './peru-monterrico-core.mjs';

function arg(name, fallback=null) {
  const value=process.argv.find(v=>v.startsWith('--'+name+'='));
  return value ? value.slice(name.length+3) : fallback;
}
function plusDays(date,count) {
  const d=new Date(date+'T00:00:00Z');
  d.setUTCDate(d.getUTCDate()+count);
  return d.toISOString().slice(0,10);
}
function localDate(now=new Date()) {
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:PERU_MONTERRICO_TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const v=Object.fromEntries(parts.filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
  return v.year+'-'+v.month+'-'+v.day;
}
const refusalStatuses=new Set([401,403,429,451]);
function failureCode(error){
  if(error?.httpStatus)return 'http_'+error.httpStatus;
  if(error?.name==='TimeoutError'||error?.name==='AbortError')return 'timeout';
  if(error?.code==='invalid_json'||error?.message==='invalid_json')return 'invalid_json';
  if(error?.cause?.code)return 'transport_'+String(error.cause.code);
  return 'fetch_or_parse_error';
}
async function get(url,accept) {
  let lastError=null;
  for(let attempt=1;attempt<=3;attempt+=1) {
    try {
      const response=await fetch(url,{redirect:'follow',headers:{
        'user-agent':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36',
        accept,
        'accept-language':'es-PE,es;q=0.9,en;q=0.7',
        referer:'https://hipodromodemonterrico.com.pe/monterrico/programa-de-entradas',
        origin:'https://hipodromodemonterrico.com.pe',
        'x-requested-with':'XMLHttpRequest'
      },signal:AbortSignal.timeout(20000)});
      if(!response.ok){
        const error=new Error('HTTP '+response.status);
        error.httpStatus=response.status;
        throw error;
      }
      return {body:await response.text(),contentType:response.headers.get('content-type')??'',url:response.url||url};
    } catch(error) {
      lastError=error;
      // Do not retry access refusal or rate limiting, including on subsequent dates.
      if(refusalStatuses.has(error?.httpStatus))throw error;
      // A missing endpoint is not a transient fetch failure or proof of no meeting.
      // Check other dates independently, but do not retry the same 404/410 URL.
      if([404,410].includes(error?.httpStatus))throw error;
      if(attempt<3) await new Promise((resolve)=>setTimeout(resolve,300*attempt));
    }
  }
  throw lastError;
}
async function discover(date) {
  const url=PERU_MONTERRICO_DATE_API_PREFIX+date;
  const response=await get(url,'application/json,text/plain;q=0.9,*/*;q=0.5');
  let payload;
  try { payload=JSON.parse(response.body); } catch { throw new Error('invalid_json'); }
  return { ids:extractMonterricoReunionIds(payload), url:response.url };
}
async function programme(reunionId) {
  const url=PERU_MONTERRICO_REUNION_API_PREFIX+encodeURIComponent(reunionId);
  const response=await get(url,'application/json,text/plain;q=0.9,*/*;q=0.5');
  let payload;
  try { payload=JSON.parse(response.body); } catch { throw new Error('invalid_json'); }
  return { payload,url:response.url };
}

const output=arg('output');
const days=Number(arg('days','30'));
const start=arg('as-of',localDate());
if(!output) throw new Error('--output=<path> is required');
if(!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new Error('--as-of must be YYYY-MM-DD');
if(!Number.isInteger(days)||days<1||days>62) throw new Error('--days must be 1..62');

const generatedAt=new Date().toISOString();
const records=[], dates=[], errors=[];
let successfulDateRequests=0;
let attemptedDateRequests=0;
let sourceRefusal=null;
for(let i=0;i<days;i+=1) {
  const date=plusDays(start,i);
  if(sourceRefusal){
    dates.push({date,status:'source_error',reunion_ids:[],error_code:'not_attempted_after_'+sourceRefusal});
    errors.push({date,stage:'date_discovery_skipped',source_url:PERU_MONTERRICO_DATE_API_PREFIX+date,error:'Not attempted after source access refusal',error_code:'not_attempted_after_'+sourceRefusal});
    continue;
  }
  let found;
  try {
    attemptedDateRequests+=1;
    found=await discover(date);
    successfulDateRequests+=1;
  } catch(error) {
    const message=String(error?.message??error);
    const code=failureCode(error);
    if(refusalStatuses.has(error?.httpStatus))sourceRefusal=code;
    dates.push({date,status:'source_error',reunion_ids:[],error_code:code});
    errors.push({date,stage:'date_discovery',source_url:PERU_MONTERRICO_DATE_API_PREFIX+date,error:message,error_code:code});
    continue;
  }
  if(found.ids.length===0) {
    dates.push({date,status:'no_meeting_observed',source_url:found.url,reunion_ids:[]});
    continue;
  }
  if(found.ids.length!==1) {
    dates.push({date,status:'conflict',source_url:found.url,reunion_ids:found.ids});
    errors.push({date,stage:'date_discovery',source_url:found.url,error:'multiple_reunion_ids:'+found.ids.join(',')});
    continue;
  }
  const reunionId=found.ids[0];
  try {
    const p=await programme(reunionId);
    const record=buildMonterricoApiMeetingRecord({date,reunionId,programmePayload:p.payload,checkedAt:generatedAt,sourceUrl:p.url});
    records.push(record);
    dates.push({date,status:'available',source_url:p.url,reunion_ids:found.ids,race_count:record.timetable_rows.length,capability_rank:record.capability_rank});
  } catch(error) {
    const message=String(error?.message??error);
    const code=failureCode(error);
    if(refusalStatuses.has(error?.httpStatus))sourceRefusal=code;
    const pending=/complete race table/i.test(message);
    records.push(buildMonterricoFallbackRecord({date,reunionId,checkedAt:generatedAt,status:pending?'not_published':'source_error',errorCode:pending?'programme_not_published':'programme_fetch_or_parse_failed'}));
    dates.push({date,status:pending?'not_published':'source_error',reunion_ids:found.ids,error:message});
    errors.push({date,stage:'programme_detail',source_url:PERU_MONTERRICO_REUNION_API_PREFIX+reunionId,error:message,error_code:code});
  }
}

const acquisitionAttempt=successfulDateRequests===0 ? {
  attempted_at:generatedAt,
  status:'network_error',
  source_id:PERU_MONTERRICO_SOURCE_ID,
  route_id:'monterrico-date-api-to-reunion-api',
  error_code:sourceRefusal??(errors.length===days&&errors.every(row=>row.error_code==='http_404')?'http_404':errors.length===days&&errors.every(row=>row.error_code==='http_410')?'http_410':errors.some(row=>row.error_code==='timeout'||/timeout|timed out|aborted/i.test(row.error))?'timeout':'fetch_error')
} : {
  attempted_at:generatedAt,
  status:'success',
  source_id:PERU_MONTERRICO_SOURCE_ID,
  route_id:'monterrico-date-api-to-reunion-api',
  error_code:null
};

const rankCounts=Object.fromEntries(['C','B','B+','A','A+'].map(rank=>[rank,records.filter(r=>r.capability_rank===rank).length]));
const detailCounts=Object.fromEntries(['available','not_published','source_error'].map(status=>[status,records.filter(r=>r.detail_observation?.status===status).length]));
const errorCounts={};
for(const row of errors){const key=row.error_code??'other';errorCounts[key]=(errorCounts[key]??0)+1;}
const artifact={
  schema_version:'peru-monterrico-official-window-candidates-v1',
  generated_at:generatedAt,
  country_id:'peru',
  authority_id:PERU_MONTERRICO_AUTHORITY_ID,
  racing_system_id:PERU_MONTERRICO_SYSTEM_ID,
  timezone:PERU_MONTERRICO_TIMEZONE,
  source_id:PERU_MONTERRICO_SOURCE_ID,
  detail_source_id:PERU_MONTERRICO_SOURCE_ID,
  collection_target_rank:'best_available',
  raw_body_retained:false,
  acquisition_attempt:acquisitionAttempt,
  discovery:{
    method:'official_monterrico_date_api_plus_reunion_api',
    schedule_source_id:PERU_MONTERRICO_SOURCE_ID,
    schedule_source_url:PERU_MONTERRICO_DATE_API_PREFIX,
    detail_source_id:PERU_MONTERRICO_SOURCE_ID,
    detail_source_url:PERU_MONTERRICO_REUNION_API_PREFIX,
    date_requests_successful:successfulDateRequests,
    date_requests_total:days,
    date_requests_attempted:attemptedDateRequests,
    rank_counts:rankCounts,
    detail_status_counts:detailCounts
  },
  window:{
    start_date:start,
    end_date_exclusive:plusDays(start,days),
    days,
    coverage_claim:successfulDateRequests===0?'fetch_failed':errors.length?'partial':'source_window_complete',
    coverage_note:'Requested dates are evaluated through the official Monterrico date API; dates skipped after source access refusal remain explicitly unresolved. Discovered reunion ids are resolved through the same official site reunion JSON API, whose carreras array supplies complete per-race times, names and distances through rank A. Transient official API failures are retried; unresolved dates remain explicit acquisition gaps rather than false no-meeting observations.'
  },
  records,
  diagnostics:{dates,source_errors:errors,source_refusal:sourceRefusal,error_counts:errorCounts}
};
const target=path.resolve(output);
fs.mkdirSync(path.dirname(target),{recursive:true});
fs.writeFileSync(target,JSON.stringify(artifact,null,2)+'\n');
console.log(JSON.stringify({output,start_date:start,end_date_exclusive:plusDays(start,days),meetings_emitted:records.length,rank_counts:rankCounts,detail_status_counts:detailCounts,successful_date_requests:successfulDateRequests,attempted_date_requests:attemptedDateRequests,source_errors:errors.length,source_refusal:sourceRefusal,error_counts:errorCounts,raw_body_retained:false}));
