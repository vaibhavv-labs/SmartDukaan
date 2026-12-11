import { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Mic, MicOff, Volume2, Check, RotateCcw, ShoppingCart,
  User, CreditCard, Banknote, Zap, Sparkles, AlertCircle,
  Plus, Minus, Trash2, Smartphone,
} from 'lucide-react';
import PageWrapper from '../components/layout/PageWrapper';
import { useApp } from '../context/AppContext';
import { formatCurrency } from '../utils/formatters';
import { api } from '../services/api';
import { languageCode } from '../utils/i18n';

const SAMPLE_COMMANDS = [
  { text: 'Rahul Sharma ko 2 Parle-G Biscuit aur ek Fortune Oil udhaar', label: 'Rahul Sharma · 2 Parle-G + 1 Oil (Udhaar)' },
  { text: '5 packet Maggi Noodles aur 2 Vim Bar cash mein', label: 'Walk-in · 5 Maggi + 2 Vim Bar (Cash)' },
  { text: 'Sunita Devi ko ek Aashirvaad Atta aur do packet Tata Salt udhaar', label: 'Sunita Devi · Atta + 2 Salt (Udhaar)' },
  { text: 'Anjali Gupta 2 packet Kurkure aur ek Thums Up UPI', label: 'Anjali Gupta · Kurkure + Thums Up (UPI)' },
];

