/**
 * Outbound request security: DNS pinning, redirect credential handling,
 * IPv6 address classification and transport behaviour.
 */
import assert from 'assert/strict';
import dns from 'dns/promises';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import zlib from 'zlib';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-outbound-'));
process.env.DATA_DIR = dataDir;

const { validateOutboundUrl, assertSafeResolvedIp } = await import('../src/security.js');
const { safeRequest } = await import('../src/safeRequest.js');

const servers = [];
async function serve(handler) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  return server.address().port;
}
const local = { allowLoopback: true };
const realLookup = dns.lookup;
let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } finally {
    dns.lookup = realLookup;
  }
}

console.log('=== Moonlit Anime — Outbound Request Security ===\n');

await test('IPv6 spellings of blocked IPv4 targets are rejected', () => {
  for (const host of [
    '[::ffff:169.254.169.254]',
    '[::ffff:a9fe:a9fe]',
    '[0:0:0:0:0:ffff:7f00:1]',
    '[::7f00:1]',
    '[64:ff9b::a9fe:a9fe]',
    '[2002:a9fe:a9fe::1]',
    '[0::1]',
    'metadata.google.internal.',
  ]) {
    assert.throws(() => validateOutboundUrl(`http://${host}/`, 'url', { allowLoopback: false }), /Blocked/, host);
  }
  assert.throws(() => assertSafeResolvedIp('fd00:ec2:0::254'), /Blocked/);
  assert.equal(assertSafeResolvedIp('2606:4700::1111'), '2606:4700:0:0:0:0:0:1111');
  assert.equal(assertSafeResolvedIp('::ffff:192.168.1.5', 'url', { allowPrivateLan: true }), '192.168.1.5');
});

await test('DNS is resolved once and the socket uses exactly the validated answer', async () => {
  let hostHeader = '';
  const port = await serve((req, res) => {
    hostHeader = req.headers.host;
    res.end('ok');
  });
  let calls = 0;
  // Rebinding resolver: safe on the first answer, cloud metadata on every later one.
  dns.lookup = async () => [{ address: ++calls === 1 ? '127.0.0.1' : '169.254.169.254', family: 4 }];
  const res = await safeRequest(`http://rebind.test:${port}/`, { ssrfOptions: local });
  assert.equal(res.text, 'ok');
  assert.equal(calls, 1);
  assert.equal(hostHeader, `rebind.test:${port}`);
});

await test('A blocked answer anywhere in the record set stops the connection', async () => {
  dns.lookup = async () => [
    { address: '93.184.216.34', family: 4 },
    { address: '169.254.169.254', family: 4 },
  ];
  await assert.rejects(safeRequest('http://mixed.test/'), /Blocked/);
});

await test('Each redirect hop is revalidated at connect time', async () => {
  const port = await serve((req, res) => res.writeHead(302, { Location: 'http://evil.test/' }).end());
  dns.lookup = async (host) => [{ address: host === 'evil.test' ? '169.254.169.254' : '127.0.0.1', family: 4 }];
  await assert.rejects(safeRequest(`http://ok.test:${port}/`, { ssrfOptions: local }), /Blocked/);
});

await test('Cross-origin redirects drop credentials; same-origin redirects keep them', async () => {
  const seen = [];
  const record = (req, res) => {
    seen.push(req.headers);
    res.end('done');
  };
  const other = await serve(record);
  const port = await serve((req, res) => {
    if (req.url === '/away') return res.writeHead(302, { Location: `http://127.0.0.1:${other}/` }).end();
    if (req.url === '/near') return res.writeHead(307, { Location: '/here' }).end();
    if (req.url === '/post') return res.writeHead(307, { Location: `http://127.0.0.1:${other}/` }).end();
    return record(req, res);
  });
  const headers = { 'X-Api-Key': 'k', 'X-Plex-Token': 't', Authorization: 'Bearer b', Cookie: 'SID=1' };
  const base = `http://127.0.0.1:${port}`;
  await safeRequest(`${base}/away`, { headers, ssrfOptions: local });
  for (const name of ['x-api-key', 'x-plex-token', 'authorization', 'cookie']) assert.equal(seen[0][name], undefined);
  await safeRequest(`${base}/near`, { headers, ssrfOptions: local });
  assert.equal(seen[1]['x-api-key'], 'k');
  await assert.rejects(
    safeRequest(`${base}/post`, { method: 'POST', body: 'password=p', ssrfOptions: local }),
    /Blocked redirect/
  );
  assert.equal(seen.length, 2);
});

await test('Compressed responses, form bodies, size cap and total deadline', async () => {
  const port = await serve((req, res) => {
    if (req.url === '/gzip') return res.writeHead(200, { 'Content-Encoding': 'gzip' }).end(zlib.gzipSync('x'.repeat(5000)));
    if (req.url === '/slow') {
      const tick = setInterval(() => res.write('.'), 30);
      return res.on('close', () => clearInterval(tick));
    }
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => res.end(`${req.headers['content-type']}|${body}`));
  });
  const base = `http://127.0.0.1:${port}`;
  const opts = { ssrfOptions: local };
  assert.equal((await safeRequest(`${base}/gzip`, opts)).text.length, 5000);
  await assert.rejects(safeRequest(`${base}/gzip`, { ...opts, maxBytes: 1000 }), /exceeds 1000 bytes/);
  await assert.rejects(safeRequest(`${base}/slow`, { ...opts, timeoutMs: 200 }), /timed out/);
  const form = await safeRequest(`${base}/form`, { ...opts, method: 'POST', body: new URLSearchParams({ a: 'b c' }) });
  assert.equal(form.text, 'application/x-www-form-urlencoded;charset=UTF-8|a=b+c');
});

for (const server of servers) {
  server.closeAllConnections();
  server.close();
}
try {
  const { default: db } = await import('../src/db/adapter.js');
  await db.close?.();
} catch {
  // ignore
}
try {
  fs.rmSync(dataDir, { recursive: true, force: true });
} catch {
  // Windows may release SQLite file handle on process exit
}
console.log(`\nALL ${passed}/6 OUTBOUND SECURITY TESTS PASSED!`);
