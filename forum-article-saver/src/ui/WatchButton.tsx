import { useState, useEffect } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { WATCH_PREFIX, watchTarget, watchOrigins, type Product } from '../core/price-watch';

export function WatchButton({product,ru}:{product:Product;ru:boolean}) {
  const target = watchTarget(product.url);
  const [added,setAdded] = useState(false);
  const [error,setError] = useState('');
  const [saved,setSaved] = useState(false);
  useEffect(() => {
    if (!target) return;
    let active = true;
    setSaved(false);
    const k = WATCH_PREFIX + target.id;
    const refresh = () => { void browser.storage.local.get(k).then(v => { if (active) setAdded(!!v[k]); }); };
    refresh();
    browser.storage.local.onChanged.addListener(refresh);
    return () => { active=false; browser.storage.local.onChanged.removeListener(refresh); };
  },[target?.id]);
  if (!target) return null;
  async function save(action:'add'|'snapshot') {
    try {
      if (!await browser.permissions.request({origins:watchOrigins(target!.url)})) {
        throw Error(ru?'Нужен доступ к площадке для фоновой проверки':'Site access is required for background checks');
      }
      const result = await browser.runtime.sendMessage({type:'price-watch',action,product});
      if (!result?.ok) throw Error(result?.error || 'Storage error');
      setError(''); setAdded(true); setSaved(action==='snapshot');
    } catch (e) { setError(String(e)); }
  }
  return <div>{!added&&<p class="muted small">{ru?'Проверки используют условия текущего браузера. На Android нужна открытая карточка.':'Checks use the current browser terms. Android requires an open product card.'}</p>}<button class="btn sm" onClick={()=>added
    ? void browser.tabs.create({url:browser.runtime.getURL('/options.html')+'#monitor'})
     : void save('add')}>{added ? (ru?'Открыть мониторинг':'Open price watch') : (ru?'Следить за ценой':'Track price')}</button>
    {added && <button class="btn sm" disabled={saved} onClick={()=>void save('snapshot')}>
      {saved ? (ru?'Замер сохранён':'Observation saved') : (ru?'Сохранить цену из вкладки':'Save displayed price')}</button>}
    {error && <p role="alert">{error}</p>}</div>;
}
