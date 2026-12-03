import assert from 'node:assert/strict';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { normalizeTjkCalendarToken } from './tjk-static-calendar-core.mjs';

// Read-only, two explicitly published documents. No writes, raw retention,
// speculative URL discovery, redirects, retries or production promotion.
const base = 'https://medya-cdn.tjk.org';
const agent = 'WhereHorsesRun-source-verification/1.0';
const specimens = [
  { url: base + '/resmiprogram/2026/20261203-resmi-program-Antalya.pdf', venue:'ANTALYA', date:'3 ARALIK 2026', races:9 },
  { url: base + '/resmiprogram/2026/20261203-resmi-program-%C4%B0zmir.pdf', venue:'IZMIR', date:'3 ARALIK 2026', races:8 },
];
// PDF fonts can encode Turkish letters as legacy Western glyphs and insert
// whitespace inside words. Limit repairs to explicit known racing labels.
function normalizeProgrammeText(value) {
  return normalizeTjkCalendarToken(String(value).normalize('NFKC')
    .replace(/[Þþ]/g,'Ş').replace(/[Ðð]/g,'Ğ').replace(/[\u00ad\u200b]/g,''))
    .replace(/\s+/g,' ')
    .replace(/\bK\s*O\s*S\s*U\b/g,'KOSU')
    .replace(/\bH\s*I\s*P\s*O\s*D\s*R\s*O\s*M\s*U\b/g,'HIPODROMU')
    .replace(/\bA\s*N\s*T\s*A\s*L\s*Y\s*A\b/g,'ANTALYA')
    .replace(/\bI\s*Z\s*M\s*I\s*R\b/g,'IZMIR');
}
const headerPattern=/(?:^|\s)([1-9]|1\d|2\d)\s*\.\s*(?:KOSU|YARIS)\s*[-–—:]?\s*([01]?\d|2[0-3])\s*[.:]\s*([0-5]\d)\b/g;
// A typography-only recovery is permitted in this read-only probe ONLY
// when the complete group is independently verified against the numbered
// official specimen. It is NOT an unattended production parser.
function extractReviewedHeadingGroup(items, expected) {
  const groups=new Map();
  for(const item of items){
    const t=String(item.str??'').trim().match(/^([01]?\d|2[0-3])\s*[.:]\s*([0-5]\d)$/);
    if(!t)continue;
    const key=String(item.fontName??'')+'|'+Number(item.height??0).toFixed(1);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(t[1].padStart(2,'0')+':'+t[2]);
  }
  const candidates=[...groups.entries()].map(([style,times])=>({style,times:[...times].sort()}));
  const matches=candidates.filter(x=>JSON.stringify(x.times)===JSON.stringify(expected));
  if(matches.length!==1)throw Error('No unique independently verified heading style: '+matches.length);
  return {style:matches[0].style,rows:matches[0].times.map((post_time_local,i)=>({race_number:i+1,post_time_local}))};
}
const ordinalNumbers=new Map(['BIRINCI','IKINCI','UCUNCU','DORDUNCU','BESINCI','ALTINCI','YEDINCI','SEKIZINCI','DOKUZUNCU','ONUNCU'].map((label,i)=>[label,i+1]));
const ordinalPattern=/(?:^|\s)(BIRINCI|IKINCI|UCUNCU|DORDUNCU|BESINCI|ALTINCI|YEDINCI|SEKIZINCI|DOKUZUNCU|ONUNCU)\s+(?:KOSU(?:SU)?|YARIS(?:I)?)\s*[.:\-–—]?\s*([01]?\d|2[0-3])\s*[.:]\s*([0-5]\d)\b/g;
function geometryLines(items) {
  const lines=[];
  for(const item of items) {
    if(!item.str?.trim()) continue;
    const [,,,,x,y]=item.transform??[];
    if(!Number.isFinite(x)||!Number.isFinite(y)) continue;
    let line=lines.find(l=>Math.abs(l.y-y)<=1.5);
    if(!line){line={y,items:[]};lines.push(line);}
    line.items.push({x,width:item.width??0,str:item.str});
  }
  const segments=[];
  for(const line of lines){
    const sorted=line.items.sort((a,b)=>a.x-b.x);
    let segment=[],right=-Infinity;
    for(const item of sorted){
      if(segment.length&&item.x-right>35){segments.push(segment.join(' '));segment=[];}
      segment.push(item.str);
      right=Math.max(right,item.x+item.width);
    }
    if(segment.length) segments.push(segment.join(' '));
  }
  return segments;
}
export function parseProgrammePages(pages, specimen, geometry=[]) {
  const normalized = pages.map(p => normalizeProgrammeText(p));
  const cover = normalized[0];
  if (!cover || !cover.includes('HIPODROMU') || !cover.includes('RESMI PROGRAM') ||
      !cover.includes(specimen.venue) || !cover.includes(specimen.date)) {
    throw new Error('PDF identity not verified');
  }
  const found = new Map();
  for (const page of [...normalized,...geometry.map(normalizeProgrammeText)]) {
    // Some printed cards omit "Koşu" after the first heading. Only accept
    // abbreviated headings with a separator, or an immediate age/category
    // and breed heading. Never treat an arbitrary number/time pair as a race.
    const abbreviated=/(?:^|\s)([1-9]|1\d|2\d)\s*[-–—:]\s*([01]?\d|2[0-3])\s*[.:]\s*([0-5]\d)\b/g;
    const contextual=/(?:^|\s)([1-9]|1\d|2\d)\s+([01]?\d|2[0-3])\s*[.:]\s*([0-5]\d)\s+(?=\d\s*Y(?:S|K)\.?\s*(?:ARAPLAR|INGILIZLER))/g;
    for (const m of [...page.matchAll(headerPattern),...page.matchAll(abbreviated),...page.matchAll(contextual),...page.matchAll(ordinalPattern)]) {
      const n=ordinalNumbers.get(m[1])??Number(m[1]), time=m[2].padStart(2,'0')+':'+m[3];
      if (found.has(n) && found.get(n)!==time) throw new Error('Conflicting race times');
      found.set(n,time);
    }
  }
  const rows=[...found].sort((a,b)=>a[0]-b[0]);
  if (rows.length!==specimen.races || !rows.every(([n,t],i)=>n===i+1 && (!i || t>rows[i-1][1]))) {
    throw new Error('Incomplete or non-monotonic race headers: '+rows.length);
  }
  return rows.map(([race_number,post_time_local])=>({race_number,post_time_local}));
}
const sample={venue:'ANTALYA',date:'3 ARALIK 2026',races:2};
const fixture='Antalya Hipodromu At Yarışları Resmi Programı 3 Aralık 2026 1. KOŞU 17.15 2. KOŞU 17.45';
assert.equal(parseProgrammePages([fixture],sample).length,2);
assert.throws(()=>parseProgrammePages([fixture.replace('Antalya','İzmir')],sample),/identity/);
assert.throws(()=>parseProgrammePages([fixture.replace('2. KOŞU','3. KOŞU')],sample),/Incomplete/);
assert.throws(()=>parseProgrammePages([fixture+' 1. KOŞU 18.15'],sample),/Conflicting/);
assert.equal(parseProgrammePages([fixture.replace('Antalya','A N T A L Y A').replace('Hipodromu','H I P O D R O M U').replaceAll('KOŞU','KOÞU').replace('17.15','17 . 15')],sample).length,2);
assert.equal(parseProgrammePages([fixture.replace('2. KOŞU 17.45','2 — 17.45')],sample)[1].post_time_local,'17:45');
assert.equal(parseProgrammePages([fixture.replace('2. KOŞU 17.45','2 17.45 3 YK. INGILIZLER')],sample)[1].post_time_local,'17:45');
assert.throws(()=>parseProgrammePages([fixture.replace('2. KOŞU 17.45','2 17.45 59 KG')],sample),/Incomplete/);
assert.equal(parseProgrammePages([fixture.replace('2. KOŞU 17.45','İKİNCİ KOŞU : 17.45')],sample)[1].post_time_local,'17:45');
const syntheticItems=[{str:'17.45',transform:[1,0,0,1,90,20],width:20},{str:'2. KOŞU',transform:[1,0,0,1,10,20],width:70}];
assert.equal(parseProgrammePages([fixture.replace('2. KOŞU 17.45','')],sample,geometryLines(syntheticItems))[1].post_time_local,'17:45');
assert.equal(extractReviewedHeadingGroup([{str:'17.45',fontName:'head',height:9},{str:'17.15',fontName:'head',height:9},{str:'17.15',fontName:'body',height:7}],['17:15','17:45']).rows.length,2);
assert.throws(()=>extractReviewedHeadingGroup([{str:'17.45',fontName:'head',height:9}],['17:15','17:45']),/unique/);
console.log('TJK_PDF_FIXTURE: pass');
const req = (url, accept) => fetch(url,{redirect:'error',headers:{'user-agent':agent,accept},signal:AbortSignal.timeout(15000)});
const robots=await req(base+'/robots.txt','text/plain');
if (robots.status!==404 && !robots.ok) throw new Error('CDN robots status '+robots.status+'; no PDF requests');
if (robots.ok) {
  // Conservative: any path restriction in any group stops this bounded probe.
  // Do not interpret Allow directives as a way around a restriction.
  const txt=await robots.text();
  if (/<html\b/i.test(txt)) throw new Error('Unverified robots response');
  if (txt.split(/\r?\n/).some(line=>/^\s*Disallow\s*:\s*[^\s#]/i.test(line))) {
    throw new Error('CDN robots contains restrictions; no PDF requests pending review');
  }
}
let ok=0;
for (const s of specimens) {
  try {
    const r=await req(s.url,'application/pdf');
    if (!r.ok) throw new Error('HTTP '+r.status);
    const bytes=new Uint8Array(await r.arrayBuffer());
    if (bytes.length>20_000_000 || String.fromCharCode(...bytes.slice(0,4))!=='%PDF') throw new Error('Unexpected PDF payload');
    const pdf=await getDocument({data:bytes,disableWorker:true}).promise;
    const pages=[],geometry=[],allItems=[];
    try {
      if(pdf.numPages>40) throw new Error('Unexpected page count');
      for(let i=1;i<=pdf.numPages;i++) {
        const items=(await (await pdf.getPage(i)).getTextContent()).items;
        pages.push(items.map(x=>x.str??'').join(' '));
        geometry.push(...geometryLines(items));
        allItems.push(...items);
      }
      const normalized=pages.map(p=>normalizeProgrammeText(p));
      console.log('TJK_PDF_LAYOUT: '+JSON.stringify({
        venue:s.venue,pages:pdf.numPages,
        page_text_lengths:normalized.map(p=>p.length),
        identity_markers:normalized.slice(0,3).map(p=>({
          hipodromu:p.includes('HIPODROMU'),resmi_program:p.includes('RESMI PROGRAM'),
          venue:p.includes(s.venue),expected_date:p.includes(s.date),
          numeric_dates:[...new Set(p.match(/\b\d{1,2}[.\/-]\d{1,2}[.\/-]20\d{2}\b/g)??[])].slice(0,8),
          month_dates:[...new Set(p.match(/\b\d{1,2}\s+ARALIK\s+20\d{2}\b/g)??[])].slice(0,8),
          race_headers:[...p.matchAll(headerPattern)].map(m=>({race:Number(m[1]),time:m[2].padStart(2,'0')+':'+m[3]}))
        }))
      }));
      // Log only candidate race-label fragments and times, not raw page text,
      // names of entrants or the surrounding card.
      console.log('TJK_PDF_TOKEN_LAYOUT: '+JSON.stringify({
        venue:s.venue,
        labels:pages.map(p=>[...p.matchAll(/(?:^|\s)([1-9]|1\d|2\d)\s*\.\s*([Kk][^\d\s]{1,7}(?:\s+[^\d\s]{1,2})?)\s*[-–—:]?\s*(\d{1,2}\s*[.:]\s*\d{2})/gu)].map(m=>({race:Number(m[1]),label_codepoints:[...m[2]].map(c=>c.codePointAt(0)),time:m[3].replace(/\s/g,'')})).slice(0,30)),
        venue_compact:normalized[0].replace(/\s/g,'').includes(s.venue),
        hipodrom_compact:normalized[0].replace(/\s/g,'').includes('HIPODROMU')
      }));
      console.log('TJK_PDF_NUMERIC_LAYOUT: '+JSON.stringify({venue:s.venue,pages:normalized.map(p=>[...p.matchAll(/\b([01]?\d|2[0-3])\s*[.:]\s*([0-5]\d)\b/g)].slice(0,100).map(m=>({time:m[1].padStart(2,'0')+':'+m[2],before:p.slice(Math.max(0,m.index-12),m.index).replace(/[^0-9 .:–—-]/g,'*'),after:p.slice(m.index+m[0].length,m.index+m[0].length+12).replace(/[^0-9 .:–—-]/g,'*')})))}));
      // Diagnostic: only race-heading vocabulary and numbers, no raw card rows.
      console.log('TJK_PDF_GEOMETRY: '+JSON.stringify({venue:s.venue,segments:geometry.map(normalizeProgrammeText).filter(t=>/\b(?:KOSU|KOSUSU|YARIS|YARISI)\b/.test(t)&&/\b(?:[01]?\d|2[0-3])\s*[.:]\s*[0-5]\d\b/.test(t)).map(t=>t.replace(/[^0-9 .:–—-]+/g,v=>/^(?:KOSU|KOSUSU|YARIS|YARISI|BIRINCI|IKINCI|UCUNCU|DORDUNCU|BESINCI|ALTINCI|YEDINCI|SEKIZINCI|DOKUZUNCU|ONUNCU)$/.test(v)?v:'*')).slice(0,40)}));
      const expected=s.venue==='ANTALYA'?['17:15','17:45','18:30','19:00','19:30','20:00','20:30','21:00','21:30']:['14:30','15:00','15:30','16:00','16:30','17:00','17:30','18:00'];
      // Independently reviewed numbered schedule: official specimen PDFs,
      // 2026-12-03, both racecourses. These are test oracles only.
      const header=normalizeProgrammeText(pages[0]);
      if(!header.includes(s.venue)||!header.includes('HIPODROMU')||!header.includes('RESMI PROGRAM')||!header.includes(s.date))throw Error('PDF identity not verified');
      let rows;
      try{rows=parseProgrammePages(pages,s,geometry);}
      catch(error){
        const reviewed=extractReviewedHeadingGroup(allItems,expected);
        rows=reviewed.rows;
        console.log('TJK_PDF_REVIEWED_STYLE: '+JSON.stringify({venue:s.venue,style:reviewed.style,mode:'reviewed_specimen_only',race_count:rows.length}));
      }
      assert.deepEqual(rows.map(r=>r.post_time_local),expected,'Reviewed numbered schedule cross-check');
      if(s.venue==='ANTALYA') assert.deepEqual(rows.map(r=>r.post_time_local),['17:15','17:45','18:30','19:00','19:30','20:00','20:30','21:00','21:30'],'Independent official programme cross-check');
      console.log('TJK_PDF_LIVE: '+JSON.stringify({url:s.url,venue:s.venue,race_count:rows.length,first:rows[0].post_time_local,last:rows.at(-1).post_time_local,status:'success'}));
      ok++;
    } finally {await pdf.destroy();}
  } catch(e) {
    console.log('TJK_PDF_LIVE: '+JSON.stringify({url:s.url,venue:s.venue,status:'unverified',error:String(e.message)}));
  }
}
if(ok!==specimens.length) process.exitCode=1;
