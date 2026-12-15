import { conversationSite } from './chat-dom';
import {conversationProviders} from './conversation-catalog';

export const gemini=conversationSite({
  ...conversationProviders.gemini,
  path:/^\/(?:u\/\d+\/)?(?:app|share|gem\/[^/]+)\/([\w-]+)\/?$/,
  user:'user-query,[data-test-id="user-query"],.user-query-container,.query-text',
  assistant:'model-response,message-content.model-response-text,.response-content,.presented-response-container',
  omit:'model-thoughts,thinking-overlay,thinking-panel,thoughts-container,.thoughts-container,.thinking-content,message-actions,source-footnote,tts-button',
});
