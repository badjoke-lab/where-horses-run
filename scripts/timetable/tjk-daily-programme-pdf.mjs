import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { normalizeTjkCalendarToken } from './tjk-static-calendar-core.mjs';
import { deriveBestAvailableRank } from './best-available-rank.mjs';
import { recordDetailAcquisitionAttempt } from './detail-acquisition-attempt.mjs';
const origin='https://medya-cdn.tjk.org';
const venues=new Map([['1','Adana'],['10','Antalya']]);
const months=['OCAK','SUBAT','MART','NISAN','MAYIS','HAZIRAN','TEMMUZ','AGUSTOS','EYLUL','EKIM','KASIM','ARALIK'];
const normal=s=>normalizeTjkCalendarToken(String(s).normalize('NFKC').replace(/[Þþ]/g,'Ş').replace(/[Ðð]/g,'Ğ').replace(/[\u00ad\u200b]/g,'')).replace(/\s+/g,' ').replace(/\bY\s*A\s*R\s*I\s*S\b/g,'YARIS').replace(/\bP\s*R\s*O\s*G\s*R\s*A\s*M\s*I\b/g,'PROGRAMI').replace(/\bK\s*O\s*S\s*U\b/g,'KOSU').replace(/\bA\s*N\s*T\s*A\s*L\s*Y\s*A\b/g,'ANTALYA');
export function dailyPdfUrl(fixture){
  const city=venues.get(String(fixture.racecourse_source_id));
  if(!city||normal(fixture.racecourse)!==normal(city)||!/^\d{4}-\d{2}-\d{2}$/.test(fixture.date))return null;
  const d=new Date(fixture.date+'T00:00:00Z');
  if(!Number.isFinite(d.valueOf())||d.toISOString().slice(0,10)!==fixture.date)return null;
  const [y,m,day]=fixture.date.split('-');
  return origin+'/raporftp/TJKPDF/'+y+'/'+fixture.date+'/PDF/GunlukYarisProgrami/'+day+'.'+m+'.'+y+'-'+city+'-GunlukYarisProgrami-TR.pdf';
}
export function parseDailyPdfPages(pages,fixture){
  if(!dailyPdfUrl(fixture)||!pages.length)throw Error('Unsupported fixture');
  const first=normal(pages[0]).slice(0,600),[y,m,d]=fixture.date.split('-'),month=months[Number(m)-1],city=normal(fixture.racecourse);
  const date=new RegExp('\\b0?'+Number(d)+'\\s+'+month+'\\s+'+y+'\\b');
  const numericDate=new RegExp('\\b0?'+Number(d)+'\\s*[./-]\\s*0?'+Number(m)+'\\s*[./-]\\s*'+y+'\\b');
  const identity={date:date.test(first)||numericDate.test(first),venue:new RegExp('\\b'+city+'\\b').test(first),title:/\bYARIS\s+PROGRAMI\b/.test(first)};
  if(!Object.values(identity).every(Boolean))throw Error('Unverified programme identity '+JSON.stringify(identity));
  const rows=[];
  for(const page of pages){
    const text=normal(page);
    const headers=[...text.matchAll(/(?:^|\s)([1-9]|1\d|2\d)\s*\.\s*KOSU\s*[:–—-]?\s*(?:SAAT\s*:\s*)?([01]?\d|2[0-3])\s*[.:]\s*([0-5]\d)\b/g)];
    for(const h of headers)rows.push({race_number:Number(h[1]),label:'Race '+h[1],post_time_local:h[2].padStart(2,'0')+':'+h[3]});
  }
  if(rows.length<2||!rows.every((r,i)=>r.race_number===i+1&&(!i||r.post_time_local>rows[i-1].post_time_local)))throw Error('Noncontinuous or conflicting numbered schedule');
  // Reject a document with extra numbered race headers whose times failed to parse.
  const all=pages.flatMap(page=>[...normal(page).matchAll(/(?:^|\s)([1-9]|1\d|2\d)\s*\.\s*KOSU\s*[:–—-]/g)].map(x=>Number(x[1])));
  if(all.length&&all.some(n=>n>rows.length))throw Error('Incomplete final race');
  return rows;
}
export function makeDailyPdfPreview({fetchImpl=fetch,now=()=>new Date()}={}){
  let accessChecked=false,stopped=false;
  const request=(url,accept)=>fetchImpl(url,{redirect:'error',signal:AbortSignal.timeout(15000),headers:{'user-agent':'WhereHorsesRun-source-verification/1.0',accept}});
  return async fixture=>{
    const url=dailyPdfUrl(fixture);
    if(!url||stopped)return null;
    try{
      if(!accessChecked){
        const robots=await request(origin+'/robots.txt','text/plain');
        if(!robots.ok&&robots.status!==404){stopped=true;throw Error('robots HTTP '+robots.status);}
        if(robots.ok){const body=await robots.text();if(/<html\b/i.test(body)||body.split(/\r?\n/).some(x=>/^\s*Disallow\s*:\s*[^\s#]/i.test(x))){stopped=true;throw Error('robots requires review');}}
        accessChecked=true;
      }
      const response=await request(url,'application/pdf');
      if([401,403,429].includes(response.status)){stopped=true;throw Error('access HTTP '+response.status);}
      if(!response.ok)throw Error('programme HTTP '+response.status);
      const bytes=new Uint8Array(await response.arrayBuffer());
      if(bytes.length>20_000_000||String.fromCharCode(...bytes.slice(0,4))!=='%PDF')throw Error('Unexpected PDF');
      const doc=await getDocument({data:bytes,disableWorker:true}).promise;
      const pages=[];
      try{if(doc.numPages>40)throw Error('Unexpected page count');for(let i=1;i<=doc.numPages;i++)pages.push((await (await doc.getPage(i)).getTextContent()).items.map(x=>x.str??'').join(' '));}
      finally{await doc.destroy();}
      const rows=parseDailyPdfPages(pages,fixture);
      const checkedAt=now().toISOString();
      const record=recordDetailAcquisitionAttempt({...fixture,source_id:'tjk-daily-programme',source_url:url,first_race_time_local:rows[0].post_time_local,last_race_time_local:rows.at(-1).post_time_local,timetable_rows:rows,provenance:{...fixture.provenance,detail_discovery_method:'official_daily_pdf_date_venue_pattern',detail_source_url:url},detail_observation:{status:'available',evaluated_capability_rank:'A',race_count:rows.length,conflicts:[]}},{checkedAt,sourceId:'tjk-daily-programme'});
      return {...record,capability_rank:deriveBestAvailableRank(record,rows)};
    }catch(e){console.log('TJK_DAILY_PDF_PREVIEW: '+JSON.stringify({date:fixture.date,venue:fixture.racecourse_source_id,url,status:'unverified',error:String(e.message)}));return null;}
  };
}
