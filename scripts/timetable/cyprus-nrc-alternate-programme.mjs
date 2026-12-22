// Parse only numbered positive meeting-date headers; never expose the programme body.
export function programmeDates(text, year, month) {
  if (!Number.isInteger(year) || year < 2000 || year > 2099 ||
      !Number.isInteger(month) || month < 1 || month > 12) throw Error('valid expected year/month required');
  const source = String(text).split(/\bRACE PROGRAMME TABLE\b/i).slice(1);
  if (!source.length) throw Error('NRC programme fingerprint missing');
  const days = ['SUNDAY','MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY'];
  const weekdays = days.join('|');
  const hdr = new RegExp('^\\s*((?:\\d{1,2}\\s+){1,6})((?:(?:'+weekdays+')\\s+\\d{1,2}/\\d{1,2}/\\d{2}\\s*){1,6})\\b','i');
  const rx = new RegExp('('+weekdays+')\\s+(\\d{1,2})/(\\d{1,2})/(\\d{2})\\b','gi');
  let number = 0, previous = '';
  const dates = [];
  for (const page of source) {
    const heading = page.match(hdr);
    if (!heading) throw Error('NRC numbered programme header missing');
    const sequences = heading[1].trim().split(/\s+/).map(Number);
    const labels = [...heading[2].matchAll(rx)];
    if (labels.length !== sequences.length) throw Error('NRC programme header count mismatch');
    for (let i = 0; i < labels.length; i++) {
      if (sequences[i] !== ++number) throw Error('NRC programme numbers must be continuous');
      const [, weekday, day, mon, yr] = labels[i];
      if (2000 + Number(yr) !== year) throw Error('NRC programme source year mismatch');
      const iso = [year,mon.padStart(2,'0'),day.padStart(2,'0')].join('-');
      const date = new Date(iso+'T00:00:00Z');
      if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== iso || days[date.getUTCDay()] !== weekday.toUpperCase() || previous >= iso)
        throw Error('NRC programme date invalid or not increasing');
      previous = iso;
      if (Number(mon) === month) dates.push(iso);
    }
  }
  if (!dates.length) throw Error('NRC programme has no positive dates for requested month');
  return dates;
}

import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const sample = 'RACE PROGRAMME TABLE\n1 2\nFRIDAY 1/1/27 WEDNESDAY 6/1/27\nignored 19/1/27\nRACE PROGRAMME TABLE\n3\nWEDNESDAY 3/2/27\nignored';
  assert.deepEqual(programmeDates(sample,2027,1),['2027-01-01','2027-01-06']);
  assert.deepEqual(programmeDates(sample,2027,2),['2027-02-03']);
  assert.throws(()=>programmeDates(sample,2026,1),/year mismatch/);
  assert.throws(()=>programmeDates(sample,2027,3),/no positive dates/);
  assert.throws(()=>programmeDates(sample.replace('FRIDAY','MONDAY'),2027,1),/invalid/);
  assert.throws(()=>programmeDates(sample.replace('\n3\n','\n4\n'),2027,1),/continuous/);
  console.log('NRC alternate programme: 6 assertions passed');
}

export const NRC_PROGRAMME_LANDING = 'https://www.nicosiaraceclub.com.cy/races.aspx';
export const NRC_PROGRAMME_DOCUMENT = 'https://www.nicosiaraceclub.com.cy/html_pages/teliko.pdf';

// Exact independent public document linked from Races Schedule. Do not accept an
// arbitrary PDF, an authentication redirect, or a different host/document.
export function programmeDocumentLink(html, landingUrl = NRC_PROGRAMME_LANDING) {
  const landing = new URL(landingUrl);
  if (landing.href !== NRC_PROGRAMME_LANDING) throw Error('NRC alternate landing URL mismatch');
  if (!/races\s+schedule/i.test(String(html).replace(/<[^>]*>/g, ' '))) throw Error('NRC alternate landing fingerprint missing');
  const links = [...String(html).matchAll(/(?:href\s*=\s*["']|MM_openBrWindow\(\s*["'])([^"']+)["']/gi)];
  for (const [, value] of links) {
    try { if (new URL(value, landing).href === NRC_PROGRAMME_DOCUMENT) return NRC_PROGRAMME_DOCUMENT; } catch {}
  }
  throw Error('NRC alternate official programme link missing');
}

// Deliberately a review-only artifact rather than a rolling collector artifact.
// It must not be consumed by apply-official-rolling-observations.
export function buildProgrammeReview(text, {months, sourceUrl, checkedAt}) {
  if (sourceUrl !== NRC_PROGRAMME_DOCUMENT) throw Error('NRC alternate document URL mismatch');
  if (!Array.isArray(months) || !months.length || months.some(x=>!/^20\d{2}-(0[1-9]|1[0-2])$/.test(x))) throw Error('NRC alternate review requires explicit months');
  const rows = [], failures = [];
  for (const month of [...new Set(months)]) {
    try {
      for (const date of programmeDates(text, Number(month.slice(0,4)), Number(month.slice(5,7)))) {
        rows.push({date,racecourse_id:'cyprus--nicosia-racecourse',source_url:sourceUrl,first_race_time_local:null,last_race_time_local:null,review_status:'needs_review'});
      }
    } catch (e) { failures.push({month,error:e.message}); }
  }
  return {schema_version:'cyprus-nrc-alternate-programme-review-v1',generated_at:checkedAt,source_url:sourceUrl,review_status:'needs_review',coverage_claim:'positive_observations_only',source_use_review_required:true,raw_body_retained:false,rows:rows.sort((a,b)=>a.date.localeCompare(b.date)),failures};
}

export const NRC_PROGRAMME_SOURCE_ID = 'nrc-official-race-programme';

// Only a proven wrong-year or a recognized monthly PDF with no meeting dates triggers this separate route. In
// particular, no missing-link, transport, access-denial or other parse error
// is converted into a successful alternate observation.
export function unusableMonthlyProgrammeMonths({parseFailures,sourceErrors,sourceWarnings,verifiedMonths}) {
  if (sourceErrors.length || sourceWarnings.some(x=>/HTTP\s+(?:401|403|429|451)\b|returned error:\s*(?:401|403|429|451)\b/i.test(x.error??''))) return [];
  return [...new Set(parseFailures.filter(x=>x.stage==='monthly_pdf_parse' &&
    /^20\d{2}-(0[1-9]|1[0-2])$/.test(x.month) &&
    (x.error==='NRC monthly PDF source year mismatch: '+x.month || x.error==='NRC monthly schedule meeting dates missing') &&
    !verifiedMonths.includes(x.month)).map(x=>x.month))];
}

export function alternateProgrammeRows(text,{months,sourceUrl,checkedAt}) {
  const review=buildProgrammeReview(text,{months,sourceUrl,checkedAt});
  return {
    rows:review.rows.map(r=>({date:r.date,racecourse_id:r.racecourse_id,
      source_id:NRC_PROGRAMME_SOURCE_ID,source_url:r.source_url})),
    failures:review.failures,
  };
}
