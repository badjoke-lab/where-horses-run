import fs from 'node:fs';
import assert from 'node:assert/strict';
import { isPublishableRacecourseMapLocation } from '../src/lib/racecourseMapLocationPolicy.mjs';

const meetingList = JSON.parse(
  fs.readFileSync('data/generated/timetable/public/meeting-list.json', 'utf8')
);
const registry = JSON.parse(
  fs.readFileSync('data/static/racecourse-locations-v1.json', 'utf8')
);

assert.equal(
  meetingList.schema_version,
  'public-timetable-meeting-list-v0',
  'unexpected public Calendar meeting-list schema'
);
assert(Array.isArray(meetingList.meetings), 'public meeting list must contain meetings[]');
assert(Array.isArray(registry.locations), 'racecourse location registry must contain locations[]');
assert(meetingList.meetings.length > 0, 'public Calendar meeting list must not be empty');

assert.equal(registry.schema_version, 'racecourse-locations-v1', 'unexpected location registry schema');
const ids = new Set();
for (const entry of registry.locations) {
  assert(typeof entry?.id === 'string' && entry.id.trim(), 'location entry must have an id');
  assert(!ids.has(entry.id), `duplicate location id: ${entry.id}`);
  ids.add(entry.id);
}
for (const meeting of meetingList.meetings) {
  assert(typeof meeting?.racecourse_id === 'string' && meeting.racecourse_id.trim(), 'meeting must have a racecourse_id');
}
const publishableIds = new Set(
  registry.locations
    .filter((entry) => isPublishableRacecourseMapLocation(entry))
    .map((entry) => entry.id)
);

const canonicalLocationId = (racecourseId) =>
  racecourseId === 'hipodromo-chile-racecourse' ? 'hipodromo-chile' : racecourseId;

const publicRacecourseIds = [...new Set(
  meetingList.meetings
    .map((meeting) => meeting.racecourse_id)
    .filter((racecourseId) => typeof racecourseId === 'string' && racecourseId.trim() !== '')
)].sort();

assert(publicRacecourseIds.length > 0, 'public Calendar must expose at least one racecourse_id');

const missing = publicRacecourseIds
  .filter((racecourseId) => !publishableIds.has(canonicalLocationId(racecourseId)))
  .sort();

if (missing.length > 0) {
  const countryByRacecourse = new Map();
  for (const meeting of meetingList.meetings) {
    if (!missing.includes(meeting.racecourse_id)) continue;
    if (!countryByRacecourse.has(meeting.racecourse_id)) {
      countryByRacecourse.set(meeting.racecourse_id, new Set());
    }
    countryByRacecourse.get(meeting.racecourse_id).add(meeting.country_id ?? 'unknown');
  }

  const detail = missing
    .map((racecourseId) => {
      const countries = [...(countryByRacecourse.get(racecourseId) ?? [])].sort().join(',');
      return `${racecourseId} [${countries}]`;
    })
    .join(', ');

  // A missing reviewed location is a map coverage gap, not invalid meeting evidence.
  // Keep the default refresh/build path non-blocking only for this class of gap.
  const gaps = missing.map(racecourse_id => ({
    racecourse_id,
    country_ids: [...(countryByRacecourse.get(racecourse_id) ?? [])].sort(),
    meeting_count: meetingList.meetings.filter(m => m.racecourse_id === racecourse_id).length,
  }));
  console.log('PUBLIC_CALENDAR_MAP_COVERAGE:', JSON.stringify({
    status: 'incomplete', meeting_count: meetingList.meetings.length,
    racecourse_count: publicRacecourseIds.length, missing_count: gaps.length, gaps,
  }));
  const message = `public Calendar map coverage incomplete: ${missing.length} racecourse(s) missing publishable location: ${detail}`;
  if (process.argv.includes('--strict')) {
    assert.fail(message);
  }
  console.warn(`::warning title=Calendar map coverage::${message}`);
  console.log('PUBLIC_CALENDAR_MAP_PARITY: incomplete (meeting persistence may continue; no coordinates inferred)');
} else {
console.log(
  `PUBLIC_CALENDAR_MAP_PARITY: pass (${meetingList.meetings.length} meetings, ${publicRacecourseIds.length} racecourses, ${publishableIds.size} publishable locations)`
);
}
