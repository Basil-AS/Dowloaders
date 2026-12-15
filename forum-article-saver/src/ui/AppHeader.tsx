import type {ComponentChildren} from 'preact';
import type {Lang,Theme} from '../core/types';
import {BrandMark,IconGear} from './icons';
import {ThemeToggle} from './ThemeToggle';

type Common={lang:Lang;theme:Theme;onTheme:(value:Theme)=>void};
type Props=Common&(
  {variant:'popup';settingsLabel:string;openSettings:()=>void;children?:ComponentChildren}|
  {variant:'workspace';subtitle?:string;status?:ComponentChildren}|
  {variant:'utility';sectionLabel:string;links:readonly {label:string;href:string}[]}
);
/** Essential and Compact Pro share the popup shell; the workspace uses
 * the same identity and appearance control without a redundant settings button. */
export function AppHeader(props:Props){
  const toggle=<ThemeToggle lang={props.lang} theme={props.theme} onChange={props.onTheme}/>;
  if(props.variant==='utility')return <header class="utility-head">
    <strong class="wordmark"><BrandMark/>Dowloaders</strong>
    <span class="utility-section muted">{props.sectionLabel}</span>
    <nav aria-label={props.lang==='ru'?'Инструменты':'Tools'} class="utility-nav">
      {props.links.map(link=><a class="link small" href={link.href} key={link.href}>{link.label}</a>)}
      {toggle}
    </nav>
  </header>;
  if(props.variant==='workspace')return <header class="opt-head">
    <div class="workspace-title">
      <BrandMark/><h1>Dowloaders{props.subtitle&&<span class="sr"> · {props.subtitle}</span>}</h1>
    </div>
    {props.status}{toggle}
  </header>;
  return <header class="head">
    <div class="head-top">
      <strong class="wordmark"><BrandMark/>Dowloaders</strong>
      <div class="head-actions">{toggle}
        <button type="button" class="icon-btn" title={props.settingsLabel} aria-label={props.settingsLabel} onClick={props.openSettings}><IconGear/></button>
      </div>
    </div>
    {props.children}
  </header>;
}
