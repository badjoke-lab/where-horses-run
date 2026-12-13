import fs from 'node:fs';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  NEW_ZEALAND_TIMEZONE,
  NZTR_AUTHORITY_ID,NZTR_SYSTEM_ID,NZTR_RPG_SOURCE_ID,NZTR_RPG_LANDING_URL,
  LOVERACING_SOURCE_ID,LOVERACING_INDEX_URL,
  HRNZ_AUTHORITY_ID,HRNZ_SYSTEM_ID,HRNZ_SOURCE_ID,HRNZ_INDEX_URL,HRNZ_FINAL_CALENDAR_URL,
  parseNztrRpgLandingPage,parseNztrRpgProgrammeText,parseLoveracingIndex,parseLoveracingMeetingPage,
  parseHrnzIndex,parseHrnzMonthPage,parseHrnzProgrammePage,parseHrnzFinalCalendarItems,assertHrnzPdfSeason,selectHrnzWindowMonths,
  buildNztrFixtureRecord,buildLoveracingDetailedRecord,buildHrnzRecord,
} from './new-zealand-official-core.mjs';
import {
  NZTR_NEWS_URL,HRNZ_NEWS_URL,NZTR_NON_RUNNING_SOURCE_ID,HRNZ_NON_RUNNING_SOURCE_ID,
  bindNewZealandNonRunningEvidence,discoverNztrNonRunningArticles,discoverHrnzNonRunningArticles,
  parseNztrNonRunningArticle,parseHrnzNonRunningArticle,
} from './new-zealand-non-running-evidence.mjs';

import {parseNelsonOrganizer,joinNelsonPdfCandidate,NELSON_ORGANIZER_URL,organizerRootAllowed,buildNelsonIndependentRecord} from './hrnz-organizer-identity.mjs';

function arg(name,fallback=null){const v=process.argv.find(x=>x.startsWith(`--${name}=`));return v?v.slice(name.length+3):fallback;}
function plusDays(date,count){const d=new Date(`${date}T00:00:00Z`);d.setUTCDate(d.getUTCDate()+count);return d.toISOString().slice(0,10);}
function localDate(now=new Date()){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:NEW_ZEALAND_TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const v=Object.fromEntries(parts.filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
  return `${v.year}-${v.month}-${v.day}`;
}
function inWindow(date,start,end){return date>=start&&date<end;}
async function getHtml(url){
  const response=await fetch(url,{redirect:'follow',headers:{
    'user-agent':'Mozilla/5.0 (compatible; WhereHorsesRun/1.0; +https://whr.badjoke-lab.com/)',
    accept:'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5','accept-language':'en-NZ,en;q=0.9'
  },signal:AbortSignal.timeout(25000)});
  if(!response.ok) throw new Error(`HTTP ${response.status}`);
  return {html:await response.text(),url:response.url||url};
}
async function getPdfText(url){
  const response=await fetch(url,{redirect:'follow',headers:{
    'user-agent':'Mozilla/5.0 (compatible; WhereHorsesRun/1.0; +https://whr.badjoke-lab.com/)',
    accept:'application/pdf,*/*;q=0.8','accept-language':'en-NZ,en;q=0.9'
  },signal:AbortSignal.timeout(30000)});
  if(!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.length<4||String.fromCharCode(...bytes.slice(0,4))!=='%PDF') throw new Error('NZTR RPG response is not PDF');
  const pdf=await getDocument({data:bytes,disableWorker:true}).promise;
  const lines=[];
  for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber+=1){
    const page=await pdf.getPage(pageNumber);
    const content=await page.getTextContent();
    let line='';
    for(const item of content.items){
      if(!('str' in item)) continue;
      const value=item.str.replace(/\s+/g,' ').trim();
      if(value) line+=`${line?' ':''}${value}`;
      if(item.hasEOL&&line){lines.push(line);line='';}
    }
    if(line) lines.push(line);
  }
  return lines.join('\n');
}

