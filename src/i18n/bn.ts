/**
 * e-bookBd Bengali Localization Dictionary & Formatters
 * Centralized strings and Intl-based localized formatters.
 */

export const bn = {
  app: {
    name: 'e-bookBd',
    subtitle: 'বাংলা ই-বুক লাইব্রেরি',
    tagline: 'বাংলা সাহিত্যের উন্মুক্ত ভাণ্ডার',
  },
  nav: {
    home: 'হোম',
    browse: 'অনুসন্ধান',
    upload: 'বই আপলোড',
    library: 'লাইব্রেরি',
    profile: 'প্রোফাইল',
    admin: 'মডারেশন',
    notifications: 'বিজ্ঞপ্তি',
  },
  home: {
    heroTitle: 'উন্মুক্ত বাংলা ডিজিটাল লাইব্রেরি',
    heroDesc: 'ক্লাসিক সাহিত্য, রেফারেন্স গ্রন্থ, পাঠ্যবই এবং প্রতিযোগিতামূলক পরীক্ষার নির্ভরযোগ্য পিডিএফ সংগ্রহশালা।',
    continueReading: 'পড়া চালিয়ে যান',
    featured: 'নির্বাচিত বইসমূহ',
    trending: 'জনপ্রিয় পাঠ্য',
    latest: 'নতুন সংযোজিত',
    categories: 'ক্যাটাগরি তালিকা',
    viewAll: 'সবগুলো দেখুন',
    readNow: 'পড়ুন',
    bookCountSuffix: 'টি বই',
  },
  browse: {
    searchPlaceholder: 'বই বা লেখক খুঁজুন...',
    allCategories: 'সকল বিভাগ',
    sort: 'সাজান',
    sortNewest: 'নতুনতম',
    sortPopular: 'জনপ্রিয়',
    sortDownloads: 'সর্বাধিক ডাউনলোড',
    sortRating: 'সেরা রেটিং',
    sortRelevance: 'প্রাসঙ্গিকতা',
    resultsCount: (count: number | string) => `${count}টি বই`,
    noResults: 'কোনো বই পাওয়া যায়নি',
    noResultsAction: '',
    filterByTag: 'ট্যাগ',
    clearFilters: 'মুছুন',
    loadMore: 'আরও দেখুন',
  },
  book: {
    by: 'লেখক:',
    category: 'বিভাগ:',
    pages: 'পৃষ্ঠা:',
    size: 'আকার:',
    downloads: 'ডাউনলোড:',
    views: 'পঠিত:',
    rating: 'রেটিং',
    outOf5: '/ ৫',
    readOnline: 'অনলাইনে পড়ুন',
    downloadPdf: 'পিডিএফ ডাউনলোড',
    bookmark: 'বুকমার্ক',
    bookmarked: 'বুকমার্ক করা',
    like: 'পছন্দ',
    liked: 'পছন্দ করেছেন',
    share: 'শেয়ার',
    report: 'রিপোর্ট',
    description: 'বিবরণ',
    noDescription: 'বিবরণ নেই।',
    reviews: 'রিভিউ',
    writeReview: 'রিভিউ লিখুন',
    yourRating: 'রেটিং',
    reviewPlaceholder: 'আপনার মতামত লিখুন...',
    submitReview: 'জমা দিন',
    noReviewsYet: 'এখনো কোনো রিভিউ নেই।',
    relatedBooks: 'সম্পর্কিত বই',
    pendingWarning: 'পর্যালোচনাধীন।',
    rejectedWarning: 'প্রত্যাখ্যাত:',
  },
  reader: {
    pageOf: (current: number | string, total: number | string) => `পৃষ্ঠা ${current} / ${total}`,
    jumpToPage: 'পৃষ্ঠা',
    go: 'যান',
    zoomIn: 'বড় করুন',
    zoomOut: 'ছোট করুন',
    resetZoom: 'স্বাভাবিক',
    themeLight: 'উজ্জ্বল',
    themeSepia: 'সেপিয়া',
    themeDark: 'অন্ধকার',
    fullscreen: 'ফুলস্ক্রিন',
    exitFullscreen: 'সাধারণ ভিউ',
    brightness: 'উজ্জ্বলতা',
    keyboardHelp: 'তীরচিহ্ন বা সোয়াইপ করে পৃষ্ঠা বদলান',
    savingProgress: 'সংরক্ষিত হচ্ছে...',
    close: 'বন্ধ',
    pageError: 'পৃষ্ঠা লোড হয়নি।',
    pageLoadProgress: (percent: number) => `${percent}%`,
    autoScroll: 'অটো স্ক্রোল',
  },
  upload: {
    title: 'বই আপলোড',
    subtitle: '',
    selectFile: 'পিডিএফ ফাইল বাছাই করুন',
    dragDrop: 'অথবা ফাইল এখানে ছাড়ুন',
    fileRequirements: 'শুধুমাত্র .pdf · সর্বোচ্চ ৫০০ মেগাবাইট',
    selectedFile: 'বাছাইকৃত ফাইল:',
    computingHash: 'যাচাই চলছে...',
    hashDone: 'প্রস্তুত',
    bookTitle: 'বইয়ের নাম',
    bookTitlePlaceholder: 'বইয়ের নাম',
    author: 'লেখক',
    authorPlaceholder: 'লেখকের নাম',
    category: 'ক্যাটাগরি',
    categoryPlaceholder: 'বিভাগ বাছাই করুন',
    description: 'বিবরণ (ঐচ্ছিক)',
    descriptionPlaceholder: 'সংক্ষিপ্ত বিবরণ...',
    rightsConfirmation: 'এই বইটি শেয়ার করার আইনি অধিকার আমার আছে।',
    rightsWarning: 'কপিরাইট লঙ্ঘন নিষিদ্ধ।',
    uploadBtn: 'আপলোড করুন',
    uploading: 'আপলোড চলছে...',
    speed: 'গতি:',
    progress: 'অগ্রগতি:',
    cancel: 'বাতিল',
    retry: 'পুনরায় চেষ্টা',
    successTitle: 'বই জমা হয়েছে',
    successPendingDesc: 'পর্যালোচনার জন্য অপেক্ষমাণ।',
    uploadAnother: 'আরেকটি আপলোড',
    viewInLibrary: 'লাইব্রেরি',
    duplicateError: 'বইটি আগে থেকেই আছে।',
    viewExisting: 'বই দেখুন',
    invalidPdf: 'বৈধ পিডিএফ নয়।',
    sizeExceeded: (maxMb: number) => `সর্বোচ্চ ${maxMb} মেগাবাইট।`,
  },
  library: {
    title: 'আমার লাইব্রেরি',
    continueReading: 'চলমান বই',
    bookmarks: 'বুকমার্ক',
    history: 'ইতিহাস',
    collections: 'সংগ্রহ',
    noBookmarks: 'কোনো বুকমার্ক নেই।',
    noBookmarksDesc: '',
    noHistory: 'পঠনের ইতিহাস নেই।',
    noHistoryDesc: '',
    noContinueReading: 'কোনো চলমান বই নেই',
    noContinueReadingDesc: '',
    createCollection: 'নতুন সংগ্রহ',
    exploreBooks: 'বই খুঁজুন',
    clearHistory: 'ইতিহাস মুছুন',
    confirmClearHistory: 'পঠন ইতিহাস মুছে ফেলতে চান?',
  },
  profile: {
    title: 'প্রোফাইল ও সেটিংস',
    readingStats: 'পরিসংখ্যান',
    booksRead: 'পঠিত বই',
    totalBookmarks: 'বুকমার্ক',
    contributions: 'আপলোড',
    preferences: 'পছন্দসমূহ',
    themeMode: 'থিম',
    darkTheme: 'ডার্ক',
    lightTheme: 'লাইট',
    systemTheme: 'অটো',
    bengaliDigits: 'বাংলা সংখ্যা',
    workerStatus: 'সেবা সংযোগ',
    workerConnected: 'সক্রিয়',
    workerChecking: 'যাচাই হচ্ছে...',
    workerError: 'সংযোগ নেই',
    logout: 'লগআউট',
    login: 'লগইন',
    roleLabel: 'ভূমিকা:',
    adminBadge: 'অ্যাডমিন',
    moderatorBadge: 'কিউরেটর',
    userBadge: 'পাঠক',
  },
  admin: {
    title: 'মডারেশন',
    subtitle: '',
    pendingQueue: 'অপেক্ষমাণ',
    reportsQueue: 'রিপোর্ট',
    statistics: 'পরিসংখ্যান ও সেটিংস',
    totalBooks: 'মোট বই',
    approvedBooks: 'অনুমোদিত',
    pendingBooks: 'পর্যালোচনাধীন',
    totalUsers: 'পাঠক',
    totalDownloads: 'ডাউনলোড',
    approve: 'অনুমোদন',
    reject: 'প্রত্যাখ্যান',
    rejectReasonPrompt: 'কারণ',
    rejectReasonPlaceholder: 'প্রত্যাখ্যানের কারণ...',
    confirmApprove: 'অনুমোদন করবেন?',
    confirmReject: 'নিশ্চিত করুন',
    noPending: 'কোনো অপেক্ষমাণ বই নেই',
    noReports: 'কোনো রিপোর্ট নেই',
    reportTarget: 'লক্ষ্যবস্তু:',
    reportReason: 'কারণ:',
    reportDetails: 'বিবরণ:',
    dismiss: 'খারিজ',
    resolve: 'সমাধান',
    actionSuccess: 'সম্পন্ন হয়েছে।',
  },
  demand: {
    title: 'বইয়ের চাহিদা',
    subtitle: '',
    newRequestBtn: 'নতুন বই চান',
    voteBtn: 'ভোট দিন',
    unvoteBtn: 'ভোট সরান',
    topBadge: 'শীর্ষ',
    fulfilledBadge: 'উপলব্ধ',
    activeDemands: 'চলমান',
    fulfilledDemands: 'সম্পন্ন',
    allCategories: 'সকল বিভাগ',
    sortByVotes: 'সর্বাধিক ভোট',
    sortByNew: 'নতুনতম',
    emptyTitle: 'কোনো চাহিদা নেই',
    emptyDesc: '',
    requestSuccess: 'চাহিদা জমা হয়েছে।',
    duplicateError: 'ইতোমধ্যে অনুরোধ করা হয়েছে।',
    limitExceeded: 'অনুরোধের সীমা পূর্ণ হয়েছে।',
    bookTitle: 'বইয়ের নাম',
    author: 'লেখক',
    categoryOptional: 'বিভাগ (ঐচ্ছিক)',
    extraNoteOptional: 'নোট (ঐচ্ছিক)',
    submitRequest: 'জমা দিন',
  },
  auth: {
    signInTitle: 'লগইন',
    signInSubtitle: '',
    signUpTitle: 'নিবন্ধন',
    signUpSubtitle: '',
    email: 'ইমেইল',
    emailPlaceholder: '',
    password: 'পাসওয়ার্ড',
    passwordPlaceholder: '',
    displayName: 'নাম',
    displayNamePlaceholder: '',
    username: 'ইউজারনেম',
    usernamePlaceholder: '',
    signInBtn: 'লগইন',
    signUpBtn: 'নিবন্ধন',
    noAccount: 'অ্যাকাউন্ট নেই?',
    haveAccount: 'অ্যাকাউন্ট আছে?',
    switchToSignUp: 'নিবন্ধন করুন',
    switchToSignIn: 'লগইন করুন',
    passwordMinLength: 'পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে।',
    emailPasswordRequired: 'ইমেইল ও পাসওয়ার্ড আবশ্যক।',
    nameUsernameRequired: 'নাম ও ইউজারনেম আবশ্যক।',
    signInSuccess: 'লগইন সম্পন্ন হয়েছে।',
    signUpSuccess: 'নিবন্ধন সম্পন্ন হয়েছে।',
  },
  states: {
    loading: 'লোড হচ্ছে...',
    retry: 'আবার চেষ্টা করুন',
    emptyTitle: 'কিছু পাওয়া যায়নি',
    errorTitle: 'সমস্যা হয়েছে',
    offlineNotice: 'অফলাইন — ক্যাশ করা ডেটা দেখানো হচ্ছে।',
    save: 'সংরক্ষণ',
    cancel: 'বাতিল',
    confirm: 'নিশ্চিত',
    close: 'বন্ধ',
  },
};

