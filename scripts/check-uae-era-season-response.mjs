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
console.log('ERA season response fixtures: 8 passed');
