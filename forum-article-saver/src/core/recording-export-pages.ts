import type {RecordingCollection,RecordingValue} from './recording-store';
import type {createWorkBudget} from './cooperative-work';

/** Shared bounded scan for provider metadata and Markdown serialization.
 * The storage iterator verifies its revision before each page and at end. */
export async function scanRecording<M extends RecordingValue,T>(collection:RecordingCollection<M,T>,visit:(row:T)=>void,budget:ReturnType<typeof createWorkBudget>){
  let count=0;
  for await(const page of collection.pages())for(const row of page){
    if(count++>=collection.count)throw Error('JSON_COLLECTION_COUNT');
    visit(row);
    const pause=budget.checkpoint();if(pause)await pause;
  }
  if(count!==collection.count)throw Error('JSON_COLLECTION_COUNT');
}


export async function* mapRecordingPages<M extends RecordingValue,T,R>(collection:RecordingCollection<M,T>,project:(row:T)=>R){
  for await(const page of collection.pages())yield page.map(project);
}
