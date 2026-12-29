import assert from 'node:assert/strict';
const source='https://www.ticketmelon.com/rbscracing';
const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
export function parseOrganizerDates(html){
  const text=String(html).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/\s+/g,' ');
  if(!/\bThe Royal Bangkok Sports Club Racing\b/i.test(text))throw Error('Organizer identity missing');
  const dates=new Set();
  for(const m of text.matchAll(/\bBANGKOK RACE DAY\s*[-–—]\s*(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})(?=\s|$)/gi)){
    const month=months.findIndex(x=>x.toLowerCase()===m[2].toLowerCase())+1;
    const date=m[3]+'-'+String(month).padStart(2,'0')+'-'+m[1].padStart(2,'0');
    const dt=new Date(date+'T00:00:00Z');
    if(!Number.isFinite(dt.valueOf())||dt.toISOString().slice(0,10)!==date)throw Error('Invalid date');
    const nearby=text.slice(m.index+m[0].length,m.index+m[0].length+120);
    if(!/\bRoyal Bangkok Sports? Club\b/i.test(nearby.split(/BANGKOK RACE DAY/i)[0]))throw Error('Venue missing from event listing');
    dates.add(date);
  }
  if(!dates.size)throw Error('No verified public event dates');
  return [...dates].sort();
}
const fixture='<h1>The Royal Bangkok Sports Club Racing</h1><a>BANGKOK RACE DAY - 6 December 2026</a><p>Royal Bangkok Sport Club</p><a>BANGKOK RACE DAY - 20 December 2026</a><p>Royal Bangkok Sport Club</p>';
assert.deepEqual(parseOrganizerDates(fixture),['2026-12-06','2026-12-20']);
assert.throws(()=>parseOrganizerDates(fixture.replace('6 December','31 February')),/Invalid date/);
assert.throws(()=>parseOrganizerDates(fixture.replace('The Royal Bangkok Sports Club Racing','Other organizer')),/Organizer identity/);
assert.throws(()=>parseOrganizerDates(fixture.replaceAll('Royal Bangkok Sport Club</p>','Other venue</p>')),/Venue missing/);
assert.throws(()=>parseOrganizerDates('<h1>The Royal Bangkok Sports Club Racing</h1>'),/No verified/);
console.log('RBSC_ORGANIZER_PARSER: pass');
if(process.argv.includes('--live')){
  const read=(url,accept)=>fetch(url,{redirect:'error',headers:{'user-agent':'WhereHorsesRun-source-verification/1.0',accept},signal:AbortSignal.timeout(15000)});
  try{
    const robots=await read('https://www.ticketmelon.com/robots.txt','text/plain');
    if(!robots.ok&&robots.status!==404)throw Error('Robots review required: HTTP '+robots.status);
    if(robots.ok){
      const body=await robots.text();
      if(/<html\b/i.test(body)||body.split(/\r?\n/).some(x=>/^\s*Disallow\s*:\s*[^\s#]/i.test(x)))throw Error('Robots contains restrictions; stop pending review');
    }
    // No event-page request before reviewing applicable terms; collect
    // only the availability of the published terms, not their raw text.
    const terms=await read('https://www.ticketmelon.com/terms','text/html');
    if(!terms.ok)throw Error('Terms review unavailable: HTTP '+terms.status);
    const termsBody=await terms.text();
    const visible=termsBody.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
    console.log('RBSC_ORGANIZER_ACCESS_REVIEW: '+JSON.stringify({source,terms_url:'https://www.ticketmelon.com/terms',terms_visible_chars:visible.length,terms_marker:/terms|conditions/i.test(visible),automated_access_terms_marker:/scrap|crawl|automat|robot/i.test(visible),production:false,raw_body_retained:false}));
    throw Error('Applicable public organizer terms must be reviewed before requesting event listings');
  }catch(e){console.log('RBSC_ORGANIZER_LIVE: '+JSON.stringify({status:'review_required',error:String(e.message),production:false}));process.exitCode=1;}
}
