# Chat Roulette - Technical Specification

## 1. Project Overview
- **Project Name**: Chat Roulette (Telegram Roulette)
- **Type**: Real-time anonymous chat web application
- **Core Functionality**: Anonymous chat matching between users via Telegram authentication with like/skip system
- **Target Users**: Telegram users seeking anonymous conversations

## 2. Tech Stack
- **Frontend**: React + Vite, Tailwind CSS, Framer Motion
- **Backend**: Node.js + Express, Socket.io
- **Database**: MongoDB (via mongoose)
- **Auth**: Telegram Login Widget API
- **Real-time**: WebSocket (Socket.io)

## 3. UI/UX Specification

### Color Palette
- **Background Primary**: `#0a0a0f` (deep dark)
- **Background Secondary**: `#12121a` (card backgrounds)
- **Background Glass**: `rgba(255, 255, 255, 0.05)` (glassmorphism)
- **Primary Accent**: `#00d9ff` (cyan glow)
- **Secondary Accent**: `#ff6b6b` (red - skip)
- **Success/Match**: `#00ff88` (green - like/match)
- **Text Primary**: `#ffffff`
- **Text Secondary**: `#8a8a9a`
- **Gradient**: `linear-gradient(135deg, #667eea 0%, #764ba2 100%)`

### Typography
- **Font Family**: `'Outfit', sans-serif` (modern geometric)
- **Heading**: 32px-48px, weight 700
- **Body**: 16px, weight 400
- **Small**: 14px, weight 300

### Layout Structure
- Full viewport height app
- Centered content, max-width 480px (mobile-first)
- Glassmorphism cards with blur backdrop
- Safe area padding for mobile

### Components

#### Login Screen
- Telegram Login button (full width)
- Animated background with floating particles
- App title with gradient text
- "Connect via Telegram" subtitle

#### Queue Screen
- Pulsing animation ring
- "Searching for partner..." text
- Animated dots
- Cancel button

#### Chat Screen
- Message bubbles (left/right based on sender)
- Typing indicator (3 dots animation)
- Input field with send button
- Action bar: Skip (red) + Like (green)
- Partner status indicator

#### Match Screen
- Full screen overlay with confetti/particle effect
- "It's a Match!" text with scale animation
- Partner's Telegram username
- "Go to Telegram" button
- Continue button

#### Report Modal
- Floating modal with glass effect
- Reason options (radio buttons)
- Submit button

### Animations
- **Queue**: Pulse ring animation (1.5s infinite)
- **Messages**: Slide in from left/right + fade (0.3s)
- **Match**: Tinder-like burst effect with particles
- **Buttons**: Scale on hover (1.05), press (0.95)
- **Page transitions**: Fade + slide (0.4s)

### Sounds (Web Audio API)
- connect.mp3: Soft chime on partner found
- message.mp3: Gentle notification
- match.mp3: Celebratory sound
- skip.mp3: Soft click

## 4. Functionality Specification

### Authentication
- Telegram Login Widget integration
- Store: username, first_name, telegram_id
- Create session on login
- Redirect to queue on success

### Matching System
- User clicks "Start" → added to waiting queue
- Queue filters: language preference
- When 2 users match → create room
- Room timeout: 30 minutes max
- Auto-skip if no activity for 5 minutes

### Chat Features
- Real-time text messages via Socket.io
- Typing indicator (emit every 1s while typing)
- Message limit: 60 msg/minute (rate limit)
- Auto-disconnect on tab close (visibility API)

### Like/Skip Logic
- Skip: Immediately leave room, next in queue
- Like: Store like, wait for partner response
- Mutual like: Show match screen with username
- One-way like: Notify user, continue chat

### Report System
- Report reasons: spam, abuse, 18+, other
- Store report in DB with timestamp
- Auto-ban after 3 reports (temporary 1 hour)
- Review queue for admin

### Admin Panel
- Protected route (/admin)
- User list with stats
- Report review
- Ban/unban functionality
- Basic analytics dashboard

## 5. API Endpoints

### Auth
- `POST /api/auth/telegram` - Verify telegram data

### Chat
- `POST /api/chat/report` - Submit report
- `GET /api/admin/users` - List users (admin)
- `POST /api/admin/ban/:userId` - Ban user (admin)
- `GET /api/admin/reports` - List reports (admin)

### WebSocket Events
- `join_queue` - Enter matching queue
- `leave_queue` - Leave queue
- `match_found` - Partner matched
- `message` - Chat message
- `typing` - Typing indicator
- `skip` - Skip partner
- `like` - Like partner
- `disconnect` - Leave chat

## 6. Database Schema

### User
```javascript
{
  telegramId: String (unique),
  username: String,
  firstName: String,
  language: String (default: 'RU'),
  createdAt: Date,
  stats: {
    chats: Number,
    matches: Number,
    reportsReceived: Number
  },
  isBanned: Boolean,
  banExpiresAt: Date
}
```

### Report
```javascript
{
  reporterId: ObjectId,
  reportedId: ObjectId,
  reason: String,
  createdAt: Date,
  status: String (pending/reviewed/resolved)
}
```

### Match
```javascript
{
  user1Id: ObjectId,
  user2Id: ObjectId,
  createdAt: Date,
  liked: { user1: Boolean, user2: Boolean }
}
```

## 7. Acceptance Criteria
- [ ] Telegram login works and creates session
- [ ] Users can enter queue and find matches
- [ ] Chat messages appear in real-time
- [ ] Typing indicator shows when partner types
- [ ] Skip immediately ends chat
- [ ] Like stores preference, mutual like shows match
- [ ] Match screen displays partner username
- [ ] Report modal submits and stores report
- [ ] Admin can view users, reports, and ban users
- [ ] All animations smooth and performant
- [ ] Sound effects play at appropriate times
- [ ] Rate limiting prevents spam
