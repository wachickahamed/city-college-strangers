'use strict';
// Quick end-to-end test: node test.js
process.env.ADMIN_PASSWORD = 'testpass';
process.env.DATA_FILE = require('os').tmpdir() + '/ccs-test-data.json';
try { require('fs').unlinkSync(process.env.DATA_FILE); } catch (e) {}

const { server, io } = require('./server');
const { io: Client } = require('socket.io-client');
const assert = require('assert');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const once = (s, ev) => new Promise((r) => s.once(ev, r));
const ok = (m) => console.log('PASS', m);

function mk(port, id) {
  return Client('http://localhost:' + port, { auth: { clientId: id }, transports: ['websocket'] });
}

(async () => {
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  const base = 'http://localhost:' + port;

  // pages
  for (const p of ['/', '/style.css', '/app.js', '/admin', '/admin.js', '/api/online', '/healthz']) {
    const res = await fetch(base + p);
    assert.strictEqual(res.status, 200, p);
  }
  ok('pages load');

  // bad client id rejected
  const bad = mk(port, 'x');
  await once(bad, 'connect_error');
  bad.close();
  ok('bad clientId rejected');

  // match + chat
  const a = mk(port, 'aaaaaaaa-1111');
  const b = mk(port, 'bbbbbbbb-2222');
  await Promise.all([once(a, 'connect'), once(b, 'connect')]);
  a.emit('find');
  await once(a, 'waiting');
  b.emit('find');
  await Promise.all([once(a, 'matched'), once(b, 'matched')]);
  ok('two users matched');

  a.emit('msg', '  হাই   there  ');
  assert.strictEqual(await once(b, 'msg'), 'হাই there');
  b.emit('msg', 'hello');
  assert.strictEqual(await once(a, 'msg'), 'hello');
  ok('messages both ways (bangla + english, trimmed)');

  // long message is cut to 500
  a.emit('msg', 'x'.repeat(2000));
  assert.strictEqual((await once(b, 'msg')).length, 500);
  ok('long message cut to 500');

  // rate limit
  let slow = false;
  a.on('slow', () => (slow = true));
  for (let i = 0; i < 12; i++) a.emit('msg', 'spam ' + i);
  await wait(300);
  assert.ok(slow);
  ok('rate limit works');

  // report
  a.emit('report', 'abuse');
  await Promise.all([once(a, 'reported'), once(b, 'partner_left')]);
  ok('report ends chat and notifies partner');

  // admin
  let res = await fetch(base + '/admin/api/reports', { headers: { 'x-admin-password': 'nope' } });
  assert.strictEqual(res.status, 401);
  res = await fetch(base + '/admin/api/reports', { headers: { 'x-admin-password': 'testpass' } });
  const j = await res.json();
  assert.strictEqual(j.reports.length, 1);
  assert.strictEqual(j.reports[0].reason, 'abuse');
  assert.ok(j.reports[0].messages.length > 0);
  ok('admin sees report with messages; wrong password blocked');

  // reporter blocked the reported user: they must not match again
  a.emit('find');
  await once(a, 'waiting');
  b.emit('find');
  await once(b, 'waiting');
  await wait(300);
  let rematched = false;
  a.on('matched', () => (rematched = true));
  assert.ok(!rematched);
  ok('reported user is not matched again with reporter');

  // a third person matches with a waiting user
  const c = mk(port, 'cccccccc-3333');
  await once(c, 'connect');
  c.emit('find');
  await once(c, 'matched');
  ok('third user still matches normally');

  // ban from admin
  await fetch(base + '/admin/api/ban', {
    method: 'POST',
    headers: { 'x-admin-password': 'testpass', 'content-type': 'application/json' },
    body: JSON.stringify({ clientId: 'bbbbbbbb-2222', hours: 24, reportId: j.reports[0].id }),
  });
  await wait(200);
  b.emit('leave');
  b.emit('find');
  await once(b, 'banned');
  ok('banned user cannot start a chat');

  [a, b, c].forEach((s) => s.close());
  io.close();
  server.close();
  console.log('\nALL TESTS PASSED');
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
