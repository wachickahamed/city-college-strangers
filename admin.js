(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const pw = $('pw'), msg = $('msg'), list = $('list'), stats = $('stats');

  try { pw.value = sessionStorage.getItem('ccs_admin') || ''; } catch (e) {}

  const REASON = { spam: 'Spam / ads', bot: 'Bot or AI', abuse: 'Abuse / harassment', underage: 'Underage or unsafe' };

  async function api(path, body) {
    const res = await fetch('/admin/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'x-admin-password': pw.value, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Error ' + res.status);
    return data;
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function card(r) {
    const c = el('div', 'report');
    const head = el('div', 'head');
    head.appendChild(el('span', 'tag', REASON[r.reason] || r.reason));
    head.appendChild(el('span', '', new Date(r.time).toLocaleString()));
    c.appendChild(head);
    c.appendChild(el('div', 'meta', 'Reported user: ' + (r.reported || 'unknown')));

    const t = el('div', 'transcript');
    if (!r.messages.length) t.appendChild(el('div', '', '(no messages)'));
    r.messages.forEach((m) => {
      const line = el('div', m.who === 'reported' ? 'reported' : '');
      line.appendChild(el('span', 'who', m.who === 'reported' ? 'Reported:' : 'Reporter:'));
      line.appendChild(document.createTextNode(m.text));
      t.appendChild(line);
    });
    c.appendChild(t);

    const btns = el('div', 'btns');
    [['Ban 24 hours', 24], ['Ban 7 days', 168], ['Ban 30 days', 720]].forEach(([label, h]) => {
      const b = el('button', 'btn small', label);
      b.disabled = !r.reported;
      b.onclick = async () => {
        try { await api('ban', { clientId: r.reported, hours: h, reportId: r.id }); load(); } catch (e) { msg.textContent = e.message; }
      };
      btns.appendChild(b);
    });
    const d = el('button', 'btn small', 'Dismiss (false report)');
    d.onclick = async () => {
      try { await api('dismiss', { reportId: r.id }); load(); } catch (e) { msg.textContent = e.message; }
    };
    btns.appendChild(d);
    c.appendChild(btns);
    return c;
  }

  async function load() {
    msg.textContent = '';
    try {
      const d = await api('reports');
      try { sessionStorage.setItem('ccs_admin', pw.value); } catch (e) {}
      stats.textContent = 'Online: ' + d.online + ' · Waiting: ' + d.waiting + ' · Active bans: ' + d.activeBans + ' · Open reports: ' + d.reports.length;
      list.textContent = '';
      if (!d.reports.length) list.appendChild(el('p', 'note', 'No open reports.'));
      d.reports.forEach((r) => list.appendChild(card(r)));
    } catch (e) {
      msg.textContent = e.message;
      msg.className = 'note err';
    }
  }

  $('load').addEventListener('click', load);
  pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') load(); });
  if (pw.value) load();
})();
