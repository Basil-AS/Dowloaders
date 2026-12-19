# Производительность 4.0

Базовая ревизия `5f40767`. Замер интерфейса на Chromium 158, 30 открытий для каждого режима в основном сравнении, локальный сервер с production-ресурсами и тестовыми ответами WebExtension. Это нагрузка рендерера popup. Отдельно измеряется установленное расширение.

| Показатель | База | Кандидат 4.0 |
| --- | ---: | ---: |
| Медиана готовности popup без кэша | 86,2 мс | 55,5 мс |
| p95 готовности popup без кэша | 127,4 мс | 99,1 мс |
| p95 готовности повторного открытия | 108,9 мс | 68,9 мс |
| p95 работы рендерера за 500 мс простоя без кэша | 5,76 мс | 9,28 мс |
| p95 использованной JS-кучи без кэша | 3,63 МиБ | 2,58 МиБ |
| Стартовые JS-ресурсы, gzip | 181,3 КиБ | 63,6 КиБ |

Popup загружает рыночную панель по необходимости. Работа с задачами получает обновления по событиям, а активные операции дополнительно проверяются с коротким интервалом. Стартовый JS укладывается в 80 КиБ gzip. В первом сравнении на 20 открытиях холодный p95 составлял 128,9 мс в базе и 151,2 мс в кандидате. В повторном прогоне результаты из таблицы отличаются. Время рендерера в простое выросло. Разброс p95 требует серии замеров при одинаковой нагрузке.

```bash
npm run build
npx playwright-core install chromium
node scripts/benchmark-popup.mjs --check-size
node scripts/benchmark-popup.mjs
```

Отдельная проверка в тестовом popup с окном простоя 3,2 с показывает 4 обращения за сводкой задач в базе и 1 у кандидата, включая начальное чтение. Периодическое обращение осталось только при активной работе. Команда для проверки — `BENCH_RUNS=2 BENCH_IDLE_MS=3200 node scripts/benchmark-popup.mjs`.

## Сопоставимый popup-прогон 3.25.0 и 4.0

На ревизиях `fas-v3.25.0` (`fa76dc4`) и `cc47f4c` выполнен один и тот же production popup benchmark: Chromium `159.0.8154.6`, 30 холодных и 30 повторных открытий на версию, окно простоя 500 мс, локальные production-ресурсы и одинаковые синтетические ответы WebExtension. Это измерение рендерера popup, не установленного расширения на реальном сайте.

| Показатель | 3.25.0 | 4.0 | Изменение |
| --- | ---: | ---: | ---: |
| Готовность, cold median | 43,95 мс | 47,25 мс | +7,5% |
| Готовность, cold p95 | 51,5 мс | 48,7 мс | −5,4% |
| Готовность, warm median | 38,8 мс | 42,0 мс | +8,2% |
| Готовность, warm p95 | 51,1 мс | 49,6 мс | −2,9% |
| JS heap, cold median | 3,52 МиБ | 2,72 МиБ | −22,7% |
| JS heap, cold p95 | 3,63 МиБ | 2,72 МиБ | −25,1% |
| Работа рендерера в idle 500 мс, cold p95 | 0,45 мс | 1,11 мс | +146,7% |
| Работа рендерера в idle 500 мс, warm p95 | 0,39 мс | 1,18 мс | +202,6% |
| Стартовый popup JS, gzip | 181,9 КиБ | 55,2 КиБ | −69,7% |

Итог смешанный: у 4.0 меньше JS heap и существенно меньше стартовый popup JS; cold и warm p95 готовности немного ниже, но медиана готовности выше. На коротком idle-окне renderer task time p95 составил 0,45 мс у 3.25.0 и 1,11 мс у 4.0. Контрольный прогон с окном 3,2 с и двумя повторами показал 4 запроса `fas/work` у 3.25.0 и 0 у 4.0; чтений storage было по 5. Суммарный `TaskDuration` в cold-прогоне составил 6,96 и 7,24 мс соответственно, в warm — 7,56 и 7,30 мс. Это малые выборки для CPU сравнения и не измерение всей системы; они не подтверждают заметного idle CPU выигрыша или регрессии. Моковый popup-прогон не закрывает измерения RAM процесса, сети и скорости парсинга/экспорта на одинаковых коллекциях 100, 1 000 и 10 000 записей.

## Ускорение Ozon

Индексированная запись заменяет перезапись всего списка изменением одной строки и небольшой сводки. Для 10 000 синтетических товаров логический объём данных при обновлении цены сократился с 3 266 986 байт до 329 байт товара и 97 байт сводки плюс метаданные транзакции. Методика, тест и данные для меньших коллекций описаны в [STORAGE.md](STORAGE.md).

