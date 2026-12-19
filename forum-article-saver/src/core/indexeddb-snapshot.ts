/** Read-only, bounded serialization of existing extension IndexedDB databases. */
export const SNAPSHOT_DATABASES = [
  'fas-recordings-v4',
  'fas-ozon-v4',
  'fas-price-history-v4',
  'fas-page-cache',
  'fas-export-inbox',
] as const;

export const SNAPSHOT_FORMAT = 'dowloaders-indexeddb-snapshot';
export const SNAPSHOT_FORMAT_VERSION = 1;
export const SNAPSHOT_DEFAULT_MAX_BYTES = 64 * 1024 * 1024;

export type Encoded = null | boolean | string | number | {[key: string]: unknown} | Encoded[];
export type SnapshotStore = {
  name: string;
  keyPath: string | string[] | null;
  autoIncrement: boolean;
  indexes: {name: string; keyPath: string | string[]; unique: boolean; multiEntry: boolean}[];
  count: number;
  sha256: string;
  records: {key: Encoded; value: Encoded}[];
};
export type SnapshotDatabase = {name: string; version: number; stores: SnapshotStore[]};
export type IndexedDbSnapshot = {
  manifest: {
    format: typeof SNAPSHOT_FORMAT;
    version: typeof SNAPSHOT_FORMAT_VERSION;
    createdAt: string;
    totalEncodedBytes: number;
    databases: {name: string; version: number; stores: {name: string; count: number; sha256: string}[]}[];
  };
  databases: SnapshotDatabase[];
};

const fail = (code: string) => Error(`IDB_SNAPSHOT_${code}`);
const encoder = new TextEncoder();
const utf8Length = (text: string) => encoder.encode(text).byteLength;
const base64 = (bytes: Uint8Array) => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  }
  return btoa(binary);
};
const digest = async (text: string) => {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
  return [...hash].map(byte => byte.toString(16).padStart(2, '0')).join('');
};

class Budget {
  used = 0;
  constructor(readonly limit: number) {}
  reserve(bytes: number) {
    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > this.limit - this.used) throw fail('SIZE_LIMIT');
    this.used += bytes;
  }
}

function estimateCloneSize(value: unknown, seen = new WeakSet<object>(), depth = 0): number {
  if (depth > 100) throw fail('DEPTH_LIMIT');
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'string') return value.length * 6 + 2;
    if (typeof value === 'number' && !Number.isFinite(value)) return 48;
    if (typeof value === 'bigint') return String(value).length + 40;
    return 32;
  }
  if (seen.has(value)) return 32;
  seen.add(value);
  if (typeof File !== 'undefined' && value instanceof File)
    return Math.ceil(value.size / 3) * 4 + utf8Length(JSON.stringify(value.type)) + value.name.length * 6 + 128;
  if (value instanceof Blob) return Math.ceil(value.size / 3) * 4 + utf8Length(JSON.stringify(value.type)) + 96;
  if (value instanceof ArrayBuffer) return Math.ceil(value.byteLength / 3) * 4 + 80;
  if (ArrayBuffer.isView(value)) return estimateCloneSize(value.buffer, seen, depth + 1) + value.constructor.name.length + 96;
  if (value instanceof Date) return 80;
  if (value instanceof RegExp) return utf8Length(JSON.stringify(value.source)) + value.flags.length + 96;
  if (value instanceof Map) {
    let size = 96;
    for (const [key, entry] of value) size += estimateCloneSize(key, seen, depth + 1) + estimateCloneSize(entry, seen, depth + 1) + 8;
    return size;
  }
  if (value instanceof Set) {
    let size = 80;
    for (const entry of value) size += estimateCloneSize(entry, seen, depth + 1) + 2;
    return size;
  }
  if (Array.isArray(value)) {
    // Account for holes too: structured clone preserves array length, and the
    // encoder emits one explicit Undefined node for each missing element.
    let size = 80 + value.length * 48;
    for (const entry of value) size += estimateCloneSize(entry, seen, depth + 1);
    return size;
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw fail('UNSUPPORTED_OBJECT');
  let size = 96;
  for (const [key, entry] of Object.entries(value)) size += key.length * 6 + 2 + estimateCloneSize(entry, seen, depth + 1) + 4;
  return size;
}

