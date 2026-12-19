import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import assert from 'node:assert/strict';
import { validateCalendarAuthorityMetadataV1 } from './timetable/calendar-authority-metadata.mjs';
import {
  buildFnchFixtureRecord,
  buildFnchMixedMeetingRecord,
  buildFnchProgrammeRecord,
  parseFnchProgrammeText,
  parseFnchSplitHeaderItems,
  parseFnchRegionalProgrammePage,
  resolveFranceRacecourseId,
} from './timetable/france-fnch-core.mjs';

// The public FNCH Pau layout places a race title beside the numbered heading.
// Synthetic inputs only: timings/titles below are not source programme content.
const titledSplit = 'COURSE FORMATION\nDépart: 10h00\n1re Course PRIX SYNTHÉTIQUE\nOpérations: 10h20 - Départ: 10h30\n2e Course PRIX FICTIF\nOpérations: 10h40 - Départ: 10h50';
const titledTimes = ['10:30', '10:50'];
assert.deepEqual(parseFnchProgrammeText(titledSplit).map(row => row.post_time_local), titledTimes);
assert.deepEqual(parseFnchProgrammeText(titledSplit.replace(/\n/g, '\r\n')).map(row => row.post_time_local), titledTimes);
// PDF.js may omit the ordinal glyph when it joins separate positioned items.
// A page boundary cannot turn the unnumbered formation departure into a race.
const titledPdfJs = titledSplit.replace('1re Course', '1 Course').replace('2e Course', '\f2 Course');
assert.deepEqual(parseFnchProgrammeText(titledPdfJs).map(row => row.post_time_local), titledTimes);
assert.deepEqual(parseFnchProgrammeText(titledPdfJs.replace('Départ: 10h30', 'Ouverture: 10h30')), []);
assert.deepEqual(parseFnchProgrammeText(titledSplit.replace('2e Course', '3e Course')), []);
assert.deepEqual(parseFnchProgrammeText(titledSplit.replace('10h50', '10h25')), []);

const sourceUrl='https://www.fnch.fr/federation-test/programme-des-courses';
const html=`<html><body><h1>Programme des courses</h1>
<h2>Hippodrome Marseille-Borely</h2><div>Réunion</div><div>22 Sep. 2026 À 10h50</div><div>Discipline</div><div>Trot</div><a href="/sites/default/files/programs-fede/20260922_Hippodrome%20Marseille-Borely.pdf">Télécharger le programme</a>
<h2>Hippodrome Toulouse</h2><div>Réunion</div><div>23 Sep. 2026 À 16h02</div><div>Discipline</div><div>Galop</div>
<h2>Hippodrome Senonnes-Pouancé</h2><div>Réunion</div><div>24 Sep. 2026 À 11h00</div><div>Discipline</div><div>Galop</div><div>Obstacle</div>
</body></html>`;
const parsed=parseFnchRegionalProgrammePage(html,{sourceUrl});
assert.equal(parsed.records.length,3);
assert.equal(parsed.parse_failures.length,0);
assert.equal(parsed.unknown_disciplines.length,0);
const trot=parsed.records[0];const galop=parsed.records[1];
assert.equal(trot.system_key,'letrot');
assert.equal(trot.date,'2026-09-22');
assert.equal(trot.racecourse_id,'marseille-borely-racecourse');
assert.equal(trot.programme_url,'https://www.fnch.fr/sites/default/files/programs-fede/20260922_Hippodrome%20Marseille-Borely.pdf');
assert.equal(galop.system_key,'galop');
assert.equal(galop.racecourse_id,'toulouse-racecourse');
assert.equal(resolveFranceRacecourseId('Vichy-Auvergne'),'vichy-racecourse');
assert.equal(resolveFranceRacecourseId('La Teste de Buch'),'la-teste-racecourse');
assert.equal(resolveFranceRacecourseId('De Castéra-Verduzan'),'castera-verduzan-racecourse');
assert.equal(resolveFranceRacecourseId('Senonnes-Pouancé'),'senonnes-pouance-racecourse');

