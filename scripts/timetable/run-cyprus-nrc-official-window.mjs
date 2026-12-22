import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {NRC_PROGRAMME_LANDING,NRC_PROGRAMME_DOCUMENT,programmeDocumentLink,buildProgrammeReview,unusableMonthlyProgrammeMonths,alternateProgrammeRows} from './cyprus-nrc-alternate-programme.mjs';
import {CYPRUS_AUTHORITY_ID,CYPRUS_SCHEDULE_URL,CYPRUS_SOURCE_ID,CYPRUS_SYSTEM_ID,CYPRUS_TIMEZONE,buildCyprusMeetingRecord,parseNrcSchedulePage,parseNrcSchedulePdfText,resolveNrcWindow} from './cyprus-nrc-calendar-core.mjs';

function arg(n,f=null){const p='--'+n+'=';const v=process.argv.find(x=>x.startsWith(p));return v?v.slice(p.length):f;}
function plusDays(date,count){const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+count);return d.toISOString().slice(0,10);}
function localDate(now=new Date()){const p=new Intl.DateTimeFormat('en-CA',{timeZone:CYPRUS_TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);const v=Object.fromEntries(p.filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));return v.year+'-'+v.month+'-'+v.day;}
function write(file,value){const t=path.resolve(file);fs.mkdirSync(path.dirname(t),{recursive:true});fs.writeFileSync(t,JSON.stringify(value,null,2)+'\n');}
function ranks(records){return Object.fromEntries(['C','B','B+','A','A+'].map(rank=>[rank,records.filter(r=>r.capability_rank===rank).length]));}
function completions(records){return Object.fromEntries(['promoted','complete_current_best_available','pending_publication','retry_required','implementation_gap','not_applicable'].map(n=>[n,records.filter(r=>r.acquisition_completion?.disposition===n).length]));}

function approvedNrcUrl(value){
  const u=new URL(value);
  if(u.protocol!=='https:'||!['www.nicosiaraceclub.com.cy','nicosiaraceclub.com.cy'].includes(u.hostname)||u.username||u.password) throw new Error('NRC URL outside approved HTTPS hosts: '+u.hostname);
  return u.href;
}

function curlVerified(url,{timeoutMs,accept}){
  const body=execFileSync('curl',['-L','--proto','=https','--proto-redir','=https','--max-redirs','5','--fail','--silent','--show-error','--max-time',String(Math.ceil(timeoutMs/1000)),'--user-agent','Mozilla/5.0 (compatible; WhereHorsesRun/1.0; +https://whr.badjoke-lab.com/)','--header','Accept: '+accept,'--header','Accept-Language: en-US,en;q=0.9,el;q=0.7','--write-out','\n%{url_effective}',approvedNrcUrl(url)],{encoding:null,maxBuffer:8*1024*1024});
  const marker=body.lastIndexOf(10);
  if(marker<1) throw new Error('curl returned empty body or missing final URL');
  return {buffer:body.subarray(0,marker),url:approvedNrcUrl(body.subarray(marker+1).toString('utf8'))};
}

function isAccessDenial(error) {
  return /HTTP\s+(?:401|403|429|451)\b|returned error:\s*(?:401|403|429|451)\b/i.test(String(error?.message??error));
}

