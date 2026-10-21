// Minimal Auth.js adapter on the shared store: enough for email magic links with JWT sessions.
import type { Adapter, AdapterUser, VerificationToken } from "next-auth/adapters";
import { store } from "./store";

const uKey = (id: string) => `user:${id}`, eKey = (e: string) => `user-email:${e.toLowerCase()}`;
export function StoreAdapter(): Adapter {
  return {
    async createUser(u) {
      const user = { ...u, id: crypto.randomUUID(), email: u.email.toLowerCase() } as AdapterUser;
      await store.set(uKey(user.id), user); await store.set(eKey(user.email), user.id); return user;
    },
    async getUser(id) { return store.get<AdapterUser>(uKey(id)); },
    async getUserByEmail(email) { const id = await store.get<string>(eKey(email)); return id ? store.get<AdapterUser>(uKey(id)) : null; },
    async getUserByAccount() { return null; },
    async updateUser(u) { const cur = (await store.get<AdapterUser>(uKey(u.id!)))!; const n = { ...cur, ...u } as AdapterUser; await store.set(uKey(n.id), n); return n; },
    async linkAccount() { return undefined; },
    async createVerificationToken(t) {
      const ttl = Math.ceil((+new Date(t.expires) - Date.now()) / 1000);
      if (ttl <= 0) return null;
      await store.set(`vt:${t.identifier}:${t.token}`, t, ttl);
      return t;
    },
    async useVerificationToken({ identifier, token }) {
      const k = `vt:${identifier}:${token}`; const t = await store.get<VerificationToken>(k);
      if (!t) return null;
      await store.del(k);
      const expires = new Date(t.expires);
      if (!(expires.getTime() > Date.now())) return null;
      return { ...t, expires };
    },
  };
}
