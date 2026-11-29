import fs from 'node:fs';
import path from 'node:path';
import {deriveBestAvailableRank} from './best-available-rank.mjs';
import {classifyAcquisitionCompletion} from './acquisition-completion.mjs';
import {buildIntake, RACECOURSE_ID, AUTHORITY_ID, SOURCE, CROSSCHECK, TIMEZONE, REVIEW_DATE} from './run-denmark-fyens-trav-staged-intake.mjs';

export const SYSTEM='denmark-fyens-trav-system';
export const SOURCE_ID='fyens-venue-calendar';
export const ROUTE='fyens-two-dates-reviewed-import';
const arg=(key,fallback)=>process.argv.find(x=>x.startsWith('--'+key+'='))?.slice(key.length+3)??fallback;
const localDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const asOf=arg('as-of',localDate()),days=Number(arg('days','30')),output=arg('output',null);
if(!output)throw Error('--output is required');
const intake=buildIntake({asOf,days});
const verifiedAt=REVIEW_DATE+'T00:00:00Z';
const records=intake.records.map(r=>{
  const meeting_id='denmark-fyens-trav-'+r.date;
  const evidence={source_id:SOURCE_ID,official_source_url:SOURCE,observed_at:verifiedAt,successfully_verified_at:verifiedAt,acquisition_method:'reviewed'};
  const record={
    candidate_id:meeting_id,meeting_id,country_id:'denmark',authority_id:AUTHORITY_ID,racing_system_id:SYSTEM,
    racecourse_id:RACECOURSE_ID,date:r.date,timezone:TIMEZONE,racing_type:'harness',
    first_race_time_local:null,last_race_time_local:null,timetable_rows:[],
    source:{source_id:SOURCE_ID,official_url:SOURCE,checked_at:verifiedAt,extraction_method:'bounded_manual_date_venue_fact'},
    route_id:ROUTE,confidence:'high',review_status:'needs_review',
    notes:'Two first-party venue date facts, independently corroborated by DH Sport. No recurring network fetch; no implied 2027 dates or event-time-as-post-time.',
    detail_observation:{status:'implementation_gap',evaluated_capability_rank:'C',calendar_url:SOURCE},
    acquisition_attempt:{attempted_at:verifiedAt,status:'success',source_id:SOURCE_ID,route_id:ROUTE,error_code:null},
    evidence_support:{meeting_identity:evidence,meeting_date:evidence}
  };
  const capability_rank=deriveBestAvailableRank(record,[]);
  return {...record,capability_rank,acquisition_completion:classifyAcquisitionCompletion({...record,capability_rank},{technical_capability_rank:'C'})};
});
const artifact={schema_version:'denmark-fyens-trav-reviewed-window-v1',generated_at:new Date().toISOString(),
 country_id:'denmark',authority_id:AUTHORITY_ID,racing_system_id:SYSTEM,timezone:TIMEZONE,source_id:SOURCE_ID,
 collection_target_rank:'best_available',raw_body_retained:false,source_access:'reviewed_no_network',
 discovery:{method:'two_date_venue_editorial_review',source_url:SOURCE,crosscheck_url:CROSSCHECK,source_visible_rows:2,rank_counts:{C:records.length}},
 window:{...intake.window,coverage_claim:'two_reviewed_dates_only',coverage_note:'Not a full season or country-wide feed; no new source fetch or fresh verification is represented.'},
 records,diagnostics:{source_errors:[],parse_failures:[],unknown_venues:[],source_warnings:[{note:'Higher-detail route and recurring verification are not implemented; no inference from absent dates.'}]}};
fs.mkdirSync(path.dirname(path.resolve(output)),{recursive:true});
fs.writeFileSync(output,JSON.stringify(artifact,null,2)+'\n');
console.log(JSON.stringify({dates:records.map(r=>r.date),records:records.length,method:'reviewed_no_network',verified_at:verifiedAt}));
