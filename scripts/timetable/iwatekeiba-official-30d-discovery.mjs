const IWATE_VENUES = {
  miz: { slug: 'mizusawa', code: '11', label: '水沢' },
  mori: { slug: 'morioka', code: '10', label: '盛岡' },
};

function isoDate(year, month, day) {
  const value = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : value;
}

// Reviewed season-specific announcement locator, not a stored date range.
// A fresh response must establish the gap. Other seasons fail closed.
const ANNUAL_NOTICE_BY_SEASON = new Map([[2026, 'https://www.iwatekeiba.or.jp/news/250218n01']]);

function visibleText(html) {
  return String(html).replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ')
    .normalize('NFKC').replace(/\s+/g, ' ').trim();
}

export function parseIwateAnnualWinterGap(html, season) {
  const text = visibleText(html);
  if (!text.includes(season + 'シーズンの岩手競馬開催日程')) return null;
  const normal = text.match(/\(1\)\s*通常開催\s*([\s\S]*?)\s*\(2\)\s*特別開催/);
  const special = text.match(/\(2\)\s*特別開催\s*([\s\S]*?)(?:■\s*開催日程)/);
  if (!normal || !special) return null;
  const date = /(\d{4})(?:\s*\(令和\d+年?\))?\s*年(\d{1,2})月(\d{1,2})日\s*\([日月火水木金土]\)/.source;
  const day = /(\d{1,2})日\s*\([日月火水木金土]\)/.source;
  const sep = /\s*[〜～~]\s*/.source;
  const comma = /\s*[、,]\s*/.source;
  const m = normal[1].trim().match(new RegExp(date + sep + date + comma + date + sep + day + '\\s*(date) {
  const [year, month] = String(date).split('-');
  return `https://www.iwatekeiba.or.jp/calendar/${year}_${month}`;
}

function meetingRow(venue, date, officialSourceUrl) {
  return {
    meeting_id: `nar-${venue.slug}-racecourse-${date}`,
    date,
    authority_id: 'nar-local-government-racing',
    racing_system_id: 'japan-nar-system',
    racecourse_id: `${venue.slug}-racecourse`,
    venue_code: venue.code,
    source_id: 'iwatekeiba-official-calendar',
    source_label: '岩手競馬',
    official_source_url: officialSourceUrl,
  };
}

export function parseIwatekeibaCalendarMonth(html, { year, month, allowedDates, sourceUrl }) {
  const rows = [...String(html).matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)].map((match) => match[0]);
  const allowed = new Set(allowedDates);
  const meetings = [];
  let recognizedBlocks = 0;
  let invalidBlocks = 0;

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const venueToken = row.match(/18_c_(miz|mori)\.png/i)?.[1]?.toLowerCase();
    if (!venueToken) continue;
    const venue = IWATE_VENUES[venueToken];
    if (!venue) continue;
    recognizedBlocks += 1;
    const rowspan = Number(row.match(/rowspan\s*=\s*["']?(\d+)/i)?.[1] ?? 0);
    if (!Number.isInteger(rowspan) || rowspan < 1 || index + rowspan > rows.length) {
      invalidBlocks += 1;
      continue;
    }
    const block = rows.slice(index, index + rowspan).join('\n');
    const seenDates = new Set();
    for (const match of block.matchAll(new RegExp(`${Number(month)}月\\s*(\\d{1,2})日`, 'g'))) {
      const date = isoDate(year, month, Number(match[1]));
      if (!date || seenDates.has(date)) continue;
      seenDates.add(date);
      if (allowed.has(date)) meetings.push(meetingRow(venue, date, sourceUrl));
    }
  }

  return {
    structural_valid: recognizedBlocks > 0 && invalidBlocks === 0,
    recognized_block_count: recognizedBlocks,
    invalid_block_count: invalidBlocks,
    meetings: [...new Map(meetings.map((row) => [row.meeting_id, row])).values()]
      .sort((a, b) => a.date.localeCompare(b.date) || a.meeting_id.localeCompare(b.meeting_id)),
  };
}

async function fetchHtml(url, fetchImpl) {
  const response = await fetchImpl(url, {
    redirect: 'follow',
    headers: {
      'user-agent': 'Mozilla/5.0 (compatible; WhereHorsesRun/1.0; public timetable acquisition)',
      accept: 'text/html',
      'accept-language': 'ja,en;q=.7',
    },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  const finalUrl = new URL(response.url || url);
  if (finalUrl.protocol !== 'https:' || finalUrl.hostname !== 'www.iwatekeiba.or.jp') {
    throw new Error(`unexpected Iwate Keiba redirect: ${finalUrl.toString()}`);
  }
  const bytes = await response.arrayBuffer();
  return {
    body: new TextDecoder('utf-8').decode(bytes),
    url: finalUrl.toString(),
  };
}

export async function discoverIwatekeibaOfficial30d({ dates, fetchImpl = fetch }) {
  if (!Array.isArray(dates) || !dates.length) throw new Error('Iwate Keiba discovery requires dates');
  const allowed = new Set(dates);
  const sourceUrls = [...new Set(dates.map(iwatekeibaMonthUrl))];
  const meetings = [];
  const failures = [];
  const pageResults = [];
  const annualChecks = new Map();

  for (const sourceUrl of sourceUrls) {
    try {
      const page = await fetchHtml(sourceUrl, fetchImpl);
      const monthDates = dates.filter((date) => iwatekeibaMonthUrl(date) === sourceUrl);
      const parsed = parseIwatekeibaCalendarMonth(page.body, {
        year: Number(monthDates[0].slice(0, 4)),
        month: Number(monthDates[0].slice(5, 7)),
        allowedDates: monthDates,
        sourceUrl: page.url,
      });
      meetings.push(...parsed.meetings.filter((row) => allowed.has(row.date)));
      if (!parsed.structural_valid) {
        const year = Number(monthDates[0].slice(0, 4));
        const month = Number(monthDates[0].slice(5, 7));
        const season = month < 4 ? year - 1 : year;
        const annualUrl = ANNUAL_NOTICE_BY_SEASON.get(season);
        // A blank grid alone is never negative evidence. Require the complete
        // sales-only month plus an independently published annual interval.
        if (annualUrl && parsed.recognized_block_count === 0 &&
            parsed.meetings.length === 0 && isIwateSalesOnlyMonth(page.body, year, month)) {
          if (!annualChecks.has(season)) {
            try {
              const annual = await fetchHtml(annualUrl, fetchImpl);
              annualChecks.set(season, parseIwateAnnualWinterGap(annual.body, season));
            } catch {
              annualChecks.set(season, null);
            }
          }
          const gap = annualChecks.get(season);
          if (gap && monthDates.every(date => date > gap.after && date < gap.before)) {
            pageResults.push({ source_url: page.url, result: 'complete',
              evidence: 'sales_only_month_and_explicit_annual_gap', annual_source_url: annualUrl });
            continue;
          }
        }
        failures.push({ source_url: page.url, reason: 'calendar_structure_incomplete' });
        pageResults.push({ source_url: page.url, result: 'partial' });
      } else {
        pageResults.push({ source_url: page.url, result: 'complete' });
      }
    } catch (error) {
      failures.push({ source_url: sourceUrl, reason: String(error?.message ?? error) });
      pageResults.push({ source_url: sourceUrl, result: 'failed' });
    }
  }

  const deduped = [...new Map(meetings.map((row) => [row.meeting_id, row])).values()]
    .sort((a, b) => a.date.localeCompare(b.date) || a.meeting_id.localeCompare(b.meeting_id));
  const successfulPages = pageResults.filter((row) => row.result === 'complete').length;
  const completeness = failures.length === 0 && successfulPages === sourceUrls.length
    ? 'complete'
    : successfulPages === 0 ? 'failed' : 'partial';

  return {
    meetings: deduped,
    completeness: {
      source_id: 'iwatekeiba-official-calendar',
      role: 'mother_set',
      requested_window: { start: dates[0], end: dates.at(-1) },
      result: completeness,
      completeness,
      parsed_meeting_count: deduped.length,
      parsed_detail_count: 0,
      pending_count: 0,
      failure_count: failures.length,
      source_visible_horizon: completeness === 'complete' ? dates.at(-1) : null,
      source_urls: sourceUrls,
      page_results: pageResults,
      failures,
    },
  };
}
));
  const p = special[1].trim().match(new RegExp(date + sep + day + comma + '(\\d{1,2})月' + day + sep + day + '\\s*(date) {
  const [year, month] = String(date).split('-');
  return `https://www.iwatekeiba.or.jp/calendar/${year}_${month}`;
}

function meetingRow(venue, date, officialSourceUrl) {
  return {
    meeting_id: `nar-${venue.slug}-racecourse-${date}`,
    date,
    authority_id: 'nar-local-government-racing',
    racing_system_id: 'japan-nar-system',
    racecourse_id: `${venue.slug}-racecourse`,
    venue_code: venue.code,
    source_id: 'iwatekeiba-official-calendar',
    source_label: '岩手競馬',
    official_source_url: officialSourceUrl,
  };
}

export function parseIwatekeibaCalendarMonth(html, { year, month, allowedDates, sourceUrl }) {
  const rows = [...String(html).matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)].map((match) => match[0]);
  const allowed = new Set(allowedDates);
  const meetings = [];
  let recognizedBlocks = 0;
  let invalidBlocks = 0;

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const venueToken = row.match(/18_c_(miz|mori)\.png/i)?.[1]?.toLowerCase();
    if (!venueToken) continue;
    const venue = IWATE_VENUES[venueToken];
    if (!venue) continue;
    recognizedBlocks += 1;
    const rowspan = Number(row.match(/rowspan\s*=\s*["']?(\d+)/i)?.[1] ?? 0);
    if (!Number.isInteger(rowspan) || rowspan < 1 || index + rowspan > rows.length) {
      invalidBlocks += 1;
      continue;
    }
    const block = rows.slice(index, index + rowspan).join('\n');
    const seenDates = new Set();
    for (const match of block.matchAll(new RegExp(`${Number(month)}月\\s*(\\d{1,2})日`, 'g'))) {
      const date = isoDate(year, month, Number(match[1]));
      if (!date || seenDates.has(date)) continue;
      seenDates.add(date);
      if (allowed.has(date)) meetings.push(meetingRow(venue, date, sourceUrl));
    }
  }

  return {
    structural_valid: recognizedBlocks > 0 && invalidBlocks === 0,
    recognized_block_count: recognizedBlocks,
    invalid_block_count: invalidBlocks,
    meetings: [...new Map(meetings.map((row) => [row.meeting_id, row])).values()]
      .sort((a, b) => a.date.localeCompare(b.date) || a.meeting_id.localeCompare(b.meeting_id)),
  };
}

async function fetchHtml(url, fetchImpl) {
  const response = await fetchImpl(url, {
    redirect: 'follow',
    headers: {
      'user-agent': 'Mozilla/5.0 (compatible; WhereHorsesRun/1.0; public timetable acquisition)',
      accept: 'text/html',
      'accept-language': 'ja,en;q=.7',
    },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  const finalUrl = new URL(response.url || url);
  if (finalUrl.protocol !== 'https:' || finalUrl.hostname !== 'www.iwatekeiba.or.jp') {
    throw new Error(`unexpected Iwate Keiba redirect: ${finalUrl.toString()}`);
  }
  const bytes = await response.arrayBuffer();
  return {
    body: new TextDecoder('utf-8').decode(bytes),
    url: finalUrl.toString(),
  };
}

export async function discoverIwatekeibaOfficial30d({ dates, fetchImpl = fetch }) {
  if (!Array.isArray(dates) || !dates.length) throw new Error('Iwate Keiba discovery requires dates');
  const allowed = new Set(dates);
  const sourceUrls = [...new Set(dates.map(iwatekeibaMonthUrl))];
  const meetings = [];
  const failures = [];
  const pageResults = [];

  for (const sourceUrl of sourceUrls) {
    try {
      const page = await fetchHtml(sourceUrl, fetchImpl);
      const monthDates = dates.filter((date) => iwatekeibaMonthUrl(date) === sourceUrl);
      const parsed = parseIwatekeibaCalendarMonth(page.body, {
        year: Number(monthDates[0].slice(0, 4)),
        month: Number(monthDates[0].slice(5, 7)),
        allowedDates: monthDates,
        sourceUrl: page.url,
      });
      meetings.push(...parsed.meetings.filter((row) => allowed.has(row.date)));
      if (!parsed.structural_valid) {
        failures.push({ source_url: page.url, reason: 'calendar_structure_incomplete' });
        pageResults.push({ source_url: page.url, result: 'partial' });
      } else {
        pageResults.push({ source_url: page.url, result: 'complete' });
      }
    } catch (error) {
      failures.push({ source_url: sourceUrl, reason: String(error?.message ?? error) });
      pageResults.push({ source_url: sourceUrl, result: 'failed' });
    }
  }

  const deduped = [...new Map(meetings.map((row) => [row.meeting_id, row])).values()]
    .sort((a, b) => a.date.localeCompare(b.date) || a.meeting_id.localeCompare(b.meeting_id));
  const successfulPages = pageResults.filter((row) => row.result === 'complete').length;
  const completeness = failures.length === 0 && successfulPages === sourceUrls.length
    ? 'complete'
    : successfulPages === 0 ? 'failed' : 'partial';

  return {
    meetings: deduped,
    completeness: {
      source_id: 'iwatekeiba-official-calendar',
      role: 'mother_set',
      requested_window: { start: dates[0], end: dates.at(-1) },
      result: completeness,
      completeness,
      parsed_meeting_count: deduped.length,
      parsed_detail_count: 0,
      pending_count: 0,
      failure_count: failures.length,
      source_visible_horizon: completeness === 'complete' ? dates.at(-1) : null,
      source_urls: sourceUrls,
      failures,
    },
  };
}
));
  if (!m || !p) return null;
  const start = isoDate(+m[1], +m[2], +m[3]);
  const end = isoDate(+m[4], +m[5], +m[6]);
  const restart = isoDate(+m[7], +m[8], +m[9]);
  const final = isoDate(+m[7], +m[8], +m[10]);
  const specialStart = isoDate(+p[1], +p[2], +p[3]);
  const specialEnd = isoDate(+p[1], +p[2], +p[4]);
  const specialStart2 = isoDate(+p[1], +p[5], +p[6]);
  const specialEnd2 = isoDate(+p[1], +p[5], +p[7]);
  if (![start,end,restart,final,specialStart,specialEnd,specialStart2,specialEnd2].every(Boolean) ||
      +m[1] !== season || +m[4] !== season || +m[7] !== season+1 || +p[1] !== season+1 ||
      !(start <= end && end < restart && restart <= final && final < specialStart &&
        specialStart <= specialEnd && specialEnd < specialStart2 && specialStart2 <= specialEnd2)) return null;
  return { after: end, before: restart };
}

export function isIwateSalesOnlyMonth(html, year, month) {
  const text = visibleText(html);
  if (!new RegExp('岩手競馬\\s*/\\s*発売カレンダー\\s*' + year + '年' + month + '月').test(text)) return false;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const labels = new Set([...text.matchAll(new RegExp('(?:^|\\s)' + month + '月(\\d{1,2})日\\s*\\([日月火水木金土]\\)', 'g'))].map(m => +m[1]));
  return Array.from({length: days}, (_, i) => i + 1).every(day => labels.has(day));
}

export function iwatekeibaMonthUrl(date) {
  const [year, month] = String(date).split('-');
  return `https://www.iwatekeiba.or.jp/calendar/${year}_${month}`;
}

function meetingRow(venue, date, officialSourceUrl) {
  return {
    meeting_id: `nar-${venue.slug}-racecourse-${date}`,
    date,
    authority_id: 'nar-local-government-racing',
    racing_system_id: 'japan-nar-system',
    racecourse_id: `${venue.slug}-racecourse`,
    venue_code: venue.code,
    source_id: 'iwatekeiba-official-calendar',
    source_label: '岩手競馬',
    official_source_url: officialSourceUrl,
  };
}

export function parseIwatekeibaCalendarMonth(html, { year, month, allowedDates, sourceUrl }) {
  const rows = [...String(html).matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)].map((match) => match[0]);
  const allowed = new Set(allowedDates);
  const meetings = [];
  let recognizedBlocks = 0;
  let invalidBlocks = 0;

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const venueToken = row.match(/18_c_(miz|mori)\.png/i)?.[1]?.toLowerCase();
    if (!venueToken) continue;
    const venue = IWATE_VENUES[venueToken];
    if (!venue) continue;
    recognizedBlocks += 1;
    const rowspan = Number(row.match(/rowspan\s*=\s*["']?(\d+)/i)?.[1] ?? 0);
    if (!Number.isInteger(rowspan) || rowspan < 1 || index + rowspan > rows.length) {
      invalidBlocks += 1;
      continue;
    }
    const block = rows.slice(index, index + rowspan).join('\n');
    const seenDates = new Set();
    for (const match of block.matchAll(new RegExp(`${Number(month)}月\\s*(\\d{1,2})日`, 'g'))) {
      const date = isoDate(year, month, Number(match[1]));
      if (!date || seenDates.has(date)) continue;
      seenDates.add(date);
      if (allowed.has(date)) meetings.push(meetingRow(venue, date, sourceUrl));
    }
  }

  return {
    structural_valid: recognizedBlocks > 0 && invalidBlocks === 0,
    recognized_block_count: recognizedBlocks,
    invalid_block_count: invalidBlocks,
    meetings: [...new Map(meetings.map((row) => [row.meeting_id, row])).values()]
      .sort((a, b) => a.date.localeCompare(b.date) || a.meeting_id.localeCompare(b.meeting_id)),
  };
}

async function fetchHtml(url, fetchImpl) {
  const response = await fetchImpl(url, {
    redirect: 'follow',
    headers: {
      'user-agent': 'Mozilla/5.0 (compatible; WhereHorsesRun/1.0; public timetable acquisition)',
      accept: 'text/html',
      'accept-language': 'ja,en;q=.7',
    },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  const finalUrl = new URL(response.url || url);
  if (finalUrl.protocol !== 'https:' || finalUrl.hostname !== 'www.iwatekeiba.or.jp') {
    throw new Error(`unexpected Iwate Keiba redirect: ${finalUrl.toString()}`);
  }
  const bytes = await response.arrayBuffer();
  return {
    body: new TextDecoder('utf-8').decode(bytes),
    url: finalUrl.toString(),
  };
}

export async function discoverIwatekeibaOfficial30d({ dates, fetchImpl = fetch }) {
  if (!Array.isArray(dates) || !dates.length) throw new Error('Iwate Keiba discovery requires dates');
  const allowed = new Set(dates);
  const sourceUrls = [...new Set(dates.map(iwatekeibaMonthUrl))];
  const meetings = [];
  const failures = [];
  const pageResults = [];

  for (const sourceUrl of sourceUrls) {
    try {
      const page = await fetchHtml(sourceUrl, fetchImpl);
      const monthDates = dates.filter((date) => iwatekeibaMonthUrl(date) === sourceUrl);
      const parsed = parseIwatekeibaCalendarMonth(page.body, {
        year: Number(monthDates[0].slice(0, 4)),
        month: Number(monthDates[0].slice(5, 7)),
        allowedDates: monthDates,
        sourceUrl: page.url,
      });
      meetings.push(...parsed.meetings.filter((row) => allowed.has(row.date)));
      if (!parsed.structural_valid) {
        failures.push({ source_url: page.url, reason: 'calendar_structure_incomplete' });
        pageResults.push({ source_url: page.url, result: 'partial' });
      } else {
        pageResults.push({ source_url: page.url, result: 'complete' });
      }
    } catch (error) {
      failures.push({ source_url: sourceUrl, reason: String(error?.message ?? error) });
      pageResults.push({ source_url: sourceUrl, result: 'failed' });
    }
  }

  const deduped = [...new Map(meetings.map((row) => [row.meeting_id, row])).values()]
    .sort((a, b) => a.date.localeCompare(b.date) || a.meeting_id.localeCompare(b.meeting_id));
  const successfulPages = pageResults.filter((row) => row.result === 'complete').length;
  const completeness = failures.length === 0 && successfulPages === sourceUrls.length
    ? 'complete'
    : successfulPages === 0 ? 'failed' : 'partial';

  return {
    meetings: deduped,
    completeness: {
      source_id: 'iwatekeiba-official-calendar',
      role: 'mother_set',
      requested_window: { start: dates[0], end: dates.at(-1) },
      result: completeness,
      completeness,
      parsed_meeting_count: deduped.length,
      parsed_detail_count: 0,
      pending_count: 0,
      failure_count: failures.length,
      source_visible_horizon: completeness === 'complete' ? dates.at(-1) : null,
      source_urls: sourceUrls,
      failures,
    },
  };
}
