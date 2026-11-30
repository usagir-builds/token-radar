/* Token Launch Radar: renders window.RADAR (written by main.ts from the
   same board.json the gate reads) as a sortable, filterable board with a
   per-protocol detail view. No network, no framework. */

'use strict';

const R = window.RADAR;
const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function money(n) {
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + n;
}
function pct(v) {
  if (v === null || v === undefined) return '<span class="slug">n/a</span>';
  const cls = v > 0 ? 'up' : v < 0 ? 'down' : '';
  return `<span class="${cls}">${v > 0 ? '+' : ''}${v.toFixed(1)}%</span>`;
}
function ageLabel(years) {
  if (years === null || years === undefined) return 'n/a';
  if (years < 1) return Math.round(years * 12) + ' mo';
  return years.toFixed(1) + ' yr';
}

// --- Masthead stats ---------------------------------------------------------
$('stats').innerHTML = [
  ['Snapshot', R.as_of],
  ['Protocols scanned', R.protocol_count],
  ['On the board', R.board_size],
  ['Watchlist covered', R.watchlist_size + ' / ' + R.watchlist_size],
].map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');

// --- The model, stated on the page ------------------------------------------
const topMultiples = R.model.category_multiples.slice(0, 14);
$('model').innerHTML = `
  <h2>How the board prices a launch that has not happened</h2>
  <p>Every protocol on the board records no token. Its <b>implied value</b> prices its TVL the way the
  market already prices its traded peers: <code>implied = TVL x category multiple x momentum x seasoning x reach</code>.
  The category multiple is the median market-cap/TVL of that category's already-trading protocols in this
  snapshot (global median <b>${R.model.global_multiple}x</b>, shrunk toward it when a category has few traded peers).
  Momentum reads the 7-day TVL change, seasoning the years run with no token, reach the chain count.
  Wrapped, staked, bridged and versioned products of tokens that already trade are excluded, as are
  protocols under ${money(R.model.board_floor_usd)} of TVL. Protocols already trading are set aside below the board, not ranked.</p>
  <div class="mult">${topMultiples.map((m) => `<span><b>${esc(m.category)}</b> ${m.multiple}x (${m.peers} traded)</span>`).join('')}</div>`;

// --- Controls ----------------------------------------------------------------
const categories = [...new Set(R.rows.map((r) => r.category || 'Uncategorised'))].sort();
$('cat').innerHTML = '<option value="">All categories</option>' + categories.map((c) => `<option>${esc(c)}</option>`).join('');
const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
$('chain').innerHTML = '<option value="">All chains</option>' + chains.map((c) => `<option>${esc(c)}</option>`).join('');

const state = { q: '', cat: '', chain: '', sort: 'rank', watch: false, selected: null };

function visibleRows() {
  let rows = R.rows.filter((r) =>
    (!state.watch || r.watchlist) &&
    (!state.cat || (r.category || 'Uncategorised') === state.cat) &&
    (!state.chain || r.chains.includes(state.chain)) &&
    (!state.q || r.name.toLowerCase().includes(state.q) || r.slug.includes(state.q)),
  );
  const by = {
    rank: (a, b) => a.rank - b.rank,
    tvl: (a, b) => b.tvl_usd - a.tvl_usd,
    growth: (a, b) => (b.change_7d ?? -Infinity) - (a.change_7d ?? -Infinity),
    age: (a, b) => (b.age_years ?? -1) - (a.age_years ?? -1),
  }[state.sort];
  return rows.sort(by);
}

function renderBoard() {
  const rows = visibleRows();
  $('count').textContent = rows.length + ' of ' + R.board_size + ' protocols';
  $('rows').innerHTML = rows.map((r) => `
    <tr data-slug="${esc(r.slug)}" class="${state.selected === r.slug ? 'selected' : ''}">
      <td class="num">${r.rank}</td>
      <td><span class="name">${esc(r.name)}</span>${r.watchlist ? '<span class="badge">watchlist</span>' : ''}<br><span class="slug">${esc(r.slug)}</span></td>
      <td>${esc(r.category || 'Uncategorised')}</td>
      <td class="chains">${esc(r.chains.slice(0, 3).join(', '))}${r.chains.length > 3 ? ` +${r.chains.length - 3}` : ''}</td>
      <td class="num">${money(r.tvl_usd)}</td>
      <td class="num">${pct(r.change_7d)}</td>
      <td class="num">${ageLabel(r.age_years)}</td>
      <td class="num">${r.multiple}x</td>
      <td class="num value">${money(r.implied_value_usd)}</td>
    </tr>`).join('');
  for (const tr of $('rows').querySelectorAll('tr')) {
    tr.addEventListener('click', () => openDetail(tr.dataset.slug, true));
  }
}

