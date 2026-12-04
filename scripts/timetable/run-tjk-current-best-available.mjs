import fs from 'node:fs';
import path from 'node:path';
import {
  ENTRY_URL,
  SCHEMA,
  TIMEZONE,
  turkeyDate,
} from './tjk-current-future-candidates.mjs';
import { discoverAnnualFixtures } from './tjk-annual-fixture-discovery.mjs';
import { enrichTjkFixture, classifyTjkFixtureCoverage, makeTjkDetailOutageBudget } from './tjk-fixture-detail-core.mjs';

const TJK_RACECOURSE_IDENTITIES = new Map([
  ['1', { racecourse_id: 'adana-racecourse', name_en: 'Adana Racecourse', name_ja: 'アダナ競馬場' }],
  ['2', { racecourse_id: 'izmir-racecourse', name_en: 'Izmir Racecourse', name_ja: 'イズミル競馬場' }],
  ['3', { racecourse_id: 'istanbul-racecourse', name_en: 'Istanbul Racecourse', name_ja: 'イスタンブール競馬場' }],
  ['4', { racecourse_id: 'bursa-racecourse', name_en: 'Bursa Racecourse', name_ja: 'ブルサ競馬場' }],
  ['5', { racecourse_id: 'ankara-racecourse', name_en: 'Ankara Racecourse', name_ja: 'アンカラ競馬場' }],
  ['6', { racecourse_id: 'sanliurfa-racecourse', name_en: 'Sanliurfa Racecourse', name_ja: 'シャンルウルファ競馬場' }],
  ['7', { racecourse_id: 'elazig-racecourse', name_en: 'Elazig Racecourse', name_ja: 'エラズー競馬場' }],
  ['8', { racecourse_id: 'diyarbakir-racecourse', name_en: 'Diyarbakir Racecourse', name_ja: 'ディヤルバクル競馬場' }],
  ['9', { racecourse_id: 'kocaeli-racecourse', name_en: 'Kocaeli Racecourse', name_ja: 'コジャエリ競馬場' }],
  ['10', { racecourse_id: 'antalya-racecourse', name_en: 'Antalya Racecourse', name_ja: 'アンタルヤ競馬場' }],
]);

function addDays(iso, days) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function bindRacecourseIdentity(candidate) {
  const identity = TJK_RACECOURSE_IDENTITIES.get(String(candidate.racecourse_source_id));
  if (!identity) throw new Error(`Unknown TJK domestic racecourse source id: ${candidate.racecourse_source_id}`);
  return {
    ...candidate,
    meeting_id: `tjk-${identity.racecourse_id}-${candidate.date}`,
    racecourse_id: identity.racecourse_id,
    racecourse_name_en: identity.name_en,
    racecourse_name_ja: identity.name_ja,
    timezone: TIMEZONE,
  };
}

async function retry(operation, { attempts = 3, baseDelayMs = 1_000 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try { return await operation(); } catch (error) {
      lastError = error;
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, baseDelayMs * attempt));
    }
  }
  throw lastError;
}