type CloneGraph = {seen: WeakMap<object, number>; nextId: number};
async function encodeClone(value: unknown, graph: CloneGraph = {seen: new WeakMap(), nextId: 0}, depth = 0): Promise<Encoded> {
  if (depth > 100) throw fail('DEPTH_LIMIT');
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : {$type: 'Number', value: String(value)};
  if (typeof value === 'undefined') return {$type: 'Undefined'};
  if (typeof value === 'bigint') return {$type: 'BigInt', value: String(value)};
  if (typeof value !== 'object') throw fail('UNSUPPORTED_VALUE');

  const previous = graph.seen.get(value);
  if (previous !== undefined) return {$ref: previous};
  const id = graph.nextId++;
  graph.seen.set(value, id);
  const node = async (type: string, fields: Record<string, unknown> = {}) => ({$id: id, $type: type, ...fields});

  if (typeof File !== 'undefined' && value instanceof File) {
    const bytes = new Uint8Array(await value.arrayBuffer());
    return node('File', {name: value.name, lastModified: value.lastModified, mime: value.type, bytes: base64(bytes)});
  }
  if (value instanceof Blob) {
    const bytes = new Uint8Array(await value.arrayBuffer());
    return node('Blob', {mime: value.type, bytes: base64(bytes)});
  }
  if (value instanceof ArrayBuffer) {
    return node('ArrayBuffer', {bytes: base64(new Uint8Array(value))});
  }
  if (ArrayBuffer.isView(value)) {
    return node(value instanceof DataView ? 'DataView' : 'TypedArray', {
      constructor: value.constructor.name,
      buffer: await encodeClone(value.buffer, graph, depth + 1),
      byteOffset: value.byteOffset,
      ...(value instanceof DataView ? {byteLength: value.byteLength} : {length: (value as Exclude<ArrayBufferView, DataView>).byteLength / (value as Exclude<ArrayBufferView, DataView> & {BYTES_PER_ELEMENT:number}).BYTES_PER_ELEMENT}),
    });
  }
  if (value instanceof Date) return node('Date', {value: Number.isNaN(value.getTime()) ? null : value.toISOString()});
  if (value instanceof RegExp) return node('RegExp', {source: value.source, flags: value.flags, lastIndex: value.lastIndex});
  if (value instanceof Map) {
    const entries: [Encoded, Encoded][] = [];
    for (const [key, entry] of value) entries.push([await encodeClone(key, graph, depth + 1), await encodeClone(entry, graph, depth + 1)]);
    return node('Map', {entries});
  }
  if (value instanceof Set) {
    const entries: Encoded[] = [];
    for (const entry of value) entries.push(await encodeClone(entry, graph, depth + 1));
    return node('Set', {entries});
  }
  if (Array.isArray(value)) {
    const entries: Encoded[] = [];
    for (let index = 0; index < value.length; index++)
      entries.push(Object.hasOwn(value, index) ? await encodeClone(value[index], graph, depth + 1) : {$type: 'ArrayHole'});
    return node('Array', {entries});
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw fail('UNSUPPORTED_OBJECT');
  const entries: [string, Encoded][] = [];
  for (const [key, entry] of Object.entries(value)) {
    entries.push([key, await encodeClone(entry, graph, depth + 1)]);
  }
  return node('Object', {entries});
}

/** Encode one already structured-cloned value with a conservative size guard. */
export async function serializeSnapshotValue(value: unknown, maxBytes = SNAPSHOT_DEFAULT_MAX_BYTES): Promise<Encoded> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw fail('INVALID_LIMIT');
  if (estimateCloneSize(value) > maxBytes) throw fail('SIZE_LIMIT');
  const encoded = await encodeClone(value);
  if (utf8Length(JSON.stringify(encoded)) > maxBytes) throw fail('SIZE_LIMIT');
  return encoded;
}

