import type { ReactNode } from "react";

// Small accent icons in the logo's style: indigo line art on a soft indigo tile,
// the same 24px grid, 1.75 stroke and round caps as the guide card icons.
export type IconName = "paste" | "note" | "download" | "lines" | "docs" | "mail";

const PATHS: Record<IconName, ReactNode> = {
  // clipboard with text lines: paste your notes
  paste: <><rect x="5" y="4.5" width="14" height="16.5" rx="2" /><path d="M9 3h6v3H9z" /><path d="M8.5 11h7M8.5 14.5h5" /></>,
  // a line of notes turning into one card: the logo's "2" arrow motif
  note: <><path d="M3 12h7" /><path d="M8 9.5l2.5 2.5L8 14.5" /><rect x="13" y="6" width="8" height="12" rx="1.75" /><path d="M15.5 10h3M15.5 13.5h3" /></>,
  // download into a tray: the .apkg
  download: <><path d="M12 4v10" /><path d="M8 10.5l4 4 4-4" /><path d="M4.5 15.5v3a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-3" /></>,
  // two rounded bars, like the logo's deck lines: pasted text
  lines: <><path d="M5 7h14M5 11.5h14M5 16h9" /></>,
  // stacked documents: full docs and uploads
  docs: <><path d="M8 3.5h6.5l4 4V18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z" /><path d="M14.5 3.5V7.5h4" /><path d="M4 7v13a1 1 0 0 0 1 1h10" /></>,
  // envelope: contact
  mail: <><rect x="3.5" y="5.5" width="17" height="13" rx="2" /><path d="M4 7l8 6 8-6" /></>,
};

export default function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <span className="icon-tile" aria-hidden="true"><svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" focusable="false">{PATHS[name]}</svg></span>;
}
