/* Champites (UEFA Champions League 2026/27) — HTML + CSS + JS puro, roda no GitHub Pages.
   Jogos: jogos.json (robô do GitHub) ou football-data.org. Palpites e ranking: Firebase Firestore. */
const SEASON = '2026';
const ROUNDS = 13;   // 1-8 fase de liga, 9 playoffs, 10 oitavas, 11 quartas, 12 semi, 13 final
const TBD = 'A definir';
const STG = { PLAYOFFS: 9, KNOCKOUT_ROUND_PLAY_OFFS: 9, LAST_16: 10, QUARTER_FINALS: 11, SEMI_FINALS: 12, FINAL: 13 };
const RN = n => n <= 8 ? 'Rodada ' + n : ['Playoffs', 'Oitavas de final', 'Quartas de final', 'Semifinal', 'Final'][n - 9] || 'Fase ' + n;
const API = `https://api.football-data.org/v4/competitions/CL/matches?season=${SEASON}`;
const FB_VER = '10.12.2';
const FB_CFG = {
  apiKey: "AIzaSyAfzn4NlzZsSs0P9fGRj9KLDAtiAIdHd18",
  authDomain: "bolaofriends.firebaseapp.com",
  projectId: "bolaofriends",
  storageBucket: "bolaofriends.firebasestorage.app",
  messagingSenderId: "952031258796",
  appId: "1:952031258796:web:6e2e200696054afe13d709"
};
const FB_COL = 'players_ucl';  // Champions separado do Brasileirão (coleção 'players')


const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('ucl26.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ucl26.' + k, JSON.stringify(v)); } catch {} }
};

const GHUES_DEFAULT = () => [4, 28, 46, 140, 168, 195, 215, 258, 290, 330][Math.floor(Math.random() * 10)];
const state = {
  all: store.get('games', { ts: 0, g: [] }),
  token: store.get('token', ''),
  tbl: store.get('tbl', null),        // classificação oficial (classificacao.json)
  me: store.get('me', null),          // {id, name}
  scorers: store.get('scorers', []),  // artilharia (artilharia.json)
  pendingTeam: '', gcol: GHUES_DEFAULT(), draft: {}, squads: store.get('squads', {}),
  players: {},                        // {id: {id, name, picks:{jogo:[h,a]}}}
  cloudErr: '', cloudOn: false,
  round: 0, who: '', team: store.get('team', ''), view: 'jogos', loading: false,
  grp: '',                            // grupo aberto na aba Grupos ('' = lista de todos)
  rankMode: store.get('rankMode', 'geral') === 'palpites' ? 'geral' : store.get('rankMode', 'geral'),
  userMode: store.get('userMode', 'perfil'),   // perfil | palpites  // geral | rodada | cravadas | pct
  chaveMode: store.get('chaveMode', 'chave')  // chave | playoffs
};
const mine = () => state.players[state.me?.id];
const myPicks = () => mine()?.picks || {};

/* ---------- banco (Firestore) ---------- */
function realCloud() {
  let m = null;
  const load = async () => {
    if (m) return m;
    const base = `https://www.gstatic.com/firebasejs/${FB_VER}/`;
    const [a, f] = await Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-firestore.js')]);
    m = { f, db: f.getFirestore(a.initializeApp(FB_CFG)) }; return m;
  };
  return {
    async listen(cb, err) { const { f, db } = await load();
      f.onSnapshot(f.collection(db, FB_COL), s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))), err); },
    async get(id) { const { f, db } = await load(); const s = await f.getDoc(f.doc(db, FB_COL, id)); return s.exists() ? s.data() : null; },
    async create(id, data) { const { f, db } = await load(); await f.setDoc(f.doc(db, FB_COL, id), data); },
    async save(id, picks) { const { f, db } = await load(); await f.setDoc(f.doc(db, FB_COL, id), { picks }, { merge: true }); },
    async meta(id, data) { const { f, db } = await load(); await f.setDoc(f.doc(db, FB_COL, id), data, { merge: true }); },
    async joinGroup(id, code, name) { const { f, db } = await load(); await f.setDoc(f.doc(db, FB_COL, id), { groups: { [code]: name } }, { merge: true }); },
    async leaveGroup(id, code) { const { f, db } = await load(); await f.updateDoc(f.doc(db, FB_COL, id), { ['groups.' + code]: f.deleteField() }); }
  };
}
const cloud = globalThis.__cloud || realCloud();

function cloudMsg(e) {
  return e?.code === 'permission-denied' ? 'O banco recusou o acesso. Cole as regras na aba Rules do Firestore e publique.'
    : e?.code === 'failed-precondition' || /not.*exist|NOT_FOUND/i.test(e?.message || '') ? 'O Firestore ainda não foi criado neste projeto.'
    : 'Sem conexão com o banco: ' + (e?.message || e);
}
function startCloud() {
  cloud.listen(list => {
    state.players = Object.fromEntries(list.map(p => [p.id, { ...p, picks: p.picks || {} }]));
    const mp = state.players[state.me?.id];
    if (mp && state.me) { if (mp.team && !state.me.team) { state.me.team = mp.team; store.set('me', state.me); store.set('fav.' + state.me.id, mp.team); }
      else if (state.me.team && mp.team !== state.me.team && !state.teamSync) { state.teamSync = 1; cloud.meta?.(state.me.id, { team: state.me.team }).catch(e => toast('⚠ O time NÃO foi salvo para os outros: ' + cloudMsg(e), true)); } }
    state.cloudOn = true; state.cloudErr = ''; renderSafe();
  }, e => { state.cloudErr = cloudMsg(e); render(); })
    .catch(e => { state.cloudErr = cloudMsg(e); render(); });
}
const cloudBanner = () => state.cloudErr ? `<div class="panel" style="border-color:var(--bad)">⚠ ${esc(state.cloudErr)}</div>` : '';

const hash = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
  .map(x => x.toString(16).padStart(2, '0')).join('');
const slug = n => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);

async function login(name, pin) {
  name = name.trim().slice(0, 20); const id = slug(name);
  if (!id || !/^\d{4}$/.test(pin)) throw new Error('Digite seu nome e um PIN de 4 números.');
  const ph = await hash(id + ':' + pin), ex = await cloud.get(id);
  const lf = store.get('fav.' + id, ''), hasT = ex && ex.team !== undefined;   // hasT: a conta já tem time (ou já foi removido de propósito)
  const team = hasT ? ex.team : (lf || state.pendingTeam || '');
  if (!ex) await cloud.create(id, { name, pin: ph, picks: {}, team });
  else if (ex.pin !== ph) throw new Error('PIN errado para esse nome.');
  else if (!hasT && team) cloud.meta?.(id, { team }).catch(e => toast('⚠ O time NÃO foi salvo para os outros: ' + cloudMsg(e), true));
  state.me = { id, name: ex?.name || name, team }; store.set('me', state.me); state.pendingTeam = '';
  if (team) store.set('fav.' + id, team);   // lembra o time neste aparelho: não precisa escolher de novo
  // envia para o banco os palpites que já estavam salvos neste aparelho
  const have = ex?.picks || {}, up = {}, ids = new Set(games().map(g => g.id));
  for (const [k, v] of Object.entries(store.get('picks', {})))
    if (!have[k] && Array.isArray(v) && (!ids.size || ids.has(k))) up[k] = v;
  if (Object.keys(up).length) { await cloud.save(id, up); store.set('picks', {}); }
}

/* ---------- jogos ---------- */
function norm(m) {
  const f = m.score?.fullTime || {};
  return {
    id: String(m.id), round: m.stage && m.stage !== 'LEAGUE_STAGE' ? (STG[m.stage] || 9) : m.matchday, when: Date.parse(m.utcDate),
    home: m.homeTeam.shortName || m.homeTeam.name || TBD, away: m.awayTeam.shortName || m.awayTeam.name || TBD,
    hb: m.homeTeam.crest, ab: m.awayTeam.crest, venue: '',
    done: m.status === 'FINISHED' && f.home != null, hs: f.home ?? null, as: f.away ?? null,
    live: ['IN_PLAY', 'PAUSED', 'LIVE', 'EXTRA_TIME', 'PENALTY_SHOOTOUT'].includes(m.status) && f.home != null, lst: m.status, lh: f.home ?? null, la: f.away ?? null, min: m.minute ?? null,   // placar parcial (não conta ponto até terminar)
    ph: m.score?.penalties?.home ?? null, pa: m.score?.penalties?.away ?? null,
    goals: Array.isArray(m.goals) ? m.goals.filter(x => x.type !== 'OWN').map(x => x.scorer?.name).filter(Boolean) : null   // quem marcou (null = ainda sem dado)
  };
}
const games = () => state.all.g;
const liveLbl = g => ({ PAUSED: 'Intervalo', EXTRA_TIME: 'Prorrogação', PENALTY_SHOOTOUT: 'Pênaltis' })[g.lst] || 'Ao vivo';
const currentRound = () => { const g = games().filter(x => !x.done && x.round);
  return g.length ? Math.min(...g.map(x => x.round)) : ROUNDS; };

async function fetchGames() {
  let list = null;
  try { const r = await fetch('jogos.json?' + Date.now()); if (r.ok) list = (await r.json()).matches; } catch {}
  if (!list && state.token) {
    let r;
    try { r = await fetch(API, { headers: { 'X-Auth-Token': state.token } }); }
    catch { throw new Error('Sem conexão ou o navegador bloqueou o pedido (CORS).'); }
    if (r.status === 401 || r.status === 403) throw new Error('Chave inválida ou sem acesso à Champions League.');
    if (r.status === 429) throw new Error('Limite de pedidos atingido. Espere 1 minuto e tente de novo.');
    if (!r.ok) throw new Error('Erro ' + r.status + ' ao buscar os jogos.');
    list = (await r.json()).matches;
  }
  if (!list) return false;
  state.all = { ts: Date.now(), g: list.map(norm) };
  await fetchGoals(); store.set('games', state.all);
  await fetchTable();
  return true;
}
/* gols.json (opcional): { "idDoJogo": ["Haaland", "Saka"] } — completa quem marcou quando o jogos.json não traz */
async function fetchGoals() {
  try { const r = await fetch('gols.json?' + Date.now()); if (!r.ok) return;
    const j = await r.json(); games().forEach(g => { if (Array.isArray(j[g.id])) g.goals = j[g.id]; }); } catch {}
}
/* elencos.json (opcional): { "Arsenal": ["Saka", ...] } ou resposta /teams do football-data (teams[].squad[]) */
async function fetchSquads() {
  try { const r = await fetch('elencos.json?' + Date.now()); if (!r.ok) return false;
    const j = await r.json(), out = {};
    const add = (t, arr) => { if (t && Array.isArray(arr)) out[t] = arr.map(x => typeof x === 'string' ? { name: x } : { name: x.name, pos: x.position || x.pos }).filter(x => x.name); };
    if (Array.isArray(j.teams)) j.teams.forEach(t => add(t.shortName || t.name, t.squad)); else Object.entries(j).forEach(([t, a]) => add(t, a));
    if (Object.keys(out).length) { state.squads = out; store.set('squads', out); return true; } } catch {}
  return false;
}
async function fetchTable() {
  try {
    const r = await fetch('classificacao.json?' + Date.now()); if (!r.ok) throw 0;
    const j = await r.json(), t = (j.standings || []).find(x => x.type === 'TOTAL') || j.standings?.[0];
    const rows = (t?.table || []).map(x => ({ pos: x.position, name: x.team.shortName || x.team.name, crest: x.team.crest,
      j: x.playedGames, v: x.won, e: x.draw, d: x.lost, gp: x.goalsFor, gc: x.goalsAgainst, sg: x.goalDifference, pts: x.points }));
    if (rows.length) { state.tbl = rows; store.set('tbl', rows); }
  } catch {}
}
async function fetchScorers() {
  let list = null;
  try { const r = await fetch('artilharia.json?' + Date.now()); if (r.ok) { const j = await r.json(); list = Array.isArray(j) ? j : j.scorers; } } catch {}
  if (!list && state.token) {
    try { const r = await fetch(API.replace('/matches?', '/scorers?limit=50&'), { headers: { 'X-Auth-Token': state.token } }); if (r.ok) list = (await r.json()).scorers; } catch {}
  }
  if (!list?.length) return false;
  state.scorers = list.map(x => ({ name: x.player?.name || '', team: x.team?.shortName || x.team?.name || '', crest: x.team?.crest || '',
    played: x.playedMatches ?? null, goals: x.goals ?? 0, assists: x.assists ?? 0, pens: x.penalties ?? 0 }));
  store.set('scorers', state.scorers); return true;
}
function computeTable() { // plano B: calcula pelos resultados quando não há classificacao.json
  const m = new Map();
  const row = (n, c) => { if (!m.has(n)) m.set(n, { name: n, crest: c, j: 0, v: 0, e: 0, d: 0, gp: 0, gc: 0, pts: 0 }); return m.get(n); };
  games().forEach(g => {
    if (g.home === TBD || g.away === TBD) return; const h = row(g.home, g.hb), a = row(g.away, g.ab); if (!g.done) return;
    h.j++; a.j++; h.gp += g.hs; h.gc += g.as; a.gp += g.as; a.gc += g.hs;
    if (g.hs > g.as) { h.v++; h.pts += 3; a.d++; } else if (g.hs < g.as) { a.v++; a.pts += 3; h.d++; } else { h.e++; a.e++; h.pts++; a.pts++; }
  });
  return [...m.values()].map(r => ({ ...r, sg: r.gp - r.gc }))
    .sort((x, y) => y.pts - x.pts || y.v - x.v || y.sg - x.sg || y.gp - x.gp || x.name.localeCompare(y.name, 'pt'))
    .map((r, i) => ({ ...r, pos: i + 1 }));
}
async function bootstrap(force) {
  if (state.loading) return;
  if (games().length && !state.round) state.round = currentRound();
  if (!force && games().length && Date.now() - state.all.ts < 10 * 60e3) { setStatus(''); fetchScorers().then(ok => ok && renderSafe()); fetchSquads(); fetchGoals().then(() => renderSafe()); return render(); }
  state.loading = true; setStatus('Carregando jogos…');
  try {
    const ok = await fetchGames(); await fetchScorers(); fetchSquads();
    if (ok) { state.round = state.round || currentRound();
      setStatus(`Atualizado às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} <button onclick="bootstrap(true)">Atualizar</button>`); }
    else setStatus('');
  } catch (err) { setStatus(esc(err.message) + ' <button onclick="bootstrap(true)">Tentar de novo</button>'); }
  state.loading = false; play(); render();
}
window.bootstrap = bootstrap;
function setStatus(h) { $('#status').innerHTML = h; }
function tokenPanel() {
  return `<div class="panel"><label for="tok">Chave da API football-data.org (grátis)</label>
    <input type="text" id="tok" placeholder="Cole sua chave aqui" value="${esc(state.token)}" autocomplete="off">
    <p style="color:var(--mute);font-size:14px;margin:10px 0 0">Só é necessária se o site não estiver recebendo o arquivo jogos.json do GitHub.</p>
    <div class="acts"><button class="btn" id="savetok">Salvar chave e carregar jogos</button></div></div>`;
}

