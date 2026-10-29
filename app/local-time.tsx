"use client";

// `React` stays in scope so the unit suite can render this file with the classic JSX transform.
import React, { useSyncExternalStore } from "react";
import { formatLocalTime } from "@/lib/local-time";

// The snapshot only flips between the server placeholder and the browser zone.
const subscribe = () => () => {};
const onClient = () => true;
const onServer = () => false;

// Server HTML and the hydration pass both render the placeholder. The browser
// zone is applied on the next client render, so a UTC string never shows up.
export function LocalTime({ ms }: { ms: number }) {
  const ready = useSyncExternalStore(subscribe, onClient, onServer);
  return (
    <time dateTime={new Date(ms).toISOString()} suppressHydrationWarning>
      {ready ? formatLocalTime(ms) : "…"}
    </time>
  );
}
