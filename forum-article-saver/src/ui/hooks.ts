import { watchAccent } from './accent';
import { useEffect, useLayoutEffect, useMemo, useState } from 'preact/hooks';
import { DEFAULT_SETTINGS, history as historyStore, loadSettings, saveSettings, watchSettings } from '../core/settings';
import { resolveLang, t, type Key } from '../core/i18n';
import { applyTheme } from '../core/theme';
import type { HistoryEntry, Lang, Settings } from '../core/types';

/** Настройки с автосохранением; тема и язык применяются сразу. */
export function useSettings() {
  const [s, setS] = useState<Settings | null>(null);
  useEffect(() => {
    let live=true,changed=false;
    const stop=watchSettings(value=>{changed=true;if(live)setS(value);});
    void loadSettings().then(value=>{if(live&&!changed)setS(value);},()=>{if(live&&!changed)setS(DEFAULT_SETTINGS);});
    return()=>{live=false;stop();};
  }, []);
  const lang: Lang = useMemo(() => resolveLang(s?.lang ?? 'auto'), [s?.lang]);
  // Preferences must match the rendered controls before paint, including
  // the prepared-files page opened immediately after changing settings.
  useLayoutEffect(() => {
    if (s) applyTheme(s.theme);
    document.documentElement.lang = lang;
  }, [s?.theme,lang]);
  useLayoutEffect(() => {
    if (s) return watchAccent(s);
  }, [s?.theme,s?.accent,s?.preset,s?.customAccent]);
  const replace = (next: Settings) => {
    setS(next);
    void saveSettings(next);
  };
  const patch = (p: Partial<Settings>) => s && replace({ ...s, ...p });
  const tr = (k: Key, v?: Record<string, string | number>) => t(lang, k, v);
  return { s, lang, patch, replace, tr };
}

/** История сохранений: живая, обновляется при любой записи (в том числе из другой вкладки). */
export function useHistoryState(limit=Infinity,enabled=true){
  const [state,setState]=useState<{entries:HistoryEntry[];status:'loading'|'ready'|'error'}>({entries:[],status:'loading'});
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    if(!enabled)return;
    let live=true,changed=false;
    setState(previous=>({...previous,status:'loading'}));
    const accept=(entries:HistoryEntry[])=>{if(live)setState({entries,status:'ready'});};
    const stop=historyStore.watch(value=>{changed=true;accept(value);});
    void historyStore.list().then(value=>{if(live&&!changed)accept(value);},()=>{if(live&&!changed)setState(previous=>({...previous,status:'error'}));});
    return()=>{live=false;stop();};
  },[enabled,revision]);
  return {entries:!enabled?[]:limit===Infinity?state.entries:state.entries.slice(0,limit),status:state.status,retry:()=>setRevision(v=>v+1)};
}
export function useHistory(limit=Infinity,enabled=true):HistoryEntry[]{
  return useHistoryState(limit,enabled).entries;
}

/** Кнопка с подтверждением: первое нажатие «взводит» её на 3 секунды. */
export function useConfirm(ms = 3000): [boolean, () => boolean] {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), ms);
    return () => clearTimeout(id);
  }, [armed]);
  return [armed, () => {
    if (!armed) {
      setArmed(true);
      return false;
    }
    setArmed(false);
    return true;
  }];
}

export {fmtWhen} from './format-time';