export default function VoiceBilling() {
  const { state, dispatch } = useApp();
  const { language } = state;

  const [isListening, setIsListening] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [result, setResult] = useState(null);
  const [saved, setSaved] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioStreamRef = useRef(null);
  const audioChunksRef = useRef([]);

  const handleProcessVoice = useCallback(async (textToParse) => {
    if (!textToParse || !textToParse.trim()) return;
    setIsProcessing(true);
    setStatusMsg(null);
    setSaved(false);
    try {
      const parsedData = await api.parseVoiceBilling(textToParse, language);
      setResult(parsedData);
    } catch (err) {
      setResult(null);
      setStatusMsg({ type: 'error', text: `Could not process the voice command: ${err.message}` });
    } finally {
      setIsProcessing(false);
    }
  }, [language]);

  const handleProcessAudioBlob = useCallback(async (blob) => {
    if (!blob || blob.size === 0) return;
    setIsProcessing(true);
    setStatusMsg(null);
    setSaved(false);
    try {
      const formData = new FormData();
      formData.append('file', blob, 'voice-order.webm');
      formData.append('language', language);
      const parsedData = await api.parseVoiceAudio(formData);
      if (parsedData?.original_text) setTranscript(parsedData.original_text);
      setResult(parsedData);
    } catch (err) {
      setResult(null);
      setStatusMsg({ type: 'error', text: `Could not process recorded audio: ${err.message}` });
    } finally {
      setIsProcessing(false);
    }
  }, [language]);

  // Initialize SpeechRecognition if available
  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      recognitionRef.current = null;
      return undefined;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = languageCode(language);

    recognition.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript || '';
      setTranscript(spoken);
      handleProcessVoice(spoken);
    };

    recognition.onerror = (event) => {
      setIsListening(false);
      const errType = event?.error;
      if (errType === 'not-allowed' || errType === 'service-not-allowed') {
        setStatusMsg({
          type: 'error',
          text: language === 'hi'
            ? 'माइक की अनुमति नहीं मिली। ब्राउज़र से अनुमति दें या नीचे त्वरित उदाहरण आज़माएं।'
            : 'Microphone permission denied. Allow mic access or tap a quick command below.',
        });
      } else if (errType === 'no-speech') {
        setStatusMsg({
          type: 'error',
          text: language === 'hi'
            ? 'कोई आवाज़ सुनाई नहीं दी। कृपया फिर से बोलें।'
            : 'No speech detected. Please tap the mic and speak clearly.',
        });
      }
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    return () => {
      try {
        recognition.abort();
      } catch {
        // Ignore cleanup errors
      }
      recognitionRef.current = null;
      audioStreamRef.current?.getTracks().forEach((track) => track.stop());
      audioStreamRef.current = null;
    };
  }, [language, handleProcessVoice]);

  const startFallbackRecorder = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setStatusMsg({
        type: 'error',
        text: 'Speech recognition is not available in this browser. Use a supported browser or a quick command below.',
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStreamRef.current = stream;
      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (event) => {
        if (event.data?.size > 0) audioChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        audioStreamRef.current = null;
        mediaRecorderRef.current = null;
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        handleProcessAudioBlob(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsListening(true);
    } catch {
      setStatusMsg({
        type: 'error',
        text: language === 'hi'
          ? 'माइक की अनुमति नहीं मिली। नीचे त्वरित उदाहरण आज़माएं।'
          : 'Microphone access failed. Allow mic access or tap a quick command below.',
      });
    }
  };

  const handleMicClick = () => {
    if (isListening) {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
      setIsListening(false);
      return;
    }

    setResult(null);
    setSaved(false);
    setStatusMsg(null);

    if (recognitionRef.current) {
      try {
        recognitionRef.current.start();
        setIsListening(true);
      } catch {
        setStatusMsg({
          type: 'error',
          text: 'Speech recognition is busy. Please try again or use a quick command below.',
        });
      }
    } else {
      startFallbackRecorder();
    }
  };

  const handleQuickCommand = (cmdText) => {
    setResult(null);
    setSaved(false);
    setStatusMsg(null);
    setTranscript(cmdText);
    handleProcessVoice(cmdText);
  };

  const updateItemQty = (index, delta) => {
    setResult((prev) => {
      if (!prev) return prev;
      const updatedItems = prev.items
        .map((it, idx) => {
          if (idx !== index) return it;
          const nextQty = Math.max(0, Number((it.quantity + delta).toFixed(2)));
          return {
            ...it,
            quantity: nextQty,
            subtotal: Number((nextQty * it.unit_price).toFixed(2)),
          };
        })
        .filter((it) => it.quantity > 0);

      const nextTotal = Number(
        updatedItems.reduce((sum, it) => sum + (it.subtotal || it.quantity * it.unit_price), 0).toFixed(2),
      );
      return { ...prev, items: updatedItems, total_amount: nextTotal };
    });
  };

  const removeItem = (index) => {
    setResult((prev) => {
      if (!prev) return prev;
      const updatedItems = prev.items.filter((_, idx) => idx !== index);
      const nextTotal = Number(
        updatedItems.reduce((sum, it) => sum + (it.subtotal || it.quantity * it.unit_price), 0).toFixed(2),
      );
      return { ...prev, items: updatedItems, total_amount: nextTotal };
    });
  };

  const handlePaymentModeChange = (mode) => {
    setResult((prev) => (prev ? { ...prev, payment_mode: mode } : prev));
  };

  const handleConfirmAndSave = async () => {
    if (!result || !result.items || result.items.length === 0) return;
    setIsProcessing(true);
    setStatusMsg(null);

    try {
      const salePayload = {
        customer_id: result.customer_id,
        customer_name: result.customer_name,
        payment_mode: result.payment_mode,
        total_amount: result.total_amount,
        items: result.items.map((it) => ({
          product_id: it.product_id,
          product_name: it.product_name,
          quantity: it.quantity,
          unit: it.unit || 'pcs',
          unit_price: it.unit_price,
          subtotal: it.subtotal,
        })),
        notes: `Voice billed: "${result.original_text}"`,
      };

      const created = await api.createSale(salePayload);
      setSaved(true);
      setStatusMsg({
        type: 'success',
        text: `Invoice #${created.invoice_no} created successfully! ${result.payment_mode === 'Udhaar' ? 'Customer Khata debited.' : 'Inventory deducted.'}`,
      });

      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          title: `Voice Bill Saved (${created.invoice_no})`,
          time: 'Just now',
          type: 'sale',
        },
      });
    } catch (err) {
      setStatusMsg({ type: 'error', text: `Failed to save: ${err.message}` });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReset = () => {
    setResult(null);
    setTranscript('');
    setIsListening(false);
    setIsProcessing(false);
    setSaved(false);
    setStatusMsg(null);
  };

  return (
    <PageWrapper title="Voice Billing" titleHi="आवाज़ बिलिंग">
      {/* Info hero banner */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="gradient-hero rounded-2xl p-6 text-white text-center relative overflow-hidden shadow-lg mb-6"
      >
        <div
          className="absolute inset-0 opacity-10"
          style={{ backgroundImage: 'radial-gradient(circle at 50% 50%, white 1px, transparent 1px)', backgroundSize: '24px 24px' }}
        />
        <div className="relative z-10">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/20 backdrop-blur-sm rounded-full text-xs font-semibold mb-2">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>Zero Typing • Instant Speech-to-Bill</span>
          </div>
          <h2 className="text-xl md:text-2xl font-bold mb-1">
            {language === 'hi' ? '🎤 बोलो, बिल अपने आप बन जाएगा' : '🎤 Speak, Bill Gets Created Automatically'}
          </h2>
          <p className="text-sm text-white/80 max-w-lg mx-auto">
            {language === 'hi'
              ? '"राहुल को एक कुरकुरे, दो पेन उधार"। हिंदी या हिंग्लिश में बस इतना बोलो'
              : '"Rahul ko do Parle-G aur ek tel udhaar". Speak naturally in Hindi, Hinglish, or English'}
          </p>
        </div>
      </motion.div>

      {/* Quick speech presets */}
      <div className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-2">
          {language === 'hi' ? 'त्वरित उदाहरण (टैप करें)' : 'Quick Test Voice Commands (Tap to run)'}
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {SAMPLE_COMMANDS.map((cmd, idx) => (
            <button
              key={idx}
              onClick={() => handleQuickCommand(cmd.text)}
              className="text-left px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white/70 dark:bg-gray-800/60 hover:border-primary-500 transition-all text-xs font-medium text-gray-700 dark:text-gray-300 flex items-center justify-between group cursor-pointer"
            >
              <span className="truncate mr-2">{cmd.label}</span>
              <Zap className="w-3.5 h-3.5 text-gray-400 group-hover:text-primary-500 shrink-0" />
            </button>
          ))}
        </div>
      </div>

      {/* Mic Action Area */}
      <div className="flex flex-col items-center py-6 bg-white dark:bg-gray-800/40 rounded-2xl border border-gray-100 dark:border-gray-800 p-6 mb-6">
        <motion.button
          onClick={handleMicClick}
          whileTap={{ scale: 0.95 }}
          className={`w-28 h-28 rounded-full flex items-center justify-center shadow-2xl transition-all duration-300 cursor-pointer ${
            isListening
              ? 'bg-red-500 shadow-red-500/40 animate-pulse'
              : isProcessing
                ? 'bg-amber-500 shadow-amber-500/30'
                : 'gradient-primary shadow-primary-500/30 hover:shadow-primary-500/50 hover:scale-105'
          }`}
          disabled={isProcessing}
        >
          {isProcessing ? (
            <div className="w-8 h-8 border-3 border-white/30 border-t-white rounded-full animate-spin" />
          ) : isListening ? (
            <MicOff className="w-10 h-10 text-white" />
          ) : (
            <Mic className="w-10 h-10 text-white" />
          )}
        </motion.button>

        <p className="mt-4 text-sm font-medium text-gray-700 dark:text-gray-300">
          {isProcessing
            ? (language === 'hi' ? 'KiranaMind AI बिल बना रहा है...' : 'KiranaMind AI Parsing voice sentence...')
            : isListening
              ? (language === 'hi' ? '🔴 सुन रहा हूँ... बोलो और फिर टैप करो' : '🔴 Listening live... speak now, then tap to stop')
              : (language === 'hi' ? 'माइक पर टैप करके बोलो' : 'Tap the mic and speak naturally')}
        </p>

        {/* Dynamic Voice Wave Animation */}
        <AnimatePresence>
          {isListening && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex items-center gap-1.5 mt-4"
            >
              {[12, 28, 44, 18, 36, 52, 24, 40, 16].map((h, i) => (
                <motion.div
                  key={i}
                  className="w-1.5 bg-red-500 rounded-full"
                  animate={{ height: [8, h, 8] }}
                  transition={{ duration: 0.6, repeat: Infinity, delay: i * 0.08 }}
                />
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Status notification */}
      {statusMsg && (
        <div
          className={`p-4 rounded-xl mb-4 flex items-center gap-3 text-sm ${
            statusMsg.type === 'success'
              ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
              : 'bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400'
          }`}
        >
          {statusMsg.type === 'success' ? <Check className="w-5 h-5 shrink-0" /> : <AlertCircle className="w-5 h-5 shrink-0" />}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Result Card */}
      <AnimatePresence>
        {result && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="space-y-4"
          >
            {/* Recognized Speech */}
            <div className="glass-card p-4">
              <div className="flex items-center gap-2 mb-2">
                <Volume2 className="w-4 h-4 text-primary-600" />
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  {language === 'hi' ? 'पहचाना गया टेक्स्ट' : 'Recognized Voice Speech'}
                </span>
                <span className="ml-auto text-[11px] bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 px-2 py-0.5 rounded-full font-medium">
                  {Math.round((result.confidence_score || 0.94) * 100)}% Confidence
                </span>
              </div>
              <p className="text-lg font-medium text-gray-800 dark:text-white italic">
                "{result.original_text || transcript}"
              </p>
            </div>

            {/* AI Parsed Bill */}
            <div className="glass-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-gray-100 dark:border-gray-800">
                <div className="flex items-center gap-2">
                  <Zap className="w-5 h-5 text-amber-500" />
                  <span className="text-sm font-bold text-gray-800 dark:text-white">
                    {language === 'hi' ? 'AI द्वारा निकाला गया बिल' : 'AI Structured Bill Items'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {['Cash', 'UPI', 'Udhaar'].map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      disabled={saved}
                      onClick={() => handlePaymentModeChange(mode)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer transition-all ${
                        result.payment_mode === mode
                          ? mode === 'Udhaar'
                            ? 'bg-amber-500 text-white'
                            : mode === 'UPI'
                              ? 'bg-blue-600 text-white'
                              : 'bg-emerald-600 text-white'
                          : 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400'
                      }`}
                    >
                      {mode === 'Udhaar' ? (
                        <CreditCard className="w-3 h-3" />
                      ) : mode === 'UPI' ? (
                        <Smartphone className="w-3 h-3" />
                      ) : (
                        <Banknote className="w-3 h-3" />
                      )}
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              {/* Customer Info */}
              <div className="flex items-center gap-2 mb-4 p-3 bg-gray-50 dark:bg-gray-800/40 rounded-xl">
                <User className="w-4 h-4 text-primary-500" />
                <span className="text-xs text-gray-500">{language === 'hi' ? 'ग्राहक:' : 'Customer:'}</span>
                <span className="text-sm font-semibold text-gray-800 dark:text-white">
                  {result.customer_name || 'Walk-in Customer'}
                </span>
                {result.customer_id && (
                  <span className="text-[11px] text-gray-400 ml-auto">
                    ID #{result.customer_id}
                  </span>
                )}
              </div>

              {/* Items Table */}
              <div className="bg-gray-50 dark:bg-gray-800/40 rounded-xl overflow-hidden mb-4">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[11px] text-gray-500 uppercase border-b border-gray-200 dark:border-gray-700">
                      <th className="text-left px-4 py-2.5">{language === 'hi' ? 'आइटम' : 'Item'}</th>
                      <th className="text-center px-4 py-2.5">{language === 'hi' ? 'मात्रा' : 'Qty'}</th>
                      <th className="text-right px-4 py-2.5">{language === 'hi' ? 'दर' : 'Rate'}</th>
                      <th className="text-right px-4 py-2.5">{language === 'hi' ? 'कुल' : 'Total'}</th>
                      {!saved && <th className="px-2"></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {result.items.map((item, i) => (
                      <tr key={i} className="border-b border-gray-100 dark:border-gray-700/50 last:border-0">
                        <td className="px-4 py-2.5 font-medium text-gray-800 dark:text-gray-200">
                          {item.product_name}
                        </td>
                        <td className="px-4 py-2.5 text-center text-gray-600 dark:text-gray-400">
                          <div className="inline-flex items-center gap-1.5">
                            {!saved && (
                              <button
                                type="button"
                                onClick={() => updateItemQty(i, -1)}
                                className="p-1 rounded bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 cursor-pointer"
                                aria-label="Decrease quantity"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                            )}
                            <span>{item.quantity} {item.unit || 'pcs'}</span>
                            {!saved && (
                              <button
                                type="button"
                                onClick={() => updateItemQty(i, 1)}
                                className="p-1 rounded bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 cursor-pointer"
                                aria-label="Increase quantity"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right text-gray-600 dark:text-gray-400">
                          {formatCurrency(item.unit_price)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-gray-800 dark:text-gray-200">
                          {formatCurrency(item.subtotal || item.quantity * item.unit_price)}
                        </td>
                        {!saved && (
                          <td className="px-2 text-right">
                            <button
                              type="button"
                              onClick={() => removeItem(i)}
                              className="p-1 rounded hover:bg-red-50 dark:hover:bg-red-900/20 text-gray-400 hover:text-red-500 cursor-pointer"
                              aria-label="Remove item"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Total Summary */}
              <div className="flex items-center justify-between p-3 bg-primary-50 dark:bg-primary-950/30 rounded-xl border border-primary-100 dark:border-primary-900/40">
                <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                  {language === 'hi' ? 'कुल बिल राशि' : 'Total Bill Amount'}
                </span>
                <span className="text-2xl font-black text-primary-600 dark:text-primary-400">
                  {formatCurrency(result.total_amount)}
                </span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex gap-3">
              <button
                onClick={handleReset}
                className="flex-1 px-4 py-3 rounded-xl text-sm font-medium text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 flex items-center justify-center gap-2 cursor-pointer transition-all"
              >
                <RotateCcw className="w-4 h-4" />
                {language === 'hi' ? 'नया बोलें' : 'Speak Again'}
              </button>
              <button
                onClick={handleConfirmAndSave}
                disabled={saved || isProcessing || result.items.length === 0}
                className={`flex-1 px-4 py-3 rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md disabled:opacity-50 ${
                  saved ? 'bg-emerald-600' : 'gradient-primary hover:shadow-lg'
                }`}
              >
                {saved ? (
                  <>
                    <Check className="w-4 h-4" />
                    {language === 'hi' ? 'बिल सेव हो गया!' : 'Invoice Saved & Khata Updated!'}
                  </>
                ) : (
                  <>
                    <ShoppingCart className="w-4 h-4" />
                    {language === 'hi' ? 'पुष्टि करें और बिल बनाएं' : 'Confirm & Save Bill'}
                  </>
                )}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </PageWrapper>
  );
}
