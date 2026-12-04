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
/** Explicit theme control (half moon), separate from settings. */
export const IconTheme = () => (
  <svg class="i" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 3a9 9 0 1 0 9 9 9 9 0 0 0-9-9Z" />
    <path d="M12 3v18" />
  </svg>
);
export const IconDownload = P('M8 2v8M4.8 7.2 8 10.4l3.2-3.2M2.5 13.5h11');
export const IconCopy = () => (
  <svg class="i" viewBox="0 0 16 16" aria-hidden="true">
    <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
    <path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" />
  </svg>
);
