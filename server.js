require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: ["http://localhost:5173", "https://*.vercel.app", "https://*.railway.app"],
    methods: ["GET", "POST"]
  }
});

app.use(cors());
app.use(express.json());

const users = new Map();
const reports = [];
let userIdCounter = 1;

const waitingQueue = [];
const activeRooms = new Map();

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  socket.on('auth', (data) => {
    let user = Array.from(users.values()).find(u => u.telegramId === data.telegramId);
    
    if (user) {
      if (user.isBanned && user.banExpiresAt > new Date()) {
        socket.emit('banned', { expiresAt: user.banExpiresAt });
        return;
      }
      socket.user = user;
      socket.emit('auth_success', { user });
    } else {
      user = {
        _id: userIdCounter++,
        telegramId: data.telegramId,
        username: data.username,
        firstName: data.firstName,
        language: 'RU',
        createdAt: new Date(),
        stats: { chats: 0, matches: 0, reportsReceived: 0 },
        isBanned: false,
        banExpiresAt: null
      };
      users.set(data.telegramId, user);
      socket.user = user;
      socket.emit('auth_success', { user });
    }
  });

  socket.on('join_queue', (data) => {
    if (!socket.user) {
      socket.emit('error', { message: 'Not authenticated' });
      return;
    }

    const existingIndex = waitingQueue.findIndex(u => u.telegramId === socket.user.telegramId);
    if (existingIndex === -1) {
      waitingQueue.push({
        ...socket.user,
        socketId: socket.id,
        language: data.language || 'RU'
      });
    }

    socket.emit('queue_status', { position: waitingQueue.length });
    tryMatch();
  });

  socket.on('leave_queue', () => {
    const index = waitingQueue.findIndex(u => u.telegramId === socket.user?.telegramId);
    if (index !== -1) {
      waitingQueue.splice(index, 1);
    }
  });

  socket.on('send_message', (data) => {
    const room = activeRooms.get(socket.roomId);
    if (room) {
      io.to(room.partnerSocketId).emit('new_message', {
        text: data.text,
        sender: 'partner'
      });
    }
  });

  socket.on('typing', () => {
    const room = activeRooms.get(socket.roomId);
    if (room) {
      io.to(room.partnerSocketId).emit('partner_typing');
    }
  });

  socket.on('skip', () => {
    const room = activeRooms.get(socket.roomId);
    if (room) {
      io.to(room.partnerSocketId).emit('partner_skipped');
      activeRooms.delete(socket.roomId);
      delete socket.roomId;
    }
  });

  socket.on('like', () => {
    const room = activeRooms.get(socket.roomId);
    if (room) {
      room.likes[socket.user.telegramId] = true;
      io.to(room.partnerSocketId).emit('partner_liked');

      if (room.likes[room.partnerTelegramId]) {
        const partner = users.get(room.partnerTelegramId);
        
        socket.emit('match', { 
          username: partner?.username,
          firstName: partner?.firstName
        });
        io.to(room.partnerSocketId).emit('match', {
          username: socket.user.username,
          firstName: socket.user.firstName
        });

        const user1 = users.get(socket.user.telegramId);
        const user2 = users.get(room.partnerTelegramId);
        if (user1) user1.stats.matches++;
        if (user2) user2.stats.matches++;
      }
    }
  });

  socket.on('report', (data) => {
    const room = activeRooms.get(socket.roomId);
    if (room) {
      const reportedUser = users.get(room.partnerTelegramId);
      if (reportedUser) {
        reports.push({
          reporterId: socket.user._id,
          reportedId: reportedUser._id,
          reason: data.reason,
          createdAt: new Date(),
          status: 'pending'
        });

        reportedUser.stats.reportsReceived++;

        if (reportedUser.stats.reportsReceived >= 3) {
          reportedUser.isBanned = true;
          reportedUser.banExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
        }
      }
    }
  });

  socket.on('disconnect', () => {
    if (socket.user) {
      const index = waitingQueue.findIndex(u => u.telegramId === socket.user.telegramId);
      if (index !== -1) {
        waitingQueue.splice(index, 1);
      }

      const room = activeRooms.get(socket.roomId);
      if (room) {
        io.to(room.partnerSocketId).emit('partner_disconnected');
        activeRooms.delete(socket.roomId);
      }
    }
    console.log('User disconnected:', socket.id);
  });

  function tryMatch() {
    if (waitingQueue.length < 2) return;

    const user1 = waitingQueue[0];
    const user2 = waitingQueue.find(u => u.telegramId !== user1.telegramId && u.language === user1.language);
    
    if (!user2) return;

    const index1 = waitingQueue.findIndex(u => u.telegramId === user1.telegramId);
    const index2 = waitingQueue.findIndex(u => u.telegramId === user2.telegramId);
    
    waitingQueue.splice(Math.max(index1, index2), 1);
    waitingQueue.splice(Math.min(index1, index2), 1);

    const roomId = `room_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const room = {
      id: roomId,
      user1Id: user1._id,
      user2Id: user2._id,
      user1SocketId: user1.socketId,
      user2SocketId: user2.socketId,
      partnerTelegramId: user2.telegramId,
      likes: {}
    };

    activeRooms.set(roomId, room);

    const socket1 = io.sockets.sockets.get(user1.socketId);
    const socket2 = io.sockets.sockets.get(user2.socketId);

    if (socket1 && socket2) {
      socket1.roomId = roomId;
      socket2.roomId = roomId;
      socket1.join(roomId);
      socket2.join(roomId);

      socket1.emit('match_found', {
        roomId,
        partner: { firstName: user2.firstName, username: user2.username }
      });
      socket2.emit('match_found', {
        roomId,
        partner: { firstName: user1.firstName, username: user1.username }
      });

      const u1 = users.get(user1.telegramId);
      const u2 = users.get(user2.telegramId);
      if (u1) u1.stats.chats++;
      if (u2) u2.stats.chats++;
    }
  }
});

app.post('/api/auth/telegram', (req, res) => {
  const { telegramId, username, firstName } = req.body;
  
  let user = Array.from(users.values()).find(u => u.telegramId === telegramId);
  if (!user) {
    user = {
      _id: userIdCounter++,
      telegramId,
      username,
      firstName,
      language: 'RU',
      createdAt: new Date(),
      stats: { chats: 0, matches: 0, reportsReceived: 0 },
      isBanned: false,
      banExpiresAt: null
    };
    users.set(telegramId, user);
  }

  if (user.isBanned && user.banExpiresAt > new Date()) {
    return res.status(403).json({ error: 'Banned', expiresAt: user.banExpiresAt });
  }

  res.json({ user });
});

app.get('/api/admin/users', (req, res) => {
  const allUsers = Array.from(users.values()).sort((a, b) => b.createdAt - a.createdAt);
  res.json(allUsers.slice(0, 100));
});

app.get('/api/admin/reports', (req, res) => {
  res.json(reports);
});

app.post('/api/admin/ban/:userId', (req, res) => {
  const { ban } = req.body;
  const userId = parseInt(req.params.userId);
  const user = Array.from(users.values()).find(u => u._id === userId);
  
  if (user) {
    user.isBanned = ban;
    user.banExpiresAt = ban ? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000) : null;
  }
  res.json({ success: true });
});

app.get('/api/admin/stats', (req, res) => {
  res.json({
    totalUsers: users.size,
    activeUsers: io.sockets.sockets.size,
    totalChats: Array.from(users.values()).reduce((sum, u) => sum + u.stats.chats, 0),
    totalMatches: Array.from(users.values()).reduce((sum, u) => sum + u.stats.matches, 0),
    queueSize: waitingQueue.length
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