/* ---------- pontuação ---------- */
const sign = (a, b) => Math.sign(a - b);
function points(pick, g) {
  if (!pick || !g.done) return null;
  if (pick[0] === g.hs && pick[1] === g.as) return 3;
  return sign(pick[0], pick[1]) === sign(g.hs, g.as) ? 1 : 0;
}
/* ---------- jogos em destaque: 2 por rodada, sorteados (iguais para todos), pontos em dobro ---------- */
const FEAT_N = 2, FEAT_X = 2;
const featCache = {};
function featIds(r) {
  const key = r + ':' + games().length; if (featCache[key]) return featCache[key];
  let a = 1779033703 ^ (r * 2654435761); const rnd = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const l = games().filter(g => g.round === r).map(g => g.id).sort((x, y) => x.localeCompare(y, 'en', { numeric: true }));
  for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
  return featCache[key] = new Set(l.slice(0, FEAT_N));
}
const isFeat = g => featIds(g.round).has(g.id);
/* cravada no artilheiro: nos jogos em destaque a pessoa escolhe 1 jogador; se ele marcar, +2 pts (bônus fixo, não dobra) */
const SC_BONUS = 2;
const scKey = g => 'S:' + g.id;
const scName = v => String(v || '').split('|')[0];
const scTeam = v => String(v || '').split('|')[1] || '';
const nz = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const scMatch = (pick, who) => { const a = nz(pick), b = nz(who); return !!a && !!b && (a === b || b.endsWith(' ' + a) || a.endsWith(' ' + b)); };
function scResult(g, picks) {   // null = sem escolha · wait = aguardando · hit · miss
  const v = picks[scKey(g)]; if (!v || !isFeat(g)) return null;
  if (!g.done || !Array.isArray(g.goals)) return 'wait';
  return g.goals.some(n => scMatch(scName(v), n)) ? 'hit' : 'miss';
}
const scPts = (g, picks) => scResult(g, picks) === 'hit' ? SC_BONUS : 0;
const mult = g => isFeat(g) ? FEAT_X : 1;
const total = picks => games().reduce((s, g) => s + (points(picks[g.id], g) || 0) * mult(g) + scPts(g, picks), 0);
function stats(picks) {
  let ex = 0, win = 0, miss = 0;
  games().forEach(g => { const p = points(picks[g.id], g); if (p === 3) ex++; else if (p === 1) win++; else if (p === 0) miss++; });
  return { ex, win, miss };
}

/* ---------- UI ---------- */
const fmt = ms => new Date(ms).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const badge = (u, c = '') => u ? `<img ${c ? `class="${c}" ` : ''}src="${esc(u)}" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">` : '';

/* ---------- provocações: reações nos palpites dos outros (guardadas nos palpites de quem reage: 'R:jogo:alvo') ---------- */
const RX = ['👏', '🤡', '😭', '🔥'];
function rxIndex() {
  const ix = {};
  Object.values(state.players).forEach(pl => Object.entries(pl.picks).forEach(([k, v]) => {
    if (k[0] !== 'R' || k[1] !== ':' || !v) return;
    const e = (ix[k.slice(2)] ||= {}); (e[v] ||= []).push(pl.id); }));
  return ix;
}
function rxRow(g, p) {
  const e = (state.rx || {})[g.id + ':' + p.id] || {}, own = p.id === state.me?.id;
  const b = RX.map(x => { const n = (e[x] || []).length, on = !!e[x]?.includes(state.me?.id);
    return own || !state.me ? (n ? `<span class="rxb">${x} ${n}</span>` : '')
      : `<button class="rxb ${on ? 'on' : ''}" data-rx="${g.id}|${p.id}|${x}" aria-label="Reagir ${x}">${x}${n ? ' ' + n : ''}</button>`; }).join('');
  return b ? `<div class="rxrow">${b}</div>` : '';
}
function groupPicks(g, forceOpen) {   // palpites dos outros só aparecem depois que o jogo termina
  const all = Object.values(state.players).filter(p => p.picks[g.id]);
  if (!all.length) return '';
  if (!g.done) return `<p class="amigos lock">🔒 ${all.length} ${all.length === 1 ? 'palpite' : 'palpites'} — os palpites dos outros aparecem quando o jogo terminar.</p>`;
  all.sort((a, b) => (b.id === state.me?.id) - (a.id === state.me?.id));
  return `<details class="amigos" data-g="${g.id}" ${forceOpen || state.openG?.has(g.id) ? 'open' : ''}><summary>Palpites da galera (${all.length})</summary><ul>${all.map(p => {
    const pt = points(p.picks[g.id], g), sr = scResult(g, p.picks), sv = p.picks[scKey(g)];
    const tag = sv && isFeat(g) ? `<span class="sc-tag ${sr || ''}">⚽ ${esc(scName(sv))}${scTeam(sv) ? ' · ' + esc(scTeam(sv)) : ''}${sr === 'hit' ? ' ✓ +' + SC_BONUS : sr === 'miss' ? ' ✗' : ''}</span>` : '';
    return `<li><span class="tn">${avatarOf(p)}${esc(p.name)}${p.id === state.me?.id ? ' (você)' : ''}</span><b>${esc(p.picks[g.id][0])} × ${esc(p.picks[g.id][1])}</b>${pt === null ? '<span></span>' : `<span class="pts p${pt}">+${pt * mult(g) + scPts(g, p.picks)}</span>`}${tag}${rxRow(g, p)}</li>`; }).join('')}</ul></details>`;
}
const verdict = pt => pt === 3 ? '<span class="vd v3">✓ Cravou</span>' : pt === 1 ? '<span class="vd v1">✓ Acertou o vencedor</span>' : pt === 0 ? '<span class="vd v0">✗ Errou</span>' : '<span class="vd vw">⏳ Aguardando</span>';
function picksPanel(r) {
  const own = r.id === state.me?.id;
  const all = games().filter(g => r.picks[g.id] || (isFeat(g) && r.picks[scKey(g)])), hidden = own ? 0 : all.filter(g => !g.done).length;
  const list = all.filter(g => own || g.done).sort((a, b) => (a.done - b.done) || (a.done ? b.when - a.when : a.when - b.when));
  const st = stats(r.picks), pts = ptsOf(r);
  const sum = `<div class="psum"><span><b>${pts}</b> pts</span><span><b>${st.ex}</b> cravadas</span><span><b>${st.win}</b> vencedor</span><span><b>${st.miss}</b> erros</span><span><b>${games().filter(g => scResult(g, r.picks) === 'hit').length}</b> ⚽ artilheiros</span></div>`;
  return `<div class="panel"><h3 style="margin:0 0 8px" class="tn">${avatarOf(r)}Palpites de ${esc(r.name)}${own ? ' (você)' : ''}</h3>${sum}${list.length ? `<div style="overflow-x:auto"><table><thead><tr><th>Jogo</th><th class="n">Palpite</th><th class="n">Real</th><th>Resultado</th><th class="n">Pts</th></tr></thead><tbody>${list.map(g => {
    const p = r.picks[g.id], pt = points(p, g), sv = isFeat(g) ? r.picks[scKey(g)] : null, sr = scResult(g, r.picks);
    const stag = sv ? `<br><small class="sc-tag-s ${sr || ''}">⚽ ${esc(scName(sv))}${sr === 'hit' ? ' ✓ +' + SC_BONUS : sr === 'miss' ? ' ✗' : ''}</small>` : '';
    return `<tr><td><span class="tn">${badge(g.hb, 'mini')}${esc(g.home)}</span> × <span class="tn">${esc(g.away)}${badge(g.ab, 'mini')}</span><br><small style="color:var(--mute)">${RN(g.round)}</small></td><td class="n">${p ? esc(p[0]) + ' × ' + esc(p[1]) : '—'}${stag}</td><td class="n">${g.done ? g.hs + ' × ' + g.as : '—'}</td><td>${p ? verdict(pt) : '<span class="vd vw">só artilheiro</span>'}</td><td class="n">${!g.done ? '…' : '+' + ((pt || 0) * mult(g) + scPts(g, r.picks))}</td></tr>`; }).join('')}</tbody></table></div>` : `<div class="empty">${hidden ? 'Nenhum jogo dessa pessoa terminou ainda.' : 'Essa pessoa ainda não tem palpites.'}</div>`}${hidden ? `<p class="lock" style="margin:10px 0 0">🔒 ${hidden} ${hidden === 1 ? 'palpite escondido' : 'palpites escondidos'} até o jogo terminar.</p>` : ''}</div>`;
}

const left = w => { const m = Math.max(0, Math.round((w - Date.now()) / 6e4)), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60);
  return d ? `fecha em ${d}d ${h}h` : h ? `fecha em ${h}h ${m % 60}min` : `fecha em ${m}min`; };
setInterval(() => document.querySelectorAll('.cd').forEach(e => { const w = +e.dataset.when; if (w <= Date.now()) renderSafe(); else e.textContent = left(w); }), 3e4);
/* placar ao vivo: relê jogos.json a cada minuto enquanto houver jogo rolando (o robô do GitHub grava o placar a cada execução do cron) */
const rolando = () => games().some(g => !g.done && g.when <= Date.now() && Date.now() - g.when < 4 * 3600e3);
const sigJogos = () => JSON.stringify(games().map(g => [g.id, g.live, g.lst, g.lh, g.la, g.min, g.ph, g.pa, g.done, g.hs, g.as]));
let liveBusy = false;
async function refreshLive() {
  if (liveBusy || document.hidden || state.loading || !state.all?.g || !rolando()) return;
  liveBusy = true;
  try {
    const r = await fetch('jogos.json?' + Date.now()); if (!r.ok) return;
    const list = (await r.json()).matches; if (!Array.isArray(list)) return;
    const antes = sigJogos(), fim = games().filter(g => g.done).length, gols = {}; games().forEach(g => { gols[g.id] = g.goals; });
    state.all = { ts: Date.now(), g: list.map(norm) };
    games().forEach(g => { if (g.goals == null && gols[g.id]) g.goals = gols[g.id]; });
    await fetchGoals();
    store.set('games', state.all);
    if (games().filter(g => g.done).length > fim) { await fetchTable(); fetchScorers().then(ok => ok && renderSafe()); }
    if (sigJogos() !== antes) renderSafe();
  } catch {} finally { liveBusy = false; }
}
setInterval(refreshLive, 60e3);
setTimeout(refreshLive, 5e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshLive(); });
const skel = () => '<div class="grid">' + Array.from({ length: 6 }, (_, i) => `<div class="game sk" style="--i:${i}"><div class="sk-l"></div><div class="sk-b"></div></div>`).join('') + '</div>';
const play = d => { const m = $('main'); m.dataset.dir = d || ''; m.classList.remove('anim'); void m.offsetWidth; m.classList.add('anim');
  clearTimeout(play.t); play.t = setTimeout(() => m.classList.remove('anim'), 900); };
function setPts() { const pm = $('#pts-me'), tx = (mine() ? ptsOf(mine()) : 0) + ' pts';
  if (pm.textContent !== tx) { pm.textContent = tx; pm.classList.remove('bump'); void pm.offsetWidth; pm.classList.add('bump'); } }
const crest = u => u ? `<div class="crest">${badge(u)}</div>` : '';

/* ---------- detalhes do jogo: forma, posição e em quem a galera apostou ---------- */
let tblMemo = { k: '', rows: [] };
function tblRows() {
  const k = [state.all.ts, state.tbl?.length || 0, games().filter(g => g.done).length].join('|');
  if (tblMemo.k !== k) tblMemo = { k, rows: state.tbl?.length ? state.tbl : computeTable() };
  return tblMemo.rows;
}
function crowd(g) {   // % da galera em casa / empate / fora — aparece a qualquer hora, sem dizer quem votou
  const all = Object.values(state.players).map(p => ({ pk: p.picks[g.id] })).filter(x => Array.isArray(x.pk));
  if (!all.length) return `<p class="ci-note">Ninguém palpitou neste jogo ainda.</p>`;
  const n = all.length, c = { h: 0, d: 0, a: 0 }, sc = {}, locked = Date.now() >= g.when;
  all.forEach(x => { const sg = sign(x.pk[0], x.pk[1]); c[sg > 0 ? 'h' : sg < 0 ? 'a' : 'd']++; const k = x.pk[0] + ' × ' + x.pk[1]; sc[k] = (sc[k] || 0) + 1; });
  const ph = Math.round(c.h / n * 100), pa = Math.round(c.a / n * 100), pd = Math.max(0, 100 - ph - pa);
  const mineSg = myPicks()[g.id] ? sign(myPicks()[g.id][0], myPicks()[g.id][1]) : null, mk = mineSg == null ? '' : mineSg > 0 ? 'h' : mineSg < 0 ? 'a' : 'd';
  const real = g.done ? (g.hs > g.as ? 'h' : g.hs < g.as ? 'a' : 'd') : '';
  const top = Object.entries(sc).sort((x, y) => y[1] - x[1])[0];
  const seg = (k, p, lbl) => `<div class="cs ${k} ${mk === k ? 'mine' : ''} ${real === k ? 'real' : ''}"><b>${p}%</b><span>${esc(lbl)}${real === k ? ' ✓' : ''}</span></div>`;
  return `<div class="cbar" aria-hidden="true"><i class="h" style="width:${ph}%"></i><i class="d" style="width:${pd}%"></i><i class="a" style="width:${pa}%"></i></div>
    <div class="cleg">${seg('h', ph, g.home)}${seg('d', pd, 'Empate')}${seg('a', pa, g.away)}</div>
    <p class="ci-note">${n} ${n === 1 ? 'palpite' : 'palpites'}${locked ? ` · placar mais votado: <b>${esc(top[0])}</b> (${top[1]} ${top[1] === 1 ? 'voto' : 'votos'})` : ' · só as porcentagens aparecem antes do jogo'}${mk ? ' · seu palpite está destacado' : ''}</p>`;
}
function scCrowd(g) {   // artilheiro mais votado (anônimo)
  if (!isFeat(g)) return '';
  const m = new Map(); let n = 0;
  Object.values(state.players).forEach(p => { const v = p.picks[scKey(g)]; if (!v) return; n++;
    const k = nz(scName(v)) + '|' + scTeam(v), e = m.get(k) || { name: scName(v), team: scTeam(v), c: 0 }; e.c++; m.set(k, e); });
  if (!n) return `<h5 class="ci-title">⚽ Artilheiro mais votado</h5><p class="ci-note">Ninguém escolheu jogador ainda.</p>`;
  const rows = [...m.values()].sort((a, b) => b.c - a.c || a.name.localeCompare(b.name, 'pt')).slice(0, 5), res = g.done && Array.isArray(g.goals);
  return `<h5 class="ci-title">⚽ Artilheiro mais votado</h5><ul class="scc">${rows.map(x => { const pc = Math.round(x.c / n * 100), cu = x.team === g.home ? g.hb : x.team === g.away ? g.ab : '', hit = res && g.goals.some(w => scMatch(x.name, w));
    return `<li class="${hit ? 'hit' : ''}" style="--w:${pc / 100}"><span class="tn">${cu ? badge(cu, 'mini') : ''}${esc(x.name)}${hit ? ' ✓' : ''}</span><b>${pc}%</b><i></i></li>`; }).join('')}</ul>
    <p class="ci-note">${n} ${n === 1 ? 'escolha' : 'escolhas'} de artilheiro · quem escolheu quem só aparece quando o jogo terminar</p>`;
}
function matchInfo(g) {
  if (g.home === TBD && g.away === TBD) return '';
  const rows = tblRows(), side = (name, crestUrl) => {
    if (name === TBD) return `<div class="ci-t"><b>${TBD}</b></div>`;
    const r = rows.find(x => x.name === name);
    return `<div class="ci-t"><b class="tn">${badge(crestUrl, 'mini')}${esc(name)}</b>
      <div class="ci-f">${formDots(name) || '<small>sem jogos ainda</small>'}</div>
      <div class="ci-p">${r ? `<span class="ci-pos">${r.pos}º</span><small>${r.pts} pts · ${r.j} J · SG ${r.sg > 0 ? '+' : ''}${r.sg}</small>` : '<small>fora da tabela</small>'}</div></div>`;
  };
  return `<details class="cinfo" data-i="${g.id}" ${state.openI?.has(g.id) ? 'open' : ''}><summary>📊 Forma, posição e palpites da galera</summary>
    <div class="ci-body"><div class="ci-cols">${side(g.home, g.hb)}${side(g.away, g.ab)}</div>
    <p class="ci-h">Últimos 5 jogos e posição na tabela</p>
    <h5 class="ci-title">Em quem a galera apostou</h5>${crowd(g)}</div></details>`;
}
function card(g, i = 0) {
  const locked = Date.now() >= g.when, p = myPicks()[g.id], dv = state.draft[g.id], pts = points(p, g), sb = scPts(g, myPicks()), pv = pts == null ? (sb || null) : pts * mult(g) + sb;
  const dec = g.done && g.hs !== g.as, hw = dec ? (g.hs > g.as ? 'w' : 'l') : '', aw = dec ? (g.hs > g.as ? 'l' : 'w') : '';
  const hr = new Date(g.when).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const st = g.done ? '<span class="st">Encerrado</span>' : g.live ? `<span class="st live"><i class="dot"></i>${liveLbl(g)}${g.min && g.lst === 'IN_PLAY' ? ' · ' + g.min + "'" : ''}</span>` : locked ? '<span class="st live"><i class="dot"></i>Em andamento</span>' : '';
  const lv = g.live ? `<div class="livesc"><small>${g.lst === 'PAUSED' ? 'Placar no intervalo' : 'Placar ao vivo'}</small><b>${g.lh}<i>×</i>${g.la}</b>${g.lst === 'PENALTY_SHOOTOUT' && g.ph != null ? `<small>pên. ${g.ph} × ${g.pa}</small>` : ''}</div>` : '';
  const mid = g.done ? `<div class="score real">${g.hs} <small>×</small> ${g.as}</div>`
    : `<div class="score">
        <input type="number" inputmode="numeric" min="0" max="30" data-h="${g.id}" value="${dv ? dv[0] : p ? p[0] : ''}" ${locked ? 'disabled' : ''} aria-label="Gols ${esc(g.home)}">
        <span>×</span>
        <input type="number" inputmode="numeric" min="0" max="30" data-a="${g.id}" value="${dv ? dv[1] : p ? p[1] : ''}" ${locked ? 'disabled' : ''} aria-label="Gols ${esc(g.away)}">
      </div>`;
  let foot;
  if (g.done) foot = `<span>Seu palpite: ${p ? p[0] + ' × ' + p[1] : '—'}</span><span class="pts p${pts ?? 0}">${p || sb ? (pts === 3 ? '🎯 ' : '') + '+' + pv + ' pt' + (pv === 1 ? '' : 's') : 'sem palpite'}</span>`;
  else if (locked) foot = `<span>Palpites fechados${p ? ` · seu palpite ${p[0]} × ${p[1]}` : ''}</span>`;
  else foot = `<span>${p ? 'Palpite salvo' : 'Sem palpite'} · <em class="cd" data-when="${g.when}">${left(g.when)}</em></span><button class="btn ${p ? 'ghost' : ''}" data-save="${g.id}">${p ? 'Atualizar' : 'Salvar palpite'}</button>`;
  return `<article class="game ${g.done ? 'done' : locked ? 'live' : ''} ${g.done && pts === 3 ? 'hit3' : ''} ${isFeat(g) ? 'feat' : ''}" style="--i:${Math.min(i, 14)}">${isFeat(g) ? `<div class="featb">🔥 Jogo em destaque · pontos x${FEAT_X}</div>` : ''}
    <div class="meta"><span class="l"><b class="hr">${hr}</b>${st}</span><span class="ven">${esc(g.venue || '')}</span></div>
    <div class="row"><div class="tm ${hw}" data-gd="${g.id}">${crest(g.hb)}<span>${esc(g.home)}</span></div>${mid}<div class="tm away ${aw}" data-gd="${g.id}">${crest(g.ab)}<span>${esc(g.away)}</span></div></div>
    ${lv}${scBlock(g)}<div class="foot">${foot}</div>${g.home === TBD && g.away === TBD ? '' : `<button class="gdbtn" data-gd="${g.id}"><span class="gd-ic" aria-hidden="true">📊</span><span class="gd-tx"><span>Detalhes do jogo</span><small>% da galera · forma · posição</small></span><i>›</i></button>`}</article>`;
}

