import type {ComponentChildren} from 'preact';
import type {Lang,Theme} from '../core/types';
import {BrandMark,IconGear} from './icons';
import {ThemeToggle} from './ThemeToggle';

type Common={lang:Lang;theme:Theme;onTheme:(value:Theme)=>void;version:string;versionName?:string};
type Props=Common&(
  {variant:'popup';settingsLabel:string;openSettings:()=>void;children?:ComponentChildren}|
  {variant:'workspace';subtitle?:string;status?:ComponentChildren;onSettings:()=>void}|
  {variant:'utility';sectionLabel:string;links:readonly {label:string;href:string}[]}
);
/** Essential and Compact Pro share the popup shell; the workspace uses
 * the same identity and appearance control without a redundant settings button. */
export function AppHeader(props:Props){
  const toggle=<ThemeToggle lang={props.lang} theme={props.theme} onChange={props.onTheme}/>;
  const shortVersion=props.version.split('.').slice(0,2).join('.');
  const version=<span class="version-mark" aria-label={`${props.lang==='ru'?'Версия':'Version'} ${props.version}`} title={props.versionName}>{shortVersion}</span>;
  const brand=<div class="brand-row"><strong class="wordmark"><BrandMark/>Dowloaders</strong>{version}</div>;
  if(props.variant==='utility')return <header class="utility-head">
    {brand}
    <span class="utility-section muted">{props.sectionLabel}</span>
    <nav aria-label={props.lang==='ru'?'Инструменты':'Tools'} class="utility-nav">
      {props.links.map(link=><a class="link small" href={link.href} key={link.href}>{link.label}</a>)}
      {toggle}
    </nav>
  </header>;
  if(props.variant==='workspace')return <header class="opt-head">
    <div class="workspace-title">
      <BrandMark/><h1>Dowloaders{props.subtitle&&<span class="sr"> · {props.subtitle}</span>}</h1>{version}
    </div>
    {props.status}<div class="workspace-controls">{toggle}
      <button type="button" class="icon-btn" title={props.lang==='ru'?'Настройки':'Settings'} aria-label={props.lang==='ru'?'Настройки':'Settings'} onClick={props.onSettings}><IconGear/></button>
    </div>
  </header>;
  return <header class="head">
    <div class="head-top">
      {brand}
      <div class="head-actions">{toggle}
        <button type="button" class="icon-btn" title={props.settingsLabel} aria-label={props.settingsLabel} onClick={props.openSettings}><IconGear/></button>
      </div>
    </div>
    {props.children}
  </header>;
}