async function getVerified(url,{timeoutMs=20000,accept}={}){
  approvedNrcUrl(url);
  try{
    const r=await fetch(url,{redirect:'follow',headers:{'user-agent':'Mozilla/5.0 (compatible; WhereHorsesRun/1.0; +https://whr.badjoke-lab.com/)','accept':accept,'accept-language':'en-US,en;q=0.9,el;q=0.7'},signal:AbortSignal.timeout(timeoutMs)});
    const final=approvedNrcUrl(r.url||url);
    if(!r.ok) throw new Error('HTTP '+r.status+' '+final);
    const buffer=Buffer.from(await r.arrayBuffer());
    if(!buffer.length) throw new Error('empty response '+final);
    return {buffer,url:final};
  }catch(fetchError){
    if(isAccessDenial(fetchError)) throw fetchError;
    try{return curlVerified(url,{timeoutMs,accept});}
    catch(curlError){
      if(isAccessDenial(curlError)) throw curlError;
      const original='fetch failed: '+String(fetchError?.cause?.code??fetchError?.message??fetchError)+'; curl fallback failed: '+String(curlError?.message??curlError);
      const code=fetchError?.cause?.code;
      if(!['UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY'].includes(code)) throw new Error(original);
      try{
        const raw=execFileSync('python3',['scripts/timetable/fetch-nrc-verified-chain.py',approvedNrcUrl(url),String(Math.ceil(timeoutMs/1000)),accept],{encoding:null,maxBuffer:12*1024*1024,timeout:90000});
        const result=JSON.parse(raw.toString('utf8'));
        const final=approvedNrcUrl(result.url);
        const buffer=Buffer.from(result.body_base64,'base64');
        if(!buffer.length) throw new Error('empty verified-chain response');
        console.log('NRC_VERIFIED_CHAIN_FALLBACK '+JSON.stringify({url:final,issuer:result.issuer,trust:'system_roots_only'}));
        return {buffer,url:final};
      }catch(chainError){throw new Error(original+'; verified intermediate fallback failed: '+String(chainError?.message??chainError));}
    }
  }
}

async function getHtml(url,{timeoutMs=20000}={}){
  const r=await getVerified(url,{timeoutMs,accept:'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5'});
  return {html:r.buffer.toString('utf8'),url:r.url};
}

async function getBuffer(url,{timeoutMs=20000}={}){
  const r=await getVerified(url,{timeoutMs,accept:'application/pdf,*/*;q=0.5'});
  if(r.buffer.subarray(0,5).toString('ascii')!=='%PDF-') throw new Error('NRC response is not a PDF: '+r.url);
  return r;
}

async function pdfText(buffer){
  const doc=await getDocument({data:new Uint8Array(buffer),disableWorker:true}).promise;
  const pages=[];
  for(let i=1;i<=doc.numPages;i+=1){
    const page=await doc.getPage(i);
    const content=await page.getTextContent();
    pages.push(content.items.map(x=>x.str??'').join(' '));
  }
  return pages.join('\n');
}

function monthsForWindow(start,days){
  const set=new Set();
  for(let i=0;i<days;i+=1){
    const d=new Date(start+'T00:00:00Z');
    d.setUTCDate(d.getUTCDate()+i);
    set.add(d.toISOString().slice(0,7));
  }
  return [...set];
}