function scBlock(g) {
  if (!isFeat(g)) return '';
  const v = myPicks()[scKey(g)], locked = Date.now() >= g.when || g.done, res = scResult(g, myPicks());
  if (!v && locked && state.me) return `<div class="scpick off" data-gid="${g.id}"><div class="sc-h"><span>⚽ Cravada no artilheiro</span><b>+${SC_BONUS}</b></div><p class="sc-none">Você não escolheu um jogador neste jogo.</p></div>`;
  const nm = scName(v), tm = scTeam(v), cu = tm === g.home ? g.hb : tm === g.away ? g.ab : '';
  const body = v ? `<span class="sc-pl">${cu ? badge(cu, 'mini') : '<i class="sc-ball">⚽</i>'}<span class="sc-n"><b>${esc(nm)}</b><small>${esc(tm)}</small></span></span>` : `<span class="sc-empty">Quem vai balançar a rede?</span>`;
  const st = res === 'hit' ? `<em class="sc-st hit">🎯 Cravou o artilheiro · +${SC_BONUS} pts</em>` : res === 'miss' ? `<em class="sc-st miss">✗ Não marcou</em>` : (g.done && v) ? `<em class="sc-st">⏳ Conferindo os gols…</em>` : '';
  return `<div class="scpick ${res || ''} ${v ? 'has' : ''}" data-gid="${g.id}"><div class="sc-h"><span>⚽ Cravada no artilheiro</span><b>+${SC_BONUS} pts</b></div>
    <div class="sc-b">${body}${locked ? '' : `<button class="sc-btn" data-sc="${g.id}">${!state.me ? 'Entrar para escolher' : v ? 'Trocar' : 'Escolher jogador'}</button>`}</div>${st}</div>`;
}
/* seletor de jogador (bottom sheet no celular) */
function squadOf(team) {
  const m = new Map();
  state.scorers.filter(x => x.team === team).forEach(x => m.set(nz(x.name), { name: x.name, goals: x.goals }));
  (state.squads?.[team] || []).forEach(x => { if (!m.has(nz(x.name))) m.set(nz(x.name), { name: x.name, pos: x.pos }); });
  return [...m.values()].sort((a, b) => (b.goals || 0) - (a.goals || 0) || a.name.localeCompare(b.name, 'pt'));
}
function scList() {
  const S = state.sc, g = games().find(x => x.id === S.gid); if (!g) return '';
  const team = S.side === 'a' ? g.away : g.home, q = nz(S.q), cur = myPicks()[scKey(g)];
  const all = squadOf(team), list = q ? all.filter(x => nz(x.name).includes(q)) : all;
  const items = list.map(x => `<button class="opt ${cur && scMatch(scName(cur), x.name) && scTeam(cur) === team ? 'on' : ''}" data-scpick="${esc(x.name.replace(/\|/g, ' ') + '|' + team)}"><span class="sc-n"><b>${esc(x.name)}</b>${x.goals ? `<small>${x.goals} ${x.goals === 1 ? 'gol' : 'gols'} na Champions</small>` : x.pos ? `<small>${esc(x.pos)}</small>` : ''}</span></button>`).join('');
  const own = S.q.trim() && !all.some(x => nz(x.name) === q) ? `<button class="opt sc-own" data-scpick="${esc(S.q.trim().replace(/\|/g, ' ').slice(0, 30) + '|' + team)}">➕ Usar “${esc(S.q.trim().slice(0, 30))}”</button>` : '';
  return (items || '') + own || `<p class="sc-hint">Elenco do ${esc(team)} indisponível. Digite o nome do jogador acima.</p>`;
}
function openSc(gid) {
  const g = games().find(x => x.id === gid); if (!g) return;
  const cur = myPicks()[scKey(g)], side = cur && scTeam(cur) === g.away ? 'a' : 'h';
  state.sc = { gid, side, q: '' };
  let d = $('#scdlg'); if (!d) { d = document.createElement('div'); d.id = 'scdlg'; d.className = 'modal'; document.body.appendChild(d); }
  d.innerHTML = `<div class="sheet scsheet" role="dialog" aria-modal="true" aria-label="Escolher jogador">
    <div class="sh-top"><h3>⚽ Quem marca? <small class="sc-pt">+${SC_BONUS} pts</small></h3><button class="x" data-scclose aria-label="Fechar">✕</button></div>
    <div class="sh-body">
      <div class="sc-tabs" role="tablist">${[['h', g.home, g.hb], ['a', g.away, g.ab]].map(([k, n, b]) => `<button role="tab" class="sc-tab ${k === side ? 'on' : ''}" data-scside="${k}">${badge(b, 'mini')}<span>${esc(n)}</span></button>`).join('')}</div>
      <input type="search" id="scq" class="sc-q" placeholder="Buscar ou digitar jogador…" autocomplete="off" autocapitalize="words">
      <div class="opts sc-opts" id="sclist">${scList()}</div>
      ${cur ? '<p style="margin:12px 0 0"><button class="btn ghost" data-scpick="">Remover minha escolha</button></p>' : ''}
    </div></div>`;
  d.hidden = false; document.body.classList.add('noscroll');
}
function closeSc() { const d = $('#scdlg'); if (d) d.hidden = true; document.body.classList.remove('noscroll'); }
async function saveSc(val) {
  const gid = state.sc?.gid, g = games().find(x => x.id === gid); closeSc();
  if (!g) return; if (!state.me) return show('usuario');
  if (Date.now() >= g.when) return toast('Palpites fechados neste jogo', true);
  try { await cloud.save(state.me.id, { [scKey(g)]: val || null }); if (mine()) mine().picks[scKey(g)] = val || null;
    toast(val ? `${scName(val)} é o seu artilheiro ✓` : 'Escolha removida'); navigator.vibrate?.(30); }
  catch (err) { toast('⚠ ' + cloudMsg(err), true); }
  const el = document.querySelector(`#v-jogos .scpick[data-gid="${g.id}"]`); if (el) el.outerHTML = scBlock(g); else render();   // atualiza só o bloco (não apaga placares digitados)
}
/* ---------- janela de detalhes do jogo ---------- */
function gdForma(g) {
  if (g.home === TBD && g.away === TBD) return '<p class="ci-note">Times ainda não definidos.</p>';
  const rows = tblRows(), side = (name, cu) => {
    if (name === TBD) return `<div class="ci-t"><b>${TBD}</b></div>`;
    const r = rows.find(x => x.name === name);
    return `<div class="ci-t"><b class="tn">${badge(cu, 'mini')}${esc(name)}</b>
      <div class="ci-f">${formDots(name) || '<small>sem jogos ainda</small>'}</div>
      <div class="ci-p">${r ? `<span class="ci-pos">${r.pos}º</span><small>${r.pts} pts · ${r.j} J · SG ${r.sg > 0 ? '+' : ''}${r.sg}</small>` : '<small>fora da tabela</small>'}</div></div>`;
  };
  return `<div class="ci-cols">${side(g.home, g.hb)}${side(g.away, g.ab)}</div><p class="ci-h">Últimos 5 jogos e posição na tabela</p>`;
}
function gdHtml(g) {
  const tab = state.gdTab || 'galera', hr = new Date(g.when).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const dia = new Date(g.when).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', ''), dia1 = dia[0].toUpperCase() + dia.slice(1);
  const st = g.done ? '<span class="gd-pill end">Encerrado</span>' : Date.now() >= g.when ? `<span class="gd-pill live"><i class="dot"></i>${g.live ? liveLbl(g) : 'Ao vivo'}</span>` : '';
  const mid = `<div class="gd-mid2" style="display:grid;justify-items:center;gap:3px;text-align:center">${g.done ? `<div class="gd-sc">${g.hs}<small>×</small>${g.as}</div><span class="gd-d">${esc(dia1)} · ${hr}</span>` : g.live ? `<span class="gd-d">${esc(dia1)} · ${hr}</span><div class="gd-sc">${g.lh}<small>×</small>${g.la}</div>` : `<span class="gd-d">${esc(dia1)}</span><div class="gd-hr">${hr}</div><span class="gd-x">×</span>`}${st}</div>`;
  const head = `<div class="gd-head"><div class="gd-vs-row" style="display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:8px"><div class="gd-t">${crest(g.hb)}<b>${esc(g.home)}</b></div>${mid}<div class="gd-t">${crest(g.ab)}<b>${esc(g.away)}</b></div></div></div>`;
  const tabs = `<div class="sc-tabs" role="tablist">${[['galera', '👥 Palpites da galera'], ['forma', '📈 Forma e posição']].map(([k, l]) => `<button role="tab" class="sc-tab ${k === tab ? 'on' : ''}" data-gdtab="${k}"><span>${l}</span></button>`).join('')}</div>`;
  const body = tab === 'forma' ? gdForma(g)
    : `<h5 class="ci-title" style="margin-top:4px">Em quem a galera apostou</h5>${crowd(g)}${scCrowd(g)}<h5 class="ci-title">Quem votou em quem</h5>${groupPicks(g, true) || '<p class="ci-note">Sem palpites neste jogo.</p>'}`;
  return `${head}${tabs}<div class="gd-body">${body}</div>`;
}
function fillGd() {
  const g = games().find(x => x.id === state.gd), box = $('#gdbody'); if (!g || !box) return;
  const sc = box.scrollTop; box.innerHTML = gdHtml(g); box.scrollTop = sc;
}
function openGd(gid) {
  state.gd = gid; state.gdTab = 'galera';
  let d = $('#gddlg'); if (!d) { d = document.createElement('div'); d.id = 'gddlg'; d.className = 'modal'; document.body.appendChild(d); }
  d.innerHTML = `<div class="sheet gdsheet" role="dialog" aria-modal="true" aria-label="Detalhes do jogo"><div class="sh-top"><h3>Detalhes do jogo</h3><button class="x" data-gdclose aria-label="Fechar">✕</button></div><div class="sh-body" id="gdbody"></div></div>`;
  d.hidden = false; document.body.classList.add('noscroll'); fillGd();
}
function closeGd() { const d = $('#gddlg'); if (d) d.hidden = true; state.gd = ''; document.body.classList.remove('noscroll'); }
function featInfo(r) {
  const f = games().filter(g => g.round === r && isFeat(g)); if (!f.length) return '';
  return `<div class="featinfo">🔥 <b>${f.length === 1 ? 'Jogo em destaque' : f.length + ' jogos em destaque'}</b> nesta rodada: pontos em dobro (placar exato = ${3 * FEAT_X} pts, vencedor ou empate = ${FEAT_X} pts). Escolha também <b>1 jogador</b>: se ele marcar, <b>+${SC_BONUS} pts</b> extras. ${f.map(g => `<span>${esc(g.home)} × ${esc(g.away)}</span>`).join('')}</div>`;
}
function renderJogos() {
  if (!games().length) { $('#v-jogos').innerHTML = state.loading ? skel() : tokenPanel(); return; }
  const list = games().filter(g => g.round === state.round).sort((a, b) => a.when - b.when);
  const dk = ms => new Date(ms).toDateString(), dl = ms => { const t = new Date(ms).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }); return t[0].toUpperCase() + t.slice(1); };
  const days = []; list.forEach(g => { const k = dk(g.when); let d = days[days.length - 1]; if (!d || d.k !== k) days.push(d = { k, w: g.when, l: [] }); d.l.push(g); });
  let n = 0;
  const body = days.map(d => `<h4 class="dia">${dl(d.w)}${dk(Date.now()) === d.k ? '<em>hoje</em>' : ''}<small>${d.l.length} ${d.l.length === 1 ? 'jogo' : 'jogos'}</small></h4><div class="grid">${d.l.map(g => card(g, n++)).join('')}</div>`).join('');
  const fin = list.filter(g => g.done).length;
  const prog = list.length ? `<div class="rprog" aria-hidden="true"><i style="--w:${fin / list.length}"></i></div><small class="rtxt">${fin} de ${list.length} jogos encerrados</small>` : '';
  const need = !state.me ? `<div class="panel">Entre no bolão para salvar seus palpites. <button class="btn" data-view="usuario" style="margin-left:8px">Entrar</button></div>` : '';
  $('#v-jogos').innerHTML = cloudBanner() + need + `<div class="bar">
    <button class="nav" data-r="-1" ${state.round <= 1 ? 'disabled' : ''} aria-label="Rodada anterior">‹</button>
    <select id="rsel" aria-label="Escolher rodada">${Array.from({ length: ROUNDS }, (_, i) => i + 1).map(n =>
      `<option value="${n}" ${n === state.round ? 'selected' : ''}>${RN(n)}${n === currentRound() ? ' (atual)' : ''}</option>`).join('')}</select>
    <button class="nav" data-r="1" ${state.round >= ROUNDS ? 'disabled' : ''} aria-label="Próxima rodada">›</button></div>
    ${featInfo(state.round)}${prog}${list.length ? body : '<div class="empty">Sem jogos nesta rodada.</div>'}${state.me && (list.some(g => Date.now() < g.when && !g.done) || Object.keys(state.draft).length) ? `<div class="saveall"><button class="btn" id="saveall">💾 Salvar todos os palpites</button><small id="sa-n"></small></div>` : ''}`;
  updSaveAll();
}
/* salvar todos de uma vez: lê os campos da rodada aberta e grava tudo em uma única escrita */
function collectPicks() {   // junta tudo que a pessoa digitou, em qualquer dia e em qualquer rodada
  const out = {}; let partial = 0;
  document.querySelectorAll('#v-jogos .game').forEach(c => {   // garante que o que está na tela entrou no rascunho
    const hi = c.querySelector('[data-h]'), ai = c.querySelector('[data-a]'); if (!hi || !ai || hi.disabled) return;
    if (hi.value !== '' || ai.value !== '' || state.draft[hi.dataset.h]) state.draft[hi.dataset.h] = [hi.value, ai.value];
  });
  Object.entries(state.draft).forEach(([id, [h, a]]) => {
    const g = games().find(x => x.id === id); if (!g || g.done || Date.now() >= g.when) { delete state.draft[id]; return; }
    if (h === '' && a === '') return;
    if (h === '' || a === '') { partial++; return; }
    const pick = [Math.max(0, +h | 0), Math.max(0, +a | 0)], old = myPicks()[id];
    if (!old || old[0] !== pick[0] || old[1] !== pick[1]) out[id] = pick;
  });
  return { out, partial };
}
function updSaveAll() {
  const el = $('#sa-n'); if (!el) return;
  const { out, partial } = collectPicks(), n = Object.keys(out).length;
  el.textContent = n ? `${n} ${n === 1 ? 'palpite novo' : 'palpites novos'}` + (partial ? ` · ${partial} incompleto${partial > 1 ? 's' : ''}` : '') : (partial ? `${partial} incompleto${partial > 1 ? 's' : ''}` : 'tudo salvo');
}
document.addEventListener('input', e => {
  const t = e.target, id = t.dataset?.h || t.dataset?.a;
  if (id) { const d = (state.draft[id] ||= ['', '']); d[t.dataset.h ? 0 : 1] = t.value; updSaveAll(); } if (e.target.matches?.('[data-h],[data-a]')) updSaveAll(); });

