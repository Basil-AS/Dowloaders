/** Public metadata only. The settings workspace must not import parser
 * implementations simply to render the supported conversation catalog. */
export const conversationProviders={
  chatgpt:{id:'chatgpt',name:'ChatGPT',origins:['https://chatgpt.com','https://chat.openai.com']},
  claude:{id:'claude',name:'Claude',origins:['https://claude.ai']},
  gemini:{id:'gemini',name:'Gemini',origins:['https://gemini.google.com']},
  aistudio:{id:'aistudio',name:'Google AI Studio',origins:['https://aistudio.google.com']},
  deepseek:{id:'deepseek',name:'DeepSeek',origins:['https://chat.deepseek.com']},
} as const;

export function isConversationUrl(url:URL,origins:readonly string[]):boolean{
  return url.protocol==='https:'&&!url.username&&!url.password&&origins.includes(url.origin);
}
