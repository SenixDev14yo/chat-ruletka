require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const mongoose = require('mongoose');
const cors = require('cors');
const jwt = require('jsonwebtoken');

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

const JWT_SECRET = process.env.JWT_SECRET || 'chat-ruletka-secret-key';

mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/chat-ruletka')
  .then(() => console.log('MongoDB connected'))
  .catch(err => console.log('MongoDB connection error:', err));

const userSchema = new mongoose.Schema({
  telegramId: { type: String, unique: true, required: true },
  username: String,
  firstName: String,
  language: { type: String, default: 'RU' },
  createdAt: { type: Date, default: Date.now },
  stats: {
    chats: { type: Number, default: 0 },
    matches: { type: Number, default: 0 },
    reportsReceived: { type: Number, default: 0 }
  },
  isBanned: { type: Boolean, default: false },
  banExpiresAt: Date
});

const reportSchema = new mongoose.Schema({
  reporterId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reportedId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reason: String,
  createdAt: { type: Date, default: Date.now },
  status: { type: String, default: 'pending' }
});

const User = mongoose.model('User', userSchema);
const Report = mongoose.model('Report', reportSchema);

const waitingQueue = [];
const activeRooms = new Map();
const userSockets = new Map();

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  socket.on('auth', async (data) => {
    try {
      const user = await User.findOne({ telegramId: data.telegramId });
      if (user) {
        if (user.isBanned && user.banExpiresAt > new Date()) {
          socket.emit('banned', { expiresAt: user.banExpiresAt });
          return;
        }
        userSockets.set(user.telegramId, socket.id);
        socket.user = user;
        socket.emit('auth_success', { user });
      } else {
        const newUser = new User({
          telegramId: data.telegramId,
          username: data.username,
          firstName: data.firstName
        });
        await newUser.save();
        userSockets.set(data.telegramId, socket.id);
        socket.user = newUser;
        socket.emit('auth_success', { user: newUser });
      }
    } catch (err) {
      socket.emit('error', { message: 'Auth failed' });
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
        ...socket.user.toObject(),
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

  socket.on('like', async () => {
    const room = activeRooms.get(socket.roomId);
    if (room) {
      room.likes[socket.user.telegramId] = true;
      
      io.to(room.partnerSocketId).emit('partner_liked');

      if (room.likes[room.partnerTelegramId]) {
        const partner = await User.findOne({ telegramId: room.partnerTelegramId });
        
        socket.emit('match', { 
          username: partner.username,
          firstName: partner.firstName
        });
        io.to(room.partnerSocketId).emit('match', {
          username: socket.user.username,
          firstName: socket.user.firstName
        });

        await User.updateOne(
          { telegramId: socket.user.telegramId },
          { $inc: { 'stats.matches': 1 } }
        );
        await User.updateOne(
          { telegramId: room.partnerTelegramId },
          { $inc: { 'stats.matches': 1 } }
        );
      }
    }
  });

  socket.on('report', async (data) => {
    try {
      const room = activeRooms.get(socket.roomId);
      if (room) {
        const reportedUser = await User.findOne({ telegramId: room.partnerTelegramId });
        if (reportedUser) {
          const report = new Report({
            reporterId: socket.user._id,
            reportedId: reportedUser._id,
            reason: data.reason
          });
          await report.save();

          await User.updateOne(
            { telegramId: room.partnerTelegramId },
            { $inc: { 'stats.reportsReceived': 1 } }
          );

          const reportsCount = await Report.countDocuments({ reportedId: reportedUser._id });
          if (reportsCount >= 3) {
            const banExpires = new Date(Date.now() + 60 * 60 * 1000);
            await User.updateOne(
              { telegramId: room.partnerTelegramId },
              { isBanned: true, banExpiresAt: banExpires }
            );
          }
        }
      }
    } catch (err) {
      socket.emit('error', { message: 'Report failed' });
    }
  });

  socket.on('disconnect', () => {
    if (socket.user) {
      userSockets.delete(socket.user.telegramId);
      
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

      User.updateOne({ telegramId: user1.telegramId }, { $inc: { 'stats.chats': 1 } }).exec();
      User.updateOne({ telegramId: user2.telegramId }, { $inc: { 'stats.chats': 1 } }).exec();
    }
  }
});

app.post('/api/auth/telegram', async (req, res) => {
  try {
    const { telegramId, username, firstName } = req.body;
    
    let user = await User.findOne({ telegramId });
    if (!user) {
      user = new User({ telegramId, username, firstName });
      await user.save();
    }

    if (user.isBanned && user.banExpiresAt > new Date()) {
      return res.status(403).json({ error: 'Banned', expiresAt: user.banExpiresAt });
    }

    const token = jwt.sign({ telegramId: user.telegramId }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/admin/users', async (req, res) => {
  try {
    const users = await User.find().sort({ createdAt: -1 }).limit(100);
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/admin/reports', async (req, res) => {
  try {
    const reports = await Report.find().populate('reporterId reportedId').sort({ createdAt: -1 });
    res.json(reports);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/admin/ban/:userId', async (req, res) => {
  try {
    const { ban } = req.body;
    if (ban) {
      await User.findByIdAndUpdate(req.params.userId, { isBanned: true });
    } else {
      await User.findByIdAndUpdate(req.params.userId, { isBanned: false, banExpiresAt: null });
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/admin/stats', async (req, res) => {
  try {
    const totalUsers = await User.countDocuments();
    const activeUsers = userSockets.size;
    const totalChats = await User.aggregate([
      { $group: { _id: null, total: { $sum: '$stats.chats' } } }
    ]);
    const totalMatches = await User.aggregate([
      { $group: { _id: null, total: { $sum: '$stats.matches' } } }
    ]);
    
    res.json({
      totalUsers,
      activeUsers,
      totalChats: totalChats[0]?.total || 0,
      totalMatches: totalMatches[0]?.total || 0,
      queueSize: waitingQueue.length
    });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
