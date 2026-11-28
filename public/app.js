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
let summaryKey = '';
let summaryDismissed = false;
let summaryCanvas = null;
let inviteCode = '';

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
  $('summary').classList.add('hidden');
  $('inviteGate').classList.add('hidden');
  inviteCode = '';
  $('lobby').classList.remove('hidden');
  $('stage').textContent = '';
  $('history').textContent = '';
  $('summaryPoster').textContent = '';
  roomState = null;
  lastStageKey = '';
  summaryKey = '';
  summaryDismissed = false;
  summaryCanvas = null;
}

function showRoom() {
  $('lobby').classList.add('hidden');
  $('inviteGate').classList.add('hidden');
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
      if (!res.ok) {
        clearRoom();
        if (inviteCode) {
          if (myName) tryInviteJoin(myName);
          else showInviteGate();
        }
      }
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
  syncWinOptions();
  const shared = new URLSearchParams(location.search).get('room');
  if (!shared) return;

  inviteCode = shared.toUpperCase();
  $('joinCode').value = inviteCode;
  if (currentCode && currentCode !== inviteCode) clearRoom();

  if (currentCode === inviteCode && myToken) {
    toast('正在回到游戏室…');
  } else if (myName) {
    tryInviteJoin(myName);
  } else {
    showInviteGate();
  }
}

function showInviteGate(error) {
  $('lobby').classList.add('hidden');
  $('room').classList.add('hidden');
  $('summary').classList.add('hidden');
  $('inviteGate').classList.remove('hidden');
  $('inviteCode').textContent = inviteCode;
  $('inviteName').value = myName;
  const hint = $('inviteHint');
  hint.textContent = error || '写下你的名字，直接进入游戏室。';
  hint.classList.toggle('error', !!error);
}

async function tryInviteJoin(name) {
  if (!inviteCode) return;
  if (!socket.connected) {
    socket.once('connect', () => tryInviteJoin(name));
    return;
  }
  const res = await ask('joinRoom', { name, code: inviteCode });
  if (!res.ok) {
    showInviteGate(res.error);
    return;
  }
  $('inviteGate').classList.add('hidden');
  toast('已进入游戏室');
}

$('inviteJoinBtn').addEventListener('click', () => {
  const name = $('inviteName').value.trim();
  if (!name) return toast('请先写下你的名字', true);
  myName = name;
  store.set('tl_name', name);
  tryInviteJoin(name);
});

$('inviteLobbyBtn').addEventListener('click', () => {
  inviteCode = '';
  $('inviteGate').classList.add('hidden');
  $('lobby').classList.remove('hidden');
  $('joinCode').value = new URLSearchParams(location.search).get('room')?.toUpperCase() || '';
});

$('inviteName').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('inviteJoinBtn').click();
});

function syncWinOptions() {
  const select = $('winCount');
  const max = Number($('playerCount').value);
  const previous = Number(select.dataset.max || max);
  Array.from(select.options).forEach((opt) => {
    const n = Number(opt.value);
    opt.disabled = n > max;
    opt.textContent = n === max ? `全员同词（${n} 人）` : `任意 ${n} 人同词即结束`;
  });
  if (Number(select.value) > max || Number(select.value) === previous) select.value = String(max);
  select.dataset.max = String(max);
}

$('playerCount').addEventListener('change', syncWinOptions);

$('createBtn').addEventListener('click', async () => {
  inviteCode = '';
  const name = $('nameInput').value.trim();
  if (!name) return toast('请先写下你的名字', true);
  myName = name;
  store.set('tl_name', name);
  const res = await ask('createRoom', {
    name,
    maxPlayers: Number($('playerCount').value),
    winCount: Number($('winCount').value)
  });
  if (!res.ok) return toast(res.error, true);
  currentCode = res.code;
  history.replaceState(null, '', location.pathname + '?room=' + res.code);
  draftWord = '';
  draftNote = '';
  lastRound = 0;
  toast('游戏室已备好，把邀请链接发给朋友吧');
});

$('joinBtn').addEventListener('click', async () => {
  inviteCode = '';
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
  toast('已加入游戏室');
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
    toast('已离开游戏室');
  }
  if (action === 'openSummary') {
    summaryDismissed = false;
    syncSummary(roomState, true);
  }
});

