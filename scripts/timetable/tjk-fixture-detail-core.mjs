import { ENTRY_URL, discoverFromIndexHtml, detectRaceSchedule } from './tjk-current-future-candidates.mjs';
import { deriveBestAvailableRank } from './best-available-rank.mjs';
import { recordDetailAcquisitionAttempt } from './detail-acquisition-attempt.mjs';

export function fixtureProgrammeIndexUrl(fixture) {
  if (fixture.provenance?.discovery_method !== 'official_static_annual_calendar_pdf') return fixture.source_url;
  const url = new URL(ENTRY_URL);
  url.searchParams.set('QueryParameter_Tarih', fixture.date.split('-').reverse().join('/'));
  url.searchParams.set('SehirAdi', fixture.racecourse);
  url.searchParams.set('SehirId', fixture.racecourse_source_id);
  return url.href;
}

export async function enrichTjkFixture(fixture, { startDate, fetchHtml, now = () => new Date() }) {
  const indexUrl = fixtureProgrammeIndexUrl(fixture);
  const finish = (record) => recordDetailAcquisitionAttempt(record, { checkedAt: now().toISOString(), sourceId: 'tjk-daily-programme' });
  const failed = (error_code, status = 'source_error', conflicts = []) => finish({
    ...fixture, detail_observation: { status, error_code, race_count: 0, conflicts },
  });
  try {
    const indexHtml = await fetchHtml(indexUrl);
    const discovered = discoverFromIndexHtml(indexHtml, indexUrl, startDate);
    const detail = discovered.candidates.find(candidate => candidate.date === fixture.date && candidate.racecourse_source_id === fixture.racecourse_source_id);
    // An empty or unexpected page is not evidence of unpublished detail.
    if (!detail) return failed('tjk_programme_link_not_verified');
    const detected = detectRaceSchedule(await fetchHtml(detail.source_url));
    if (detected.conflicts.length || !detected.contiguous) return failed('tjk_programme_parse_failed', 'conflict', detected.conflicts);
    if (!detected.schedule.length) return failed('tjk_programme_no_verified_race_times');
    const firstRaceTime = detected.schedule[0].post_time_local;
    const lastRaceTime = detected.schedule.at(-1).post_time_local;
    return finish({
      ...fixture,
      source_id: 'tjk-daily-programme',
      source_url: detail.source_url,
      capability_rank: deriveBestAvailableRank({ first_race_time_local: firstRaceTime, last_race_time_local: lastRaceTime, timetable_rows: detected.schedule }),
      first_race_time_local: firstRaceTime,
      last_race_time_local: lastRaceTime,
      timetable_rows: detected.schedule,
      provenance: { ...fixture.provenance, detail_discovered_from: indexUrl, detail_discovered_href: detail.provenance.discovered_href, detail_discovery_method: 'official_page_discovered_venue_detail' },
      detail_observation: { status: 'available', evaluated_capability_rank: 'A+', race_count: detected.schedule.length, conflicts: [] },
    });
  } catch (error) {
    return failed(error?.name === 'TimeoutError' ? 'tjk_detail_timeout' : 'tjk_detail_fetch_failed');
  }
}

// Positive observations remain eligible for application even when other
// requested dates failed. Never represent a failed fallback day as complete.
export function classifyTjkFixtureCoverage(annual, acquisitionFailure) {
  const failedDates = [...new Set((annual.pages ?? []).filter(p => p.status === 'fallback_page_failed').map(p => p.date).filter(Boolean))].sort();
  const hasFailure = Boolean(acquisitionFailure) || failedDates.length > 0 || (annual.pages ?? []).some(p => p.status === 'fallback_page_failed');
  return { claim: hasFailure ? (annual.fixtures.length ? 'source_visible_partial' : 'acquisition_failed_preserve_verified_state') : 'official_fixture_window', failed_dates: failedDates, observed_fixtures: annual.fixtures.length };
}
