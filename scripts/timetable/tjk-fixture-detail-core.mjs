import { ENTRY_URL, extractAnchors, isProgrammeIndexUrl, parseTjkDate, detectRaceSchedule } from './tjk-current-future-candidates.mjs';
import { normalizeTjkCalendarToken } from './tjk-static-calendar-core.mjs';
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

// Current official route was revalidated in docs/timetable-source-tests/03-turkey/
// revalidation-2026-08-11.json. Never follow superseded Info/Sehir links.
function exactProgrammeUrl(value,fixture,base=ENTRY_URL) {
  try{
    const u=new URL(value,base);
    return isProgrammeIndexUrl(u)&&parseTjkDate(u.searchParams.get('QueryParameter_Tarih'))===fixture.date&&u.searchParams.get('SehirId')===String(fixture.racecourse_source_id)&&normalizeTjkCalendarToken(u.searchParams.get('SehirAdi'))===normalizeTjkCalendarToken(fixture.racecourse)?u.href:null;
  }catch{return null;}
}
export function verifiedProgrammeHeading(html,fixture){
  const [y,m,d]=fixture.date.split('-');
  const months=['OCAK','SUBAT','MART','NISAN','MAYIS','HAZIRAN','TEMMUZ','AGUSTOS','EYLUL','EKIM','KASIM','ARALIK'];
  const datePattern=new RegExp('\\b(?:0?'+Number(d)+'[./-]0?'+Number(m)+'[./-]'+y+'|0?'+Number(d)+'\\s+'+months[Number(m)-1]+'\\s+'+y+'|'+y+'-'+m+'-'+d+')\\b');
  const city=normalizeTjkCalendarToken(fixture.racecourse);
  // Require an explicit heading binding both date and venue, not navigation,
  // generic HTML title, URL parameters, or a coincidentally matching race.
  return [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].some(m=>{
    const heading=normalizeTjkCalendarToken(m[2].replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ')).replace(/\s+/g,' ');
    return heading.split(/[^A-Z]+/).includes(city)&&datePattern.test(heading);
  });
}
export async function enrichTjkFixture(fixture, { startDate, fetchHtml, now = () => new Date() }) {
  const indexUrl = fixtureProgrammeIndexUrl(fixture);
  const finish = (record) => recordDetailAcquisitionAttempt(record, { checkedAt: now().toISOString(), sourceId: 'tjk-daily-programme' });
  const failed = (error_code, status = 'source_error', conflicts = []) => finish({
    ...fixture, detail_observation: { status, error_code, race_count: 0, conflicts },
  });
  try {
    const requested = exactProgrammeUrl(indexUrl,fixture);
    if (!requested) return failed('tjk_programme_link_not_verified');
    let detailUrl=requested, detailHref=null, body=await fetchHtml(requested);
    if(!verifiedProgrammeHeading(body,fixture)){
      const link=extractAnchors(body).map(a=>({href:a.href,url:exactProgrammeUrl(a.href,fixture,requested)})).find(a=>a.url&&a.url!==requested);
      if(!link)return failed('tjk_programme_identity_not_verified');
      detailUrl=link.url;detailHref=link.href;body=await fetchHtml(detailUrl);
      if(!verifiedProgrammeHeading(body,fixture))return failed('tjk_programme_identity_not_verified');
    }
    const detected = detectRaceSchedule(body);
    if (detected.conflicts.length || !detected.contiguous) return failed('tjk_programme_parse_failed', 'conflict', detected.conflicts);
    if (!detected.schedule.length) return failed('tjk_programme_no_verified_race_times');
    const firstRaceTime = detected.schedule[0].post_time_local;
    const lastRaceTime = detected.schedule.at(-1).post_time_local;
    return finish({
      ...fixture,
      source_id: 'tjk-daily-programme',
      source_url: detailUrl,
      capability_rank: deriveBestAvailableRank({ first_race_time_local: firstRaceTime, last_race_time_local: lastRaceTime, timetable_rows: detected.schedule }),
      first_race_time_local: firstRaceTime,
      last_race_time_local: lastRaceTime,
      timetable_rows: detected.schedule,
      provenance: { ...fixture.provenance, detail_discovered_from: indexUrl, detail_discovered_href: detailHref, detail_discovery_method: 'official_current_programme_verified_heading' },
      detail_observation: { status: 'available', evaluated_capability_rank: 'A+', race_count: detected.schedule.length, conflicts: [] },
    });
  } catch (error) {
    return failed(error?.name === 'TimeoutError' ? 'tjk_detail_timeout' : [401,403,429].includes(error?.httpStatus) ? 'tjk_detail_access_denied' : 'tjk_detail_fetch_failed');
  }
}

// Positive observations remain eligible for application even when other
// requested dates failed. Never represent a failed fallback day as complete.
export function classifyTjkFixtureCoverage(annual, acquisitionFailure) {
  const failedDates = [...new Set((annual.pages ?? []).filter(p => p.status === 'fallback_page_failed').map(p => p.date).filter(Boolean))].sort();
  const hasFailure = Boolean(acquisitionFailure) || failedDates.length > 0 || (annual.pages ?? []).some(p => p.status === 'fallback_page_failed');
  return { claim: hasFailure ? (annual.fixtures.length ? 'source_visible_partial' : 'acquisition_failed_preserve_verified_state') : 'official_fixture_window', failed_dates: failedDates, observed_fixtures: annual.fixtures.length };
}

// A per-run outage budget prevents a known failed host being contacted for
// every future fixture. Deferred rows retain independently verified dates,
// but have no fabricated acquisition_attempt or fresh detail timestamp.
export function makeTjkDetailOutageBudget({maxConsecutiveTimeouts=3}={}) {
  let consecutiveTimeouts=0, stopReason=null;
  return {
    get stopReason(){return stopReason;},
    observe(record){
      const code=record.acquisition_attempt?.error_code;
      if(code==='tjk_detail_access_denied')stopReason='access_denied';
      else if(code==='tjk_detail_timeout'){
        if(++consecutiveTimeouts>=maxConsecutiveTimeouts)stopReason='consecutive_timeouts';
      }else consecutiveTimeouts=0;
    },
    deferred(fixture){
      if(!stopReason)throw Error('No outage budget exhaustion');
      return {...fixture,detail_observation:{status:'source_error',error_code:'tjk_detail_deferred_'+stopReason,race_count:0,conflicts:[]}};
    }
  };
}
