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
export function parseProgrammePages(pages, specimen) {
  const normalized = pages.map(p => normalizeTjkCalendarToken(p).replace(/\s+/g,' '));
  const cover = normalized[0];
  if (!cover || !cover.includes('HIPODROMU') || !cover.includes('RESMI PROGRAM') ||
      !cover.includes(specimen.venue) || !cover.includes(specimen.date)) {
    throw new Error('PDF identity not verified');
  }
  const found = new Map();
  for (const page of normalized) {
    for (const m of page.matchAll(/(?:^|\s)([1-9]|1\d|2\d)\s*\.\s*(?:KOSU|YARIS)\s*[-–—:]?\s*([01]?\d|2[0-3])[.:]([0-5]\d)\b/g)) {
      const n=Number(m[1]), time=m[2].padStart(2,'0')+':'+m[3];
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
    const pages=[];
    try {
      if(pdf.numPages>40) throw new Error('Unexpected page count');
      for(let i=1;i<=pdf.numPages;i++) pages.push((await (await pdf.getPage(i)).getTextContent()).items.map(x=>x.str??'').join(' '));
      const rows=parseProgrammePages(pages,s);
      console.log('TJK_PDF_LIVE: '+JSON.stringify({url:s.url,venue:s.venue,race_count:rows.length,first:rows[0].post_time_local,last:rows.at(-1).post_time_local,status:'success'}));
      ok++;
    } finally {await pdf.destroy();}
  } catch(e) {
    console.log('TJK_PDF_LIVE: '+JSON.stringify({url:s.url,venue:s.venue,status:'unverified',error:String(e.message)}));
  }
}
if(ok!==specimens.length) process.exitCode=1;