async function fetchHtml(url) {
  const response = await fetch(url, {
    method: 'GET',
    redirect: 'follow',
    headers: {
      accept: 'text/html,application/xhtml+xml',
      'user-agent': 'WhereHorsesRun-source-verification/1.0',
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) { const error=new Error(`TJK programme page fetch failed: HTTP ${response.status} ${url}`); error.httpStatus=response.status; throw error; }
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType && !/html/i.test(contentType)) throw new Error('TJK programme response is not HTML');
  return response.text();
}

function parseArgs(argv) {
  const read = (name, fallback = null) => {
    const inline = argv.find((arg) => arg.startsWith(`--${name}=`));
    if (inline) return inline.slice(name.length + 3);
    const index = argv.indexOf(`--${name}`);
    return index >= 0 ? argv[index + 1] : fallback;
  };
  const output = read('output');
  const days = Number(read('days', '30'));
  if (!output) throw new Error('Usage: node scripts/timetable/run-tjk-current-best-available.mjs --output <path> [--days 30]');
  if (!Number.isInteger(days) || days < 1 || days > 62) throw new Error('--days must be an integer from 1 to 62');
  return { output, days };
}

const { output, days } = parseArgs(process.argv.slice(2));
const now = new Date();
const startDate = turkeyDate(now);
const endDateExclusive = addDays(startDate, days);
const retrievedAt = now.toISOString();

let annual;
let acquisitionFailure = null;
try {
  annual = await retry(() => discoverAnnualFixtures({ startDate, endDateExclusive }), { attempts: 3, baseDelayMs: 2_000 });
} catch (error) {
  acquisitionFailure = {
    attempted_at: retrievedAt,
    status: 'network_error',
    source_id: 'tjk-annual-programme',
    route_id: null,
    error_code: error?.name === 'TimeoutError' ? 'timeout' : 'fetch_error',
  };
  annual = {
    fixtures: [],
    pages: [],
    source_url: ENTRY_URL,
    schedule_source_id: 'tjk-annual-programme',
  };
}
const fallbackPageFailures = (annual.pages ?? []).filter((page) => page.status === 'fallback_page_failed');
const coverage = classifyTjkFixtureCoverage(annual, acquisitionFailure);
if (!acquisitionFailure && fallbackPageFailures.length > 0) {
  acquisitionFailure = {
    attempted_at: retrievedAt,
    status: 'network_error',
    source_id: annual.schedule_source_id,
    route_id: 'tjk-annual-programme-page-fallback',
    error_code: annual.fixtures.length ? 'fallback_partial_window' : 'fallback_exhausted',
  };
}

// Explicit preview only; normal Full/Near jobs must not activate a new access method
// before live and applicable usage review. Preview output remains candidate-only.
const pdfPreview = process.argv.includes('--reviewed-daily-pdf-preview') ? (await import('./tjk-daily-programme-pdf.mjs')).makeDailyPdfPreview() : null;
const candidates = [];
const detailBudget=makeTjkDetailOutageBudget();
let detailAttempted=0, detailDeferred=0;
for (const fixture of annual.fixtures) {
  if(detailBudget.stopReason){
    detailDeferred++;
    candidates.push(bindRacecourseIdentity(detailBudget.deferred(fixture)));
    continue;
  }
  detailAttempted++;
  const observed = await enrichTjkFixture(fixture, { startDate, fetchHtml });
  detailBudget.observe(observed);
  const offset = (Date.parse(fixture.date)-Date.parse(startDate))/86400000;
  const alternative = pdfPreview && !detailBudget.stopReason && observed.detail_observation?.status==='source_error' && offset>=0 && offset<=2 ? await pdfPreview(fixture) : null;
  candidates.push(bindRacecourseIdentity(alternative??observed));
}

const rankCounts = Object.fromEntries(
  ['C', 'B', 'B+', 'A', 'A+'].map((rank) => [
    rank,
    candidates.filter((record) => record.capability_rank === rank).length,
  ]),
);
const detailStatusCounts = Object.fromEntries(
  ['available', 'not_published', 'conflict', 'source_error'].map((status) => [
    status,
    candidates.filter((record) => record.detail_observation?.status === status).length,
  ]),
);

const artifact = {
  schema: SCHEMA,
  source: 'tjk',
  country: 'Turkey',
  timezone: TIMEZONE,
  entry_url: ENTRY_URL,
  retrieved_at: retrievedAt,
  collection_target_rank: 'best_available',
  raw_body_retained: false,
  disposition: {
    target: 'candidate_only',
    requires_review: true,
    canonical_write: false,
    public_write: false,
  },
  acquisition_attempt: acquisitionFailure ?? {
    attempted_at: retrievedAt,
    status: 'success',
    source_id: annual.schedule_source_id,
    route_id: null,
    error_code: null,
  },
  discovery: {
    method: 'official_annual_programme_fixture_union_daily_detail',
    schedule_source_id: annual.schedule_source_id,
    schedule_source_url: annual.source_url,
    annual_pages_fetched: annual.pages.length,
    official_fixture_count: annual.fixtures.length,
    detail_pages_attempted: detailAttempted,
    detail_fixtures_deferred: detailDeferred,
    detail_outage_stop_reason: detailBudget.stopReason,
    rank_counts: rankCounts,
    detail_status_counts: detailStatusCounts,
    fallback_page_failures: fallbackPageFailures.length,
    fixture_coverage: coverage,
  },
  diagnostics: {
    fetch_failures: fallbackPageFailures.map((page) => ({
      stage: 'annual_page_fallback',
      date: page.date ?? null,
      source_url: page.url,
      error_code: page.error_code ?? 'fetch_error',
    })),
  },
  candidates,
  window: { start_date: startDate, end_date_exclusive: endDateExclusive, days, coverage_claim: coverage.claim },
};

const absolute = path.resolve(output);
fs.mkdirSync(path.dirname(absolute), { recursive: true });
fs.writeFileSync(absolute, `${JSON.stringify(artifact, null, 2)}\n`);
console.log(JSON.stringify({
  output,
  start_date: startDate,
  end_date_exclusive: endDateExclusive,
  official_fixture_count: annual.fixtures.length,
  candidates: candidates.length,
  rank_counts: rankCounts,
  detail_status_counts: detailStatusCounts,
  detail_pages_attempted: detailAttempted,
  detail_fixtures_deferred: detailDeferred,
  detail_outage_stop_reason: detailBudget.stopReason,
  acquisition_attempt: acquisitionFailure ?? {
    attempted_at: retrievedAt,
    status: 'success',
    source_id: annual.schedule_source_id,
    route_id: null,
    error_code: null,
  },
}, null, 2));
