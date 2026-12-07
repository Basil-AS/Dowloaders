# Forum & Article Saver

Публичный репозиторий расширения **Forum & Article Saver** для Chrome, Firefox и Firefox Android. Исходники расширения, тесты и документация находятся в [forum-article-saver/](forum-article-saver/).

Расширение экспортирует статьи, форумы, GitHub-репозитории, переписки и карточки товаров Ozon в TXT, Markdown, JSON или HTML (в зависимости от площадки).

- [Функциональность и установка](forum-article-saver/README.md)
- [Сборка](forum-article-saver/BUILD.md)
- [Конфиденциальность](forum-article-saver/PRIVACY.md)
- [Релизы](https://github.com/Basil-AS/Dowloaders/releases)

## Разработка

```bash
cd forum-article-saver
npm ci
npm run typecheck
npm test
npm run build && npm run build:firefox
```

Сборки и тесты запускаются через GitHub Actions.

## Архивные парсеры

В корне оставлены четыре самостоятельных парсера для площадок, поддерживаемых расширением: [4PDA](4pda_parser.js), [GitHub Discussions](github_discussions_parser.js), [Habr / Reddit](habr_reddit_parser.js) и [ntc.party (Discourse)](ntcparty_parser.js). Это исходные самостоятельные скрипты для справки и сравнения: они **не входят в сборку** актуального расширения. Действующие адаптеры находятся в `forum-article-saver/src/sites/`.

В корне репозитория не хранятся сторонние проекты. Публичный исходный код не должен содержать персональные данные, HAR, cookies, токены или секреты.
