import type { GitHubApi } from './api';

export interface GitTreeEntry {
  path:string;
  type:string;
  sha:string;
  size?:number;
  mode?:string;
}
interface GitTreeResponse {
  tree:GitTreeEntry[];
  truncated?:boolean;
}

const MAX_TREE_ENTRIES=300_000;
const MAX_TREE_CALLS=5000;

/** GitHub's recursive tree API is silently truncated for large repositories.
 * Fall back to walking individual subtrees at pinned commit SHA. On any
 * missed page or resource cap throw instead of publishing an incomplete tree.
 */
export async function getCompleteGitTree(
  api:GitHubApi, owner:string, repo:string, sha:string,
):Promise<GitTreeEntry[]> {
  const base='/repos/'+encodeURIComponent(owner)+'/'+encodeURIComponent(repo)+'/git/trees/';
  const initial=(await api.get<GitTreeResponse>(base+encodeURIComponent(sha)+'?recursive=1')).data;
  if(!initial.truncated){
    if(!Array.isArray(initial.tree))throw new Error('GitHub returned an invalid tree');
    return initial.tree;
  }

  const queue:{sha:string;prefix:string;depth:number}[]=[{sha,prefix:'',depth:0}];
  const result:GitTreeEntry[]=[];
  const visited=new Set<string>();
  let calls=0;
  while(queue.length){
    if(++calls>MAX_TREE_CALLS)
      throw new Error('GitHub tree exceeds the safe traversal budget; select a smaller folder.');
    const node=queue.shift()!;
    if(node.depth>80)throw new Error('GitHub tree depth exceeds the safe limit.');
    if(visited.has(node.prefix))throw new Error('GitHub returned a recursive directory tree.');
    visited.add(node.prefix);
    const data=(await api.get<GitTreeResponse>(base+encodeURIComponent(node.sha))).data;
    if(data.truncated || !Array.isArray(data.tree))
      throw new Error('GitHub truncated a directory tree; full export cannot be guaranteed.');
    for(const entry of data.tree){
      if(!entry.path||!entry.sha||entry.path.split('/').some(part=>part==='.'||part==='..'||!part)||entry.path.startsWith('/'))
        throw new Error('GitHub returned an unsafe path');
      const path=node.prefix+entry.path;
      const item={...entry,path};
      result.push(item);
      if(result.length>MAX_TREE_ENTRIES)
        throw new Error('Repository tree too large; select a smaller folder.');
      if(entry.type==='tree')queue.push({
        sha:entry.sha,prefix:path+'/',depth:node.depth+1,
      });
    }
  }
  return result;
}
