# 💞 Couple Distance Widgets — Парные виджеты для отношений на расстоянии

Кроссплатформенный проект для пар на расстоянии, связывающий **iPhone** (нативный виджет на главном экране через бесплатное приложение **Scriptable**) и **Android-смартфон** (устанавливаемое **PWA-приложение** с режимом виджета и быстрыми ярлыками рабочего стола) на полностью бесплатном бессерверном стеке **Cloudflare Pages + Pages Functions + Workers KV**.

---

## ✨ Возможности

- **Бесплатный стек в одном проекте:** статика PWA, серверное API (`Pages Functions`) и хранилище данных/фотографий (`Workers KV`) работают на одном домене `*.pages.dev` без внешних БД и сторонних ключей.
- **Два профиля пары (`partner1` и `partner2`, например: Фарзин и Анохид):** вход по общему секретному коду из переменной окружения `PAIR_CODE` без регистрации по почте. Имена и даты настраиваются прямо из интерфейса PWA.
- **Статус и настроение:** эмодзи + текст до 40 символов + быстрые пресеты + время последнего обновления.
- **Фото дня в Workers KV:** автосжатие фото на клиенте до `800px` по длинной стороне (JPEG с учётом EXIF-ориентации) и бинарное хранение в ключах `photo_partner1` и `photo_partner2` — виджет в Scriptable на iOS загружает картинку напрямую по `/api/photo/[user]` и не падает по лимиту памяти.
- **Геолокация и расстояние:** обновление координат в один тап через `Geolocation API` и точный расчёт километров/метров между партнёрами по **формуле гаверсинусов (Haversine formula)**.
- **Двойные часы и локальная погода:** местное время обоих партнёров с учётом их часовых поясов, разница во времени и актуальная погода/температура через бесплатный **Open-Meteo API** (без API-ключей).
- **Счётчики дат:**
  - **❤️ Вместе** — полных дней с даты начала отношений.
  - **✈️ До встречи** — живой обратный отсчёт дней, часов, минут и секунд до следующей встречи.
- **Генератор скрипта для iPhone внутри PWA:** шторка **«Настройка iOS Scriptable»** (иконка 📱 в шапке) в один клик копирует готовый код `couple-widget.js` с уже подставленными `API_BASE_URL`, `PAIR_CODE` и выбранным профилем.
- **Офлайн-режим:** Service Worker + `localStorage` в PWA и кэш `FileManager.local()` в iOS Scriptable.
- **Встроенный демо-режим:** позволяет протестировать весь интерфейс без сервера (кнопка **«👀 Открыть демо-режим»** на экране входа).

---

## 🎨 Дизайн и палитра

Единая тёмно-бордовая тема в PWA и iOS-виджете:

| Роль | Цвет |
| :--- | :--- |
| Основной фон | `#14090C` — `#1F0D12` |
| Карточки | `#2A1118` |
| Тонкая обводка | `#4A1D29` |
| Основной текст | `#FDF2F4` |
| Вторичный текст | `#C99DA7` |
| Акцент | `#E11D48` |

---

## 📁 Структура проекта

```text
.
├── functions/
│   └── api/
│       ├── _shared.js             # Проверка PAIR_CODE (SHA-256), CORS и чтение/запись COUPLE_KV
│       ├── state.js               # GET /api/state — JSON состояния пары и профилей из ключа "state"
│       ├── update.js              # POST /api/update — статус, гео, настройки и бинарные фото в KV
│       └── photo/
│           └── [user].js          # GET /api/photo/[user] — отдача JPEG (image/jpeg) из KV
├── ios/
│   └── couple-widget.js           # Виджет для iOS Scriptable (размеры Medium, Large и Small)
├── web/                           # Статика PWA (pages_build_output_dir = "./web")
│   ├── index.html                 # Точка входа PWA
│   ├── styles.css                 # Стили тёмно-бордовой темы
│   ├── manifest.json              # Web App Manifest + ярлыки главного экрана (PWA Shortcuts)
│   ├── sw.js                      # Service Worker для установки на Android и работы офлайн
│   ├── _headers                   # HTTP-заголовки для Cloudflare Pages
│   ├── couple-widget.js           # Копия шаблона iOS-скрипта для встроенного генератора в PWA
│   ├── icons/                     # Иконки PWA (192, 512, maskable, apple-touch-icon, favicon.svg)
│   └── js/
│       ├── app.js                 # Главный модуль интерфейса, вход, дашборд, виджет и шторки
│       ├── api.js                 # Клиент /api/state, /api/update, /api/photo/* и демо-режим
│       ├── geo.js                 # Geolocation API и формула гаверсинусов
│       ├── weather.js             # Погода через Open-Meteo API с кэшированием
│       ├── image.js               # Сжатие фото на клиенте до ≤ 800px (Canvas + EXIF)
│       ├── time.js                # Часовые пояса, двойные часы и счётчики дат
│       ├── scriptable.js          # Подстановка URL и кода пары в шаблон couple-widget.js
│       └── ui.js                  # Модальные шторки, тосты и буфер обмена
├── tools/
│   ├── dev_server.py              # Локальный Python-сервер с эмуляцией Pages Functions + Workers KV
│   ├── make_icons.py              # Генератор иконок PWA (Python stdlib)
│   └── scriptable-preview.html    # Браузерный эмулятор Scriptable для предпросмотра iOS-виджета
├── wrangler.toml                  # Конфигурация Cloudflare Pages и привязки COUPLE_KV
└── .dev.vars.example              # Пример локального PAIR_CODE для wrangler pages dev
```

---

## 🔌 Серверное API и ключи Workers KV

