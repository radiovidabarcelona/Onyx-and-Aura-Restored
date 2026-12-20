import { SupportedLanguage } from './translations';

export interface EditorialLabels {
  navCatalog: string;
  navMap: string;
  navArtists: string;
  navAr: string;
  navChat: string;
  navMore: string;
  bookCta: string;
  heroEyebrow: string;
  heroTitle: string;
  heroSubtitle: string;
  heroPrimaryCta: string;
  heroSecondaryCta: string;
  heroCaptionArtist: string;
  heroCaptionService: string;
  catalogTitle: string;
  catalogSubtitle: string;
  catalogAll: string;
  catalogEmpty: string;
  catalogMinSuffix: string;
  catalogFrom: string;
  catalogBook: string;
  catalogInspect: string;
  catalogFlag: string;
  catalogFlagToast: string;
  artistsTitle: string;
  artistsSubtitle: string;
  artistsReviews: string;
  artistsBook: string;
  artistsChat: string;
  partnerEyebrow: string;
  partnerManage: string;
  partnerCopy: string;
  partnerCopied: string;
  moreTitle: string;
  moreSubtitle: string;
  moreSectionAccount: string;
  moreSectionStudio: string;
  moreBookings: string;
  moreBookingsDesc: string;
  morePasskey: string;
  morePasskeySignedIn: string;
  morePasskeySignedOut: string;
  moreTheme: string;
  moreThemeLight: string;
  moreThemeDark: string;
  moreThemeClassic: string;
  moreThemeVibrant: string;
  themePickerAria: string;
  moreLanguage: string;
  moreNotifications: string;
  moreNotificationsHint: string;
  moreNotificationsBtn: string;
  moreNotificationsGranted: string;
  moreNotificationsDenied: string;
  moreChat: string;
  moreChatDesc: string;
  moreInstagram: string;
  moreInstagramDesc: string;
  moreVault: string;
  moreVaultDesc: string;
  moreLedger: string;
  moreLedgerDesc: string;
  moreAds: string;
  moreAdsDesc: string;
  moreAnalytics: string;
  moreAnalyticsDesc: string;
  moreModeration: string;
  moreModerationDesc: string;
  moreAndroid: string;
  moreAndroidDesc: string;
  moreRole: string;
  moreRoleHint: string;
  moreRoleClient: string;
  moreRoleMaster: string;
  moreBack: string;
  footerBookings: string;
  footerPrivacy: string;
  footerStudio: string;
  footerPermissions: string;
  loadingText: string;
  storageMemoryOnly: string;
  storageDegraded: string;
  storageRecovered: string;
  storageQuarantineBtn: string;
  storageWarningTitle: string;
}

