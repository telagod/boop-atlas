import { photos } from '../catalog.js';

const photoIds = new Set(photos.filter(photo => !photo.withdrawn).map(photo => photo.id));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const productionOrigin = 'https://telagod.github.io';

function json(body, status = 200, origin, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Vary': 'Origin',
      ...(origin ? {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Boop-Voter',
        'Access-Control-Expose-Headers': 'Retry-After',
        'Access-Control-Max-Age': '600',
      } : {}),
      ...extraHeaders,
    },
  });
}

function totals(row) {
  return {
    visits: row.visits,
    votes: row.votes,
    downloads: row.singles + row.jpg + row.png,
    singles: row.singles,
    jpg: row.jpg,
    png: row.png,
  };
}

async function hash(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function checkOrigin(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = origin === productionOrigin || (env.TEST_ORIGIN && origin === env.TEST_ORIGIN);
  if (origin && !allowed) return { error: 'origin_not_allowed' };
  if (request.method !== 'GET' && !allowed) return { error: 'origin_required' };
  const referer = request.headers.get('Referer');
  if (origin === productionOrigin && referer) {
    let url;
    try { url = new URL(referer); } catch { return { error: 'source_not_allowed' }; }
    // Browsers often send only the origin under their referrer policy.
    if (url.origin !== productionOrigin || (url.pathname !== '/' && !url.pathname.startsWith('/boop-atlas/'))) {
      return { error: 'source_not_allowed' };
    }
  }
  return { origin: allowed ? origin : undefined };
}

async function rateLimit(request, env) {
  const window = Math.floor(Date.now() / 60000);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const clientHash = await hash(`${env.RATE_SALT}:${window}:${ip}`);
  const result = await env.DB.batch([
    env.DB.prepare('DELETE FROM rate_limits WHERE window < ?').bind(window - 1),
    env.DB.prepare(`INSERT INTO rate_limits (window, client_hash, requests) VALUES (?, ?, 1)
      ON CONFLICT(window, client_hash) DO UPDATE SET requests = requests + 1 RETURNING requests`)
      .bind(window, clientHash),
  ]);
  return result[1].results[0].requests <= 120;
}

async function readStats(request, env, origin) {
  const voterId = request.headers.get('X-Boop-Voter');
  if (voterId && !uuid.test(voterId)) return json({ ok: false, error: 'invalid_voter_id' }, 400, origin);
  const statements = [
    env.DB.prepare('SELECT * FROM totals WHERE id = 1'),
    env.DB.prepare('SELECT photo_id, votes, downloads FROM photo_stats'),
  ];
  if (voterId) statements.push(env.DB.prepare('SELECT photo_id FROM votes WHERE voter_hash = ?').bind(await hash(voterId.toLowerCase())));
  const result = await env.DB.batch(statements);
  const existing = new Map(result[1].results.map(photo => [photo.photo_id, photo]));
  const values = Object.fromEntries([...photoIds].map(id => {
    const row = existing.get(id);
    return [id, { votes: row?.votes ?? 0, downloads: row?.downloads ?? 0 }];
  }));
  return json({
    ok: true,
    startedAt: result[0].results[0].started_at,
    totals: totals(result[0].results[0]),
    photos: values,
    myVotes: voterId ? result[2].results.map(row => row.photo_id).filter(id => photoIds.has(id)) : [],
  }, 200, origin);
}

async function writeVote(body, env, origin) {
  if (typeof body.voterId !== 'string' || !uuid.test(body.voterId) || typeof body.voted !== 'boolean'
    || typeof body.photoId !== 'string' || !photoIds.has(body.photoId)
    || Object.keys(body).some(key => !['voterId', 'voted', 'photoId'].includes(key))) {
    return json({ ok: false, error: 'invalid_vote' }, 400, origin);
  }
  const voterHash = await hash(body.voterId.toLowerCase());
  const mutation = body.voted
    ? env.DB.prepare('INSERT OR IGNORE INTO votes (photo_id, voter_hash) VALUES (?, ?)')
    : env.DB.prepare('DELETE FROM votes WHERE photo_id = ? AND voter_hash = ?');
  const result = await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO photo_stats (photo_id) VALUES (?)').bind(body.photoId),
    mutation.bind(body.photoId, voterHash),
    env.DB.prepare('SELECT votes FROM photo_stats WHERE photo_id = ?').bind(body.photoId),
  ]);
  return json({ ok: true, photoId: body.photoId, voted: body.voted, votes: result[2].results[0].votes }, 200, origin);
}

