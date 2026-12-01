import { safeRichHtml } from '../core/rich-html';
import { Readability, isProbablyReaderable } from '@mozilla/readability';
import type { Meta, ParsedDoc, SiteAdapter } from '../core/types';
import { htmlToText } from '../core/html';
import { tFor } from '../core/i18n';
import { hostLabel } from '../core/run';

/** Запасной вариант для любого сайта: выделяет основной текст страницы (как режим чтения). */
export const generic: SiteAdapter = {
  id: 'generic',
  name: 'Web',
  kind: 'article',
  paged: false,
  hasComments: false,
  fallback: true,
  detect: ({ doc }) => {
    try {
      return isProbablyReaderable(doc);
    } catch {
      return false;
    }
  },

  async extract({ url, doc }, o, progress): Promise<ParsedDoc> {
    const L = tFor(o.lang);
    progress({ done: 0, total: 1 });
    const article = new Readability(doc.cloneNode(true) as Document, { keepClasses: false }).parse();
    if (!article?.content) throw new Error(L('e_no_article'));
    const meta: Meta[] = [];
    if (article.byline) meta.push([L('m_author'), article.byline.trim()]);
    if (article.publishedTime) meta.push([L('m_date'), article.publishedTime]);
    if (article.siteName) meta.push([L('m_site'), article.siteName, true]);
    if (article.excerpt) meta.push([L('m_excerpt'), article.excerpt.replace(/\s+/g, ' ').trim(), true]);
    progress({ done: 1, total: 1 });
    return {
      id: url.pathname.split('/').filter(Boolean).pop() ?? '',
      site: hostLabel(url),
      kind: 'article',
      title: (article.title || doc.title || url.hostname).trim(),
      url: url.href,
      meta,
      body: htmlToText(article.content, { mode: o.format === 'md' ? 'md' : 'text', links: o.links, images: o.images, collectResource: o.collectResource, attachments: o.attachments }),
      ...(o.format === 'html' && {bodyHtml:safeRichHtml(new DOMParser().parseFromString(article.content,'text/html').body, {links:o.links,images:o.images,attachments:o.attachments,collectResource:o.collectResource}, url)}),
      items: [],
      totalItems: null,
      warnings: [],
    };
  },
};
