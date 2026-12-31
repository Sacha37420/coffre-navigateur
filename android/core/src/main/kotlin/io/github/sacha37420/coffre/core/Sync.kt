package io.github.sacha37420.coffre.core

import org.json.JSONObject
import java.time.Instant

/** Où l'application range le cache local : enveloppes chiffrées et suivi (jamais de clair). */
interface EntryFiles {
    fun load(): JSONObject?
    fun save(state: JSONObject)
}

/**
 * Cache local et synchronisation — même algorithme que src/lib/sync.js (docs/FORMAT.md §3-4).
 * État : { "entrees": { id: enveloppe }, "suivi": { id: { "seen": date|null, "dirty": bool } } }.
 */
class EntryStore(private val files: EntryFiles) {
    companion object {
        const val DIR = "coffre/v1"
        const val ENTRIES_PREFIX = "$DIR/entrees/"
        const val DESCRIPTOR_PATH = "$DIR/coffre.json"
        const val PASSAGE_PATH = "$DIR/passage.json"
        private val PATH_RE = Regex("^coffre/v1/entrees/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\\.bin$")
        fun entryPath(id: String) = "$ENTRIES_PREFIX$id.bin"
    }

    /** Rotation constatée sur le serveur, que l'appareil n'a pas encore (docs/FORMAT.md §8.3). `passage` nul : réimport. */
    class Late(val descriptor: JSONObject, val passage: JSONObject?) {
        fun toJson(): JSONObject = JSONObject().put("descriptor", descriptor).put("passage", passage ?: JSONObject.NULL)
        companion object {
            fun fromJson(j: JSONObject) = Late(j.getJSONObject("descriptor"), j.optJSONObject("passage"))
        }
    }

    /**
     * Compte rendu (nombres seulement), plus `descriptor` (vérifié, à retenir) ou `late` si l'appareil n'est plus à jour
     * (rien n'a alors été écrit sur le serveur) ; `alert` = "passage_suspect" si un passage inattendu a été supprimé.
     */
    class Report(val received: Int, val sent: Int, val restored: Int, val ignored: Int,
                 val descriptor: JSONObject? = null, val late: Late? = null, val alert: String? = null)

    class State(val envelopes: JSONObject, val track: JSONObject)

    @Synchronized
    fun load(): State {
        val j = files.load() ?: JSONObject()
        return State(j.optJSONObject("entrees") ?: JSONObject(), j.optJSONObject("suivi") ?: JSONObject())
    }

    @Synchronized
    fun save(s: State) = files.save(JSONObject().put("entrees", s.envelopes).put("suivi", s.track))

    private fun track(seen: String?, dirty: Boolean) = JSONObject().put("seen", seen ?: JSONObject.NULL).put("dirty", dirty)
    private fun JSONObject.seen(): String? = if (isNull("seen")) null else optString("seen")

    /** Chiffre et range une entrée ; elle partira à la prochaine synchronisation. */
    @Synchronized
    fun put(vault: CoffreCrypto.VaultKey, entry: JSONObject) {
        val s = load()
        val id = entry.getString("id")
        s.envelopes.put(id, CoffreCrypto.encryptEntry(vault, entry))
        s.track.put(id, track(s.track.optJSONObject(id)?.seen(), true))
        save(s)
    }

    /** Entrées lisibles (pierres tombales comprises) et nombre d'illisibles (jamais effacées). */
    @Synchronized
    fun decryptAll(vault: CoffreCrypto.VaultKey): Pair<List<JSONObject>, Int> {
        val s = load()
        val out = mutableListOf<JSONObject>()
        var unreadable = 0
        for (id in s.envelopes.keys()) {
            try { out.add(CoffreCrypto.decryptEntry(vault, s.envelopes.getJSONObject(id))) } catch (e: Exception) { unreadable++ }
        }
        return out to unreadable
    }

    /** Tout est à renvoyer (autre lab). */
    @Synchronized
    fun markAllDirty() {
        val s = load()
        for (id in s.envelopes.keys()) s.track.put(id, track(null, true))
        save(s)
    }

    @Synchronized
    fun clear() = files.save(JSONObject())

