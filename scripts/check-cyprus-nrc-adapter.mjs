import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {buildCyprusMeetingRecord,parseNrcSchedulePage,parseNrcSchedulePdfText,resolveNrcWindow} from './timetable/cyprus-nrc-calendar-core.mjs';

import {programmeDates,programmeDocumentLink,buildProgrammeReview,NRC_PROGRAMME_DOCUMENT,unusableMonthlyProgrammeMonths,alternateProgrammeRows,NRC_PROGRAMME_SOURCE_ID} from './timetable/cyprus-nrc-alternate-programme.mjs';
const alternateHtml='<h1>Races Schedule</h1><a href="html_pages/teliko.pdf">go</a>';
assert.equal(programmeDocumentLink(alternateHtml),NRC_PROGRAMME_DOCUMENT);
assert.throws(()=>programmeDocumentLink(alternateHtml.replace('teliko.pdf','wrong.pdf')),/link missing/);
assert.throws(()=>programmeDocumentLink(alternateHtml.replace('html_pages/','https://other.invalid/')),/link missing/);
assert.throws(()=>programmeDocumentLink(alternateHtml,'https://other.invalid/'),/landing URL mismatch/);
const altText='RACE PROGRAMME TABLE\n1 2 3\nFRIDAY 1/1/27 WEDNESDAY 6/1/27 SUNDAY 10/1/27\nother 19/1/27';
assert.deepEqual(programmeDates(altText,2027,1),['2027-01-01','2027-01-06','2027-01-10']);
assert.throws(()=>programmeDates(altText,2026,1),/year mismatch/);
const review=buildProgrammeReview(altText,{months:['2026-12','2027-01'],sourceUrl:NRC_PROGRAMME_DOCUMENT,checkedAt:'2026-12-21T00:00:00Z'});
assert.equal(review.schema_version,'cyprus-nrc-alternate-programme-review-v1');
assert.equal(review.review_status,'needs_review');
assert.equal(review.coverage_claim,'positive_observations_only');
assert.equal(review.rows.length,3);
assert.equal(review.failures.length,1);
assert.ok(review.rows.every(r=>r.first_race_time_local===null&&r.last_race_time_local===null));
assert.throws(()=>buildProgrammeReview(altText,{months:['2027-01'],sourceUrl:'https://other.invalid/',checkedAt:'x'}),/document URL mismatch/);

const mismatch={stage:'monthly_pdf_parse',month:'2027-01',error:'NRC monthly PDF source year mismatch: 2027-01'};
const altContext={parseFailures:[mismatch],sourceErrors:[],sourceWarnings:[],verifiedMonths:['2026-12']};
assert.deepEqual(unusableMonthlyProgrammeMonths(altContext),['2027-01']);
assert.deepEqual(unusableMonthlyProgrammeMonths({...altContext,sourceErrors:[{error:'HTTP 403'}]}),[]);
assert.deepEqual(unusableMonthlyProgrammeMonths({...altContext,sourceWarnings:[{error:'HTTP 429'}]}),[]);
assert.deepEqual(unusableMonthlyProgrammeMonths({...altContext,verifiedMonths:['2027-01']}),[]);
assert.deepEqual(unusableMonthlyProgrammeMonths({...altContext,parseFailures:[{...mismatch,error:'missing header'}]}),[]);
assert.deepEqual(unusableMonthlyProgrammeMonths({...altContext,parseFailures:[{...mismatch,error:'NRC monthly schedule meeting dates missing'}]}),['2027-01']);
const altRows=alternateProgrammeRows(altText,{months:['2027-01'],sourceUrl:NRC_PROGRAMME_DOCUMENT,checkedAt:'2026-12-22T00:00:00Z'});
assert.equal(altRows.rows.length,3);
const altRecord=buildCyprusMeetingRecord(altRows.rows[0],{checkedAt:'2026-12-22T00:00:00Z'});
assert.equal(altRecord.capability_rank,'C');
assert.equal(altRecord.source.source_id,NRC_PROGRAMME_SOURCE_ID);
assert.equal(altRecord.evidence_support.meeting_date.source_id,NRC_PROGRAMME_SOURCE_ID);
assert.equal(altRecord.first_race_time_local,null);
assert.deepEqual(altRecord.timetable_rows,[]);
assert.throws(()=>buildCyprusMeetingRecord({...altRows.rows[0],source_url:'https://other.invalid/'},{checkedAt:'2026-12-22T00:00:00Z'}),/source mismatch/);
const altResolved=resolveNrcWindow({rows:altRows.rows,requestedMonths:['2027-01'],verifiedMonths:[],sourceErrors:[],parseFailures:[mismatch],start:'2027-01-01',end:'2027-01-15'});
assert.equal(altResolved.coverage_claim,'source_visible_partial');
assert.equal(altResolved.rows.length,3);