function teams() {
  const m = new Map();
  games().forEach(g => { if (g.home !== TBD) m.set(g.home, g.hb); if (g.away !== TBD) m.set(g.away, g.ab); });
  return [...m].sort((a, b) => a[0].localeCompare(b[0], 'pt'));
}
function formDots(name, n = 5) {
  const r = games().filter(g => g.done && (g.home === name || g.away === name)).sort((x, y) => y.when - x.when).slice(0, n).reverse();
  return `<span class="form" aria-label="Últimos resultados">${r.map((g, i) => { const h = g.home === name, gf = h ? g.hs : g.as, ga = h ? g.as : g.hs, k = gf > ga ? 'w' : gf < ga ? 'l' : 'd';
    return `<i class="f-${k}" style="--i:${i}" title="${esc(g.home)} ${g.hs} × ${g.as} ${esc(g.away)}">${k === 'w' ? 'V' : k === 'l' ? 'D' : 'E'}</i>`; }).join('')}</span>`;
}
function renderTimes() {
  const ts = teams();
  if (!ts.length) { $('#v-times').innerHTML = '<div class="empty">Carregando times…</div>'; return; }
  if (!state.team || !ts.some(t => t[0] === state.team)) state.team = ts[0][0];
  const mineG = games().filter(g => g.home === state.team || g.away === state.team).sort((a, b) => a.when - b.when);
  const next = mineG.filter(g => !g.done), past = mineG.filter(g => g.done).reverse().slice(0, 5);
  const crest = ts.find(t => t[0] === state.team)[1], rows = state.tbl?.length ? state.tbl : computeTable(), tr = rows.find(r => r.name === state.team);
  $('#v-times').innerHTML = `<div class="tpick" id="tpick">
    <button class="tsel" data-tmenu aria-expanded="false" aria-label="Escolher time"><span class="burger"><i></i><i></i><i></i></span>${badge(crest, 'mini')}<b>${esc(state.team)}</b><small>Trocar time</small></button>
    <div class="tmenu"><div class="tmenu-in"><div class="tgrid">${ts.map(([n, b], i) =>
      `<button class="tile ${n === state.team ? 'on' : ''}" style="--i:${i}" data-team="${esc(n)}">${badge(b)}<span>${esc(n)}</span></button>`).join('')}</div></div></div></div>
    <section class="thead">${badge(crest, 'big')}<div><h3>${esc(state.team)}</h3><p>Champions League 2026/27</p>${formDots(state.team)}</div>
      ${tr ? `<div class="tstats"><b>${tr.pos}º</b><small>${tr.pts} pts · ${tr.v}V ${tr.e}E ${tr.d}D</small></div>` : ''}</section>
    <h3>Próximos jogos do ${esc(state.team)}</h3>
    ${next.length ? `<div class="grid">${next.map(card).join('')}</div>` : '<div class="empty">Sem jogos futuros carregados.</div>'}
    ${past.length ? `<h3>Últimos resultados</h3><div class="grid">${past.map(card).join('')}</div>` : ''}`;
}

const plain = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function zoneInfo() { return { cond: () => false, zone: pos => pos <= 8 ? 'lib' : pos <= 24 ? 'pre' : pos <= 36 ? 'z4' : '' }; }
function renderClass() {
  const official = state.tbl?.length > 0, rows = official ? state.tbl : computeTable();
  if (!rows.length) { $('#v-class').innerHTML = '<div class="empty">Carregando classificação…</div>'; return; }
  const zi = zoneInfo(rows), next = {}; // próximo jogo de cada time
  games().filter(g => !g.done).sort((a, b) => a.when - b.when).forEach(g => {
    if (!next[g.home]) next[g.home] = { away: false, opp: g.away, ob: g.ab };
    if (!next[g.away]) next[g.away] = { away: true, opp: g.home, ob: g.hb };
  });
  $('#v-class').innerHTML = `<div class="panel" style="padding:6px 8px"><div style="overflow-x:auto"><table class="cls"><thead><tr>
    <th class="n">#</th><th>Time</th><th class="n">Pts</th><th class="n">J</th><th class="n">V</th><th class="n">E</th><th class="n">D</th><th class="n hide-s">GP</th><th class="n hide-s">GC</th><th class="n">SG</th><th class="hide-s">Últ. 5</th></tr></thead><tbody>
    ${rows.map(r => `<tr class="z-${zi.zone(r.pos)}" style="--i:${Math.min(r.pos - 1, 20)}"><td class="n pos">${r.pos}${zi.cond(r.pos) ? '*' : ''}</td><td><span class="tn">${badge(r.crest, 'mini')}${esc(r.name)}${next[r.name]?.away ? `<span class="fora" title="Próximo jogo fora de casa, contra ${esc(next[r.name].opp)}">FORA ${badge(next[r.name].ob, 'mini')}</span>` : ''}</span></td>
    <td class="n big">${r.pts}</td><td class="n">${r.j}</td><td class="n">${r.v}</td><td class="n">${r.e}</td><td class="n">${r.d}</td><td class="n hide-s">${r.gp}</td><td class="n hide-s">${r.gc}</td><td class="n">${r.sg > 0 ? '+' : ''}${r.sg}</td><td class="hide-s">${formDots(r.name)}</td></tr>`).join('')}
    </tbody></table></div></div>
    <ul class="legend"><li><i class="k-lib"></i>Oitavas de final (1º ao 8º)</li><li><i class="k-pre"></i>Playoffs (9º ao 24º)</li><li><i class="k-z4"></i>Eliminados (25º ao 36º)</li></ul>
    <p style="color:var(--mute);font-size:13px;margin:0 0 6px"><span class="fora">FORA</span> = o próximo jogo do time é fora de casa (o escudo é do adversário).</p>
    <p style="color:var(--mute);font-size:13px;margin:0">Fase de liga: 36 times, 8 jogos cada. ${official ? 'Fonte: football-data.org.' : 'Tabela calculada pelos resultados dos jogos.'}</p>`;
}

const ptsOf = p => total(p.picks);
/* zonas do ranking: 1º = título; últimos = rebaixamento (1 a 3, conforme o nº de jogadores). Só vale depois que alguém pontuar */
const rz = (i, n, top) => { if (!top) return ''; const k = n >= 10 ? 3 : n >= 6 ? 2 : n >= 4 ? 1 : 0; return i === 0 ? 'z-tit' : i >= n - k ? 'z-rb' : ''; };
const rzLegend = (n, top) => !top || n < 2 ? '' : `<ul class="legend"><li><i class="k-tit"></i>Título (1º lugar)</li>${n >= 4 ? '<li><i class="k-rb"></i>Zona de rebaixamento (últimos colocados)</li>' : ''}</ul>`;