    private fun readEnvelope(text: String, keys: List<CoffreCrypto.VaultKey>, id: String): Triple<JSONObject, JSONObject, Boolean> {
        val env = JSONObject(text)
        if (env.optString("id") != id) throw CoffreException("entree_alteree", "Entrée illisible ou altérée.")
        val k = keys.firstOrNull { it.keyId == env.optString("key_id") }
            ?: throw CoffreException("autre_cle", "Cette entrée appartient à un autre coffre.")
        return Triple(env, CoffreCrypto.decryptEntry(k, env), k === keys[0])
    }

    /** Descripteur du serveur confronté à la clé de l'appareil (§8.3) : descripteur vérifié, ou `Late`. */
    private fun checkDescriptor(remote: RemoteFiles, ns: String, vault: CoffreCrypto.VaultKey, descriptor: JSONObject,
                                generation: Int, now: Instant): Pair<JSONObject?, Late?> {
        val text = remote.read(ns, DESCRIPTOR_PATH)
        if (text == null) {
            remote.write(ns, DESCRIPTOR_PATH, descriptor.toString())
            return CoffreCrypto.parseDescriptor(descriptor.toString()) to null
        }
        val d = CoffreCrypto.parseDescriptor(text)
        if (d.getString("key_id") != vault.keyId) {
            if (d.getInt("version") == 2 && d.getInt("generation") > generation) {
                var passage: JSONObject? = null
                if (d.getString("mode") == "douce" && d.getJSONObject("previous").getString("key_id") == vault.keyId
                    && d.getInt("generation") == generation + 1) {
                    val p = remote.read(ns, PASSAGE_PATH)?.let { try { CoffreCrypto.parsePassage(it) } catch (e: CoffreException) { null } }
                    if (p != null && p.getString("from") == vault.keyId && p.getString("to") == d.getString("key_id")
                        && p.getInt("generation") == d.getInt("generation") && CoffreCrypto.passageOpen(p, now)) passage = p
                }
                return null to Late(d, passage)
            }
            throw CoffreException("autre_cle", "Le coffre enregistré sur le lab utilise une autre clé que cet appareil : " +
                "réimportez le fichier de clé depuis un appareil à jour.")
        }
        CoffreCrypto.verifyDescriptor(vault.key, d)
        if (CoffreCrypto.generation(d) < generation) {
            throw CoffreException("serveur", "Le lab présente une ancienne version du coffre : synchronisation refusée.")
        }
        return d to null
    }

    /** Passage vu par un appareil à jour : supprimé à échéance ; supprimé et signalé (vrai) s'il est inattendu. */
    private fun tidyPassage(remote: RemoteFiles, ns: String, keyId: String, d: JSONObject, now: Instant): Boolean {
        if (d.getInt("version") != 2) return false
        val text = remote.read(ns, PASSAGE_PATH) ?: return false
        val p = try { CoffreCrypto.parsePassage(text) } catch (e: CoffreException) { null }
        val expected = p != null && d.getString("mode") == "douce" && p.getString("to") == keyId
            && p.getString("from") == d.getJSONObject("previous").getString("key_id") && p.getInt("generation") == d.getInt("generation")
        if (expected && CoffreCrypto.passageOpen(p!!, now)) return false
        remote.remove(ns, PASSAGE_PATH)
        return !expected
    }

