// Branchement des modules sur les API du navigateur (Chrome, Edge, Firefox).
import { createAuth } from './auth.js';
import { createRotationManager } from './rotation.js';
import { createEntryStore } from './sync.js';
import { createVaultState } from './vault-state.js';

export const api = globalThis.browser ?? globalThis.chrome;
export const LOCK_ALARM = 'verrou';
export const SYNC_ALARM = 'synchro';
export const K_SYNC_STATUS = 'synchro';

export function area(storageArea) {
  return {
    get: async (k) => (await storageArea.get(k))[k],
    set: (k, v) => storageArea.set({ [k]: v }),
    /** Plusieurs clés en une seule écriture. */
    setMany: (obj) => storageArea.set(obj),
    remove: (k) => storageArea.remove(k),
  };
}

export const localArea = () => area(api.storage.local);

export function extensionVault() {
  return createVaultState({
    local: localArea(),
    session: area(api.storage.session),
    schedule: (when) => {
      if (when === null) api.alarms.clear(LOCK_ALARM);
      else api.alarms.create(LOCK_ALARM, { when });
    },
  });
}

export const entryStore = () => createEntryStore(localArea());

export const extensionRotation = (vault = extensionVault()) =>
  createRotationManager({ local: localArea(), vault, store: entryStore() });

/**
 * Déverrouille, puis, avec la même phrase (docs/FORMAT.md §8) : récupère la nouvelle clé si elle a été renouvelée
 * ailleurs pendant la période de transition ; sinon, si le renouvellement mensuel est dû et que l'appareil est à jour
 * avec le lab, renouvelle la clé (rotation douce). Rend vrai si la clé a changé. Un échec ne bloque pas l'ouverture.
 */
export async function unlockAndCatchUp(vault, passphrase) {
  await vault.unlock(passphrase);
  const rotation = extensionRotation(vault);
  try {
    if ((await rotation.state()).received?.passage) {
      await rotation.adopt(passphrase);
    } else {
      if (!(await rotation.due())) return false;
      const s = await ask('synchroniser', { wait: true }); // tout ce que le lab connaît doit être ici
      if (s.skipped || !(await rotation.due())) return false;
      await rotation.start({ mode: 'douce', passphrase });
    }
  } catch {
    return false; // l'état (appareil en retard, erreur de synchronisation) reste affiché sur la page du coffre
  }
  await ask('cle_changee').catch(() => {});
  return true;
}

export function extensionAuth(vault = extensionVault()) {
  return createAuth({
    vaultKey: () => vault.peekKey(),
    local: localArea(),
    session: area(api.storage.session),
    fetch: (...a) => globalThis.fetch(...a),
    identity: {
      redirectUrl: () => api.identity.getRedirectURL(),
      launch: (url, interactive) => api.identity.launchWebAuthFlow({ url, interactive }),
    },
  });
}

/** Message vers le processus de fond ; rend la réponse ou lève une erreur au message fixe. */
export async function ask(type, payload = {}) {
  const r = await api.runtime.sendMessage({ type, ...payload });
  if (!r?.ok) {
    const e = new Error(r?.message || 'Une erreur inattendue est survenue.');
    e.code = r?.code;
    e.userMessage = true;
    throw e;
  }
  return r;
}

export function keyFileName(keyFile, suffix = '') {
  return `coffre-du-lab-${keyFile.key_id.slice(0, 6)}${suffix}.coffre-cle`;
}
