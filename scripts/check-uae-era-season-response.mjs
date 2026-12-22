import assert from 'node:assert/strict';
import { discoverUaeEraCurrentSeasonFixtures } from './timetable/uae-era-current-season-discovery.mjs';

const official = 'https://emiratesracing.com/season-calendar/current-season';
const stub = (html, status = 200, url = official) => ({
  url, status, ok: status === 200, text: async () => html,
});
async function request(response) {
  let attempts = 0;
  try {
    return await discoverUaeEraCurrentSeasonFixtures({
      startDate: '2028-01-10', days: 5,
      fetchImpl: async url => { attempts++; assert.equal(url, official); return response; },
    });
  } finally {
    assert.equal(attempts, 1);
  }
}

const found = await request(stub('<p>MEY 12-01-2028</p><p>MEY 12-01-2028</p>'));
assert.deepEqual(found.fixtures.map(x => [x.date, x.racecourse_id, x.capability_rank]), [
  ['2028-01-12', 'meydan-racecourse', 'C'],
]);
assert.deepEqual((await request(stub('<p>SHJ 18-01-2028</p>'))).fixtures, []);
for (const html of ['', '<html><p>Temporarily unavailable</p></html>', '<script>MEY 18-01-2028</script>', '<p>MEY 31-02-2028</p>']) {
  await assert.rejects(request(stub(html)), /no recognised dated season rows/);
}
await assert.rejects(request(stub('', 403)), /request failed: 403/);
await assert.rejects(request(stub('', 200, 'https://example.invalid/')), /left the official hostname/);
// An invalid date can sort within a cross-month window. Never emit it.
const february = async html => discoverUaeEraCurrentSeasonFixtures({
  startDate: '2028-02-27', days: 5, fetchImpl: async () => stub(html),
});
await assert.rejects(february('<p>MEY 30-02-2028</p>'), /no recognised dated season rows/);
assert.deepEqual((await february('<p>MEY 30-02-2028</p><p>MEY 29-02-2028</p>')).fixtures.map(r=>r.date), ['2028-02-29']);
const noLeap = await discoverUaeEraCurrentSeasonFixtures({startDate:'2027-02-27',days:5,fetchImpl:async()=>stub('<p>MEY 29-02-2027</p><p>MEY 01-03-2027</p>')});
assert.deepEqual(noLeap.fixtures.map(r=>r.date),['2027-03-01']);
await assert.rejects(discoverUaeEraCurrentSeasonFixtures({startDate:'2028-02-30',days:5,fetchImpl:async()=>{throw Error('must not fetch invalid input')}}), /valid YYYY-MM-DD/);
// Positive fixtures for every existing physical venue must survive the fail-closed guard.
const fiveVenues = await request(stub('<p>ABU 12-01-2028</p><p>AEC 12-01-2028</p><p>JEB 12-01-2028</p><p>MEY 12-01-2028</p><p>SHJ 12-01-2028</p>'));
assert.deepEqual(fiveVenues.fixtures.map(r=>r.racecourse_id).sort(), [
  'abu-dhabi-turf-club', 'al-ain-racecourse', 'jebel-ali-racecourse', 'meydan-racecourse', 'sharjah-racecourse',
]);
// Invalid in-window text cannot turn a real, out-of-window calendar into a fictional meeting.
assert.deepEqual((await february('<p>MEY 30-02-2028</p><p>SHJ 15-03-2028</p>')).fixtures, []);
console.log('ERA season response fixtures: 14 passed');