После изменения маршрутизации событий Ozon не открывает запись при обновлении сторонней вкладки с известным URL. Дозагрузка подробностей читает сохранённую карточку по ключу SKU. Для оценки сбора целиком нужны замеры одинаковой выдачи до и после в установленном расширении. Сверяем время до первой подтверждённой карточки, карточки в минуту, ожидание очереди и время запроса, чтения и записи, число дублей, память по мере роста коллекции и время экспорта. Ограничения площадки и защитные паузы сохраняются. Открытые проверки ведутся в [#35](https://github.com/Basil-AS/Dowloaders/issues/35).

Сценарий установленного Chromium на синтетической выдаче можно запустить на двух рабочих копиях. Используйте один Chromium, одинаковый размер выборки и отдельные свежие профили. Для базовой ревизии скопируйте только сценарий в её каталог `scripts/`, соберите расширение и выполните ту же команду.

```bash
npm run build
npx playwright-core install chromium
FAS_OZON_SAMPLES=12 node scripts/benchmark-ozon.mjs
```

Строка `FAS_OZON_BENCH` содержит только агрегаты. Проверка сверяет уникальные SKU после экспорта и количество запросов. Задержка тестовой сети фиксирована, а интервалы и ограничения очереди применяет установленное расширение.


## Общие записи и экспорт коллекций

Обновление метаданных использует ранее построенные индексы коллекций. Контрольные инварианты (не замеры задержки):

| Товаров | Посещено строк при изменении только метаданных | Записей товаров |
| ---: | ---: | ---: |
| 100 | 0 | 0 |
| 1 000 | 0 | 0 |
| 10 000 | 0 | 0 |

JSON-файлы Ozon, AliExpress, Wildberries, остальных магазинов и быстрого сбора формируются общим инкрементальным сериализатором. Карточка проверяется один раз, покрытие полей накапливается по мере записи, данные собираются в Blob порциями; длинные синхронные операции уступают поток интерфейса. Полный JSON не обрезается. При копировании в буфер по-прежнему требуется строка целиком. Это не потоковая запись непосредственно на диск: исходный снимок и конечный Blob ещё занимают память.

```bash
FAS_BENCH=1 npx vitest run src/core/collection-perf.test.ts --reporter verbose --silent false
```

CI выводит агрегаты `FAS_COLLECTION_BENCH` для 100, 1 000 и 10 000 синтетических записей: медиану/p95 обновления метаданных, объём JSON и время синхронного и порционного формирования, CPU и изменение используемой JS-кучи. Изменение кучи не является пиковым потреблением памяти. fake-indexeddb измеряет тестовую реализацию, а не производительность физической базы браузера. Проверка не вводит нестабильных порогов времени. Для доказательства выигрыша полного сбора и пикового RAM по-прежнему необходим сопоставимый браузерный тест.


## Мониторинг цен

Детерминированные проверки используют 100 синтетических товаров по 180 наблюдений. Выборка просроченных заданий и изменение интервала не открывают таблицу наблюдений (18 000 записей остаются нетронутыми). При достижении лимита 180 точек новый замер записывает одну строку и удаляет одну устаревшую, не переписывая остальные 179. Панель объединяет события, перечитывает изменившийся товар отдельно, не создаёт строки раскрываемой истории в закрытом состоянии и мемоизирует график.

```bash
npx vitest run src/core/price-history-store.test.ts src/background/price-watch.test.ts
```

Эти инварианты не являются замером времени физической IndexedDB или памяти процесса. Сопоставимые браузерные замеры остаются условием выпуска.


### Кооперативное формирование файла и графики

Вместо принудительной задержки через каждые 64 строки экспорт использует временной бюджет 12 мс. Пауза между задачами запрашивается только после исчерпания бюджета (`scheduler.yield` при наличии, иначе таймер). Обработка одной очень большой строки или поля метаданных всё ещё синхронна. В синтетическом бенчмарке дополнительно выводится число уступок потока; сравнение задержки требует одинаковой нагрузки.

График рассчитывает цену один раз на строку выбранной серии, сохраняет вычисленные сегменты и индексирует одинаковые временные метки. Ближайшая точка в отсортированной истории определяется двоичным поиском с прежними правилами выбора при совпадении расстояний. Тесты сверяют результат с линейным алгоритмом.


### Долговечные очереди

Для повторных проверок разрешения и результата используется `Map` по идентичности задачи, кэшируемая на неизменяемом массиве. Тест с 10 000 синтетических задач проверяет, что 1 000 обращений строят индекс один раз, с сохранением первого совпадения наследуемых дубликатов. Внутренние переходы аренды не уведомляют UI. Запись изменённого массива задач ещё требует линейной обработки, поэтому это не полная адресная очередь с индексом состояния и срока в IndexedDB.

```bash
npx vitest run src/core/job-engine.test.ts src/core/job-recovery.test.ts src/core/ozon-queue-model.test.ts
```


### Индексированные страницы быстрого сбора

При скачивании из существующей базы 100 / 1 000 / 10 000 строк выполняется соответственно 1 / 8 / 79 чтений по диапазону с лимитом 128 строк (плюс чтения заголовков, проверка количества и финальная сверка ревизии). Тесты требуют, чтобы не вызывалось полное чтение сессии, сохранялся исходный порядок и каждая страница имела ожидаемую длину. Дополнительный элемент в лимите запроса помогает обнаружить нарушенный индекс порядка. Время физической БД и пиковая память процесса отдельно не измерены.

Пауза и возобновление после успешной миграции: одна адресная операция чтения заголовка и одна его запись, без чтения товаров. Сценарий установленного расширения проверяет равенство карточек в JSON и Markdown, отсутствие запросов карточек при быстром сборе.

```bash
npx vitest run src/core/recording-pages.test.ts src/core/fast-listing-export.test.ts
```

Проверка дубликатов в быстром сборе использует `getKey` для уникальных идентичностей: до 128 независимых запросов ставятся в одну транзакцию без чтения payload. Фактический порядок подтверждений сохраняется. Очистка/замена неактивной записи удаляет диапазон первичных ключей и записывает заголовок; тесты проверяют отсутствие `getAll`, изоляцию пространств и атомарный откат при отказе записи.

В последовательных очередях захват/освобождение задачи больше не строят заново ключи и не сравнивают payload всех строк. Тесты на 100–10 000 задач требуют двух адресных чтений и двух записей (задание и заголовок). Кэш по-прежнему копирует массив и Map задач для неизменяемого снимка; подбор следующей задачи и изменение содержимого коллекции остаются линейными. Метрика `visitedRows` относится к проверенным значениям строк, а не ко всем операциям в памяти.

Планировщик последовательных commerce-очередей теперь не создаёт постоянный минутный alarm при подтверждённом отсутствии активной записи. Переходы активности запускают сверку; изменения товаров и аренд без смены состояния не вызывают её. Тест проверяет отсутствие периодического будильника в простое, один общий alarm при нескольких активных записях и отключение после паузы/остановки. Это не измерение общего CPU: отдельные механизмы Ozon, мониторинга и обслуживания расширения ещё требуют профилирования.

При определении некоммерческого URL прежняя реализация повторно вызывала общий retail detector для каждого из 13 retail-адаптеров; новый путь вызывает его один раз, с индексом хостов. Маршруты вынесены из парсеров, чтобы popup мог использовать лёгкие метаданные. Тесты сверяют все retail-host и прежний приоритет распознавания; выигрыш размера gzip и latency проверять на актуальной production-сборке, не выводить его из размера исходников.

Список работы использует лёгкие маршруты вместо импорта retail parser и один проход группировки transient items по площадке. Неприостановленная запись/активная задача требует периодической сверки, idle/paused получает обновления через storage, phase и visibility без регулярного UI-опроса. Старый снимок не заменяет результат более нового запроса. Подписка истории в workspace включается только в использующих её разделах. Это структурные изменения; замеры startup, RAM и CPU ещё требуют повторного прогона.

- Price-watch workspace: pagination bounds mounted charts to 12 items, and the relative-time clock is inactive when hidden or empty. This is a structural bound, not a measured CPU/RAM improvement. Full-history reads and serialization still require separate storage/export performance acceptance (#32, #35).

- Prepared files: metadata-only list, at most four mounted payload readers, object URL cleanup on unmount, change notifications without payload data. This bounds concurrent readers, not total browser memory; actual resource use needs measurement. Store URL validation is shared and lazy-loaded in the workspace.

- Fast collection export from the workspace reuses the paged serializer and exact session-ID/revision fence. The background sends only summary records for all fast captures, independently of badge mode. This is not a full-collection streaming migration.

- Full collection export: one metadata selection UI, independent of badge mode, with provider-specific serializers shared with the popup. Counts come from existing store headers, without fetching payload rows for the list. Full export still reconstructs a single selected atomic snapshot; it is not bounded-memory streaming. Existing fast collection export retains paged revision fencing.

### Paged retail workspace export

The shared retail adapter reads indexed product and task pages (128 rows, limit 129 for validation) on one recording revision. After migration, a collection of 100 / 1,000 / 10,000 products requires 1 / 8 / 79 product-page reads plus task pages, header checks and final revision checks. Tests assert bounded reads, no full session reconstruction, identical JSON coverage/fields/filename and identical Markdown content, including failed tasks and incomplete listing rows. Cross-collection revision mismatches and mutations abort export. Final Blob bytes and the legacy JSON error array remain proportional to output size; this is a structural read bound, not a measured browser RSS or latency improvement. Popup full export, Ozon/Ali/WB paging and first legacy import still require separate acceptance.

```bash
npx vitest run src/core/retail-recording-export.test.ts src/core/retail-json-export.test.ts src/core/recording-pages.test.ts
```

The generic `openCollections` read view validates all requested indexed counts under one header transaction and exposes pages on that revision. Missing legacy arrays require explicit optional designation, including final revision validation for zero-row reads. `openCollection` remains a compatibility wrapper. Tests verify one header read to open the view, no payload reads during opening, and stale-view rejection after an intervening write. No database upgrade is required.

- AI archives: incremental decoded-byte limits before JSON parsing; actual response bytes, not UTF-16 character count or reserialized message-array size, consume the ChatGPT pagination budget. Session response 256 KiB, per-page 16 MiB, total 64 MiB; Claude 32 MiB. Unit fixtures cover missing/incorrect length, split UTF-8, cancellation and over-budget continuations. Parsed message graphs and final serialization still require separate heap and latency measurements.

### Paged Wildberries full export

The full workspace export now reads products, sellers and tasks from one revision-fenced view. The metadata pass accumulates coverage, the existing category filename and dated rate eligibility; serialization reads products and sellers again in bounded pages. The JSON seller array is serialized incrementally, as are products; Markdown reuses the contextual row formatters. Tests cover 100/1,000/10,000 products, seller-only records, stale revision rejection and JSON/Markdown equivalence (export time is generated per invocation). The required pending/failed task identity lists and final Blob still scale with output size. Two passes trade additional indexed reads for bounded product/seller materialization. This is not a measured browser RSS or latency improvement. AliExpress and Ozon full workspace exports and contextual popup snapshots remain separate work.

### Paged AliExpress full export

The full workspace export uses one revision-fenced view, shared bounded scanning, incremental naming, dated rate eligibility, product and seller renderers and queue summary. Products use two page passes; sellers use two for Markdown and three for JSON (including the separate sellerMissingFields projection). Tasks are scanned once and may be absent only for legacy AliExpress recordings. No full session reconstruction is required after migration. Synthetic tests cover 100/1,000/10,000 products, exact variant IDs, seller coverage, full/partial/listing counts, seller-only/legacy records, stale views, exact page bounds and equivalent outputs. Blob memory still scales with output bytes; real-browser RSS/latency measurements remain open. Ozon and contextual popup full snapshot reads remain separate work.

### Ozon ordered read view

An index-only schema upgrade adds a unique row-order index to the existing Ozon database. The shared read view opens all four row sets against one revision. Reads use bounded keyset pagination (128 rows, request limit 129), supporting sparse global order after deletions. Synthetic version-1 upgrade, 100/1,000/10,000 rows, cross-context mutation and optional empty-view tests assert order and bounds. No full session read is required after migration. This step is storage infrastructure; Ozon's full workspace serializer and contextual popup still need conversion. Physical memory and upgrade/rollback acceptance remain open.

### Paged Ozon workspace export

The shared read view now drives Ozon full workspace export. Three bounded product passes, two profile passes and one pass each for the pending/mobile queues preserve JSON v2 and Markdown. Cross-SKU variant checks retain only price/time references, seller identity resolution retains a consolidated registry and URL identity sets, and field/availability/parser-version/source coverage is accumulated incrementally. JSON sellers are emitted in bounded chunks from the consolidated registry; no full product snapshot or extra raw seller array is built. Compact metadata and final output still scale with observations. Synthetic equivalence tests exercise 100/1,000/10,000 rows, cross-variant audit, ambiguous/unverified seller identities, queue deduplication, seller-only/legacy data, exact read counts and stale views. Real browser memory/latency and upgrade/rollback acceptance remain open. Popup full snapshot paths are not migrated yet.

### Contextual export routing

All four contextual popup families now route saved-recording downloads through the same revision-fenced paged exporter as the workspace. Stop-and-download awaits export delivery, and a synchronous per-panel lock prevents concurrent preparations before the next render. Direct page exports remain separate. Existing popup subscriptions/control responses may still materialize the full session; this is a serialization-path improvement, not elimination of those reads or measured browser memory reduction.

### Ozon session snapshot ordering (2026-12-19)

`OzonStore.read()` now fetches rows through the existing unique `recordingOrder` index. IndexedDB returns this index in durable order, removing a JavaScript `Array.sort` and the extra O(n log n) comparison pass for each reconstructed snapshot. Regression tests assert lexical-key-independent insertion order and that snapshot reads use the index rather than object-store `getAll()`.

A local `fake-indexeddb` run at 10,000 products measured 353 ms for migration plus session read and 1.5 ms for a one-product update. These are synthetic single-run measurements, not real-browser latency/RSS, and they are not a before/after comparison. Browser performance acceptance remains open.