const mixedHtml=`<html><body><h1>Programme des courses</h1>
<h2>Hippodrome Saint-Malo</h2><div>Réunion</div><div>27 Sep. 2026 À 14h10</div><div>Discipline</div><div>Trot Obstacle</div><a href="/sites/default/files/programs-fede/20260927_Hippodrome%20Saint-Malo.pdf">Télécharger le programme</a>
</body></html>`;
const mixed=parseFnchRegionalProgrammePage(mixedHtml,{sourceUrl});
assert.equal(mixed.records.length,1,'mixed FNCH physical meeting must be emitted once');
assert.equal(mixed.records[0].system_key,'galop','mixed meeting is routed once through France Galop rather than duplicated across two public systems');
assert.equal(mixed.records[0].mixed_disciplines,true);
const mixedRecord=buildFnchMixedMeetingRecord(mixed.records[0],{checkedAt:'2026-09-27T00:00:00Z'});
assert.equal(mixedRecord.capability_rank,'B');
assert.equal(mixedRecord.first_race_time_local,'14:10');
assert.equal(mixedRecord.detail_observation.status,'not_applicable');
assert.equal(mixedRecord.acquisition_completion.higher_rank_open,false);
assert.equal(mixedRecord.timetable_rows.length,0);
assert.ok(mixedRecord.evidence_support.race_times,'mixed-meeting first-race time must use the supported race_times evidence group');
assert.equal('first_race_time' in mixedRecord.evidence_support,false,'unsupported one-off evidence key must not be emitted');
assert.deepEqual(validateCalendarAuthorityMetadataV1({acquisition_attempt:mixedRecord.acquisition_attempt,acquisition_completion:mixedRecord.acquisition_completion,evidence_support:mixedRecord.evidence_support},mixedRecord.meeting_id),[]);

const applySource=fs.readFileSync('scripts/timetable/apply-official-rolling-observations.mjs','utf8');
assert.match(applySource,/artifact\.superseded_meeting_ids/,'rolling apply must consume explicit superseded meeting ids');
assert.match(applySource,/canonicalById\.delete\(meetingId\)/,'rolling apply must remove superseded canonical meetings');
assert.match(applySource,/detailsById\.delete\(meetingId\)/,'rolling apply must remove superseded canonical details');

const programme=`MARSEILLE BORELY\nMardi 22 septembre 2026\n1ère Course – Départ : 11 h. 12 PRIX A\n2ème Course – Départ : 11 h. 42 PRIX B\n3ème Course – Départ : 12 h. 17 PRIX C`;
const rows=parseFnchProgrammeText(programme);
assert.deepEqual(rows,[
  {label:'Race 1',post_time_local:'11:12'},
  {label:'Race 2',post_time_local:'11:42'},
  {label:'Race 3',post_time_local:'12:17'},
]);

const spacedOrdinalProgramme=`LE PERTRE
1 ère Course – Départ : 14 h. 45 PRIX A
2 ème Course – Départ : 15 h. 15 PRIX B
3 ème Course – Départ : 15 h. 45 PRIX C`;
assert.deepEqual(parseFnchProgrammeText(spacedOrdinalProgramme),[
  {label:'Race 1',post_time_local:'14:45'},
  {label:'Race 2',post_time_local:'15:15'},
  {label:'Race 3',post_time_local:'15:45'},
],'FNCH spaced ordinal race headers must parse exactly');

const splitDepartProgramme=`MARSEILLE BORÉLY
Vendredi 2 octobre 2026
1 ère Course – Départ : 11 h. 46 PRIX DES ACACIAS
2 ème Course – Dé part : 12 h. 18 PRIX DES SAPONAIRES
3 ème Course – Départ : 12 h. 50 PRIX DES PÉTUNIAS`;
assert.deepEqual(parseFnchProgrammeText(splitDepartProgramme),[
  {label:'Race 1',post_time_local:'11:46'},
  {label:'Race 2',post_time_local:'12:18'},
  {label:'Race 3',post_time_local:'12:50'},
],'FNCH PDF extraction may split Départ as Dé part and must still preserve contiguous race rows');

const galopProgramme=`TOULOUSE
mercredi 23 septembre 2026 : 16h02
1
16H32 Ø Prix Georges Sicard
2
17H07 Ø Prix Young Tiger
3
17H42 Ø Prix de l'Ariège`;
assert.deepEqual(parseFnchProgrammeText(galopProgramme),[
  {label:'Race 1',post_time_local:'16:32'},
  {label:'Race 2',post_time_local:'17:07'},
  {label:'Race 3',post_time_local:'17:42'},
]);