const RU_LABELS: EditorialLabels = {
  navCatalog: 'Каталог',
  navMap: 'Карта',
  navArtists: 'Мастера',
  navAr: 'AR-примерка',
  navChat: 'Чат',
  navMore: 'Ещё',
  bookCta: 'Записаться',
  heroEyebrow: 'Маникюрный гид',
  heroTitle: 'Авторский маникюр рядом с вами',
  heroSubtitle:
    'Выбирайте работу по фото, смотрите студии в пяти минутах пешком от ваших маршрутов и записывайтесь онлайн.',
  heroPrimaryCta: 'Записаться',
  heroSecondaryCta: 'Смотреть каталог',
  heroCaptionArtist: 'Elena Vance · SoHo',
  heroCaptionService: 'Скульптурный 3D-хром · 120 мин',
  catalogTitle: 'Каталог работ',
  catalogSubtitle: 'Реальные портфолио мастеров с указанием времени и стоимости процедуры.',
  catalogAll: 'Все стили',
  catalogEmpty: 'В этой категории пока нет работ. Попробуйте выбрать другой стиль.',
  catalogMinSuffix: 'мин',
  catalogFrom: 'от',
  catalogBook: 'Записаться',
  catalogInspect: 'Открыть работу',
  catalogFlag: 'Пожаловаться в жюри',
  catalogFlagToast: 'Работа отправлена на проверку в жюри сообщества.',
  artistsTitle: 'Мастера',
  artistsSubtitle: 'Независимые студии и мастера с рейтингом по подтверждённым визитам.',
  artistsReviews: 'отз.',
  artistsBook: 'Записаться',
  artistsChat: 'Написать',
  partnerEyebrow: 'Партнёрское предложение',
  partnerManage: 'Управление рекламой',
  partnerCopy: 'Копировать',
  partnerCopied: 'Скопировано',
  moreTitle: 'Профиль и ещё',
  moreSubtitle: 'Настройки аккаунта, записи и дополнительные инструменты студии.',
  moreSectionAccount: 'Личное и настройки',
  moreSectionStudio: 'Студия и инструменты',
  moreBookings: 'Мои записи и календарь',
  moreBookingsDesc: 'Предстоящие визиты и экспорт в Google / Apple Calendar',
  morePasskey: 'Аккаунт и Passkey',
  morePasskeySignedIn: 'Вход выполнен',
  morePasskeySignedOut: 'Войти или создать ключ доступа',
  moreTheme: 'Тема оформления',
  moreThemeLight: 'Светлая',
  moreThemeDark: 'Тёмная',
  moreThemeClassic: 'Базовые',
  moreThemeVibrant: 'Яркие стили',
  themePickerAria: 'Выбрать тему оформления',
  moreLanguage: 'Язык интерфейса',
  moreNotifications: 'Уведомления о записях',
  moreNotificationsHint: 'Напоминания браузера перед визитом',
  moreNotificationsBtn: 'Разрешить',
  moreNotificationsGranted: 'Включены',
  moreNotificationsDenied: 'Отключены в браузере',
  moreChat: 'Чат с мастером',
  moreChatDesc: 'Переписка, фото-референсы и сметы',
  moreInstagram: 'Загрузка работ и Instagram',
  moreInstagramDesc: 'Публикация в каталог и OAuth-импорт постов',
  moreVault: 'Сейф и синхронизация',
  moreVaultDesc: 'Резервные копии AES-GCM и статус WebSocket',
  moreLedger: 'Отзывы и журнал аудита',
  moreLedgerDesc: 'Оценки по визитам и контрольная цепь SHA-256',
  moreAds: 'Рекламные кампании',
  moreAdsDesc: 'Партнёрские объявления и статистика показов',
  moreAnalytics: 'Аналитика студии',
  moreAnalyticsDesc: 'Сводка записей, напоминаний и депозитов',
  moreModeration: 'Жюри сообщества',
  moreModerationDesc: 'Кворумная проверка спорных работ',
  moreAndroid: 'Android-инструменты',
  moreAndroidDesc: 'Установка PWA, разрешения камеры и APK',
  moreRole: 'Режим интерфейса',
  moreRoleHint: 'Предпросмотр интерфейса клиента или мастера',
  moreRoleClient: 'Клиент',
  moreRoleMaster: 'Мастер',
  moreBack: 'Назад в меню «Ещё»',
  footerBookings: 'Записи',
  footerPrivacy: 'Passkey',
  footerStudio: 'Ещё',
  footerPermissions: 'PWA / Android',
  loadingText: 'Загружаем данные Nailix…',
  storageMemoryOnly: 'Хранилище работает в режиме памяти (без записи на диск)',
  storageDegraded: 'Локальное хранилище работает в ограниченном режиме',
  storageRecovered: 'Данные восстановлены после проверки схемы',
  storageQuarantineBtn: 'Скачать архив карантина (.json)',
  storageWarningTitle: 'Предупреждение локального хранилища',
};

