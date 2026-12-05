import assert from 'node:assert/strict';
import {
  discoverIwatekeibaOfficial30d,
  iwatekeibaMonthUrl,
  parseIwatekeibaCalendarMonth,
  parseIwateAnnualWinterGap,
  isIwateSalesOnlyMonth,
} from './timetable/iwatekeiba-official-30d-discovery.mjs';

assert.equal(iwatekeibaMonthUrl('2026-09-06'), 'https://www.iwatekeiba.or.jp/calendar/2026_09');
assert.equal(iwatekeibaMonthUrl('2026-10-01'), 'https://www.iwatekeiba.or.jp/calendar/2026_10');

const fixture = `
<table>
<tr><td><div>9月5日（土）場外発売</div></td></tr>
<tr><td rowspan="6"><img src="/dir/wp-content/uploads/2018/03/18_c_miz.png"></td><td><div>9月6日（日）</div></td></tr>
<tr><td>発売情報</td></tr>
<tr><td><div>9月7日（月）</div></td></tr>
<tr><td>発売情報</td></tr>
<tr><td><div>9月8日（火）</div></td></tr>
<tr><td>発売情報</td></tr>
<tr><td rowspan="4"><img src="/dir/wp-content/uploads/2018/03/18_c_mori.png"></td><td><div>9月13日（日）</div></td></tr>
<tr><td>発売情報</td></tr>
<tr><td><div>9月14日（月）</div></td></tr>
<tr><td>発売情報</td></tr>
</table>`;
const parsed = parseIwatekeibaCalendarMonth(fixture, {
  year: 2026,
  month: 9,
  allowedDates: ['2026-09-05', '2026-09-06', '2026-09-07', '2026-09-08', '2026-09-13', '2026-09-14'],
  sourceUrl: 'https://www.iwatekeiba.or.jp/calendar/2026_09',
});
assert.equal(parsed.structural_valid, true);
assert.equal(parsed.recognized_block_count, 2);
assert.equal(parsed.invalid_block_count, 0);
assert.deepEqual(parsed.meetings.map((row) => row.meeting_id), [
  'nar-mizusawa-racecourse-2026-09-06',
  'nar-mizusawa-racecourse-2026-09-07',
  'nar-mizusawa-racecourse-2026-09-08',
  'nar-morioka-racecourse-2026-09-13',
  'nar-morioka-racecourse-2026-09-14',
]);
assert.deepEqual(parsed.meetings.map((row) => row.venue_code), ['11', '11', '11', '10', '10']);
assert.ok(!parsed.meetings.some((row) => row.date === '2026-09-05'));

const invalid = parseIwatekeibaCalendarMonth('<table><tr><td>9月6日</td></tr></table>', {
  year: 2026,
  month: 9,
  allowedDates: ['2026-09-06'],
  sourceUrl: 'https://www.iwatekeiba.or.jp/calendar/2026_09',
});
assert.equal(invalid.structural_valid, false);
assert.deepEqual(invalid.meetings, []);

const fetchImpl = async (url) => ({
  ok: true,
  status: 200,
  url,
  headers: { get: () => 'text/html; charset=UTF-8' },
  arrayBuffer: async () => new TextEncoder().encode(fixture).buffer,
});
const discovered = await discoverIwatekeibaOfficial30d({
  dates: ['2026-09-06', '2026-09-07', '2026-09-08'],
  fetchImpl,
});
assert.equal(discovered.completeness.completeness, 'complete');
assert.equal(discovered.completeness.failure_count, 0);
assert.equal(discovered.completeness.parsed_meeting_count, 3);
assert.deepEqual(discovered.meetings.map((row) => row.meeting_id), [
  'nar-mizusawa-racecourse-2026-09-06',
  'nar-mizusawa-racecourse-2026-09-07',
  'nar-mizusawa-racecourse-2026-09-08',
]);
console.log('IWATEKEIBA_OFFICIAL_30D: pass');

const annual = '<h1>2026シーズンの岩手競馬開催日程</h1><p>(1) 通常開催 21開催 124日</p><p>2026（令和8）年4月5日(日)～2026（令和8）年12月31日(木)、2027（令和9）年3月7日（日）～16日（火）</p><p>(2) 特別開催 1開催 6日</p><p>2027（令和9）年3月21日(日)～23日(火)、3月28日(日)～30日(火)</p><h2>■開催日程</h2>';
const sales = '<h1>岩手競馬／発売カレンダー 2027年1月</h1><table>' + Array.from({length:31},(_,i)=>'<tr><td>1月'+(i+1)+'日（金）</td></tr>').join('')+'</table>';
assert.deepEqual(parseIwateAnnualWinterGap(annual,2026), {after:'2026-12-31',before:'2027-03-07'});
assert.equal(parseIwateAnnualWinterGap(annual,2027),null);
assert.equal(isIwateSalesOnlyMonth(sales,2027,1),true);
assert.equal(isIwateSalesOnlyMonth(sales.replace('1月31日（金）',''),2027,1),false);
const testFetch = (notice) => async url => new Response(url.includes('/news/')?notice:sales,{status:200});
const winter = await discoverIwatekeibaOfficial30d({dates:['2027-01-01','2027-01-04'],fetchImpl:testFetch(annual)});
assert.equal(winter.completeness.completeness,'complete');
assert.equal(winter.meetings.length,0);
assert.equal(winter.completeness.page_results[0].evidence,'sales_only_month_and_explicit_annual_gap');
const unverified = await discoverIwatekeibaOfficial30d({dates:['2027-01-01'],fetchImpl:testFetch('<h1>Unknown</h1>')});
assert.equal(unverified.completeness.completeness,'failed');
