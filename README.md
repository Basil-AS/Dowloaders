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

Сборки и тесты запускаются через GitHub Actions. Отдельные скрипты, старые парсеры, Genotek и ALT-X KeepAlive перенесены в приватный репозиторий владельца и не являются частью этого проекта.