/* ---------- artilharia ---------- */
function countUp(root = document) {
  const anim = $('main').classList.contains('anim');
  root.querySelectorAll('.cnt').forEach(el => { const to = +el.dataset.to; if (!anim || !to) return el.textContent = to;
    const t0 = performance.now(), step = t => { const k = Math.min(1, (t - t0) / 900); el.textContent = Math.round(to * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step); });
}
function renderArt() {
  const box = $('#v-art'), L = state.scorers;
  if (!L.length) { box.innerHTML = `<div class="empty">Artilharia ainda não carregada.<br><small style="color:var(--mute)">O site procura o arquivo <b>artilharia.json</b> (gerado pelo robô do GitHub) ou usa a chave da API, se você tiver salvado uma na aba Jogos.</small></div>`; return; }
  const mx = Math.max(...L.map(x => x.goals)) || 1, fav = favTeam()?.[0], pos = x => L.findIndex(y => y.goals === x.goals) + 1;
  const pod = [1, 0, 2].filter(i => L[i]).map(i => { const x = L[i];
    return `<div class="pod pod${i + 1}" style="--i:${i}"><span class="pm">${['🥇', '🥈', '🥉'][i]}</span>${badge(x.crest, 'big')}<b>${esc(x.name)}</b><small>${esc(x.team)}</small><strong class="cnt" data-to="${x.goals}">0</strong><span>gols</span></div>`; }).join('');
  const rest = L.slice(3);
  box.innerHTML = `<div class="podium">${pod}</div>
    ${rest.length ? `<div class="panel" style="padding:6px 10px"><ul class="alist">${rest.map((x, i) => `<li class="arow ${x.team === fav ? 'fav' : ''}" style="--i:${Math.min(i, 20)};--w:${(x.goals / mx).toFixed(3)}">
      <span class="rk">${pos(x)}</span>${badge(x.crest, 'mini')}<div class="an"><b>${esc(x.name)}</b><small>${esc(x.team)}${x.played != null ? ' · ' + x.played + ' jogos' : ''}</small><div class="abar"><i></i></div></div>
      <div class="ag"><b>${x.goals}</b><small>${x.assists} ast · ${x.pens} pên</small></div></li>`).join('')}</ul></div>` : ''}
    <p style="color:var(--mute);font-size:13px;margin:6px 0 0">Fonte: football-data.org.</p>`;
  countUp(box);
}

function loginPanel() {
  return `<div class="panel"><label for="nm">Seu nome</label>
    <input type="text" id="nm" maxlength="20" placeholder="Ex.: Carlos" autocomplete="off">
    <label for="pin" style="margin-top:10px">PIN de 4 números (invente um e não esqueça)</label>
    <input type="password" id="pin" inputmode="numeric" maxlength="4" placeholder="••••" autocomplete="off">
    <label style="margin-top:10px">Seu time do coração (aparece ao lado do seu nome no ranking)</label>${favSelect('Escolher meu time ♥')}
    <p style="color:var(--mute);font-size:14px;margin:10px 0 0">Primeira vez? Digite um nome e um PIN para criar sua conta. Para voltar de outro aparelho, use os mesmos.</p>
    <div class="acts"><button class="btn" id="login">Entrar</button></div>
    <p id="lerr" style="color:var(--bad);margin:8px 0 0"></p></div>`;
}
/* ---------- grupos (privados: só aparecem para quem tem a senha) ---------- */
const GA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // sem letras/números que se confundem (0/O, 1/I)
const CODE_LEN = 8;                              // senha aleatória: 32^8 combinações
const newCode = () => { const b = new Uint32Array(CODE_LEN); crypto.getRandomValues(b); return Array.from(b, n => GA[n % GA.length]).join(''); };
const fmtCode = c => c.length === 8 ? c.slice(0, 4) + '-' + c.slice(4) : c;
const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const ghue = s => [...String(s)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
const GHUES = [4, 28, 46, 140, 168, 195, 215, 258, 290, 330];
const gParse = v => { const m = /^(.*)§(\d{1,3})$/.exec(String(v || '')); return m ? { name: m[1], hue: +m[2] % 360 } : { name: String(v || ''), hue: null }; };
const gHue = g => g.hue ?? ghue(g.code);
const inGroup = (p, code) => !!p.groups?.[code];
const myGroups = () => Object.entries(mine()?.groups || {}).map(([code, name]) => ({ code, name }));
function allGroups() {   // todos os grupos de todos os jogadores (uso interno: achar nome pela senha)
  const m = {};
  Object.values(state.players).forEach(p => Object.entries(p.groups || {}).forEach(([code, name]) => { const q = gParse(name); (m[code] ||= { code, name: q.name, raw: name, hue: q.hue, list: [] }).list.push(p); }));
  return Object.values(m).map(g => { const rows = g.list.map(p => ({ ...p, pts: ptsOf(p), ...stats(p.picks) }))
      .sort((a, b) => b.pts - a.pts || b.ex - a.ex || a.name.localeCompare(b.name)); return { ...g, rows, pts: rows.reduce((s, r) => s + r.pts, 0) }; })
    .sort((a, b) => b.rows.length - a.rows.length || a.name.localeCompare(b.name, 'pt'));
}
// privacidade: só mostra os grupos dos quais a pessoa participa
const visibleGroups = () => allGroups().filter(g => g.rows.some(r => r.id === state.me?.id));
const groupRaw = code => { for (const p of Object.values(state.players)) if (p.groups?.[code]) return p.groups[code]; return ''; };
const groupName = code => gParse(groupRaw(code)).name;
const setGrp = c => { if (c && c !== state.grp) state.gfx = c; state.grp = c || ''; };
const inviteText = c => `Entra no meu grupo privado "${groupName(c)}" no Champites! 🏆\nSenha do grupo: ${fmtCode(c)}\n${location.href.split('#')[0]}`;
const groupErr = e => { console.error('grupo:', e);
  return e?.code === 'permission-denied' ? 'O banco recusou salvar o grupo: as regras do Firestore não liberam o campo "groups". Abra Firestore > Regras e inclua "groups" nos campos permitidos do jogador.'
    : e?.code ? cloudMsg(e) + ' (' + e.code + ')' : (e?.message || String(e)); };
async function createGroup(name, hue) {
  name = name.trim().slice(0, 24); if (!name) throw new Error('Dê um nome para o grupo.');
  if (myGroups().length >= 10) throw new Error('Você já está em 10 grupos.');
  let code, n = 0; do { code = newCode(); } while (groupName(code) && ++n < 20);
  const raw = name + '§' + (hue ?? state.gcol ?? 215);
  await cloud.joinGroup(state.me.id, code, raw);
  const p = mine(); if (p) (p.groups ||= {})[code] = raw;
  state.gfxNew = true; setGrp(code); state.gfx = code;
}
async function joinGroup(code) {
  code = cleanCode(code); if (code.length < 5 || code.length > 8) throw new Error('A senha tem 8 letras/números (ex.: K7P2-X9MA).');
  const name = groupRaw(code); if (!name) throw new Error('Senha incorreta ou grupo não encontrado.');
  if (mine()?.groups?.[code]) { setGrp(code); return; }
  if (myGroups().length >= 10) throw new Error('Você já está em 10 grupos.');
  await cloud.joinGroup(state.me.id, code, name);
  const p = mine(); if (p) (p.groups ||= {})[code] = name;
  setGrp(code);
}
const avStack = rows => `<span class="gav-stack">${rows.slice(0, 5).map((r, i) => `<span class="gav" title="${esc(r.name)}" style="--h:${ghue(r.id)};--z:${5 - i}">${esc((r.name || '?').trim().charAt(0).toUpperCase())}</span>`).join('')}${rows.length > 5 ? `<span class="gav more">+${rows.length - 5}</span>` : ''}</span>`;
function podium(rows) {
  if (rows.length < 2) return '';
  const slot = (r, pos) => r ? `<div class="pd p${pos}"><span class="pd-av" style="--h:${ghue(r.id)}">${esc((r.name || '?').trim().charAt(0).toUpperCase())}</span><b class="pd-n">${esc(r.name)}</b><span class="pd-p">${r.pts} pts</span><div class="pd-b">${['🥇', '🥈', '🥉'][pos - 1]}</div></div>` : '<div class="pd none"></div>';
  return `<div class="podium">${slot(rows[1], 2)}${slot(rows[0], 1)}${slot(rows[2], 3)}</div>`;
}
function groupForm() {
  if (!state.me) return `<div class="panel">Entre no bolão para criar ou entrar em grupos. <button class="btn" data-view="usuario" style="margin-left:8px">Entrar</button></div>`;
  return `<div class="gactions">
    <div class="gact"><div class="gact-ic glock-ic">🔒</div><h3>Criar grupo privado</h3><p>Damos uma senha aleatória. Só entra quem receber ela.</p>
      <div class="grow"><input type="text" id="gnm" maxlength="24" placeholder="Ex.: Família, Trabalho, Faculdade" autocomplete="off"><button class="btn" id="gcreate">Criar</button></div>
      <div class="gcol" role="radiogroup" aria-label="Cor do grupo"><small>Cor do grupo</small><span>${GHUES.map(h => `<button type="button" class="gsw ${h === state.gcol ? 'on' : ''}" role="radio" aria-checked="${h === state.gcol}" aria-label="Cor ${h}" data-gcol="${h}" style="--h:${h}"></button>`).join('')}</span></div></div>
    <div class="gact"><div class="gact-ic">🔑</div><h3>Entrar com senha</h3><p>Peça a senha para quem criou o grupo ou para um membro.</p>
      <div class="grow"><input type="text" id="gcd" maxlength="9" placeholder="K7P2-X9MA" autocomplete="off" autocapitalize="characters"><button class="btn" id="gjoin">Entrar</button></div></div>
    <p id="gerr" class="gerr"></p></div>`;
}
function renderGrupos() {
  const gs = visibleGroups(), sel = gs.find(g => g.code === state.grp), me = state.me?.id;
  const fx = sel && state.gfx === sel.code ? (state.gfxNew ? 'new' : 'open') : ''; if (fx || !sel) { state.gfx = ''; state.gfxNew = false; }
  let body;
  if (sel) {
    const who = sel.rows.find(r => r.id === state.who), pos = sel.rows.findIndex(r => r.id === me) + 1;
    body = `<div class="gdet ${fx ? 'fx-' + fx : ''}" style="--h:${gHue(sel)}"><div class="gbanner"><span class="gwm" aria-hidden="true">${esc(sel.name.charAt(0).toUpperCase())}</span>
      <span class="glock" aria-hidden="true">🔒</span>${fx === 'new' ? `<span class="gburst" aria-hidden="true">${Array.from({ length: 16 }, (_, i) => `<i style="--a:${i * 22.5}deg;--d:${70 + (i % 3) * 26}px;--c:${i % 2 ? 'var(--hc)' : '#fff'}"></i>`).join('')}</span>` : ''}
      <button class="btn ghost gback" data-grp="">← Meus grupos</button>
      <span class="gpriv">🔒 Grupo privado</span>
      <h2 class="gtitle">${esc(sel.name)}</h2>
      <p class="gsub">${avStack(sel.rows)} ${sel.rows.length} ${sel.rows.length === 1 ? 'membro' : 'membros'}${pos ? ` · você está em ${pos}º` : ''}</p></div>
      <div class="gpass"><div><small>Senha do grupo</small><button class="gcode-btn" data-gcopycode="${esc(sel.code)}" title="Toque para copiar">${esc(fmtCode(sel.code))} <span>⧉</span></button></div>
        <span class="acts" style="margin:0"><button class="btn ghost" data-gcopy="${esc(sel.code)}">Copiar convite</button>
        <a class="btn" href="https://wa.me/?text=${encodeURIComponent(inviteText(sel.code))}" target="_blank" rel="noopener">WhatsApp</a>
        <button class="btn ghost" data-gleave="${esc(sel.code)}">Sair</button></span></div>
      ${podium(sel.rows)}
      <div style="overflow-x:auto"><table><thead><tr><th>#</th><th>Nome</th><th class="n">Cravadas</th><th class="n">Vencedor</th><th class="n">Erros</th><th class="n">Pts</th></tr></thead><tbody>
      ${sel.rows.map((r, i) => `<tr class="${r.id === me ? 'me' : ''} ${rz(i, sel.rows.length, sel.rows[0]?.pts)}"><td class="rkp">${['🥇', '🥈', '🥉'][i] || i + 1}</td><td><span class="tn">${teamBadge(r)}<span class="rn"><button class="lnk" data-who="${esc(r.id)}" title="Ver palpites">${esc(r.name)}</button>${teamOf(r) ? `<small class="rt">${esc(teamOf(r))}</small>` : ''}</span></span></td><td class="n">${r.ex}</td><td class="n">${r.win}</td><td class="n">${r.miss}</td><td class="n big">${r.pts}</td></tr>`).join('')}
      </tbody></table></div></div>
      ${rzLegend(sel.rows.length, sel.rows[0]?.pts)}<p style="color:var(--mute);font-size:14px">Toque no nome de alguém para ver os palpites. Os palpites dos outros só aparecem depois que o jogo termina.</p>${who ? picksPanel(who) : ''}`;
  } else {
    body = gs.length ? `<div class="ggrid">${gs.map((g, i) => { const top = g.rows[0], pos = g.rows.findIndex(r => r.id === me) + 1;
      return `<article class="gcard" style="--i:${Math.min(i, 12)};--h:${gHue(g)}"><div class="gc-hd"><span class="gwm" aria-hidden="true">${esc(g.name.charAt(0).toUpperCase())}</span>
        <span class="gpriv">🔒 Privado</span><h3>${esc(g.name)}</h3></div>
        <div class="gc-bd"><div class="gc-row">${avStack(g.rows)}<span class="gc-sub">${g.rows.length} ${g.rows.length === 1 ? 'membro' : 'membros'}</span>${pos ? `<span class="gbadge">Você: ${pos}º</span>` : ''}</div>
        <p class="gc-lead">${top && top.pts ? `👑 ${esc(top.name)} lidera com ${top.pts} pts` : 'Ninguém pontuou ainda'}</p>
        <div class="acts" style="margin-top:12px"><button class="btn" data-grp="${esc(g.code)}">Abrir grupo</button><button class="btn ghost" data-gcopy="${esc(g.code)}">Convidar</button></div></div></article>`; }).join('')}</div>`
      : `<div class="gempty"><div class="gempty-ic">🔒</div><h3>Você ainda não está em nenhum grupo</h3><p>${state.cloudOn ? 'Crie um grupo privado e compartilhe a senha com os amigos, ou entre com a senha que alguém te passou.' : 'Conectando ao banco…'}</p></div>`;
  }
  $('#v-grupos').innerHTML = cloudBanner() + (sel ? '' : groupForm()) + body;
}

/* pontos só dos jogos de uma rodada (mesma regra: 3 / 1 / x2 nos destaques) */
function ptsRound(picks, r) {
  return games().filter(g => g.round === r).reduce((s, g) => s + (points(picks[g.id], g) || 0) * mult(g) + scPts(g, picks), 0);
}
function statsRound(picks, r) {
  let ex = 0, win = 0, miss = 0, played = 0;
  games().filter(g => g.round === r).forEach(g => {
    const p = points(picks[g.id], g);
    if (p === 3) { ex++; played++; } else if (p === 1) { win++; played++; } else if (p === 0) { miss++; played++; }
  });
  return { ex, win, miss, played };
}
function rankRows() {
  const mode = state.rankMode || 'geral';
  const r = state.round || currentRound();
  let rows = Object.values(state.players).map(p => {
    const st = mode === 'rodada' ? statsRound(p.picks, r) : stats(p.picks);
    const pts = mode === 'rodada' ? ptsRound(p.picks, r) : ptsOf(p);
    const done = games().filter(g => g.done && p.picks[g.id]).length;
    const hits = st.ex + st.win;
    const pct = done ? Math.round((hits / done) * 100) : 0;
    return { ...p, pts, ...st, done, hits, pct };
  });
  if (mode === 'cravadas') rows.sort((a, b) => b.ex - a.ex || b.pts - a.pts || a.name.localeCompare(b.name, 'pt'));
  else if (mode === 'pct') rows.sort((a, b) => b.pct - a.pct || b.done - a.done || b.pts - a.pts || a.name.localeCompare(b.name, 'pt'));
  else rows.sort((a, b) => b.pts - a.pts || b.ex - a.ex || a.name.localeCompare(b.name, 'pt'));
  return rows;
}
function renderRanking() {
  const mode = state.rankMode || 'geral';
  const r = state.round || currentRound();
  const rows = rankRows();
  const sel = rows.find(x => x.id === state.who);
  const meRow = rows.find(x => x.id === state.me?.id);
  const mePos = meRow ? rows.indexOf(meRow) + 1 : 0;
  const maxPts = Math.max(1, ...rows.map(x => x.pts));
  const modes = [
    ['geral', 'Geral', 'Temporada inteira'],
    ['rodada', 'Rodada', RN(r)],
    ['cravadas', 'Cravadas', 'Placares exatos'],
    ['pct', 'Acerto %', 'Quem mais acerta']
  ];
  const metric = mode === 'cravadas' ? 'ex' : mode === 'pct' ? 'pct' : 'pts';
  const metricLabel = mode === 'cravadas' ? 'cravadas' : mode === 'pct' ? '% acerto' : 'pts';
  const metricVal = x => mode === 'pct' ? x.pct + '%' : (mode === 'cravadas' ? x.ex : x.pts);

  // pódio: 2º · 1º · 3º
  const top = [rows[1], rows[0], rows[2]];
  const podium = rows.length ? `<div class="rk-podium">${[1, 0, 2].map((ord, visual) => {
    const p = top[visual];
    if (!p) return `<div class="rk-pod rk-pod${ord + 1} empty"></div>`;
    const place = ord + 1;
    return `<button type="button" class="rk-pod rk-pod${place}${p.id === state.me?.id ? ' me' : ''}" data-who="${esc(p.id)}" style="--i:${visual}">
      <span class="rk-medal">${['🥈', '🥇', '🥉'][visual]}</span>
      <span class="rk-avatar">${avatarOf(p)}</span>
      <b class="rk-name">${esc(p.name)}</b>
      <small class="rk-team">${esc(teamOf(p) || '—')}</small>
      <strong class="rk-score">${metricVal(p)}</strong>
      <span class="rk-unit">${metricLabel}</span>
    </button>`;
  }).join('')}</div>` : '';

  const list = rows.length > 3 ? rows.slice(3).map((p, i) => {
    const pos = i + 4;
    const bar = Math.round((p.pts / maxPts) * 100);
    return `<button type="button" class="rk-row${p.id === state.me?.id ? ' me' : ''} ${rz(pos - 1, rows.length, rows[0]?.pts)}" data-who="${esc(p.id)}" style="--i:${Math.min(i, 12)}">
      <span class="rk-pos">${pos}</span>
      <span class="rk-who">${avatarOf(p)}<span class="rn"><b>${esc(p.name)}</b>${teamOf(p) ? `<small class="rt">${esc(teamOf(p))}</small>` : ''}</span></span>
      <span class="rk-stats"><i title="Cravadas">🎯 ${p.ex}</i><i title="Vencedor">✓ ${p.win}</i></span>
      <span class="rk-bar" aria-hidden="true"><i style="width:${bar}%"></i></span>
      <span class="rk-pts">${metricVal(p)}<small>${mode === 'pct' ? '' : metricLabel}</small></span>
    </button>`;
  }).join('') : '';

  const meCard = meRow ? `<div class="rk-me">
    <div class="rk-me-left"><span class="rk-me-pos">${mePos}º</span>
      <div><b>${esc(meRow.name)}</b><small>${mePos === 1 ? 'Você lidera o bolão 👑' : mePos <= 3 ? 'Você está no pódio 🔥' : `Você · ${meRow.pts} pts`}</small></div>
    </div>
    <div class="rk-me-nums"><span><b>${meRow.pts}</b> pts</span><span><b>${meRow.ex}</b> cravadas</span><span><b>${meRow.win}</b> vencedor</span></div>
  </div>` : '';

  const filters = `<div class="rk-filters" role="tablist" aria-label="Tipo de ranking">
    ${modes.map(([id, lab, tip]) => `<button type="button" role="tab" class="rk-f${mode === id ? ' on' : ''}" data-rmode="${id}" title="${esc(tip)}">${lab}</button>`).join('')}
  </div>`;

  const sub = mode === 'rodada'
    ? `<p class="rk-sub">Pontos só da <b>${esc(RN(r))}</b> · mesma regra: placar 3 · vencedor 1 · destaque x2</p>`
    : mode === 'cravadas'
    ? `<p class="rk-sub">Ordenado por <b>placares cravados</b> · em empate vale o total de pontos</p>`
    : mode === 'pct'
    ? `<p class="rk-sub">% de jogos com pelo menos o vencedor certo (entre os que você palpitou e já acabaram)</p>`
    : `<p class="rk-sub">Placar certo <b>3 pts</b> · vencedor/empate <b>1 pt</b> · jogo em destaque <b>x2</b></p>`;

  $('#v-ranking').innerHTML = cloudBanner() + `
  <section class="rk-hero">
    <div class="rk-hero-txt">
      <h2>Ranking</h2>
      <p>${rows.length ? `${rows.length} competidor${rows.length === 1 ? '' : 'es'} no bolão` : 'Entre e seja o primeiro'}</p>
    </div>
    <div class="rk-hero-orb" aria-hidden="true"><span>🏆</span></div>
  </section>
  ${filters}${sub}
  ${`${meCard}
  ${podium}
  ${rows.length > 3 ? `<div class="rk-list">${list}</div>` : rows.length ? '' : `<div class="empty">${state.cloudOn ? 'Ninguém entrou ainda. Seja o primeiro!' : 'Conectando ao banco…'}</div>`}
  ${rows.length && rows.length <= 3 ? `<p class="rk-sub" style="margin-top:8px">Toque em alguém do pódio para ver os palpites.</p>` : ''}
  ${rzLegend(rows.length, rows[0]?.pts)}
  <p class="rk-hint">Toque no nome para ver os palpites. Os dos outros só aparecem quando o jogo termina.</p>
  ${sel ? picksPanel(sel) : ''}`}`;
}
function allPicksView() {
  const p = mine(); if (!p) return `<div class="empty">Entre no bolão para ver todos os seus palpites.</div>`;
  const rounds = [...new Set(games().map(g => g.round).filter(Boolean))].sort((a, b) => a - b), cur = currentRound();
  if (!state.apOpen) state.apOpen = new Set([cur]);
  const all = games().filter(g => p.picks[g.id]), tot = ptsOf(p), st = stats(p.picks);
  const head = `<div class="psum ap-sum"><span><b>${all.length}</b> palpites</span><span><b>${tot}</b> pts</span><span><b>${st.ex}</b> cravadas</span><span><b>${games().filter(g => scResult(g, p.picks) === 'hit').length}</b> ⚽ artilheiros</span></div>`;
  const body = rounds.map(r => {
    const gl = games().filter(g => g.round === r).sort((a, b) => a.when - b.when), mine_ = gl.filter(g => p.picks[g.id] || (isFeat(g) && p.picks[scKey(g)]));
    const pts = ptsRound(p.picks, r), miss = gl.filter(g => !g.done && Date.now() < g.when && !p.picks[g.id]).length;
    const rows = mine_.map(g => {
      const pk = p.picks[g.id], pt = points(pk, g), sv = isFeat(g) ? p.picks[scKey(g)] : null, sr = scResult(g, p.picks), tot_ = g.done ? (pt || 0) * mult(g) + scPts(g, p.picks) : null;
      const tag = sv ? `<small class="sc-tag-s ${sr || ''}">⚽ ${esc(scName(sv))}${sr === 'hit' ? ' ✓ +' + SC_BONUS : sr === 'miss' ? ' ✗' : ''}</small>` : '';
      return `<li class="ap-g ${g.done ? (pt === 3 ? 'h3' : pt === 1 ? 'h1' : 'h0') : ''}"><div class="ap-t"><span class="tn">${badge(g.hb, 'mini')}${esc(g.home)}</span><b class="ap-pk">${pk ? esc(pk[0]) + ' × ' + esc(pk[1]) : '—'}</b><span class="tn r">${esc(g.away)}${badge(g.ab, 'mini')}</span></div>
        <div class="ap-m"><small>${g.done ? 'Real ' + g.hs + ' × ' + g.as : esc(fmt(g.when))}${isFeat(g) ? ' · 🔥 x2' : ''}</small>${tag}${tot_ === null ? '' : `<span class="pts p${pt === 3 ? 3 : pt === 1 ? 1 : 0}">+${tot_}</span>`}</div></li>`;
    }).join('');
    return `<details class="ap" data-ap="${r}" ${state.apOpen.has(r) ? 'open' : ''}><summary><b>${esc(RN(r))}</b><span class="ap-c">${mine_.length}/${gl.length}</span><span class="ap-p">${pts} pts</span></summary>
      ${rows ? `<ul class="ap-l">${rows}</ul>` : '<p class="ci-note" style="margin:8px 2px">Nenhum palpite nesta rodada.</p>'}${miss ? `<p class="ci-note" style="margin:6px 2px 2px">⏳ ${miss} ${miss === 1 ? 'jogo' : 'jogos'} ainda sem palpite</p>` : ''}</details>`;
  }).join('');
  return head + `<div class="ap-wrap">${body}</div>`;
}

/* ---------- time do coração ---------- */
const UFN = { RJ: 'Rio de Janeiro', SP: 'São Paulo', MG: 'Minas Gerais', RS: 'Rio Grande do Sul', BA: 'Bahia', CE: 'Ceará', PE: 'Pernambuco',
  PR: 'Paraná', SC: 'Santa Catarina', PA: 'Pará', GO: 'Goiás', MT: 'Mato Grosso', DF: 'Distrito Federal', ES: 'Espírito Santo' };
const TEAM_UF = [['flamengo', 'RJ'], ['fluminense', 'RJ'], ['botafogo', 'RJ'], ['vasco', 'RJ'], ['palmeiras', 'SP'], ['corinthians', 'SP'],
  ['sao paulo', 'SP'], ['santos', 'SP'], ['bragantino', 'SP'], ['mirassol', 'SP'], ['ponte preta', 'SP'], ['guarani', 'SP'], ['novorizontino', 'SP'],
  ['cruzeiro', 'MG'], ['america', 'MG'], ['mineiro', 'MG'], ['gremio', 'RS'], ['internacional', 'RS'], ['juventude', 'RS'], ['bahia', 'BA'],
  ['vitoria', 'BA'], ['ceara', 'CE'], ['fortaleza', 'CE'], ['sport', 'PE'], ['nautico', 'PE'], ['santa cruz', 'PE'], ['coritiba', 'PR'],
  ['parana', 'PR'], ['chapecoense', 'SC'], ['criciuma', 'SC'], ['avai', 'SC'], ['figueirense', 'SC'], ['remo', 'PA'], ['paysandu', 'PA'],
  ['goias', 'GO'], ['vila nova', 'GO'], ['cuiaba', 'MT'], ['brasiliense', 'DF'], ['vitoria-es', 'ES']];
function uf() { return ''; }
const ufLabel = () => 'Clubes';
function teamGroups() { const g = {}; teams().forEach(t => (g[uf(t[0])] ||= []).push(t));
  return Object.keys(g).sort((a, b) => (a === '') - (b === '') || (UFN[a] || '').localeCompare(UFN[b] || '', 'pt')).map(k => [k, g[k]]); }
const favTeam = () => { const t = state.me ? state.me.team : state.pendingTeam; return t ? teams().find(x => x[0] === t) : null; };
function toast(msg, bad) { let d = $('#toast'); if (!d) { d = document.createElement('div'); d.id = 'toast'; d.setAttribute('role', 'status'); document.body.appendChild(d); }
  d.textContent = msg; d.className = bad ? 'bad show' : 'show'; clearTimeout(toast.t); toast.t = setTimeout(() => d.classList.remove('show'), bad ? 9000 : 2600); }
const teamOf = p => { const t = p.id === state.me?.id ? (state.me.team || p.team) : p.team; return (t && teams().find(x => x[0] === t)?.[0]) || ''; };
function teamBadge(p) { const t = p.id === state.me?.id ? (state.me.team || p.team) : p.team, tm = t && teams().find(x => x[0] === t);
  return tm ? badge(tm[1], 'mini') : '<span class="tb0" title="Sem time do coração">♡</span>'; }
const photoOf = p => { const m = state.me; if (!p) return ''; if (m && p.id === m.id) return mine()?.photo ?? m.photo ?? ''; return p.photo || ''; };
const avatarOf = p => { const u = photoOf(p); return u ? `<img class="uph" src="${esc(u)}" alt="" loading="lazy">` : teamBadge(p); };
function favSelect(ph) { if (!teams().length) return ''; const f = favTeam();
  return `<button class="favbtn" data-fav>${f ? `${badge(f[1], 'mini')}<span>${esc(f[0])}</span><small>trocar</small>` : `<span>${ph}</span>`}</button>`; }
function openFav() {
  if (!teams().length) return;
  let d = $('#favdlg'); if (!d) { d = document.createElement('div'); d.id = 'favdlg'; d.className = 'modal'; document.body.appendChild(d); }
  const cur = favTeam()?.[0] || '';
  d.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Escolher time do coração">
    <div class="sh-top"><h3>Seu time do coração</h3><button class="x" data-close aria-label="Fechar">✕</button></div>
    <div class="sh-body">${teamGroups().map(([k, list]) => `<h4>${esc(ufLabel(k))}</h4><div class="opts">${list.map(([n, b]) =>
      `<button class="opt ${n === cur ? 'on' : ''}" data-pick="${esc(n)}">${badge(b, 'mini')}<span>${esc(n)}</span></button>`).join('')}</div>`).join('')}
    ${cur ? '<p><button class="btn ghost" data-pick="">Remover meu time</button></p>' : ''}</div></div>`;
  d.hidden = false; document.body.classList.add('noscroll');
}
function closeFav() { const d = $('#favdlg'); if (d) d.hidden = true; document.body.classList.remove('noscroll'); }
function setFav(v) {
  if (!state.me) { const nm = $('#nm')?.value, pin = $('#pin')?.value; state.pendingTeam = v; render();
    if ($('#nm')) { $('#nm').value = nm || ''; $('#pin').value = pin || ''; } return; } state.me.team = v; store.set('me', state.me); store.set('fav.' + state.me.id, v); store.set('asked.' + state.me.id, 1); const m = mine(); if (m) m.team = v;
  if (cloud.meta) cloud.meta(state.me.id, { team: v })
    .then(() => toast(v ? 'Time salvo ✓ todos veem no ranking' : 'Time removido ✓'))
    .catch(e => { state.cloudErr = cloudMsg(e) + ' (o time ficou salvo só neste aparelho)'; toast('⚠ O time NÃO foi salvo para os outros: ' + cloudMsg(e), true); render(); });
  render(); }

let warmed = false;   // baixa os escudos em segundo plano: a aba Times abre com tudo pronto
function warmCrests() {
  if (warmed || !games().length) return; warmed = true;
  setTimeout(() => { const seen = new Set(); games().forEach(g => [g.hb, g.ab].forEach(u => { if (u && !seen.has(u)) { seen.add(u); const i = new Image(); i.decoding = 'async'; i.src = u; } })); }, 1500);
}
function askFav() {   // quem já estava logado e nunca escolheu: pergunta o time do coração uma única vez
  if (state.favAsked || !state.me || state.me.team || !state.cloudOn || !teams().length) return;
  state.favAsked = 1; if (store.get('asked.' + state.me.id, 0)) return;
  store.set('asked.' + state.me.id, 1); openFav();
}
/* ---------- chaveamento (mata-mata) ---------- */
const need = r => r === 13 ? 1 : 2;   // jogos por confronto (a final é única)
function ties(r) {
  const L = games().filter(g => g.round === r).sort((a, b) => a.when - b.when), m = new Map(), out = [], tbd = [];
  L.forEach(g => {
    if (g.home === TBD || g.away === TBD) return tbd.push(g);
    const k = [g.home, g.away].sort().join('|'); let t = m.get(k);
    if (!t) { t = { a: g.home, ab: g.hb, b: g.away, bb: g.ab, legs: [] }; m.set(k, t); out.push(t); }
    t.legs.push(g);
  });
  tbd.slice(0, Math.ceil(tbd.length / need(r))).forEach(g => out.push({ tbd: true, legs: [g] }));
  out.forEach(t => {
    if (t.tbd) return;
    let sa = 0, sb = 0, n = 0;
    t.legs.forEach(g => { if (!g.done) return; n++; const ah = g.home === t.a; sa += ah ? g.hs : g.as; sb += ah ? g.as : g.hs; });
    t.sa = sa; t.sb = sb; t.n = n;
    if (n >= need(r)) {
      if (sa !== sb) t.w = sa > sb ? 'a' : 'b';
      else { const g = t.legs[t.legs.length - 1], ah = g.home === t.a; if (g.ph != null) t.w = (ah ? g.ph : g.pa) > (ah ? g.pa : g.ph) ? 'a' : 'b'; }
    }
  });
  return out;
}
function tieCard(t, r, i) {
  const d = g => new Date(g.when).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  if (t.tbd) { const g = t.legs[0];
    return `<div class="tie tbd" style="--i:${i}"><div class="tt">${badge(g.hb, 'mini')}<span>${esc(g.home)}</span></div><div class="tt">${badge(g.ab, 'mini')}<span>${esc(g.away)}</span></div><small>${need(r) === 2 ? 'Ida ' : ''}${d(g)}</small></div>`; }
  const lg = t.legs.map((g, k) => { const ah = g.home === t.a, lab = need(r) === 1 ? 'Jogo' : k ? 'Volta' : 'Ida';
    if (!g.done) return `${lab} ${d(g)}`;
    return `${lab} ${ah ? g.hs : g.as}×${ah ? g.as : g.hs}${g.ph != null ? ` (pên ${ah ? g.ph : g.pa}×${ah ? g.pa : g.ph})` : ''}`; }).join(' · ');
  return `<div class="tie ${t.w ? 'fin' : ''}" style="--i:${i}">${[['a', t.sa], ['b', t.sb]].map(([k, v]) =>
    `<div class="tt ${t.w === k ? 'w' : t.w ? 'l' : ''}">${badge(t[k + 'b'], 'mini')}<span>${esc(t[k])}</span><b>${t.n ? v : '–'}</b></div>`).join('')}<small>${lg}</small></div>`;
}
function nodeTeam(name, crest, cls = '', score) {
  const empty = !name || name === TBD;
  return `<div class="bn ${cls}${empty ? ' empty' : ''}" title="${esc(name || 'A definir')}">
    <div class="bn-ring">${empty ? '<span class="bn-q">?</span>' : badge(crest, 'bn-img')}</div>
    ${empty ? '' : `<span class="bn-n">${esc(name)}</span>`}
    ${!empty && score != null && score !== '' ? `<b class="bn-s">${score}</b>` : ''}
  </div>`;
}
function matchNode(t, r, i, side) {
  if (!t) return `<div class="bm empty" style="--i:${i}"><div class="bm-pair">${nodeTeam('', '')}${nodeTeam('', '')}</div></div>`;
  if (t.tbd) {
    const g = t.legs[0];
    return `<div class="bm tbd" style="--i:${i}" data-side="${side}">
      <div class="bm-pair">${nodeTeam(g.home, g.hb)}${nodeTeam(g.away, g.ab)}</div>
      <small class="bm-meta">${need(r) === 2 ? 'Ida · ' : ''}${new Date(g.when).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</small>
    </div>`;
  }
  const wa = t.w === 'a', wb = t.w === 'b';
  const lg = t.legs.map((g, k) => {
    const ah = g.home === t.a, lab = need(r) === 1 ? '' : (k ? 'V' : 'I');
    if (!g.done) return lab ? lab + ' ' + new Date(g.when).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : new Date(g.when).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    return (lab ? lab + ' ' : '') + (ah ? g.hs : g.as) + '×' + (ah ? g.as : g.hs) + (g.ph != null ? ` (p ${ah ? g.ph : g.pa}×${ah ? g.pa : g.ph})` : '');
  }).join(' · ');
  return `<div class="bm ${t.w ? 'fin' : ''}" style="--i:${i}" data-side="${side}">
    <div class="bm-pair">
      ${nodeTeam(t.a, t.ab, wa ? 'win' : (t.w ? 'lose' : ''), t.n ? t.sa : null)}
      ${nodeTeam(t.b, t.bb, wb ? 'win' : (t.w ? 'lose' : ''), t.n ? t.sb : null)}
    </div>
    <small class="bm-meta">${lg}</small>
  </div>`;
}
function halfCol(list, r, side, slots) {
  const filled = list.slice(0, slots);
  while (filled.length < slots) filled.push(null);
  return `<div class="bk-col" data-r="${r}" data-side="${side}">
    <h4>${RN(r)}</h4>
    <div class="bk-stack">${filled.map((t, i) => matchNode(t, r, i, side)).join('')}</div>
  </div>`;
}
function renderChave() {
  const box = $('#v-chave');
  if (!games().length) { box.innerHTML = state.loading ? skel() : '<div class="empty">Carregando jogos…</div>'; return; }

  const mode = state.chaveMode || 'chave';
  const po = ties(9), r16 = ties(10), qf = ties(11), sf = ties(12), fin = ties(13);
  const split = (arr) => {
    const mid = Math.ceil(arr.length / 2);
    return [arr.slice(0, mid), arr.slice(mid)];
  };
  const [r16L, r16R] = split(r16.length ? r16 : Array(8).fill(null));
  const [qfL, qfR] = split(qf.length ? qf : Array(4).fill(null));
  const [sfL, sfR] = split(sf.length ? sf : Array(2).fill(null));
  while (r16L.length < 4) r16L.push(null); while (r16R.length < 4) r16R.push(null);
  while (qfL.length < 2) qfL.push(null); while (qfR.length < 2) qfR.push(null);
  while (sfL.length < 1) sfL.push(null); while (sfR.length < 1) sfR.push(null);

  const poSlots = po.length ? po.slice(0, 8) : [];
  while (poSlots.length < 8) poSlots.push(null);

  const finalTie = fin[0] || null;
  let champ = null, champCrest = '';
  if (finalTie && finalTie.w) {
    champ = finalTie.w === 'a' ? finalTie.a : finalTie.b;
    champCrest = finalTie.w === 'a' ? finalTie.ab : finalTie.bb;
  }

  const menu = `<div class="bk-nav">
    <button type="button" class="bk-hm" data-bkmenu aria-haspopup="true" aria-expanded="false">
      <span aria-hidden="true">☰</span>
      <span class="bk-hm-l">${mode === 'playoffs' ? 'Playoffs' : 'Chaveamento'}</span>
    </button>
    <div id="bkmenu" class="hmenu bk-menu" role="menu" hidden>
      <button type="button" role="menuitem" data-cmode="chave" class="${mode === 'chave' ? 'on' : ''}">🏆 Chaveamento<span class="bk-hm-sub">Oitavas → Final</span></button>
      <button type="button" role="menuitem" data-cmode="playoffs" class="${mode === 'playoffs' ? 'on' : ''}">⚡ Playoffs<span class="bk-hm-sub">9º–24º · ida e volta</span></button>
    </div>
  </div>`;

  let body;
  if (mode === 'playoffs') {
    body = `
    <p class="bk-format">9º ao 24º da fase de liga · <b>ida e volta</b> · 8 vencedores avançam às oitavas</p>
    <div class="bk-po-page">
      <div class="bk-po-grid">${poSlots.map((t, i) => matchNode(t, 9, i, 'po')).join('')}</div>
    </div>
    <p class="bk-note">Os 8 melhores da liga já estão nas oitavas. Quem passar nos playoffs completa a chave de 16.</p>`;
  } else {
    body = `
    <p class="bk-format">1º ao 8º <b>direto</b> · vencedores dos playoffs entram nas oitavas · 25º–36º eliminados</p>
    <div class="bk-tree">
      <div class="bk-side left">
        ${halfCol(r16L, 10, 'L', 4)}
        ${halfCol(qfL, 11, 'L', 2)}
        ${halfCol(sfL, 12, 'L', 1)}
      </div>
      <div class="bk-center">
        <svg class="bk-taca" viewBox="0 0 120 150" aria-hidden="true"><use href="#taca"/></svg>
        <p class="bk-tlabel">UEFA<br>CHAMPIONS<br>LEAGUE</p>
      </div>
      <div class="bk-side right">
        ${halfCol(sfR, 12, 'R', 1)}
        ${halfCol(qfR, 11, 'R', 2)}
        ${halfCol(r16R, 10, 'R', 4)}
      </div>
    </div>
    <div class="bk-final">
      <h4>Final</h4>
      ${finalTie ? matchNode(finalTie, 13, 0, 'F') : `<div class="bm empty"><div class="bm-pair">${nodeTeam('', '')}${nodeTeam('', '')}</div></div>`}
      <div class="bk-champ ${champ ? 'on' : ''}">
        ${champ ? nodeTeam(champ, champCrest, 'champ') : '<div class="bn empty champ"><div class="bn-ring"><span class="bn-q">🏆</span></div><span class="bn-n">Campeão</span></div>'}
      </div>
    </div>
    <p class="bk-note">Mata-mata em ida e volta (final em jogo único). Use o menu ☰ para ver os <b>Playoffs</b>.</p>`;
  }

  // ----- versão celular: lista por fase, igual à aba Jogos -----
  const KO = [9, 10, 11, 12, 13];
  const byR = { 9: po, 10: r16, 11: qf, 12: sf, 13: fin };
  if (!KO.includes(state.bkRound)) {
    const cur = KO.find(r => byR[r].some(t => t.tbd || !t.w));
    state.bkRound = cur || 13;
  }
  const br = state.bkRound, bl = byR[br];
  const lst = bl.length ? bl : [];
  const bkMob = `<div class="bk-mobile">
    <div class="bar">
      <button class="nav" data-br="-1" ${br <= 9 ? 'disabled' : ''} aria-label="Fase anterior">‹</button>
      <select id="bksel" aria-label="Escolher fase">${KO.map(n => `<option value="${n}" ${n === br ? 'selected' : ''}>${RN(n)}</option>`).join('')}</select>
      <button class="nav" data-br="1" ${br >= 13 ? 'disabled' : ''} aria-label="Próxima fase">›</button>
    </div>
    <p class="bnote">${br === 9 ? '9º ao 24º da fase de liga · ida e volta · 8 vencedores avançam às oitavas' : br === 13 ? 'Final em jogo único' : 'Confronto em ida e volta'}</p>
    ${lst.length ? `<div class="grid">${lst.map((t, i) => tieCard(t, br, i)).join('')}</div>` : '<div class="empty">Confrontos ainda não definidos.</div>'}
    ${br === 13 && champ ? `<div class="bk-mchamp"><svg viewBox="0 0 120 150" aria-hidden="true"><use href="#taca"/></svg><div><small>Campeão</small><b>${esc(champ)}</b></div></div>` : ''}
  </div>`;

  box.innerHTML = `
  <div class="bk-poster bk-desk">
    <header class="bk-head">
      <span class="bk-star" aria-hidden="true">★</span>
      <h2>CHAVEAMENTO<br><em>UEFA Champions League 2026/27</em></h2>
      <span class="bk-star" aria-hidden="true">★</span>
    </header>
    ${menu}
    ${body}
  </div>
  ${bkMob}`;
}
function render() {
  setPts(); state.rx = rxIndex(); warmCrests(); askFav();
  if (state.view === 'jogos') renderJogos();
  else if (state.view === 'times') renderTimes();
  else if (state.view === 'chave') renderChave();
  else if (state.view === 'class') renderClass();
  else if (state.view === 'art') renderArt();
  else if (state.view === 'grupos') renderGrupos();
  else if (state.view === 'usuario') renderUsuario();
  else renderRanking();
  if (state.gd && $('#gddlg') && !$('#gddlg').hidden) fillGd();
}
function renderSafe() { // não apaga o que a pessoa está digitando
  if (document.activeElement?.matches?.('input,textarea,select')) { setPts(); return; }
  render();
}
const VIEWS = ['jogos', 'times', 'chave', 'class', 'art', 'ranking', 'grupos', 'usuario'];
function swapView(v, dir) {
  state.view = v; play(String(dir || ''));
  document.querySelectorAll('#tabs button, .hnav button').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  syncMenu(v);
  VIEWS.forEach(k => $('#v-' + k).hidden = k !== v);
  $('#hero').hidden = v !== 'jogos';
  render(); centerTab();
}
/* ---------- menu hambúrguer (Jogos, Classificação, Artilharia) ---------- */
const HM_NAMES = { jogos: 'Jogos', class: 'Classificação', art: 'Artilharia' };
function syncMenu(v) {
  const inside = v in HM_NAMES;
  document.querySelectorAll('[data-hm]').forEach(b => { b.classList.toggle('on', inside); const l = b.querySelector('.hm-l'); if (l) l.textContent = inside ? HM_NAMES[v] : 'Futebol'; });
  document.querySelectorAll('#hmenu button').forEach(b => b.classList.toggle('on', b.dataset.view === v));
}
function closeHm() { const m = $('#hmenu'); if (!m || m.hidden || m.classList.contains('closing')) return; document.querySelectorAll('[data-hm]').forEach(b => b.setAttribute('aria-expanded', 'false')); m.classList.add('closing'); setTimeout(() => { m.hidden = true; m.classList.remove('closing'); }, 160); }
function toggleHm(btn) {
  const m = $('#hmenu'); if (!m.hidden) return closeHm();
  m.classList.remove('closing'); m.hidden = false; const r = btn.getBoundingClientRect();
  if (innerWidth <= 820) {   // barra inferior: abre pra cima
    m.style.top = Math.max(8, Math.round(r.top - m.offsetHeight - 10)) + 'px';
    m.style.left = Math.max(8, Math.min(r.left + r.width / 2 - m.offsetWidth / 2, innerWidth - m.offsetWidth - 8)) + 'px';
  } else {   // menu lateral: abre ao lado
    m.style.top = Math.max(8, Math.min(Math.round(r.top), innerHeight - m.offsetHeight - 8)) + 'px';
    m.style.left = Math.round(r.right + 10) + 'px';
  }
  btn.setAttribute('aria-expanded', 'true'); m.querySelector('button')?.focus({ preventScroll: true });
}
addEventListener('resize', closeHm);
addEventListener('scroll', closeHm, { passive: true });

function centerTab() { // celular: mantém a aba ativa no meio da barra
  const c = document.querySelector('.tabs-in'), b = c && c.querySelector('button.on');
  if (c && b && c.scrollWidth > c.clientWidth) c.scrollTo({ left: b.offsetLeft - (c.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' });
}
/* transição: só a bola cruza a tela rolando; o conteúdo some e volta por baixo dela */
function ballWipe(v, dir) {   // (nome mantido) agora quem cruza a tela é a taça
  const fx = document.createElement('div'); fx.id = 'ballfx';
  fx.innerHTML = '<i class="bf-shadow"></i><span class="bf-ball"><span class="bf-hop"><svg class="bf-taca" viewBox="0 0 120 150" aria-hidden="true"><use href="#taca"/></svg></span></span>';
  if (dir < 0) fx.style.transform = 'scaleX(-1)';
  document.body.appendChild(fx);
  const W = innerWidth, D = 800, size = W < 600 ? 104 : 140, from = -(size + 30), to = W + 30;
  fx.style.setProperty('--bs', size + 'px');
  const o = { duration: D, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' };
  const move = [{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }];
  fx.querySelector('.bf-ball').animate(move, o);
  fx.querySelector('.bf-shadow').animate(move, o);
  fx.querySelector('.bf-taca').animate([{ transform: 'rotate(-7deg)' }, { transform: 'rotate(7deg)', offset: .25 }, { transform: 'rotate(-7deg)', offset: .5 },
    { transform: 'rotate(7deg)', offset: .75 }, { transform: 'rotate(0deg)' }], { duration: D, easing: 'ease-in-out', fill: 'forwards' });
  fx.querySelector('.bf-hop').animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-22px)', offset: .25 }, { transform: 'translateY(0)', offset: .5 },
    { transform: 'translateY(-12px)', offset: .75 }, { transform: 'translateY(0)' }], { duration: D, easing: 'ease-in-out', fill: 'forwards' });
  const m = $('main'), sl = 28 * dir;
  const out = m.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-sl}px)` }], { duration: D * .45, easing: 'ease-in', fill: 'forwards' });
  setTimeout(() => {
    swapView(v, dir); scrollTo({ top: 0, behavior: 'instant' }); out.cancel();
    m.animate([{ opacity: 0, transform: `translateX(${sl}px)` }, { opacity: 1, transform: 'none' }], { duration: D * .5, easing: 'ease-out' });
  }, D * .5);
  setTimeout(() => fx.remove(), D + 60);
}
const LITE = matchMedia('(max-width: 820px), (hover: none)');   // celular/tablet: sem a bola cruzando a tela
function liteSwap(v, dir) {   // troca na hora + um leve deslize (só opacity/transform, barato pro celular)
  swapView(v, dir); scrollTo({ top: 0, behavior: 'instant' });
  $('main').animate([{ opacity: 0, transform: `translateX(${14 * dir}px)` }, { opacity: 1, transform: 'none' }], { duration: 170, easing: 'ease-out' });
}
function show(v) {
  const dir = Math.sign(VIEWS.indexOf(v) - VIEWS.indexOf(state.view));
  if (document.getElementById('ballfx')) return;
  if (!dir) return swapView(v, dir);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return swapView(v, dir);
  ballWipe(v, dir);
}


