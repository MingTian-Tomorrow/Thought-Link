'use strict';

const socket = io();
const $ = (id) => document.getElementById(id);

const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
  remove(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
};

let myToken = store.get('tl_token') || '';
let myName = store.get('tl_name') || '';
let currentCode = store.get('tl_code') || '';
let roomState = null;
let draftWord = '';
let draftNote = '';
let lastStageKey = '';
let lastRound = 0;
let toastTimer = null;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function ask(event, data) {
  return new Promise((resolve) => {
    socket.emit(event, data || {}, (res) => resolve(res && res.ok !== undefined ? res : { ok: false, error: '连接异常，请重试' }));
  });
}

function toast(message, isError) {
  const t = $('toast');
  t.textContent = message;
  t.classList.toggle('error', !!isError);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}

function showLobby() {
  $('room').classList.add('hidden');
  $('lobby').classList.remove('hidden');
  $('stage').textContent = '';
  $('history').textContent = '';
  roomState = null;
  lastStageKey = '';
}

function showRoom() {
  $('lobby').classList.add('hidden');
  $('room').classList.remove('hidden');
}

function clearRoom() {
  currentCode = '';
  store.remove('tl_code');
  store.remove('tl_token');
  myToken = '';
}

/* ---------- 连接与事件 ---------- */

socket.on('connect', () => {
  if (currentCode && myToken) {
    ask('rejoinRoom', { code: currentCode, token: myToken }).then((res) => {
      if (!res.ok) clearRoom();
    });
  }
});

socket.on('connect_error', () => toast('无法连接到服务器，请检查网络', true));

socket.on('yourToken', (token) => {
  myToken = token;
  store.set('tl_token', token);
});

socket.on('roomState', (state) => {
  roomState = state;
  currentCode = state.code;
  store.set('tl_code', state.code);
  if (state.round !== lastRound) {
    draftWord = '';
    draftNote = '';
    lastRound = state.round;
  }
  showRoom();
  render();
});

/* ---------- 大厅 ---------- */

function init() {
  $('nameInput').value = myName;
  const shared = new URLSearchParams(location.search).get('room');
  if (shared) $('joinCode').value = shared.toUpperCase();
}

$('createBtn').addEventListener('click', async () => {
  const name = $('nameInput').value.trim();
  if (!name) return toast('请先写下你的名字', true);
  myName = name;
  store.set('tl_name', name);
  const res = await ask('createRoom', {
    name,
    maxPlayers: Number($('playerCount').value),
    winMode: $('winMode').value
  });
  if (!res.ok) return toast(res.error, true);
  currentCode = res.code;
  history.replaceState(null, '', location.pathname + '?room=' + res.code);
  draftWord = '';
  draftNote = '';
  lastRound = 0;
  toast('画室已备好，把邀请链接发给朋友吧');
});

$('joinBtn').addEventListener('click', async () => {
  const name = $('nameInput').value.trim();
  if (!name) return toast('请先写下你的名字', true);
  const code = $('joinCode').value.trim().toUpperCase();
  if (code.length !== 6) return toast('请输入 6 位房间号', true);
  myName = name;
  store.set('tl_name', name);
  const res = await ask('joinRoom', { name, code });
  if (!res.ok) return toast(res.error, true);
  currentCode = res.code;
  history.replaceState(null, '', location.pathname + '?room=' + res.code);
  draftWord = '';
  draftNote = '';
  lastRound = 0;
  toast('已加入画室');
});

/* ---------- 交互 ---------- */

$('stage').addEventListener('input', (e) => {
  if (e.target.id === 'wordInput') draftWord = e.target.value;
  if (e.target.id === 'noteInput') draftNote = e.target.value;
});

$('stage').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'wordInput') {
    e.preventDefault();
    doSubmit();
  }
});

document.querySelector('.room-view').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;

  if (action === 'submit') return doSubmit();

  if (action === 'start') {
    const res = await ask('startGame', {});
    if (!res.ok) toast(res.error, true);
    return;
  }
  if (action === 'reset') {
    const res = await ask('resetGame', {});
    if (!res.ok) toast(res.error, true);
    return;
  }
  if (action === 'kick') {
    const res = await ask('removePlayer', { playerId: btn.dataset.pid });
    if (!res.ok) toast(res.error, true);
    return;
  }
  if (action === 'copy') {
    const link = location.origin + location.pathname + '?room=' + currentCode;
    try {
      await navigator.clipboard.writeText(link);
      toast('邀请链接已复制');
    } catch (err) {
      toast('房间号：' + currentCode);
    }
    return;
  }
  if (action === 'leave') {
    await ask('leaveRoom', {});
    clearRoom();
    history.replaceState(null, '', location.pathname);
    showLobby();
    toast('已离开画室');
  }
});

