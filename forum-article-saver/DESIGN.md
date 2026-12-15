---
version: alpha
name: Dowloaders — Soft Precision Adaptive
description: Desktop-first, restrained, fast, context-aware browser extension UI.
colors:
  light:
    background: '#F8F8F7'
    surface: '#FFFFFF'
    muted-surface: '#ECEDEA'
    divider: '#DEDFDC'
    control-border: '#858B85'
    selected: '#FFFFFF'
    text: '#242725'
    muted-text: '#636962'
    primary: '#34483E'
    on-primary: '#F6F8F6'
    primary-hover: '#40564A'
    focus: '#567B65'
    success: '#35744F'
    warning: '#805D26'
    error: '#A43C40'
  dark:
    background: '#292B2D'
    surface: '#303234'
    muted-surface: '#343739'
    divider: '#414548'
    control-border: '#81888A'
    selected: '#494D50'
    text: '#E5E8E5'
    muted-text: '#ACB2AE'
    primary: '#414A45'
    on-primary: '#E5E8E5'
    primary-hover: '#505C54'
    focus: '#9BAFA2'
    primary-border: '#77837C'
    success: '#9BC5A8'
    warning: '#D5B681'
    error: '#E1A1A4'
  graphite:
    light-primary: '#414344'
    dark-primary: '#484C4F'
  slate:
    light-primary: '#405B76'
    dark-primary: '#414C59'
  lavender:
    light-primary: '#605481'
    dark-primary: '#4C4758'
  sand:
    light-primary: '#755F4D'
    dark-primary: '#514B43'
typography:
  body:
    fontFamily: system-ui
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: system-ui
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.4
  title:
    fontFamily: system-ui
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.35
  page-title:
    fontFamily: system-ui
    fontSize: 22px
    fontWeight: 600
    lineHeight: 1.3
rounded:
  sm: 4px
  md: 6px
  lg: 8px
  shell: 10px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  popup: 360px
  sidebar: 184px
motion:
  interaction:
    duration: 120ms
    timingFunction: ease-out
components:
  button-primary:
    backgroundColor: '{colors.light.primary}'
    textColor: '{colors.light.on-primary}'
    rounded: '{rounded.md}'
    height: 38px
    typography: '{typography.body}'
  button-primary-dark:
    backgroundColor: '{colors.dark.primary}'
    textColor: '{colors.dark.on-primary}'
    rounded: '{rounded.md}'
    height: 38px
    typography: '{typography.body}'
  field:
    rounded: '{rounded.md}'
    height: 34px
  navigation-row:
    rounded: '{rounded.sm}'
    height: 34px
---

# Dowloaders · интерфейс 4.0

В основе три представления одной записи. Пользователь открывает расширение на странице, выбирает действие и видит его результат. Переход на другую вкладку интерфейса сам по себе не запускает сбор и не удаляет данные.

| Представление | Где | Главное действие |
| --- | --- | --- |
| Essential | Статья, обсуждение, диалог | Заголовок и источник, формат, сохранение. Копирование и инструменты ИИ рядом. Дополнительные поля зависят от страницы |
| Compact Pro | Магазин | Экспорт, коллекции, задачи. Переключение вкладок сохраняет панель записи смонтированной. Полный сбор и снимок выдачи имеют разную полноту |
| Sidebar | Страница расширения | Обзор, поиск интеграций, коллекции, задачи, цены, ИИ и промпты, история, файлы, оформление, настройки, диагностика |

На широком экране навигация расположена слева. До 900 px она переходит над содержимым. Прямые ссылки с якорями и старые адреса разделов сохраняются. Ширину desktop popup задаёт body (380 CSS px) до загрузки Preact. Прокручивается общий столбец. Панели сохраняют размеры при длинных заголовках и росте очереди. Активные действия остаются доступны с клавиатуры.

## Цвет и форма

Шалфей, графит, сланец, лаванда и песок задают оттенок. Собственный цвет нормализуется отдельно для каждой темы. Автоматический выбор пробует цвета браузера при наличии доступа к API темы, затем системный AccentColor и выбранную палитру. Явная тема имеет приоритет над prefers-color-scheme. Луна включает тёмный режим, солнце — светлый. Возврат к системному режиму находится в оформлении.

