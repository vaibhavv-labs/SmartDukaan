export const languageCode = (language) => ({ en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' }[language] || 'en-IN');

export function localize(language, english, hindi, marathi) {
  if (language === 'mr') return marathi || english;
  if (language === 'hi') return hindi || english;
  return english;
}

export const uiText = {
  searchProducts: { en: 'Search products…', hi: 'प्रोडक्ट खोजें…', mr: 'उत्पाद शोधा…' },
  newBill: { en: 'New bill', hi: 'नया बिल', mr: 'नवीन बिल' },
  notifications: { en: 'Notifications', hi: 'सूचनाएं', mr: 'सूचना' },
  clear: { en: 'Clear', hi: 'साफ़ करें', mr: 'साफ करा' },
  noNotifications: { en: 'All caught up', hi: 'कोई नई सूचना नहीं', mr: 'नवीन सूचना नाही' },
  insightsToReview: { en: 'insights need review', hi: 'सुझाव देखें', mr: 'सूचना तपासा' },
  workspace: { en: 'Store workspace', hi: 'स्टोर कार्यक्षेत्र', mr: 'दुकान कार्यक्षेत्र' },
};

export function t(language, key) {
  return uiText[key]?.[language] || uiText[key]?.en || key;
}

const pageTitlesMr = {
  Dashboard: 'आढावा',
  Inventory: 'साठा',
  Sales: 'विक्री',
  'Khata Book': 'खातेवही',
  'AI Insights': 'सूचना',
  'Manual Bill': 'मॅन्युअल बिल',
  'Voice Billing': 'आवाज बिल',
  'Khata Scan': 'खातेवही स्कॅन',
  'Bill Scan': 'बिल स्कॅन',
  Settings: 'सेटिंग्ज',
};

export function pageTitle(language, english, hindi, marathi) {
  return localize(language, english, hindi, marathi || pageTitlesMr[english]);
}