// --- Detail view ---------------------------------------------------------------
function peersOf(r) {
  const m = R.model.category_multiples.find((x) => x.category === (r.category || 'Uncategorised'));
  return m ? m.peers : 0;
}

function openDetail(slug, pushHash) {
  const r = R.rows.find((x) => x.slug === slug);
  if (!r) return;
  state.selected = slug;
  if (pushHash) history.replaceState(null, '', '#p=' + slug);
  const d = $('detail');
  d.hidden = false;
  d.innerHTML = `
    <div class="head">
      <div>
        <h2>${esc(r.name)}${r.watchlist ? '<span class="badge">watchlist</span>' : ''}</h2>
        <div class="meta">${esc(r.category || 'Uncategorised')} · ${esc(r.chains.join(', '))} · tracked since ${esc(r.listed_at || 'n/a')} · rank #${r.rank} of ${R.board_size}</div>
      </div>
      <div><div class="big">${money(r.implied_value_usd)}</div><div class="meta">implied value</div></div>
    </div>
    <div class="formula">
      <span class="term"><small>TVL</small>${money(r.tvl_usd)}</span><span class="op">x</span>
      <span class="term"><small>${esc(r.category || 'Category')} multiple (${peersOf(r)} traded peer${peersOf(r) === 1 ? '' : 's'})</small>${r.multiple}x</span><span class="op">x</span>
      <span class="term"><small>Momentum (7d ${r.change_7d === null ? 'n/a' : r.change_7d.toFixed(1) + '%'})</small>${r.momentum}</span><span class="op">x</span>
      <span class="term"><small>Seasoning (${ageLabel(r.age_years)} tokenless)</small>${r.seasoning}</span><span class="op">x</span>
      <span class="term"><small>Reach (${r.chains.length} chains)</small>${r.reach}</span><span class="op">=</span>
      <span class="term"><small>Implied value</small>${money(r.implied_value_usd)}</span>
    </div>
    <h3>Farm plan</h3>
    <ol>${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    <p><button class="close" id="close-detail">Back to the board</button></p>`;
  $('close-detail').addEventListener('click', () => {
    d.hidden = true;
    state.selected = null;
    history.replaceState(null, '', '#');
    renderBoard();
  });
  renderBoard();
  d.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// --- Already trading, set aside --------------------------------------------------
$('live').innerHTML = `
  <h2>Already trading — set aside, not ranked</h2>
  <p>These protocols' tokens exist, so there is no launch to radar. They are shown because they are the
  comparison set: their market caps are what the board's category multiples are measured from. Top ${R.live.length} by market cap.</p>
  <table><thead><tr><th>Protocol</th><th>Symbol</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th></tr></thead>
  <tbody>${R.live.map((p) => `<tr><td>${esc(p.name)}</td><td class="sym">${esc(p.symbol || '')}</td><td>${esc(p.category || 'Uncategorised')}</td><td class="num">${money(p.tvl_usd)}</td><td class="num">${money(p.mcap_usd)}</td></tr>`).join('')}</tbody></table>`;

// --- Wiring -----------------------------------------------------------------------
$('q').addEventListener('input', (e) => { state.q = e.target.value.trim().toLowerCase(); renderBoard(); });
$('cat').addEventListener('change', (e) => { state.cat = e.target.value; renderBoard(); });
$('chain').addEventListener('change', (e) => { state.chain = e.target.value; renderBoard(); });
$('sort').addEventListener('change', (e) => { state.sort = e.target.value; renderBoard(); });
$('watch').addEventListener('change', (e) => { state.watch = e.target.checked; renderBoard(); });

// Deep links for readers (and for the entry's own screenshots):
//   #p=<slug> opens a protocol, #cat=<category> filters, #watch=1 watchlist only.
const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
if (hash.get('cat')) { state.cat = hash.get('cat'); $('cat').value = state.cat; }
if (hash.get('watch') === '1') { state.watch = true; $('watch').checked = true; }
renderBoard();
if (hash.get('p')) openDetail(hash.get('p'), false);
