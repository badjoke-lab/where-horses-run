// Attach only explicitly evaluated detail outcomes, never infer success from rank.
// The independently verified schedule remains in the record when detail fails.
export function recordDetailAcquisitionAttempt(record, { checkedAt, sourceId }) {
  const detail = record.detail_observation;
  if (!detail || !['available', 'not_published', 'source_error', 'unsupported', 'not_applicable', 'conflict'].includes(detail.status)) throw new Error('unsupported detail acquisition outcome');
  const errorCode = detail.error_code ?? null;
  const status = detail.status === 'available' ? 'success'
    : detail.status === 'not_published' ? 'pending_publication'
    : detail.status === 'unsupported' ? 'implementation_gap'
    : detail.status === 'not_applicable' ? 'not_applicable'
    : detail.status === 'conflict' || /parse_failed|invalid_json/.test(errorCode ?? '') ? 'parser_failure'
    : /fetch_failed|timeout/.test(errorCode ?? '') ? 'network_error'
    : 'source_error';
  return { ...record, acquisition_attempt: { attempted_at: checkedAt, status, source_id: sourceId, route_id: null, error_code: ['success', 'pending_publication', 'not_applicable'].includes(status) ? null : errorCode ?? (status === 'implementation_gap' ? 'detail_route_unsupported' : 'detail_source_error') } };
}

// ERA pending requires positive publication evidence, not merely a failed child process.
export function classifyEraDetailOutcome(detail, childStatus) {
  if (detail?.presence_observation?.state === 'confirmed_non_running') return { status: 'not_applicable' };
  if (childStatus !== 'success') return { status: 'source_error', error_code: 'era_detail_' + childStatus };
  if (!detail || (detail.source_errors ?? []).length > 0) return { status: 'source_error', error_code: 'era_detail_source_error' };
  if (['B', 'B+', 'A', 'A+'].includes(detail.classification?.rank)) return { status: 'available', evaluated_capability_rank: 'A' };
  if (detail.publication_status === 'not_published') return { status: 'not_published' };
  return { status: 'source_error', error_code: 'era_detail_no_usable_evidence' };
}
