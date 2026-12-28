// Run only against the dedicated isolated test Worker, never production.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

process.on('uncaughtException', error => {
  console.error('FAIL', error.message);
  process.exitCode = 1;
});

const base = process.argv[2];
if (!base || !new URL(base).hostname.startsWith('boop-atlas-public-api-test.')) {
  throw new Error('Pass the dedicated boop-atlas-public-api-test HTTPS URL; production writes are forbidden.');
}
const origin = 'http://127.0.0.1:4173';
const checks = [];
function pass(message) { checks.push(message); console.log('PASS', message); }
async function request(path, { body, headers = {}, method = body ? 'POST' : 'GET' } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { Origin: origin, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    const title = text.match(/<title>(.*?)<\/title>/s)?.[1]?.replace(/[^a-z0-9 .:-]/gi, '').slice(0,100) || 'non-JSON upstream response';
    throw new Error(`Upstream HTTP ${response.status}: ${title}`);
  }
  return { status: response.status, headers: response.headers, data: JSON.parse(text) };
}
const stats = async (voter) => (await request('/stats', { headers: voter ? { 'X-Boop-Voter': voter } : {} })).data;
const vote = (voterId, voted, photoId = '01-01') => request('/vote', { body: { voterId, voted, photoId } });
const event = (body) => request('/event', { body });

const baseline = await stats();
assert.equal(baseline.ok, true);
assert.equal(Object.keys(baseline.photos).length >= 180, true);
const a = randomUUID(), b = randomUUID();
assert.equal((await vote(a, true)).data.votes, baseline.photos['01-01'].votes + 1);
assert.equal((await vote(a, true)).data.votes, baseline.photos['01-01'].votes + 1);
assert.equal((await vote(b, true)).data.votes, baseline.photos['01-01'].votes + 2);
const repeats = await Promise.all(Array.from({ length: 16 }, () => vote(a, true)));
assert.ok(repeats.every(response => response.status === 200));
assert.equal((await stats()).photos['01-01'].votes, baseline.photos['01-01'].votes + 2);
assert.deepEqual((await stats(a)).myVotes, ['01-01']);
assert.deepEqual((await stats(b)).myVotes, ['01-01']);
pass('Two anonymous sessions share one persistent total; repeated and 16 concurrent desired-state votes stay unique.');
await vote(a, false);
await vote(a, false);
await vote(b, false);
assert.equal((await stats()).photos['01-01'].votes, baseline.photos['01-01'].votes);
assert.deepEqual((await stats(a)).myVotes, []);
pass('Both sessions withdraw, repeated withdrawal is idempotent, and counts return to baseline.');

const visit = { eventId: randomUUID(), type: 'visit' };
assert.equal((await event(visit)).data.counted, true);
assert.equal((await event(visit)).data.counted, false);
const single = { eventId: randomUUID(), type: 'download', photoId: '02-01' };
const concurrent = await Promise.all(Array.from({ length: 16 }, () => event(single)));
assert.ok(concurrent.every(response => response.status === 200));
assert.equal(concurrent.filter(response => response.data.counted).length, 1);
await event({ eventId: randomUUID(), type: 'download', bundle: 'jpg' });
await event({ eventId: randomUUID(), type: 'download', bundle: 'png' });
const after = await stats();
assert.equal(after.totals.visits, baseline.totals.visits + 1);
assert.equal(after.totals.singles, baseline.totals.singles + 1);
assert.equal(after.totals.jpg, baseline.totals.jpg + 1);
assert.equal(after.totals.png, baseline.totals.png + 1);
assert.equal(after.totals.downloads, baseline.totals.downloads + 3);
assert.equal(after.photos['02-01'].downloads, baseline.photos['02-01'].downloads + 1);
assert.equal((await event({ ...single, bundle: 'png', photoId: undefined })).status, 409);
pass('Visits and each download type count once; 16 concurrent same-ID download events cause exactly one increment; ID conflicts are rejected.');

assert.equal((await vote(a, true, 'not-approved')).status, 400);
assert.equal((await vote('invalid', true)).status, 400);
assert.equal((await vote(a, 'yes')).status, 400);
assert.equal((await event({ eventId: randomUUID(), type: 'preview' })).status, 400);
assert.equal((await event({ eventId: randomUUID(), type: 'download', bundle: 'exe' })).status, 400);
assert.equal((await event({ eventId: randomUUID(), type: 'visit', extra: 'ignored?' })).status, 400);
assert.equal((await request('/stats', { headers: { 'X-Boop-Voter': 'invalid' } })).status, 400);
assert.equal((await request('/vote', { body: { voterId: a, photoId: '01-01', voted: true }, headers: { Origin: 'https://example.invalid' } })).status, 403);
assert.equal((await request('/vote', { body: { voterId: a, photoId: '01-01', voted: true }, headers: { Origin: '' } })).status, 403);
assert.equal((await request('/vote', { body: { voterId: a, photoId: '01-01', voted: true }, headers: { Origin: 'https://telagod.github.io', Referer: 'https://telagod.github.io/unrelated/' } })).status, 403);
assert.equal((await request('/vote', { body: { payload: 'x'.repeat(1500) } })).status, 413);
const preflight = await request('/vote', { method: 'OPTIONS' });
assert.equal(preflight.status, 200);
assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
assert.equal((await request('/missing')).status, 404);
assert.equal((await request('/event', { method: 'GET' })).status, 405);
pass('Invalid IDs, UUIDs, actions, unknown fields, oversized bodies, wrong origins/referers and methods fail explicitly; exact-origin preflight succeeds.');

// Reads do not mutate counts or count as visits; a fresh fetch still sees persisted results.
for (let i = 0; i < 3; i++) assert.deepEqual((await stats()).totals, after.totals);
pass('Fresh reads preserve D1 totals and never count as visits, votes or downloads.');

// Reach the write limit with idempotent requests, avoiding artificial counter increments.
let limited;
for (let i = 0; i < 121; i++) {
  const response = await event(visit);
  if (response.status === 429) { limited = response; break; }
  assert.equal(response.status, 200);
  assert.equal(response.data.counted, false);
}
assert.ok(limited);
assert.equal(limited.data.error, 'rate_limited');
assert.ok(Number(limited.headers.get('retry-after')) > 0);
pass('Atomic network-source write rate limit returns 429 with Retry-After; idempotent probes never inflate totals.');
console.log(JSON.stringify({ isolatedTest: true, checks, totals: (await stats()).totals }));
