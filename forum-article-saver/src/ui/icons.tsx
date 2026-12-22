import {
  ChartNoAxesCombined,
  Download,
  Files,
  Folder,
  History,
  LayoutDashboard,
  ListTodo,
  Network,
  Palette,
  Puzzle,
  Settings2,
  Sparkles,
} from 'lucide-preact';

/** Lucide navigation glyphs used by the workspace and diagnostic screens. */
export const WorkspaceIcons = {
  overview: LayoutDashboard,
  integrations: Puzzle,
  collections: Folder,
  tasks: ListTodo,
  monitor: ChartNoAxesCombined,
  prompts: Sparkles,
  history: History,
  files: Files,
  downloads: Download,
  appearance: Palette,
  settings: Settings2,
  diagnostics: Network,
} as const;
export type WorkspaceIconName = keyof typeof WorkspaceIcons;

const P = (d: string) => () => (
  <svg class="i" viewBox="0 0 16 16" aria-hidden="true">
    <path d={d} />
  </svg>
);

/** Settings sliders: unlike a sun icon, this is not confused with theme. */
export const IconGear = () => (
  <svg class="i" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 3v7M4 14v7M12 3v3M12 10v11M20 3v11M20 18v3" />
    <path d="M2 14h4M10 10h4M18 18h4" />
  </svg>
);
export const IconMoon = () => (
  <svg class="i" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M20.9 13A9 9 0 0 1 11 3.1a9 9 0 1 0 9.9 9.9Z" />
  </svg>
);
export const IconSun = () => (
  <svg class="i" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="4.5" />
    <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
  </svg>
);
export const IconSparkles = () => (
  <svg class="i" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M10 4c1 6 2 8 8 9-6 1-7 3-8 9-1-6-2-8-8-9 6-1 7-3 8-9Z M18 2v6m-3-3h6m-1 12v4m-2-2h4" />
  </svg>
);
export const IconDownload = P('M8 2v8M4.8 7.2 8 10.4l3.2-3.2M2.5 13.5h11');
export const IconUpload = P('M8 10.5v-8M4.8 5.7 8 2.5l3.2 3.2M2.5 13.5h11');
export const IconCopy = () => (
  <svg class="i" viewBox="0 0 16 16" aria-hidden="true">
    <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
    <path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" />
  </svg>
);
export const IconTasks = () => (
  <svg class="i" viewBox="0 0 16 16" aria-hidden="true">
    <path d="m2 3.5 1 1 2-2M7 3.5h7M2 8l1 1 2-2m2 1h7m-12 5 1 1 2-2m2 1h7" />
  </svg>
);
export const IconHistory = () => (
  <svg class="i" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M2 4.5V1.8M2 4.5h2.7M2.4 4.7A6 6 0 1 1 2 9m6-5v4l2.5 1.5" />
  </svg>
);
export const IconCheckCircle = () => (
  <svg class="i" viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="6" />
    <path d="m5.5 8 1.7 1.7 3.4-3.5" />
  </svg>
);
export const IconPause = P('M5 3.5v9M11 3.5v9');
export const IconPlay = P('M5 3.5 12.5 8 5 12.5z');
export const IconStop = P('M4 4h8v8H4z');

export const BrandMark=()=><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M2 7 12 2l10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5"/></svg>;
