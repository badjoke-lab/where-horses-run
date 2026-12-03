// PR-only end-to-end integration. Mutates checkout data, not GitHub main.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {PORPROV_IDENTITY as ID,PORPROV_DAYS,parseKoniDay,buildC} from './timetable/indonesia-porprov-2026-c-source-core.mjs';
// Synthetic historical fixture, checkout-only; not a live observation.
const checkedAt='2026-10-28T00:00:00Z';
const records=PORPROV_DAYS.map(d=>buildC(parseKoniDay('<h1>'+d.dayName+', '+d.n+' November 2026</h1><p>Berkuda Berkuda Pacuan Pacuan Kuda Legok Jawa,Kabupaten Pangandaran 7-8 November '+d.firstOrLast+'</p>',d),{checkedAt}));
const a={schema_version:'indonesia-porprov-2026-legokjawa-c-v1',generated_at:checkedAt,country_id:ID.country,authority_id:ID.authority,racing_system_id:ID.system,timezone:ID.timezone,source_id:ID.source,collection_target_rank:'best_available',raw_body_retained:false,acquisition_attempt:records[0].acquisition_attempt,discovery:{method:'historical_test_fixture',source_visible_rows:2,window_visible_rows:2,rank_counts:{C:2}},window:{start_date:'2026-10-28',end_date_exclusive:'2026-11-27',days:30},records,diagnostics:{source_errors:[],parse_failures:[],unknown_venues:[],source_warnings:[]}};
fs.writeFileSync('/tmp/indonesia-porprov-c.json',JSON.stringify(a));
assert.equal(a.acquisition_attempt.status,'success',JSON.stringify(a.diagnostics));
assert.deepEqual(a.records.map(r=>r.date),['2026-11-07','2026-11-08']);
const c='data/generated/timetable/canonical/meetings.json';
const p='data/generated/timetable/public/meeting-list.json';
const beforeC=JSON.parse(fs.readFileSync(c,'utf8')),beforeP=JSON.parse(fs.readFileSync(p,'utf8'));
const ids=new Set(a.records.map(x=>x.meeting_id));
const without=(s)=>s.meetings.filter(x=>!ids.has(x.meeting_id));
const originalCanonical=without(beforeC),originalPublic=without(beforeP);
function apply(path) {
 return execFileSync(process.execPath,['scripts/timetable/apply-official-rolling-observations.mjs',
 '--artifact='+path,'--country-id=indonesia',
 '--authority-id=porprov-xv-jabar-organizer',
 '--racing-system-id=indonesia-porprov-xv-jabar-2026-pacuan-system',
 '--timezone=Asia/Jakarta'],{encoding:'utf8',timeout:75000});
}
console.log('INDONESIA_C_APPLY '+apply('/tmp/indonesia-porprov-c.json').trim());
const afterC=JSON.parse(fs.readFileSync(c,'utf8')),afterP=JSON.parse(fs.readFileSync(p,'utf8'));
const gotC=afterC.meetings.filter(x=>ids.has(x.meeting_id)),gotP=afterP.meetings.filter(x=>ids.has(x.meeting_id));
assert.equal(gotC.length,2,'exactly two PORPROV canonical rows');
assert.equal(gotP.length,2,'exactly two PORPROV public rows');
for(const x of gotP){
 assert.equal(x.country_id,'indonesia');
 assert.equal(x.racecourse_id,'indonesia--legokjawa-racecourse');
 assert.equal(x.effective_public_rank,'C');
 assert.equal(x.first_race_time_local,null);
 assert.equal(x.last_race_time_local,null);
 assert.equal(x.show_live_label,false);
 assert.equal(x.show_replay_label,false);
}
assert.deepEqual(without(afterC),originalCanonical,'unrelated canonical countries changed');
assert.deepEqual(without(afterP),originalPublic,'unrelated public countries changed');
const failed={...a,records:[],acquisition_attempt:{...a.acquisition_attempt,status:'network_error',error_code:'test_403'},discovery:{...a.discovery,source_visible_rows:0,window_visible_rows:0}};
fs.writeFileSync('/tmp/indonesia-porprov-fail.json',JSON.stringify(failed));
console.log('INDONESIA_C_FAILURE_APPLY '+apply('/tmp/indonesia-porprov-fail.json').trim());
assert.deepEqual(JSON.parse(fs.readFileSync(c,'utf8')).meetings.filter(x=>ids.has(x.meeting_id)),gotC,'source failure wiped canonical');
assert.deepEqual(JSON.parse(fs.readFileSync(p,'utf8')).meetings.filter(x=>ids.has(x.meeting_id)),gotP,'source failure wiped public');
console.log('INDONESIA_PORPROV_E2E_PASS canonical=2 public=2 unrelated unchanged failure keeps last verified');

const gapPath='/tmp/indonesia-current-gap.json';
execFileSync(process.execPath,['scripts/timetable/run-indonesia-porprov-2026-official-window.mjs','--as-of=2026-12-02','--days=30','--output='+gapPath],{encoding:'utf8'});
const gap=JSON.parse(fs.readFileSync(gapPath,'utf8'));
assert.equal(gap.acquisition_attempt.status,'implementation_gap');
assert.deepEqual(gap.records,[]);
const beforeGapC=JSON.parse(fs.readFileSync(c,'utf8')).meetings,beforeGapP=JSON.parse(fs.readFileSync(p,'utf8')).meetings;
apply(gapPath);
assert.deepEqual(JSON.parse(fs.readFileSync(c,'utf8')).meetings,beforeGapC,'retired route must not change canonical meetings');
assert.deepEqual(JSON.parse(fs.readFileSync(p,'utf8')).meetings,beforeGapP,'retired route must not change public meetings');
console.log('RETIRED_ROUTE_PRESERVATION_PASS indonesia');
