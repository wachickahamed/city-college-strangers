'use strict';

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// ---------- Settings ----------
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const MAX_LEN = 500; // max characters per message
const REASONS = ['spam', 'bot', 'abuse', 'underage'];
const AUTO_BAN_REPORTERS = 3; // this many different people report -> temporary ban
const AUTO_BAN_HOURS = 2;
const REPORT_KEEP_MS = 14 * 24 * 3600 * 1000; // delete reports after 14 days
const CLIENT_ID_RE = /^[A-Za-z0-9-]{8,64}$/;

// ---------- Saved data (reports + bans only; chats are never saved) ----------
let data = { reports: [], bans: {} };
try {
  data = Object.assign(data, JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
} catch (e) {
  /* first run, no file yet */
}
let saveTimer = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    fs.writeFile(DATA_FILE, JSON.stringify(data), () => {});
  }, 500);
}

// ---------- App + socket server ----------
const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 4096,
  pingInterval: 20000,
  pingTimeout: 20000,
  allowRequest: (req, cb) => {
    const origin = req.headers.origin;
    if (!origin) return cb(null, true);
    try {
      cb(null, new URL(origin).host === req.headers.host);
    } catch (e) {
      cb(null, false);
    }
  },
});

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'none'"
  );
  next();
});

// ---------- Live state (memory only) ----------
const users = new Map(); // socket.id -> { clientId, room, times }
const queue = []; // socket ids waiting for a partner
const rooms = new Map(); // roomId -> { a, b, msgs: [] }
const blocks = new Map(); // clientId -> Set(clientId)
const reportersByTarget = new Map(); // clientId -> Set(clientId of reporters)

function isBanned(clientId) {
  const until = data.bans[clientId];
  if (!until) return false;
  if (until <= Date.now()) {
    delete data.bans[clientId];
    save();
    return false;
  }
  return true;
}

function removeFromQueue(sid) {
  const i = queue.indexOf(sid);
  if (i !== -1) queue.splice(i, 1);
}

function partnerOf(room, sid) {
  return room.a === sid ? room.b : room.a;
}

function endRoom(roomId, leaverId) {
  const room = rooms.get(roomId);
  if (!room) return;
  rooms.delete(roomId); // chat is deleted from memory here
  for (const sid of [room.a, room.b]) {
    const u = users.get(sid);
    if (u) u.room = null;
    if (sid !== leaverId) io.to(sid).emit('partner_left');
  }
}

function blockPair(aClient, bClient) {
  if (!blocks.has(aClient)) blocks.set(aClient, new Set());
  blocks.get(aClient).add(bClient);
}

function findPartner(sid) {
  const me = users.get(sid);
  for (let i = 0; i < queue.length; i++) {
    const oid = queue[i];
    if (oid === sid) continue;
    const o = users.get(oid);
    if (!o) continue;
    if (o.clientId === me.clientId) continue; // same person, two tabs
    if (blocks.get(me.clientId)?.has(o.clientId)) continue;
    if (blocks.get(o.clientId)?.has(me.clientId)) continue;
    queue.splice(i, 1);
    return oid;
  }
  return null;
}

function banClient(clientId, hours) {
  data.bans[clientId] = Date.now() + hours * 3600 * 1000;
  save();
  for (const [sid, u] of users) {
    if (u.clientId !== clientId) continue;
    removeFromQueue(sid);
    if (u.room) endRoom(u.room, sid);
    io.to(sid).emit('banned', { until: data.bans[clientId] });
  }
}

// ---------- Socket events ----------
io.use((socket, next) => {
  const id = socket.handshake.auth && socket.handshake.auth.clientId;
  if (typeof id !== 'string' || !CLIENT_ID_RE.test(id)) return next(new Error('bad client'));
  socket.data.clientId = id;
  next();
});

