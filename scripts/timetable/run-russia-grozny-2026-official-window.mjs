// Historical source evidence is retained separately; this entry point is not a live collector.
import {GROZNY_COUNTRY,GROZNY_AUTHORITY,GROZNY_SYSTEM,GROZNY_SOURCE,GROZNY_ROUTE,GROZNY_TIMEZONE} from './russia-grozny-2026-source-core.mjs';
import {reportFixedDateRefreshGap} from './fixed-date-refresh-gap.mjs';
reportFixedDateRefreshGap({country_id:GROZNY_COUNTRY,authority_id:GROZNY_AUTHORITY,racing_system_id:GROZNY_SYSTEM,source_id:GROZNY_SOURCE,route_id:GROZNY_ROUTE,timezone:GROZNY_TIMEZONE});
