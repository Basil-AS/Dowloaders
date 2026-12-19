import { conversationSite } from './chat-dom';
import {conversationProviders} from './conversation-catalog';

// Read only mounted conversation turns. Never inspect Drive, account state,
// system instructions, prompt drafts or the developer tools on this origin.
export const aistudio=conversationSite({
  ...conversationProviders.aistudio,
  path:/^\/(?:u\/\d+\/)?prompts\/([\w-]+)\/?$/,
  user:'[data-turn-role="User"],[data-turn-role="user"],ms-chat-turn .chat-turn-container.user,ms-chat-turn .user-prompt-container',
  assistant:'[data-turn-role="Model"],[data-turn-role="model"],ms-chat-turn .chat-turn-container.model,ms-chat-turn .model-prompt-container',
  omit:[
    'ms-thought-chunk','ms-thoughts','ms-thoughts-container','.thoughts-container','.thought-chunk',
    'ms-system-instructions','[data-turn-role="System"]','[data-turn-role="system"]',
    'ms-chat-turn-options','ms-turn-toolbar','.turn-header','.turn-footer','.role-label',
    'ms-prompt-input','textarea','[contenteditable="true"]','mat-icon','[role="toolbar"]',
  ].join(','),
});
