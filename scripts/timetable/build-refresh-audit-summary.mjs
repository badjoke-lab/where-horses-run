import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const RANKS = ['C', 'B', 'B+', 'A', 'A+'];
const RANK_INDEX = new Map(RANKS.map((value, index) => [value, index]));
const DATA_COMMIT = /^data: refresh (?:Japan official timetable|unified official rolling timetable) \((?:full|near)\)$/;

const SYSTEMS = [
  { key: 'hkjc', file: 'hkjc.json', country_id: 'hong-kong', authority_id: 'hkjc', racing_system_id: 'hong-kong-hkjc-system' },
  { key: 'uae', file: 'uae.json', country_id: 'united-arab-emirates', authority_id: 'emirates-racing-authority', racing_system_id: 'uae-national-racing-system' },
  { key: 'kra', file: 'kra.json', country_id: 'south-korea', authority_id: 'korea-racing-authority', racing_system_id: 'kra-national-racing-system' },
  { key: 'tjk', file: 'tjk.json', country_id: 'turkey', authority_id: 'turkiye-jokey-kulubu', racing_system_id: 'tjk-national-racing-system' },
  { key: 'sorec', file: 'sorec.json', country_id: 'morocco', authority_id: 'sorec', racing_system_id: 'sorec-racing-information-system' },
  { key: 'chile', file: 'chile.json', country_id: 'chile', authority_id: 'teletrak-chile', racing_system_id: 'chile-teletrak-racing-system' },
  { key: 'ireland', file: 'ireland.json', country_id: 'ireland', authority_id: 'horse-racing-ireland', racing_system_id: 'ireland-hri-racing-system' },
  { key: 'peru', file: 'peru.json', country_id: 'peru', authority_id: 'hipodromo-de-monterrico', racing_system_id: 'peru-monterrico-programme-system' },
  { key: 'saudi-arabia', file: 'saudi-arabia.json', country_id: 'saudi-arabia', authority_id: 'jockey-club-of-saudi-arabia', racing_system_id: 'saudi-arabia-jcsa-system' },
  { key: 'france-galop', file: 'france-galop.json', country_id: 'france', authority_id: 'france-galop', racing_system_id: 'france-france-galop-system' },
  { key: 'france-letrot', file: 'france-letrot.json', country_id: 'france', authority_id: 'letrot', racing_system_id: 'france-letrot-system' },
  { key: 'new-zealand-thoroughbred', file: 'new-zealand-thoroughbred.json', country_id: 'new-zealand', authority_id: 'new-zealand-thoroughbred-racing', racing_system_id: 'new-zealand-thoroughbred-system' },
  { key: 'new-zealand-harness', file: 'new-zealand-harness.json', country_id: 'new-zealand', authority_id: 'harness-racing-new-zealand', racing_system_id: 'new-zealand-harness-system' },
  { key: 'united-kingdom', file: 'united-kingdom.json', country_id: 'united-kingdom', authority_id: 'british-horseracing-authority', racing_system_id: 'united-kingdom-bha-system' },
  { key: 'slovakia', file: 'slovakia.json', country_id: 'slovakia', authority_id: 'zavodisko', racing_system_id: 'slovakia-zavodisko-system' },
  { key: 'bahrain', file: 'bahrain.json', country_id: 'bahrain', authority_id: 'bahrain-turf-club', racing_system_id: 'bahrain-turf-club-system' },
  { key: 'sweden', file: 'sweden.json', country_id: 'sweden', authority_id: 'svensk-galopp', racing_system_id: 'sweden-svensk-galopp-system' },
  { key: 'germany', file: 'germany.json', country_id: 'germany', authority_id: 'deutscher-galopp', racing_system_id: 'germany-deutscher-galopp-system' },
  { key: 'spain', file: 'spain.json', country_id: 'spain', authority_id: 'hipodromo-zarzuela', racing_system_id: 'spain-reviewed-gallop-system' },
  { key: 'italy-gallop', file: 'italy-gallop.json', country_id: 'italy', authority_id: 'masaf', racing_system_id: 'italy-masaf-gallop-system' },
  { key: 'italy-trot', file: 'italy-trot.json', country_id: 'italy', authority_id: 'masaf', racing_system_id: 'italy-masaf-trot-system' },
  { key: 'south-africa-race-coast', file: 'south-africa-race-coast.json', country_id: 'south-africa', authority_id: 'race-coast', racing_system_id: 'south-africa-race-coast-system' },
  { key: 'south-africa-four-racing', file: 'south-africa-four-racing.json', country_id: 'south-africa', authority_id: 'four-racing', racing_system_id: 'south-africa-4racing-system' },
  { key: 'panama', file: 'panama.json', country_id: 'panama', authority_id: 'hipica-de-panama', racing_system_id: 'presidente-remon-racing-system' },
  { key: 'brazil-gavea', file: 'brazil-gavea.json', country_id: 'brazil', authority_id: 'jockey-club-brasileiro', racing_system_id: 'brazil-gavea-system' },
  { key: 'brazil-cristal', file: 'brazil-cristal.json', country_id: 'brazil', authority_id: 'jockey-club-do-rio-grande-do-sul', racing_system_id: 'brazil-cristal-system' },
  { key: 'brazil-cidade-jardim', file: 'brazil-cidade-jardim.json', country_id: 'brazil', authority_id: 'jockey-club-de-sao-paulo', racing_system_id: 'brazil-cidade-jardim-system' },
  { key: 'brazil-sorocaba', file: 'brazil-sorocaba.json', country_id: 'brazil', authority_id: 'jockey-club-de-sorocaba', racing_system_id: 'brazil-sorocaba-system' },
  { key: 'mexico', file: 'mexico.json', country_id: 'mexico', authority_id: 'hipodromo-de-las-americas', racing_system_id: 'mexico-hipodromo-las-americas-system' },
  { key: 'uruguay', file: 'uruguay.json', country_id: 'uruguay', authority_id: 'hru', racing_system_id: 'uruguay-hru-system' },
  { key: 'finland', file: 'finland.json', country_id: 'finland', authority_id: 'suomen-hippos', racing_system_id: 'finland-suomen-hippos-harness-system' },
  { key: 'jamaica', file: 'jamaica.json', country_id: 'jamaica', authority_id: 'caymanas-park-svrel', racing_system_id: 'jamaica-reviewed-system' },
  { key: 'czech', file: 'czech.json', country_id: 'czech-republic', authority_id: 'czech-racing-calendar', racing_system_id: 'czech-national-calendar-system' },
  { key: 'denmark', file: 'denmark.json', country_id: 'denmark', authority_id: 'klampenborg-galopbane', racing_system_id: 'denmark-klampenborg-system' },
  { key: 'dominican-hvc', file: 'dominican-hvc.json', country_id: 'dominican-republic', authority_id: 'hipodromo-v-centenario', racing_system_id: 'hvc-racing-system' },
  { key: 'hungary', file: 'hungary.json', country_id: 'hungary', authority_id: 'kincsem-park', racing_system_id: 'hungary-kincsem-galopp-calendar-system' },
  { key: 'norway-dnt', file: 'norway-dnt.json', country_id: 'norway', authority_id: 'det-norske-travselskap', racing_system_id: 'norway-dnt-harness-system' },
  { key: 'norway-ovrevoll', file: 'norway-ovrevoll.json', country_id: 'norway', authority_id: 'ovrevoll', racing_system_id: 'norway-ovrevoll-gallop-system' },
  { key: 'austria', file: 'austria.json', country_id: 'austria', authority_id: 'wiener-trabrenn-verein', racing_system_id: 'austria-krieau-calendar-system' },
  { key: 'croatia', file: 'croatia.json', country_id: 'croatia', authority_id: 'hrvatski-galopski-savez', racing_system_id: 'croatian-gallop-system' },
  { key: 'serbia', file: 'serbia.json', country_id: 'serbia', authority_id: 'belgrade-hippodrome', racing_system_id: 'serbia-belgrade-hippodrome-system' },
  { key: 'switzerland-trot', file: 'switzerland-trot.json', country_id: 'switzerland', authority_id: 'suisse-trot', racing_system_id: 'switzerland-suisse-trot-system' },
  { key: 'switzerland-galop', file: 'switzerland-galop.json', country_id: 'switzerland', authority_id: 'galop-suisse', racing_system_id: 'switzerland-galop-suisse-system' },
  { key: 'netherlands', file: 'netherlands.json', country_id: 'netherlands', authority_id: 'ndr', racing_system_id: 'netherlands-ndr-racing-calendar-system' },
  { key: 'poland', file: 'poland.json', country_id: 'poland', authority_id: 'pkwk', racing_system_id: 'poland-pkwk-national-plan-system' },
  { key: 'romania', file: 'romania.json', country_id: 'romania', authority_id: 'csm-ploiesti', racing_system_id: 'romania-ploiesti-system' },
  { key: 'malaysia', file: 'malaysia.json', country_id: 'malaysia', authority_id: 'mra', racing_system_id: 'malaysia-mra-system' },
  { key: 'cyprus', file: 'cyprus.json', country_id: 'cyprus', authority_id: 'nicosia-race-club', racing_system_id: 'nicosia-national-racing-system' },
  { key: 'belgium-trotting', file: 'belgium-trotting.json', country_id: 'belgium', authority_id: 'belgian-federation-horse-racing', racing_system_id: 'belgian-trotting-programme-system' },
  { key: 'belize', file: 'belize.json', country_id: 'belize', authority_id: 'horse-racing-investments-limited', racing_system_id: 'national-racing-schedule' },
  { key: 'puerto-rico', file: 'puerto-rico.json', country_id: 'puerto-rico', authority_id: 'hipodromo-camarero', racing_system_id: 'puerto-rico-reviewed-system' },
  { key: 'qatar', file: 'qatar.json', country_id: 'qatar', authority_id: 'qatar-racing-and-equestrian-club', racing_system_id: 'qatar-qrec-calendar-system' },
  { key: 'barbados', file: 'barbados.json', country_id: 'barbados', authority_id: 'barbados-turf-club', racing_system_id: 'barbados-reviewed-system' },
  { key: 'trinidad-and-tobago', file: 'trinidad-and-tobago.json', country_id: 'trinidad-and-tobago', authority_id: 'arima-race-club', racing_system_id: 'trinidad-and-tobago-reviewed-system' },
  { key: 'martinique', file: 'martinique.json', country_id: 'martinique', authority_id: 'hippodrome-de-carrere', racing_system_id: 'martinique-reviewed-system' },
  { key: 'mauritius', file: 'mauritius.json', country_id: 'mauritius', authority_id: 'automatic-systems-ltd-supertote', racing_system_id: 'mauritius-champ-de-mars-system' },
  { key: 'slovenia', file: 'slovenia.json', country_id: 'slovenia', authority_id: 'kasaska-zveza-slovenije', racing_system_id: 'slovenian-trotting-system' },
  { key: 'kenya', file: 'kenya.json', country_id: 'kenya', authority_id: 'jockey-club-of-kenya', racing_system_id: 'ngong-jck-racing-system' },
  { key: 'lithuania', file: 'lithuania.json', country_id: 'lithuania', authority_id: 'trotting-horse-league', racing_system_id: 'trotting-league-system' },
  { key: 'estonia', file: 'estonia.json', country_id: 'estonia', authority_id: 'estonian-trotting-union', racing_system_id: 'tuula-trotting-system' },
  { key: 'thailand', file: 'thailand.json', country_id: 'thailand', authority_id: 'rbsc', racing_system_id: 'thailand-rbsc-system' },
  { key: 'canada', file: 'canada.json', country_id: 'canada', authority_id: 'ontario-racing', racing_system_id: 'canada-ontario-racing-system' },
  { key: 'canada-woodbine_thoroughbred', file: 'canada-ontario/woodbine_thoroughbred.json', country_id: 'canada', authority_id: 'ontario-racing', racing_system_id: 'canada-ontario-woodbine-thoroughbred-system' },
  { key: 'canada-fort_erie_thoroughbred', file: 'canada-ontario/fort_erie_thoroughbred.json', country_id: 'canada', authority_id: 'ontario-racing', racing_system_id: 'canada-ontario-fort-erie-thoroughbred-system' },
  { key: 'canada-ajax_quarter_horse', file: 'canada-ontario/ajax_quarter_horse.json', country_id: 'canada', authority_id: 'ontario-racing', racing_system_id: 'canada-ontario-ajax-quarter-horse-system' },
  { key: 'canada-alberta-century-mile', file: 'canada-alberta-century-mile.json', country_id: 'canada', authority_id: 'horse-racing-alberta', racing_system_id: 'canada-alberta-century-mile-standardbred-system' },
  { key: 'argentina-la-plata', file: 'argentina-la-plata.json', country_id: 'argentina', authority_id: 'hipodromo-la-plata', racing_system_id: 'argentina-la-plata-thoroughbred-system' },
  { key: 'india-bangalore-winter', file: 'india-bangalore.json', country_id: 'india', authority_id: 'bangalore-turf-club', racing_system_id: 'india-bangalore-turf-club-thoroughbred-system' },
  { key: 'ecuador-chc', file: 'ecuador-chc.json', country_id: 'ecuador', authority_id: 'confederacion-hipica-del-caribe', racing_system_id: 'ecuador-chc-2026-selected-classic-fixtures-system' },
  { key: 'venezuela-chc', file: 'venezuela-chc.json', country_id: 'venezuela', authority_id: 'confederacion-hipica-del-caribe', racing_system_id: 'venezuela-chc-2026-selected-classic-fixtures-system' },
  { key: 'malta-presidents-cup', file: 'malta-president-cup.json', country_id: 'malta', authority_id: 'malta-racing-club', racing_system_id: 'malta-reviewed-system' },
  { key: 'oman-national-day', file: 'oman-national-day.json', country_id: 'oman', authority_id: 'oman-racing-evidence-network', racing_system_id: 'oman-source-led-racing-system' },
  { key: 'russia-grozny', file: 'russia-grozny.json', country_id: 'russia', authority_id: 'grozny-hippodrome-operator', racing_system_id: 'russia-grozny-thoroughbred-system' },
  { key: 'indonesia-porprov', file: 'indonesia-porprov.json', country_id: 'indonesia', authority_id: 'porprov-xv-jabar-organizer', racing_system_id: 'indonesia-porprov-xv-jabar-2026-pacuan-system' },
  { key: 'australia-victoria-flemington', file: 'australia-victoria-flemington.json', country_id: 'australia', authority_id: 'racing-victoria', racing_system_id: 'australia-victoria-flemington-thoroughbred-system' },
  { key: 'australia-victoria-mrc', file: 'australia-victoria-mrc.json', country_id: 'australia', authority_id: 'racing-victoria', racing_system_id: 'australia-victoria-mrc-thoroughbred-system' },
  { key: 'us-nj-monmouth', file: 'us-njrc/monmouth.json', country_id: 'united-states', authority_id: 'new-jersey-racing-commission', racing_system_id: 'us-nj-monmouth-thoroughbred-2026-system' },
  { key: 'us-nj-meadowlands', file: 'us-njrc/meadowlands_turf.json', country_id: 'united-states', authority_id: 'new-jersey-racing-commission', racing_system_id: 'us-nj-meadowlands-thoroughbred-turf-2026-system' },
  { key: 'us-nj-far-hills', file: 'us-njrc/far_hills_steeplechase.json', country_id: 'united-states', authority_id: 'new-jersey-racing-commission', racing_system_id: 'us-nj-far-hills-steeplechase-2026-system' },
];

