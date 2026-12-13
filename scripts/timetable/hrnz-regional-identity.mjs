import {nzVisibleText} from './new-zealand-official-core.mjs';
export const TROTS_URL='https://thetrots.nz/events';
export const SOUTHERN_URL='https://www.southernharness.co.nz/racing';
const aliases={
 'westport-boxing-day-races':['westport-tc','patterson-park-racecourse','Patterson Park, Westport'],
 'westport-summer-races':['westport-tc','patterson-park-racecourse','Patterson Park, Westport'],
 'reefton-races':['reefton-tc','reefton-racecourse','Reefton Racecourse'],
 'omakau-trots':['central-otago-tc','omakau-racecourse','Omakau Racecourse'],
};
const southClubs={
 'roxburgh trotting club':['roxburgh-tc','roxburgh-raceway','Roxburgh Raceway, Roxburgh'],
 'wyndham harness racing club inc':['wyndham-hrc','cromwell-racecourse','Cromwell Racecourse, Cromwell'],
};
const slug=s=>String(s).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
function dateOf(w,d,m,y){
 const month=months.indexOf(m.slice(0,3).toLowerCase());if(month<0)return null;
 const dt=new Date(Date.UTC(Number(y),month,Number(d)));
 if(dt.getUTCMonth()!==month||dt.getUTCDate()!==Number(d)||new Intl.DateTimeFormat('en-NZ',{weekday:'short',timeZone:'UTC'}).format(dt).toLowerCase()!==w.slice(0,3).toLowerCase())return null;
 return dt.toISOString().slice(0,10);
}
export function parseTrotsFeatureVenues(html,{registeredIds,sourceUrl=TROTS_URL}){
 if(sourceUrl!==TROTS_URL)throw Error('Unexpected Trots source');
 const text=nzVisibleText(html);
 if(!/Feature Days/i.test(text)||!/Race Calendar/i.test(text))throw Error('Trots event layout missing');
 const result=[];
 const pattern=/\b(Westport Boxing Day Races|Westport Summer Races|Reefton Races|Omakau Trots)\s+(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+(\d{1,2})\s+([A-Za-z]+)\s+(20\d{2})\s+(Patterson Park,\s*Westport|Reefton Racecourse|Omakau Racecourse)\b/gi;
 for(const m of text.matchAll(pattern)){
  const [club,id,label]=aliases[slug(m[1])];
  const date=dateOf(m[2],m[3],m[4],m[5]);
  if(!date||slug(m[6])!==slug(label)||!registeredIds.has(id))continue;
  result.push({date,club_key:club,racecourse_id:id,venue_label:label,source_id:'hrnz-the-trots-public-events',source_url:sourceUrl});
 }
 return result;
}
export function discoverSouthernVenueLinks(html){
 const out=new Set();
 for(const m of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)){
  let u;try{u=new URL(m[1],SOUTHERN_URL)}catch{continue}
  if(u.protocol==='https:'&&u.origin===new URL(SOUTHERN_URL).origin&&!u.search&&!u.hash&&/^\/racing\/(?:annual-meeting(?:-\d+)?|cromwell-districts-meeting(?:-\d+)?)\/\d+\/?$/.test(u.pathname))out.add(u.href);
 }
 return [...out].slice(0,8);
}
export function parseSouthernVenue(html,{registeredIds,sourceUrl}){
 const u=new URL(sourceUrl);
 if(u.origin!==new URL(SOUTHERN_URL).origin||!/^\/racing\/[^/]+\/\d+\/?$/.test(u.pathname))throw Error('Unexpected Southern programme source');
 // Only the heading before the first race is examined; no racecard fields are collected.
 const text=nzVisibleText(html).split(/\bRace\s+1\b/i)[0];
 const m=text.match(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+(\d{1,2})\s+([A-Za-z]+)\s+(20\d{2})\s+(Roxburgh Trotting Club|Wyndham Harness Racing Club Inc)\s*@\s*(Roxburgh Raceway,\s*Roxburgh|Cromwell Racecourse,\s*Cromwell)\b/i);
 if(!m)return [];
 const [club,id,label]=southClubs[m[5].toLowerCase()];
 const date=dateOf(m[1],m[2],m[3],m[4]);
 if(!date||slug(m[6])!==slug(label)||!registeredIds.has(id))return [];
 return [{date,club_key:club,racecourse_id:id,venue_label:label,source_id:'southern-harness-public-programme-header',source_url:sourceUrl}];
}
export function joinRegionalVenue(unknown,candidates,{pdfUrl,checkedAt,buildRecord}){
 if(unknown.explicit_venue||!unknown.first_race_time_local)return null;
 const hits=candidates.filter(r=>r.date===unknown.date&&r.club_key===slug(unknown.club_label));
 if(!hits.length||new Set(hits.map(r=>r.racecourse_id)).size!==1)return null;
 const match=hits[0];
 const record=buildRecord({date:unknown.date,club_label:unknown.club_label,venue_label:match.venue_label,racecourse_id:match.racecourse_id,first_race_time_local:unknown.first_race_time_local,source_url:pdfUrl,source_kind:'final_calendar_pdf'},{checkedAt,calendarUrl:pdfUrl});
 record.source.extraction_method='official_hrnz_pdf_with_regional_venue_identity';
 record.route_id='hrnz-pdf-regional-venue-join';
 record.acquisition_attempt.route_id=record.route_id;
 record.evidence_support.meeting_identity={source_id:match.source_id,official_source_url:match.source_url,observed_at:checkedAt,successfully_verified_at:checkedAt,acquisition_method:'automatic'};
 record.notes='National schedule date and time matched to explicitly dated physical venue evidence.';
 return record;
}
// Conservative path-level robots guard. Any matching deny is a stop, not a request to bypass.
export function pathAllowed(rules,path,agent='wherehorsesrun'){
 const groups=[];let group=null;
 for(const raw of String(rules).split(/\r?\n/)){
  const m=raw.split('#')[0].trim().match(/^([^:]+):\s*(.*)$/);if(!m)continue;
  const key=m[1].trim().toLowerCase(),v=m[2].trim();
  if(key==='user-agent'){if(!group||group.rules.length){group={agents:[],rules:[]};groups.push(group)}group.agents.push(v.toLowerCase())}
  else if(group&&['allow','disallow'].includes(key))group.rules.push({key,v});
 }
 const specific=groups.filter(g=>g.agents.some(a=>a&&a!=='*'&&agent.includes(a)));
 const selected=specific.length?specific:groups.filter(g=>g.agents.includes('*'));
 for(const g of selected)for(const {key,v} of g.rules){
  if(key!=='disallow'||!v)continue;
  const anchored=v.endsWith('$'), raw=anchored?v.slice(0,-1):v;
  const pattern=raw.split('*').map(s=>s.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&')).join('.*');
  if(new RegExp('^'+pattern+(anchored?'$':'')).test(path))return false;
 }
 return true;
}
export async function fetchRegionalEvidence({registeredIds,targets}){
 const rows=[],errors=[];
 const agent='WhereHorsesRun/1.0';
 async function fetchText(url){
  const r=await fetch(url,{redirect:'error',headers:{'user-agent':agent,accept:'text/html,text/plain;q=0.9'},signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error('HTTP '+r.status);
  return r.text();
 }
 async function robots(url){
  const r=await fetch(new URL('/robots.txt',url),{redirect:'error',headers:{'user-agent':agent},signal:AbortSignal.timeout(15000)});
  if(r.status===404)return '';
  if(!r.ok)throw Error('robots HTTP '+r.status);
  const text=await r.text();
  if(/<html|<!doctype/i.test(text))throw Error('robots not plain text');
  return text;
 }
 const clubs=new Set(targets.map(t=>slug(t.club_label)));
 if(['westport-tc','reefton-tc','central-otago-tc'].some(c=>clubs.has(c))){
  try{
   const rules=await robots(TROTS_URL);if(!pathAllowed(rules,new URL(TROTS_URL).pathname))throw Error('robots disallowed');
   rows.push(...parseTrotsFeatureVenues(await fetchText(TROTS_URL),{registeredIds}));
  }catch(e){errors.push({source_url:TROTS_URL,error:String(e.message)})}
 }
 if(['roxburgh-tc','wyndham-hrc'].some(c=>clubs.has(c))){
  try{
   const rules=await robots(SOUTHERN_URL);if(!pathAllowed(rules,new URL(SOUTHERN_URL).pathname))throw Error('robots disallowed');
   const links=discoverSouthernVenueLinks(await fetchText(SOUTHERN_URL));
   if(!links.length)throw Error('No current programme links discovered');
   for(const url of links){
    if(!pathAllowed(rules,new URL(url).pathname)){errors.push({source_url:url,error:'robots disallowed'});continue}
    try{rows.push(...parseSouthernVenue(await fetchText(url),{registeredIds,sourceUrl:url}))}
    catch(e){errors.push({source_url:url,error:String(e.message)});break}
   }
  }catch(e){errors.push({source_url:SOUTHERN_URL,error:String(e.message)})}
 }
 return {rows,errors};
}