/** Decode one verified tagged structured-clone value without dynamic constructors. */
export function deserializeSnapshotValue(encoded: Encoded): unknown {
  const graph = new Map<number, unknown>();
  const readObject = (value: unknown): Record<string, unknown> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail('INVALID_VALUE');
    return value as Record<string, unknown>;
  };
  const readArray = (value: unknown): unknown[] => {
    if (!Array.isArray(value)) throw fail('INVALID_VALUE');
    return value;
  };
  const readBytes = (value: unknown): Uint8Array => {
    if (typeof value !== 'string' || value.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw fail('INVALID_BINARY');
    const raw = atob(value), bytes = new Uint8Array(raw.length);
    for (let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
    return bytes;
  };
  const numberTags: Record<string,number> = {NaN:Number.NaN,Infinity:Number.POSITIVE_INFINITY,'-Infinity':Number.NEGATIVE_INFINITY};
  const typedArrays: Record<string, (new(buffer:ArrayBuffer,byteOffset?:number,length?:number)=>ArrayBufferView)> = {
    Int8Array,Uint8Array,Uint8ClampedArray,Int16Array,Uint16Array,Int32Array,Uint32Array,Float32Array,Float64Array,
    ...(typeof BigInt64Array==='undefined'?{}:{BigInt64Array}),
    ...(typeof BigUint64Array==='undefined'?{}:{BigUint64Array}),
  };
  const decode=(value:unknown,depth=0):unknown=>{
    if(depth>100)throw fail('DEPTH_LIMIT');
    if(value===null||typeof value==='boolean'||typeof value==='string'||typeof value==='number')return value;
    const node=readObject(value);
    if(Object.hasOwn(node,'$ref')){
      if(Object.keys(node).length!==1||!Number.isSafeInteger(node.$ref)||!graph.has(node.$ref as number))throw fail('INVALID_REFERENCE');
      return graph.get(node.$ref as number);
    }
    if(node.$type==='Number'){
      if(Object.keys(node).length!==2||typeof node.value!=='string'||!Object.hasOwn(numberTags,node.value))throw fail('INVALID_NUMBER');
      return numberTags[node.value]!;
    }
    if(node.$type==='Undefined'){
      if(Object.keys(node).length!==1)throw fail('INVALID_NODE');
      return undefined;
    }
    if(node.$type==='BigInt'){
      if(Object.keys(node).length!==2||typeof node.value!=='string'||! /^-?\d+$/.test(node.value))throw fail('INVALID_BIGINT');
      try{return BigInt(node.value);}catch{throw fail('INVALID_BIGINT');}
    }
    const id=node.$id,type=node.$type;
    if(!Number.isSafeInteger(id)||(id as number)<0||typeof type!=='string'||graph.has(id as number))throw fail('INVALID_NODE');
    const idNumber=id as number;
    const fields=(allowed:string[])=>{if(Object.keys(node).some(key=>key!=='$id'&&key!=='$type'&&!allowed.includes(key)))throw fail('INVALID_NODE');};
    if(type==='ArrayBuffer'){
      fields(['bytes']);const bytes=readBytes(node.bytes),buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
      graph.set(idNumber,buffer);return buffer;
    }
    if(type==='Blob'||type==='File'){
      fields(type==='File'?['name','lastModified','mime','bytes']:['mime','bytes']);
      if(typeof node.mime!=='string')throw fail('INVALID_BINARY');
      const binary=readBytes(node.bytes);
      const blob=new Blob([binary.slice().buffer as ArrayBuffer],{type:node.mime});
      if(type==='Blob'){graph.set(idNumber,blob);return blob;}
      if(typeof File==='undefined'||typeof node.name!=='string'||!Number.isFinite(node.lastModified))throw fail('INVALID_FILE');
      const file=new File([blob],node.name,{type:node.mime,lastModified:node.lastModified as number});graph.set(idNumber,file);return file;
    }
    if(type==='Date'){
      fields(['value']);if(node.value!==null&&typeof node.value!=='string')throw fail('INVALID_DATE');
      const date=new Date(node.value===null?Number.NaN:node.value);if(node.value!==null&&Number.isNaN(date.getTime()))throw fail('INVALID_DATE');
      graph.set(idNumber,date);return date;
    }
    if(type==='RegExp'){
      fields(['source','flags','lastIndex']);if(typeof node.source!=='string'||typeof node.flags!=='string'||!Number.isSafeInteger(node.lastIndex))throw fail('INVALID_REGEXP');
      try{const regexp=new RegExp(node.source,node.flags);regexp.lastIndex=node.lastIndex as number;graph.set(idNumber,regexp);return regexp;}catch{throw fail('INVALID_REGEXP');}
    }
    if(type==='Array'){
      fields(['entries']);const entries=readArray(node.entries),array:unknown[]=[];graph.set(idNumber,array);
      for(const entry of entries){
        if(entry&&typeof entry==='object'&&!Array.isArray(entry)){
          const item=entry as Record<string,unknown>;
          if(item.$type==='ArrayHole'&&Object.keys(item).length===1){array.length++;continue;}
        }
        array.push(decode(entry,depth+1));
      }
      return array;
    }
    if(type==='Object'){
      fields(['entries']);const object:Record<string,unknown>={};graph.set(idNumber,object);const keys=new Set<string>();
      for(const pair of readArray(node.entries)){
        const entry=readArray(pair);if(entry.length!==2||typeof entry[0]!=='string'||keys.has(entry[0]))throw fail('INVALID_OBJECT');
        keys.add(entry[0]);Object.defineProperty(object,entry[0],{value:decode(entry[1],depth+1),writable:true,enumerable:true,configurable:true});
      }
      return object;
    }
    if(type==='Map'){
      fields(['entries']);const map=new Map<unknown,unknown>();graph.set(idNumber,map);
      for(const pair of readArray(node.entries)){const entry=readArray(pair);if(entry.length!==2)throw fail('INVALID_MAP');map.set(decode(entry[0],depth+1),decode(entry[1],depth+1));}
      return map;
    }
    if(type==='Set'){
      fields(['entries']);const set=new Set<unknown>();graph.set(idNumber,set);for(const entry of readArray(node.entries))set.add(decode(entry,depth+1));return set;
    }
    if(type==='DataView'||type==='TypedArray'){
      fields(type==='DataView'?['constructor','buffer','byteOffset','byteLength']:['constructor','buffer','byteOffset','length']);
      if(typeof node.constructor!=='string'||!Number.isSafeInteger(node.byteOffset)||!Number.isSafeInteger(type==='DataView'?node.byteLength:node.length))throw fail('INVALID_VIEW');
      const buffer=decode(node.buffer,depth+1);if(!(buffer instanceof ArrayBuffer))throw fail('INVALID_VIEW');
      const Constructor=type==='DataView'?DataView:Object.hasOwn(typedArrays,node.constructor)?typedArrays[node.constructor]:undefined;if(!Constructor)throw fail('INVALID_VIEW');
      try{
        const view=type==='DataView'?new DataView(buffer,node.byteOffset as number,node.byteLength as number):new Constructor(buffer,node.byteOffset as number,node.length as number);
        graph.set(idNumber,view);return view;
      }catch{throw fail('INVALID_VIEW');}
    }
    throw fail('UNKNOWN_NODE_TYPE');
  };
  return decode(encoded);
}

function existingDatabase(name: string, version: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    // The catalog is checked before this function. If the database disappeared
    // in the meantime, abort the versionchange transaction instead of creating it.
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = () => { try { request.transaction?.abort(); } catch { /* already aborted */ } };
    request.onsuccess = () => {
      if (settled) { request.result.close(); return; }
      settled = true;
      if (request.result.version !== version) {
        request.result.close();
        reject(fail('VERSION_CHANGED'));
        return;
      }
      resolve(request.result);
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      reject(fail(request.error?.name === 'VersionError' ? 'VERSION_CHANGED' : 'OPEN'));
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(fail('OPEN_BLOCKED'));
    };
  });
}

