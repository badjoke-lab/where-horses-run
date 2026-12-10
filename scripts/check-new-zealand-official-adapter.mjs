import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validateCalendarAuthorityMetadataV1 } from './timetable/calendar-authority-metadata.mjs';
import {
  parseNztrRpgLandingPage,parseNztrRpgProgrammeText,parseLoveracingIndex,parseLoveracingMeetingPage,
  HRNZ_FINAL_CALENDAR_URL,assertHrnzPdfSeason,selectHrnzWindowMonths,selectHrnzProgrammeForUnknown,parseHrnzSupplementalVenue,parseHrnzIndex,parseHrnzMonthPage,parseHrnzProgrammePage,parseHrnzFinalCalendarItems,resolveNewZealandRacecourseId,
  buildNztrFixtureRecord,buildLoveracingDetailedRecord,buildHrnzRecord,
} from './timetable/new-zealand-official-core.mjs';

const runnerSource=fs.readFileSync(new URL('./timetable/run-new-zealand-official-window.mjs',import.meta.url),'utf8');
const pdfPrimaryIndex=runnerSource.indexOf('const layout=await getPdfLayout(HRNZ_FINAL_CALENDAR_URL)');
const infohorseFallbackIndex=runnerSource.indexOf('const index=await getHtml(HRNZ_INDEX_URL)');
assert.ok(pdfPrimaryIndex>=0,'HRNZ Final Racing Calendar PDF primary route missing');
assert.ok(infohorseFallbackIndex>pdfPrimaryIndex,'Infohorse must remain after the HRNZ PDF primary route');
assert.match(runnerSource,/status:hrnzScheduleAcquired\?'success':'network_error'/);
assert.match(runnerSource,/fallback_source_url:HRNZ_INDEX_URL/);

const rpgLanding=`<html><body><h1>Racing Programme Guide</h1><div>Latest Issue (Full Programmes)</div><a href="/sites/nztrindustry/files/2026-08/Programming%20A4%2025%20Aug.pdf">CLICK HERE</a></body></html>`;
const landing=parseNztrRpgLandingPage(rpgLanding,{sourceUrl:'https://nztr.co.nz/racing-programme-guide'});
assert.equal(landing.programme_url,'https://nztr.co.nz/sites/nztrindustry/files/2026-08/Programming%20A4%2025%20Aug.pdf');

const rpgText=`
SOUTH CANTERBURY RACING CLUB INDUSTRY MEETING
TO BE HELD AT PHAR LAP RACEWAY,
ON WEDNESDAY 23 SEPTEMBER 2026
WAIKATO THOROUGHBRED RACING FEATURE MEETING TO BE HELD AT TE RAPA, ON FRIDAY 25 SEPTEMBER 2026
WAVERLEY RACING CLUB INDUSTRY MEETING TO BE HELD AT WAVERLEY, ON SUNDAY 27 SEPTEMBER 2026
`;
const schedule=parseNztrRpgProgrammeText(rpgText);
assert.deepEqual(schedule.map(x=>[x.date,x.racecourse_id]),[
  ['2026-09-23','phar-lap-raceway'],
  ['2026-09-25','te-rapa-racecourse'],
  ['2026-09-27','waverley-racecourse'],
]);
assert.equal(resolveNewZealandRacecourseId('Cambridge Synthetic'),'cambridge-synthetic-racecourse');
assert.equal(resolveNewZealandRacecourseId('Addington Raceway'),'addington-raceway');
assert.equal(resolveNewZealandRacecourseId('Ashburton Raceway'),'ashburton-racecourse');

const loveracingIndex=`<html><body><h1>RaceInfo</h1><a href="/RaceInfo/55949/Meeting-Overview.aspx">South Canterbury RC</a><a href="/RaceInfo/55950/Meeting-Overview.aspx">Waikato Thoroughbred Racing</a></body></html>`;
assert.deepEqual(parseLoveracingIndex(loveracingIndex,{sourceUrl:'https://loveracing.nz/RaceInfo.aspx'}),[
  'https://loveracing.nz/RaceInfo/55949/Meeting-Overview.aspx',
  'https://loveracing.nz/RaceInfo/55950/Meeting-Overview.aspx',
]);