$('summary').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  if (action === 'download') return downloadSummary();
  if (action === 'closeSummary') {
    summaryDismissed = true;
    $('summary').classList.add('hidden');
    return;
  }
  if (action === 'reset') {
    const res = await ask('resetGame', {});
    if (!res.ok) toast(res.error, true);
    return;
  }
  if (action === 'leave') {
    await ask('leaveRoom', {});
    clearRoom();
    history.replaceState(null, '', location.pathname);
    showLobby();
    toast('已离开游戏室');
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

function winCountOf(s) {
  return Math.min(s.maxPlayers || s.players.length, Math.max(2, Number(s.winCount) || s.players.length));
}

function winLabel(s, short) {
  const n = winCountOf(s);
  if (n >= s.players.length) return short ? '全员同词' : `全员同词（${s.players.length} 人）`;
  return short ? `${n} 人同词` : `${n} 人同词即链接`;
}

function stageKey(s) {
  const me = s.players.find((p) => p.id === socket.id);
  return [s.state, s.round, me ? me.submitted : false, s.players.length, s.match ? s.match.round : ''].join('|');
}

function render() {
  const s = roomState;
  if (!s) return;
  $('roomCode').textContent = s.code;
  $('countBadge').textContent = `${s.players.length} / ${s.maxPlayers} 人`;
  $('modeBadge').textContent = winLabel(s);
  renderPlayers(s);
  const key = stageKey(s);
  if (key !== lastStageKey) {
    renderStage(s);
    lastStageKey = key;
  }
  updateProgress(s);
  renderHistory(s);
  syncSummary(s);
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
    card.appendChild(el('h2', 'stage-title', '游戏室已备好画布'));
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
    stats.appendChild(el('span', null, winLabel(s)));
    card.appendChild(stats);

    const cta = el('div', 'cta-row');
    const show = el('button', 'btn btn-primary', '查看分享页 / 下载图片');
    show.dataset.action = 'openSummary';
    cta.appendChild(show);
    if (isHost) {
      const again = el('button', 'btn btn-ghost', '再来一局');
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
  head.appendChild(el('span', null, winLabel(s, true)));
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

/* ---------- 结算分享页 ---------- */

const SUMMARY_FONT = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Hiragino Sans GB", system-ui, sans-serif';

function syncSummary(s, forceShow) {
  if (!s || s.state !== 'finished') {
    $('summary').classList.add('hidden');
    return;
  }
  const key = [s.code, s.match ? s.match.round : '', s.match ? s.match.word : '', s.entries.length].join('|');
  if (key !== summaryKey || !summaryCanvas) {
    summaryKey = key;
    summaryDismissed = false;
    summaryCanvas = buildSummaryCanvas(s);
    const box = $('summaryPoster');
    box.textContent = '';
    box.appendChild(summaryCanvas);
  }
  if (forceShow || !summaryDismissed) {
    $('summary').classList.remove('hidden');
    const hostBtn = $('summary').querySelector('.host-only');
    if (hostBtn) hostBtn.classList.toggle('hidden', s.hostId !== socket.id);
  }
}

function downloadSummary() {
  if (!summaryCanvas) return toast('分享图还没有准备好', true);
  summaryCanvas.toBlob((blob) => {
    if (!blob) return toast('生成图片失败，请重试', true);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const word = roomState && roomState.match ? roomState.match.word : '思维链接';
    const safe = String(word).replace(/[\\/:*?"<>|]/g, '').slice(0, 20) || '思维链接';
    a.href = url;
    a.download = `思维链接-${safe}-${new Date().toISOString().slice(0, 10)}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('分享图已下载，发给朋友看看吧');
  }, 'image/png');
}

function summaryFont(size, weight) {
  return `${weight || 700} ${size}px ${SUMMARY_FONT}`;
}

function wrapLines(ctx, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const ch of Array.from(String(text == null ? '' : text))) {
    if (ch === '\n') {
      lines.push(line);
      line = '';
      continue;
    }
    if (ctx.measureText(line + ch).width > maxWidth && line) {
      lines.push(line);
      line = ch;
    } else {
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

function roundedPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawChip(ctx, text, x, y, height, bg) {
  ctx.font = summaryFont(15, 800);
  const w = Math.ceil(ctx.measureText(text).width) + 28;
  ctx.fillStyle = bg;
  roundedPath(ctx, x, y, w, height, 13);
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#26262b';
  ctx.stroke();
  ctx.fillStyle = '#26262b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + w / 2, y + height / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  return w;
}

function buildSummaryCanvas(s) {
  const W = 1000;
  const PAD = 48;
  const entries = s.entries.slice().reverse();
  const latest = s.entries.length ? s.entries[s.entries.length - 1].round : -1;
  const word = s.match ? s.match.word : '';
  const matchRound = s.match ? s.match.round : s.round;
  const modeLabel = winLabel(s, true);

  const measure = document.createElement('canvas').getContext('2d');
  const layouts = entries.map((entry) => {
    const rows = [];
    for (let i = 0; i < entry.items.length; i += 2) {
      const pair = entry.items.slice(i, i + 2);
      measure.font = summaryFont(30, 800);
      const words = pair.map((item) => wrapLines(measure, item.word || '—', 370));
      measure.font = summaryFont(16, 600);
      const notes = pair.map((item) => wrapLines(measure, item.note ? `“${item.note}”` : '（没有留下思路）', 370));
      const height = Math.max(104, ...pair.map((_, k) => 94 + (words[k].length - 1) * 38 + notes[k].length * 24));
      rows.push({ pair, words, notes, height });
    }
    const height = 60 + rows.reduce((sum, row, i) => sum + row.height + (i ? 12 : 0), 0) + 18;
    return { entry, rows, height };
  });

  const roundsHeight = layouts.reduce((sum, l) => sum + l.height + 18, 0);
  const bannerY = 150;
  const statsY = bannerY + 196 + 26;
  const sectionY = statsY + 36 + 34;
  const roundsY = sectionY + 34;
  const footerY = roundsY + roundsHeight + 18;
  const H = footerY + 58;

  const scale = Math.max(1, Math.min(2, 16000 / H));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  canvas.className = 'summary-canvas';
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#fffdf6';
  ctx.fillRect(0, 0, W, H);

  // 漫画网点纸
  ctx.fillStyle = 'rgba(38,38,43,0.09)';
  for (let y = 24; y < H; y += 24) {
    for (let x = 24; x < W; x += 24) {
      ctx.beginPath();
      ctx.arc(x, y, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.strokeStyle = '#26262b';
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, W - 12, H - 12);

  // 页头：基本形状
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#26262b';
  ctx.fillStyle = '#ff6f6b';
  ctx.beginPath();
  ctx.arc(78, 78, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.save();
  ctx.translate(126, 78);
  ctx.rotate(-0.12);
  ctx.fillStyle = '#5ec7c0';
  ctx.fillRect(-17, -17, 34, 34);
  ctx.strokeRect(-17, -17, 34, 34);
  ctx.restore();
  ctx.fillStyle = '#b39ddb';
  ctx.beginPath();
  ctx.moveTo(898, 100);
  ctx.lineTo(924, 54);
  ctx.lineTo(950, 100);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#26262b';
  ctx.font = summaryFont(48, 800);
  ctx.fillText('思维链接', W / 2, 100);
  ctx.font = summaryFont(15, 800);
  ctx.fillStyle = '#66636a';
  ctx.fillText('THINK · WRITE · LINK  /  分享这一刻', W / 2, 128);

  // 达成横幅
  ctx.save();
  roundedPath(ctx, PAD, bannerY, W - PAD * 2, 196, 22);
  ctx.clip();
  ctx.fillStyle = '#ffd36e';
  ctx.fillRect(PAD, bannerY, W - PAD * 2, 196);
  ctx.strokeStyle = 'rgba(38,38,43,0.18)';
  ctx.lineWidth = 3;
  const cx = W / 2;
  const cy = bannerY + 98;
  for (let i = 0; i < 24; i += 1) {
    const a = (Math.PI * 2 * i) / 24;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 30, cy + Math.sin(a) * 30);
    ctx.lineTo(cx + Math.cos(a) * 700, cy + Math.sin(a) * 700);
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = '#26262b';
  ctx.lineWidth = 3;
  roundedPath(ctx, PAD, bannerY, W - PAD * 2, 196, 22);
  ctx.stroke();

  ctx.fillStyle = '#fffdf6';
  roundedPath(ctx, cx - 82, bannerY + 20, 164, 30, 4);
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#26262b';
  ctx.font = summaryFont(15, 800);
  ctx.fillText('思维链接达成', cx, bannerY + 41);
  const wordSize = Math.max(22, Math.min(84, 640 / Math.max(1, Array.from(word).length)));
  ctx.font = summaryFont(wordSize, 800);
  ctx.fillText(word || '—', cx, bannerY + 143);
  ctx.font = summaryFont(17, 700);
  ctx.fillText(`第 ${matchRound} 轮 · ${s.players.length} 位玩家 · ${modeLabel}`, cx, bannerY + 177);

  // 统计贴纸
  let chipX = cx - 220;
  chipX += drawChip(ctx, `共 ${s.entries.length} 轮`, chipX, statsY, 36, '#daf2ef') + 10;
  chipX += drawChip(ctx, `${s.players.length} 位玩家`, chipX, statsY, 36, '#ffe1de') + 10;
  drawChip(ctx, `房间 ${s.code}`, chipX, statsY, 36, '#ffffff');

  // 回顾标题
  ctx.textAlign = 'left';
  ctx.fillStyle = '#26262b';
  ctx.font = summaryFont(25, 800);
  ctx.fillText('全部词语回顾', PAD, sectionY + 25);
  ctx.textAlign = 'right';
  ctx.font = summaryFont(14, 700);
  ctx.fillStyle = '#77747b';
  ctx.fillText('最新一轮在最上方', W - PAD, sectionY + 24);

  // 每一轮：左右两栏
  let y = roundsY;
  layouts.forEach((layout) => {
    const bx = PAD;
    const bw = W - PAD * 2;
    if (layout.entry.round === latest) {
      ctx.strokeStyle = '#ffd36e';
      ctx.lineWidth = 8;
      roundedPath(ctx, bx - 3, y - 3, bw + 6, layout.height + 6, 20);
      ctx.stroke();
    }
    ctx.fillStyle = '#fffdf6';
    roundedPath(ctx, bx, y, bw, layout.height, 17);
    ctx.fill();
    ctx.strokeStyle = '#26262b';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#26262b';
    ctx.font = summaryFont(24, 800);
    ctx.fillText(`第 ${layout.entry.round} 轮`, bx + 20, y + 34);
    ctx.font = summaryFont(14, 700);
    ctx.fillStyle = '#77747b';
    ctx.fillText(modeLabel, bx + 118, y + 33);
    if (layout.entry.round === latest) {
      ctx.fillStyle = '#ffd36e';
      roundedPath(ctx, bx + bw - 76, y + 13, 56, 26, 3);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#26262b';
      ctx.stroke();
      ctx.fillStyle = '#26262b';
      ctx.font = summaryFont(14, 800);
      ctx.fillText('最新', bx + bw - 64, y + 31);
    }

    let ry = y + 60;
    const gap = 12;
    const cw = (bw - 36 - gap) / 2;
    layout.rows.forEach((row, ri) => {
      row.pair.forEach((item, ci) => {
        const cardX = bx + 18 + ci * (cw + gap);
        ctx.fillStyle = '#ffffff';
        roundedPath(ctx, cardX, ry, cw, row.height, 12);
        ctx.fill();
        ctx.strokeStyle = '#26262b';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = item.color || '#b39ddb';
        ctx.save();
        roundedPath(ctx, cardX, ry, cw, row.height, 12);
        ctx.clip();
        ctx.fillRect(cardX, ry, 7, row.height);
        ctx.restore();

        ctx.textAlign = 'left';
        ctx.fillStyle = '#66636a';
        ctx.font = summaryFont(15, 800);
        ctx.fillText(item.name, cardX + 18, ry + 26);
        ctx.fillStyle = '#26262b';
        ctx.font = summaryFont(30, 800);
        row.words[ci].forEach((line, li) => ctx.fillText(line, cardX + 18, ry + 64 + li * 38));
        const noteY = ry + 64 + (row.words[ci].length - 1) * 38 + 28;
        ctx.fillStyle = '#5c5a61';
        ctx.font = summaryFont(16, 600);
        row.notes[ci].forEach((line, li) => ctx.fillText(line, cardX + 18, noteY + li * 24));

        const linked = !!(s.match && s.match.round === layout.entry.round && s.match.playerIds.includes(item.playerId));
        if (linked) {
          ctx.fillStyle = '#ffd36e';
          roundedPath(ctx, cardX + cw - 92, ry + 10, 80, 24, 2);
          ctx.fill();
          ctx.strokeStyle = '#26262b';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.fillStyle = '#26262b';
          ctx.font = summaryFont(12, 800);
          ctx.fillText('思维链接', cardX + cw - 83, ry + 27);
        }
      });
      ry += row.height + (ri < layout.rows.length - 1 ? 12 : 0);
    });
    y += layout.height + 18;
  });

  // 页脚
  ctx.strokeStyle = '#26262b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD, footerY);
  ctx.lineTo(W - PAD, footerY);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#26262b';
  ctx.font = summaryFont(16, 800);
  ctx.fillText('思维链接 · 思维相同的一瞬间', cx, footerY + 28);
  ctx.fillStyle = '#77747b';
  ctx.font = summaryFont(13, 700);
  ctx.fillText(new Date().toLocaleDateString('zh-CN') + ' · ' + location.host, cx, footerY + 48);
  return canvas;
}

init();