function readStores(db: IDBDatabase, budget: Budget): Promise<{
  name: string;
  keyPath: string | string[] | null;
  autoIncrement: boolean;
  indexes: {name: string; keyPath: string | string[]; unique: boolean; multiEntry: boolean}[];
  rows: {key: IDBValidKey; value: unknown}[];
}[]> {
  const names = [...db.objectStoreNames].sort();
  if (!names.length) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, 'readonly');
    const result = names.map(name => {
      const store = tx.objectStore(name);
      return {
        name,
        keyPath: store.keyPath as string | string[] | null,
        autoIncrement: store.autoIncrement,
        indexes: [...store.indexNames].sort().map(indexName => {
          const index = store.index(indexName);
          return {name: index.name, keyPath: index.keyPath as string | string[], unique: index.unique, multiEntry: index.multiEntry};
        }),
        rows: [] as {key: IDBValidKey; value: unknown}[],
      };
    });
    let readError: unknown;
    tx.onabort = tx.onerror = () => reject(readError ?? fail('READ'));
    tx.oncomplete = () => resolve(result);
    names.forEach((name, index) => {
      const request = tx.objectStore(name).openCursor();
      request.onerror = () => { try { tx.abort(); } catch { /* already aborted */ } };
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          try {
            // Account for the row before retaining it. This upper-bound estimate
            // includes base64 expansion and graph/reference tags for binary data.
            budget.reserve(estimateCloneSize(cursor.primaryKey) + estimateCloneSize(cursor.value) + 32);
            result[index]!.rows.push({key: cursor.primaryKey, value: cursor.value});
            cursor.continue();
          } catch (error) {
            readError = error;
            try { tx.abort(); } catch { /* already aborted */ }
          }
        }
      };
    });
  });
}