async function getPdfLayout(url){
  const response=await fetch(url,{redirect:'follow',headers:{
    'user-agent':'Mozilla/5.0 (compatible; WhereHorsesRun/1.0; +https://whr.badjoke-lab.com/)',
    accept:'application/pdf,*/*;q=0.8','accept-language':'en-NZ,en;q=0.9'
  },signal:AbortSignal.timeout(30000)});
  if(!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.length<4||String.fromCharCode(...bytes.slice(0,4))!=='%PDF') throw new Error('HRNZ final calendar response is not PDF');
  const pdf=await getDocument({data:bytes,disableWorker:true}).promise;
  const items=[];
  for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber+=1){
    const page=await pdf.getPage(pageNumber);
    const content=await page.getTextContent();
    const pageWidth=Number(page.view?.[2]??0)-Number(page.view?.[0]??0);
    for(const item of content.items){
      if(!('str' in item)) continue;
      const value=item.str.replace(/\s+/g,' ').trim();
      if(!value) continue;
      items.push({
        page:pageNumber,
        page_width:pageWidth,
        str:value,
        x:Number(item.transform?.[4]),
        y:Number(item.transform?.[5]),
      });
    }
  }
  return {items,url:response.url||url};
}
function readCanonicalMeetings(file){
  if(!fs.existsSync(file)) return [];
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  return Array.isArray(data?.meetings)?data.meetings:[];
}
function write(file,value){const target=path.resolve(file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,`${JSON.stringify(value,null,2)}\n`);}
function rankCounts(records){return Object.fromEntries(['C','B','B+','A','A+'].map(rank=>[rank,records.filter(r=>r.capability_rank===rank).length]));}
function detailCounts(records){return Object.fromEntries(['available','not_published','source_error','parser_failure'].map(status=>[status,records.filter(r=>r.detail_observation?.status===status).length]));}

