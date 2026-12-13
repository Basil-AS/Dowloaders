# Сравнение механизмов экспорта переписки

Ссылки закреплены на конкретных ревизиях. Сравнение описывает исходный код. Для измерения полноты на конкретной версии сайта нужен контрольный диалог с известной последовательностью сообщений.

| Проект | Механизм | Применение и границы |
| --- | --- | --- |
| [thekester/chatgpt-export](https://github.com/thekester/chatgpt-export/blob/34dc85b992ab662f665ce92f0864043a79ff7706/src/content.js) | ChatGPT, mapping и current_node, отдельные листья | Восстановление родительской цепочки и отдельные варианты ответа. Сохранена атрибуция MIT. |
| [ThierryAbalea/chatgpt-conversation-export](https://github.com/ThierryAbalea/chatgpt-conversation-export/blob/543a98a3f6cfb0f59ad23cd1c0b6d070f4e98324/extension/popup.js) | ChatGPT, messages и before от start_cursor | Проверка окончания старых страниц. Для начальной страницы с has_next_page дополнительно проверяется продолжение вперёд. |
| [rashidazarang/chatgpt-chat-exporter](https://github.com/rashidazarang/chatgpt-chat-exporter/blob/5d55fbc92eb3342f9f806d77ab9f1cdf07befdb2/exporter-markdown.js) | Пошаговая прокрутка в обе стороны, контроль высоты и ID | Перекрывающиеся окна и ожидание у границ. Одна высота не доказывает полноту. |
| [huhusmang/ChatGPT-Exporter](https://github.com/huhusmang/ChatGPT-Exporter/blob/f3486291e124077b153dd1288def38e12065d215/Tampermonkey.js) | ChatGPT, обход родителей с контролем циклов и поиском листа | Цикл отклоняется. Произвольный лист может принадлежать другой ветке. |
| [maks-bond/chatgpt-conversation-exporter](https://github.com/maks-bond/chatgpt-conversation-exporter/blob/318ffbfea8e62aafb7e7c69c1a8f20c7d839d9e6/claude.js) | Claude, transcript-row и data-index в прокручиваемом контейнере | Устойчивый ключ строки при замене DOM. Индекс может измениться при вставке. |
| [agarwalvishal/claude-chat-exporter](https://github.com/agarwalvishal/claude-chat-exporter/blob/3cc9afc762bfefe38dfcf66724ae5735fb84c6c2/claude-chat-exporter.js) | Claude, сортировка по выбранному листу или индексу, обработка правок артефактов | Читается выбранная цепочка. Реконструкция правок артефактов не входит в текстовый экспорт. |
| [socketteer/Claude-Conversation-Exporter](https://github.com/socketteer/Claude-Conversation-Exporter/blob/e4134d446570a643ee9762ceb6cf05ae3b3a7c41/content.js) | Claude, запрос дерева и current_leaf_message_uuid | Запрос дерева только по известному пути открытого чата. |
| [agoramachina/claude-exporter](https://github.com/agoramachina/claude-exporter/blob/d5adf03926159474c7ef2a5a3109e6501c32324a/chrome/utils.js) | Claude, индекс UUID и обратный обход родителей | Линейный обход с разворотом результата. Сохраняются видимые текстовые блоки. |
| [ponceto/claude-ai-exporter](https://github.com/ponceto/claude-ai-exporter/blob/1143118cded91cf4204bce57de340357f60a8060/src/claude-ai-exporter.js) | Claude, проверка циклов и запасной порядок исходных записей | При повреждении дерева используется страница, чтобы не смешать ветки. |
| [DREwX-code/omnichat-exporter](https://github.com/DREwX-code/omnichat-exporter/blob/628c5f1c9d7fc411680ce5d2a3585527ff9364de/src/omnichat-exporter.user.js) | Селекторы трёх платформ и несколько вариантов имени текущего узла | Отдельные адаптеры и совместимость с несколькими схемами ChatGPT. |
| [Louisjo/gemini-chat-exporter](https://github.com/Louisjo/gemini-chat-exporter/blob/6b70a788baa17e56ad76057bd203a1298c12be36/content.js) | Gemini, переход к началу, раздельный сбор user-query и model-response | Один проход в порядке документа сохраняет порядок при пропущенном ответе. |
| [Agelakz/universal-ai-chat-exporter](https://github.com/Agelakz/universal-ai-chat-exporter/blob/fbd5e1fefd639b51af182def38e7618288e0f6c8/content/adapters/gemini.js) | Gemini, ожидание структурированных данных с переходом на DOM | Используются отображённые сообщения без перехвата сетевого трафика. |
| [zhicbr/gemini_exporter](https://github.com/zhicbr/gemini_exporter/blob/d7a342f29aea3cbae132deab532e25ce5476359f/content.js) | Gemini, повторные проверки верхней границы, выделение Markdown и кода | Ожидание подгрузки и общий конвертер форматирования. |
| [shanevcantwell/gemini-exporter](https://github.com/shanevcantwell/gemini-exporter/blob/2cf3191ebcf563b430636ba8559f99398a7efcd3/content.js) | Gemini, несколько стабильных измерений и исключение вложенных запросов | Вложенные контейнеры не удваивают реплику. Повтор текста в разных сообщениях допустим. |

## Проверка

Откройте тестовую беседу посередине, включите одинаковые вопросы в разных местах и длинный ответ с меткой в последней строке. Сравните последовательность всех идентификаторов и тексты после экспорта в JSON. Проверьте начало, конец, выбранный вариант ответа, отсутствие служебных блоков и предупреждение при использовании DOM. Повторите после смены ветки. При обрыве пагинации файл не должен создаваться.

См. [порядок чтения и ограничения](CHATGPT-EXPORT.md).
