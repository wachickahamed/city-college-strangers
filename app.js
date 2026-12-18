(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const home = $('home'), chat = $('chat');
  const agree = $('agree'), startBtn = $('startBtn'), homeNote = $('homeNote');
  const statusEl = $('status'), dot = $('dot');
  const nextBtn = $('nextBtn'), reportBtn = $('reportBtn'), blockBtn = $('blockBtn');
  const log = $('log'), typingEl = $('typing');
  const form = $('form'), input = $('input'), sendBtn = $('sendBtn');
  const reportDlg = $('reportDlg'), reportForm = $('reportForm');

  // ---- anonymous id (only used so Block and ban work; not tied to you) ----
  function makeId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    const a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  let clientId = null;
  try { clientId = localStorage.getItem('ccs_id'); } catch (e) {}
  if (!clientId) {
    clientId = makeId();
    try { localStorage.setItem('ccs_id', clientId); } catch (e) {}
  }

  // remember the 18+ tick on this phone
  try { if (localStorage.getItem('ccs_agree') === '1') { agree.checked = true; startBtn.disabled = false; } } catch (e) {}
  agree.addEventListener('change', () => {
    startBtn.disabled = !agree.checked;
    try { localStorage.setItem('ccs_agree', agree.checked ? '1' : '0'); } catch (e) {}
  });

  let socket = null;
  let state = 'home'; // home | waiting | chat | ended | banned
  let lastTypingSent = 0;

  function addMsg(kind, text) {
    const d = document.createElement('div');
    d.className = 'msg ' + kind;
    d.textContent = text;
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
  }

  function setState(s, text) {
    state = s;
    const chatting = s === 'chat';
    input.disabled = !chatting;
    sendBtn.disabled = !chatting;
    reportBtn.disabled = !chatting;
    blockBtn.disabled = !chatting;
    typingEl.classList.add('hidden');
    dot.className = 'dot' + (chatting ? ' on' : s === 'waiting' ? ' wait' : '');
    if (s === 'waiting') { statusEl.textContent = 'কাউকে খোঁজা হচ্ছে… · Looking…'; nextBtn.textContent = 'Back'; }
    if (s === 'chat') { statusEl.textContent = 'অচেনা কেউ · Stranger'; nextBtn.textContent = 'Next'; }
    if (s === 'ended') { statusEl.textContent = text || 'চ্যাট শেষ · Chat ended'; nextBtn.textContent = 'New chat'; }
    if (s === 'banned') { statusEl.textContent = text || 'Banned'; nextBtn.textContent = 'Home'; }
    if (chatting) input.focus();
  }

  function showHome(note) {
    chat.classList.add('hidden');
    home.classList.remove('hidden');
    if (note) { homeNote.textContent = note; homeNote.classList.remove('hidden'); }
    else homeNote.classList.add('hidden');
  }

  function connect() {
    if (socket) return;
    socket = io({ auth: { clientId } });

    socket.on('connect', () => {
      if (state === 'waiting' || state === 'home') {
        socket.emit('find');
        setState('waiting');
      }
    });
    socket.on('connect_error', () => {
      if (state !== 'banned') {
        setState('ended', 'সংযোগ নেই · No connection');
      }
    });
    socket.on('disconnect', () => {
      if (state === 'chat' || state === 'waiting') {
        addMsg('sys', 'সংযোগ কেটে গেছে। আবার চেষ্টা করো। · Connection lost.');
        setState('ended', 'সংযোগ কেটে গেছে · Disconnected');
      }
    });
    socket.on('online', (n) => {
      $('onlineHome').textContent = n > 1 ? n + ' জন অনলাইন · ' + n + ' online' : '';
    });
    socket.on('waiting', () => setState('waiting'));
    socket.on('matched', () => {
      log.textContent = '';
      setState('chat');
      addMsg('sys', 'একজন অচেনা মানুষ যুক্ত হয়েছে। হাই বলো! · You are connected. Say hi!');
    });
    socket.on('msg', (t) => { typingEl.classList.add('hidden'); addMsg('them', t); });
    socket.on('typing', (on) => { if (state === 'chat') typingEl.classList.toggle('hidden', !on); });
    socket.on('slow', () => addMsg('sys', 'একটু ধীরে লেখো। · Slow down a little.'));
    socket.on('partner_left', () => {
      if (state !== 'chat') return;
      addMsg('sys', 'অন্যজন চলে গেছে। · The stranger left.');
      setState('ended');
    });
    socket.on('blocked', () => {
      addMsg('sys', 'ব্লক করা হয়েছে, এই মানুষের সাথে আর মিলবে না। · Blocked.');
      setState('ended');
    });
    socket.on('reported', () => {
      addMsg('sys', 'Report পাঠানো হয়েছে, ধন্যবাদ। · Thanks, your report was sent.');
      setState('ended');
    });
    socket.on('banned', (info) => {
      const until = info && info.until ? new Date(info.until) : null;
      const msg = until
        ? 'তোমাকে সাময়িক ban করা হয়েছে। ' + until.toLocaleString() + ' পর্যন্ত। · Banned until then.'
        : 'তোমাকে ban করা হয়েছে। · You are banned.';
      addMsg('sys', msg);
      setState('banned', 'Banned');
    });
  }

  // ---- buttons ----
  startBtn.addEventListener('click', () => {
    if (!agree.checked) return;
    home.classList.add('hidden');
    chat.classList.remove('hidden');
    log.textContent = '';
    setState('waiting');
    if (!socket) connect();
    else socket.emit('find');
  });

  nextBtn.addEventListener('click', () => {
    if (state === 'chat') {
      if (!window.confirm('এই চ্যাট ছেড়ে নতুন কারও সাথে কথা বলবে? · Leave and find someone new?')) return;
      socket.emit('leave');
      log.textContent = '';
      socket.emit('find');
      setState('waiting');
    } else if (state === 'waiting') {
      socket.emit('cancel');
      showHome();
      setState('home');
    } else if (state === 'ended') {
      log.textContent = '';
      if (socket && socket.connected) { socket.emit('find'); setState('waiting'); }
      else { setState('waiting'); if (socket) socket.connect(); }
    } else if (state === 'banned') {
      showHome();
      setState('home');
    }
  });

  blockBtn.addEventListener('click', () => {
    if (state !== 'chat') return;
    if (window.confirm('এই মানুষটিকে block করবে? চ্যাট শেষ হবে। · Block this stranger?')) socket.emit('block');
  });

  reportBtn.addEventListener('click', () => { if (state === 'chat') reportDlg.showModal(); });
  $('reportCancel').addEventListener('click', () => reportDlg.close());
  reportForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const reason = reportForm.elements.reason.value;
    reportDlg.close();
    if (state === 'chat') socket.emit('report', reason);
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || state !== 'chat') return;
    socket.emit('msg', text);
    addMsg('me', text);
    input.value = '';
  });

  input.addEventListener('input', () => {
    if (state !== 'chat') return;
    const now = Date.now();
    if (now - lastTypingSent > 2000) { lastTypingSent = now; socket.emit('typing', true); }
  });

  // show how many people are online on the home page
  fetch('/api/online')
    .then((r) => r.json())
    .then((d) => { if (d.online > 0) $('onlineHome').textContent = d.online + ' জন অনলাইন · ' + d.online + ' online'; })
    .catch(() => {});
})();
