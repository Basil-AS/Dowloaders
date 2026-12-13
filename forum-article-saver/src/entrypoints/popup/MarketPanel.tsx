import type { Lang } from '../../core/types';
import { marketplaces, type MarketId } from '../../core/marketplaces';
import { OzonPanel } from './OzonPanel';
import { AliPanel } from './AliPanel';
import { WbPanel } from './WbPanel';

type Format = 'md'|'json';
const panels = {ozon:OzonPanel, ali:AliPanel, wb:WbPanel};
export function MarketPanel({id,lang,format,onFormat,tabId}: {
  id:MarketId; lang:Lang; format:Format; onFormat:(format:Format)=>void; tabId:number|null|undefined;
}) {
  const Panel = panels[id];
  const ru = lang==='ru';
  return <section class="controls market-panel" aria-label={marketplaces[id].label}>
    <header class="market-heading">
      <label for={id+'-format'}>{ru?'Формат файла':'File format'}</label>
      <select class="field" id={id+'-format'} value={format}
        onChange={e=>onFormat(e.currentTarget.value==='json'?'json':'md')}>
        <option value="md">Markdown</option><option value="json">JSON</option>
      </select>
    </header>
    <Panel tabId={tabId} lang={lang} format={format} onFormat={onFormat}/>
  </section>;
}