    /**
     * Un passage de synchronisation (même algorithme que src/lib/sync.js). `generation` : génération retenue pour la
     * clé de l'appareil (docs/FORMAT.md §8.5).
     */
    @Synchronized
    fun synchronize(remote: RemoteFiles, ns: String, vault: CoffreCrypto.VaultKey, descriptor: JSONObject,
                    generation: Int = 0, now: Instant = Instant.now()): Report {
        var received = 0; var sent = 0; var restored = 0; var ignored = 0

        val (d, late) = checkDescriptor(remote, ns, vault, descriptor, generation, now)
        if (late != null) return Report(0, 0, 0, 0, late = late)
        d!!
        val previous = if (d.getInt("version") == 2) CoffreCrypto.openPrevious(vault.key, d) else null
        val alert = if (tidyPassage(remote, ns, vault.keyId, d, now)) "passage_suspect" else null
        val keys = listOfNotNull(vault, previous)

        val remoteMap = linkedMapOf<String, String?>()
        for (f in remote.list(ns, ENTRIES_PREFIX)) PATH_RE.find(f.path)?.let { remoteMap[it.groupValues[1]] = f.updated }

        val s = load()
        try {
            // 0. Restées sous la clé précédente dans le cache (rotation interrompue) : rechiffrées ici.
            if (previous != null) {
                for (id in s.envelopes.keys().asSequence().toList()) {
                    val env = s.envelopes.getJSONObject(id)
                    if (env.optString("key_id") != previous.keyId) continue
                    val e = try { CoffreCrypto.decryptEntry(previous, env) } catch (x: Exception) { continue }
                    s.envelopes.put(id, CoffreCrypto.encryptEntry(vault, e))
                    s.track.put(id, track(s.track.optJSONObject(id)?.seen(), true))
                }
            }

            // 1. Ce qui a changé sur le serveur.
            for ((id, rUpdated) in remoteMap) {
                val t = s.track.optJSONObject(id)
                if (t != null && t.seen() == rUpdated && rUpdated != null) continue
                val text = remote.read(ns, entryPath(id)) ?: continue
                val (env, entry, current) = try { readEnvelope(text, keys, id) } catch (e: Exception) { ignored++; continue }
                val local = s.envelopes.optJSONObject(id)?.let {
                    try { CoffreCrypto.decryptEntry(vault, it) } catch (e: Exception) { null }
                }
                if (local == null || entry.optString("updated") > local.optString("updated")) {
                    // Restée sous la clé précédente : rechiffrée par la clé en service, et renvoyée.
                    s.envelopes.put(id, if (current) env else CoffreCrypto.encryptEntry(vault, entry))
                    s.track.put(id, track(rUpdated, !current))
                    received++
                } else {
                    val dirty = entry.optString("updated") != local.optString("updated") || !current || (t?.optBoolean("dirty") ?: false)
                    s.track.put(id, track(rUpdated, dirty))
                }
            }

            // 2. Disparu du serveur sans pierre tombale : redéposé (jamais une enveloppe d'un autre coffre).
            for (id in s.envelopes.keys()) {
                if (s.envelopes.getJSONObject(id).optString("key_id") != vault.keyId) continue
                if (!remoteMap.containsKey(id) && s.track.optJSONObject(id)?.optBoolean("dirty") != true) {
                    s.track.put(id, track(null, true))
                    restored++
                }
            }
            save(s)

            // 3. Envoi des entrées nouvelles ou modifiées.
            for (id in s.track.keys().asSequence().toList()) {
                val t = s.track.getJSONObject(id)
                val env = s.envelopes.optJSONObject(id) ?: continue
                if (!t.optBoolean("dirty") || env.optString("key_id") != vault.keyId) continue
                val updated = remote.write(ns, entryPath(id), env.toString())
                s.track.put(id, track(updated, false))
                sent++
            }
        } finally {
            save(s)
        }
        return Report(received, sent, restored, ignored, descriptor = d, alert = alert)
    }

    /** Rechiffre tout le cache d'une clé vers une autre ; les illisibles sont perdues (rendues comptées). */
    @Synchronized
    fun rekey(from: CoffreCrypto.VaultKey?, to: CoffreCrypto.VaultKey): Int {
        val s = load()
        val envelopes = JSONObject()
        val tracks = JSONObject()
        var lost = 0
        for (id in s.envelopes.keys()) {
            val env = s.envelopes.getJSONObject(id)
            val k = listOfNotNull(to, from).firstOrNull { it.keyId == env.optString("key_id") }
            val e = k?.let { try { CoffreCrypto.decryptEntry(it, env) } catch (x: Exception) { null } }
            if (e == null) { lost++; continue }
            val same = env.optString("key_id") == to.keyId
            envelopes.put(id, if (same) env else CoffreCrypto.encryptEntry(to, e))
            val t = s.track.optJSONObject(id)
            tracks.put(id, track(t?.seen(), !same || (t?.optBoolean("dirty") ?: false)))
        }
        save(State(envelopes, tracks))
        return lost
    }
}
