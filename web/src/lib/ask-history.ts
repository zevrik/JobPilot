/** Ask JobPilot keeps finished questions in sessionStorage: this tab only, one key per user. */
export const ASK_STORE_PREFIX = "jobpilot.ask.v1:";

/** Removes every saved Ask JobPilot conversation from this tab, so the next person to sign in cannot read them. */
export function clearAskHistory(storage?: Storage): void {
  try {
    // Inside the try: reading sessionStorage itself throws when the browser blocks storage.
    const store = storage ?? globalThis.sessionStorage;
    if (!store) return;
    for (let i = store.length - 1; i >= 0; i--) {
      const key = store.key(i);
      if (key?.startsWith("jobpilot.ask.")) store.removeItem(key);
    }
  } catch {
    // Storage blocked: nothing could have been saved either.
  }
}
