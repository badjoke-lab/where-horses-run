import fs from 'node:fs';
import assert from 'node:assert/strict';
import { QATAR_RACECOURSES,QATAR_AUTHORITY_ID,QATAR_SYSTEM_ID,QATAR_SOURCE_ID,QATAR_TIMEZONE } from './qatar-qrec-calendar-core.mjs';
import { validateCalendarAuthorityMetadataV1 } from './calendar-authority-metadata.mjs';
const seed=JSON.parse(fs.readFileSync('data/static/qatar-2026-december-reviewed-fixture-gap-v1.json','utf8'));
const canonical=JSON.parse(fs.readFileSync('data/generated/timetable/canonical/meetings.json','utf8'));
const publicList=JSON.parse(fs.readFileSync('data/generated/timetable/public/meeting-list.json','utf8'));
assert.equal(seed.schema_version,'qatar-reviewed-fixture-gap-v1');
assert.equal(seed.records.length,6);
assert.equal(seed.source_url,'https://www.qrec.gov.qa/race-calendar-2026-2027');
const checked=seed.review_date+'T00:00:00+09:00';
const known=new Set(canonical.meetings.map(r=>r.meeting_id));
const publicIds=new Set(publicList.meetings.map(r=>r.meeting_id));
const all=seed.records.map(({date,venue})=>{
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(date)&&new Date(date+'T00:00:00Z').toISOString().slice(0,10)===date);
  const v=QATAR_RACECOURSES[venue];assert.ok(v);
  const meeting_id='qatar-qrec-'+venue+'-racecourse-'+date;
  const evidence={source_id:QATAR_SOURCE_ID,official_source_url:seed.source_url,observed_at:checked,successfully_verified_at:checked,acquisition_method:'reviewed',review:{reviewed_at:checked,reviewer:'ChatGPT source review',evidence_reference:'Publicly indexed English and Arabic official season programme; review date precision only.'}};
  return {meeting_id,country_id:'qatar',authority_id:QATAR_AUTHORITY_ID,racing_system_id:QATAR_SYSTEM_ID,racecourse_id:v.id,date,timezone:QATAR_TIMEZONE,capability_rank:'C',first_race_time_local:null,last_race_time_local:null,timetable_rows:[],source_id:QATAR_SOURCE_ID,source_url:seed.source_url,source_label:'QREC published season programme — reviewed dates',detail_observation:{status:'source_error'},evidence_support:{meeting_identity:evidence,meeting_date:evidence}};
});
assert.equal(new Set(all.map(r=>r.meeting_id)).size,6);
for(const r of all)assert.deepEqual(validateCalendarAuthorityMetadataV1({evidence_support:r.evidence_support},r.meeting_id),[]);
if(process.argv.includes('--verify')){
  for(const r of all){assert.ok(known.has(r.meeting_id),'Missing canonical '+r.meeting_id);assert.ok(publicIds.has(r.meeting_id),'Missing public '+r.meeting_id);}
  console.log('QATAR_REVIEWED_GAPS_VERIFIED: '+JSON.stringify({count:all.length,dates:all.map(r=>r.date)}));
}else{
  // Do not overwrite newer canonical evidence or repeatedly freshen old reviewed rows.
  const records=all.filter(r=>!known.has(r.meeting_id));
  fs.mkdirSync('.calendar-qatar-reviewed',{recursive:true});
  fs.writeFileSync('.calendar-qatar-reviewed/observations.json',JSON.stringify({schema_version:'qatar-reviewed-fixture-gap-v1',generated_at:checked,country_id:'qatar',records,window:{coverage_claim:'reviewed_positive_dates_only'}},null,2)+'\n');
  console.log('QATAR_REVIEWED_GAPS_TO_ADD: '+JSON.stringify({count:records.length,dates:records.map(r=>r.date),live_api_success:false}));
}
