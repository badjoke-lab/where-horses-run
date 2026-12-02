import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
const cases=[
 ['run-malta-presidents-cup-2026-reviewed-c-window','2026-11-08','malta-reviewed-system'],
 ['run-oman-national-day-2026-reviewed-c-window','2026-11-21','oman-source-led-racing-system'],
 ['run-russia-grozny-2026-official-window','2026-10-30','russia-grozny-thoroughbred-system'],
 ['run-indonesia-porprov-2026-official-window','2026-11-07','indonesia-porprov-xv-jabar-2026-pacuan-system']
];
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'whr-fixed-date-gap-'));
try{
 for(const [runner,past,system] of cases){
  for(const start of [past,'2026-12-01','2027-01-01']){
   const file=path.join(dir,runner+'.json');
   execFileSync(process.execPath,['scripts/timetable/'+runner+'.mjs','--as-of='+start,'--days=30','--output='+file]);
   const a=JSON.parse(fs.readFileSync(file,'utf8'));
   assert.equal(a.racing_system_id,system);
   assert.equal(a.acquisition_attempt.status,'implementation_gap');
   assert.equal(a.source_access,'not_attempted');
   assert.equal(a.window.coverage_claim,'none');
   assert.deepEqual(a.records,[]);
   assert.equal(a.diagnostics.source_errors[0].stage,'implementation_gap');
   assert.equal(Object.hasOwn(a,'superseded_meeting_ids'),false);
  }
 }
 console.log('FIXED_DATE_REFRESH_GAP_PASS 4 routes x 3 windows; no fixed records, no false success, no removal request');
}finally{fs.rmSync(dir,{recursive:true,force:true})}