const thoroughbredOutput=arg('thoroughbred-output');
const harnessOutput=arg('harness-output');
const days=Number(arg('days','30'));
const start=arg('as-of',localDate());
const canonicalPath=arg('canonical','data/generated/timetable/canonical/meetings.json');
if(!thoroughbredOutput||!harnessOutput) throw new Error('--thoroughbred-output=<path> and --harness-output=<path> are required');
if(!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new Error('--as-of must be YYYY-MM-DD');
if(!Number.isInteger(days)||days<1||days>62) throw new Error('--days must be 1..62');
const end=plusDays(start,days);
const generatedAt=new Date().toISOString();

// Thoroughbred mother set: current NZTR Racing Programme Guide.
const tbDiagnostics={source_errors:[],parse_failures:[],unknown_venues:[]};
let rpgProgrammeUrl=null;
let thoroughbredRows=[];
try{
  const landing=await getHtml(NZTR_RPG_LANDING_URL);
  const parsedLanding=parseNztrRpgLandingPage(landing.html,{sourceUrl:landing.url});
  rpgProgrammeUrl=parsedLanding.programme_url;
  const programmeText=await getPdfText(rpgProgrammeUrl);
  thoroughbredRows=parseNztrRpgProgrammeText(programmeText).filter(row=>inWindow(row.date,start,end));
}catch(error){
  tbDiagnostics.source_errors.push({stage:'nztr_rpg',source_url:rpgProgrammeUrl??NZTR_RPG_LANDING_URL,error:String(error?.message??error)});
}

// Current LOVERACING detail links can promote source-visible upcoming meetings to A.
const loveracingDetails=new Map();
try{
  const index=await getHtml(LOVERACING_INDEX_URL);
  const detailUrls=parseLoveracingIndex(index.html,{sourceUrl:index.url});
  for(const url of detailUrls){
    try{
      const fetched=await getHtml(url);
      const detail=parseLoveracingMeetingPage(fetched.html,{sourceUrl:fetched.url});
      if(!inWindow(detail.date,start,end)) continue;
      loveracingDetails.set(`${detail.date}/${detail.racecourse_id}`,detail);
    }catch(error){
      tbDiagnostics.source_errors.push({stage:'loveracing_meeting',source_url:url,error:String(error?.message??error)});
    }
  }
}catch(error){
  tbDiagnostics.source_errors.push({stage:'loveracing_index',source_url:LOVERACING_INDEX_URL,error:String(error?.message??error)});
}

const thoroughbredRecords=thoroughbredRows.map(row=>{
  const detail=loveracingDetails.get(`${row.date}/${row.racecourse_id}`);
  if(detail?.timetable_rows?.length){
    return buildLoveracingDetailedRecord(row,detail,{checkedAt:generatedAt,programmeUrl:rpgProgrammeUrl});
  }
  return buildNztrFixtureRecord(row,{checkedAt:generatedAt,programmeUrl:rpgProgrammeUrl});
});

// Harness: prefer current HRNZ season/month/programme pages. GitHub-hosted runners
// can be challenged by Cloudflare, so recover the same authority's current season
// from its directly accessible final racing-calendar PDF when the primary route fails.
const harnessDiagnostics={source_errors:[],route_failures:[],parse_failures:[],unknown_venues:[]};
const harnessRecords=[];
const seenHarness=new Set();
let hrnzPrimaryError=null;
let hrnzFallbackUsed=false;
let hrnzScheduleAcquired=false;
let hrnzScheduleSourceUrl=HRNZ_FINAL_CALENDAR_URL;

// The official HRNZ Final Racing Calendar PDF is the production mother schedule.
// It is an HRNZ-hosted source and already provides date, club, scheduled first-race
// time, and source-verified physical venue mappings through rank B. The legacy
// Infohorse route is retained only as a bounded fallback because it is routinely
// blocked from CI even when the official PDF remains healthy.
try{
  const [startYear,startMonth]=start.split('-').map(Number);
  const seasonStartYear=startMonth>=7?startYear:startYear-1;
  assertHrnzPdfSeason(HRNZ_FINAL_CALENDAR_URL,seasonStartYear);
  const seasonEnd=String(seasonStartYear+1)+'-07-01';
  if(end>seasonEnd) throw new Error('HRNZ window spans an unverified next season');
  const layout=await getPdfLayout(HRNZ_FINAL_CALENDAR_URL);
  const parsed=parseHrnzFinalCalendarItems(layout.items,{seasonStartYear,sourceUrl:layout.url});
  if(!parsed.records.length&&!parsed.unknown_venues.length) throw new Error('HRNZ final calendar contains no recognized harness rows');
  hrnzScheduleAcquired=true;
  hrnzScheduleSourceUrl=layout.url;
  const primaryRows=parsed.records.filter(row=>inWindow(row.date,start,end));
  harnessDiagnostics.unknown_venues.push(...parsed.unknown_venues.filter(row=>inWindow(row.date,start,end)));
  for(const row of primaryRows){
    harnessRecords.push(buildHrnzRecord(row,{
      checkedAt:generatedAt,
      calendarUrl:layout.url,
      detailStatus:row.first_race_time_local?'available':'not_published',
      attemptStatus:row.first_race_time_local?'success':'pending_publication',
      errorCode:null,
    }));
  }
}catch(error){
  hrnzPrimaryError={stage:'hrnz_final_calendar_pdf',source_url:HRNZ_FINAL_CALENDAR_URL,error:String(error?.message??error)};
}

if(!hrnzScheduleAcquired){
  hrnzFallbackUsed=true;
  try{
    const index=await getHtml(HRNZ_INDEX_URL);
    const monthUrls=parseHrnzIndex(index.html,{sourceUrl:index.url});
    const selection=selectHrnzWindowMonths(monthUrls,{start,end});
    hrnzScheduleSourceUrl=index.url;
    for(const key of selection.missing) harnessDiagnostics.source_errors.push({stage:'hrnz_month_missing',month:key,source_url:index.url,error:'Requested month absent from official index'});
    for(const {key, url:monthUrl} of selection.months){
      let rows=[];
      try{
        const month=await getHtml(monthUrl);
        const allRows=parseHrnzMonthPage(month.html,{sourceUrl:month.url});
        if(!allRows.length||allRows.some(row=>row.date.slice(0,7)!==key)) throw new Error('HRNZ month rows absent or month identity mismatch: '+key);
        rows=allRows.filter(row=>inWindow(row.date,start,end));
      }catch(error){
        harnessDiagnostics.source_errors.push({stage:'hrnz_month',source_url:monthUrl,error:String(error?.message??error)});
        continue;
      }
      for(const row of rows){
        const preliminaryKey=`${row.date}/${row.programme_url}`;
        if(seenHarness.has(preliminaryKey)) continue;
        seenHarness.add(preliminaryKey);
        try{
          const programme=await getHtml(row.programme_url);
          const detail=parseHrnzProgrammePage(programme.html,{date:row.date,clubLabel:row.club_label,sourceUrl:programme.url});
          harnessRecords.push(buildHrnzRecord(detail,{
            checkedAt:generatedAt,calendarUrl:row.source_url,
            detailStatus:detail.first_race_time_local?'available':'not_published',
            attemptStatus:detail.first_race_time_local?'success':'pending_publication',
            errorCode:null,
          }));
        }catch(error){
          harnessDiagnostics.source_errors.push({stage:'hrnz_programme',date:row.date,club_label:row.club_label,source_url:row.programme_url,error:String(error?.message??error)});
        }
      }
    }
    hrnzScheduleAcquired=selection.months.length>0&&harnessDiagnostics.source_errors.length===0;
    if(hrnzScheduleAcquired) harnessDiagnostics.route_failures.push({...hrnzPrimaryError,recovered_by:'hrnz_infohorse_racing_dates'});
    else if(hrnzPrimaryError) harnessDiagnostics.source_errors.push(hrnzPrimaryError);
  }catch(error){
    if(hrnzPrimaryError) harnessDiagnostics.source_errors.push(hrnzPrimaryError);
    harnessDiagnostics.source_errors.push({stage:'hrnz_index',source_url:HRNZ_INDEX_URL,error:String(error?.message??error)});
  }
}

// A small, independent organizer source is consulted only for unresolved Nelson
// fixtures on the 30-day Full route. Near does not add extra source requests.
// An explicit probe flag retains candidate isolation for regression testing.
const nelsonProbeOnly=arg('nelson-candidate-probe')==='true';
const nelsonIndependentMode=!hrnzScheduleAcquired&&harnessRecords.length===0;
if((nelsonProbeOnly||days===30)&&((hrnzScheduleAcquired&&!hrnzFallbackUsed)||nelsonIndependentMode)){
  const targets=harnessDiagnostics.unknown_venues.filter(row=>/^Nelson HRC$/i.test(row.club_label)&&!row.explicit_venue);
  const probe={mode:nelsonIndependentMode?'independent_scoped':'pdf_join',attempted:targets.length,matched:0,records:[],unmatched_dates:targets.map(r=>r.date),source_url:NELSON_ORGANIZER_URL};
  try{
    if(targets.length||nelsonIndependentMode){
      const ids=new Set(JSON.parse(fs.readFileSync('data/static/racecourse-locations-v1.json','utf8')).locations.map(r=>r.id));
      const agent='WhereHorsesRun/1.0';
      const robots=await fetch(new URL('robots.txt',NELSON_ORGANIZER_URL),{redirect:'error',headers:{'user-agent':agent},signal:AbortSignal.timeout(15000)});
      if(robots.status!==404){
        if(!robots.ok)throw Error('Organizer robots HTTP '+robots.status);
        const rules=await robots.text();
        if(!organizerRootAllowed(rules)||/<html|<!doctype/i.test(rules))throw Error('Organizer robots unavailable or disallows acquisition');
      }
      const pageResponse=await fetch(NELSON_ORGANIZER_URL,{redirect:'error',headers:{'user-agent':agent,accept:'text/html'},signal:AbortSignal.timeout(25000)});
      if(!pageResponse.ok)throw Error('Organizer HTTP '+pageResponse.status);
      const page={html:await pageResponse.text(),url:pageResponse.url};
      const rows=parseNelsonOrganizer(page.html,{sourceUrl:page.url,registeredIds:ids});
      if(nelsonIndependentMode){
        const scoped=rows.filter(row=>inWindow(row.date,start,end));
        probe.attempted=new Set(scoped.map(r=>r.date)).size;
        for(const date of new Set(scoped.map(r=>r.date))){
          const match=matchOrganizerVenue({date,club_label:'Nelson HRC'},scoped);
          if(match)probe.records.push(buildNelsonIndependentRecord(match,{checkedAt:generatedAt,buildRecord:buildHrnzRecord}));
        }
        probe.unmatched_dates=[...new Set(scoped.map(r=>r.date))].filter(date=>!probe.records.some(r=>r.date===date));
      }
      for(const unknown of targets){
        const rec=joinNelsonPdfCandidate(unknown,rows,{pdfUrl:hrnzScheduleSourceUrl,checkedAt:generatedAt,buildRecord:buildHrnzRecord});
        if(rec&&!harnessRecords.some(r=>r.meeting_id===rec.meeting_id)&&!probe.records.some(r=>r.meeting_id===rec.meeting_id))probe.records.push(rec);
      }
      probe.matched=probe.records.length;
      if(!nelsonIndependentMode)probe.unmatched_dates=targets.filter(u=>!probe.records.some(r=>r.date===u.date)).map(r=>r.date);
    }
  }catch(error){probe.error=String(error?.message??error)}
  if(!nelsonProbeOnly){
    for(const rec of probe.records)harnessRecords.push(rec);
    const matchedDates=new Set(probe.records.map(r=>r.date));
    harnessDiagnostics.unknown_venues=harnessDiagnostics.unknown_venues.filter(u=>!( /^Nelson HRC$/i.test(u.club_label)&&!u.explicit_venue&&matchedDates.has(u.date)));
    harnessDiagnostics.nelson_organizer_resolution={mode:probe.mode,attempted:probe.attempted,matched:probe.matched,unmatched_dates:probe.unmatched_dates,source_url:probe.source_url,error:probe.error??null};
  }else harnessDiagnostics.nelson_candidate_probe=probe;
}
// Read-only evaluation until source-specific review and full live match are complete.
if(arg('regional-venue-probe')==='true'&&hrnzScheduleAcquired&&!hrnzFallbackUsed){
  const {fetchRegionalEvidence,joinRegionalVenue}=await import('./hrnz-regional-identity.mjs');
  const ids=new Set(JSON.parse(fs.readFileSync('data/static/racecourse-locations-v1.json','utf8')).locations.map(r=>r.id));
  const targets=harnessDiagnostics.unknown_venues.filter(r=>/^(Westport TC|Reefton TC|Central Otago TC|Roxburgh TC|Wyndham HRC)$/i.test(r.club_label));
  const evidence=await fetchRegionalEvidence({registeredIds:ids,targets});
  const evaluated=targets.map(u=>({target:u,record:joinRegionalVenue(u,evidence.rows,{pdfUrl:hrnzScheduleSourceUrl,checkedAt:generatedAt,buildRecord:buildHrnzRecord})}));
  const candidates=evaluated.map(x=>x.record).filter(Boolean);
  harnessDiagnostics.regional_venue_probe={attempted:targets.length,matched:candidates.length,unmatched:evaluated.filter(x=>!x.record).map(({target:u})=>({date:u.date,club_label:u.club_label})),records:candidates,errors:evidence.errors,candidate_identity_count:evidence.rows.length};
}
thoroughbredRecords.sort((a,b)=>a.date.localeCompare(b.date)||a.racecourse_id.localeCompare(b.racecourse_id));
harnessRecords.sort((a,b)=>a.date.localeCompare(b.date)||a.racecourse_id.localeCompare(b.racecourse_id));

const canonicalRows=readCanonicalMeetings(canonicalPath);

async function collectNewsEvidence({indexUrl,discover,parse,sourceId}){
  const articleResults=[];const evidence=[];let status='source_error';
  try{
    const index=await getHtml(indexUrl);
    const discovery=discover(index.html,{sourceUrl:index.url});
    for(const sourceUrl of discovery.article_urls){
      try{
        const article=await getHtml(sourceUrl);
        const parsed=parse(article.html,{sourceUrl:article.url,startDate:start,endDateExclusive:end});
        evidence.push(...parsed.evidence);
        articleResults.push({source_url:article.url,status:'success',...parsed.diagnostics});
      }catch(error){
        articleResults.push({source_url:sourceUrl,status:'source_error',error:String(error?.message??error)});
      }
    }
    status=articleResults.some(row=>row.status==='source_error')?'partial_success':'success';
    return {status,source_id:sourceId,source_url:index.url,candidate_article_count:discovery.article_urls.length,accepted_evidence_count:evidence.length,article_results:articleResults,evidence};
  }catch(error){
    return {status:'source_error',source_id:sourceId,source_url:indexUrl,candidate_article_count:0,accepted_evidence_count:0,article_results:[{source_url:indexUrl,status:'source_error',error:String(error?.message??error)}],evidence:[]};
  }
}

const nztrNonRunningRaw=await collectNewsEvidence({
  indexUrl:NZTR_NEWS_URL,discover:discoverNztrNonRunningArticles,parse:parseNztrNonRunningArticle,sourceId:NZTR_NON_RUNNING_SOURCE_ID
});
const hrnzNonRunningRaw=await collectNewsEvidence({
  indexUrl:HRNZ_NEWS_URL,discover:discoverHrnzNonRunningArticles,parse:parseHrnzNonRunningArticle,sourceId:HRNZ_NON_RUNNING_SOURCE_ID
});
const nztrBound=bindNewZealandNonRunningEvidence({evidence:nztrNonRunningRaw.evidence,canonicalMeetings:canonicalRows,checkedAt:generatedAt});
const hrnzBound=bindNewZealandNonRunningEvidence({evidence:hrnzNonRunningRaw.evidence,canonicalMeetings:canonicalRows,checkedAt:generatedAt});
const nztrNonRunning={
  ...nztrNonRunningRaw,
  confirmed_non_running_count:nztrBound.meeting_presence_records.length,
  binding_skipped:nztrBound.diagnostics.skipped,
};
delete nztrNonRunning.evidence;
const hrnzNonRunning={
  ...hrnzNonRunningRaw,
  confirmed_non_running_count:hrnzBound.meeting_presence_records.length,
  binding_skipped:hrnzBound.diagnostics.skipped,
};
delete hrnzNonRunning.evidence;

const thoroughbred={
  schema_version:'new-zealand-thoroughbred-official-window-candidates-v1',
  generated_at:generatedAt,country_id:'new-zealand',authority_id:NZTR_AUTHORITY_ID,racing_system_id:NZTR_SYSTEM_ID,timezone:NEW_ZEALAND_TIMEZONE,
  source_id:NZTR_RPG_SOURCE_ID,detail_source_id:LOVERACING_SOURCE_ID,collection_target_rank:'best_available',raw_body_retained:false,
  acquisition_attempt:{attempted_at:generatedAt,status:rpgProgrammeUrl?'success':'network_error',source_id:NZTR_RPG_SOURCE_ID,route_id:'nztr-rpg-current-programmes',error_code:rpgProgrammeUrl?null:'fetch_error'},
  discovery:{method:'nztr_rpg_plus_current_loveracing_meeting_details',schedule_source_url:rpgProgrammeUrl??NZTR_RPG_LANDING_URL,detail_source_url:LOVERACING_INDEX_URL,non_running_source_id:NZTR_NON_RUNNING_SOURCE_ID,non_running_source_status:nztrNonRunning.status,rank_counts:rankCounts(thoroughbredRecords),detail_status_counts:detailCounts(thoroughbredRecords)},
  window:{start_date:start,end_date_exclusive:end,days,coverage_claim:tbDiagnostics.source_errors.some(x=>x.stage==='nztr_rpg')?'partial_source_visible_horizon':'official_programme_guide_horizon',coverage_note:'The latest NZTR Racing Programme Guide is the Thoroughbred mother set for the requested window. Current LOVERACING meeting pages promote published complete race-time rows through rank A. Detail not yet published remains C/pending. Source absence or acquisition failure never confirms non-running.'},
  records:thoroughbredRecords,meeting_presence_records:nztrBound.meeting_presence_records,diagnostics:{...tbDiagnostics,non_running:nztrNonRunning},
};
const harness={
  schema_version:'new-zealand-hrnz-official-window-candidates-v1',
  generated_at:generatedAt,country_id:'new-zealand',authority_id:HRNZ_AUTHORITY_ID,racing_system_id:HRNZ_SYSTEM_ID,timezone:NEW_ZEALAND_TIMEZONE,
  source_id:HRNZ_SOURCE_ID,detail_source_id:HRNZ_SOURCE_ID,collection_target_rank:'best_available',raw_body_retained:false,
  acquisition_attempt:{
    attempted_at:generatedAt,
    status:hrnzScheduleAcquired?'success':'network_error',
    source_id:HRNZ_SOURCE_ID,
    route_id:hrnzFallbackUsed?'hrnz-racing-dates':'hrnz-final-racing-calendar-pdf',
    error_code:hrnzScheduleAcquired?null:'fetch_error',
  },
  discovery:{
    method:hrnzFallbackUsed?'hrnz_final_calendar_pdf_or_infohorse_fallback':'hrnz_final_racing_calendar_pdf',
    schedule_source_url:hrnzScheduleSourceUrl,
    detail_source_url:hrnzFallbackUsed?HRNZ_INDEX_URL:null,
    fallback_source_url:HRNZ_INDEX_URL,
    fallback_used:hrnzFallbackUsed,
    rank_counts:rankCounts(harnessRecords),
    detail_status_counts:detailCounts(harnessRecords),
    non_running_source_id:HRNZ_NON_RUNNING_SOURCE_ID,
    non_running_source_status:hrnzNonRunning.status,
  },
  window:{
    start_date:start,end_date_exclusive:end,days,
    coverage_claim:hrnzScheduleAcquired&&!harnessDiagnostics.unknown_venues.length?'official_hrnz_calendar_horizon':'partial_source_visible_horizon',
    coverage_note:hrnzFallbackUsed
      ? 'The official HRNZ Final Racing Calendar PDF was unavailable, so the legacy official Infohorse Racing Dates route was used as a bounded fallback. Source absence or route failure never confirms non-running.'
      : 'The official HRNZ Final Racing Calendar PDF is the production Harness mother schedule. It supplies meeting date, club, scheduled first-race time, and source-verified physical venue mappings through rank B. A valid in-window zero is still a successful official-source observation; unresolved venues remain diagnostic-only.',
  },
  records:harnessRecords,meeting_presence_records:hrnzBound.meeting_presence_records,diagnostics:{...harnessDiagnostics,non_running:hrnzNonRunning},
};
write(thoroughbredOutput,thoroughbred);
write(harnessOutput,harness);
console.log(JSON.stringify({
  start_date:start,end_date_exclusive:end,
  thoroughbred:{output:thoroughbredOutput,meetings:thoroughbredRecords.length,confirmed_non_running_count:thoroughbred.meeting_presence_records.length,non_running_source_status:nztrNonRunning.status,rank_counts:thoroughbred.discovery.rank_counts,detail_status_counts:thoroughbred.discovery.detail_status_counts,source_errors:tbDiagnostics.source_errors.length},
  harness:{output:harnessOutput,meetings:harnessRecords.length,confirmed_non_running_count:harness.meeting_presence_records.length,non_running_source_status:hrnzNonRunning.status,rank_counts:harness.discovery.rank_counts,detail_status_counts:harness.discovery.detail_status_counts,source_errors:harnessDiagnostics.source_errors.length,route_failures:harnessDiagnostics.route_failures.length,unknown_venues:harnessDiagnostics.unknown_venues.length,fallback_used:hrnzFallbackUsed,error_details:harnessDiagnostics.source_errors,unknown_venue_details:harnessDiagnostics.unknown_venues.map(row=>({date:row.date,club_label:row.club_label}))},
  raw_body_retained:false,
}));