/* ---------- aba Usuário: perfil, foto e meus palpites ---------- */
function renderUsuario() {
  const box = $('#v-usuario'), m = state.me;
  const hero = `<section class="rk-hero"><div class="rk-hero-txt"><h2>Usuário</h2><p>${m ? esc(m.name) : 'Entre para palpitar'}</p></div><div class="rk-hero-orb" aria-hidden="true"><span>👤</span></div></section>`;
  if (!m) { box.innerHTML = cloudBanner() + hero + loginPanel(); return; }
  const mode = state.userMode === 'palpites' ? 'palpites' : 'perfil';
  const items = [['perfil', 'Perfil', 'Foto, time e conta'], ['palpites', 'Meus palpites', 'Todas as rodadas']];
  const bar = `<div class="rk-filters">
    <button type="button" class="rk-f on" data-rmenu aria-haspopup="true" aria-expanded="false">${items.find(x => x[0] === mode)[1]}</button>
    <button type="button" class="rk-f-more on" data-rmenu aria-haspopup="true" aria-expanded="false" aria-label="Menu do usuário">☰</button>
  </div>
  <div id="rmenu" class="hmenu rk-menu" role="menu" hidden>
    ${items.map(([id, lab, tip]) => `<button type="button" role="menuitem" data-umode="${id}" class="${mode === id ? 'on' : ''}">${lab}<small style="opacity:.7;font-weight:500"> — ${esc(tip)}</small></button>`).join('')}
  </div>`;
  let body;
  if (mode === 'palpites') body = `<p class="rk-sub">Todos os <b>seus palpites</b>, rodada por rodada · toque na rodada para abrir</p>` + allPicksView();
  else {
    const ph = photoOf(m), rows = rankRows(), me = rows.find(x => x.id === m.id), pos = me ? rows.indexOf(me) + 1 : 0;
    body = `<div class="panel uprof">
      <div class="uhead">
        <button type="button" class="uav" data-photo aria-label="${ph ? 'Trocar foto' : 'Adicionar foto'}">${ph ? `<img src="${esc(ph)}" alt="">` : `<span>${esc((m.name || '?').trim().charAt(0).toUpperCase())}</span>`}<i class="uav-cam" aria-hidden="true">📷</i></button>
        <div class="uinfo"><b>${esc(m.name)}</b><small>${me ? `${me.pts} pts · ${pos}º no ranking` : 'Você está no bolão'}</small></div>
      </div>
      <input type="file" id="photoin" accept="image/*" hidden>
      <div class="acts"><button type="button" class="btn" data-photo>${ph ? 'Trocar foto' : 'Adicionar foto'}</button>${ph ? '<button type="button" class="btn ghost" data-photorm>Remover foto</button>' : ''}</div>
      <p class="uhint">A foto é opcional, assim como o time. Todos veem ela no ranking.</p>
      <label style="margin-top:14px">Seu time do coração</label>${favSelect('Escolher meu time ♥')}
      <div class="acts" style="margin-top:14px"><button class="btn ghost" id="logout">Sair</button></div></div>`;
  }
  box.innerHTML = cloudBanner() + hero + bar + body;
}
function setPhoto(v) {
  const m = state.me; if (!m) return;
  m.photo = v; store.set('me', m); const mp = mine(); if (mp) mp.photo = v;
  render();
  if (cloud.meta) cloud.meta(m.id, { photo: v })
    .then(() => toast(v ? 'Foto salva ✓ todos veem no ranking' : 'Foto removida ✓'))
    .catch(e => toast('⚠ A foto NÃO foi salva para os outros: ' + cloudMsg(e), true));
}
function pickPhoto(file) {   // recorta quadrado, reduz para 192px e salva como JPEG leve
  if (!file || !/^image\//.test(file.type)) return toast('Escolha uma imagem', true);
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => {
    const S = 192, c = document.createElement('canvas'); c.width = c.height = S;
    const k = Math.min(img.width, img.height), sx = (img.width - k) / 2, sy = (img.height - k) / 2;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, S, S); x.drawImage(img, sx, sy, k, k, 0, 0, S, S);
    URL.revokeObjectURL(url); setPhoto(c.toDataURL('image/jpeg', .82));
  };
  img.onerror = () => { URL.revokeObjectURL(url); toast('Não consegui abrir essa imagem', true); };
  img.src = url;
}
document.addEventListener('change', e => { if (e.target.id === 'photoin') { pickPhoto(e.target.files[0]); e.target.value = ''; } });

