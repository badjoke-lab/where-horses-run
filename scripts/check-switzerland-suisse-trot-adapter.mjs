import fs from 'node:fs';import {execFileSync} from 'node:child_process';import assert from 'node:assert/strict';
import {buildSuisseTrotRecord,parseSuisseTrotCalendarHtml} from './timetable/switzerland-suisse-trot-calendar-core.mjs';

const html='<h1>CALENDRIER 2026</h1><p>MAIENFELD – 4 OCTOBRE 2026</p><p>MAIENFELD – 11 OCTOBRE 2026</p><p>AVENCHES – 15 OCTOBRE 2026</p><p>AVENCHES – 20 OCTOBRE 2026</p>';
const stMoritz=['7','14','21','7'].map(day=>'<h4><a>ST. MORITZ – '+day+' FEVRIER 2027</a></h4><span>11:00</span>').join('');
const stRows=parseSuisseTrotCalendarHtml('<h1>CALENDRIER 2026</h1>'+stMoritz);
assert.deepEqual(stRows.map(r=>r.date),['2027-02-07','2027-02-14','2027-02-21']);
assert.deepEqual(parseSuisseTrotCalendarHtml('<h1>CALENDRIER 2027</h1>'+stMoritz),stRows);
assert.throws(()=>parseSuisseTrotCalendarHtml('<h1>Other page</h1>'+stMoritz),/annual calendar fingerprint missing/);
for(const row of stRows){
  assert.equal(row.racecourse_id,'switzerland--lake-st-moritz');
  const record=buildSuisseTrotRecord(row,{checkedAt:'2026-12-21T00:00:00Z'});
  assert.equal(record.capability_rank,'C');
  assert.equal(record.first_race_time_local,null);
  assert.deepEqual(record.timetable_rows,[]);
}
const rows=parseSuisseTrotCalendarHtml(html);
assert.deepEqual(rows.map(r=>r.date),['2026-10-04','2026-10-11','2026-10-15','2026-10-20']);
assert.equal(rows[0].racecourse_id,'switzerland--rossriet-maienfeld');
assert.equal(rows[2].racecourse_id,'switzerland--iena-avenches');
const rec=buildSuisseTrotRecord(rows[0],{checkedAt:'2026-10-01T00:00:00Z'});
assert.equal(rec.capability_rank,'C');assert.equal(rec.first_race_time_local,null);

// Both official lists explicitly empty, with their annual calendar reference.
const empty='<h1>CALENDRIER 2026</h1><h2>Prochaines courses</h2><p>Pas d’événement actuellement programmé.</p><h2>Calendrier complet</h2><a>CALENDRIER 2026 - update 09.06.2026</a><p>Pas d’événement actuellement programmé.</p>';
assert.deepEqual(parseSuisseTrotCalendarHtml(empty),[]);
assert.deepEqual(parseSuisseTrotCalendarHtml(empty.replaceAll('2026','2027')),[]);
assert.throws(()=>parseSuisseTrotCalendarHtml(empty.replaceAll('2026','2027').replace('update 09.06.2027','')),/meeting rows missing/);
assert.throws(()=>parseSuisseTrotCalendarHtml('<h1>CALENDRIER 2026</h1>'),/meeting rows missing/);
assert.throws(()=>parseSuisseTrotCalendarHtml(empty.replace('Prochaines courses','Autres informations')),/meeting rows missing/);
assert.throws(()=>parseSuisseTrotCalendarHtml(empty+'<h4>UNKNOWN – 6 DECEMBRE 2026</h4>'),/meeting rows missing/);
assert.throws(()=>parseSuisseTrotCalendarHtml(empty+'<p>Afficher plus</p>'),/meeting rows missing/);
assert.throws(()=>parseSuisseTrotCalendarHtml(empty.replace('update 09.06.2026','')),/meeting rows missing/);
assert.equal(parseSuisseTrotCalendarHtml(html+'<p>Pas d’événement actuellement programmé.</p>').length,4);

if(process.env.GITHUB_EVENT_NAME==='pull_request'){
  const output='.swiss-trot-live-'+process.pid+'.json';
  try{
    execFileSync(process.execPath,['scripts/timetable/run-switzerland-suisse-trot-official-window.mjs','--as-of=2026-10-01','--days=30','--output='+output],{encoding:'utf8',timeout:120000});
    const artifact=JSON.parse(fs.readFileSync(output,'utf8'));
    console.log('SWITZERLAND_SUISS_TROT_LIVE: '+JSON.stringify({attempt:artifact.acquisition_attempt,discovery:artifact.discovery,diagnostics:artifact.diagnostics,records:(artifact.records??[]).map(r=>[r.date,r.racecourse_id])}));
    assert.equal(artifact.acquisition_attempt?.status,'success');
    // Suisse Trot removes completed meetings from the live calendar. An
    // otherwise successful source can legitimately have zero races in this
    // fixed Oct 1-30 validation window after the last posted race has passed.
    // A live empty window must not imply cancellation or fail the adapter.
    assert.ok(Array.isArray(artifact.records),'live run must emit records[]');
    assert.ok(Number.isInteger(artifact.discovery?.source_visible_rows),'source row count must be reported');
    assert.ok(artifact.discovery.source_visible_rows>=artifact.records.length,'window results cannot exceed source rows');
    assert.ok(artifact.records.every(r=>r.date>='2026-10-01'&&r.date<'2026-10-31'));
    assert.ok((artifact.records??[]).every(r=>[
      'switzerland--rossriet-maienfeld',
      'switzerland--iena-avenches',
    ].includes(r.racecourse_id)));
    assert.equal(artifact.diagnostics?.source_errors?.length,0);
    assert.equal(artifact.diagnostics?.parse_failures?.length,0);
  }finally{fs.rmSync(output,{force:true});}
}
console.log('SWITZERLAND_SUISS_TROT_ADAPTER: pass');
