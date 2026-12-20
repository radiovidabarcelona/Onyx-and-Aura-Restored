# ✦ NAILIX / ONYX-AURA — КАРТА РЕАЛЬНОСТИ (REALITY MAP) ✦

> **Статус**: Канонический документ честности (актуализирован в Этапе 6 — полная реализация модулей)  
> **Версия**: 4.0  
> **Дата обновления**: 11 декабря 2026 г.  
> **Исполнитель**: Женя (Сеньор-разработчик)  
> **Основание**: Закон 1, 7, 8 и 10 Канонического Манифеста AI-разработчика

---

## 📌 Классификация статусов

- 🟢 **`REAL`** — Полноценная работающая подсистема с реальным сервером Express, WebSocket (`/ws`), персистентным хранилищем (`.data/nailix-server.json` + IndexedDB), Web Crypto API (`PBKDF2-SHA256` + `AES-GCM`), компьютерным зрением или стандартными Web API без подмены.
- 🔵 **`LOCAL_ONLY`** — Подлинная клиентская логика в браузере с локальным сохранением (например, личные адреса клиента на карте OpenStreetMap, оффлайн WebAuthn fallback).
- 🟡 **`PROTOTYPE`** — Рабочий технический код с интеграцией внешнего провайдера, ожидающий только ключи окружения или браузерное расширение (Stripe Hosted Checkout SAQ-A при `STRIPE_SECRET_KEY`; Instagram OAuth 2.0 при `INSTAGRAM_CLIENT_ID`; EIP-1193 браузерный кошелёк при наличии `window.ethereum`; внешний SMS webhook при `REMINDER_WEBHOOK_URL`; Android WebView `MainActivity.java`).
- 🔴 **`SIMULATED`** — Строго помеченный бейджем `[SIM]` офлайн/безключевой fallback (например, `[SIM] MockPaymentProvider` без `STRIPE_SECRET_KEY`, `[SIM]` seed-примеры отзывов в оффлайн-режиме и `[SIM]` демо-превью при отсутствии живых OAuth-секретов).

---

## 🔧 1. Технические возможности (Technical Capabilities)