/* ---------- eventos ---------- */
document.addEventListener('click', async e => {
  if (!e.target.closest('#tpick')) $('#tpick')?.classList.remove('open');
  if (!e.target.closest('#hmenu,[data-hm]')) closeHm();
  if (!e.target.closest('#rmenu,[data-rmenu]')) { const m = $('#rmenu'); if (m && !m.hidden) { m.hidden = true; document.querySelectorAll('[data-rmenu]').forEach(b => b.setAttribute('aria-expanded', 'false')); } }
  if (!e.target.closest('#bkmenu,[data-bkmenu]')) { const m = $('#bkmenu'); if (m && !m.hidden) { m.hidden = true; document.querySelectorAll('[data-bkmenu]').forEach(b => b.setAttribute('aria-expanded', 'false')); } }
  const gdEl = e.target.closest('[data-gd]'); if (gdEl && !e.target.closest('input,select')) return openGd(gdEl.dataset.gd);
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.gcol) { state.gcol = +t.dataset.gcol; document.querySelectorAll('.gsw').forEach(b => { const on = b === t; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }); navigator.vibrate?.(10); return; }
  if (t.dataset.gdclose !== undefined) return closeGd();
  if (t.dataset.gdtab) { state.gdTab = t.dataset.gdtab; return fillGd(); }
  if (t.dataset.hm !== undefined) return toggleHm(t);
  if (t.closest('#hmenu')) closeHm();
  if (t.dataset.tmenu !== undefined) { const o = $('#tpick').classList.toggle('open'); t.setAttribute('aria-expanded', o); return; }
  if (t.dataset.sc) return state.me ? openSc(t.dataset.sc) : show('usuario');
  if (t.dataset.scclose !== undefined) return closeSc();
  if (t.dataset.scside) { state.sc.side = t.dataset.scside; state.sc.q = ''; const q = $('#scq'); if (q) q.value = '';
    document.querySelectorAll('#scdlg .sc-tab').forEach(b => b.classList.toggle('on', b.dataset.scside === state.sc.side)); $('#sclist').innerHTML = scList(); return; }
  if (t.dataset.scpick !== undefined) return saveSc(t.dataset.scpick);
  if (t.dataset.fav !== undefined) return openFav();
  if (t.dataset.close !== undefined) return closeFav();
  if (t.dataset.pick !== undefined) { setFav(t.dataset.pick); return closeFav(); }
  if (t.dataset.rx) {
    if (!state.me) return;
    const [gid, tid, em] = t.dataset.rx.split('|'), key = 'R:' + gid + ':' + tid, val = myPicks()[key] === em ? null : em; t.disabled = true;
    try { await cloud.save(state.me.id, { [key]: val }); if (mine()) mine().picks[key] = val; navigator.vibrate?.(20); }
    catch (err) { toast('⚠ ' + cloudMsg(err), true); }
    return render();
  }
  if (t.dataset.cmode) {
    state.chaveMode = t.dataset.cmode; store.set('chaveMode', state.chaveMode);
    const m = $('#bkmenu'); if (m) { m.hidden = true; m.classList.remove('closing'); }
    document.querySelectorAll('[data-bkmenu]').forEach(b => b.setAttribute('aria-expanded', 'false'));
    return render();
  }
  if (t.dataset.bkmenu !== undefined) {
    const m = $('#bkmenu'); if (!m) return;
    const open = m.hidden;
    if (open) {
      m.hidden = false; m.classList.remove('closing');
      const r = t.getBoundingClientRect();
      m.style.top = Math.round(r.bottom + 8) + 'px';
      m.style.left = Math.max(8, Math.min(r.left, innerWidth - (m.offsetWidth || 220) - 8)) + 'px';
      t.setAttribute('aria-expanded', 'true');
    } else {
      t.setAttribute('aria-expanded', 'false');
      m.classList.add('closing');
      setTimeout(() => { m.hidden = true; m.classList.remove('closing'); }, 160);
    }
    return;
  }
  if (t.dataset.photo !== undefined) return $('#photoin')?.click();
  if (t.dataset.photorm !== undefined) return setPhoto('');
  if (t.dataset.umode) {
    state.userMode = t.dataset.umode; store.set('userMode', state.userMode);
    const m = $('#rmenu'); if (m) { m.hidden = true; m.classList.remove('closing'); }
    return render();
  }
  if (t.dataset.rmode) {
    state.rankMode = t.dataset.rmode; store.set('rankMode', state.rankMode);
    const m = $('#rmenu'); if (m) { m.hidden = true; m.classList.remove('closing'); }
    document.querySelectorAll('[data-rmenu]').forEach(b => b.setAttribute('aria-expanded', 'false'));
    return render();
  }
  if (t.dataset.rmenu !== undefined) {
    const m = $('#rmenu'); if (!m) return;
    const open = m.hidden;
    if (open) {
      m.hidden = false; m.classList.remove('closing');
      const r = t.getBoundingClientRect();
      m.style.top = Math.round(r.bottom + 8) + 'px';
      m.style.left = Math.max(8, Math.min(r.left, innerWidth - (m.offsetWidth || 210) - 8)) + 'px';
      t.setAttribute('aria-expanded', 'true');
    } else {
      t.setAttribute('aria-expanded', 'false');
      m.classList.add('closing');
      setTimeout(() => { m.hidden = true; m.classList.remove('closing'); }, 160);
    }
    return;
  }
  if (t.dataset.view) return show(t.dataset.view);
  if (t.dataset.grp !== undefined) { setGrp(t.dataset.grp); state.who = ''; return render(); }
  if (t.dataset.gjoin) { t.disabled = true; try { await joinGroup(t.dataset.gjoin); toast('Você entrou no grupo ✓'); } catch (e2) { toast('⚠ ' + groupErr(e2), true); } return render(); }
  if (t.dataset.gcopycode) { try { await navigator.clipboard.writeText(fmtCode(t.dataset.gcopycode)); toast('Senha copiada ✓'); } catch { toast('Senha: ' + fmtCode(t.dataset.gcopycode), true); } return; }
  if (t.dataset.gcopy) { try { await navigator.clipboard.writeText(inviteText(t.dataset.gcopy)); toast('Convite copiado ✓'); } catch { toast('Não consegui copiar. Senha: ' + fmtCode(t.dataset.gcopy), true); } return; }
  if (t.dataset.gleave) { const c = t.dataset.gleave;
    if (!confirm(`Sair do grupo "${groupName(c)}"?`)) return;
    try { await cloud.leaveGroup(state.me.id, c); if (mine()?.groups) delete mine().groups[c]; setGrp(''); toast('Você saiu do grupo'); }
    catch (err) { toast('⚠ ' + groupErr(err), true); } return render(); }
  if (t.id === 'gcreate' || t.id === 'gjoin') {
    const err = $('#gerr'); err.textContent = ''; t.disabled = true;
    try { if (t.id === 'gcreate') await createGroup($('#gnm').value, state.gcol); else await joinGroup($('#gcd').value); toast('Grupo salvo ✓'); render(); }
    catch (e2) { const m = groupErr(e2); err.textContent = m; toast('⚠ ' + m, true); t.disabled = false; }
    return;
  }
  if (t.dataset.who !== undefined) { state.who = state.who === t.dataset.who ? '' : t.dataset.who; return render(); }
  if (t.dataset.br) { state.bkRound = Math.min(13, Math.max(9, state.bkRound + +t.dataset.br)); play(t.dataset.br); return render(); }
  if (t.dataset.r) { state.round = Math.min(ROUNDS, Math.max(1, state.round + +t.dataset.r)); play(t.dataset.r); return render(); }
  if (t.dataset.team) { state.team = t.dataset.team; store.set('team', state.team); play(); return render(); }
  if (t.id === 'savetok') { state.token = $('#tok').value.trim(); store.set('token', state.token); return bootstrap(true); }
  if (t.id === 'logout') { state.me = null; setGrp(''); state.pendingTeam = ''; store.set('me', null); return render(); }
  if (t.id === 'login') {
    t.disabled = true; $('#lerr').textContent = '';
    try { await login($('#nm').value, $('#pin').value); render();
      if (!state.me.team && teams().length && !store.get('asked.' + state.me.id, 0)) { store.set('asked.' + state.me.id, 1); openFav(); }   // pergunta o time só na 1ª vez
    }
    catch (err) { $('#lerr').textContent = err.code ? cloudMsg(err) : err.message; t.disabled = false; }
    return;
  }
  if (t.id === 'saveall') {
    if (!state.me) return show('usuario');
    const { out, partial } = collectPicks(), n = Object.keys(out).length;
    if (!n) { toast(partial ? 'Preencha os dois lados do placar para salvar' : 'Nenhum palpite novo para salvar', true); return; }
    t.disabled = true; t.textContent = 'Salvando…';
    try { await cloud.save(state.me.id, out); const p = mine(); if (p) Object.assign(p.picks, out); Object.keys(out).forEach(k => delete state.draft[k]); navigator.vibrate?.(30);
      toast(`${n} ${n === 1 ? 'palpite salvo' : 'palpites salvos'} ✓` + (partial ? ` (${partial} incompleto${partial > 1 ? 's' : ''} ficou de fora)` : '')); }
    catch (err) { state.cloudErr = cloudMsg(err); toast('⚠ ' + cloudMsg(err), true); }
    return render();
  }
  if (t.dataset.save) {
    if (!state.me) return show('usuario');
    const id = t.dataset.save, c = t.closest('.game');
    const h = c.querySelector('[data-h]').value, a = c.querySelector('[data-a]').value;
    if (h === '' || a === '') { t.textContent = 'Preencha os dois'; return setTimeout(render, 1200); }
    const g = games().find(x => x.id === id);
    if (g && Date.now() >= g.when) return render();
    const pick = [Math.max(0, +h | 0), Math.max(0, +a | 0)];
    t.disabled = true; t.textContent = 'Salvando…';
    try { await cloud.save(state.me.id, { [id]: pick }); delete state.draft[id]; if (mine()) mine().picks[id] = pick; t.textContent = 'Salvo ✓'; c.classList.add('flash'); t.classList.add('pop'); navigator.vibrate?.(30); }
    catch (err) { t.textContent = 'Erro ao salvar'; state.cloudErr = cloudMsg(err); }
    return setTimeout(render, 800);
  }
});
document.addEventListener('change', e => { if (e.target.id === 'bksel') { const d = Math.sign(+e.target.value - state.bkRound); state.bkRound = +e.target.value; play(String(d)); render(); return; }
  if (e.target.id === 'rsel') { const d = Math.sign(+e.target.value - state.round); state.round = +e.target.value; play(String(d)); render(); } });

