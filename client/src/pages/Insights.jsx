import { useState, useMemo, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Brain, AlertTriangle, Clock, PackageX, TrendingDown, RefreshCw,
  Check, X, Zap, Volume2, VolumeX,
} from 'lucide-react';
import PageWrapper from '../components/layout/PageWrapper';
import { useApp } from '../context/AppContext';
import insightsData from '../data/insights.json';
import { INSIGHT_TYPES, SEVERITY } from '../utils/constants';
import { api } from '../services/api';
import { languageCode } from '../utils/i18n';
import { formatCurrency } from '../utils/formatters';

const iconMap = {
  Clock, PackageX, TrendingDown, RefreshCw, AlertTriangle,
};

const TYPE_GROUP_MAP = {
  expiry: 'expiry',
  expiry_risk: 'expiry',
  'dead-stock': 'dead-stock',
  dead_stock: 'dead-stock',
  cashflow: 'cashflow',
  cashflow_forecast: 'cashflow',
  reorder: 'reorder',
  smart_reorder: 'reorder',
  'udhaar-risk': 'udhaar-risk',
  udhaar_risk: 'udhaar-risk',
};

function normalizeInsight(item) {
  return {
    id: item.id,
    type: item.type,
    severity: item.severity || 'info',
    title: item.title,
    titleHi: item.titleHi || item.title,
    description: item.description,
    descriptionHi: item.descriptionHi || item.description,
    capitalAtRisk: Number(item.capital_at_risk ?? item.capitalAtRisk ?? 0),
    recommendedAction: item.recommended_action ?? item.actionLabel ?? 'Take Action',
    actionLabelHi: item.actionLabelHi || item.recommended_action || 'कार्रवाई करें',
    actionTaken: Boolean(item.action_taken ?? item.actionTaken ?? false),
    isRead: Boolean(item.isRead ?? item.action_taken ?? false),
    isDismissed: Boolean(item.isDismissed ?? false),
  };
}