async function doSubmit() {
  const w = $('wordInput');
  const n = $('noteInput');
  if (w) draftWord = w.value;
  if (n) draftNote = n.value;
  const res = await ask('submitWord', { word: draftWord, note: draftNote });
  if (!res.ok) return toast(res.error, true);
  draftWord = '';
  draftNote = '';
}

/* ---------- 渲染 ---------- */

function stageKey(s) {
  const me = s.players.find((p) => p.id === socket.id);
  return [s.state, s.round, me ? me.submitted : false, s.players.length, s.match ? s.match.round : ''].join('|');
}

function render() {
  const s = roomState;
  if (!s) return;
  $('roomCode').textContent = s.code;
  $('countBadge').textContent = `${s.players.length} / ${s.maxPlayers} 人`;
  $('modeBadge').textContent = s.winMode === 'pair' ? '两人同词即链接' : '全员同词才链接';
  renderPlayers(s);
  const key = stageKey(s);
  if (key !== lastStageKey) {
    renderStage(s);
    lastStageKey = key;
  }
  updateProgress(s);
  renderHistory(s);
}

function renderPlayers(s) {
  const strip = $('playersStrip');
  strip.textContent = '';
  const isHost = s.hostId === socket.id;
  const statusOf = (p) => {
    if (!p.connected) return '暂时离开';
    if (s.state === 'waiting') return '已就位';
    if (s.state === 'submitting') return p.submitted ? '已封存' : '思考中…';
    return '已揭晓';
  };

  s.players.forEach((p) => {
    const chip = el('div', 'player-chip' + (p.connected ? '' : ' offline'));
    chip.style.setProperty('--pc', p.color);
    chip.appendChild(el('div', 'player-avatar', p.name.slice(0, 1).toUpperCase()));
    const meta = el('div', 'player-meta');
    meta.appendChild(el('div', 'player-name', p.name));
    meta.appendChild(el('div', 'player-status', statusOf(p)));
    chip.appendChild(meta);
    if (p.isHost) chip.appendChild(el('span', 'player-host', '房主'));
    if (isHost && !p.connected && p.id !== socket.id) {
      const kick = el('button', 'kick-btn', '×');
      kick.dataset.action = 'kick';
      kick.dataset.pid = p.id;
      kick.title = '移除该玩家';
      chip.appendChild(kick);
    }
    strip.appendChild(chip);
  });
}

