// Connexion au lab : configuration (storage.local), jetons en storage.session, et une copie CHIFFRÉE par la
// clé du coffre en storage.local (comme l'application Android) : après un redémarrage du navigateur, le
// déverrouillage suffit à reprendre la synchronisation ; coffre verrouillé, cette copie est illisible.
import { fromB64u, toB64u } from './base64.js';
import { CoffreError } from './crypto.js';
import { labEndpoints, normalizeLabUrl } from './lab-config.js';
import { authorizeUrl, exchangeCode, parseCallback, pkcePair, randomToken, refreshTokens } from './oidc.js';

export const K_LAB = 'lab';
export const S_TOKENS = 'jetons';
export const K_SEALED = 'jetons_scelles';
const SEAL_FORMAT = 'coffre-navigateur/jetons';

/**
 * @param {{ local, session, identity: { redirectUrl: () => string, launch: (url, interactive) => Promise<string> },
 *           fetch: Function, now?: () => number, vaultKey?: () => Promise<{ key: CryptoKey, keyId: string } | null> }} deps
 * `vaultKey` : clé du coffre ouvert SANS repousser le verrouillage (peekKey), ou null.
 */
export function createAuth({ local, session, identity, fetch: fetchFn, now = () => Date.now(), vaultKey = async () => null }) {
  const enc = new TextEncoder();
  const aad = (keyId) => enc.encode(`${SEAL_FORMAT}|1|${keyId}`);

  /** Copie chiffrée (AES-GCM, IV neuf, données associées liées au coffre) ; rien si le coffre est verrouillé. */
  async function seal(t) {
    const k = await vaultKey();
    if (!k) return;
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const ct = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(k.keyId) }, k.key, enc.encode(JSON.stringify(t)));
    await local.set(K_SEALED, { key_id: k.keyId, iv: toB64u(iv), ct: toB64u(ct) });
  }

  async function unseal() {
    const s = await local.get(K_SEALED);
    const k = s && await vaultKey();
    if (!k || s.key_id !== k.keyId) return null;
    try {
      const plain = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromB64u(s.iv), additionalData: aad(k.keyId) }, k.key, fromB64u(s.ct),
      );
      return JSON.parse(new TextDecoder().decode(plain));
    } catch {
      return null;
    }
  }

  /** Jetons courants : en mémoire de session, sinon la copie scellée (remise en session). */
  async function current() {
    const t = await session.get(S_TOKENS);
    if (t) return t;
    const u = await unseal();
    if (u) await session.set(S_TOKENS, u);
    return u;
  }

  async function store(t) {
    await session.set(S_TOKENS, t);
    await seal(t);
  }

  async function forget() {
    await session.remove(S_TOKENS);
    await local.remove(K_SEALED);
  }

  async function config() {
    return (await local.get(K_LAB)) || null;
  }

  async function endpoints() {
    const c = await config();
    if (!c?.origin) throw new CoffreError('reglage', 'Indiquez d\'abord l\'adresse du lab.');
    return labEndpoints(c);
  }

  async function login(interactive) {
    const ep = await endpoints();
    const redirectUri = identity.redirectUrl();
    const { verifier, challenge } = await pkcePair();
    const state = randomToken(16);
    let back;
    try {
      back = await identity.launch(
        authorizeUrl(ep, { redirectUri, state, challenge, prompt: interactive ? undefined : 'none' }), interactive,
      );
    } catch {
      throw new CoffreError('connexion_requise', interactive
        ? 'La fenêtre de connexion a été fermée ou n\'a pas pu s\'ouvrir.'
        : 'Connectez-vous au lab.');
    }
    const code = parseCallback(back, { redirectUri, state });
    const tokens = await exchangeCode(fetchFn, ep, { code, verifier, redirectUri, now: now() });
    await store(tokens);
    return tokens.access;
  }

  return {
    config,
    endpoints,
    redirectUrl: () => identity.redirectUrl(),

    /** Change d'adresse : oublie jetons et nom d'espace. Rend l'origine normalisée. */
    async setLab(url, extra = {}) {
      const origin = normalizeLabUrl(url);
      await local.set(K_LAB, { ...(extra || {}), origin, username: null });
      await forget();
      return origin;
    },

    async setUsername(username) {
      const c = await config();
      await local.set(K_LAB, { ...c, username });
    },

    /** Connexion à la demande de l'utilisateur. */
    login: () => login(true),

    async connected() {
      const t = await current();
      return !!t && (t.expires > now() || t.refreshExpires > now());
    },

    /** Le coffre vient d'être (re)déverrouillé ou sa clé renouvelée : scelle les jetons de la session sous la clé actuelle. */
    async resealIfNeeded() {
      const t = await session.get(S_TOKENS);
      const s = await local.get(K_SEALED);
      const k = t && await vaultKey();
      // Pas encore scellés, ou scellés sous une clé du coffre qui a été renouvelée.
      if (k && (!s || s.key_id !== k.keyId)) await seal(t);
    },

    /** Jeton d'accès valable : en cache, rafraîchi, ou obtenu sans fenêtre (session Keycloak). */
    async token() {
      const t = await current();
      if (t && t.expires - 30_000 > now()) return t.access;
      if (t?.refresh && t.refreshExpires - 5_000 > now()) {
        try {
          const next = await refreshTokens(fetchFn, await endpoints(), t.refresh, now());
          await store(next);
          return next.access;
        } catch (e) {
          if (e.code === 'reseau') throw e;
        }
      }
      await forget();
      return login(false);
    },

    /** Le jeton d'accès en cache est refusé : le prochain token() rafraîchira (le refresh est gardé). */
    async invalidate() {
      const t = await current();
      if (t) await session.set(S_TOKENS, { ...t, expires: 0 });
    },

    /** Oublie les jetons de l'extension (la session Keycloak du navigateur n'est pas fermée). */
    async logout() {
      const t = await current();
      await forget();
      if (t?.refresh) {
        try {
          const ep = await endpoints();
          await fetchFn(`${ep.issuer}/protocol/openid-connect/revoke`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ client_id: ep.clientId, token: t.refresh, token_type_hint: 'refresh_token' }).toString(),
            credentials: 'omit',
          });
        } catch { /* au mieux */ }
      }
    },

    /** Retrait du coffre : la copie scellée (liée à ce coffre) n'a plus d'usage. */
    forget,
  };
}