const STATE_FILES = {
  canonical: 'data/generated/timetable/canonical/meetings.json',
  details: 'data/generated/timetable/canonical/meeting-details.json',
  publicList: 'data/generated/timetable/public/meeting-list.json',
  publicDetails: 'data/generated/timetable/public/meeting-details.json',
};

function arg(name, fallback = null) {
  const prefix = `--${name}=`;
  const value = process.argv.find((item) => item.startsWith(prefix));
  return value ? value.slice(prefix.length) : fallback;
}
function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}
function git(repoRoot, args) {
  return execFileSync('git', ['-C', repoRoot, ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trim();
}
function gitJson(repoRoot, ref, file) {
  return JSON.parse(git(repoRoot, ['show', `${ref}:${file}`]));
}
function recordsFromArtifact(artifact) {
  if (Array.isArray(artifact)) return artifact;
  if (Array.isArray(artifact.records)) return artifact.records;
  if (Array.isArray(artifact.candidates)) return artifact.candidates;
  if (Array.isArray(artifact.detail_candidates) || Array.isArray(artifact.schedule_candidates)) {
    return [...(artifact.schedule_candidates ?? []), ...(artifact.detail_candidates ?? [])];
  }
  return [];
}
function mapById(rows = []) { return new Map(rows.map((row) => [row.meeting_id, row])); }
function rank(value) { return RANK_INDEX.get(value) ?? -1; }
function countArray(value) { return Array.isArray(value) ? value.length : 0; }
function withoutVolatile(value) {
  if (Array.isArray(value)) return value.map(withoutVolatile);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !['freshness', 'last_checked_date', 'generated_at', 'observed_at', 'successfully_verified_at', 'attempted_at', 'checked_at'].includes(key))
    .map(([key, child]) => [key, withoutVolatile(child)]));
}
function sameSubstance(left, right) {
  return JSON.stringify(withoutVolatile(left ?? null)) === JSON.stringify(withoutVolatile(right ?? null));
}
function stateMaps(repoRoot, ref) {
  return {
    canonical: mapById(gitJson(repoRoot, ref, STATE_FILES.canonical).meetings ?? []),
    details: mapById(gitJson(repoRoot, ref, STATE_FILES.details).details ?? []),
    publicList: mapById(gitJson(repoRoot, ref, STATE_FILES.publicList).meetings ?? []),
    publicDetails: mapById(gitJson(repoRoot, ref, STATE_FILES.publicDetails).details ?? []),
  };
}
function meetingState(maps, meetingId) {
  return {
    canonical: maps.canonical.get(meetingId) ?? null,
    detail: maps.details.get(meetingId) ?? null,
    public: maps.publicList.get(meetingId) ?? null,
    public_detail: maps.publicDetails.get(meetingId) ?? null,
  };
}
function findResultSha(repoRoot, sourceHeadSha, startedAt, completedAt) {
  const started = Date.parse(startedAt);
  const completed = Date.parse(completedAt);
  if (!Number.isFinite(started) || !Number.isFinite(completed)) throw new Error('invalid run timestamps');
  const raw = git(repoRoot, ['log', '--format=%H%x1f%cI%x1f%s', `${sourceHeadSha}..HEAD`]);
  if (!raw) return sourceHeadSha;
  const candidates = raw.split('\n').map((line) => {
    const [sha, timestamp, ...subjectParts] = line.split('\x1f');
    return { sha, timestamp, subject: subjectParts.join('\x1f') };
  }).filter((row) => {
    const time = Date.parse(row.timestamp);
    return DATA_COMMIT.test(row.subject) && time >= started - 60_000 && time <= completed + 120_000;
  }).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  return candidates.at(-1)?.sha ?? sourceHeadSha;
}
function selectJapanReconciliation(artifactRoot) {
  const candidates = [
    path.join(artifactRoot, 'data/generated/timetable/japan-zero-based-30d-reconciliation.json'),
    path.join(artifactRoot, 'data/generated/timetable/japan-zero-based-3d-reconciliation.json'),
  ].filter((file) => fs.existsSync(file));
  if (!candidates.length) return null;
  return candidates.map((file) => ({ file, data: readJson(file) }))
    .sort((a, b) => String(b.data.checked_at ?? '').localeCompare(String(a.data.checked_at ?? '')))[0];
}
function countNonJapanFetchFailures(artifact, records) {
  let diagnosticCount = 0;
  if (Array.isArray(artifact.diagnostics?.fetch_failures)) diagnosticCount = artifact.diagnostics.fetch_failures.length;
  else if (Array.isArray(artifact.diagnostics?.source_failures)) diagnosticCount = artifact.diagnostics.source_failures.length;
  else if (Array.isArray(artifact.diagnostics?.source_errors)) diagnosticCount = artifact.diagnostics.source_errors.length;
  else {
    const statusCount = artifact.discovery?.detail_status_counts?.source_error;
    diagnosticCount = Number.isInteger(statusCount)
      ? statusCount
      : records.filter((row) => row?.detail_observation?.status === 'source_error').length;
  }
  const acquisitionFailed = ['network_error', 'source_error', 'fetch_failed', 'failed']
    .includes(String(artifact.acquisition_attempt?.status ?? '').toLowerCase());
  return Math.max(diagnosticCount, acquisitionFailed ? 1 : 0);
}
function countNonJapanParseFailures(artifact) {
  return countArray(artifact.diagnostics?.parse_failures) + countArray(artifact.discovery?.parse_failures);
}
function pendingFromArtifact(artifact, records) {
  const explicit = artifact.discovery?.detail_status_counts?.not_published;
  if (Number.isInteger(explicit)) return explicit;
  return records.filter((row) => ['not_published', 'details_pending'].includes(row?.detail_observation?.status)).length;
}
function summarizeMeetingIds({ ids, before, after }) {
  let changed = 0;
  let promoted = 0;
  let added = 0;
  for (const meetingId of ids) {
    const oldState = meetingState(before, meetingId);
    const newState = meetingState(after, meetingId);
    if (!sameSubstance(oldState, newState)) changed += 1;
    if (!oldState.canonical && newState.canonical) added += 1;
    if (oldState.canonical && rank(newState.canonical?.capability_rank) > rank(oldState.canonical?.capability_rank)) promoted += 1;
  }
  return { changed, unchanged: Math.max(0, ids.length - changed), promoted, added };
}

