// One unused Turnstile token. Tokens are single-use and expire after 5 minutes.
// A click must wait for a fresh token instead of posting the empty string the widget
// starts with, and must never send a token that was already handed to the server.

const BOT_CHECK = "Please complete the bot check and try again.";

type Waiter = {
  resolve: (token: string) => void;
  reject: (err: Error) => void;
};

export type TurnstileTokens = {
  set(token: string): void;
  clear(): void;
  fail(): void;
  arm(): void;
  take(timeoutMs: number): Promise<string>;
};

export function createTurnstileTokens(): TurnstileTokens {
  let fresh: string | null = null;
  let failed = false;
  const spent = new Set<string>();
  const waiters: Waiter[] = [];

  function deliver(token: string) {
    const waiter = waiters.shift();
    if (waiter) {
      spent.add(token);
      fresh = null;
      waiter.resolve(token);
      return;
    }
    fresh = token;
  }

  return {
    set(token: string) {
      if (!token || spent.has(token)) return;
      failed = false;
      deliver(token);
    },
    clear() {
      fresh = null;
    },
    fail() {
      fresh = null;
      failed = true;
      const pending = waiters.splice(0);
      for (const waiter of pending) waiter.reject(new Error("turnstile"));
    },
    arm() {
      failed = false;
    },
    take(timeoutMs: number) {
      if (fresh && !spent.has(fresh)) {
        const token = fresh;
        fresh = null;
        spent.add(token);
        return Promise.resolve(token);
      }
      if (failed) return Promise.reject(new Error("turnstile"));
      return new Promise<string>((resolve, reject) => {
        const waiter: Waiter = { resolve, reject };
        const timer = setTimeout(() => {
          const i = waiters.indexOf(waiter);
          if (i >= 0) waiters.splice(i, 1);
          reject(new Error("turnstile"));
        }, timeoutMs);
        waiter.resolve = (token) => { clearTimeout(timer); resolve(token); };
        waiter.reject = (err) => { clearTimeout(timer); reject(err); };
        waiters.push(waiter);
      });
    },
  };
}

/** Token for this click. If the widget has not resolved, or it is sitting on "Verification failed", wait (and reset once) instead of posting an empty token. */
export async function freshTurnstileToken(box: TurnstileTokens, reset: () => void, timeoutMs = 20_000): Promise<string> {
  try {
    return await box.take(timeoutMs);
  } catch {
    box.arm();
    reset();
    try {
      return await box.take(timeoutMs);
    } catch {
      throw new Error(BOT_CHECK);
    }
  }
}
