// Historical source evidence is retained separately; this entry point is not a live collector.
import {PORPROV_IDENTITY as ID} from './indonesia-porprov-2026-c-source-core.mjs';
import {reportFixedDateRefreshGap} from './fixed-date-refresh-gap.mjs';
reportFixedDateRefreshGap({country_id:ID.country,authority_id:ID.authority,racing_system_id:ID.system,source_id:ID.source,route_id:ID.route,timezone:ID.timezone});
