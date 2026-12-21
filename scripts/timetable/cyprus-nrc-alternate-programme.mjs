// Offline evidence-only prototype: no network, generated/public writes, or promotion.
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