/**
 * Serialize existing app IndexedDB databases without modifying them.
 * `indexedDB.databases()` is required; there is deliberately no probing fallback.
 */
export async function serializeIndexedDbSnapshot(options: {maxBytes?: number; now?: () => Date} = {}): Promise<Uint8Array> {
  const maxBytes = options.maxBytes ?? SNAPSHOT_DEFAULT_MAX_BYTES;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1024) throw fail('INVALID_LIMIT');
  if (typeof indexedDB.databases !== 'function') throw fail('ENUMERATION_UNSUPPORTED');
  const catalog = await indexedDB.databases();
  const present = new Map((catalog ?? []).filter(entry => entry.name && (SNAPSHOT_DATABASES as readonly string[]).includes(entry.name))
    .map(entry => [entry.name!, entry.version]));
  const budget = new Budget(maxBytes);
  const databases: SnapshotDatabase[] = [];
  for (const name of SNAPSHOT_DATABASES) {
    const version = present.get(name);
    if (version === undefined) continue;
    if (!Number.isSafeInteger(version) || version < 1) throw fail('INVALID_DATABASE_VERSION');
    const db = await existingDatabase(name, version);
    try {
      const sourceStores = await readStores(db, budget);
      const stores: SnapshotStore[] = [];
      for (const source of sourceStores) {
        const records: SnapshotStore['records'] = [];
        for (const row of source.rows) {
          const entry = {
            key: await serializeSnapshotValue(row.key, maxBytes),
            value: await serializeSnapshotValue(row.value, maxBytes),
          };
          records.push(entry);
        }
        const definition = {name: source.name, keyPath: source.keyPath, autoIncrement: source.autoIncrement, indexes: source.indexes};
        const canonical = JSON.stringify({definition, records});
        stores.push({...definition, count: records.length, sha256: await digest(canonical), records});
      }
      databases.push({name, version, stores});
    } finally {
      db.close();
    }
  }
  const manifest: IndexedDbSnapshot['manifest'] = {
    format: SNAPSHOT_FORMAT,
    version: SNAPSHOT_FORMAT_VERSION,
    createdAt: (options.now?.() ?? new Date()).toISOString(),
    totalEncodedBytes: 0,
    databases: databases.map(db => ({name: db.name, version: db.version,
      stores: db.stores.map(store => ({name: store.name, count: store.count, sha256: store.sha256}))})),
  };
  const snapshot: IndexedDbSnapshot = {manifest, databases};
  const json = JSON.stringify(snapshot);
  let finalBytes = encoder.encode(json);
  if (finalBytes.byteLength > maxBytes) throw fail('SIZE_LIMIT');
  for (let attempt = 0; attempt < 4; attempt++) {
    manifest.totalEncodedBytes = finalBytes.byteLength;
    const next = encoder.encode(JSON.stringify(snapshot));
    if (next.byteLength > maxBytes) throw fail('SIZE_LIMIT');
    if (next.byteLength === finalBytes.byteLength) return next;
    finalBytes = next;
  }
  throw fail('MANIFEST_SIZE_UNSTABLE');
}