Все эндпоинты используют KV binding `COUPLE_KV` и проверяют секретный код из переменной окружения `PAIR_CODE` (через заголовок `X-Pair-Code: <код>`, `Authorization: Bearer <код>` или query-параметр `?code=<код>`):

| Метод и путь | Описание | Ключи в `COUPLE_KV` |
| :--- | :--- | :--- |
| `GET /api/state` | Возвращает JSON с настройками пары (`couple`), профилями `partner1` / `partner2` и `server_time`. Если KV пуст, отдаёт дефолтное состояние. | Читает `state` |
| `POST /api/update` | Принимает `application/json` (статус, координаты `lat`/`lon`/`tz`, настройки имён и дат) или `multipart/form-data` с полем `photo` (`user = partner1 \| partner2`). | Обновляет `state`, `photo_partner1`, `photo_partner2` (бинарный `ArrayBuffer`) |
| `GET /api/photo/[user]` | Возвращает бинарное фото партнёра (`partner1` или `partner2`) с заголовком `Content-Type: image/jpeg` для прямой загрузки в PWA и `req.loadImage()` в Scriptable. | Читает `photo_partner1` или `photo_partner2` |

---

## 🚀 Деплой на Cloudflare Pages за 3 минуты

### 1. Создайте хранилище Workers KV
1. Зайдите в [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Storage & Databases** → **KV**.
2. Нажмите **Create instance**, назовите его `COUPLE_KV` и нажмите **Add**.
3. Скопируйте **Namespace ID** (32-символьная hex-строка) и вставьте его в поля `id` и `preview_id` файла [`wrangler.toml`](./wrangler.toml), закоммитив изменение в ваш репозиторий:
   ```toml
   [[kv_namespaces]]
   binding = "COUPLE_KV"
   id = "ваш_32_символьный_namespace_id"
   preview_id = "ваш_32_символьный_namespace_id"
   ```
   *(Либо закомментируйте блок `[[kv_namespaces]]` в `wrangler.toml` и привяжите `COUPLE_KV` через веб-интерфейс проекта Pages: **Settings → Bindings → Add → KV namespace → Variable name: `COUPLE_KV`**).*

### 2. Подключите GitHub-репозиторий к Cloudflare Pages
1. В Cloudflare Dashboard откройте **Workers & Pages** → **Create** → вкладка **Pages** → **Connect to Git** и выберите этот репозиторий.
2. Укажите параметры сборки:
   - **Framework preset:** `None`
   - **Build command:** *(оставьте пустым — сборка не требуется)*
   - **Build output directory:** `web`
3. Раскройте **Environment variables** и добавьте переменную:
   - `PAIR_CODE` = ваш общий секретный код пары (например, `ROSE-7Q4K-2027`, регистр при вводе не важен).
4. Нажмите **Save and Deploy**. Через ~15 секунд проект будет доступен по HTTPS-ссылке `https://<project>.pages.dev`.
5. Откройте сайт, войдите по вашему `PAIR_CODE`, нажмите ⚙️ **Настройки** в правом верхнем углу и задайте ваши имена, дату начала отношений и дату следующей встречи.

### Альтернатива: локальный запуск и деплой через Wrangler CLI

- **С Node.js (Wrangler):**
  ```bash
  cp .dev.vars.example .dev.vars   # укажите PAIR_CODE внутри .dev.vars
  npx wrangler pages dev           # локальный запуск статики + Pages Functions + локального KV
  ```
- **Без Node.js (через Python 3):**
  ```bash
  python tools/dev_server.py       # локальная эмуляция /api/state, /api/update и /api/photo/* на http://127.0.0.1:8788
  ```
  Предпросмотр всех размеров iOS-виджета в браузере: `http://127.0.0.1:8788/tools/scriptable-preview.html`.

---

## 🤖 Установка PWA на Android и вынос виджета/ярлыка

1. Откройте ваш `https://<project>.pages.dev` в **Google Chrome** на Android.
2. Введите секретный код `PAIR_CODE` и выберите свой профиль.
3. Нажмите **«Установить»** на баннере вверху экрана (или меню Chrome `⋮` → **«Установить приложение»**).
4. **Как вынести виджет/быстрый ярлык на главный экран Android:**
   - Зажмите иконку установленного приложения **Couple** — появятся 4 ярлыка (`Виджет партнёра`, `Обновить статус`, `Фото дня`, `Обновить геолокацию`).
   - Перетащите ярлык **«Виджет партнёра»** на рабочий стол Android для мгновенного открытия компактной карточки партнёра.

---

## 🍎 Установка виджета Scriptable на iPhone (iOS)

1. Установите бесплатное приложение [**Scriptable**](https://apps.apple.com/app/scriptable/id1405459188) из App Store.
2. Откройте ваше PWA на домене Cloudflare Pages, войдите по `PAIR_CODE` и нажмите иконку **📱 (телефон)** в правом верхнем углу.
3. Выберите, **чей это iPhone** (виджет автоматически покажет **второго партнёра**), и нажмите **«📋 Скопировать код»** — в шаблон [`ios/couple-widget.js`](./ios/couple-widget.js) уже будут подставлены ваш `API_BASE_URL`, `PAIR_CODE` и роль `ME`.
4. Откройте **Scriptable** → нажмите **«＋»** → вставьте код → переименуйте скрипт в `Couple Widget` → **Done**.
5. На главном экране iPhone зажмите пустое место → **«＋»** → **Scriptable** → выберите размер **Medium** или **Large** → **Добавить виджет**.
6. Зажмите добавленный виджет → **«Изменить виджет»** → **Script:** `Couple Widget` *(при желании в поле **Parameter** можно передать `partner1` или `partner2`)*.
