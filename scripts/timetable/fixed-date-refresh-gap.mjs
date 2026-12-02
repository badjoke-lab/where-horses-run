import fs from 'node:fs';
import path from 'node:path';

// A retired fixed-date route is NOT a current calendar collector.
// Preserve historical reviewed evidence in the separate source core and data.
// Emit an explicit acquisition gap, not an empty successful source window.
export function reportFixedDateRefreshGap(identity, argv=process.argv.slice(2), now=new Date()) {
  const arg=(key,fallback)=>argv.find(x=>x.startsWith('--'+key+'='))?.slice(key.length+3)??fallback;
  const local=new Intl.DateTimeFormat('en-CA',{timeZone:identity.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const parts=Object.fromEntries(local.filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
  const start=arg('as-of',parts.year+'-'+parts.month+'-'+parts.day);
  const days=Number(arg('days','30')),output=arg('output',null);
  const date=new Date(start+'T00:00:00Z');
  if(!output||!/^20\d{2}-\d{2}-\d{2}$/.test(start)||!Number.isFinite(+date)||date.toISOString().slice(0,10)!==start||!Number.isInteger(days)||days<1||days>120)throw Error('valid --as-of, --days and --output required');
  date.setUTCDate(date.getUTCDate()+days);
  const generated_at=now.toISOString();
  const artifact={
    schema_version:'fixed-date-refresh-implementation-gap-v1',generated_at,...identity,
    collection_target_rank:'best_available',raw_body_retained:false,source_access:'not_attempted',
    acquisition_attempt:{attempted_at:generated_at,status:'implementation_gap',source_id:identity.source_id,route_id:identity.route_id,error_code:'fixed_date_route_not_current_acquisition'},
    discovery:{method:'no_current_source_acquisition',source_visible_rows:0,window_visible_rows:0,rank_counts:{C:0}},
    window:{start_date:start,end_date_exclusive:date.toISOString().slice(0,10),days,coverage_claim:'none',coverage_note:'No live source was queried. No inference about meetings, cancellations or source availability.'},
    records:[],diagnostics:{source_errors:[{stage:'implementation_gap',error_code:'fixed_date_route_not_current_acquisition',error:'Replacement dynamic calendar discovery not implemented; retain prior verified evidence.'}],parse_failures:[],unknown_venues:[],source_warnings:[]}
  };
  fs.mkdirSync(path.dirname(path.resolve(output)),{recursive:true});
  fs.writeFileSync(path.resolve(output),JSON.stringify(artifact,null,2)+'\n');
  console.log('CALENDAR_FIXED_DATE_IMPLEMENTATION_GAP '+JSON.stringify({system:identity.racing_system_id,status:artifact.acquisition_attempt.status,records:0}));
  return artifact;
}