const html='<h1>Race Meetings Schedule</h1><a href="#" onClick="MM_openBrWindow(\'html_pages/schedule_oct.pdf\',\'\',\'toolbar=no\')">October</a><a href="#" onClick="MM_openBrWindow(\'html_pages/schedule_nov.pdf\',\'\',\'toolbar=no\')">November</a>';
const links=parseNrcSchedulePage(html);
assert.deepEqual(links.map(x=>x.month),[10,11]);
assert.equal(links[0].url,'https://www.nicosiaraceclub.com.cy/html_pages/schedule_oct.pdf');

const text='Performance Date Day Start Time 74 01/10/26 Thursday 15:30 75 04/10/26 Sunday 15:30 76 07/10/26 Wednesday 15:30';
const rows=parseNrcSchedulePdfText(text,{sourceUrl:links[0].url});
assert.deepEqual(rows.map(r=>r.date),['2026-10-01','2026-10-04','2026-10-07']);
const rec=buildCyprusMeetingRecord(rows[1],{checkedAt:'2026-10-02T00:00:00Z'});
assert.equal(rec.capability_rank,'C');
assert.equal(rec.first_race_time_local,null);
assert.equal(rec.last_race_time_local,null);
assert.deepEqual(rec.timetable_rows,[]);
assert.equal(rec.racecourse_id,'cyprus--nicosia-racecourse');

assert.throws(()=>parseNrcSchedulePdfText(text,{expectedMonth:11}),/month mismatch/);
assert.throws(()=>parseNrcSchedulePdfText(text.replace('01/10/26','31/02/26')),/invalid calendar date/);
assert.throws(()=>parseNrcSchedulePage(html.replace('schedule_oct.pdf','schedule_dec.pdf')),/link month mismatch/);
const partial=resolveNrcWindow({rows,requestedMonths:['2026-10','2026-11'],verifiedMonths:['2026-10'],sourceErrors:[{month:'2026-11'}],parseFailures:[],start:'2026-10-01',end:'2026-11-15'});
assert.equal(partial.status,'success');
assert.equal(partial.coverage_claim,'source_visible_partial');
assert.deepEqual(partial.rows,rows);
assert.equal(resolveNrcWindow({rows:[],requestedMonths:['2026-11'],verifiedMonths:[],sourceErrors:[{}],parseFailures:[],start:'2026-11-01',end:'2026-11-15'}).status,'network_error');
execFileSync(process.execPath,['scripts/check-cyprus-nrc-fallback.mjs'],{stdio:'inherit',timeout:120000});
// PR smoke uses deterministic fixtures; scheduled production owns live source status.
if(process.env.GITHUB_ACTIONS==='true' && process.env.WHR_SKIP_LIVE_ADAPTER_CHECK!=='1'){
  const output='.cyprus-live-'+process.pid+'.json';
  try{
    execFileSync(process.execPath,['scripts/timetable/run-cyprus-nrc-official-window.mjs','--as-of=2026-10-02','--days=30','--output='+output],{encoding:'utf8',timeout:120000});
    const artifact=JSON.parse(fs.readFileSync(output,'utf8'));
    console.log('CYPRUS_NRC_LIVE: '+JSON.stringify({attempt:artifact.acquisition_attempt,discovery:artifact.discovery,diagnostics:artifact.diagnostics,records:(artifact.records??[]).map(r=>r.date)}));
    assert.equal(artifact.acquisition_attempt?.status,'success');
    assert.ok((artifact.records??[]).some(r=>r.date==='2026-10-04'));
    assert.ok((artifact.records??[]).some(r=>r.date==='2026-10-31'));
    assert.ok(!(artifact.records??[]).some(r=>r.date==='2026-10-01'));
    assert.equal(artifact.diagnostics?.source_errors?.length,0);
    assert.equal(artifact.diagnostics?.parse_failures?.length,0);
    assert.equal(artifact.diagnostics?.unknown_venues?.length,0);
    assert.ok((artifact.records??[]).every(r=>r.first_race_time_local===null&&r.timetable_rows?.length===0));
  }finally{fs.rmSync(output,{force:true});}
}
console.log('CYPRUS_NRC_ADAPTER: pass');