| Подсистема / Возможность | Файлы реализации | Статус | Доказательство и ограничения |
| :--- | :--- | :---: | :--- |
| **WebSocket Real-Time Hub (`/ws`) & Presence** | `server.ts`, `src/server/realtimeHub.ts`, `src/services/realtimeClient.ts` | 🟢 **`REAL`** | Полнодуплексный `WebSocketServer` на `/ws` с проверкой `Origin`, `ping`/`pong` замером RTT, трансляцией присутствия клиентов и широковещательными событиями чата, модерации, портфолио, рекламы, напоминаний и аудита. |
| **PBKDF2-SHA256 + AES-GCM Vault Backup Export/Restore** | `src/services/cryptoVault.ts`, `src/hooks/useCryptoSwarm.ts`, `src/components/CryptoCloudPanel.tsx` | 🟢 **`REAL`** | Выработка ключа `PBKDF2-SHA256` (150 000 итераций, случайная соль 16 байт) + упаковка в `AES-GCM` (случайный IV 12 байт) в `.nailix-vault.json` с проверкой целостности и запретом экспорта секретных полей (`assertNoSecretLikeFields`). |
| **MediaPipe HandLandmarker (21-pt) & YCbCr Contour CV AR** | `src/services/handTrackingAr.ts`, `src/components/AndroidExperienceView.tsx`, `public/mediapipe/` | 🟢 **`REAL`** | Трекинг 21 ключевой точки кисти (`@mediapipe/tasks-vision` WASM + `hand_landmarker.task`) с плавным переключением на анализ контуров кожи в пространстве YCbCr на `CanvasRenderingContext2D`; композитинг видеокадра и tracked-маникюра в PNG. |
| **Server SHA-256 Append-Only Audit Chain & Outbox Reconciliation** | `src/server/serverStore.ts`, `src/server/apiRouter.ts`, `src/components/ReputationLedger.tsx` | 🟢 **`REAL`** | `GET /api/ledger`, `GET /api/ledger/verify`, `POST /api/sync/outbox` поддерживают связанную хэш-цепь SHA-256 с идемпотентным подтверждением клиентской outbox-очереди и live-обновлением по WebSocket (`ledger:entry`). |
| **Server Reminder Background Scheduler & Web Push** | `src/server/realtimeHub.ts`, `src/server/apiRouter.ts`, `src/services/reminderService.ts` | 🟢 **`REAL`** *(Push/WS)* / 🟡 **`PROTOTYPE`** *(SMS Webhook)* | Фоновый планировщик каждые 15 с проверяет `scheduledReminders` в `.data/nailix-server.json`, рассылает `reminder:due` по `/ws` и вызывает браузерный `ServiceWorkerRegistration.showNotification` / `Notification`. Внешний SMS webhook срабатывает при заданном `REMINDER_WEBHOOK_URL`. |
| **Server WebAuthn SPKI Crypto, COSE Binding & `HttpOnly` Sessions** | `server.ts`, `src/server/webAuthnServerVerifier.ts`, `src/server/sessionService.ts` | 🟢 **`REAL`** | Одноразовые 32-байтовые challenge (TTL 120 с), проверка SPKI/COSE, `409` анти-сквоттинг, атомарные хэшированные инвайты мастера в `.data/nailix-server.json`, `HttpOnly` HMAC cookie `nailix_sid`. |
| **Booking-Gated Server Reviews & Ratings** | `src/domain/reviews.ts`, `src/domain/rating.ts`, `src/server/apiRouter.ts` | 🟢 **`REAL`** | `POST /api/reviews` требует Passkey `server_spki_verified` cookie + оплаченный депозит `captured` + совпадение `artistId`, защищён от дублей (`409`) и пересчитывает рейтинг через `computeExactArtistRatingUpdate`. |
| **HTTP Security Headers, HSTS & Strict CSP** | `src/server/securityHeaders.ts`, `src/infrastructure/security/csp.ts` | 🟢 **`REAL`** | Express + Vite `csp.ts` с точным `script-src 'self'` (без `'unsafe-inline'`), `connect-src 'self' ws: wss: https://nominatim.openstreetmap.org`, `frame-ancestors 'self'`, `X-Content-Type-Options: nosniff`. |
| **OpenStreetMap + Leaflet + Nominatim Proximity Radar** | `src/components/ClientLocationMap.tsx`, `src/components/maps/`, `src/services/geoDistance.ts` | 🟢 **`REAL`** / 🔵 **`LOCAL_ONLY`** | Живые тайлы OpenStreetMap через Leaflet, геопоиск адресов через Nominatim API, до 10 личных точек клиента в IndexedDB и ранжирование студий по гаверсинусам и времени пешей прогулки. |
| **Stripe Hosted Checkout Adapter (SAQ-A)** | `src/server/stripeProvider.ts`, `src/components/CheckoutModal.tsx` | 🟡 **`PROTOTYPE`** *(при `STRIPE_SECRET_KEY`)* / 🔴 **`[SIM]`** *(без ключа)* | Серверная котировка `/api/payments/quote`, составной `Idempotency-Key`, реконсиляция возврата через `matchIntentToAppointment`, ноль карточных `<input>` в DOM. |
| **EIP-1193 Browser Wallet Payments (`window.ethereum`)** | `src/services/evmWalletProvider.ts`, `src/server/apiRouter.ts`, `src/components/CheckoutModal.tsx` | 🟡 **`PROTOTYPE`** *(при наличии MetaMask/Rabby)* | Нативная подпись `eth_sendTransaction` на стороне клиента и запись чека транзакции в `POST /api/payments/crypto-intent` без выдуманных хэшей. |
| **Instagram OAuth 2.0 + Studio Portfolio Catalog Uploader** | `src/server/oauthInstagram.ts`, `src/components/InstagramSyncSection.tsx`, `src/hooks/usePortfolioGallery.ts` | 🟢 **`REAL`** *(Studio Uploader)* / 🟡 **`PROTOTYPE`** *(Instagram OAuth)* | Прямая загрузка и сжатие фото из студии в `POST /api/portfolio` + WS `portfolio:added`; живой Instagram OAuth 2.0 flow (`/api/auth/instagram/url`, `/auth/callback`, `/api/auth/instagram/media`) при заданных `INSTAGRAM_CLIENT_ID` и `INSTAGRAM_CLIENT_SECRET`. |

