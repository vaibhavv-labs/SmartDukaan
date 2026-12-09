import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Bot, X, Send, Sparkles, Mic, MicOff } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { api } from '../../services/api';
import { languageCode } from '../../utils/i18n';

const QUICK_PROMPTS = [
  'Aaj ki bikri?',
  'Kitna udhaar baaki hai?',
  'Kaunsa stock khatam ho raha hai?',
  'Kaunsa item expire hone wala hai?',
];

const ACTION_ROUTE_MAP = {
  'View Sales History': '/sales',
  'Download Day Report': '/sales',
  'Open Khata Book': '/khata',
  'Send Reminders': '/khata',
  'Generate Reorder List': '/inventory',
  'Go to Inventory': '/inventory',
  'View Expiry Alerts': '/insights',
  'Apply 20% Bundle Discount': '/insights',
};

export default function CopilotWidget() {
  const { state } = useApp();
  const { language } = state;
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: language === 'hi'
        ? 'नमस्ते! मैं KiranaMind AI हूँ। आप बिक्री, उधार, स्टॉक या एक्सपायरी के बारे में कुछ भी पूछ सकते हैं।'
        : 'Namaste! Ask me anything about today’s sales, pending udhaar, low stock, or expiry alerts.',
      actions: QUICK_PROMPTS,
    },
  ]);

  const scrollRef = useRef(null);
  const recognitionRef = useRef(null);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open]);

  useEffect(() => () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore cleanup errors
      }
    }
  }, []);

  const sendMessage = async (text) => {
    const trimmed = (text || input).trim();
    if (!trimmed || loading) return;

    const userMsg = { role: 'user', text: trimmed };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const history = messages
        .slice(-6)
        .map((m) => ({ role: m.role, content: m.text }));
      const res = await api.askCopilot(trimmed, history);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.reply,
          actions: res.suggested_actions || [],
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: `Copilot unreachable right now (${err.message}). Make sure the FastAPI server is running.`,
          actions: [],
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleActionClick = (action) => {
    const route = ACTION_ROUTE_MAP[action];
    if (route) {
      navigate(route);
      setOpen(false);
    } else {
      sendMessage(action);
    }
  };

  const toggleMic = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = languageCode(language);
    recognition.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript || '';
      if (spoken) sendMessage(spoken);
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  return (
    <div className="fixed bottom-5 right-5 z-50">
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            className="mb-3 w-80 sm:w-96 bg-[#fffdfa] dark:bg-surface-dark border border-[#e8e3d9] dark:border-gray-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[500px]"
          >
            {/* Header */}
            <div className="gradient-primary text-white px-4 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bot className="w-5 h-5" />
                <div>
                  <p className="text-sm font-bold leading-tight">KiranaMind Copilot</p>
                  <p className="text-[10px] text-white/80">AI Store Assistant</p>
                </div>
              </div>
              <button
                onClick={() => setOpen(false)}
                className="p-1 rounded-lg hover:bg-white/20 cursor-pointer"
                aria-label="Close Copilot"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Messages */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
              {messages.map((m, idx) => (
                <div key={idx} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[85%] px-3 py-2 rounded-2xl leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-primary-500 text-white rounded-br-sm'
                        : 'bg-[#f3f0e9] dark:bg-gray-800 text-gray-800 dark:text-gray-200 rounded-bl-sm'
                    }`}
                  >
                    {m.text}
                  </div>
                  {m.actions?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {m.actions.map((act) => (
                        <button
                          key={act}
                          onClick={() => handleActionClick(act)}
                          className="px-2.5 py-1 rounded-full bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 text-[11px] font-semibold hover:bg-primary-100 cursor-pointer transition-colors"
                        >
                          {act}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {loading && (
                <div className="text-gray-400 italic px-2">Thinking...</div>
              )}
            </div>

            {/* Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="p-2.5 border-t border-[#e8e3d9] dark:border-gray-800 flex items-center gap-2"
            >
              {(typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)) && (
                <button
                  type="button"
                  onClick={toggleMic}
                  className={`p-2 rounded-xl cursor-pointer ${
                    listening ? 'bg-red-500 text-white animate-pulse' : 'bg-[#f3f0e9] dark:bg-gray-800 text-gray-500'
                  }`}
                  aria-label="Voice query"
                >
                  {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
              )}
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={language === 'hi' ? 'कुछ पूछें...' : 'Ask about sales, udhaar, stock...'}
                className="flex-1 app-input px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={!input.trim() || loading}
                className="p-2 rounded-xl primary-action disabled:opacity-40 cursor-pointer"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Toggle Button */}
      <button
        onClick={() => setOpen((o) => !o)}
        className="primary-action text-white px-4 py-3 rounded-full flex items-center gap-2 text-xs font-bold cursor-pointer"
      >
        <Sparkles className="w-4 h-4 text-amber-300" />
        <span>{language === 'hi' ? 'AI सहायक' : 'Ask Copilot'}</span>
      </button>
    </div>
  );
}