const compactFnchProgramme=`DAX
vendredi 2 octobre 2026
1 11H00 Ø Prix de l'Adour
2 11H30 Ø Prix de la Chambre d'Amour
3 12H02 Ø Prix Château de Poyanne
4 12H34 Ø Prix J.P. Loiseaux
5 13H08 Ø Grand Prix de la Ville de Dax`;
assert.deepEqual(parseFnchProgrammeText(compactFnchProgramme),[
  {label:'Race 1',post_time_local:'11:00'},
  {label:'Race 2',post_time_local:'11:30'},
  {label:'Race 3',post_time_local:'12:02'},
  {label:'Race 4',post_time_local:'12:34'},
  {label:'Race 5',post_time_local:'13:08'},
],'FNCH compact single-line race-number/time headers must parse exactly');

const noisyProgramme=`HEADER 20 16 h 45
1
14H40 Prix A
2
15H10 Prix B
3
15H40 Prix C`;
assert.deepEqual(parseFnchProgrammeText(noisyProgramme),[
  {label:'Race 1',post_time_local:'14:40'},
  {label:'Race 2',post_time_local:'15:10'},
  {label:'Race 3',post_time_local:'15:40'},
],'inline page/header numbers must not be mistaken for race numbers');

const laTesteProgramme=`PROGRAMME DU JEUDI 24 SEPTEMBRE 2026
1
11H51 Ø Prix STOA
2
12H23 Ø Prix Haras des Granges
3
12H55 Ø Prix du Haras du Mazet`;
assert.deepEqual(parseFnchProgrammeText(laTesteProgramme),[
  {label:'Race 1',post_time_local:'11:51'},
  {label:'Race 2',post_time_local:'12:23'},
  {label:'Race 3',post_time_local:'12:55'},
]);
// Synthetic split headers mirror the two-line structure; no live times are hardcoded.
assert.deepEqual(parseFnchProgrammeText('1e Course\nOpérations: 10h00 - Départ: 10h25\n2e Course\nOpérations: 10h30 - Départ: 10h55'),[
  {label:'Race 1',post_time_local:'10:25'},{label:'Race 2',post_time_local:'10:55'}
]);
const splitItems=[{x:30,y:100,value:'1'},{x:38,y:100,value:'e'},{x:45,y:100,value:'Course'},{x:98,y:91,value:'Départ'},{x:122,y:91,value:':'},{x:128,y:91,value:'10 h 25'},
{x:30,y:60,value:'2'},{x:38,y:60,value:'e'},{x:45,y:60,value:'Course'},{x:98,y:51,value:'Départ'},{x:122,y:51,value:'10h55'}];
assert.deepEqual(parseFnchSplitHeaderItems([splitItems]),[{label:'Race 1',post_time_local:'10:25'},{label:'Race 2',post_time_local:'10:55'}]);
assert.deepEqual(parseFnchSplitHeaderItems([splitItems.slice(0,-1)]),[],'missing departure time must not be guessed');
const checkedAt='2026-09-22T10:00:00Z';
const pending=buildFnchFixtureRecord(galop,{checkedAt});
assert.equal(pending.capability_rank,'C');
assert.equal(pending.acquisition_completion.disposition,'pending_publication');
assert.equal(pending.acquisition_completion.observed_rank,'C');
assert.equal(pending.acquisition_completion.technical_capability_rank,'A');
assert.equal(pending.acquisition_completion.higher_rank_open,true);
assert.deepEqual(validateCalendarAuthorityMetadataV1({acquisition_attempt:pending.acquisition_attempt,acquisition_completion:pending.acquisition_completion,evidence_support:pending.evidence_support}),[]);
const detailed=buildFnchProgrammeRecord(trot,{checkedAt,programmeText:programme});
assert.equal(detailed.capability_rank,'A');
assert.equal(detailed.first_race_time_local,'11:12');
assert.equal(detailed.last_race_time_local,'12:17');
assert.equal(detailed.acquisition_completion.disposition,'complete_current_best_available');
assert.equal(detailed.acquisition_completion.higher_rank_open,false);
assert.deepEqual(validateCalendarAuthorityMetadataV1({acquisition_attempt:detailed.acquisition_attempt,acquisition_completion:detailed.acquisition_completion,evidence_support:detailed.evidence_support}),[]);