const output=arg('output'),days=Number(arg('days','30')),start=arg('as-of',localDate());
if(!output) throw new Error('--output=<path> is required');
if(!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new Error('--as-of must be YYYY-MM-DD');
if(!Number.isInteger(days)||days<1||days>120) throw new Error('--days must be 1..120');

async function fetchAlternateProgramme(fetchImpl=fetch) {
  const reviewedFetch=async (url,accept)=>{
    const response=await fetchImpl(approvedNrcUrl(url),{redirect:'error',headers:{accept,'user-agent':'Mozilla/5.0 (compatible; WhereHorsesRun/1.0; +https://whr.badjoke-lab.com/)'},signal:AbortSignal.timeout(20000)});
    if(!response.ok) throw new Error('NRC alternate review HTTP '+response.status);
    const buffer=Buffer.from(await response.arrayBuffer());
    if(!buffer.length||buffer.length>8*1024*1024) throw new Error('NRC alternate review invalid response size');
    return {buffer,url:approvedNrcUrl(response.url)};
  };
  const landing=await reviewedFetch(NRC_PROGRAMME_LANDING,'text/html');
  const documentUrl=programmeDocumentLink(landing.buffer.toString('utf8'),landing.url);
  const pdf=await reviewedFetch(documentUrl,'application/pdf');
  if(pdf.buffer.subarray(0,5).toString('ascii')!=='%PDF-') throw new Error('NRC alternate programme is not a PDF');
  if (pdf.url!==NRC_PROGRAMME_DOCUMENT) throw new Error('NRC alternate programme redirected to a different document');

  return { text:await pdfText(pdf.buffer),url:pdf.url };
}

// Explicit review path remains available for non-promotable probes. Never dispatched by the regular
// schedule; produces a distinct non-promotion artifact. No fallback on denial.
if (process.argv.includes('--alternate-programme-review')) {
  const checkedAt=new Date().toISOString();
  const {text,url}=await fetchAlternateProgramme();
  const artifact=buildProgrammeReview(text,{months:monthsForWindow(start,days),sourceUrl:url,checkedAt});
  artifact.rows=artifact.rows.filter(r=>r.date>=start&&r.date<plusDays(start,days));
  write(output,artifact);
  console.log(JSON.stringify({output,rows:artifact.rows.length,failures:artifact.failures,review_status:artifact.review_status}));
  process.exit(artifact.rows.length ? 0 : 1);
}

const end=plusDays(start,days),generatedAt=new Date().toISOString(),sourceErrors=[],parseFailures=[],sourceWarnings=[];
let allRows=[],scheduleUrl=CYPRUS_SCHEDULE_URL,links=[];

const requestedMonths=monthsForWindow(start,days),verifiedMonths=[];
const scheduleFailures=[];
for(const candidate of [CYPRUS_SCHEDULE_URL,'https://nicosiaraceclub.com.cy/schedule.aspx']){
  let page;
  try{page=await getHtml(candidate);}
  catch(e){scheduleFailures.push({stage:'schedule_page',source_url:candidate,error:String(e?.message??e)});if(isAccessDenial(e)) break;continue;}
  try{
    const final=new URL(page.url||candidate);
    if(final.protocol!=='https:'||!['www.nicosiaraceclub.com.cy','nicosiaraceclub.com.cy'].includes(final.hostname)) throw new Error('NRC schedule redirect outside approved HTTPS hosts');
    links=parseNrcSchedulePage(page.html,{sourceUrl:final.href});
    scheduleUrl=final.href;
    break;
  }catch(e){scheduleFailures.push({stage:'schedule_page_parse',source_url:candidate,error:String(e?.message??e)});}
}
if(links.length) sourceWarnings.push(...scheduleFailures);
else for(const e of scheduleFailures) (e.stage==='schedule_page_parse'?parseFailures:sourceErrors).push(e);

if(links.length){
  const byMonth=new Map(links.map(x=>[x.month,x]));
  for(const key of requestedMonths){
    const month=Number(key.slice(5,7));
    const link=byMonth.get(month);
    if(!link){parseFailures.push({stage:'monthly_link',month:key,error:'official monthly schedule link missing'});continue;}
    try{
      const pdf=await getBuffer(link.url);
      try{
        const final=new URL(pdf.url||link.url);
        if(final.protocol!=='https:'||!['www.nicosiaraceclub.com.cy','nicosiaraceclub.com.cy'].includes(final.hostname)) throw new Error('NRC PDF redirect outside approved HTTPS hosts');
        const text=await pdfText(pdf.buffer);
        const rows=parseNrcSchedulePdfText(text,{sourceUrl:final.href,expectedMonth:month});
        if(rows.some(r=>r.date.slice(0,7)!==key)) throw new Error('NRC monthly PDF source year mismatch: '+key);
        allRows.push(...rows);
        verifiedMonths.push(key);
      }catch(e){parseFailures.push({stage:'monthly_pdf_parse',month:key,source_url:link.url,error:String(e?.message??e)});}
    }catch(e){sourceErrors.push({stage:'monthly_pdf_fetch',month:key,source_url:link.url,error:String(e?.message??e)});if(isAccessDenial(e)) break;}
  }
}

// Separate documented source only for the known stale-year or recognized-empty monthly PDF failure. Never after
// a fetch denial or network error. The primary month remains unverified even
// when alternate dates are available: keep partial coverage and diagnostics.
const alternateMonths=unusableMonthlyProgrammeMonths({parseFailures,sourceErrors,sourceWarnings,verifiedMonths});
let alternateCount=0;
if(alternateMonths.length){
  try{
    const programme=await fetchAlternateProgramme();
    const alternate=alternateProgrammeRows(programme.text,{months:alternateMonths,sourceUrl:programme.url,checkedAt:generatedAt});
    allRows.push(...alternate.rows);
    alternateCount=alternate.rows.length;
    for(const failure of alternate.failures) parseFailures.push({stage:'alternate_programme_parse',...failure,source_url:programme.url});
  }catch(e){
    sourceErrors.push({stage:'alternate_programme_fetch_or_extract',source_url:NRC_PROGRAMME_DOCUMENT,error:String(e?.message??e)});
  }
}

allRows=[...new Map(allRows.map(r=>[r.date,r])).values()].sort((a,b)=>a.date.localeCompare(b.date));
const result=resolveNrcWindow({rows:allRows,requestedMonths,verifiedMonths,sourceErrors,parseFailures,start,end});
const status=result.status;
const records=result.rows.map(r=>buildCyprusMeetingRecord(r,{checkedAt:generatedAt}));
const artifact={
  schema_version:'cyprus-nrc-official-window-candidates-v1',generated_at:generatedAt,country_id:'cyprus',
  authority_id:CYPRUS_AUTHORITY_ID,racing_system_id:CYPRUS_SYSTEM_ID,timezone:CYPRUS_TIMEZONE,source_id:CYPRUS_SOURCE_ID,
  collection_target_rank:'best_available',raw_body_retained:false,
  acquisition_attempt:{attempted_at:generatedAt,status,source_id:CYPRUS_SOURCE_ID,route_id:'nrc-meetings-schedule',error_code:status==='network_error'?'nrc_schedule_fetch_failed':(status==='parser_failure'?'nrc_schedule_parse_failed':null)},
  discovery:{method:'official_nrc_schedule_page_and_monthly_pdfs',source_url:scheduleUrl,source_visible_rows:allRows.length,alternate_programme_positive_rows:alternateCount,alternate_programme_months:alternateMonths,requested_months:requestedMonths,verified_months:verifiedMonths,source_documents:links.filter(x=>requestedMonths.some(key=>Number(key.slice(5,7))===x.month)).map(x=>x.url),rank_counts:ranks(records),completion_counts:completions(records)},
  window:{start_date:start,end_date_exclusive:end,days,coverage_claim:result.coverage_claim,coverage_note:'Nicosia Race Club is the sole authorised Cyprus organiser and states that all races are held at Nicosia Racecourse. The automatic route publishes official monthly-PDF meeting dates plus that physical venue at rank C. Only a confirmed wrong-year or recognized-empty monthly PDF can use the separately registered official programme date headers; this is positive evidence, never complete-month coverage. Performance Start Time is not interpreted as race post time; source absence is not non-running evidence.'},
  records,diagnostics:{source_errors:sourceErrors,parse_failures:parseFailures,unknown_venues:[],source_warnings:sourceWarnings}
};
write(output,artifact);
console.log(JSON.stringify({output,start_date:start,end_date_exclusive:end,source_visible_rows:allRows.length,meetings_emitted:records.length,dates:records.map(r=>r.date),rank_counts:ranks(records),completion_counts:completions(records),source_errors:sourceErrors.length,parse_failures:parseFailures.length,verified_months:verifiedMonths,coverage_claim:result.coverage_claim,source_warnings:sourceWarnings,raw_body_retained:false}));
