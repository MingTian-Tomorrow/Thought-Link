'use strict';

const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PLAYER_COLORS = ['#8b6ba8', '#cf7d8f', '#709c86', '#c6995d', '#6f92b7', '#b47d62'];

/** @type {Map<string, any>} */
const rooms = new Map();

// 浏览量统计：在 Render 配置 CF_ANALYTICS_TOKEN 后自动启用 Cloudflare Web Analytics
app.get('/analytics.js', (req, res) => {
  const token = clean(process.env.CF_ANALYTICS_TOKEN || '', 80);
  res.type('application/javascript').set('Cache-Control', 'no-cache');
  if (!token) return res.send('/* 未配置 CF_ANALYTICS_TOKEN，统计未启用 */');
  res.send('(function(){var s=document.createElement("script");s.defer=true;s.src="https://static.cloudflareinsights.com/beacon.min.js";s.setAttribute("data-cf-beacon",JSON.stringify({token:' + JSON.stringify(token) + ',spa:true}));document.head.appendChild(s);})();');
});

app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (req, res) => {
  res.json({ ok: true, rooms: rooms.size, uptime: Math.floor(process.uptime()) });
});

function makeCode() {
  let code;
  do {
    code = Array.from(crypto.randomBytes(6), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
  } while (rooms.has(code));
  return code;
}

function makeToken() {
  return crypto.randomBytes(16).toString('hex');
}

function clean(value, max) {
  return String(value == null ? '' : value).trim().slice(0, max);
}

function norm(word) {
  return clean(word, 40).toLowerCase().replace(/\s+/g, '');
}

function findRoom(code) {
  return rooms.get(clean(code, 12).toUpperCase());
}

function publicState(room) {
  return {
    code: room.code,
    state: room.state,
    round: room.round,
    maxPlayers: room.maxPlayers,
    winMode: room.winMode,
    hostId: room.hostId,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      connected: p.connected,
      isHost: p.id === room.hostId,
      submitted: room.submissions.has(p.id)
    })),
    entries: room.entries,
    submittedCount: room.submissions.size,
    match: room.state === 'finished' ? room.match : null
  };
}

function broadcast(code) {
  const room = rooms.get(code);
  if (room) io.to(code).emit('roomState', publicState(room));
}

function getContext(socket) {
  const code = socket.data.roomCode;
  const room = code && rooms.get(code);
  if (!room) return null;
  const player = room.players.find((p) => p.id === socket.id);
  return player ? { room, player } : null;
}

function leaveCurrent(socket) {
  const code = socket.data.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  if (room) {
    const player = room.players.find((p) => p.id === socket.id);
    if (player) {
      const wasHost = room.hostId === player.id;
      room.players = room.players.filter((p) => p.id !== socket.id);
      room.submissions.delete(socket.id);
      if (wasHost && room.players.length) room.hostId = room.players[0].id;
      if (!room.players.length) rooms.delete(code);
      else broadcast(code);
    }
  }
  socket.leave(code);
  socket.data.roomCode = null;
  socket.data.playerId = null;
}

function migrateId(room, player, oldId, newId) {
  if (oldId === newId) return;
  if (room.submissions.has(oldId)) {
    const value = room.submissions.get(oldId);
    room.submissions.delete(oldId);
    room.submissions.set(newId, value);
  }
  if (room.hostId === oldId) room.hostId = newId;
  room.entries.forEach((entry) => {
    entry.items.forEach((item) => {
      if (item.playerId === oldId) item.playerId = newId;
    });
  });
  if (room.match) {
    room.match.playerIds = room.match.playerIds.map((id) => (id === oldId ? newId : id));
  }
  player.id = newId;
}

