const MAX_BODY = 32 * 1024;

function reply(response, status, data) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'
  });
  response.end(data === undefined ? undefined : JSON.stringify(data));
}

// The demo server binds to loopback. Each server owns an in-memory test store.
export function createCasebookApi() {
  const records = new Map();
  return async (request, response) => {
    const { pathname, searchParams } = new URL(request.url, 'http://127.0.0.1');
    const match = pathname.match(/^\/casebook-api\/([a-zA-Z0-9_-]{1,100})$/);
    if (!match) return reply(response, 404, { error: 'Unknown fixture endpoint' });
    const id = match[1];
    const origin = request.headers.origin;
    if (origin && origin !== `http://${request.headers.host}`) return reply(response, 403, { error: 'Unexpected origin' });

    if (request.method === 'GET') {
      if (!records.has(id)) return reply(response, 404, { error: 'Test record not found' });
      return reply(response, 200, records.get(id));
    }
    if (request.method === 'DELETE') {
      records.delete(id);
      return reply(response, 204);
    }
    if (request.method !== 'PUT') return reply(response, 405, { error: 'Expected GET, PUT or DELETE' });
    if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
      return reply(response, 415, { error: 'Expected application/json' });
    }

    const chunks = [];
    let size = 0;
    try {
      for await (const chunk of request) {
        size += chunk.length;
        if (size <= MAX_BODY) chunks.push(chunk);
      }
      if (size > MAX_BODY) return reply(response, 413, { error: 'Fixture request is too large' });
      const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return reply(response, 400, { error: 'Expected a JSON object' });
      }
      const contract = searchParams.get('contract');
      if (contract === 'split-name' && (typeof data.familyName !== 'string' || !data.familyName.trim())) {
        return reply(response, 400, { error: 'Family name is required by the legacy profile API' });
      }
      if (contract === 'display-name' && (typeof data.displayName !== 'string' || !data.displayName.trim())) {
        return reply(response, 400, { error: 'Display name is required' });
      }
      if (['legacy-text-rewrite', 'unicode-text-broken'].includes(contract) && typeof data.text === 'string') {
        data.text = data.text.replace(/[\u{10000}-\u{10FFFF}]/gu, '');
      }
      if (records.size >= 1000 && !records.has(id)) return reply(response, 507, { error: 'Fixture storage is full' });
      records.set(id, data);
      return reply(response, 200, data);
    } catch {
      if (!response.destroyed) reply(response, 400, { error: 'Invalid fixture request' });
    }
  };
}
