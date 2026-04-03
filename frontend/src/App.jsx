import { useState, useEffect, useRef, useCallback } from 'react';
import { io } from 'socket.io-client';
import { motion, AnimatePresence } from 'framer-motion';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:3001';
const TELEGRAM_BOT_NAME = import.meta.env.VITE_TELEGRAM_BOT_NAME || 'your_bot_username';

function App() {
  const [screen, setScreen] = useState('login');
  const [user, setUser] = useState(null);
  const [socket, setSocket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [partner, setPartner] = useState(null);
  const [showMatch, setShowMatch] = useState(false);
  const [matchUsername, setMatchUsername] = useState('');
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [language, setLanguage] = useState('RU');
  const [queuePosition, setQueuePosition] = useState(0);
  const [liked, setLiked] = useState(false);
  const [partnerLiked, setPartnerLiked] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const audioRefs = useRef({});

  useEffect(() => {
    const savedUser = localStorage.getItem('chatruletka_user');
    if (savedUser) {
      const userData = JSON.parse(savedUser);
      setUser(userData);
      setScreen('queue');
      connectSocket(userData);
    }

    audioRefs.current = {
      connect: new Audio('/sounds/connect.mp3'),
      message: new Audio('/sounds/message.mp3'),
      match: new Audio('/sounds/match.mp3'),
      skip: new Audio('/sounds/skip.mp3'),
    };
  }, []);

  useEffect(() => {
    if (messages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  const playSound = useCallback((name) => {
    if (!soundEnabled) return;
    const audio = audioRefs.current[name];
    if (audio) {
      audio.play().catch(() => {});
    }
  }, [soundEnabled]);

  const connectSocket = (userData) => {
    const newSocket = io(SOCKET_URL);
    
    newSocket.on('connect', () => {
      newSocket.emit('auth', {
        telegramId: userData.telegramId,
        username: userData.username,
        firstName: userData.firstName
      });
    });

    newSocket.on('auth_success', () => {
      setSocket(newSocket);
    });

    newSocket.on('match_found', (data) => {
      playSound('connect');
      setPartner(data.partner);
      setScreen('chat');
      setMessages([]);
      setLiked(false);
      setPartnerLiked(false);
    });

    newSocket.on('new_message', (data) => {
      playSound('message');
      setMessages(prev => [...prev, { text: data.text, sender: 'partner' }]);
    });

    newSocket.on('partner_typing', () => {
      setPartnerTyping(true);
      setTimeout(() => setPartnerTyping(false), 3000);
    });

    newSocket.on('partner_skipped', () => {
      playSound('skip');
      setScreen('queue');
      setPartner(null);
    });

    newSocket.on('partner_liked', () => {
      setPartnerLiked(true);
    });

    newSocket.on('match', (data) => {
      playSound('match');
      setMatchUsername(data.username);
      setShowMatch(true);
    });

    newSocket.on('partner_disconnected', () => {
      setScreen('queue');
      setPartner(null);
    });

    newSocket.on('banned', (data) => {
      setScreen('banned');
      setUser(null);
      localStorage.removeItem('chatruletka_user');
    });

    newSocket.on('queue_status', (data) => {
      setQueuePosition(data.position);
    });

    setSocket(newSocket);
  };

  const handleTelegramAuth = (userData) => {
    setUser(userData);
    localStorage.setItem('chatruletka_user', JSON.stringify(userData));
    setScreen('queue');
    connectSocket(userData);
  };

  const startSearch = () => {
    if (socket) {
      socket.emit('join_queue', { language });
    }
  };

  const cancelSearch = () => {
    if (socket) {
      socket.emit('leave_queue');
    }
  };

  const sendMessage = () => {
    if (inputText.trim() && socket) {
      socket.emit('send_message', { text: inputText });
      setMessages(prev => [...prev, { text: inputText, sender: 'me' }]);
      setInputText('');
    }
  };

  const handleTyping = () => {
    if (socket) {
      socket.emit('typing');
    }
  };

  const skipChat = () => {
    playSound('skip');
    if (socket) {
      socket.emit('skip');
    }
    setScreen('queue');
    setPartner(null);
    setMessages([]);
  };

  const likePartner = () => {
    setLiked(true);
    if (socket) {
      socket.emit('like');
    }
  };

  const submitReport = async () => {
    if (socket && reportReason) {
      socket.emit('report', { reason: reportReason });
      setShowReport(false);
      setReportReason('');
      skipChat();
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('chatruletka_user');
    setUser(null);
    setScreen('login');
    socket?.disconnect();
  };

  return (
    <div className="min-h-screen bg-bg-primary flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <AnimatePresence mode="wait">
          {screen === 'login' && (
            <LoginScreen key="login" onAuth={handleTelegramAuth} />
          )}
          {screen === 'queue' && (
            <QueueScreen 
              key="queue" 
              onStart={startSearch}
              onCancel={cancelSearch}
              language={language}
              setLanguage={setLanguage}
              position={queuePosition}
            />
          )}
          {screen === 'chat' && (
            <ChatScreen
              key="chat"
              messages={messages}
              inputText={inputText}
              setInputText={setInputText}
              sendMessage={sendMessage}
              handleTyping={handleTyping}
              messagesEndRef={messagesEndRef}
              partner={partner}
              isTyping={isTyping}
              partnerTyping={partnerTyping}
              onSkip={skipChat}
              onLike={likePartner}
              onReport={() => setShowReport(true)}
              liked={liked}
              partnerLiked={partnerLiked}
              onLogout={handleLogout}
            />
          )}
          {screen === 'banned' && (
            <BannedScreen key="banned" />
          )}
        </AnimatePresence>

        {showMatch && (
          <MatchScreen
            username={matchUsername}
            onClose={() => setShowMatch(false)}
          />
        )}

        {showReport && (
          <ReportModal
            reason={reportReason}
            setReason={setReportReason}
            onSubmit={submitReport}
            onClose={() => setShowReport(false)}
          />
        )}
      </div>
    </div>
  );
}

function LoginScreen({ onAuth }) {
  const handleTelegramAuth = (userData) => {
    onAuth({
      telegramId: userData.id.toString(),
      username: userData.username || '',
      firstName: userData.first_name
    });
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="text-center"
    >
      <div className="mb-8 relative">
        <motion.div
          animate={{ 
            boxShadow: ['0 0 20px rgba(0,217,255,0.3)', '0 0 40px rgba(0,217,255,0.5)', '0 0 20px rgba(0,217,255,0.3)']
          }}
          transition={{ duration: 2, repeat: Infinity }}
          className="w-24 h-24 mx-auto rounded-full bg-gradient-to-br from-accent-cyan to-purple-500 flex items-center justify-center"
        >
          <span className="text-4xl">💬</span>
        </motion.div>
      </div>
      
      <h1 className="text-4xl font-bold mb-2 gradient-text">Chat Roulette</h1>
      <p className="text-text-secondary mb-8">Анонимный чат с незнакомцами</p>
      
      <div className="glass rounded-2xl p-6">
        <p className="text-text-secondary mb-6">Войдите через Telegram</p>
        <script async src="https://telegram.org/js/telegram-widget.js?21" data-telegram-login={TELEGRAM_BOT_NAME} data-auth-url={`${window.location.origin}/api/auth/telegram`} data-request-access="write"></script>
      </div>
    </motion.div>
  );
}

function QueueScreen({ onStart, onCancel, language, setLanguage, position }) {
  const [searching, setSearching] = useState(false);

  const handleStart = () => {
    setSearching(true);
    onStart();
  };

  const handleCancel = () => {
    setSearching(false);
    onCancel();
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      className="text-center"
    >
      <h1 className="text-3xl font-bold mb-8 gradient-text">Найти собеседника</h1>
      
      <div className="glass rounded-2xl p-6 mb-6">
        <label className="block text-text-secondary mb-3">Язык собеседника</label>
        <div className="flex gap-2 justify-center">
          {['RU', 'UZ', 'EN'].map((lang) => (
            <button
              key={lang}
              onClick={() => setLanguage(lang)}
              className={`px-4 py-2 rounded-lg transition-all ${
                language === lang 
                  ? 'gradient-bg text-white' 
                  : 'bg-bg-secondary text-text-secondary hover:bg-white/10'
              }`}
            >
              {lang}
            </button>
          ))}
        </div>
      </div>

      {searching ? (
        <div className="glass rounded-2xl p-8">
          <div className="relative w-32 h-32 mx-auto mb-6">
            <div className="absolute inset-0 rounded-full border-2 border-accent-cyan animate-pulse-ring"></div>
            <div className="absolute inset-4 rounded-full border-2 border-accent-cyan animate-pulse-ring" style={{ animationDelay: '0.5s' }}></div>
            <div className="absolute inset-8 rounded-full bg-gradient-to-br from-accent-cyan to-purple-500 flex items-center justify-center">
              <motion.span 
                animate={{ scale: [1, 1.2, 1] }}
                transition={{ duration: 1, repeat: Infinity }}
                className="text-3xl"
              >
                🔍
              </motion.span>
            </div>
          </div>
          
          <p className="text-lg mb-2">Поиск собеседника...</p>
          <p className="text-text-secondary text-sm mb-6">
            В очереди: {position > 2 ? position - 1 : 1}
          </p>
          
          <button
            onClick={handleCancel}
            className="px-8 py-3 rounded-xl bg-bg-secondary text-text-secondary hover:bg-accent-red/20 hover:text-accent-red transition-all"
          >
            Отмена
          </button>
        </div>
      ) : (
        <motion.button
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          onClick={handleStart}
          className="w-full py-4 rounded-xl gradient-bg font-semibold text-lg glow-cyan"
        >
          Начать поиск
        </motion.button>
      )}
    </motion.div>
  );
}

function ChatScreen({ messages, inputText, setInputText, sendMessage, handleTyping, messagesEndRef, partner, isTyping, partnerTyping, onSkip, onLike, onReport, liked, partnerLiked, onLogout }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="flex flex-col h-[70vh]"
    >
      <div className="glass rounded-t-2xl p-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-accent-cyan to-purple-500 flex items-center justify-center">
            <span className="text-lg">👤</span>
          </div>
          <div>
            <p className="font-medium">{partner?.firstName || 'Собеседник'}</p>
            <p className="text-xs text-text-secondary">
              {partnerTyping ? 'печатает...' : 'онлайн'}
            </p>
          </div>
        </div>
        <button onClick={onReport} className="text-text-secondary hover:text-accent-red p-2">
          ⚠️
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-bg-secondary/50">
        {messages.map((msg, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className={`flex ${msg.sender === 'me' ? 'justify-end' : 'justify-start'}`}
          >
            <div className={`message-bubble ${msg.sender === 'me' ? 'sent' : 'received'}`}>
              {msg.text}
            </div>
          </motion.div>
        ))}
        {partnerTyping && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex justify-start"
          >
            <div className="message-bubble received">
              <div className="typing-indicator flex gap-1">
                <span></span>
                <span></span>
                <span></span>
              </div>
            </div>
          </motion.div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="glass rounded-b-2xl p-4">
        <div className="flex gap-2 mb-3">
          <input
            type="text"
            value={inputText}
            onChange={(e) => {
              setInputText(e.target.value);
              handleTyping();
            }}
            onKeyPress={(e) => e.key === 'Enter' && sendMessage()}
            placeholder="Сообщение..."
            className="flex-1 bg-bg-secondary rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-accent-cyan"
          />
          <button
            onClick={sendMessage}
            className="px-4 py-3 rounded-xl gradient-bg font-medium"
          >
            ➤
          </button>
        </div>

        <div className="flex gap-3">
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={onSkip}
            className="flex-1 py-3 rounded-xl bg-accent-red/20 text-accent-red font-medium glow-red"
          >
            ❌ Следующий
          </motion.button>
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={onLike}
            disabled={liked}
            className={`flex-1 py-3 rounded-xl font-medium ${
              liked 
                ? 'bg-accent-green/30 text-accent-green' 
                : 'bg-accent-green/20 text-accent-green glow-green'
            }`}
          >
            {liked ? '❤️ Лайкнут' : '✅ Лайк'}
          </motion.button>
        </div>
      </div>
    </motion.div>
  );
}

function MatchScreen({ username, onClose }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4"
    >
      <motion.div
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        className="glass rounded-3xl p-8 text-center max-w-sm w-full"
      >
        <motion.div
          animate={{ 
            scale: [1, 1.2, 1],
            rotate: [0, 10, -10, 0]
          }}
          transition={{ duration: 0.5 }}
          className="text-6xl mb-4"
        >
          💥
        </motion.div>
        
        <h2 className="text-3xl font-bold mb-2 gradient-text">Это Мэтч!</h2>
        <p className="text-text-secondary mb-6">Вы понравились друг другу</p>
        
        <div className="bg-bg-secondary rounded-xl p-4 mb-6">
          <p className="text-text-secondary text-sm mb-1">Telegram</p>
          <p className="text-xl font-semibold text-accent-cyan">@{username || 'username'}</p>
        </div>
        
        <a
          href={`https://t.me/${username}`}
          target="_blank"
          rel="noopener noreferrer"
          className="block w-full py-3 rounded-xl gradient-bg font-medium mb-3"
        >
          Открыть в Telegram
        </a>
        
        <button
          onClick={onClose}
          className="w-full py-3 rounded-xl bg-bg-secondary text-text-secondary"
        >
          Продолжить
        </button>
      </motion.div>
    </motion.div>
  );
}

function ReportModal({ reason, setReason, onSubmit, onClose }) {
  const reasons = [
    { value: 'spam', label: 'Спам' },
    { value: 'abuse', label: 'Оскорбления' },
    { value: '18+', label: '18+ контент' },
    { value: 'other', label: 'Другое' }
  ];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4"
    >
      <motion.div
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="glass rounded-2xl p-6 w-full max-w-sm"
      >
        <h3 className="text-xl font-bold mb-4">Пожаловаться</h3>
        
        <div className="space-y-3 mb-6">
          {reasons.map((r) => (
            <label
              key={r.value}
              className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer transition-all ${
                reason === r.value ? 'bg-accent-cyan/20' : 'bg-bg-secondary'
              }`}
            >
              <input
                type="radio"
                name="reason"
                value={r.value}
                checked={reason === r.value}
                onChange={(e) => setReason(e.target.value)}
                className="w-4 h-4 accent-accent-cyan"
              />
              <span>{r.label}</span>
            </label>
          ))}
        </div>
        
        <div className="flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 py-3 rounded-xl bg-bg-secondary"
          >
            Отмена
          </button>
          <button
            onClick={onSubmit}
            disabled={!reason}
            className="flex-1 py-3 rounded-xl bg-accent-red/20 text-accent-red disabled:opacity-50"
          >
            Отправить
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

function BannedScreen() {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="text-center glass rounded-2xl p-8"
    >
      <div className="text-6xl mb-4">🚫</div>
      <h2 className="text-2xl font-bold mb-4">Доступ заблокирован</h2>
      <p className="text-text-secondary">Вы были заблокированы за нарушение правил</p>
    </motion.div>
  );
}

export default App;