const repoRoot = path.resolve(arg('repo-root', '.'));
const artifactRoot = path.resolve(arg('artifact-root', '.'));
const output = path.resolve(arg('output', '.calendar-audit/refresh-audit-summary.json'));
const sourceRunId = arg('source-run-id');
const sourceHeadSha = arg('source-head-sha');
const runStartedAt = arg('run-started-at');
const runCompletedAt = arg('run-completed-at');
const sourceConclusion = arg('source-conclusion', 'unknown');
for (const [name, value] of Object.entries({ sourceRunId, sourceHeadSha, runStartedAt, runCompletedAt })) {
  if (!value) throw new Error(`missing required --${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)} argument`);
}

const systemArtifactDir = path.join(artifactRoot, '.calendar-unified');
const auxiliaryArtifactFiles = new Set([
  'banei-non-running.json',
  'france-letrot-non-running-health.json',
  'japan-non-running.json',
  'nar-non-running.json',
  'reviewed-public-observations.json',
]);
if (fs.existsSync(systemArtifactDir)) {
  const auditedFiles = new Set(SYSTEMS.map((config) => config.file));
  const unknownArtifactFiles = fs.readdirSync(systemArtifactDir)
    .filter((file) => file.endsWith('.json'))
    .filter((file) => !auditedFiles.has(file) && !auxiliaryArtifactFiles.has(file))
    .sort();
  if (unknownArtifactFiles.length) {
    throw new Error(`unregistered Calendar audit artifact(s): ${unknownArtifactFiles.join(', ')}. Add every production system artifact to SYSTEMS before the downstream audit can pass.`);
  }
}