/** Validate snapshot framing, allowed database names, counts, byte length and per-store hashes. */
export async function verifyIndexedDbSnapshot(input: Uint8Array | string, maxBytes = SNAPSHOT_DEFAULT_MAX_BYTES): Promise<IndexedDbSnapshot> {
  const bytes = typeof input === 'string' ? encoder.encode(input) : input;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1024 || bytes.byteLength > maxBytes) throw fail('SIZE_LIMIT');
  let value: unknown;
  try { value = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw fail('INVALID_JSON'); }
  if (!value || typeof value !== 'object') throw fail('INVALID_SNAPSHOT');
  const snapshot = value as IndexedDbSnapshot;
  if (snapshot.manifest?.format !== SNAPSHOT_FORMAT || snapshot.manifest.version !== SNAPSHOT_FORMAT_VERSION ||
    !Array.isArray(snapshot.databases) || !Array.isArray(snapshot.manifest.databases)) throw fail('INVALID_MANIFEST');
  if (snapshot.manifest.totalEncodedBytes !== bytes.byteLength) throw fail('SIZE_MISMATCH');
  const allowed = new Set<string>(SNAPSHOT_DATABASES);
  const names = new Set<string>();
  const manifestNames = new Set<string>();
  for (const entry of snapshot.manifest.databases) {
    if (!entry || typeof entry.name !== 'string' || manifestNames.has(entry.name) || !Array.isArray(entry.stores)) throw fail('INVALID_MANIFEST');
    manifestNames.add(entry.name);
  }
  for (const db of snapshot.databases) {
    if (!allowed.has(db.name) || names.has(db.name) || !Number.isSafeInteger(db.version) || db.version < 1 || !Array.isArray(db.stores)) throw fail('INVALID_DATABASE');
    names.add(db.name);
    const manifestDb = snapshot.manifest.databases.find(entry => entry.name === db.name);
    if (!manifestDb || manifestDb.version !== db.version || !Array.isArray(manifestDb.stores) || manifestDb.stores.length !== db.stores.length) throw fail('INVALID_MANIFEST');
    const storeNames = new Set<string>();
    const manifestStoreNames = new Set<string>();
    for (const entry of manifestDb.stores) {
      if (!entry || typeof entry.name !== 'string' || manifestStoreNames.has(entry.name)) throw fail('INVALID_MANIFEST');
      manifestStoreNames.add(entry.name);
    }
    for (const store of db.stores) {
      if (typeof store.name !== 'string' || storeNames.has(store.name) || !Array.isArray(store.records) || store.count !== store.records.length ||
        !(store.keyPath === null || typeof store.keyPath === 'string' || Array.isArray(store.keyPath)) || typeof store.autoIncrement !== 'boolean' || !Array.isArray(store.indexes) ||
        typeof store.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(store.sha256)) throw fail('INVALID_STORE');
      storeNames.add(store.name);
      const manifestStore = manifestDb.stores.find(entry => entry.name === store.name);
      if (!manifestStore || manifestStore.count !== store.count || manifestStore.sha256 !== store.sha256) throw fail('INVALID_MANIFEST');
      const {name, keyPath, autoIncrement, indexes, records} = store;
      if (await digest(JSON.stringify({definition: {name, keyPath, autoIncrement, indexes}, records})) !== store.sha256) throw fail('CHECKSUM');
    }
  }
  if (snapshot.manifest.databases.length !== snapshot.databases.length) throw fail('INVALID_MANIFEST');
  return snapshot;
}
