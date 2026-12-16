const $ = s => document.querySelector(s);
const state = { folder: 'inbox', search: '', to: '', selected: null, items: [], view: 'html', current: null, domains: [] };
const titles = { inbox: 'Inbox', all: 'All mail', spam: 'Spam' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

async function api(url, opts = {}) {
  const res = await fetch(url, opts.body ? { ...opts, headers: { 'content-type': 'application/json' }, body: JSON.stringify(opts.body) } : opts);
  if (res.status === 401) throw location.assign('/login');
  const data = await res.json();
  if (!res.ok) { toast(esc(data.error || res.statusText)); throw new Error(data.error); }
  return data;
}

function ago(ts) {
  const d = new Date(ts), s = (Date.now() - ts) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (d.toDateString() === new Date().toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function toast(html) {
  const el = Object.assign(document.createElement('div'), { className: 'toast', innerHTML: html });
  $('#toasts').append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 200); }, 3200);
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const t = Object.assign(document.createElement('textarea'), { value: text });
    document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
  }
  toast(`Copied<code>${esc(text)}</code>`);
}

async function loadMeta() {
  const { domains, counts, addresses } = await api('/api/meta');
  state.domains = domains;
  $('#domains').textContent = domains.length ? domains.map(d => d.name).join(', ') : 'any domain';
  $('#c-inbox').textContent = counts.unread || '';
  $('#c-all').textContent = counts.all || '';
  $('#c-spam').textContent = counts.spam || '';
  document.title = counts.unread ? `(${counts.unread}) Mailbox` : 'Mailbox';
  $('#addresses').innerHTML = addresses.map(a => `
    <div class="address${a.address === state.to ? ' active' : ''}">
      <button data-to="${esc(a.address)}" title="${esc(a.address)}">${esc(a.address)}</button>
      <span class="count muted">${a.count || ''}</span>
      ${a.saved ? `<button class="x" data-remove-mailbox="${esc(a.address)}" title="Remove address" aria-label="Remove address">×</button>` : ''}
    </div>`).join('') || '<div class="address muted">None yet</div>';
  renderDomains();
}

async function loadList(fresh) {
  const params = new URLSearchParams({ folder: state.folder, search: state.search, to: state.to });
  state.items = (await api(`/api/messages?${params}`)).messages;
  $('#list-title').textContent = `${titles[state.folder]}${state.to ? ` · ${state.to}` : ''} · ${state.items.length}`;
  $('#empty-spam').hidden = state.folder !== 'spam' || !state.items.length;
  $('#list').innerHTML = state.items.map(m => `
    <li class="row${m.read ? '' : ' unread'}${m.id === state.selected ? ' selected' : ''}${m.id === fresh ? ' fresh' : ''}" data-id="${m.id}" tabindex="0">
      <div class="row-top"><span class="from">${esc(m.from_name || m.from_addr || 'Unknown sender')}</span><time>${ago(m.received_at)}</time></div>
      <div class="row-top"><span class="subject">${esc(m.subject || '(no subject)')}</span>${state.folder === 'all' && m.spam ? '<span class="tag">Spam</span>' : ''}</div>
      <div class="row-bottom"><span class="preview">${esc(m.preview)}</span>${m.otp ? `<button class="chip" data-copy="${esc(m.otp)}" title="Copy code">${esc(m.otp)}</button>` : ''}</div>
      <div class="to">to ${esc(m.rcpt.split(' ').join(', '))}</div>
    </li>`).join('') || `<li class="empty">No mail here yet.<br>Send something to <code>${esc(state.to || `anything@${state.domains[0]?.name || 'yourdomain.com'}`)}</code></li>`;
}

async function open(id) {
  state.selected = id;
  document.querySelectorAll('.row').forEach(r => r.classList.toggle('selected', Number(r.dataset.id) === id));
  const m = state.current = await api(`/api/messages/${id}`);
  state.view = m.html ? 'html' : 'text';
  renderReader();
  $('#app').classList.add('reading');
  const row = document.querySelector(`.row[data-id="${id}"]`);
  if (row?.classList.contains('unread')) { row.classList.remove('unread'); loadMeta(); }
}

