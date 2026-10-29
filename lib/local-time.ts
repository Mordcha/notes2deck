// Account dates stay epoch milliseconds in the entitlement store. Callers omit
// `timeZone` so Intl uses the runtime zone: the browser's zone on the account page.

export const LOCAL_TIME_FORMAT: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
};

export function formatLocalTime(ms: number, locale = "en-US"): string {
  return new Date(ms).toLocaleString(locale, LOCAL_TIME_FORMAT);
}