async function writeEvent(body, env, origin) {
  const isVisit = body.type === 'visit' && body.photoId === undefined && body.bundle === undefined;
  const isSingle = body.type === 'download' && typeof body.photoId === 'string' && photoIds.has(body.photoId) && body.bundle === undefined;
  const isBundle = body.type === 'download' && body.photoId === undefined && ['jpg', 'png'].includes(body.bundle);
  if (typeof body.eventId !== 'string' || !uuid.test(body.eventId) || !(isVisit || isSingle || isBundle)
    || Object.keys(body).some(key => !['eventId', 'type', 'photoId', 'bundle'].includes(key))) {
    return json({ ok: false, error: 'invalid_event' }, 400, origin);
  }
  const kind = isVisit ? 'visit' : isSingle ? 'single' : body.bundle;
  const photoId = isSingle ? body.photoId : null;
  const statements = [];
  if (isSingle) statements.push(env.DB.prepare('INSERT OR IGNORE INTO photo_stats (photo_id) VALUES (?)').bind(photoId));
  const insertIndex = statements.length;
  statements.push(
    env.DB.prepare('INSERT OR IGNORE INTO events (event_id, kind, photo_id) VALUES (?, ?, ?) RETURNING event_id').bind(body.eventId.toLowerCase(), kind, photoId),
    env.DB.prepare('SELECT kind, photo_id FROM events WHERE event_id = ?').bind(body.eventId.toLowerCase()),
    env.DB.prepare('SELECT * FROM totals WHERE id = 1'),
  );
  if (isSingle) statements.push(env.DB.prepare('SELECT downloads FROM photo_stats WHERE photo_id = ?').bind(photoId));
  const result = await env.DB.batch(statements);
  const stored = result[insertIndex + 1].results[0];
  if (stored.kind !== kind || stored.photo_id !== photoId) return json({ ok: false, error: 'event_id_conflict' }, 409, origin);
  return json({
    ok: true,
    counted: result[insertIndex].results.length === 1,
    totals: totals(result[insertIndex + 2].results[0]),
    ...(isSingle ? { photo: { id: photoId, downloads: result[insertIndex + 3].results[0].downloads } } : {}),
  }, 200, origin);
}

export default {
  async fetch(request, env) {
    let origin;
    try {
      const source = checkOrigin(request, env);
      if (source.error) return json({ ok: false, error: source.error }, 403);
      origin = source.origin;
      const path = new URL(request.url).pathname;
      if (!['/stats', '/vote', '/event'].includes(path)) return json({ ok: false, error: 'not_found' }, 404, origin);
      if (request.method === 'OPTIONS') return json({ ok: true }, 200, origin);
      if (path === '/stats' && request.method === 'GET') return await readStats(request, env, origin);
      if (!['/vote', '/event'].includes(path) || request.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405, origin, { Allow: path === '/stats' ? 'GET, OPTIONS' : 'POST, OPTIONS' });
      if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return json({ ok: false, error: 'json_required' }, 415, origin);
      if (Number(request.headers.get('Content-Length')) > 1024) return json({ ok: false, error: 'body_too_large' }, 413, origin);
      const reader = request.body?.getReader();
      const chunks = [];
      let size = 0;
      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 1024) {
            await reader.cancel();
            return json({ ok: false, error: 'body_too_large' }, 413, origin);
          }
          chunks.push(value);
        }
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      const text = new TextDecoder().decode(bytes);
      let body;
      try { body = JSON.parse(text); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ ok: false, error: 'invalid_body' }, 400, origin);
      if (!await rateLimit(request, env)) return json({ ok: false, error: 'rate_limited' }, 429, origin, { 'Retry-After': String(60 - Math.floor(Date.now() / 1000) % 60) });
      return path === '/vote' ? await writeVote(body, env, origin) : await writeEvent(body, env, origin);
    } catch {
      // Never return infrastructure errors, request bodies, or visitor identifiers.
      return json({ ok: false, error: 'service_unavailable' }, 503, origin);
    }
  },
};
