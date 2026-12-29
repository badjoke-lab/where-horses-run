import assert from 'node:assert/strict';
import {THAILAND_RACECOURSE_ID,buildThailandMeetingRecord,parseRbscRacingCalendarPage,isRbscIncompleteResponse,discoverRbscMonthlyNoticeUrls,parseRbscMonthlyNotice,parseRbscEventIndexNotices} from './timetable/thailand-rbsc-calendar-core.mjs';

const html='<html><body><h2>RACING CALENDAR 2026</h2><p>(Every other Sunday. Moved to Sunday in the event of a religious holiday)</p><p>04 JANUARY - NEW YEAR MEETING (Saturday) 17 JANUARY 1 & 15 FEBRUARY 1, 15 & 29 MARCH 12 APRIL 26 APRIL - MAGIC MILLIONS MEETING 10 MAY & (Saturday) 23 MAY 7 JUNE 5 & 19 JULY 2, 16 & 30 AUGUST 13 & 27 SEPTEMBER (Saturday) 10 & 25 OCTOBER 8 & 22 NOVEMBER 6 DECEMBER - KING’S CUP MEETING 20 DECEMBER - END OF YEAR MEETING</p><h2>ENTRANCE FEE</h2></body></html>';
const rows=parseRbscRacingCalendarPage(html);
assert.equal(rows.length,25);
assert.deepEqual(rows.slice(-5).map(r=>r.date),['2026-10-25','2026-11-08','2026-11-22','2026-12-06','2026-12-20']);
assert.ok(rows.every(r=>r.racecourse_id===THAILAND_RACECOURSE_ID));
// Regression fixture: RBSC's current first-party page now shows a rolling,
// multi-year UPCOMING RACE DAYS section rather than a 25-date annual list.
// The feature-race section is not another fixture source.
const upcomingHtml='<html><body><h1>RACING</h1><h2>UPCOMING RACE DAYS</h2>'+
  '<p>October 2026 - Sunday 25</p><p>November 2026 - Sunday 8 &amp; 22</p>'+
  '<p>December 2026 - Sunday 6 &amp; 20</p><p>January 2027 - Sunday 17 &amp; 31</p>'+
  '<p>February 2027 - Saturday 13 &amp; Sunday 28</p>'+
  '<h2>FEATURE RACES 2027</h2><p>Sunday, 17 January 2027 - King Cup</p>'+
  '<h2>CONTACT</h2><p>First Race: Approximately 12:10 p.m.</p>'+
  '<h2>RACE CARD</h2><p>10 October 2026</p></body></html>';
const upcoming=parseRbscRacingCalendarPage(upcomingHtml);
assert.deepEqual(upcoming.map(row=>row.date),[
  '2026-10-25','2026-11-08','2026-11-22','2026-12-06','2026-12-20',
  '2027-01-17','2027-01-31','2027-02-13','2027-02-28',
]);
assert.ok(upcoming.every(row=>row.racecourse_id===THAILAND_RACECOURSE_ID));
assert.equal(buildThailandMeetingRecord(upcoming[0],{checkedAt:'2026-10-17T00:00:00Z'}).first_race_time_local,null);
assert.throws(()=>parseRbscRacingCalendarPage('<h2>UPCOMING RACE DAYS</h2><p>25 October 2026</p>'),/boundary missing/);
assert.throws(()=>parseRbscRacingCalendarPage('<h2>UPCOMING RACE DAYS</h2><p>no dates</p><h2>FEATURE RACES</h2>'),/month\/year sections missing/);

assert.ok(isRbscIncompleteResponse('<html><body><main>Please try again later.</main></body></html>'));
assert.equal(isRbscIncompleteResponse('<h2>UPCOMING RACE DAYS</h2>'),false);
assert.equal(isRbscIncompleteResponse('<h2>RACING CALENDAR 2026</h2>'),false);
assert.throws(()=>parseRbscRacingCalendarPage('<h2>UPCOMING RACE DAYS</h2>'),/boundary missing/);
assert.equal(isRbscIncompleteResponse(html),false);
assert.equal(isRbscIncompleteResponse(upcomingHtml),false);

const rec=buildThailandMeetingRecord(rows.at(-5),{checkedAt:'2026-10-11T00:00:00Z'});
assert.equal(rec.capability_rank,'C');
assert.equal(rec.first_race_time_local,null);
assert.deepEqual(rec.timetable_rows,[]);
const noticeUrl='https://www.rbsc.org/events/horse-racing-in-december-7/';
const notice='<h1>HORSE RACING IN DECEMBER</h1><p>The upcoming horse racing will be on Sunday 6<sup>th</sup> and Sunday 20<sup>th</sup> December 2026. For more information, please contact the club.</p>';
assert.deepEqual(parseRbscMonthlyNotice(notice,{sourceUrl:noticeUrl}).map(r=>r.date),['2026-12-06','2026-12-20']);
assert.throws(()=>parseRbscMonthlyNotice(notice.replace('2026','2025'),{sourceUrl:noticeUrl}),/weekday mismatch/);
assert.throws(()=>parseRbscMonthlyNotice(notice.replace('December 2026','December'),{sourceUrl:noticeUrl}),/year missing/);
assert.deepEqual(discoverRbscMonthlyNoticeUrls('<a href="/events/horse-racing-in-december-7/?from=1">December</a><a href="https://other.example/events/horse-racing-in-december-7/">other</a>',{months:['december']}),[noticeUrl]);
console.log('THAILAND_RBSC_ADAPTER: pass');

const indexOpts={monthKeys:['2026-12','2027-01']};
const indexNotice='<p>The upcoming horse racing will be on Sunday 6<sup>th</sup> and Sunday, 20<sup>th</sup> December 2026.</p>';
const stale='<p>The upcoming horse racing will be on Sunday 7th and Sunday 21st December 2025.</p>';
let indexGroups=parseRbscEventIndexNotices(indexNotice+indexNotice+stale,indexOpts);
assert.deepEqual(indexGroups.get('2026-12').rows.map(r=>r.date),['2026-12-06','2026-12-20']);
assert.equal(indexGroups.size,1);
assert.ok(indexGroups.get('2026-12').rows.every(r=>r.source_url==='https://www.rbsc.org/events/'&&r.extraction_method==='official_rbsc_event_index_notice'));
assert.equal(parseRbscEventIndexNotices(indexNotice+indexNotice.replace('20','27'),indexOpts).get('2026-12').conflict,true);
assert.equal(parseRbscEventIndexNotices(indexNotice.replace('Sunday,','Monday,'),indexOpts).get('2026-12').conflict,true);
assert.equal(parseRbscEventIndexNotices('<p>Access denied</p>',indexOpts).size,0);
assert.throws(()=>parseRbscEventIndexNotices(indexNotice,{...indexOpts,sourceUrl:'https://example.com/events/'}),/Unexpected/);
console.log('RBSC_EVENT_INDEX_NOTICES: pass');
