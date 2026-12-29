// Read-only diagnostics for a previously acquired unified Calendar artifact.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const required = (value, name) => {
  if (!Array.isArray(value)) throw new Error(`Missing ${name} (unknown, not zero)`);
  return value;
};
const date = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) throw new Error('Invalid fixture date');
  return value;
};
function fixture(row, status) {
  if (typeof row.racecourse_id !== 'string' || !/^[a-z0-9-]+$/.test(row.racecourse_id)) throw new Error('Missing racecourse ID');
  return {date: date(row.date), racecourse_id: row.racecourse_id, rank: row.capability_rank ?? null, state: status ?? 'unknown'};
}

export function summarizeSourceLanes(tjk, era) {
  if (tjk?.source !== 'tjk' || era?.source !== 'era') throw new Error('Expected TJK and ERA acquisition artifacts');
  const tk = required(tjk.candidates, 'TJK candidate rows');
  const ta = required(tjk.diagnostics?.fetch_failures, 'TJK discovery diagnostic rows');
  const eu = required(era.records, 'ERA fixture rows');
  const byVenue = rows => rows.sort((a,b) => a.date.localeCompare(b.date) || a.racecourse_id.localeCompare(b.racecourse_id));
  const tkDetails = tk.map(r => fixture(r, r.detail_observation?.error_code ?? r.detail_observation?.status));
  const eraDetails = eu.map(r => fixture(r, r.acquisition_attempt?.error_code ?? r.detail_observation?.error_code ?? r.detail_observation?.status));
  return {
    acquisition_effect: 'none',
    turkey: {
      discovery: {
        route: tjk.acquisition_attempt?.route_id ?? null,
        status: tjk.acquisition_attempt?.status ?? 'unknown',
        source: tjk.discovery?.schedule_source_id ?? null,
        failed_days: ta.filter(x => x.stage === 'annual_page_fallback').map(x => ({date: date(x.date), error: x.error_code ?? 'unknown'})),
      },
      details: {
        attempted: tjk.discovery?.detail_pages_attempted ?? null,
        deferred: tjk.discovery?.detail_fixtures_deferred ?? null,
        route: 'tjk-daily-programme',
        rows: byVenue(tkDetails),
      },
    },
    uae: {
      discovery: {source: era.discovery?.schedule_source_id ?? null, fixtures: era.discovery?.official_fixture_count ?? null},
      details: {route: 'era-racecard-public-timetable', rows: byVenue(eraDetails)},
    },
  };
}

if (typeof process.argv[1] === 'string' && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , tjkPath, eraPath] = process.argv;
  if (!tjkPath || !eraPath) throw new Error('Usage: node scripts/timetable/summarize-tjk-era-failure-lanes.mjs TJK.json ERA.json');
  const load = path => JSON.parse(readFileSync(path, 'utf8'));
  process.stdout.write(JSON.stringify(summarizeSourceLanes(load(tjkPath), load(eraPath)), null, 2) + '\n');
}
