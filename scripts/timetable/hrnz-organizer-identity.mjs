// Independent organizer facts; no production persistence in this module.
import {nzVisibleText} from './new-zealand-official-core.mjs';
const MONTHS=['january','february','march','april','may','june','july','august','september','october','november','december'];
export const NELSON_ORGANIZER_URL='https://www.nhrc.co.nz/';
const slug=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const VENUES=Object.freeze({
 'manawatu-raceway':'manawatu-raceway','manawatu-racecourse':'manawatu-raceway',
 'patterson-park':'patterson-park-racecourse','patterson-park-westport':'patterson-park-racecourse',
 'reefton-racecourse':'reefton-racecourse','cromwell-racecourse':'cromwell-racecourse',
 'roxburgh-raceway':'roxburgh-raceway','richmond-park':'richmond-park-racecourse',
 'richmond-park-showgrounds':'richmond-park-racecourse','richmond-park-nelson':'richmond-park-racecourse'
});
export function resolveOrganizerVenue(label,registeredIds){const id=VENUES[slug(label)];return id&&registeredIds.has(id)?id:null}
function dateOf(day,month,year,weekday){
 const m=MONTHS.indexOf(month.toLowerCase())+1;
 const d=new Date(Date.UTC(Number(year),m-1,Number(day)));
 if(!m||d.getUTCMonth()!==m-1||d.getUTCDate()!==Number(day))return null;
 if(new Intl.DateTimeFormat('en-NZ',{weekday:'long',timeZone:'UTC'}).format(d).toLowerCase()!==weekday.toLowerCase())return null;
 return d.toISOString().slice(0,10);
}
export function parseNelsonOrganizer(html,{sourceUrl=NELSON_ORGANIZER_URL,registeredIds}){
 const u=new URL(sourceUrl);
 if(u.protocol!=='https:'||!['nhrc.co.nz','www.nhrc.co.nz'].includes(u.hostname)||u.pathname!=='/')throw Error('Unexpected Nelson source');
 const text=nzVisibleText(html);
 if(!/Nelson Harness Racing Club/i.test(text)||!/Harness Racing in Nelson is held at Richmond Park Showgrounds/i.test(text))throw Error('Nelson organizer venue fingerprint missing');
 const id=resolveOrganizerVenue('Richmond Park Showgrounds',registeredIds);
 if(!id)throw Error('Nelson organizer physical venue not registered');
 const rows=[];
 for(const m of text.matchAll(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+(\d{1,2})\s+([A-Za-z]+)\s+(20\d{2})\s*[-–—]\s*First Race\s+(\d{1,2})[.:](\d{2})\s*(am|pm)\b/gi)){
  const date=dateOf(m[2],m[3],m[4],m[1]), h=Number(m[5]),minute=Number(m[6]);
  if(!date||h<1||h>12||minute>59)continue;
  const hour=h%12+(m[7].toLowerCase()==='pm'?12:0);
  rows.push({date,club_key:'nelson-hrc',racecourse_id:id,first_race_time_local:String(hour).padStart(2,'0')+':'+m[6],source_url:sourceUrl});
 }
 return rows;
}
export function matchOrganizerVenue(unknown,candidates){
 const key=slug(unknown.club_label);
 const matches=candidates.filter(c=>c.date===unknown.date&&c.club_key===key);
 const identities=new Set(matches.map(c=>c.racecourse_id));
 const times=new Set(matches.map(c=>c.first_race_time_local));
 if(matches.length===0||identities.size!==1||times.size!==1)return null;
 // Do not override any explicitly named PDF venue on an unresolved row.
 if(unknown.explicit_venue)return null;
 return matches[0];
}

export const NELSON_ORGANIZER_SOURCE_ID='nelson-harness-organizer-public-events';

// Only for read-only joined candidate evaluation until source-use decision is recorded.
export function joinNelsonPdfCandidate(unknown,candidates,{pdfUrl,checkedAt,buildRecord}){
 const match=matchOrganizerVenue(unknown,candidates);
 if(!match||!unknown.first_race_time_local||unknown.first_race_time_local!==match.first_race_time_local)return null;
 const record=buildRecord({date:unknown.date,club_label:unknown.club_label,venue_label:'Richmond Park',racecourse_id:match.racecourse_id,first_race_time_local:match.first_race_time_local,source_url:pdfUrl,source_kind:'final_calendar_pdf'},{checkedAt,calendarUrl:pdfUrl});
 record.source.extraction_method='official_hrnz_pdf_with_nelson_organizer_identity';
 record.route_id='hrnz-pdf-nelson-organizer-join';
 record.acquisition_attempt.route_id=record.route_id;
 record.evidence_support.meeting_identity={source_id:NELSON_ORGANIZER_SOURCE_ID,official_source_url:match.source_url,observed_at:checkedAt,successfully_verified_at:checkedAt,acquisition_method:'automatic'};
 record.notes='HRNZ schedule date and time independently matched to the Nelson organizer physical venue and time.';
 return record;
}

 // Conservative root-only robots interpretation: never fetch on a matching deny.
 // A specific agent group takes precedence over the wildcard group.
export function organizerRootAllowed(text,agent='wherehorsesrun'){
 const groups=[];let group=null;
 for(const raw of String(text).split(/\r?\n/)){
  const line=raw.split('#')[0].trim();
  const m=line.match(/^([^:]+):\s*(.*)$/);
  if(!m)continue;
  const key=m[1].trim().toLowerCase(),value=m[2].trim();
  if(key==='user-agent'){
   if(!group||group.rules.length){group={agents:[],rules:[]};groups.push(group)}
   group.agents.push(value.toLowerCase());
  }else if(group&&(key==='disallow'||key==='allow'))group.rules.push({key,value});
 }
 const exact=groups.filter(g=>g.agents.some(a=>a!=='*'&&a&&agent.includes(a)));
 const relevant=exact.length?exact:groups.filter(g=>g.agents.includes('*'));
 // Fail closed on any matching disallow, even if an allow exception could override.
 return !relevant.some(g=>g.rules.some(({key,value})=>key==='disallow'&&value&&['/','/*','/$','/*$','*','*$'].includes(value)));
}

 // Independent organizer publication is positive evidence for its own venue only.
 // It is never evidence of nationwide schedule coverage.
export function buildNelsonIndependentRecord(row,{checkedAt,buildRecord}){
 if(row.club_key!=='nelson-hrc'||row.racecourse_id!=='richmond-park-racecourse'||!row.first_race_time_local||row.source_url!==NELSON_ORGANIZER_URL)throw Error('Invalid scoped Nelson organizer fact');
 const record=buildRecord({date:row.date,club_label:'Nelson HRC',venue_label:'Richmond Park',racecourse_id:row.racecourse_id,first_race_time_local:row.first_race_time_local,source_url:row.source_url},{checkedAt,calendarUrl:row.source_url});
 record.source.source_id=NELSON_ORGANIZER_SOURCE_ID;
 record.source.extraction_method='official_nelson_organizer_scoped_schedule';
 record.route_id='nelson-organizer-scoped-schedule';
 record.acquisition_attempt.source_id=NELSON_ORGANIZER_SOURCE_ID;
 record.acquisition_attempt.route_id=record.route_id;
 for(const key of ['meeting_date','meeting_identity','race_times'])record.evidence_support[key]={source_id:NELSON_ORGANIZER_SOURCE_ID,official_source_url:row.source_url,observed_at:checkedAt,successfully_verified_at:checkedAt,acquisition_method:'automatic'};
 record.notes='Independent organizer confirmation; scoped Richmond Park fixture only.';
 return record;
}
