export function reportLoginQuery(search) {
  const source = new URLSearchParams(search);
  const codes = source.getAll('location');
  const query = new URLSearchParams({ report: '1' });
  if (source.has('location')) query.set('location', codes.length === 1 ? codes[0].slice(0, 80) : '');
  return '?' + query.toString();
}

export function reportDestination(search) {
  const params = new URLSearchParams(search);
  if (params.get('report') !== '1') return null;
  // Build the only supported destination locally. Never navigate to a URL supplied by the query.
  const safe = new URLSearchParams(reportLoginQuery(search));
  safe.delete('report');
  return safe.size ? '/report?' + safe.toString() : '/report';
}

export function isQrReportLogin(search) {
  const query = new URLSearchParams(search);
  return query.get('report') === '1' && query.has('location');
}
