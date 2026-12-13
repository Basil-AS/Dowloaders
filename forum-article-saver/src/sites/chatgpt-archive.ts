/**
 * ChatGPT conversation graph reader. The current-branch walk and message
 * visibility rules are adapted from:
 * https://github.com/thekester/chatgpt-export (src/render.js, MIT)
 * Copyright (c) 2026 Avenel Théophile. See third_party/chatgpt-export.LICENSE.
 *
 * Unlike the upstream bulk exporter, this adapter reads only the conversation
 * the user has opened. It never enumerates accounts or saves session credentials.
 */
import type { Item, Lang } from '../core/types';

type Dict = Record<string, unknown>;
const object = (value: unknown): Dict =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Dict : {};
const text = (value: unknown): string => typeof value === 'string' ? value : '';
const roleOf = (value: unknown) => value === 'user' || value === 'assistant' ? value : null;

/** Adapted from upstream linearize(): walk the opened branch by parent IDs. */
export function linearizeCurrent(mapping: Dict, nodeId: string): string[] {
  const branch: string[] = [];
  const visited = new Set<string>();
  let id = nodeId;
  while (id && Object.hasOwn(mapping, id)) {
    if (visited.has(id) || branch.length >= 20_000) return [];
    visited.add(id);
    branch.push(id);
    id = text(object(mapping[id]).parent);
  }
  if (id) return []; // Broken chain; do not silently export a truncated archive.
  return branch.reverse();
}

/** Adapted from upstream isVisible(), tightened to exclude private channels. */
export function isPublicTurn(value: unknown): boolean {
  const message = object(value);
  const meta = object(message.metadata);
  const role = roleOf(object(message.author).role);
  const channel = text(message.channel ?? meta.channel);
  if (!role || meta.is_visually_hidden_from_conversation || meta.is_hidden ||
      meta.is_internal || message.status === 'in_progress' ||
      (message.recipient && message.recipient !== 'all')) return false;
  if (role === 'assistant' && channel && channel !== 'final' && channel !== 'complete') return false;
  return true;
}

function partText(value: unknown): string {
  if (typeof value === 'string') return value;
  const part = object(value);
  // Only surface text and explicitly named, user-visible resources. Never
  // serialize raw multimodal payloads, private URLs or hidden tool outputs.
  const kind = text(part.content_type ?? part.type);
  if (kind === 'text' || kind === 'input_text' || kind === 'output_text')
    return text(part.text ?? part.content);
  if (kind === 'image_asset_pointer') return '[Изображение]';
  if (/^(file_asset_pointer|audio_asset_pointer|video_asset_pointer)$/.test(kind))
    return '[Вложение' + (text(part.name ?? part.filename) ? ': ' + text(part.name ?? part.filename) : '') + ']';
  return '';
}

export function messageContent(value: unknown): string {
  if(typeof value==='string')return value.trim();
  const content = object(value);
  if(content.content_type && !['text','multimodal_text','input_text','output_text'].includes(text(content.content_type)))return '';
  const parts = Array.isArray(content.parts) ? content.parts : Array.isArray(value)?value:[];
  const blocks = parts.map(partText).filter(Boolean);
  if (blocks.length) return blocks.join('\n\n').trim();
  if (content.content_type || content.text)
    return text(content.text).trim();
  return '';
}

/** ChatGPT reference glyphs are private-use markers, not readable Markdown.
 * Keep a displayable citation only when metadata provides a safe equivalent.
 */
export function cleanChatText(input: string, metadata: unknown): string {
  let out=input;
  const refs=object(metadata).content_references;
  if(Array.isArray(refs))for(const value of refs){
    const ref=object(value);
    const matched=text(ref.matched_text);
    if(!matched||!/[\uE200-\uE2FF]/.test(matched))continue;
    const alt=text(ref.alt);
    const safeAlt=alt && !/<script|javascript:|data:text\/html/i.test(alt) ? alt : '';
    out=out.split(matched).join(safeAlt);
  }
  return out.replace(/[\uE200-\uE2FF]/g,'').trim();
}

const iso = (value: unknown): string => {
  const d = typeof value === 'number' ? new Date(value * 1000) : new Date(text(value));
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
};

/**
 * Prefer the complete, current conversation tree to the virtualized viewport.
 * DOM can enrich a node with formatted tables/citations when its stable id
 * exactly matches the current conversation's node. Never require DOM overlap:
 * long chats can render only the last few turns.
 */