function renderReader() {
  const m = state.current;
  const date = new Date(m.received_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  $('#reader').innerHTML = `
    <div class="reader-head">
      <h1>${esc(m.subject || '(no subject)')}</h1>
      <div class="meta">
        <div class="avatar">${esc((m.from_name || m.from_addr || '?')[0])}</div>
        <div>
          <div><strong>${esc(m.from_name || m.from_addr)}</strong> ${m.from_name ? `<span class="sub">&lt;${esc(m.from_addr)}&gt;</span>` : ''}</div>
          <div class="sub">to ${esc(m.rcpt.split(' ').join(', '))} · ${date}</div>
        </div>
      </div>
      <div class="actions">
        <button class="btn back" data-action="back">← Back</button>
        <button class="btn" data-action="spam">${m.spam ? 'Not spam' : 'Mark as spam'}</button>
        <a class="btn" href="/api/messages/${m.id}/raw" target="_blank">View source</a>
        <button class="btn danger" data-action="delete">Delete</button>
      </div>
    </div>
    ${m.otp ? `<div class="otp"><div><small>Verification code</small><code>${esc(m.otp)}</code></div><button class="btn" data-copy="${esc(m.otp)}">Copy</button></div>` : ''}
    <details class="banner${m.spam ? ' spam' : ''}">
      <summary>${m.spam ? 'Marked as spam' : 'Not spam'} · score ${m.spam_score}</summary>
      <ul>${m.spam_reasons.map(r => `<li>${esc(r)}</li>`).join('') || '<li>no signals</li>'}</ul>
    </details>
    ${m.attachments.length ? `<div class="files">${m.attachments.map(a => `<span>📎 ${esc(a.name)} · ${Math.ceil(a.size / 1024)} KB</span>`).join('')}</div>` : ''}
    ${m.html && m.text ? `<div class="tabs">${['html', 'text'].map(v => `<button data-view="${v}" class="${state.view === v ? 'active' : ''}">${v.toUpperCase()}</button>`).join('')}</div>` : ''}
    <div class="body"></div>`;
  const body = $('#reader .body');
  if (state.view === 'html') {
    const frame = Object.assign(document.createElement('iframe'), { sandbox: 'allow-popups allow-popups-to-escape-sandbox' });
    frame.srcdoc = `<base target="_blank"><style>body{margin:16px 28px;font:14px/1.5 system-ui,sans-serif;color:#1d1d1b}img{max-width:100%}</style>${m.html}`;
    body.append(frame);
  } else body.innerHTML = `<pre>${esc(m.text)}</pre>`;
}

function renderDomains() {
  $('#domain-list').innerHTML = state.domains.map(d => `
    <li><span>${esc(d.name)}</span>
      <label><input type="checkbox" data-catch-all="${esc(d.name)}" ${d.catch_all ? 'checked' : ''}> Catch-all</label>
      <button type="button" data-remove-domain="${esc(d.name)}">Remove</button>
    </li>`).join('') || '<li class="empty">No domains yet. Mail for any domain is accepted.</li>';
  const select = $('#form-address select');
  const current = select.value;
  select.innerHTML = state.domains.map(d => `<option${d.name === current ? ' selected' : ''}>${esc(d.name)}</option>`).join('');
  $('#address-hint').textContent = state.domains.length ? 'Mail sent to this address will show up in your inbox.' : 'Add a domain first under Domains.';
}

function openDialog(name) {
  const dialog = $(`#dlg-${name}`);
  dialog.showModal();
  dialog.querySelector('input:not([type=checkbox])').focus();
}

function closeReader() {
  $('#app').classList.remove('reading');
}

async function refresh(fresh) {
  await Promise.all([loadMeta(), loadList(fresh)]);
}

async function act(action) {
  const m = state.current;
  if (action === 'back') return closeReader();
  const idx = state.items.findIndex(i => i.id === m.id);
  if (action === 'spam') {
    await api(`/api/messages/${m.id}/spam`, { method: 'POST', body: { spam: !m.spam } });
    toast(m.spam ? `Moved to inbox · future mail from ${esc(m.from_addr)} allowed` : `Marked as spam · future mail from ${esc(m.from_addr)} blocked`);
  }
  if (action === 'delete') {
    await api(`/api/messages/${m.id}`, { method: 'DELETE' });
    toast('Deleted');
  }
  await refresh();
  const next = state.items[Math.min(idx, state.items.length - 1)];
  if (next && window.innerWidth > 820) open(next.id);
  else { state.selected = null; $('#reader').innerHTML = '<div class="placeholder">Select a message</div>'; closeReader(); }
}

function move(step) {
  const idx = state.items.findIndex(i => i.id === state.selected);
  const next = state.items[Math.max(0, Math.min(state.items.length - 1, idx + step))];
  if (next) { open(next.id); document.querySelector(`.row[data-id="${next.id}"]`)?.scrollIntoView({ block: 'nearest' }); }
}

function connect() {
  const es = new EventSource('/api/events');
  es.onopen = () => { $('#live').classList.add('on'); $('#live').textContent = 'Live'; };
  es.onerror = () => {
    $('#live').classList.remove('on');
    $('#live').textContent = 'Reconnecting';
    if (es.readyState === EventSource.CLOSED) setTimeout(() => loadMeta().then(connect), 3000);
  };
  es.addEventListener('mail', e => {
    const m = JSON.parse(e.data);
    toast(`${m.spam ? 'Spam' : 'New mail'} from ${esc(m.from)}${m.otp ? `<code>${esc(m.otp)}</code>` : ''}`);
    refresh(m.id);
  });
}

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-copy],[data-folder],[data-to],[data-action],[data-view],[data-open],[data-close],[data-random],[data-remove-mailbox],[data-remove-domain],.row,#empty-spam');
  if (!t) return;
  if (t.dataset.open) return openDialog(t.dataset.open);
  if (t.hasAttribute('data-close')) return t.closest('dialog').close();
  if (t.hasAttribute('data-random')) return void ($('#form-address [name=local]').value = `otp-${Math.random().toString(36).slice(2, 8)}`);
  if (t.dataset.removeMailbox) {
    await api(`/api/mailboxes/${encodeURIComponent(t.dataset.removeMailbox)}`, { method: 'DELETE' });
    return loadMeta();
  }
  if (t.dataset.removeDomain) {
    if (!confirm(`Stop receiving mail for ${t.dataset.removeDomain}? Existing mail is kept.`)) return;
    await api(`/api/domains/${encodeURIComponent(t.dataset.removeDomain)}`, { method: 'DELETE' });
    return loadMeta();
  }
  if (t.dataset.copy) return e.stopPropagation(), copy(t.dataset.copy);
  if (t.dataset.folder) {
    state.folder = t.dataset.folder;
    document.querySelectorAll('.folder').forEach(f => f.classList.toggle('active', f === t));
    return loadList();
  }
  if (t.dataset.to !== undefined) { state.to = state.to === t.dataset.to ? '' : t.dataset.to; return refresh(); }
  if (t.dataset.action) return act(t.dataset.action);
  if (t.dataset.view) { state.view = t.dataset.view; return renderReader(); }
  if (t.id === 'empty-spam') return confirm('Delete all spam permanently?') && api('/api/spam', { method: 'DELETE' }).then(() => refresh());
  open(Number(t.dataset.id));
});