const EN_LABELS: EditorialLabels = {
  navCatalog: 'Catalog',
  navMap: 'Map',
  navArtists: 'Artists',
  navAr: 'AR Try-On',
  navChat: 'Chat',
  navMore: 'More',
  bookCta: 'Book Now',
  heroEyebrow: 'Manicure Guide',
  heroTitle: 'Editorial nail artistry, steps away',
  heroSubtitle:
    'Browse real portfolios, find studios within a five-minute walk of your routine, and book your visit online.',
  heroPrimaryCta: 'Book a Visit',
  heroSecondaryCta: 'Explore Catalog',
  heroCaptionArtist: 'Elena Vance · SoHo',
  heroCaptionService: 'Sculptural 3D Chrome · 120 min',
  catalogTitle: 'Lookbook',
  catalogSubtitle: 'Curated nail sets with transparent duration and pricing.',
  catalogAll: 'All styles',
  catalogEmpty: 'No looks in this style yet. Try selecting another category.',
  catalogMinSuffix: 'min',
  catalogFrom: 'from',
  catalogBook: 'Book',
  catalogInspect: 'Inspect look',
  catalogFlag: 'Report to community jury',
  catalogFlagToast: 'Look forwarded to the community jury for review.',
  artistsTitle: 'Artists',
  artistsSubtitle: 'Independent nail studios with ratings tied to completed visits.',
  artistsReviews: 'reviews',
  artistsBook: 'Book',
  artistsChat: 'Message',
  partnerEyebrow: 'Partner offer',
  partnerManage: 'Manage ads',
  partnerCopy: 'Copy',
  partnerCopied: 'Copied',
  moreTitle: 'Profile & More',
  moreSubtitle: 'Account preferences, bookings, and additional studio tools.',
  moreSectionAccount: 'Personal & Preferences',
  moreSectionStudio: 'Studio & Tools',
  moreBookings: 'My Bookings & Calendar',
  moreBookingsDesc: 'Upcoming appointments and Google / Apple Calendar export',
  morePasskey: 'Account & Passkey',
  morePasskeySignedIn: 'Signed in',
  morePasskeySignedOut: 'Sign in or create a passkey',
  moreTheme: 'Appearance',
  moreThemeLight: 'Light',
  moreThemeDark: 'Dark',
  moreThemeClassic: 'Classic',
  moreThemeVibrant: 'Vibrant styles',
  themePickerAria: 'Choose appearance theme',
  moreLanguage: 'Language',
  moreNotifications: 'Booking notifications',
  moreNotificationsHint: 'Browser reminders before your appointment',
  moreNotificationsBtn: 'Enable',
  moreNotificationsGranted: 'Enabled',
  moreNotificationsDenied: 'Blocked in browser',
  moreChat: 'Studio chat',
  moreChatDesc: 'Messages, reference photos, and quotes',
  moreInstagram: 'Studio upload & Instagram',
  moreInstagramDesc: 'Publish new looks and OAuth media import',
  moreVault: 'Backup vault & sync',
  moreVaultDesc: 'AES-GCM archive export and WebSocket status',
  moreLedger: 'Reviews & audit log',
  moreLedgerDesc: 'Visit reviews and SHA-256 verification chain',
  moreAds: 'Ad campaigns',
  moreAdsDesc: 'Partner offers and live view/click metrics',
  moreAnalytics: 'Studio analytics',
  moreAnalyticsDesc: 'Overview of bookings, reminders, and deposits',
  moreModeration: 'Community jury',
  moreModerationDesc: 'Quorum review for flagged portfolio items',
  moreAndroid: 'Android tools',
  moreAndroidDesc: 'PWA install, camera permissions, and APK info',
  moreRole: 'Interface mode',
  moreRoleHint: 'Preview client or artist workspace',
  moreRoleClient: 'Client',
  moreRoleMaster: 'Artist',
  moreBack: 'Back to More',
  footerBookings: 'Bookings',
  footerPrivacy: 'Passkey',
  footerStudio: 'More',
  footerPermissions: 'PWA / Android',
  loadingText: 'Loading Nailix…',
  storageMemoryOnly: 'Storage is running in memory-only mode (not saved to disk)',
  storageDegraded: 'Local storage is operating in degraded mode',
  storageRecovered: 'Local data recovered after schema check',
  storageQuarantineBtn: 'Download quarantine archive (.json)',
  storageWarningTitle: 'Local storage warning',
};

export function getEditorialLabels(lang: SupportedLanguage): EditorialLabels {
  return lang === 'ru' ? RU_LABELS : EN_LABELS;
}