function renderStage(s) {
  const stage = $('stage');
  stage.textContent = '';
  const me = s.players.find((p) => p.id === socket.id);
  const isHost = s.hostId === socket.id;
  const card = el('div', 'stage-card');

  if (s.state === 'waiting') {
    card.appendChild(el('div', 'round-kicker', 'WAITING ROOM'));
    card.appendChild(el('h2', 'stage-title', '画室已备好画布'));
    card.appendChild(el('p', 'stage-desc', isHost ? '把邀请链接发给朋友，人到齐后由你开始。' : '等待房主开始游戏…'));
    const cta = el('div', 'cta-row');
    if (isHost) {
      const start = el('button', 'btn btn-primary', s.players.length < 2 ? '至少需要 2 位玩家' : '开始第一轮');
      start.dataset.action = 'start';
      start.disabled = s.players.length < 2 || s.players.some((p) => !p.connected);
      cta.appendChild(start);
    } else {
      card.appendChild(el('div', 'sealed-mark', '✦'));
    }
    card.appendChild(cta);
  } else if (s.state === 'submitting') {
    card.appendChild(el('div', 'round-kicker', `ROUND ${String(s.round).padStart(2, '0')}`));
    if (me && me.submitted) {
      card.appendChild(el('div', 'sealed-mark', '✦'));
      card.appendChild(el('h2', 'stage-title', '你的词已封存'));
      card.appendChild(el('p', 'stage-desc', '等所有人都写下词，画布就会展开。'));
      const counter = el('p', 'stage-desc');
      counter.dataset.role = 'wait-count';
      card.appendChild(counter);
    } else {
      card.appendChild(el('h2', 'stage-title', `第 ${s.round} 轮 · 写下你脑海中的第一个词`));
      card.appendChild(el('p', 'stage-desc', '不要犹豫，写下最先浮现的词；再留下你的思路。'));
      const word = el('input', 'word-input');
      word.id = 'wordInput';
      word.type = 'text';
      word.maxLength = 40;
      word.placeholder = '一个词';
      word.autocomplete = 'off';
      word.value = draftWord;
      const note = el('textarea', 'note-input');
      note.id = 'noteInput';
      note.maxLength = 200;
      note.placeholder = '你的思路是？（选填，例如：想到上一轮的…）';
      note.value = draftNote;
      const cta = el('div', 'cta-row');
      const submit = el('button', 'btn btn-primary', '封存并提交');
      submit.dataset.action = 'submit';
      cta.appendChild(submit);
      card.append(word, note, cta);
    }
    const dots = el('div', 'progress-dots');
    for (let i = 0; i < s.players.length; i += 1) dots.appendChild(el('i'));
    card.appendChild(dots);
  } else if (s.state === 'finished') {
    const banner = el('div', 'match-banner');
    banner.appendChild(el('span', 'match-ribbon', '思维链接达成'));
    banner.appendChild(el('div', 'match-word', s.match ? s.match.word : ''));
    banner.appendChild(el('p', 'match-text', `在第 ${s.match ? s.match.round : s.round} 轮，你们写下了同一个词。`));
    card.appendChild(banner);

    const stats = el('div', 'summary-stats');
    stats.appendChild(el('span', null, `共 ${s.entries.length} 轮`));
    stats.appendChild(el('span', null, `${s.players.length} 位玩家`));
    stats.appendChild(el('span', null, s.winMode === 'pair' ? '两人同词即链接' : '全员同词才链接'));
    card.appendChild(stats);

    card.appendChild(el('h3', 'summary-title', '全部词语回顾'));
    const wrap = el('div', 'summary-rounds');
    const latest = s.entries.length ? s.entries[s.entries.length - 1].round : -1;
    s.entries.slice().reverse().forEach((entry) => {
      wrap.appendChild(buildRoundBlock(s, entry, entry.round === latest));
    });
    card.appendChild(wrap);

    const cta = el('div', 'cta-row');
    if (isHost) {
      const again = el('button', 'btn btn-primary', '再来一局');
      again.dataset.action = 'reset';
      cta.appendChild(again);
    }
    const back = el('button', 'btn btn-ghost', '返回大厅');
    back.dataset.action = 'leave';
    cta.appendChild(back);
    card.appendChild(cta);
  }

  stage.appendChild(card);
}

function updateProgress(s) {
  const dots = $('stage').querySelector('.progress-dots');
  if (dots) {
    Array.from(dots.children).forEach((d, i) => d.classList.toggle('on', i < s.submittedCount));
  }
  const counter = $('stage').querySelector('[data-role="wait-count"]');
  if (counter) counter.textContent = `已封存 ${s.submittedCount} / ${s.players.length}`;
}

function buildRoundBlock(s, entry, isLatest) {
  const block = el('div', 'round-block' + (isLatest ? ' latest' : ''));
  const head = el('div', 'round-head');
  head.appendChild(el('h3', null, `第 ${entry.round} 轮`));
  head.appendChild(el('span', null, s.winMode === 'pair' ? '两两配对' : '全员同词'));
  if (isLatest) head.appendChild(el('span', 'latest-tag', '最新'));
  block.appendChild(head);
  const grid = el('div', 'round-grid');
  entry.items.forEach((item) => {
    const linked = !!(s.match && s.match.round === entry.round && s.match.playerIds.includes(item.playerId));
    const card = el('div', 'word-card' + (linked ? ' linked' : ''));
    card.style.setProperty('--pc', item.color);
    card.appendChild(el('div', 'who', item.name));
    card.appendChild(el('div', 'the-word', item.word));
    card.appendChild(el('div', 'the-note', item.note ? `“${item.note}”` : '（没有留下思路）'));
    if (linked) card.appendChild(el('span', 'link-stamp', '思维链接'));
    grid.appendChild(card);
  });
  block.appendChild(grid);
  return block;
}

function renderHistory(s) {
  const box = $('history');
  box.textContent = '';
  // 总结页自带全部回合回顾，不再重复渲染下方历史
  if (s.state === 'finished') {
    box.classList.add('hidden');
    return;
  }
  box.classList.remove('hidden');
  const latest = s.entries.length ? s.entries[s.entries.length - 1].round : -1;
  s.entries.slice().reverse().forEach((entry) => {
    box.appendChild(buildRoundBlock(s, entry, entry.round === latest));
  });
}

init();
