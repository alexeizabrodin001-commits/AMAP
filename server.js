const http = require('http');
const WebSocket = require('ws');

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('KipAp Battle WS server is running');
});

const wss = new WebSocket.Server({ server });
const rooms = new Map();

function broadcast(room, payload) {
  const msg = JSON.stringify(payload);
  for (const p of room.players) {
    if (p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(msg);
    }
  }
}

wss.on('connection', (ws) => {
  let currentRoomCode = null;
  let playerId = 'p_' + Math.random().toString(36).slice(2, 8);

  ws.on('message', (raw) => {
    let data;
    try { data = JSON.parse(raw); } catch { return; }

    if (data.type === 'join_room') {
      const code = String(data.roomCode || '').toUpperCase().trim();
      if (!code) return;

      currentRoomCode = code;
      if (!rooms.has(code)) {
        rooms.set(code, { code, players: [], matchInProgress: false });
      }
      const room = rooms.get(code);
      if (room.players.length >= 2) {
        ws.send(JSON.stringify({ type: 'room_full' }));
        return;
      }

      const player = {
        id: playerId,
        ws,
        nickname: String(data.nickname || 'Player').slice(0, 20),
        avatar: String(data.avatar || '😎').slice(0, 4),
        skins: Array.isArray(data.skins) ? data.skins.slice(0, 5) : [],
        ready: false
      };
      room.players.push(player);

      broadcast(room, {
        type: 'room_state',
        players: room.players.map(p => ({
          id: p.id,
          nickname: p.nickname,
          avatar: p.avatar,
          skins: p.skins,
          ready: p.ready
        }))
      });
    }

    if (data.type === 'update_stake' && currentRoomCode) {
      const room = rooms.get(currentRoomCode);
      if (!room) return;
      const me = room.players.find(p => p.id === playerId);
      if (!me) return;
      me.skins = Array.isArray(data.skins) ? data.skins.slice(0, 5) : [];
      me.ready = Boolean(data.ready);

      broadcast(room, {
        type: 'room_state',
        players: room.players.map(p => ({
          id: p.id,
          nickname: p.nickname,
          avatar: p.avatar,
          skins: p.skins,
          ready: p.ready
        }))
      });

      if (
        room.players.length === 2 &&
        room.players.every(p => p.ready && p.skins.length > 0) &&
        !room.matchInProgress
      ) {
        room.matchInProgress = true;
        const [p0, p1] = room.players;
        const sum0 = p0.skins.reduce((a, b) => a + (Number(b.price) || 0), 0);
        const sum1 = p1.skins.reduce((a, b) => a + (Number(b.price) || 0), 0);
        const total = Math.max(1, sum0 + sum1);
        const leftWinProb = Math.min(0.85, Math.max(0.15, sum0 / total));
        const leftWins = Math.random() < leftWinProb;

        broadcast(room, {
          type: 'start_match',
          match: {
            durationMs: 6500,
            kickAngle: Math.random() * Math.PI * 2,
            initialSpeed: 920,
            leftWins,
            leftPlayer: { id: p0.id, nickname: p0.nickname, avatar: p0.avatar, skins: p0.skins },
            rightPlayer: { id: p1.id, nickname: p1.nickname, avatar: p1.avatar, skins: p1.skins }
          }
        });
      }
    }

    if (data.type === 'match_finished' && currentRoomCode) {
      const room = rooms.get(currentRoomCode);
      if (!room) return;
      room.matchInProgress = false;
      room.players.forEach(p => { p.ready = false; });
    }
  });

  ws.on('close', () => {
    if (!currentRoomCode) return;
    const room = rooms.get(currentRoomCode);
    if (!room) return;
    room.players = room.players.filter(p => p.id !== playerId);
    room.matchInProgress = false;
    if (room.players.length === 0) {
      rooms.delete(currentRoomCode);
    } else {
      broadcast(room, { type: 'opponent_left' });
    }
  });
});

const PORT = process.env.PORT || 8080;
server.listen(PORT, () => console.log('WS server listening on', PORT));