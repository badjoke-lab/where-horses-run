import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

// Real PDF.js decode of generated fixture PDFs; no original source body or network.
function pdf(lines) {
  const escape=x=>x.replace(/[()\\]/g,'\\$&');
  const stream='BT /F1 12 Tf 36 760 Td '+lines.map((x,i)=>(i?'0 -20 Td ':'')+'('+escape(x)+') Tj').join('\n')+' ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream'];
  let result='%PDF-1.4\n',offsets=[0];
  for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(result));result+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n';}
  const xref=Buffer.byteLength(result);
  return Buffer.from(result+'xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'whr-nrc-fallback-'));
try{
  const monthly2026=pdf(['Performance Date Day Start Time','1 02/01/26 Friday 15:00']);
  const monthlyEmpty=pdf(['Performance Date Day Start Time','No dated rows']);
  const monthlyUnknown=pdf(['Unrecognised layout','No dated rows']);
  const monthly2027=pdf(['Performance Date Day Start Time','1 06/01/27 Wednesday 15:00']);
  const programme2027=pdf(['RACE PROGRAMME TABLE','1 2 3','FRIDAY 1/1/27 WEDNESDAY 6/1/27 SUNDAY 10/1/27']);
  const programme2026=pdf(['RACE PROGRAMME TABLE','1','FRIDAY 2/1/26']);
  const mock=path.join(tmp,'mock.mjs');
  const responses={monthlyEmpty:monthlyEmpty.toString('base64'),monthlyUnknown:monthlyUnknown.toString('base64'),monthly2026:monthly2026.toString('base64'),monthly2027:monthly2027.toString('base64'),programme2027:programme2027.toString('base64'),programme2026:programme2026.toString('base64')};
  fs.writeFileSync(mock,`import fs from 'node:fs';
const responses=${JSON.stringify(responses)}, base='https://www.nicosiaraceclub.com.cy/', mode=process.env.NRC_TEST_MODE;
globalThis.fetch=async url=>{
  fs.appendFileSync(process.env.NRC_TEST_REQUESTS,url+'\\n');
  const bytes=x=>Buffer.from(x,'base64'), ok=body=>({ok:true,status:200,url,arrayBuffer:async()=>body});
  if(url===base+'schedule.aspx')return ok(Buffer.from("<h1>Race Meetings Schedule</h1><a href='#' onClick=\\"MM_openBrWindow('html_pages/schedule_jan.pdf','','toolbar=no')\\">January</a>"));
  if(url===base+'html_pages/schedule_jan.pdf'){
    if(mode==='denied')return {ok:false,status:403,url};
    return ok(bytes(mode==='normal' ? responses.monthly2027 : mode==='empty' ? responses.monthlyEmpty : mode==='unknown' ? responses.monthlyUnknown : responses.monthly2026));
  }
  if(url===base+'races.aspx')return ok(Buffer.from('<h1>Races Schedule</h1><a href="html_pages/teliko.pdf">go</a>'));
  if(url===base+'html_pages/teliko.pdf'){
    if(mode==='alternate-denied')return {ok:false,status:429,url};
    return ok(bytes(mode==='alternate-old' ? responses.programme2026 : responses.programme2027));
  }
  throw Error('unexpected request '+url);
};`);
  function run(mode){
    const output=path.join(tmp,mode+'.json'),requests=path.join(tmp,mode+'.requests');
    execFileSync(process.execPath,['--import',mock,'scripts/timetable/run-cyprus-nrc-official-window.mjs','--as-of=2027-01-01','--days=15','--output='+output],{encoding:'utf8',timeout:30000,env:{...process.env,NRC_TEST_MODE:mode,NRC_TEST_REQUESTS:requests}});
    return {a:JSON.parse(fs.readFileSync(output,'utf8')),requests:fs.readFileSync(requests,'utf8').trim().split('\n')};
  }
  const normal=run('normal');
  assert.equal(normal.requests.length,2);
  assert.deepEqual(normal.a.records.map(x=>x.date),['2027-01-06']);
  assert.equal(normal.a.records[0].source.source_id,'nrc-meetings-schedule');
  assert.equal(normal.a.window.coverage_claim,'official_source_visible_horizon');
  const fallback=run('stale');
  assert.equal(fallback.requests.length,4);
  assert.deepEqual(fallback.a.records.map(x=>x.date),['2027-01-01','2027-01-06','2027-01-10']);
  assert.ok(fallback.a.records.every(x=>x.capability_rank==='C'&&x.source.source_id==='nrc-official-race-programme'&&x.first_race_time_local===null&&x.last_race_time_local===null&&x.timetable_rows.length===0));
  assert.equal(fallback.a.window.coverage_claim,'source_visible_partial');
  assert.deepEqual(fallback.a.discovery.verified_months,[]);
  assert.equal(fallback.a.diagnostics.parse_failures.length,1);
  const empty=run('empty');
  assert.equal(empty.requests.length,4);
  assert.deepEqual(empty.a.records.map(x=>x.date),['2027-01-01','2027-01-06','2027-01-10']);
  assert.equal(empty.a.window.coverage_claim,'source_visible_partial');
  const unknown=run('unknown');
  assert.equal(unknown.requests.length,2);
  assert.equal(unknown.a.records.length,0);
  const denied=run('denied');
  assert.equal(denied.requests.length,2);
  assert.equal(denied.a.records.length,0);
  assert.equal(denied.a.acquisition_attempt.status,'network_error');
  const old=run('alternate-old');
  assert.equal(old.requests.length,4);
  assert.equal(old.a.records.length,0);
  assert.equal(old.a.acquisition_attempt.status,'parser_failure');
  const alternateDenied=run('alternate-denied');
  assert.equal(alternateDenied.requests.length,4);
  assert.equal(alternateDenied.a.records.length,0);
  assert.equal(alternateDenied.a.acquisition_attempt.status,'network_error');
  console.log('CYPRUS_NRC_FALLBACK: 7 end-to-end cases passed (real PDF.js, mocked network)');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