const resultSha = findResultSha(repoRoot, sourceHeadSha, runStartedAt, runCompletedAt);
const before = stateMaps(repoRoot, sourceHeadSha);
const after = stateMaps(repoRoot, resultSha);
const systems = [];

const japan = selectJapanReconciliation(artifactRoot);
if (japan) {
  const byGroup = new Map();
  for (const row of japan.data.reconciliations ?? []) {
    const group = row.acquisition_group ?? 'unknown';
    if (!byGroup.has(group)) byGroup.set(group, []);
    byGroup.get(group).push(row);
  }
  for (const [group, rows] of [...byGroup.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const ids = [...new Set(rows.map((row) => row.meeting_id).filter(Boolean))];
    const state = summarizeMeetingIds({ ids, before, after });
    const outcomes = Object.fromEntries([...new Set(rows.map((row) => row.outcome))].sort()
      .map((name) => [name, rows.filter((row) => row.outcome === name).length]));
    const completionCounts = Object.fromEntries([...new Set(rows.map((row) => row.acquisition_completion))].sort()
      .map((name) => [name, rows.filter((row) => row.acquisition_completion === name).length]));
    systems.push({
      country_id: 'japan', authority_id: null, racing_system_id: null, acquisition_group: group,
      status: 'audited', checked: ids.length, ...state,
      pending: rows.filter((row) => ['pending_publication', 'retry_required', 'implementation_gap'].includes(row.acquisition_completion)).length,
      fetch_failed: Number(outcomes.acquisition_failed ?? 0),
      parse_failed: Number(outcomes.conflict ?? 0),
      raw_reconciliation: { outcomes, completion_counts: completionCounts },
    });
  }
  const sourceFailures = (japan.data.source_completeness ?? []).reduce((sum, row) => sum + Number(row.failure_count ?? 0) + Number(row.programme_failure_count ?? 0), 0);
  systems.push({
    country_id: 'japan', authority_id: null, racing_system_id: null, acquisition_group: 'source-health',
    status: japan.data.complete && japan.data.mother_set_complete ? 'complete' : 'incomplete',
    checked: japan.data.official_meeting_count ?? 0, changed: 0, unchanged: 0, promoted: 0, added: 0,
    pending: (japan.data.source_completeness ?? []).reduce((sum, row) => sum + Number(row.pending_count ?? 0) + Number(row.programme_not_published_count ?? 0), 0),
    fetch_failed: sourceFailures, parse_failed: 0,
    reconciliation_scope: japan.data.scope ?? null,
    reconciliation_checked_at: japan.data.checked_at ?? null,
    mother_set_complete: Boolean(japan.data.mother_set_complete),
  });
} else {
  systems.push({ country_id: 'japan', authority_id: null, racing_system_id: null, acquisition_group: 'all', status: 'artifact_missing', checked: 0, changed: 0, unchanged: 0, promoted: 0, added: 0, pending: 0, fetch_failed: 1, parse_failed: 0 });
}

for (const config of SYSTEMS) {
  const artifactPath = path.join(artifactRoot, '.calendar-unified', config.file);
  if (!fs.existsSync(artifactPath)) {
    systems.push({ ...config, status: 'artifact_missing', checked: 0, changed: 0, unchanged: 0, promoted: 0, added: 0, pending: 0, fetch_failed: 1, parse_failed: 0 });
    continue;
  }
  const artifact = readJson(artifactPath);
  const records = recordsFromArtifact(artifact);
  const ids = [...new Set(records.map((row) => row?.meeting_id).filter(Boolean))];
  const state = summarizeMeetingIds({ ids, before, after });
  systems.push({
    country_id: config.country_id,
    authority_id: config.authority_id,
    racing_system_id: config.racing_system_id,
    status: 'audited',
    acquisition_status: artifact.acquisition_attempt?.status ?? null,
    implementation_gap: artifact.acquisition_attempt?.status === 'implementation_gap' ||
      records.some((row) => row?.acquisition_completion?.disposition === 'implementation_gap'),
    retry_required: records.filter((row) => row?.acquisition_completion?.disposition === 'retry_required').length,
    observed_records: records.length,
    checked: ids.length,
    ...state,
    pending: pendingFromArtifact(artifact, records),
    fetch_failed: countNonJapanFetchFailures(artifact, records),
    parse_failed: countNonJapanParseFailures(artifact),
    diagnostics: {
      unknown_venues: countArray(artifact.diagnostics?.unknown_venues),
      detail_conflict: Number(artifact.discovery?.detail_status_counts?.conflict ?? 0),
      source_warnings: countArray(artifact.diagnostics?.source_warnings),
    },
  });
}

const reportRows = systems.filter((row) => row.acquisition_group !== 'source-health');
const totals = reportRows.reduce((acc, row) => {
  for (const key of ['checked', 'changed', 'unchanged', 'promoted', 'added', 'pending', 'fetch_failed', 'parse_failed']) acc[key] += Number(row[key] ?? 0);
  return acc;
}, { checked: 0, changed: 0, unchanged: 0, promoted: 0, added: 0, pending: 0, fetch_failed: 0, parse_failed: 0 });

// A successful execution is not a successful acquisition. Missing artifacts
// are distinguished from explicit failures (near runs can have narrower scope).
const acquisitionBlockers = systems.filter((row) =>
  row.status !== 'artifact_missing' && (
    row.status === 'incomplete' || row.implementation_gap ||
    (row.retry_required ?? 0) > 0 || (row.fetch_failed ?? 0) > 0 ||
    (row.parse_failed ?? 0) > 0 || (row.diagnostics?.unknown_venues ?? 0) > 0 ||
    (row.diagnostics?.detail_conflict ?? 0) > 0 ||
    (row.raw_reconciliation?.completion_counts?.retry_required ?? 0) > 0 ||
    (row.raw_reconciliation?.completion_counts?.implementation_gap ?? 0) > 0
  ));
const missingArtifacts = systems.filter((row) => row.status === 'artifact_missing');
const acquisitionHealth = {
  status: sourceConclusion !== 'success' || acquisitionBlockers.length ? 'incomplete' : 'not_verified',
  explicit_blocker_rows: acquisitionBlockers.length,
  missing_artifact_rows: missingArtifacts.length,
  implementation_gap_rows: acquisitionBlockers.filter((row) => row.implementation_gap ||
    (row.raw_reconciliation?.completion_counts?.implementation_gap ?? 0) > 0).length,
  blockers: acquisitionBlockers.map((row) => ({
    country_id: row.country_id, racing_system_id: row.racing_system_id,
    acquisition_group: row.acquisition_group ?? null,
    status: row.status, acquisition_status: row.acquisition_status ?? null,
    implementation_gap: Boolean(row.implementation_gap),
    retry_required: row.retry_required ?? row.raw_reconciliation?.completion_counts?.retry_required ?? 0,
    fetch_failed: row.fetch_failed, parse_failed: row.parse_failed,
    unknown_venues: row.diagnostics?.unknown_venues ?? 0,
    detail_conflict: row.diagnostics?.detail_conflict ?? 0,
  })),
};
const summary = {
  schema_version: 'calendar-refresh-audit-summary-v1',
  generated_at: new Date().toISOString(),
  source_run_id: String(sourceRunId),
  source_head_sha: sourceHeadSha,
  result_sha: resultSha,
  source_conclusion: sourceConclusion,
  acquisition_health: acquisitionHealth,
  run_started_at: runStartedAt,
  run_completed_at: runCompletedAt,
  semantics: {
    checked: 'Unique meeting_ids present in the source-run acquisition artifacts.',
    changed: 'Checked meeting_ids with a substantive canonical/detail/public difference from source_head_sha to result_sha; freshness-only changes are excluded.',
    unchanged: 'checked - changed.',
    promoted: 'Previously existing checked meeting_ids whose canonical capability rank increased.',
    added: 'Checked meeting_ids absent from canonical at source_head_sha and present at result_sha.',
    pending: 'Known detail publication/acquisition work still pending in the source-run artifact.',
    fetch_failed: 'Explicit source/acquisition failures represented in the source-run artifact.',
    parse_failed: 'Explicit parse/conflict failures represented in the source-run artifact.',
  },
  totals,
  systems,
};
writeJson(output, summary);
console.log(JSON.stringify({ output, source_run_id: String(sourceRunId), result_sha: resultSha, totals }));
