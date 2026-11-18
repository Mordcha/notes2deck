// One Turnstile widget per container. api.render() on a node that already has a
// widget is rejected and the checkbox is replaced by "Verification failed".
// React strict mode and api.js's own pass both try that second render.

const LIVE = "data-n2d-turnstile-id";

export const TURNSTILE_LOAD_FAILURE = "Bot check didn't load. Reload the page or try another browser.";

export type TurnstileHost = {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  querySelector(selector: string): unknown;
  replaceChildren(): void;
  childElementCount: number;
};

const mounted = new WeakMap<object, string>();
const rendering = new WeakSet<object>();

export function turnstileWidgetId(el: TurnstileHost): string {
  return mounted.get(el) || el.getAttribute(LIVE) || "";
}

/** True when a second render() would hit a widget already on this node. */
export function turnstileHostTaken(el: TurnstileHost): boolean {
  if (rendering.has(el) || turnstileWidgetId(el)) return true;
  if (el.childElementCount > 0) return true;
  if (el.querySelector("iframe")) return true;
  return false;
}

/**
 * Call render() only when the node is empty. A taken node returns the widget
 * id already recorded there, or "" when the script rendered it and we have no id.
 */
export function renderTurnstileHost(el: TurnstileHost, render: () => string): string {
  if (turnstileHostTaken(el)) return turnstileWidgetId(el);
  rendering.add(el);
  try {
    const id = render();
    if (!id) return "";
    mounted.set(el, id);
    el.setAttribute(LIVE, id);
    return id;
  } finally {
    rendering.delete(el);
  }
}

export function releaseTurnstileHost(el: TurnstileHost, remove?: (id: string) => void) {
  const id = turnstileWidgetId(el);
  if (id && remove) {
    try { remove(id); } catch { /* already removed */ }
  }
  mounted.delete(el);
  el.removeAttribute(LIVE);
  el.replaceChildren();
}

export type TurnstileErrorRetry = {
  /** First failure may retry. The next failure is final until a token arrives. */
  onError(): "retry" | "failed";
  onSuccess(): void;
};

export function createTurnstileErrorRetry(): TurnstileErrorRetry {
  let used = false;
  return {
    onError() {
      if (used) return "failed";
      used = true;
      return "retry";
    },
    onSuccess() { used = false; },
  };
}

/**
 * One recovery after an error-callback. Reset the live widget, or render once
 * when this node has no widget id. Throws when that single retry cannot start.
 */
export function recoverTurnstileWidget(
  el: TurnstileHost,
  api: { reset: (id: string) => void; remove?: (id: string) => void },
  render: () => string,
): string {
  const id = turnstileWidgetId(el);
  if (id) {
    try {
      api.reset(id);
      return id;
    } catch { /* the widget id is stale; render once below */ }
  }
  releaseTurnstileHost(el, api.remove);
  const next = renderTurnstileHost(el, render);
  if (!next) throw new Error("turnstile-render");
  return next;
}

/** Run recover on the first error. Mark failed only when there is no retry left, or the retry throws. */
export function handleTurnstileError(retry: TurnstileErrorRetry, recover: () => void, fail: () => void): boolean {
  if (retry.onError() === "retry") {
    try {
      recover();
      return true;
    } catch { /* the retry itself failed */ }
  }
  fail();
  return true;
}