Используем системный шрифт, табличные цифры для цен; актуальная ревизия: радиусы 4/5/8 px. Иконки SVG встроены, без CDN. Sparkles копирует инструкцию, глаз открывает предпросмотр. На ошибке буфера доступно ручное копирование. Видимый фокус обязателен. Состояние передаётся текстом и доступным именем. Целевой контраст обычного текста ≥ 4,5:1, важных границ ≥ 3:1. Подход к ролям цвета — [Radix Colors](https://www.radix-ui.com/colors/docs/palette-composition/understanding-the-scale).

## Приёмка

Проверять русскую и английскую локали, длинный заголовок, пустую и большую историю, пользовательский цвет, изменение системной темы, Tab/Shift+Tab, Enter, Escape, 200% масштаба, прозрачность углов и отсутствие горизонтальной прокрутки. Проверка цветов в Firefox и проверка установленного расширения в Zen — отдельные этапы. Прототип задаёт направление, эталон поведения — работающие элементы управления и тесты. [План](ROADMAP.md) · [Снимки и сценарии](README.md)

Нормативные токены из макета приведены в метаданных. Рабочая ширина popup в Firefox составляет 380 px при ориентире макета в 360 px.

### Общий каркас

`src/ui/AppHeader.tsx` используется в Essential/Compact Pro и рабочей области: один знак, единый переключатель темы, отдельное доступное действие настроек в popup. Рабочая область сохраняет уведомление о сохранении. Для Sidebar используются плоские секции с разделителями, 184 px навигации и компактные строки высотой от 29 px на desktop. Сенсорные цели остаются крупнее. Визуальная приёмка по обеим темам, языкам и реальным браузерам остаётся обязательной.

## Desktop workspace revision

The previous rounded-card appearance is superseded by a compact utility layout: 380px popup, flat surfaces, restrained borders, 5px control radius, 8px outer radius, 13px desktop body text, text-labelled analysis actions and grouped navigation. Keep touch controls at least 44px on mobile. Workspace hash routes mount only the active settings section; the old links remain valid. Keep theme and accent preferences, keyboard focus, readable contrast and actual browser screenshots as release gates. Store packages use a separate download workspace, with a URL input fallback and a user-initiated file link rather than installation navigation. Visual acceptance is based on the built extension, not on design mockups.

### Рабочие списки

`AsyncState` задаёт компактные текстовые loading/empty/error состояния и независимое действие повторной попытки. Задачи и коллекции показывают сводку активных, приостановленных и сохранённых записей; ошибка обновления не маскируется пустым списком. При устаревшем снимке управляющие команды недоступны до успешного обновления. История имеет локальный поиск и фильтр площадки, полный JSON и отдельное подтверждаемое удаление всей истории. Не добавлять декоративные карточки или обязательную передачу данных.

История при чтении использует явный loading/error/ready и не выдаёт ошибку хранилища за пустую историю. Удаление подтверждается, фильтр применяется только к отображению, экспорт сохраняет все записи.

### Мониторинг цен

Фильтры по названию/ID, площадке и состоянию применяются только к отображению. На странице не более 12 товаров с графиками; полный JSON/CSV сохраняет все записи независимо от фильтра. Ошибка чтения отличается от пустого списка, доступна повторная загрузка; до успешного чтения изменение и экспорт устаревших данных отключены. Обновление времени останавливается в скрытом документе и при отсутствии товаров. Проверка реальных браузеров и больших коллекций остаётся обязательной.

### Файлы и загрузки

Самостоятельные инструменты используют общий AppHeader, навигацию и управление темой. Раздел `#downloads` использует общую форму проверки ссылок на шесть магазинов и открывает существующий загрузчик без автоматического сетевого запроса. Подготовленные файлы имеют поиск, фильтр формата, индикацию лимитов, четыре строки на страницу, повтор чтения и подтверждение удаления. Сигнал изменения между вкладками не содержит имени, размера или содержимого файла. Существующие маршруты и явное сохранение пакета сохранены.

### Экспорт быстрых коллекций

Рабочая область показывает экспорт сохранённых быстрых записей независимо от выбранного режима сбора и наличия вкладки магазина. Файл формируется тем же постраничным сериализатором, что и popup; идентификатор и ревизия записи проверяются до и во время чтения. JSON и Markdown готовятся отдельным явным действием, без запросов карточек. На desktop сохраняется ссылка на готовый снимок, на Android используется существующая доставка файла. Полные коллекции и общий контракт экспорта остаются отдельным этапом.

### Полные коллекции

Рабочая область предоставляет единый выбор быстрых и полных записей, включая независимые записи одного магазина и записи только продавцов. Используются исходные экспортные форматы поставщиков: Ozon, AliExpress, Wildberries и общий retail-адаптер. Выбор опирается на идентификатор записи и компактные счётчики заголовка; чтение происходит только после явного действия. Экспорт полной записи использует атомарный снимок хранилища и локальный кэш курса, без запросов карточек. Счётчики ожидающих и ошибочных заданий показывают неполноту снимка. Постраничное чтение всех полных коллекций остаётся этапом IndexedDB/экспорта.