const loveracingDetail=`<html><head><title>Race Meeting for SOUTH CANTERBURY RC at PHAR LAP RACEWAY on 23 SEP 2026 | LOVERACING.NZ</title></head><body>
<div>Race 1:</div><div>11:45 am</div><div>Race 2:</div><div>12:18 pm</div><div>Race 3:</div><div>12:50 pm</div>
</body></html>`;
const detail=parseLoveracingMeetingPage(loveracingDetail,{sourceUrl:'https://loveracing.nz/RaceInfo/55949/Meeting-Overview.aspx'});
assert.equal(detail.date,'2026-09-23');
assert.equal(detail.racecourse_id,'phar-lap-raceway');
assert.deepEqual(detail.timetable_rows,[
  {label:'Race 1',post_time_local:'11:45'},
  {label:'Race 2',post_time_local:'12:18'},
  {label:'Race 3',post_time_local:'12:50'},
]);

const hrnzIndex=`<html><body><h1>2027 Racing Dates</h1><a href="2027/dates_september2027.htm">September 2026</a><a href="/datahrs/calendar/raceday/2027/dates_october2027.htm">October 2026</a></body></html>`;
assert.deepEqual(parseHrnzIndex(hrnzIndex,{sourceUrl:'https://infohorse.hrnz.co.nz/datahrs/calendar/raceday/dates_index.htm'}),[
  'https://infohorse.hrnz.co.nz/datahrs/calendar/raceday/2027/dates_september2027.htm',
  'https://infohorse.hrnz.co.nz/datahrs/calendar/raceday/2027/dates_october2027.htm',
]);

const hrnzMonth=`<html><body><h1>September 2026</h1><table><tr><td>23</td><td>+</td><td>Wednesday</td><td><a href="../../../programmes/2026092332pg-01.htm">NZ Metropolitan Trotting Club Inc</a></td></tr><tr><td>24</td><td>*</td><td>Thursday</td><td><a href="../../../programmes/2026092402pg-01.htm">Auckland Trotting Club Inc</a></td></tr></table></body></html>`;
const hrnzRows=parseHrnzMonthPage(hrnzMonth,{sourceUrl:'https://infohorse.hrnz.co.nz/datahrs/calendar/raceday/2027/dates_september2027.htm'});
assert.equal(hrnzRows.length,2);
assert.equal(hrnzRows[0].date,'2026-09-23');
assert.equal(hrnzRows[0].programme_url,'https://infohorse.hrnz.co.nz/datahrs/programmes/2026092332pg-01.htm');

const hrnzProgramme=`<html><body><h1>NZ Metropolitan Trotting Club Inc</h1><div>Wednesday, 23 September</div><h5>Meeting: TWILIGHT TROTS AT ADDINGTON at Addington Raceway</h5><div>Last updated 16/09/2026 at 15:30 pm</div><h5>First Race Starts 4:30 pm</h5></body></html>`;
const harnessDetail=parseHrnzProgrammePage(hrnzProgramme,{date:'2026-09-23',clubLabel:'NZ Metropolitan Trotting Club Inc',sourceUrl:hrnzRows[0].programme_url});
assert.equal(harnessDetail.meeting_label,'TWILIGHT TROTS AT ADDINGTON');
assert.equal(harnessDetail.venue_label,'Addington Raceway');
assert.equal(harnessDetail.racecourse_id,'addington-raceway');
assert.equal(harnessDetail.first_race_time_local,'16:30');

const pageWidth=1190.52;
const hrnzPdfItems=[
  {page:3,page_width:pageWidth,str:'23-Sept',x:474.36,y:763.8},
  {page:3,page_width:pageWidth,str:'24-Sept',x:638.04,y:763.8},
  {page:3,page_width:pageWidth,str:'25-Sept',x:801.72,y:763.8},
  {page:3,page_width:pageWidth,str:'27-Sept',x:1129.08,y:763.8},
  {page:3,page_width:pageWidth,str:'NZ Metro TC(x8) 4:30pm',x:350.64,y:726.72},
  {page:3,page_width:pageWidth,str:'Waikato BOP Harness(x8) 5:00pm',x:514.32,y:733.92},
  {page:3,page_width:pageWidth,str:'Auckland TC(x9) 5:00pm',x:678,y:733.92},
  {page:3,page_width:pageWidth,str:'Gore HRC(x10) 12:30pm',x:1005.36,y:719.52},
  {page:3,page_width:pageWidth,str:'1-Oct',x:648.84,y:650.16},
  {page:3,page_width:pageWidth,str:'Wyndham HRC(x10) 2:00pm',x:514.32,y:605.88},
  {page:3,page_width:pageWidth,str:'11-Oct',x:1134.24,y:535.8},
  {page:3,page_width:pageWidth,str:'Akaroa TC(x10) 1:00pm',x:1005.36,y:498.72},
];
const hrnzPdf=parseHrnzFinalCalendarItems(hrnzPdfItems,{seasonStartYear:2026,sourceUrl:HRNZ_FINAL_CALENDAR_URL});
assert.deepEqual(hrnzPdf.unknown_venues,[]);
assert.deepEqual(
  hrnzPdf.records.map(row=>[row.date,row.racecourse_id,row.first_race_time_local]),
  [
    ['2026-09-23','addington-raceway','16:30'],
    ['2026-09-24','cambridge-raceway','17:00'],
    ['2026-09-25','alexandra-park-racecourse','17:00'],
    ['2026-09-27','gore-raceway','12:30'],
    ['2026-10-01','gore-raceway','14:00'],
    ['2026-10-11','mt-harding-racecourse','13:00'],
  ],
);