---

## 📱 2. Продуктовые функции (Product Features)

| Фича | Файлы реализации | Статус | Что работает |
| :--- | :--- | :---: | :--- |
| **Чат-консьерж ателье (`Atelier Chat`)** | `src/hooks/useChatConcierge.ts`, `src/components/ChatDrawer.tsx`, `src/server/apiRouter.ts` | 🟢 **`REAL`** | Постоянное хранение сообщений в Express (`GET/POST /api/chats`), живая доставка по `/ws` (`chat:message`), вложение реальных смет для записи. |
| **Жюри круга друзей (`Friend Jury`)** | `src/components/FriendModerationSection.tsx`, `src/server/apiRouter.ts` | 🟢 **`REAL`** | Приглашение арбитров (`POST /api/moderation/jurors`), жалобы на работы (`POST /api/moderation/cases`), голосование по кворуму (`POST /api/moderation/cases/:id/vote`) с защитой `409` от повторного голоса и WS-трансляцией. |
| **Рекламный кабинет и живая аналитика CTR** | `src/hooks/useSponsoredAds.ts`, `src/components/SponsoredAdsBanner.tsx`, `src/components/AdCampaignManagerModal.tsx` | 🟢 **`REAL`** *(Server Ads & Metrics)* | Создание кампаний в USD CPC (`POST /api/ads`), серверный подсчёт показов и кликов (`POST /api/ads/:id/event`), WS-синхронизация `ads:updated`. |
| **Живой сейф и синхронизация (`WS Sync & Vault`)** | `src/services/cryptoVault.ts`, `src/hooks/useCryptoSwarm.ts`, `src/components/CryptoCloudPanel.tsx` | 🟢 **`REAL`** | Отображение живых WebSocket-клиентов, замер RTT, синхронизация outbox с сервером и экспорт/восстановление закрытого архива `.nailix-vault.json`. |
| **AR-примерка ногтей (MediaPipe + Contour CV)** | `src/services/handTrackingAr.ts`, `src/components/AndroidExperienceView.tsx` | 🟢 **`REAL`** | Отслеживание кончиков пальцев в живом видеопотоке с наложением авторских дизайнов и сохранением PNG-снимка. |
| **Портфолио студии и Instagram OAuth Sync** | `src/components/InstagramSyncSection.tsx`, `src/server/oauthInstagram.ts` | 🟢 **`REAL`** / 🟡 **`PROTOTYPE`** | Публикация студийных работ с загрузкой изображений и импорт постов из Instagram при подключённых OAuth-ключах. |
| **Бронирование, Stripe SAQ-A и Web3-кошелёк** | `src/components/BookingModal.tsx`, `src/components/CheckoutModal.tsx` | 🟢 **`REAL`** *(серверный учёт)* / 🟡 **`PROTOTYPE`** *(PSP/Wallet)* | Планирование напоминаний в `/api/reminders`, Stripe Checkout SAQ-A или EIP-1193 транзакция; без ключей и кошелька честно помечен `[SIM]` fallback. |
| **Демо-фичи оффлайн (`[SIM]` Seed Fallbacks)** | `src/simulation/cryptoLedger.ts`, `src/infrastructure/payments/mockPaymentProvider.ts` | 🔴 **`SIMULATED`** | Строго изолированные `[SIM]` seed-блоки и локальный демо-оплатный превью-режим, когда внешние ключи или сервер недоступны. |

---

*Версия 4.0 (Этап 6): все прежние модули из стадии `[SIM]` переведены на полноценный Express + WebSocket + Web Crypto + Computer Vision стек с сохранением явной `[SIM]`-маркировки исключительно для офлайн-демо-заглушек.*
