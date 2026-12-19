import {conversationSite} from './chat-dom';
import {conversationProviders} from './conversation-catalog';

// Conservative DOM adapter. No account endpoints, React state or hidden
// reasoning. Only the currently open conversation/share and rendered turns.
export const deepseek=conversationSite({
  ...conversationProviders.deepseek,
  path:/^\/(?:a\/chat\/s|share)\/([A-Za-z0-9_-]{1,128})\/?$/,
  scope:'.ds-virtual-list,.ds-message',
  user:'.fbb737a4,._9663006',
  assistant:'.ds-markdown.ds-assistant-message-main-content,.ds-message .ds-markdown',
  omit:[
    '.ds-think-content','.ds-think','.ds-think-header','.ds-collapsible-text-toggle-button',
    '.ds-icon-button','.ds-icon','.ds-message-actions','[data-testid*="thinking"]',
    '[role="toolbar"]','textarea','[contenteditable="true"]',
  ].join(','),
  messageKey:el=>el.closest('[data-virtual-list-item-key]')?.getAttribute('data-virtual-list-item-key')??undefined,
});