export { en } from './en';

/**
 * Format numbers according to preference (ASCII digits by default for English)
 */
export function formatNumber(value: number | string, useBengaliDigits = false): string {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (isNaN(num)) return String(value);

  if (useBengaliDigits) {
    return new Intl.NumberFormat('bn-BD').format(num);
  }
  return new Intl.NumberFormat('en-US').format(num);
}

/**
 * Format file size into readable MB / GB
 */
export function formatFileSize(bytes: number, useBengaliDigits = false): string {
  if (bytes <= 0) return useBengaliDigits ? '০ বাইট' : '0 B';
  const mb = bytes / (1024 * 1024);
  if (mb < 1000) {
    const formatted = mb.toFixed(1);
    return useBengaliDigits ? `${formatNumber(formatted, true)} মেগাবাইট` : `${formatNumber(formatted)} MB`;
  }
  const gb = (mb / 1024).toFixed(2);
  return useBengaliDigits ? `${formatNumber(gb, true)} গিগাবাইট` : `${formatNumber(gb)} GB`;
}

/**
 * Format date in locale (default en-US)
 */
export function formatDate(dateString: string, useBengaliDigits = false): string {
  try {
    const date = new Date(dateString);
    return new Intl.DateTimeFormat(useBengaliDigits ? 'bn-BD' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(date);
  } catch {
    return dateString;
  }
}