// Wyndham HRC operates at multiple sites; only the 15 November 2026 HRNZ
// programme identifies Young Quinn Raceway. The 1 October fixture remains Gore.
const wyndham2026=parseHrnzFinalCalendarItems([
  {page:1,page_width:pageWidth,str:'1-Oct',x:474.36,y:763.8},
  {page:1,page_width:pageWidth,str:'Wyndham HRC(x10) 2:00pm',x:350.64,y:726.72},
  {page:2,page_width:pageWidth,str:'15-Nov',x:474.36,y:763.8},
  {page:2,page_width:pageWidth,str:'Wyndham HRC(x10) 12:00pm',x:350.64,y:726.72},
],{seasonStartYear:2026,sourceUrl:HRNZ_FINAL_CALENDAR_URL});
assert.deepEqual(wyndham2026.unknown_venues,[]);
assert.deepEqual(wyndham2026.records.map(row=>[
  row.date,row.racecourse_id,row.first_race_time_local
]),[
  ['2026-10-01','gore-raceway','14:00'],
  ['2026-11-15','young-quinn-raceway','12:00'],
]);

// HRNZ final calendar explicitly names Orari; the date-specific tentative
// programme corroborates the physical venue (2026-12-20).
const explicitDecember=parseHrnzFinalCalendarItems([
  {page:1,page_width:pageWidth,str:'20-Dec',x:474.36,y:763.8},
  {page:1,page_width:pageWidth,str:'Geraldine TC@Orari(x10) 1:30pm',x:350.64,y:726.72},
  {page:2,page_width:pageWidth,str:'21-Dec',x:474.36,y:763.8},
  {page:2,page_width:pageWidth,str:'Auckland TC@Unknown Venue(x9) 5:00pm',x:350.64,y:726.72},
],{seasonStartYear:2026,sourceUrl:HRNZ_FINAL_CALENDAR_URL});
assert.deepEqual(explicitDecember.records.map(r=>[r.date,r.racecourse_id,r.first_race_time_local]),[['2026-12-20','orari-racecourse','13:30']]);
assert.equal(explicitDecember.unknown_venues.length,1);
assert.equal(explicitDecember.unknown_venues[0].date,'2026-12-21');

const checkedAt='2026-09-23T00:00:00Z';
const fixture=buildNztrFixtureRecord(schedule[0],{checkedAt,programmeUrl:landing.programme_url});
assert.equal(fixture.capability_rank,'C');
assert.equal(fixture.acquisition_completion.disposition,'pending_publication');
assert.deepEqual(validateCalendarAuthorityMetadataV1({acquisition_attempt:fixture.acquisition_attempt,acquisition_completion:fixture.acquisition_completion,evidence_support:fixture.evidence_support}),[]);

const detailed=buildLoveracingDetailedRecord(schedule[0],detail,{checkedAt,programmeUrl:landing.programme_url});
assert.equal(detailed.capability_rank,'A');
assert.equal(detailed.first_race_time_local,'11:45');
assert.equal(detailed.last_race_time_local,'12:50');
assert.equal(detailed.acquisition_completion.disposition,'complete_current_best_available');
assert.deepEqual(validateCalendarAuthorityMetadataV1({acquisition_attempt:detailed.acquisition_attempt,acquisition_completion:detailed.acquisition_completion,evidence_support:detailed.evidence_support}),[]);

