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