$('#theme').onclick = () => {
  const root = document.documentElement, btn = $('#theme'), n = root.dataset.theme === 'dark' ? 'light' : 'dark';
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // véu com a cor do tema antigo: cobre, troca o tema por baixo e some devagar (só opacidade = leve)
  const veil = calm ? null : document.createElement('div');
  if (veil) {
    veil.style.cssText = 'position:fixed;inset:0;z-index:2000;pointer-events:none;will-change:opacity;background:' + getComputedStyle(root).getPropertyValue('--bg').trim();
    document.body.appendChild(veil);
  }
  root.dataset.theme = n; store.set('theme', n); icon();
  btn.animate([{ transform: 'rotate(-180deg) scale(.6)' }, { transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.3,1.4,.5,1)' });
  if (veil) veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, easing: 'ease-out' }).onfinish = () => veil.remove();
};
const icon = () => $('#theme').textContent = document.documentElement.dataset.theme === 'dark' ? '☀' : '☾';
icon();

document.addEventListener('toggle', e => { const d = e.target; if (d.dataset?.ap) (state.apOpen ||= new Set())[d.open ? 'add' : 'delete'](+d.dataset.ap);
  if (d.dataset?.g) (state.openG ||= new Set())[d.open ? 'add' : 'delete'](d.dataset.g);
  if (d.dataset?.i) (state.openI ||= new Set())[d.open ? 'add' : 'delete'](d.dataset.i); }, true);
$('.brand').onclick = () => show('jogos');
document.addEventListener('click', e => { if (e.target.id === 'favdlg') closeFav(); if (e.target.id === 'scdlg') closeSc(); if (e.target.id === 'gddlg') closeGd(); });
document.addEventListener('input', e => { if (e.target.id === 'scq') { state.sc.q = e.target.value; $('#sclist').innerHTML = scList(); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeHm(); closeFav(); closeSc(); closeGd(); $('#tpick')?.classList.remove('open'); } });
let sx = 0, sy = 0;
document.addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
document.addEventListener('touchend', e => {
  if (state.view !== 'jogos' || !games().length || e.target.closest('input,select,.chips,.panel,details,.modal')) return;
  const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
  if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
  const d = dx < 0 ? 1 : -1; state.round = Math.min(ROUNDS, Math.max(1, state.round + d)); play(String(d)); render();
}, { passive: true });
play(); render();
bootstrap();
startCloud();
syncMenu(state.view);
