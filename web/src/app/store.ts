// localStorage with a memory fallback. Some hosts (for example a sandboxed preview) refuse storage; the app must still work, just without remembering.
const mem = new Map<string, string>();
export const store = {
  get(k: string): string | null { try { return localStorage.getItem(k); } catch { return mem.get(k) ?? null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { mem.set(k, v); } },
};
