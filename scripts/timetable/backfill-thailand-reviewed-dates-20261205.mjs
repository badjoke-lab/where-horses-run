import fs from 'node:fs';
import assert from 'node:assert/strict';
import {THAILAND_AUTHORITY_ID,THAILAND_SYSTEM_ID,THAILAND_SOURCE_ID,THAILAND_TIMEZONE,THAILAND_RACECOURSE_ID,THAILAND_SOURCE_URL} from './thailand-rbsc-calendar-core.mjs';
import {validateCalendarAuthorityMetadataV1} from './calendar-authority-metadata.mjs';
const seed=JSON.parse(fs.readFileSync('data/static/thailand-rbsc-2027-reviewed-fixture-gap-v1.json','utf8'));
assert.equal(seed.schema_version,'thailand-reviewed-fixture-gap-v1');
assert.equal(seed.source_url,THAILAND_SOURCE_URL);
assert.equal(seed.records.length,13);
const checked=seed.review_date+'T00:00:00+09:00';
const known=new Set(JSON.parse(fs.readFileSync('data/generated/timetable/canonical/meetings.json','utf8')).meetings.map(r=>r.meeting_id));
const published=new Set(JSON.parse(fs.readFileSync('data/generated/timetable/public/meeting-list.json','utf8')).meetings.map(r=>r.meeting_id));
const all=seed.records.map(({date,racecourse_id})=>{
  assert.equal(racecourse_id,THAILAND_RACECOURSE_ID);
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(date)&&new Date(date+'T00:00:00Z').toISOString().slice(0,10)===date);
  const e={source_id:THAILAND_SOURCE_ID,official_source_url:seed.source_url,observed_at:checked,successfully_verified_at:checked,acquisition_method:'reviewed',review:{reviewed_at:checked,reviewer:'ChatGPT source review',evidence_reference:'Publicly indexed RBSC upcoming race days and organizer ticket listing; review date precision only.'}};
  const record={meeting_id:'thailand-rbsc-'+date,country_id:'thailand',authority_id:THAILAND_AUTHORITY_ID,racing_system_id:THAILAND_SYSTEM_ID,racecourse_id,date,timezone:THAILAND_TIMEZONE,capability_rank:'C',first_race_time_local:null,last_race_time_local:null,timetable_rows:[],source_id:THAILAND_SOURCE_ID,source_url:seed.source_url,source_label:'RBSC published upcoming race days — reviewed dates',detail_observation:{status:'not_applicable',evaluated_capability_rank:'C',race_count:0},evidence_support:{meeting_identity:e,meeting_date:e}};
  assert.deepEqual(validateCalendarAuthorityMetadataV1({evidence_support:record.evidence_support},record.meeting_id),[]);
  return record;
});
assert.equal(new Set(all.map(r=>r.meeting_id)).size,13);
if(process.argv.includes('--verify')){
  for(const r of all){assert.ok(known.has(r.meeting_id),'Missing canonical '+r.meeting_id);assert.ok(published.has(r.meeting_id),'Missing public '+r.meeting_id);}
  console.log('RBSC_REVIEWED_GAPS_VERIFIED: '+JSON.stringify({count:all.length,dates:all.map(r=>r.date)}));
}else{
  const records=all.filter(r=>!known.has(r.meeting_id));
  fs.mkdirSync('.calendar-thailand-reviewed',{recursive:true});
  fs.writeFileSync('.calendar-thailand-reviewed/observations.json',JSON.stringify({schema_version:'thailand-reviewed-fixture-gap-v1',generated_at:checked,country_id:'thailand',records,window:{coverage_claim:'reviewed_positive_dates_only'}},null,2)+'\n');
  console.log('RBSC_REVIEWED_GAPS_TO_ADD: '+JSON.stringify({count:records.length,dates:records.map(r=>r.date),live_acquisition_success:false}));
}