// Live source failures must remain visible without preventing unrelated collectors from running.
if(process.env.GITHUB_ACTIONS==='true' && process.env.WHR_FNCH_LIVE_PROBE!=='0'){
  const galopOutput='.france-galop-live-'+process.pid+'.json';
  const letrotOutput='.france-letrot-live-'+process.pid+'.json';
  try{
    execFileSync(process.execPath,[
      'scripts/timetable/run-france-fnch-official-window.mjs',
      '--days=3',
      '--galop-output='+galopOutput,
      '--letrot-output='+letrotOutput,
    ],{encoding:'utf8'});
    const galop=JSON.parse(fs.readFileSync(galopOutput,'utf8'));
    const letrot=JSON.parse(fs.readFileSync(letrotOutput,'utf8'));
    const physical=new Set(galop.records.map((row)=>row.date+'|'+row.racecourse_id));
    const overlaps=letrot.records.filter((row)=>physical.has(row.date+'|'+row.racecourse_id));
    assert.deepEqual(overlaps.map((row)=>row.date+'|'+row.racecourse_id),[],'live FNCH route must not duplicate one physical meeting across Galop and LETROT');
    assert.ok(Array.isArray(galop.superseded_meeting_ids),'France Galop artifact must expose explicit stale duplicate cleanup ids');
    const activeLetrotIds=new Set(letrot.records.map((row)=>row.meeting_id));
    assert.deepEqual(
      galop.superseded_meeting_ids.filter((id)=>activeLetrotIds.has(id)),
      [],
      'superseded FNCH duplicate ids must not remain active in LETROT output',
    );
    const liveParseFailures=[
      ...(galop.diagnostics?.parse_failures??[]).filter((row)=>row.stage==='programme_pdf').map((row)=>({...row,system:'galop'})),
      ...(letrot.diagnostics?.parse_failures??[]).filter((row)=>row.stage==='programme_pdf').map((row)=>({...row,system:'letrot'})),
    ];
    if(liveParseFailures.length) {
      console.log('FRANCE_LIVE_PARSE_FAILURES:',JSON.stringify(liveParseFailures));
      for(const failure of liveParseFailures.slice(0,2)){
        try{
          const response=await fetch(failure.source_url,{headers:{'user-agent':'Mozilla/5.0 (compatible; WhereHorsesRun/1.0; +https://whr.badjoke-lab.com/)'}});
          const bytes=new Uint8Array(await response.arrayBuffer());
          const pdf=await getDocument({data:bytes,disableWorker:true}).promise;
          const out=[];
          for(let pageNumber=1;pageNumber<=Math.min(pdf.numPages,3);pageNumber+=1){
            const page=await pdf.getPage(pageNumber);
            const content=await page.getTextContent();
            let line='';
            for(const item of content.items){
              if(!('str' in item)) continue;
              const value=item.str.replace(/\s+/g,' ').trim();
              if(value) line+=`${line?' ':''}${value}`;
              if(item.hasEOL&&line){out.push(line);line='';}
            }
            if(line) out.push(line);
          }
          const rawHeaderItems=[];
          for(let pageNumber=1;pageNumber<=Math.min(pdf.numPages,4);pageNumber+=1){
            const page=await pdf.getPage(pageNumber);
            const content=await page.getTextContent();
            for(const item of content.items){
              if(!('str' in item)) continue;
              const value=String(item.str??'').replace(/\s+/g,' ').trim();
              if(/course|d[ée]part/i.test(value)) rawHeaderItems.push({page:pageNumber,x:item.transform?.[4]??null,y:item.transform?.[5]??null,value});
            }
          }
          const pdfjsHeaders=out.filter(line=>/Course\s*[–—-]\s*Départ/i.test(line));
          console.log('FRANCE_PARSE_TEXT:',JSON.stringify({source_url:failure.source_url,pdfjs_headers:pdfjsHeaders,raw_header_items:rawHeaderItems.slice(0,80)}));
        }catch(error){
          console.log('FRANCE_PARSE_TEXT:',JSON.stringify({source_url:failure.source_url,error:String(error?.message??error)}));
        }
      }
    }
    assert.equal(galop.diagnostics?.source_errors?.filter((row)=>row.stage==='programme_pdf').length,0,'live France Galop programme PDFs must not fail acquisition');
    assert.equal(letrot.diagnostics?.source_errors?.filter((row)=>row.stage==='programme_pdf').length,0,'live LETROT programme PDFs must not fail acquisition');
    assert.equal(galop.diagnostics?.parse_failures?.filter((row)=>row.stage==='programme_pdf').length,0,'live France Galop published programme PDFs must parse without race-row failure');
    assert.equal(letrot.diagnostics?.parse_failures?.filter((row)=>row.stage==='programme_pdf').length,0,'live LETROT published programme PDFs must parse without race-row failure');
  }finally{
    fs.rmSync(galopOutput,{force:true});
    fs.rmSync(letrotOutput,{force:true});
  }
}
console.log('FRANCE_FNCH_ADAPTER: pass');