document.addEventListener('change', async e => {
  if (!e.target.dataset.catchAll) return;
  await api(`/api/domains/${encodeURIComponent(e.target.dataset.catchAll)}`, { method: 'PATCH', body: { catch_all: e.target.checked } });
  loadMeta();
});

$('#form-address').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target;
  const { address } = await api('/api/mailboxes', { method: 'POST', body: { address: `${form.local.value.trim()}@${form.domain.value}` } });
  form.closest('dialog').close();
  form.local.value = '';
  state.to = address;
  await refresh();
  copy(address);
});

$('#form-domain').addEventListener('submit', async e => {
  e.preventDefault();
  const input = e.target.querySelector('[name=name]');
  const { name } = await api('/api/domains', { method: 'POST', body: { name: input.value } });
  input.value = '';
  toast(`Added ${esc(name)}`);
  loadMeta();
});

let timer;
$('#search').addEventListener('input', e => {
  clearTimeout(timer);
  timer = setTimeout(() => { state.search = e.target.value.trim(); loadList(); }, 200);
});

document.addEventListener('keydown', e => {
  if (e.target.matches('input, select') || $('dialog[open]')) return e.target.matches('#search') && e.key === 'Escape' && e.target.blur();
  if (e.key === '/') { e.preventDefault(); $('#search').focus(); }
  if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); move(1); }
  if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
  if (e.key === 'Enter' && e.target.matches('.row')) open(Number(e.target.dataset.id));
  if (e.key === 'c' && state.current?.otp) copy(state.current.otp);
  if (e.key === 'Escape') closeReader();
});

setInterval(() => document.querySelectorAll('.row time').forEach((t, i) => state.items[i] && (t.textContent = ago(state.items[i].received_at))), 30000);

refresh().then(connect);