export default function Insights() {
  const { state, dispatch } = useApp();
  const { language } = state;

  const [insights, setInsights] = useState([]);
  const [dashStats, setDashStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [recalculating, setRecalculating] = useState(false);
  const [isLive, setIsLive] = useState(true);
  const [filterType, setFilterType] = useState('all');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [actionMsg, setActionMsg] = useState(null);

  const showToast = (msg) => {
    setActionMsg(msg);
    setTimeout(() => setActionMsg(null), 3500);
  };

  const fetchInsights = useCallback(async () => {
    setLoading(true);
    try {
      const [insRes, statsRes] = await Promise.all([
        api.getInsights(),
        api.getDashboardStats().catch(() => null),
      ]);
      setInsights(Array.isArray(insRes) ? insRes.map(normalizeInsight) : []);
      if (statsRes) setDashStats(statsRes);
      setIsLive(true);
    } catch {
      setInsights(insightsData.map(normalizeInsight));
      setIsLive(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.getInsights(),
      api.getDashboardStats().catch(() => null),
    ])
      .then(([insRes, statsRes]) => {
        if (!active) return;
        setInsights(Array.isArray(insRes) ? insRes.map(normalizeInsight) : []);
        if (statsRes) setDashStats(statsRes);
        setIsLive(true);
      })
      .catch(() => {
        if (!active) return;
        setInsights(insightsData.map(normalizeInsight));
        setIsLive(false);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => () => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const filtered = useMemo(() => {
    if (filterType === 'all') return insights.filter((i) => !i.isDismissed && !i.actionTaken);
    return insights.filter(
      (i) => TYPE_GROUP_MAP[i.type] === filterType && !i.isDismissed && !i.actionTaken,
    );
  }, [insights, filterType]);

  const activeInsights = insights.filter((i) => !i.isDismissed && !i.actionTaken);
  const activeCount = activeInsights.length;
  const highCount = activeInsights.filter((i) => i.severity === 'high' || i.severity === 'critical').length;
  const totalCapitalAtRisk = activeInsights.reduce((s, i) => s + i.capitalAtRisk, 0);

  const briefingText = useMemo(() => {
    if (loading) {
      return language === 'hi' ? '"स्टोर विश्लेषण लोड हो रहा है..."' : '"Loading store briefing..."';
    }
    if (dashStats) {
      if (language === 'hi') {
        return `"आज ${formatCurrency(dashStats.today_sales)} की बिक्री हुई (${dashStats.today_orders} बिल)। कुल बकाया उधार ${formatCurrency(dashStats.pending_udhaar)} है (${dashStats.high_risk_customers} हाई-रिस्क ग्राहक)। ${dashStats.expiring_soon_count} प्रोडक्ट्स जल्द एक्सपायर हो रहे हैं और ${dashStats.low_stock_count} आइटम कम स्टॉक पर हैं।"`;
      }
      return `"Today's revenue is ${formatCurrency(dashStats.today_sales)} across ${dashStats.today_orders} bills. Total pending udhaar stands at ${formatCurrency(dashStats.pending_udhaar)} (${dashStats.high_risk_customers} high-risk accounts). ${dashStats.expiring_soon_count} items are expiring soon and ${dashStats.low_stock_count} items need reorder."`;
    }
    return language === 'hi'
      ? '"आज ₹1,203 की बिक्री हुई, 8 बिल बने। Parle-G और Maggi सबसे ज़्यादा बिके। ₹630 उधार में गया। Ramesh Kaka ₹480 और Sunita Devi ₹150। 2 प्रोडक्ट्स (Amul Milk, Bread) 3-4 दिन में एक्सपायर हो रहे हैं। जल्दी बेचने का प्लान बनाओ।"'
      : '"Today\'s revenue was ₹1,203 across 8 bills. Parle-G and Maggi were top sellers. ₹630 went on credit: Ramesh Kaka ₹480 and Sunita Devi ₹150. Two items (Amul Milk, Bread) are expiring soon. Plan a quick sale."';
  }, [dashStats, language, loading]);

  const handleRecalculate = async () => {
    setRecalculating(true);
    try {
      const fresh = await api.recalculateInsights();
      setInsights(Array.isArray(fresh) ? fresh.map(normalizeInsight) : []);
      setIsLive(true);
      showToast('AI Intelligence Engine refreshed alerts from live database.');
    } catch (err) {
      showToast(`Could not recalculate: ${err.message}`);
    } finally {
      setRecalculating(false);
    }
  };

  const handleDismiss = async (id) => {
    if (isLive) {
      try {
        await api.dismissInsight(id);
      } catch {
        // Continue local dismiss
      }
    }
    setInsights((prev) => prev.map((i) => (i.id === id ? { ...i, isDismissed: true } : i)));
  };

  const handleMarkRead = (id) => {
    setInsights((prev) => prev.map((i) => (i.id === id ? { ...i, isRead: true } : i)));
  };

  const handleTakeAction = async (insight) => {
    if (isLive) {
      try {
        await api.takeInsightAction(insight.id);
      } catch (err) {
        showToast(`Failed to mark action: ${err.message}`);
        return;
      }
    }
    setInsights((prev) => prev.map((i) => (i.id === insight.id ? { ...i, isRead: true, actionTaken: true } : i)));
    dispatch({
      type: 'ADD_NOTIFICATION',
      payload: { title: `Resolved: ${insight.title}`, time: 'Just now', type: 'insight' },
    });
    showToast(`Action completed for "${language === 'hi' ? insight.titleHi : insight.title}"`);
  };

  const handleSpeakBriefing = () => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    const cleanText = briefingText.replace(/["₹]/g, '');
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.lang = languageCode(language);
    utter.onend = () => setIsSpeaking(false);
    utter.onerror = () => setIsSpeaking(false);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
    setIsSpeaking(true);
  };

  return (
    <PageWrapper title="AI Insights" titleHi="AI सुझाव">
      {!isLive && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 text-xs flex items-center justify-between">
          <span>Offline demo mode. Showing sample insights because the backend is unreachable.</span>
          <button onClick={fetchInsights} className="font-semibold underline cursor-pointer">Retry</button>
        </div>
      )}

      {/* ===== Hero Banner ===== */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="gradient-hero rounded-2xl p-5 lg:p-6 text-white relative overflow-hidden"
      >
        <div className="absolute inset-0 opacity-10"
          style={{ backgroundImage: 'radial-gradient(circle at 20% 50%, white 1px, transparent 1px)', backgroundSize: '30px 30px' }} />
        <div className="relative z-10">
          <div className="flex flex-wrap items-center gap-3 mb-3">
            <div className="p-2 rounded-xl bg-white/20 backdrop-blur-sm">
              <Brain className="w-6 h-6" />
            </div>
            <div className="flex-1">
              <h2 className="text-lg font-bold">
                {language === 'hi' ? 'प्रोएक्टिव बिज़नेस इंटेलिजेंस' : 'Proactive Business Intelligence'}
              </h2>
              <p className="text-sm text-white/80">
                {language === 'hi' ? 'KiranaMind AI आपके लिए सोचता है, आपसे पहले' : 'KiranaMind AI thinks for you before you ask'}
              </p>
            </div>
            <button
              onClick={handleRecalculate}
              disabled={recalculating}
              className="px-3.5 py-2 rounded-xl bg-white/20 hover:bg-white/30 backdrop-blur-sm text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${recalculating ? 'animate-spin' : ''}`} />
              {recalculating ? 'Scanning...' : (language === 'hi' ? 'रिफ्रेश AI' : 'Recalculate AI')}
            </button>
          </div>
          <div className="grid grid-cols-3 gap-4 mt-4">
            <div className="bg-white/15 backdrop-blur-sm rounded-xl p-3 text-center">
              <p className="text-2xl font-bold">{activeCount}</p>
              <p className="text-xs text-white/80">{language === 'hi' ? 'सक्रिय सुझाव' : 'Active Alerts'}</p>
            </div>
            <div className="bg-white/15 backdrop-blur-sm rounded-xl p-3 text-center">
              <p className="text-2xl font-bold">{highCount}</p>
              <p className="text-xs text-white/80">{language === 'hi' ? 'गंभीर' : 'Critical'}</p>
            </div>
            <div className="bg-white/15 backdrop-blur-sm rounded-xl p-3 text-center">
              <p className="text-2xl font-bold">{formatCurrency(totalCapitalAtRisk)}</p>
              <p className="text-xs text-white/80">{language === 'hi' ? 'पूंजी जोखिम' : 'Capital at Risk'}</p>
            </div>
          </div>
        </div>
      </motion.div>

      {actionMsg && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-sm flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{actionMsg}</span>
        </div>
      )}

      {/* ===== Nightly Briefing Card ===== */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15 }}
        className="glass-card p-5 border-l-4 border-primary-500"
      >
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-primary-50 dark:bg-primary-900/30 shrink-0">
            <Volume2 className="w-5 h-5 text-primary-600" />
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-1">
              <h3 className="font-semibold text-gray-800 dark:text-white text-sm">
                {language === 'hi' ? '🌙 रात का ब्रीफिंग' : '🌙 Nightly Briefing'}
              </h3>
              <span className="badge badge-success">
                <Zap className="w-3 h-3" /> {dashStats ? 'Live DB' : 'AI Generated'}
              </span>
            </div>
            <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
              {briefingText}
            </p>
            <button
              onClick={handleSpeakBriefing}
              className="mt-3 flex items-center gap-2 text-sm text-primary-600 dark:text-primary-400 font-medium hover:underline cursor-pointer"
            >
              {isSpeaking ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              {isSpeaking
                ? (language === 'hi' ? 'रोकें' : 'Stop Voice')
                : (language === 'hi' ? 'आवाज़ में सुनो' : 'Listen as Voice')}
            </button>
          </div>
        </div>
      </motion.div>

      {/* ===== Filter Tabs ===== */}
      <div className="flex gap-2 flex-wrap">
        {[
          { key: 'all', label: language === 'hi' ? 'सब' : 'All', count: activeCount },
          { key: 'expiry', label: language === 'hi' ? 'एक्सपायरी' : 'Expiry' },
          { key: 'dead-stock', label: language === 'hi' ? 'डेड स्टॉक' : 'Dead Stock' },
          { key: 'cashflow', label: language === 'hi' ? 'कैश फ्लो' : 'Cash Flow' },
          { key: 'reorder', label: language === 'hi' ? 'रीऑर्डर' : 'Reorder' },
          { key: 'udhaar-risk', label: language === 'hi' ? 'उधार जोखिम' : 'Udhaar Risk' },
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setFilterType(tab.key)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer
              ${filterType === tab.key
                ? 'bg-primary-500 text-white shadow-md'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
              }`}
          >
            {tab.label}
            {tab.count != null && (
              <span className="ml-1.5 bg-white/20 rounded-full px-1.5 text-[10px]">{tab.count}</span>
            )}
          </button>
        ))}
      </div>

      {/* ===== Insight Cards ===== */}
      <div className="space-y-3">
        {loading && insights.length === 0 ? (
          <div className="glass-card p-10 text-center text-gray-400">Analyzing store data...</div>
        ) : (
          <AnimatePresence>
            {filtered.length === 0 ? (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center py-12 text-gray-400">
                <Brain className="w-12 h-12 mx-auto mb-3 text-gray-300" />
                <p className="font-medium">{language === 'hi' ? 'कोई सुझाव नहीं' : 'No pending insights right now'}</p>
                <p className="text-sm mt-1">{language === 'hi' ? 'सब ठीक चल रहा है!' : 'Everything looks good!'}</p>
              </motion.div>
            ) : (
              filtered.map((insight, idx) => {
                const typeConfig = INSIGHT_TYPES[insight.type] || INSIGHT_TYPES.expiry;
                const sevConfig = SEVERITY[insight.severity] || SEVERITY.medium;
                const Icon = iconMap[typeConfig.icon] || AlertTriangle;

                return (
                  <motion.div
                    key={insight.id}
                    layout
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: -100 }}
                    transition={{ delay: idx * 0.04 }}
                    className={`glass-card p-4 border-l-4 ${sevConfig.border} ${!insight.isRead ? 'ring-1 ring-primary-200 dark:ring-primary-800' : ''}`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="p-2 rounded-xl shrink-0" style={{ background: typeConfig.bgColor }}>
                        <Icon className="w-5 h-5" style={{ color: typeConfig.color }} />
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <h3 className="font-semibold text-sm text-gray-800 dark:text-white truncate">
                            {language === 'hi' ? insight.titleHi : insight.title}
                          </h3>
                          {!insight.isRead && <div className={`pulse-dot ${sevConfig.dot}`} />}
                          <span className={`badge ${sevConfig.badge || 'badge-info'} ml-auto shrink-0`}>
                            {insight.severity.toUpperCase()}
                          </span>
                        </div>
                        <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                          {language === 'hi' ? insight.descriptionHi : insight.description}
                        </p>

                        {insight.capitalAtRisk > 0 && (
                          <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                            <TrendingDown className="w-3.5 h-3.5" />
                            {language === 'hi' ? `पूंजी जोखिम: ${formatCurrency(insight.capitalAtRisk)}` : `Capital at Risk: ${formatCurrency(insight.capitalAtRisk)}`}
                          </div>
                        )}

                        <div className="flex items-center gap-2 mt-3 flex-wrap">
                          <button
                            onClick={() => handleTakeAction(insight)}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white gradient-primary hover:shadow-md transition-shadow flex items-center gap-1.5 cursor-pointer"
                          >
                            <Zap className="w-3 h-3" />
                            {language === 'hi' ? insight.actionLabelHi : insight.recommendedAction}
                          </button>
                          {!insight.isRead && (
                            <button onClick={() => handleMarkRead(insight.id)}
                              className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors flex items-center gap-1.5 cursor-pointer">
                              <Check className="w-3 h-3" />
                              {language === 'hi' ? 'पढ़ा' : 'Mark Read'}
                            </button>
                          )}
                          <button onClick={() => handleDismiss(insight.id)}
                            className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-400 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600 transition-colors flex items-center gap-1.5 ml-auto cursor-pointer">
                            <X className="w-3 h-3" />
                            {language === 'hi' ? 'हटाओ' : 'Dismiss'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                );
              })
            )}
          </AnimatePresence>
        )}
      </div>
    </PageWrapper>
  );
}