const harness=buildHrnzRecord(harnessDetail,{checkedAt,calendarUrl:hrnzRows[0].source_url});
assert.equal(harness.capability_rank,'B');
const recoveredHarness=buildHrnzRecord(hrnzPdf.records[0],{checkedAt,calendarUrl:HRNZ_FINAL_CALENDAR_URL});
assert.equal(recoveredHarness.capability_rank,'B');
assert.equal(recoveredHarness.route_id,'hrnz-final-racing-calendar-pdf');
assert.equal(recoveredHarness.source.extraction_method,'official_hrnz_final_racing_calendar_pdf');
assert.equal(recoveredHarness.acquisition_completion.disposition,'complete_current_best_available');
const kaikouraPdf=parseHrnzFinalCalendarItems([
  {page:1,page_width:pageWidth,str:'1-Nov',x:474.36,y:763.8},
  {page:1,page_width:pageWidth,str:'2-Nov',x:638.04,y:763.8},
  {page:1,page_width:pageWidth,str:'Kaikoura TC(x9) 1:00pm',x:350.64,y:726.72},
  {page:1,page_width:pageWidth,str:'Kaikoura TC(x10) 12:00pm',x:514.32,y:726.72},
],{seasonStartYear:2026,sourceUrl:HRNZ_FINAL_CALENDAR_URL});
assert.deepEqual(kaikouraPdf.unknown_venues,[]);
assert.deepEqual(kaikouraPdf.records.map(row=>[row.date,row.racecourse_id,row.first_race_time_local]),[
  ['2026-11-01','south-bay-racecourse','13:00'],
  ['2026-11-02','south-bay-racecourse','12:00'],
]);
assert.equal(harness.first_race_time_local,'16:30');
assert.equal(harness.acquisition_completion.disposition,'complete_current_best_available');
assert.deepEqual(validateCalendarAuthorityMetadataV1({acquisition_attempt:harness.acquisition_attempt,acquisition_completion:harness.acquisition_completion,evidence_support:harness.evidence_support}),[]);

console.log('NEW_ZEALAND_OFFICIAL_ADAPTER: pass');

const taupoExplicitVenue=parseHrnzFinalCalendarItems([
{str:'4-Jan',page:1,page_width:1190.52,x:100,y:200},
{str:'Waikato BOP Harness@TAUPO(x10) 1:00pm',page:1,page_width:1190.52,x:80,y:160}
],{seasonStartYear:2026,sourceUrl:HRNZ_FINAL_CALENDAR_URL});
assert.equal(taupoExplicitVenue.records.length,1);
assert.equal(taupoExplicitVenue.records[0].racecourse_id,'taupo-racecourse');
assert.equal(taupoExplicitVenue.unknown_venues.length,0);

assert.doesNotThrow(()=>assertHrnzPdfSeason(HRNZ_FINAL_CALENDAR_URL,2026));
assert.throws(()=>assertHrnzPdfSeason(HRNZ_FINAL_CALENDAR_URL,2027),/season not verified/);
assert.deepEqual(selectHrnzWindowMonths([
'https://infohorse.hrnz.co.nz/datahrs/calendar/raceday/2027/dates_december2027.htm',
'https://infohorse.hrnz.co.nz/datahrs/calendar/raceday/2027/dates_january2027.htm',
'https://infohorse.hrnz.co.nz/datahrs/calendar/raceday/2027/dates_november2027.htm'
],{start:'2026-12-07',end:'2027-01-06'}).months.map(x=>x.key),['2026-12','2027-01']);
assert.deepEqual(selectHrnzWindowMonths([],{start:'2026-12-07',end:'2027-01-06'}).missing,['2026-12','2027-01']);


const unresolved={date:'2027-01-04',club_label:'Roxburgh TC'};
const programme={date:'2027-01-04',club_label:'Roxburgh Trotting Club Inc',programme_url:'https://infohorse.hrnz.co.nz/datahrs/programmes/2027010450pg-01.htm'};
assert.equal(selectHrnzProgrammeForUnknown(unresolved,[programme]),programme);
assert.equal(selectHrnzProgrammeForUnknown(unresolved,[{...programme,date:'2027-01-05'}]),null);
assert.equal(selectHrnzProgrammeForUnknown(unresolved,[programme,{...programme,programme_url:'https://infohorse.hrnz.co.nz/datahrs/programmes/2027010451pg-01.htm'}]),null);
const venueFixture='<h1>Roxburgh Trotting Club Inc</h1><p>Monday, 4 January</p><h5>Meeting: Annual Meeting at Roxburgh Raceway</h5><p>Last updated</p><p>First Race Starts 1:00 pm</p>';
assert.equal(parseHrnzSupplementalVenue(venueFixture,{entry:programme,unknown:unresolved,registeredIds:new Set()}).unregistered_venue,'Roxburgh Raceway');
assert.equal(parseHrnzSupplementalVenue(venueFixture.replace('4 January','5 January'),{entry:programme,unknown:unresolved,registeredIds:new Set(['roxburgh-raceway-racecourse'])}),null);


assert.equal(parseHrnzSupplementalVenue(venueFixture,{entry:programme,unknown:unresolved,registeredIds:new Set(['roxburgh-raceway-racecourse'])}).racecourse_id,'roxburgh-raceway-racecourse');
