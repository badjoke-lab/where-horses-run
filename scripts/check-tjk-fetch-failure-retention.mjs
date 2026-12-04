import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { discoverAnnualFixtures } from './timetable/tjk-annual-fixture-discovery.mjs';
import {
  TJK_STATIC_CALENDAR_URL,
  identifyTjkMonth,
  identifyTjkVenueCode,
  parseTjkStaticCalendarItems,
} from './timetable/tjk-static-calendar-core.mjs';

const source = fs.readFileSync('scripts/timetable/run-tjk-current-best-available.mjs', 'utf8');
assert.match(source, /try \{\s*annual = await retry\(\(\) => discoverAnnualFixtures/, 'annual discovery must be guarded and retried');
assert.match(source, /attempts: 3/, 'annual discovery must retry transient failures');
assert.match(source, /\['10', \{ racecourse_id: 'antalya-racecourse'/, 'all official domestic TJK venue ids must be mapped, including Antalya');
assert.match(source, /status: 'network_error'/, 'annual fetch failure must use acquisition metadata network_error');
assert.match(source, /fixtures: \[\]/, 'failed discovery must emit no replacement observations');
assert.match(source, /error_code: error\?\.name === 'TimeoutError' \? 'timeout' : 'fetch_error'/, 'timeout must be explicit');
assert.doesNotMatch(source, /process\.exit\(1\)/, 'TJK source failure must not terminate the unified refresh');
const fallbackCalls = [];
const fallbackFetch = async (url) => {
  fallbackCalls.push(url);
  if (url.includes('/Query/Data/YillikYarisProgramiCoklu')) {
    const error = new Error('simulated broad annual timeout');
    error.name = 'TimeoutError';
    throw error;
  }
  if (url === TJK_STATIC_CALENDAR_URL) {
    const error = new Error('simulated static calendar failure');
    error.name = 'TimeoutError';
    throw error;
  }
  const parsed = new URL(url);
  const date = parsed.searchParams.get('QueryParameter_Tarih_Start');
  const [day, month, year] = date.split('/');
  const href = `/TR/YarisSever/Info/Page/GunlukYarisProgrami?QueryParameter_Tarih=${encodeURIComponent(date)}&SehirAdi=Ankara&SehirId=5`;
  return {
    ok: true,
    status: 200,
    text: async () => `<a href="${href}">Ankara</a>`,
  };
};
const fallback = await discoverAnnualFixtures({
  startDate: '2026-09-26',
  endDateExclusive: '2026-09-28',
  fetchImpl: fallbackFetch,
});
assert.equal(fallback.fixtures.length, 2, 'daily annual page fallback must preserve the requested date window');
assert.equal(fallback.schedule_source_id, 'tjk-annual-programme-page-fallback', 'fallback source id must be explicit');
assert.equal(fallback.pages[0]?.status, 'fetch_failed', 'primary annual Data failure must be recorded before fallback');
assert.equal(fallback.pages.filter((page) => page.status === 'fallback_page_ok').length, 2, 'fallback must fetch one bounded annual page per day');
assert.equal(fallback.fixtures[0].date, '2026-09-26');
assert.equal(fallback.fixtures[1].date, '2026-09-27');
assert.equal(fallbackCalls[1], TJK_STATIC_CALENDAR_URL, 'static official annual calendar must be attempted before daily Page fallback');
assert.match(fallbackCalls[2], /\/Query\/Page\/YillikYarisProgramiCoklu/, 'daily fallback must remain available after static calendar failure');

const partialFallback = await discoverAnnualFixtures({
  startDate: '2026-09-26',
  endDateExclusive: '2026-09-28',
  fetchImpl: async (url) => {
    if (url.includes('/Query/Data/YillikYarisProgramiCoklu')) {
      const error = new Error('simulated broad annual timeout');
      error.name = 'TimeoutError';
      throw error;
    }
    if (url === TJK_STATIC_CALENDAR_URL) {
      const error = new Error('simulated static calendar failure');
      error.name = 'TimeoutError';
      throw error;
    }
    const parsed = new URL(url);
    const date = parsed.searchParams.get('QueryParameter_Tarih_Start');
    if (date === '26/09/2026') {
      const error = new Error('simulated daily fallback timeout');
      error.name = 'TimeoutError';
      throw error;
    }
    const href = `/TR/YarisSever/Info/Page/GunlukYarisProgrami?QueryParameter_Tarih=${encodeURIComponent(date)}&SehirAdi=Ankara&SehirId=5`;
    return { ok: true, status: 200, text: async () => `<a href="${href}">Ankara</a>` };
  },
});
assert.equal(partialFallback.fixtures.length, 1, 'one failed fallback day must not discard other recovered dates');
assert.equal(partialFallback.fixtures[0].date, '2026-09-27');
assert.equal(partialFallback.pages.filter((page) => page.status === 'fallback_page_failed').length, 1);
assert.equal(partialFallback.pages.filter((page) => page.status === 'fallback_page_ok').length, 1);

let activeFallbacks = 0;
let maxActiveFallbacks = 0;
const concurrentFallback = await discoverAnnualFixtures({
  startDate: '2026-09-26',
  endDateExclusive: '2026-10-04',
  fetchImpl: async (url) => {
    if (url.includes('/Query/Data/YillikYarisProgramiCoklu')) {
      const error = new Error('simulated broad annual timeout');
      error.name = 'TimeoutError';
      throw error;
    }
    if (url === TJK_STATIC_CALENDAR_URL) {
      const error = new Error('simulated static calendar failure');
      error.name = 'TimeoutError';
      throw error;
    }
    activeFallbacks += 1;
    maxActiveFallbacks = Math.max(maxActiveFallbacks, activeFallbacks);
    await new Promise((resolve) => setTimeout(resolve, 15));
    activeFallbacks -= 1;
    const parsed = new URL(url);
    const date = parsed.searchParams.get('QueryParameter_Tarih_Start');
    const href = `/TR/YarisSever/Info/Page/GunlukYarisProgrami?QueryParameter_Tarih=${encodeURIComponent(date)}&SehirAdi=Ankara&SehirId=5`;
    return { ok: true, status: 200, text: async () => `<a href="${href}">Ankara</a>` };
  },
});
assert.equal(concurrentFallback.fixtures.length, 8);
assert.equal(maxActiveFallbacks, 4, 'TJK daily fallback must use bounded concurrency instead of 30 serial timeout windows');
assert.ok(maxActiveFallbacks <= 4, 'TJK fallback concurrency must remain bounded');

if (process.env.GITHUB_ACTIONS === 'true') {
  const url=TJK_STATIC_CALENDAR_URL;
  const response=await fetch(url,{signal:AbortSignal.timeout(12_000),headers:{'user-agent':'WhereHorsesRun-source-verification/1.0'}});
  assert.equal(response.ok,true,`TJK static calendar must be reachable: HTTP ${response.status}`);
  const bytes=new Uint8Array(await response.arrayBuffer());
  assert.equal(String.fromCharCode(...bytes.slice(0,4)),'%PDF');
  const pdf=await getDocument({data:bytes,disableWorker:true}).promise;
  assert.equal(pdf.numPages,1);
  const page=await pdf.getPage(1);
  const text=await page.getTextContent();
  const parsed=parseTjkStaticCalendarItems(text.items);
  const current=parsed.fixtures.filter((row)=>row.date>='2026-09-27'&&row.date<'2026-10-27');
  console.log('TJK_STATIC_CALENDAR_PARSE:',JSON.stringify({
    url,
    annual_fixtures:parsed.fixtures.length,
    unmatched_codes:parsed.unmatched_codes.length,
    code_points:parsed.code_points,
    day_points:parsed.day_points,
    month_count:parsed.month_count,
    current_count:current.length,
    current_sample:current.slice(0,40).map((row)=>({date:row.date,venue:row.racecourse,source_id:row.racecourse_source_id})),
    unmatched_sample:parsed.unmatched_codes.slice(0,30),
  }));
  assert.equal(parsed.month_count,12);
  assert.ok(parsed.fixtures.length>=700,'static calendar coordinate parser must recover nearly the whole official annual programme before it can be promoted to production fallback');
  assert.equal(parsed.unmatched_codes.length,0,'every TJK calendar venue code must bind to a date cell');
  assert.ok(current.length>0,'static official calendar must recover current-window TJK fixtures');
}

console.log('TJK_FETCH_FAILURE_RETENTION: pass');

const { fixtureProgrammeIndexUrl, enrichTjkFixture } = await import('./timetable/tjk-fixture-detail-core.mjs');
const fixture = { date: '2026-12-03', racecourse: 'Ankara', racecourse_source_id: '5', source_url: TJK_STATIC_CALENDAR_URL, capability_rank: 'C', provenance: { discovery_method: 'official_static_annual_calendar_pdf' } };
const indexUrl = fixtureProgrammeIndexUrl(fixture);
assert.equal(new URL(indexUrl).searchParams.get('QueryParameter_Tarih'), '03/12/2026');
assert.equal(new URL(indexUrl).searchParams.get('SehirId'), '5');
const detailCalls = [];
const enriched = await enrichTjkFixture(fixture, { startDate: fixture.date, fetchHtml: async url => { detailCalls.push(url); return '<h2>Ankara 03.12.2026 Yarış Programı</h2><p>1. Koşu: 14:00</p><p>2. Koşu: 14:30</p>'; } });
assert.deepEqual(detailCalls,[indexUrl],'Current programme body must be parsed directly');
const wrongVenue=await enrichTjkFixture(fixture,{startDate:fixture.date,fetchHtml:async()=>'<h2>Antalya 03.12.2026 Yarış Programı</h2><p>1. Koşu: 14:00</p>'});
assert.equal(wrongVenue.acquisition_attempt.status,'source_error');
const wrongDate=await enrichTjkFixture(fixture,{startDate:fixture.date,fetchHtml:async()=>'<h2>Ankara 04.12.2026 Yarış Programı</h2><p>1. Koşu: 14:00</p>'});
assert.equal(wrongDate.acquisition_attempt.status,'source_error');
const oldCalls=[];
const oldLink=await enrichTjkFixture(fixture,{startDate:fixture.date,fetchHtml:async url=>{oldCalls.push(url);return '<a href="/TR/YarisSever/Info/Sehir/GunlukYarisProgrami?QueryParameter_Tarih=03%2F12%2F2026&SehirAdi=Ankara&SehirId=5">Ankara</a>';}});
assert.equal(oldLink.acquisition_attempt.status,'source_error');
assert.equal(oldCalls.length,1,'Superseded route must not be fetched');
assert.equal(enriched.acquisition_attempt.status, 'success');
assert.equal(enriched.first_race_time_local, '14:00');
assert.equal(enriched.last_race_time_local, '14:30');
assert.equal(enriched.provenance.discovered_from, fixture.provenance.discovered_from);
const empty = await enrichTjkFixture(fixture, { startDate: fixture.date, fetchHtml: async () => '<html>unexpected response</html>' });
assert.equal(empty.acquisition_attempt.status, 'source_error');
assert.equal(empty.source_url, TJK_STATIC_CALENDAR_URL);
assert.equal(empty.capability_rank, 'C');
const nextYearCalls = [];
const nextYear = await discoverAnnualFixtures({ startDate: '2027-01-01', endDateExclusive: '2027-01-02', fetchImpl: async url => { nextYearCalls.push(url); if (url.includes('/Query/Data/')) throw new Error('annual unavailable'); const href = '/TR/YarisSever/Info/Page/GunlukYarisProgrami?QueryParameter_Tarih=01%2F01%2F2027&SehirAdi=Ankara&SehirId=5'; return { ok: true, status: 200, text: async () => '<a href="' + href + '">Ankara</a>' }; } });
assert.equal(nextYear.fixtures.length, 1);
assert.equal(nextYear.fixtures[0].date, '2027-01-01');
assert.ok(!nextYearCalls.includes(TJK_STATIC_CALENDAR_URL), '2026 PDF must not be fetched for a 2027-only window');

const { classifyTjkFixtureCoverage } = await import('./timetable/tjk-fixture-detail-core.mjs');
assert.deepEqual(classifyTjkFixtureCoverage(partialFallback,null),{claim:'source_visible_partial',failed_dates:['2026-09-26'],observed_fixtures:1});
assert.equal(classifyTjkFixtureCoverage(fallback,null).claim,'official_fixture_window');
assert.equal(classifyTjkFixtureCoverage({fixtures:[],pages:[]},{status:'network_error'}).claim,'acquisition_failed_preserve_verified_state');
assert.match(source,/fallback_partial_window/);
assert.match(source,/if \(!acquisitionFailure && fallbackPageFailures.length > 0\)/);

const { dailyPdfUrl, parseDailyPdfPages, makeDailyPdfPreview } = await import('./timetable/tjk-daily-programme-pdf.mjs');
const pdfFixture={date:'2026-12-01',racecourse:'Antalya',racecourse_source_id:'10',capability_rank:'C'};
assert.equal(dailyPdfUrl(pdfFixture),'https://medya-cdn.tjk.org/raporftp/TJKPDF/2026/2026-12-01/PDF/GunlukYarisProgrami/01.12.2026-Antalya-GunlukYarisProgrami-TR.pdf');
assert.equal(dailyPdfUrl({...pdfFixture,racecourse:'Adana'}),null);
const pdfSample='Antalya 1 Aralık 2026 Yarış Programı 1. Koşu — 18.30 2. Koşu - 19.00';
assert.equal(parseDailyPdfPages([pdfSample],pdfFixture).length,2);
assert.throws(()=>parseDailyPdfPages([pdfSample.replace('Antalya','Adana')],pdfFixture),/identity/);
assert.throws(()=>parseDailyPdfPages([pdfSample.replace('2. Koşu','3. Koşu')],pdfFixture),/continuous/);
assert.throws(()=>parseDailyPdfPages([pdfSample+' 3. Koşu - unknown'],pdfFixture),/Incomplete/);
let blockedCalls=0;
const blockedPreview=makeDailyPdfPreview({fetchImpl:async()=>{blockedCalls++;return {ok:false,status:403}}});
assert.equal(await blockedPreview(pdfFixture),null);
assert.equal(await blockedPreview(pdfFixture),null);
assert.equal(blockedCalls,1,'Access denial must stop further requests');
if(process.env.GITHUB_ACTIONS==='true'){
  const preview=makeDailyPdfPreview();
  const result=await preview(pdfFixture);
  console.log('TJK_DAILY_PDF_ACTUAL: '+JSON.stringify({date:pdfFixture.date,venue:'Antalya',status:result?'available':'unverified',race_count:result?.timetable_rows?.length??0,first:result?.first_race_time_local??null,last:result?.last_race_time_local??null}));
  assert.ok(result,'Daily PDF must be actually parsed before production activation');
  assert.equal(result.capability_rank,'A');
}

assert.equal(parseDailyPdfPages(['01.12.2026 Antalya Yarış Programı 1. Koşu – Saat: 18.30 2. Koşu – Saat: 19.00'],pdfFixture).length,2);
assert.throws(()=>parseDailyPdfPages(['02.12.2026 Antalya Yarış Programı 1. Koşu – Saat: 18.30 2. Koşu – Saat: 19.00'],pdfFixture),/identity/);

const {makeTjkDetailOutageBudget}=await import('./timetable/tjk-fixture-detail-core.mjs');
const timeoutRecord=await enrichTjkFixture(fixture,{startDate:fixture.date,fetchHtml:async()=>{const e=new Error('timeout');e.name='TimeoutError';throw e;}});
const budget=makeTjkDetailOutageBudget();
budget.observe(timeoutRecord);budget.observe(timeoutRecord);assert.equal(budget.stopReason,null);
budget.observe(enriched);budget.observe(timeoutRecord);budget.observe(timeoutRecord);assert.equal(budget.stopReason,null);
budget.observe(timeoutRecord);assert.equal(budget.stopReason,'consecutive_timeouts');
const deferred=budget.deferred(fixture);assert.equal(deferred.date,fixture.date);assert.equal(deferred.capability_rank,'C');assert.equal(deferred.acquisition_attempt,undefined);assert.equal(deferred.detail_observation.status,'source_error');
const denied=await enrichTjkFixture(fixture,{startDate:fixture.date,fetchHtml:async()=>{const e=new Error('HTTP 403');e.httpStatus=403;throw e;}});
const deniedBudget=makeTjkDetailOutageBudget();deniedBudget.observe(denied);assert.equal(deniedBudget.stopReason,'access_denied');
assert.equal(makeTjkDetailOutageBudget().stopReason,null,'next run retries normally');
assert.match(source,/detailBudget\.stopReason/);assert.match(source,/detail_fixtures_deferred: detailDeferred/);
console.log('TJK_DETAIL_OUTAGE_BUDGET: pass');