io.on('connection', (socket) => {
  users.set(socket.id, { clientId: socket.data.clientId, room: null, times: [] });
  socket.emit('online', users.size);

  socket.on('find', () => {
    const u = users.get(socket.id);
    if (!u || u.room) return;
    if (isBanned(u.clientId)) return socket.emit('banned', { until: data.bans[u.clientId] });
    removeFromQueue(socket.id);
    const pid = findPartner(socket.id);
    if (!pid) {
      queue.push(socket.id);
      socket.emit('waiting');
      return;
    }
    const roomId = crypto.randomBytes(8).toString('hex');
    rooms.set(roomId, { a: pid, b: socket.id, msgs: [] });
    users.get(pid).room = roomId;
    u.room = roomId;
    io.to(pid).emit('matched');
    socket.emit('matched');
  });

  socket.on('cancel', () => removeFromQueue(socket.id));

  socket.on('msg', (text) => {
    const u = users.get(socket.id);
    if (!u || !u.room || typeof text !== 'string') return;
    text = text.replace(/\s+/g, ' ').trim().slice(0, MAX_LEN);
    if (!text) return;
    const now = Date.now();
    u.times = u.times.filter((t) => now - t < 5000);
    if (u.times.length >= 8) return socket.emit('slow');
    u.times.push(now);
    const room = rooms.get(u.room);
    if (!room) return;
    room.msgs.push({ s: socket.id, t: now, text });
    if (room.msgs.length > 40) room.msgs.shift();
    io.to(partnerOf(room, socket.id)).emit('msg', text);
  });

  socket.on('typing', (on) => {
    const u = users.get(socket.id);
    if (!u || !u.room) return;
    const room = rooms.get(u.room);
    if (room) io.to(partnerOf(room, socket.id)).emit('typing', !!on);
  });

  socket.on('leave', () => {
    const u = users.get(socket.id);
    if (u && u.room) endRoom(u.room, socket.id);
  });

  socket.on('block', () => {
    const u = users.get(socket.id);
    if (!u || !u.room) return;
    const room = rooms.get(u.room);
    const p = room && users.get(partnerOf(room, socket.id));
    if (p) blockPair(u.clientId, p.clientId);
    endRoom(u.room, socket.id);
    socket.emit('blocked');
  });

  socket.on('report', (reason) => {
    const u = users.get(socket.id);
    if (!u || !u.room || !REASONS.includes(reason)) return;
    const room = rooms.get(u.room);
    if (!room) return;
    const p = users.get(partnerOf(room, socket.id));
    data.reports.push({
      id: crypto.randomBytes(6).toString('hex'),
      time: Date.now(),
      reason,
      reporter: u.clientId,
      reported: p ? p.clientId : null,
      messages: room.msgs.map((m) => ({
        who: m.s === socket.id ? 'reporter' : 'reported',
        t: m.t,
        text: m.text,
      })),
    });
    if (p) {
      blockPair(u.clientId, p.clientId);
      if (!reportersByTarget.has(p.clientId)) reportersByTarget.set(p.clientId, new Set());
      const set = reportersByTarget.get(p.clientId);
      set.add(u.clientId);
      if (set.size >= AUTO_BAN_REPORTERS) {
        reportersByTarget.delete(p.clientId);
        banClient(p.clientId, AUTO_BAN_HOURS);
      }
    }
    save();
    endRoom(u.room, socket.id);
    socket.emit('reported');
  });

  socket.on('disconnect', () => {
    const u = users.get(socket.id);
    removeFromQueue(socket.id);
    if (u && u.room) endRoom(u.room, socket.id);
    users.delete(socket.id);
  });
});

setInterval(() => io.emit('online', users.size), 5000);

// Clean up old reports and expired bans every hour
setInterval(() => {
  const now = Date.now();
  data.reports = data.reports.filter((r) => now - r.time < REPORT_KEEP_MS);
  for (const k of Object.keys(data.bans)) if (data.bans[k] <= now) delete data.bans[k];
  save();
}, 3600 * 1000).unref();

// ---------- Admin API (password in header) ----------
const failed = new Map(); // ip -> { n, t }
function adminAuth(req, res, next) {
  if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'Admin is off: set ADMIN_PASSWORD' });
  const f = failed.get(req.ip) || { n: 0, t: 0 };
  const fresh = Date.now() - f.t < 15 * 60 * 1000;
  if (fresh && f.n >= 10) return res.status(429).json({ error: 'Too many tries. Wait 15 minutes.' });
  const given = crypto.createHash('sha256').update(String(req.get('x-admin-password') || '')).digest();
  const real = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
  if (!crypto.timingSafeEqual(given, real)) {
    failed.set(req.ip, { n: (fresh ? f.n : 0) + 1, t: Date.now() });
    return res.status(401).json({ error: 'Wrong password' });
  }
  failed.delete(req.ip);
  next();
}

app.use('/admin/api', express.json({ limit: '2kb' }), adminAuth);

app.get('/admin/api/reports', (req, res) => {
  res.json({
    online: users.size,
    waiting: queue.length,
    activeBans: Object.keys(data.bans).filter((k) => data.bans[k] > Date.now()).length,
    reports: data.reports.slice().sort((a, b) => b.time - a.time),
  });
});

app.post('/admin/api/ban', (req, res) => {
  const { clientId, hours, reportId } = req.body || {};
  if (typeof clientId !== 'string' || !CLIENT_ID_RE.test(clientId)) return res.status(400).json({ error: 'bad clientId' });
  const h = Math.min(Math.max(Number(hours) || 24, 1), 24 * 365);
  banClient(clientId, h);
  if (reportId) data.reports = data.reports.filter((r) => r.id !== reportId);
  save();
  res.json({ ok: true });
});

app.post('/admin/api/dismiss', (req, res) => {
  const { reportId } = req.body || {};
  data.reports = data.reports.filter((r) => r.id !== reportId);
  save();
  res.json({ ok: true });
});

// ---------- Pages ----------
app.get('/healthz', (req, res) => res.send('ok'));
app.get('/api/online', (req, res) => res.json({ online: users.size }));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.use(
  express.static(path.join(__dirname, 'public'), {
    setHeaders: (res, p) => {
      if (p.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    },
  })
);

if (require.main === module) {
  server.listen(PORT, () => {
    console.log('City College Strangers running on port ' + PORT);
    if (!ADMIN_PASSWORD) console.log('NOTE: ADMIN_PASSWORD is not set, so /admin is turned off.');
  });
}

module.exports = { server, io };
