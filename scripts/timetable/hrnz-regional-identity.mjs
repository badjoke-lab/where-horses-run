import {nzVisibleText} from './new-zealand-official-core.mjs';
export const TROTS_URL='https://thetrots.nz/events';
export const SOUTHERN_URL='https://southernharness.co.nz/racing';
const aliases={
 'westport-boxing-day-races':['westport-tc','patterson-park-racecourse','Patterson Park, Westport'],
 'westport-summer-races':['westport-tc','patterson-park-racecourse','Patterson Park, Westport'],
 'reefton-races':['reefton-tc','reefton-racecourse','Reefton Racecourse'],
 'omakau-trots':['central-otago-tc','omakau-racecourse','Omakau Racecourse'],
 'roxburgh-races':['roxburgh-tc','roxburgh-raceway','Roxburgh Raceway'],
 'cromwell-races':['wyndham-hrc','cromwell-racecourse','Cromwell Racecourse'],
};
const southClubs={
 'central otago trotting club':['central-otago-tc','omakau-racecourse','Omakau Racecourse, Omakau'],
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
 const pattern=/\b(Westport Boxing Day Races|Westport Summer Races|Reefton Races|Omakau Trots|Roxburgh Races|Cromwell Races)\s+(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+(\d{1,2})\s+([A-Za-z]+)\s+(20\d{2})\s+(Patterson Park,\s*Westport|Reefton Racecourse|Omakau Racecourse|Roxburgh Raceway|Cromwell Racecourse)\b/gi;
 for(const m of text.matchAll(pattern)){
  const [club,id,label]=aliases[slug(m[1])];
  const date=dateOf(m[2],m[3],m[4],m[5]);
  if(!date||slug(m[6])!==slug(label)||!registeredIds.has(id))continue;
  result.push({date,club_key:club,racecourse_id:id,venue_label:label,source_id:'hrnz-the-trots-public-events',source_url:sourceUrl});
 }
 return result;
}
const southernHosts=new Set(['www.southernharness.co.nz','southernharness.co.nz']);
const isSouthern=u=>u.protocol==='https:'&&southernHosts.has(u.hostname)&&!u.port&&!u.username&&!u.password;
// Only a server-advertised same-path HTTPS www/bare redirect is accepted.
export function southernCanonicalRedirect(from,location){
 const a=new URL(from),b=new URL(location,a);
 if(!isSouthern(a)||!isSouthern(b)||a.hostname===b.hostname||a.pathname!==b.pathname||a.search!==b.search||b.hash)throw Error('Unapproved redirect');
 return b.href;
}
export function discoverSouthernVenueLinks(html,sourceUrl=SOUTHERN_URL){
 const out=new Set();
 for(const m of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)){
  let u;try{u=new URL(m[1],sourceUrl)}catch{continue}
  if(isSouthern(u)&&!u.search&&!u.hash&&/^\/racing\/(?:(?:new|news)-years-meeting(?:-\d+)?|annual-meeting(?:-\d+)?|cromwell-districts-meeting(?:-\d+)?)\/\d+\/?$/.test(u.pathname))out.add(u.href);
 }
 return [...out].slice(0,8);
}
export function parseSouthernVenue(html,{registeredIds,sourceUrl}){
 const u=new URL(sourceUrl);
 if(!isSouthern(u)||u.search||u.hash||!/^\/racing\/[^/]+\/\d+\/?$/.test(u.pathname))throw Error('Unexpected Southern programme source');
 // Only the heading before the first race is examined; no racecard fields are collected.
 const text=nzVisibleText(html).split(/\bRace\s+1\b/i)[0];
 const m=text.match(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+(\d{1,2})\s+([A-Za-z]+)\s+(20\d{2})\s+(Central Otago Trotting Club|Roxburgh Trotting Club|Wyndham Harness Racing Club Inc)\s*@\s*(Omakau Racecourse,\s*Omakau|Roxburgh Raceway,\s*Roxburgh|Cromwell Racecourse,\s*Cromwell)\b/i);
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
 async function request(url,stage){
  try{return await fetch(url,{redirect:'manual',headers:{'user-agent':agent,accept:'text/html,text/plain;q=0.9'},signal:AbortSignal.timeout(20000)})}
  catch(e){throw Error(stage+': '+String(e.message)+(e.cause?.code?' ('+e.cause.code+')':''))}
 }
 const redirected=r=>[301,302,303,307,308].includes(r.status);
 async function robots(url){
  const original=new URL('/robots.txt',url).href;
  let r=await request(original,'robots');
  if(redirected(r)){
   const location=r.headers.get('location');if(!location)throw Error('robots redirect lacks location');
   let target;try{target=southernCanonicalRedirect(original,location)}catch{throw Error('robots: Unapproved redirect (HTTP '+r.status+')')}
   r=await request(target,'robots canonical redirect');
  }
  if(r.status===404)return '';
  if(!r.ok)throw Error('robots HTTP '+r.status);
  const text=await r.text();
  if(/<html|<!doctype/i.test(text))throw Error('robots not plain text');
  return text;
 }
 async function fetchText(url){
  let actual=url;
  // The caller checks the initial path; any redirected destination is checked separately.
  let r=await request(actual,'page');
  if(redirected(r)){
   const location=r.headers.get('location');if(!location)throw Error('page redirect lacks location');
   try{actual=southernCanonicalRedirect(actual,location)}catch{throw Error('page: Unapproved redirect (HTTP '+r.status+')')}
   if(!pathAllowed(await robots(actual),new URL(actual).pathname))throw Error('redirect target robots disallowed');
   r=await request(actual,'page canonical redirect');
  }
  if(!r.ok)throw Error('page HTTP '+r.status);
  return {html:await r.text(),url:actual};
 }
 const clubs=new Set(targets.map(t=>slug(t.club_label)));
 if(['westport-tc','reefton-tc','central-otago-tc','roxburgh-tc','wyndham-hrc'].some(c=>clubs.has(c))){
  try{
   const rules=await robots(TROTS_URL);if(!pathAllowed(rules,new URL(TROTS_URL).pathname))throw Error('robots disallowed');
   const page=await fetchText(TROTS_URL);
   rows.push(...parseTrotsFeatureVenues(page.html,{registeredIds,sourceUrl:page.url}));
  }catch(e){errors.push({source_url:TROTS_URL,error:String(e.message)})}
 }
 if(['central-otago-tc','roxburgh-tc','wyndham-hrc'].some(c=>clubs.has(c))){
  try{
   const rules=await robots(SOUTHERN_URL);if(!pathAllowed(rules,new URL(SOUTHERN_URL).pathname))throw Error('robots disallowed');
   const page=await fetchText(SOUTHERN_URL);
   const links=discoverSouthernVenueLinks(page.html,page.url);
   if(!links.length)throw Error('No current programme links discovered');
   for(const url of links){
    try{
     const linkRules=new URL(url).origin===new URL(SOUTHERN_URL).origin?rules:await robots(url);
     if(!pathAllowed(linkRules,new URL(url).pathname)){errors.push({source_url:url,error:'robots disallowed'});continue}
     const detail=await fetchText(url);
     rows.push(...parseSouthernVenue(detail.html,{registeredIds,sourceUrl:detail.url}));
    }
    catch(e){errors.push({source_url:url,error:String(e.message)});break}
   }
  }catch(e){errors.push({source_url:SOUTHERN_URL,error:String(e.message)})}
 }
 return {rows,errors};
}
