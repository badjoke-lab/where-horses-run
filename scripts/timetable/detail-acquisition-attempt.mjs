// Attach only explicitly evaluated detail outcomes, never infer success from rank.
// The independently verified schedule remains in the record when detail fails.
export function recordDetailAcquisitionAttempt(record, { checkedAt, sourceId }) {
  const detail = record.detail_observation;
  if (!detail || !['available', 'not_published', 'source_error'].includes(detail.status)) throw new Error('unsupported detail acquisition outcome');
  const errorCode = detail.error_code ?? null;
  const status = detail.status === 'available' ? 'success'
    : detail.status === 'not_published' ? 'pending_publication'
    : /parse_failed/.test(errorCode ?? '') ? 'parser_failure'
    : /fetch_failed/.test(errorCode ?? '') ? 'network_error'
    : 'source_error';
  return { ...record, acquisition_attempt: { attempted_at: checkedAt, status, source_id: sourceId, route_id: null, error_code: status === 'success' || status === 'pending_publication' ? null : errorCode ?? 'detail_source_error' } };
}
