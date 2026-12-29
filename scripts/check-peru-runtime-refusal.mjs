import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'whr-peru-refusal-'));
const preload=path.join(dir,'mock.mjs');
fs.writeFileSync(preload,`
import fs from 'node:fs';
let calls=0;
globalThis.fetch=async(url)=>{
  calls++;
  fs.appendFileSync(process.env.WHR_CALLS,String(url)+'\\n');
  if(process.env.WHR_SCENARIO==='detail_refusal'&&calls===1)
    return new Response(JSON.stringify({reuniones:[{id_reunion:102454}]}),{status:200});
  if(process.env.WHR_SCENARIO==='empty')
    return new Response(JSON.stringify({reuniones:[]}),{status:200});
  if(process.env.WHR_SCENARIO==='invalid_json')
    return new Response('<html>placeholder</html>',{status:200});
  return new Response('',{status:Number(process.env.WHR_STATUS)});
};
`);
function run(scenario,status){
 const out=path.join(dir,scenario+'-'+status+'.json');
 const calls=out+'.calls';
 const r=spawnSync(process.execPath,['--import',pathToFileURL(preload).href,'scripts/timetable/run-peru-monterrico-official-window.mjs','--as-of=2026-12-15','--days=3','--output='+out],{encoding:'utf8',env:{...process.env,WHR_SCENARIO:scenario,WHR_STATUS:String(status),WHR_CALLS:calls}});
 assert.equal(r.status,0,r.stderr);
 return {artifact:JSON.parse(fs.readFileSync(out,'utf8')),calls:fs.readFileSync(calls,'utf8').trim().split('\n')};
}
try{
 for(const status of [401,403,429,451]){
   const {artifact:a,calls}=run('refusal',status);
   assert.equal(calls.length,1);
   assert.equal(a.records.length,0);
   assert.equal(a.acquisition_attempt.status,'network_error');
   assert.equal(a.acquisition_attempt.error_code,'http_'+status);
   assert.equal(a.window.coverage_claim,'fetch_failed');
   assert.equal(a.discovery.date_requests_attempted,1);
   assert.equal(a.diagnostics.error_counts['not_attempted_after_http_'+status],2);
   assert.ok(a.diagnostics.dates.every(x=>x.status==='source_error'));
 }
 for(const status of [404,410]){
   const {artifact:a,calls}=run('missing_endpoint',status);
   assert.equal(calls.length,3,'each date is attempted once, not retried');
   assert.equal(a.records.length,0);
   assert.equal(a.discovery.date_requests_successful,0);
   assert.equal(a.discovery.date_requests_attempted,3);
   assert.equal(a.acquisition_attempt.error_code,'http_'+status);
   assert.equal(a.window.coverage_claim,'fetch_failed');
   assert.equal(a.diagnostics.error_counts['http_'+status],3);
   assert.ok(a.diagnostics.dates.every(x=>x.status==='source_error'));
 }
 const {artifact:d,calls:dc}=run('detail_refusal',403);
 assert.equal(dc.length,2);
 assert.equal(d.records.length,1);
 assert.equal(d.diagnostics.source_refusal,'http_403');
 assert.equal(d.discovery.date_requests_attempted,1);
 assert.equal(d.window.coverage_claim,'partial');
 assert.equal(d.diagnostics.error_counts.not_attempted_after_http_403,2);
 const {artifact:e,calls:ec}=run('empty',200);
 assert.equal(ec.length,3);
 assert.equal(e.discovery.date_requests_successful,3);
 assert.equal(e.window.coverage_claim,'source_window_complete');
 const {artifact:j,calls:jc}=run('invalid_json',200);
 assert.equal(jc.length,3);
 assert.equal(j.records.length,0);
 assert.equal(j.diagnostics.error_counts.invalid_json,3);
 assert.equal(j.window.coverage_claim,'fetch_failed');
 console.log('PERU_RUNTIME_REFUSAL: pass');
}finally{fs.rmSync(dir,{recursive:true,force:true})}
