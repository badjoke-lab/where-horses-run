import fs from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {deriveBestAvailableRank} from './best-available-rank.mjs';
import {classifyAcquisitionCompletion} from './acquisition-completion.mjs';

// Bounded editorial intake, not an automated source fetch or a public timetable.
// The two source-visible dates were corroborated in the venue calendar and the
// December 2026 DH Sport Travkalender. No source body or event titles retained.
export const SOURCE='https://www.fvb-odense.dk/kalender/';
export const CROSSCHECK='https://www.danskhv.dk/media/cxndkwo2/travkalender-december-2026-endelig.pdf';
export const VENUE='Fyens Væddeløbsbane';
export const RACECOURSE_ID='denmark--fyens-vaeddeloebsbane';
export const AUTHORITY_ID='fyens-vaeddeloebsbane';
export const OBSERVATIONS=Object.freeze(['2026-12-04','2026-12-12']);
export const REVIEW_DATE='2026-11-29';
export const TIMEZONE='Europe/Copenhagen';
function date(value){
  if(typeof value!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(value))throw Error('invalid ISO date');
  const d=new Date(value+'T00:00:00Z');
  if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==value)throw Error('invalid date');
  return value;
}
export function buildIntake({asOf,days=30,observations=OBSERVATIONS}){
  date(asOf);
  if(!Number.isInteger(days)||days<1||days>120)throw Error('invalid days');
  if(!Array.isArray(observations)||observations.length!==OBSERVATIONS.length||
    new Set(observations).size!==observations.length||
    observations.some(d=>!OBSERVATIONS.includes(date(d))))throw Error('unreviewed dates');
  const end=new Date(asOf+'T00:00:00Z');
  end.setUTCDate(end.getUTCDate()+days);
  const until=end.toISOString().slice(0,10);
  const records=observations.filter(d=>d>=asOf&&d<until).sort().map(d=>{
    const row={country_id:'denmark',racing_code:'harness',physical_venue_name:VENUE,
      racecourse_id:RACECOURSE_ID,authority_id:AUTHORITY_ID,date:d,timezone:TIMEZONE,
      first_race_time_local:null,last_race_time_local:null,timetable_rows:[],
      source:{official_url:SOURCE,crosscheck_url:CROSSCHECK,checked_date:REVIEW_DATE,
        extraction_method:'bounded_editorial_review_no_network'},
      review_status:'needs_review',
      detail_observation:{status:'unverified',evaluated_capability_rank:'C'},
      acquisition_attempt:{status:'implementation_gap'}};
    const capability_rank=deriveBestAvailableRank(row,[]);
    return {...row,capability_rank,acquisition_completion:classifyAcquisitionCompletion(
      {...row,capability_rank},{technical_capability_rank:'C'})};
  });
  return {schema_version:'denmark-fyens-trav-staged-intake-v1',
    country_id:'denmark',source_access:'reviewed_no_network',
    rights_status:'REVIEW_REQUIRED',rights_review_scope:'One venue, two bare dates only; no recurring source fetch; terms applicability not resolved',
    raw_body_retained:false,production_routing:false,canonical_writes:false,public_writes:false,
    blockers:['source_method_field_rights_review','higher_detail_route_review','stream_scope_review'],
    window:{start_date:asOf,end_date_exclusive:until,days,coverage_claim:'two dated venue observations only; absence is not non-running evidence'},
    records};
}
function selfTest(){
  const out=buildIntake({asOf:'2026-11-29'});
  assert.deepEqual(out.records.map(r=>r.date),OBSERVATIONS);
  assert(out.records.every(r=>r.capability_rank==='C'&&r.racecourse_id===RACECOURSE_ID&&r.first_race_time_local===null&&r.last_race_time_local===null&&r.timetable_rows.length===0&&r.acquisition_completion.disposition==='implementation_gap'));
  const venues=JSON.parse(fs.readFileSync('data/static/racecourses.json','utf8'));
  const venue=venues.filter(v=>v.id===RACECOURSE_ID);
  assert.equal(venue.length,1);
  assert.equal(venue[0].country_id,'denmark');
  assert.equal(venue[0].status,'active');
  assert(venue[0].racing_types.includes('harness-racing'));
  const inventory=JSON.parse(fs.readFileSync('data/static/authority-source-inventory.json','utf8'));
  assert.equal(inventory.records.filter(r=>r.authority_id===AUTHORITY_ID&&r.official_source_id==='fyens-venue-calendar').length,1);
  assert.equal(out.production_routing,false);
  assert.equal(out.canonical_writes,false);
  assert.equal(out.public_writes,false);
  assert.equal(out.rights_status,'REVIEW_REQUIRED');
  assert.equal(buildIntake({asOf:'2026-12-04',days:1}).records.length,1);
  assert.equal(buildIntake({asOf:'2026-12-05',days:3}).records.length,0);
  assert.equal(buildIntake({asOf:'2026-12-12',days:1}).records.length,1);
  assert.equal(buildIntake({asOf:'2026-12-13'}).records.length,0);
  assert.equal(buildIntake({asOf:'2027-12-04'}).records.length,0);
  assert.throws(()=>buildIntake({asOf:'2026-02-30'}));
  assert.throws(()=>buildIntake({asOf:'2026-11-29',days:0}));
  assert.throws(()=>buildIntake({asOf:'2026-11-29',observations:['2026-12-04','2026-12-04']}));
  assert.throws(()=>buildIntake({asOf:'2026-11-29',observations:['2026-12-04','2027-12-12']}));
  console.log('DENMARK_FYENS_TRAV_STAGED_INTAKE_PASS');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.includes('--self-test'))selfTest();
  else {
    const arg=k=>process.argv.find(x=>x.startsWith('--'+k+'='))?.slice(k.length+3);
    const asOf=arg('as-of'),output=arg('output');
    if(!asOf||!output)throw Error('--as-of and --output required');
    const result=buildIntake({asOf,days:Number(arg('days')??30)});
    // Never write into canonical/public repository paths. Emit only explicit
    // temporary staging output, without retaining any source payload.
    if(!/^\.calendar-staging\/denmark-fyens-[a-z0-9-]+\.json$/.test(output))throw Error('staging output only');
    fs.mkdirSync('.calendar-staging',{recursive:true});
    fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify({records:result.records.length,production_routing:false}));
  }
}
