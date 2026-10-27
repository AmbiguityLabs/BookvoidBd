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
    searchPlaceholder: 'বইয়ের নাম, লেখক বা বিষয় লিখে খুঁজুন...',
    allCategories: 'সকল বিভাগ',
    sort: 'সাজান',
    sortNewest: 'নতুনতম',
    sortPopular: 'সবচেয়ে জনপ্রিয়',
    sortDownloads: 'সর্বাধিক ডাউনলোড',
    sortRating: 'সেরা রেটিং',
    sortRelevance: 'প্রাসঙ্গিকতা',
    resultsCount: (count: number | string) => `${count} টি বই পাওয়া গেছে`,
    noResults: 'কোনো বই পাওয়া যায়নি',
    noResultsAction: 'অন্য কোনো শব্দ বা বিভাগে সন্ধান করে দেখুন',
    filterByTag: 'ট্যাগ অনুসারী ফিল্টার',
    clearFilters: 'ফিল্টার মুছুন',
    loadMore: 'আরও দেখুন',
  },
  book: {
    by: 'লেখক:',
    category: 'বিভাগ:',
    pages: 'পৃষ্ঠা:',
    size: 'ফাইলের আকার:',
    downloads: 'ডাউনলোড:',
    views: 'পঠিত:',
    rating: 'রেটিং',
    outOf5: '/ ৫',
    readOnline: 'অনলাইনে পড়ুন',
    downloadPdf: 'পিডিএফ ডাউনলোড',
    bookmark: 'বুকমার্ক',
    bookmarked: 'বুকমার্কে আছে',
    like: 'পছন্দ',
    liked: 'পছন্দ করেছেন',
    share: 'শেয়ার করুন',
    report: 'রিপোর্ট করুন',
    description: 'বইয়ের বিবরণ',
    noDescription: 'এই বইটির জন্য কোনো বিবরণ যুক্ত করা হয়নি।',
    reviews: 'পাঠকের রিভিউ ও মতামত',
    writeReview: 'রিভিউ লিখুন',
    yourRating: 'আপনার রেটিং দিন',
    reviewPlaceholder: 'বইটি সম্পর্কে আপনার মতামত সংক্ষেপে লিখুন...',
    submitReview: 'রিভিউ জমা দিন',
    noReviewsYet: 'এখনো কোনো রিভিউ দেওয়া হয়নি। প্রথম রিভিউটি লিখুন!',
    relatedBooks: 'সম্পর্কিত বইসমূহ',
    pendingWarning: 'বইটি পর্যালোচনার জন্য অপেক্ষমাণ রয়েছে। অনুমোদনের পর উন্মুক্ত হবে।',
    rejectedWarning: 'বইটি প্রত্যাখ্যাত হয়েছে। কারণ:',
  },
  reader: {
    pageOf: (current: number | string, total: number | string) => `পৃষ্ঠা ${current} / ${total}`,
    jumpToPage: 'পৃষ্ঠা নম্বর',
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
    keyboardHelp: 'পৃষ্ঠা পরিবর্তনের জন্য তীরচিহ্ন (Arrow Keys) ব্যবহার করতে পারেন',
    savingProgress: 'পড়ার অগ্রগতি সংরক্ষিত হচ্ছে...',
    close: 'বন্ধ করুন',
    pageError: 'পিডিএফ রেন্ডার করতে সমস্যা হয়েছে। রিফ্রেশ করে আবার চেষ্টা করুন।',
    pageLoadProgress: (percent: number) => `Processing... ${percent}%`,
    autoScroll: 'অটো স্ক্রোল',
  },
  upload: {
    title: 'বই আপলোড',
    subtitle: 'পিডিএফ ফাইল আপলোড ও তথ্য পূরণ',
    selectFile: 'পিডিএফ ফাইল বাছাই করুন',
    dragDrop: 'অথবা ফাইল এখানে টেনে এনে ছেড়ে দিন',
    fileRequirements: 'শুধুমাত্র .pdf ফরম্যাট, সর্বোচ্চ ১ জিবি',
    selectedFile: 'বাছাইকৃত ফাইল:',
    computingHash: 'Processing...',
    hashDone: 'Ready',
    bookTitle: 'বইয়ের নাম',
    bookTitlePlaceholder: 'যেমন: চোখের বালি',
    author: 'লেখক',
    authorPlaceholder: 'যেমন: রবীন্দ্রনাথ ঠাকুর',
    category: 'ক্যাটাগরি নির্বাচন',
    categoryPlaceholder: 'বিভাগ বাছাই করুন',
    description: 'বিবরণ (ঐচ্ছিক)',
    descriptionPlaceholder: 'বইয়ের বিষয়বস্তু...',
    rightsConfirmation: 'আমি নিশ্চিত করছি যে এই বইটি আপলোড করার আইনি অধিকার আমার রয়েছে।',
    rightsWarning: 'কপিরাইট লঙ্ঘনকারী ফাইল আপলোড নিষিদ্ধ।',
    uploadBtn: 'বই আপলোড করুন',
    uploading: 'আপলোড চলছে...',
    speed: 'গতি:',
    progress: 'অগ্রগতি:',
    cancel: 'বাতিল',
    retry: 'পুনরায় চেষ্টা',
    successTitle: 'বই জমা হয়েছে',
    successPendingDesc: 'বইটি জমা হয়েছে। অনুমোদনের পর সাইটে দেখা যাবে।',
    uploadAnother: 'আরেকটি বই আপলোড',
    viewInLibrary: 'লাইব্রেরি',
    duplicateError: 'এই বইটি ইতোমধ্যে লাইব্রেরিতে বিদ্যমান।',
    viewExisting: 'বিদ্যমান বই দেখুন',
    invalidPdf: 'নির্বাচিত ফাইলটি বৈধ পিডিএফ নয়।',
    sizeExceeded: (maxMb: number) => `ফাইলের আকার সর্বোচ্চ ${maxMb} মেগাবাইট হতে পারে।`,
  },
  library: {
    title: 'আমার লাইব্রেরি',
    continueReading: 'চলমান বই',
    bookmarks: 'বুকমার্কসমূহ',
    history: 'পঠন ইতিহাস',
    collections: 'আমার সংগ্রহ',
    noBookmarks: 'এখনো কোনো বই সংরক্ষণ করা হয়নি।',
    noBookmarksDesc: '',
    noHistory: 'পঠনের কোনো ইতিহাস নেই',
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
    readingStats: 'পঠন পরিসংখ্যান',
    booksRead: 'পঠিত বই',
    totalBookmarks: 'বুকমার্ক',
    contributions: 'অবদান (আপলোড)',
    preferences: 'পছন্দসমূহ',
    themeMode: 'থিম মোড',
    darkTheme: 'ডার্ক মোড',
    lightTheme: 'লাইট মোড',
    systemTheme: 'সিস্টেম অনুসরণ',
    bengaliDigits: 'বাংলা সংখ্যা ব্যবহার (১, ২, ৩...)',
    bengaliDigitsDesc: 'পৃষ্ঠা নম্বর ও পরিসংখ্যানে বাংলা সংখ্যা প্রদর্শন করবে',
    workerStatus: 'ক্লাউডফ্লেয়ার ওয়ার্কার সংযোগ',
    workerConnected: 'সক্রিয় ও প্রস্তুত',
    workerChecking: 'যাচাই করা হচ্ছে...',
    workerError: 'সংযোগ স্থাপন করা যাচ্ছে না',
    logout: 'লগআউট',
    login: 'লগইন / সাইনআপ',
    roleLabel: 'ব্যবহারকারী ভূমিকা:',
    adminBadge: 'প্রশাসক (Admin)',
    moderatorBadge: 'মডারেটর (Moderator)',
    userBadge: 'সাধারণ পাঠক (Reader)',
  },
  admin: {
    title: 'মডারেশন ও অ্যাডমিন প্যানেল',
    subtitle: 'নতুন আপলোড যাচাই, পর্যালোচনা ও নীতি রক্ষা',
    pendingQueue: 'অপেক্ষমাণ বইসমূহ',
    reportsQueue: 'ব্যবহারকারী রিপোর্ট',
    statistics: 'লাইব্রেরি পরিসংখ্যান',
    totalBooks: 'মোট বই',
    approvedBooks: 'অনুমোদিত',
    pendingBooks: 'পর্যালোচনাধীন',
    totalUsers: 'নিবন্ধিত পাঠক',
    totalDownloads: 'মোট ডাউনলোড',
    approve: 'অনুমোদন দিন',
    reject: 'প্রত্যাখ্যান করুন',
    rejectReasonPrompt: 'প্রত্যাখ্যানের সুস্পষ্ট কারণ লিখুন:',
    rejectReasonPlaceholder: 'যেমন: কপিরাইট অভিযোগ, ত্রুটিপূর্ণ পিডিএফ পাতা ইত্যাদি',
    confirmApprove: 'আপনি কি এই বইটি সার্বজনীন করার জন্য অনুমোদন দিচ্ছেন?',
    confirmReject: 'বইটি প্রত্যাখ্যান নিশ্চিত করুন',
    noPending: 'পর্যালোচনা করার মতো কোনো অপেক্ষমাণ বই নেই!',
    noReports: 'কোনো অমীমাংসিত অভিযোগ বা রিপোর্ট নেই।',
    reportTarget: 'অভিযোগের লক্ষ্যবস্তু:',
    reportReason: 'কারণ:',
    reportDetails: 'বিস্তারিত:',
    dismiss: 'খারিজ করুন',
    resolve: 'মীমাংসা সম্পন্ন',
    actionSuccess: 'কার্যক্রম সফলভাবে সম্পন্ন হয়েছে।',
  },
  demand: {
    title: 'বইয়ের চাহিদা',
    subtitle: 'যে বই দরকার তার জন্য ভোট দিন। বেশি ভোট পাওয়া বই আগে যোগ করা হয়।',
    newRequestBtn: 'নতুন বই চান',
    voteBtn: 'ভোট দিন',
    unvoteBtn: 'ভোট তুলে নিন',
    topBadge: 'সবার উপরে',
    fulfilledBadge: 'বই যোগ হয়েছে',
    activeDemands: 'চলমান চাহিদা',
    fulfilledDemands: 'বই যোগ হয়েছে',
    allCategories: 'সকল বিভাগ',
    sortByVotes: 'সর্বাধিক ভোট',
    sortByNew: 'নতুনতম',
    emptyTitle: 'কোনো চলমান চাহিদা নেই',
    emptyDesc: 'যে বই দরকার তার জন্য অনুরোধ করতে পারেন।',
    requestSuccess: 'বইয়ের চাহিদা সফলভাবে জমা হয়েছে।',
    duplicateError: 'এই বইটি ইতোমধ্যে তালিকায় অনুরোধ করা হয়েছে। অনুগ্রহ করে ভোট দিন।',
    limitExceeded: 'দৈনিক সর্বোচ্চ ৩টি বা সক্রিয় ১০টি অনুরোধের সীমা পূর্ণ হয়েছে।',
    bookTitle: 'বইয়ের নাম',
    author: 'লেখক',
    categoryOptional: 'বিভাগ (ঐচ্ছিক)',
    extraNoteOptional: 'অতিরিক্ত তথ্য বা সংস্করণ (ঐচ্ছিক)',
    submitRequest: 'অনুরোধ জমা দিন',
  },
  auth: {
    signInTitle: 'স্বাগতম',
    signInSubtitle: 'আপনার সংরক্ষিত বই ও কার্যক্রমে প্রবেশ করতে লগইন করুন',
    signUpTitle: 'নতুন পাঠক নিবন্ধন',
    signUpSubtitle: 'বিনামূল্যে পাঠক অ্যাকাউন্ট তৈরি করুন',
    email: 'ইমেইল ঠিকানা',
    emailPlaceholder: 'reader@example.com',
    password: 'পাসওয়ার্ড',
    passwordPlaceholder: 'কমপক্ষে ৬ অক্ষর',
    displayName: 'আপনার নাম',
    displayNamePlaceholder: 'যেমন: মাহবুব রহমান',
    username: 'ইউজারনেম',
    usernamePlaceholder: 'যেমন: reader_01',
    signInBtn: 'লগইন করুন',
    signUpBtn: 'নিবন্ধন করুন',
    noAccount: 'অ্যাকাউন্ট নেই?',
    haveAccount: 'ইতোমধ্যে অ্যাকাউন্ট আছে?',
    switchToSignUp: 'নতুন একাউন্ট খুলুন',
    switchToSignIn: 'লগইন করুন',
    passwordMinLength: 'পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে।',
    emailPasswordRequired: 'ইমেইল ও পাসওয়ার্ড প্রদান আবশ্যক।',
    nameUsernameRequired: 'আপনার নাম ও ইউজারনেম আবশ্যক।',
    signInSuccess: 'লগইন সফলভাবে সম্পন্ন হয়েছে।',
    signUpSuccess: 'নিবন্ধন সফলভাবে সম্পন্ন হয়েছে! ই-বুকবিডিতে স্বাগতম।',
  },
  states: {
    loading: 'লোড হচ্ছে...',
    retry: 'পুনরায় চেষ্টা করুন',
    emptyTitle: 'কোনো তথ্য পাওয়া যায়নি',
    errorTitle: 'একটি সমস্যা হয়েছে',
    offlineNotice: 'আপনি অফলাইনে আছেন বা ইন্টারনেট সংযোগ ধীর। ক্যাশ করা ডেটা দেখানো হচ্ছে।',
    save: 'সংরক্ষণ করুন',
    cancel: 'বাতিল',
    confirm: 'নিশ্চিত করুন',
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