function reveal(room) {
  const items = room.players.map((p) => {
    const s = room.submissions.get(p.id) || { word: '（未提交）', note: '', normalized: '' };
    return { playerId: p.id, name: p.name, color: p.color, word: s.word, note: s.note };
  });
  room.entries.push({ round: room.round, items });

  const groups = new Map();
  items.forEach((item) => {
    const key = norm(item.word);
    if (!key) return;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  });

  let matched = null;
  if (room.winMode === 'all' && room.players.length >= 2 && groups.size === 1) {
    const key = groups.keys().next().value;
    matched = {
      word: groups.get(key)[0].word,
      round: room.round,
      playerIds: groups.get(key).map((i) => i.playerId)
    };
  } else if (room.winMode === 'pair') {
    for (const [key, list] of groups) {
      if (list.length >= 2) {
        matched = {
          word: list[0].word,
          round: room.round,
          playerIds: list.map((i) => i.playerId)
        };
        break;
      }
    }
  }

  room.match = matched;
  // 全部提交后立即揭晓，并直接进入下一轮；不再需要房主手动点击
  room.state = matched ? 'finished' : 'submitting';
  if (!matched) room.round += 1;
  room.submissions.clear();
  broadcast(room.code);
}

io.on('connection', (socket) => {
  socket.on('createRoom', (data, ack) => {
    try {
      const name = clean(data && data.name, 20);
      if (!name) return ack && ack({ ok: false, error: '请先写下你的名字' });
      leaveCurrent(socket);
      const maxPlayers = Math.min(6, Math.max(2, parseInt(data.maxPlayers, 10) || 2));
      const winMode = data && data.winMode === 'pair' ? 'pair' : 'all';
      const code = makeCode();
      const player = {
        id: socket.id,
        token: makeToken(),
        name,
        color: PLAYER_COLORS[0],
        connected: true,
        disconnectedAt: null
      };
      const room = {
        code,
        hostId: socket.id,
        players: [player],
        maxPlayers,
        winMode,
        state: 'waiting',
        round: 0,
        entries: [],
        submissions: new Map(),
        match: null
      };
      rooms.set(code, room);
      socket.join(code);
      socket.data.roomCode = code;
      socket.data.playerId = player.id;
      socket.emit('yourToken', player.token);
      broadcast(code);
      ack && ack({ ok: true, code });
    } catch (err) {
      ack && ack({ ok: false, error: '创建房间失败，请重试' });
    }
  });

  socket.on('joinRoom', (data, ack) => {
    try {
      const code = clean(data && data.code, 12).toUpperCase();
      const room = findRoom(code);
      if (!room) return ack && ack({ ok: false, error: '没有找到这个房间，请检查房间号' });
      if (room.state !== 'waiting') return ack && ack({ ok: false, error: '游戏已经开始，暂时无法加入' });
      if (room.players.length >= room.maxPlayers) return ack && ack({ ok: false, error: '房间已经满了' });
      const name = clean(data && data.name, 20);
      if (!name) return ack && ack({ ok: false, error: '请先写下你的名字' });
      if (room.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
        return ack && ack({ ok: false, error: '这个名字已经有人使用了' });
      }
      leaveCurrent(socket);
      const player = {
        id: socket.id,
        token: makeToken(),
        name,
        color: PLAYER_COLORS[room.players.length % PLAYER_COLORS.length],
        connected: true,
        disconnectedAt: null
      };
      room.players.push(player);
      socket.join(code);
      socket.data.roomCode = code;
      socket.data.playerId = player.id;
      socket.emit('yourToken', player.token);
      broadcast(code);
      ack && ack({ ok: true, code });
    } catch (err) {
      ack && ack({ ok: false, error: '加入房间失败，请重试' });
    }
  });

  socket.on('rejoinRoom', (data, ack) => {
    try {
      const room = findRoom(data && data.code);
      const token = clean(data && data.token, 64);
      if (!room || !token) return ack && ack({ ok: false, error: '无法恢复连接' });
      const player = room.players.find((p) => p.token === token);
      if (!player) return ack && ack({ ok: false, error: '身份已失效，请重新加入房间' });
      leaveCurrent(socket);
      migrateId(room, player, player.id, socket.id);
      socket.join(room.code);
      socket.data.roomCode = room.code;
      socket.data.playerId = socket.id;
      socket.emit('yourToken', player.token);
      broadcast(room.code);
      ack && ack({ ok: true, code: room.code });
    } catch (err) {
      ack && ack({ ok: false, error: '恢复连接失败' });
    }
  });

  socket.on('startGame', (data, ack) => {
    const ctx = getContext(socket);
    if (!ctx) return ack && ack({ ok: false, error: '你不在房间中' });
    const { room, player } = ctx;
    if (room.hostId !== player.id) return ack && ack({ ok: false, error: '只有房主可以开始游戏' });
    if (room.state !== 'waiting') return ack && ack({ ok: false, error: '游戏已经开始' });
    if (room.players.length < 2) return ack && ack({ ok: false, error: '至少需要 2 位玩家' });
    if (room.players.some((p) => !p.connected)) return ack && ack({ ok: false, error: '请等待所有玩家连接' });
    room.state = 'submitting';
    room.round = 1;
    room.entries = [];
    room.submissions.clear();
    room.match = null;
    broadcast(room.code);
    ack && ack({ ok: true });
  });

  socket.on('submitWord', (data, ack) => {
    const ctx = getContext(socket);
    if (!ctx) return ack && ack({ ok: false, error: '你不在房间中' });
    const { room, player } = ctx;
    if (room.state !== 'submitting') return ack && ack({ ok: false, error: '现在不是提交阶段' });
    if (room.submissions.has(player.id)) return ack && ack({ ok: false, error: '这一轮你已经提交过了' });
    const word = clean(data && data.word, 40);
    if (!norm(word)) return ack && ack({ ok: false, error: '请先写一个词语' });
    const note = clean(data && data.note, 200);
    room.submissions.set(player.id, { word, note, normalized: norm(word), at: Date.now() });
    broadcast(room.code);
    ack && ack({ ok: true });
    if (room.submissions.size === room.players.length) reveal(room);
  });

  socket.on('resetGame', (data, ack) => {
    const ctx = getContext(socket);
    if (!ctx) return ack && ack({ ok: false, error: '你不在房间中' });
    const { room, player } = ctx;
    if (room.hostId !== player.id) return ack && ack({ ok: false, error: '只有房主可以重新开始' });
    room.state = 'waiting';
    room.round = 0;
    room.entries = [];
    room.submissions.clear();
    room.match = null;
    broadcast(room.code);
    ack && ack({ ok: true });
  });

  socket.on('removePlayer', (data, ack) => {
    const ctx = getContext(socket);
    if (!ctx) return ack && ack({ ok: false, error: '你不在房间中' });
    const { room, player } = ctx;
    if (room.hostId !== player.id) return ack && ack({ ok: false, error: '只有房主可以移除玩家' });
    const target = room.players.find((p) => p.id === clean(data && data.playerId, 40));
    if (!target || target.id === player.id) return ack && ack({ ok: false, error: '无法移除该玩家' });
    removePlayerFromRoom(room, target.id);
    broadcast(room.code);
    ack && ack({ ok: true });
  });

  socket.on('leaveRoom', (data, ack) => {
    leaveCurrent(socket);
    ack && ack({ ok: true });
  });

  socket.on('disconnect', () => {
    const code = socket.data.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;
    const player = room.players.find((p) => p.id === socket.id);
    if (!player) return;
    player.connected = false;
    player.disconnectedAt = Date.now();
    broadcast(code);
  });
});

function removePlayerFromRoom(room, playerId) {
  const wasHost = room.hostId === playerId;
  room.players = room.players.filter((p) => p.id !== playerId);
  room.submissions.delete(playerId);
  if (wasHost && room.players.length) room.hostId = room.players[0].id;
  if (room.state === 'submitting' && room.players.length >= 2 && room.submissions.size === room.players.length) {
    reveal(room);
  }
  if (!room.players.length) rooms.delete(room.code);
}

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    let changed = false;
    for (const p of [...room.players]) {
      if (!p.connected && p.disconnectedAt && now - p.disconnectedAt > 10 * 60 * 1000) {
        removePlayerFromRoom(room, p.id);
        changed = true;
      }
    }
    if (!room.players.length) {
      rooms.delete(code);
    } else if (changed) {
      broadcast(code);
    }
  }
}, 30000).unref();

server.listen(PORT, () => {
  console.log(`思维链接服务已启动：http://localhost:${PORT}`);
});