export function archiveChatConversation(
  source: unknown, visible: Item[], lang: Lang, expectedId?: string,
  onProgress?: (done:number,total:number)=>void,
): Item[] | null {
  const top = object(source);
  const conversation = object(top.conversation ?? top.data ?? source);
  const actualId = text(conversation.conversation_id ?? conversation.id);
  if (expectedId && actualId && actualId !== expectedId) return null;
  // Current API: selected conversation branch is already an ordered array.
  // Never require a virtualized viewport to overlap its message IDs.
  if(Array.isArray(conversation.messages)) {
    const byId=new Map(visible.filter(x=>!!x.id).map(x=>[x.id,x]));
    const out:Item[]=[];
    const seen=new Set<string>();
    let processed=0;
    const total=conversation.messages.length;
    for(const entry of conversation.messages) {
      processed++;
      if(processed===1||processed%32===0||processed===total)onProgress?.(processed,total);
      const row=object(entry);
      const msg=object(row.message??entry);
      if(!isPublicTurn(msg))continue;
      const r=roleOf(object(msg.author).role);
      if(!r)continue;
      const id=text(msg.id??row.id);
      if(id&&seen.has(id))continue;
      if(id)seen.add(id);
      const dom=id?byId.get(id):undefined;
      const apiText=cleanChatText(messageContent(msg.content),msg.metadata);
      const content=apiText && (!dom?.text || !dom.text.includes(apiText))
        ? apiText : (dom?.text||apiText);
      if(!content.trim())continue;
      const previous=out.at(-1);
      out.push({
        id:id||'api-'+out.length,role:r,
        author:r==='user'?(lang==='ru'?'Пользователь':'User'):'ChatGPT',
        date:dom?.date||iso(msg.create_time),
        score:null,level:0,replyTo:null,...(previous&&{parentId:previous.id}),
        text:content,
        ...(dom?.html&&(!apiText||dom.text.includes(apiText))&&{html:dom.html}),
      });
    }
    return out.length ? out : null;
  }

  const mapping = object(conversation.mapping);
  const current = text(conversation.current_node ?? conversation.currentNode ?? conversation.current_node_id);
  if (!current || !Object.hasOwn(mapping, current)) return null;
  const chain = linearizeCurrent(mapping, current);
  if (!chain.length) return null;

  const byId = new Map(visible.filter(x => !!x.id).map(x => [x.id, x]));
  const result: Item[] = [];
  let previousId: string | undefined;
  const archived = new Set<string>();

  const make = (key: string, branch: boolean): Item | null => {
    const node = object(mapping[key]);
    const msg = object(node.message);
    if (!isPublicTurn(msg)) return null;
    const r = roleOf(object(msg.author).role);
    if (!r) return null;
    const id = text(msg.id) || key;
    if (archived.has(id)) return null;
    const apiText = cleanChatText(messageContent(msg.content),msg.metadata);
    const dom = byId.get(id);
    // The full API text is authoritative. Virtualized DOM snapshots can be
    // abbreviated (preview cards) even when message IDs match.
    const content = apiText && (!dom?.text || !dom.text.includes(apiText))
      ? apiText : (dom?.text || apiText);
    if (!content.trim()) return null;
    const parentId = branch ? text(node.parent) || undefined : previousId;
    return {
      id, role: r,
      author: r === 'user' ? (lang === 'ru' ? 'Пользователь' : 'User') : 'ChatGPT',
      date: dom?.date || iso(msg.create_time),
      score: null, level: 0, replyTo: null,
      parentId, text: content,
      ...(dom?.html && (!apiText || dom.text.includes(apiText)) && { html: dom.html }),
      ...(branch && { branch: true }),
    };
  };

  let processed=0;
  for (const id of chain) {
    processed++;
    if(processed===1||processed%32===0||processed===chain.length)onProgress?.(processed,chain.length);
    const row = make(id, false);
    if (row) { archived.add(row.id); result.push(row); previousId = row.id; }
  }
  if (!result.length) return null;

  // Preserve alternative final assistant replies as a separate appendix, not
  // inserted among the chosen chronological branch. This is compatible with
  // the existing branch flag in JSON and readable exports.
  const chainKeys = new Set(chain);
  for (const [key, node] of Object.entries(mapping)) {
    if (chainKeys.has(key)) continue;
    const m = object(object(node).message);
    if (roleOf(object(m.author).role) !== 'assistant') continue;
    const parent = text(object(node).parent);
    if (!parent || !chainKeys.has(parent)) continue;
    const row = make(key, true);
    if (row) { archived.add(row.id); result.push(row); }
  }
  return result;
}
