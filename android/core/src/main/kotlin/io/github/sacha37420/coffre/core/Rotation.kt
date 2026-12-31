package io.github.sacha37420.coffre.core

import org.json.JSONObject
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Où l'application range l'état de rotation (un seul document JSON, rien en clair — docs/FORMAT.md §8.5). */
interface RotationStorage {
    fun read(): JSONObject?
    fun write(state: JSONObject?)
}

/**
 * Rotation de la clé du coffre (docs/FORMAT.md §8), même déroulement que src/lib/rotation.js : la lancer, la déposer,
 * la récupérer pendant la période de transition, réimporter le fichier de clé. Un appareil qui n'est pas à jour
 * n'écrit jamais rien sur le serveur.
 */
class KeyRotation(
    private val store: RotationStorage,
    private val vault: VaultState,
    private val entries: EntryStore,
    private val now: () -> Instant = Instant::now,
) {
    companion object {
        /** Rotation douce automatique : au premier déverrouillage après ce délai depuis la précédente. */
        const val PERIOD_DAYS = 30L
        private val DAY = DateTimeFormatter.ofPattern("d MMMM yyyy", Locale.FRENCH).withZone(ZoneOffset.UTC)
        private fun date(iso: String) = DAY.format(Instant.parse(iso))

        /** Message à l'utilisateur pour un appareil qui n'est plus à jour (texte fixe, dates seulement). */
        fun lateMessage(late: EntryStore.Late): String {
            val whenText = date(late.descriptor.getString("rotated"))
            val p = late.passage
            return if (p != null) {
                "Cet appareil n'est plus à jour : la clé du coffre a été renouvelée le $whenText sur un autre appareil. " +
                    "Saisissez votre phrase de passe pour récupérer la nouvelle clé (possible jusqu'au ${date(p.getString("expires"))})."
            } else {
                "Cet appareil n'est plus à jour : la clé du coffre a été remplacée le $whenText. La synchronisation est arrêtée. " +
                    "Sur un appareil à jour, enregistrez une copie du fichier de clé sur une clé USB, puis importez-la ici."
            }
        }
    }

    @Synchronized private fun state(): JSONObject = store.read() ?: JSONObject()
    @Synchronized private fun update(f: (JSONObject) -> Unit) { val j = state(); f(j); store.write(j) }

    val pending: JSONObject? get() = state().optJSONObject("rotation_en_cours")
    val late: EntryStore.Late? get() = state().optJSONObject("rotation_recue")?.let { EntryStore.Late.fromJson(it) }
    val mustBackUp: Boolean get() = state().optBoolean("cle_a_sauvegarder")

    /** Descripteur que l'appareil défend : le dernier vérifié, sinon celui de son fichier de clé (v1). */
    fun currentDescriptor(keyFile: JSONObject): JSONObject =
        state().optJSONObject("descripteur")?.takeIf { it.optString("key_id") == keyFile.optString("key_id") }
            ?: CoffreCrypto.vaultDescriptor(keyFile)

    private fun generation(keyId: String): Int {
        val s = state()
        val l = s.optJSONObject("lignee")?.takeIf { it.optString("key_id") == keyId }?.optInt("generation") ?: 0
        val d = s.optJSONObject("descripteur")?.takeIf { it.optString("key_id") == keyId }?.let { CoffreCrypto.generation(it) } ?: 0
        return maxOf(l, d)
    }

    private fun current(j: JSONObject, d: JSONObject) {
        j.put("lignee", JSONObject().put("key_id", d.getString("key_id")).put("generation", CoffreCrypto.generation(d)))
        j.put("descripteur", d)
    }

    /**
     * Reprise après un arrêt au milieu d'une rotation : si le nouveau fichier de clé n'a pas été écrit, il l'est
     * (la session est fermée : il faut redéverrouiller).
     */
    @Synchronized
    fun recover() {
        val p = pending ?: return
        val kf = vault.keyFile() ?: return
        val next = p.optJSONObject("keyFile") ?: return
        if (kf.optString("key_id") == next.optString("key_id")) return
        if (kf.optString("key_id") == p.getJSONObject("descriptor").getJSONObject("previous").getString("key_id")) vault.restoreKeyFile(next)
    }

    /** Lance une rotation (§8.4, étapes 1 à 3) ; la synchronisation complète a été faite juste avant par l'appelant. */
    @Synchronized
    fun start(mode: String, passphrase: String, newPassphrase: String? = null): JSONObject {
        if (pending != null) throw CoffreException("reglage", "Un renouvellement de la clé est déjà en cours : synchronisez pour le terminer.")
        if (late != null) throw CoffreException("rotation_forcee", "Cet appareil n'est plus à jour : il ne peut pas renouveler la clé.")
        val kf = vault.keyFile() ?: throw CoffreException("aucun_coffre", "Aucun coffre sur ce téléphone.")
        if (mode == "forcee" && (newPassphrase == null || java.text.Normalizer.normalize(newPassphrase, java.text.Normalizer.Form.NFC)
                == java.text.Normalizer.normalize(passphrase, java.text.Normalizer.Form.NFC))) {
            throw CoffreException("phrase_courte", "Après une fuite, choisissez une nouvelle phrase de passe, différente de l'actuelle.")
        }
        val oldRaw = CoffreCrypto.openKeyFileRaw(kf, passphrase) // vérifie la phrase
        var rot: CoffreCrypto.Rotation? = null
        try {
            val oldKeyId = kf.getString("key_id")
            rot = CoffreCrypto.createRotation(oldRaw, oldKeyId, generation(oldKeyId), mode,
                if (mode == "forcee") newPassphrase!! else passphrase, now())
            val old = CoffreCrypto.VaultKey(oldKeyId, CoffreCrypto.importVaultKey(oldRaw.copyOf()))
            // Ordre tenu pour une reprise : 1. ce qui sera déposé (et le nouveau fichier), 2. le cache, 3. la clé.
            update {
                it.put("rotation_en_cours", JSONObject().put("descriptor", rot.descriptor)
                    .put("passage", rot.passage ?: JSONObject.NULL).put("keyFile", rot.keyFile))
                current(it, rot.descriptor)
                it.put("cle_a_sauvegarder", true)
            }
            entries.rekey(old, rot.vault)
            vault.replaceKey(rot.keyFile, rot.raw.copyOf())
            return rot.keyFile
        } finally {
            oldRaw.fill(0)
            rot?.raw?.fill(0)
        }
    }

    /** Dépose sur le serveur une rotation préparée (§8.4, étape 4) ; rejouable. */
    @Synchronized
    fun finish(remote: RemoteFiles, ns: String): Boolean {
        val p = pending ?: return false
        val d = p.getJSONObject("descriptor")
        val cur = remote.read(ns, EntryStore.DESCRIPTOR_PATH)?.let { CoffreCrypto.parseDescriptor(it) }
        if (cur == null || cur.getString("key_id") != d.getString("key_id")) {
            if (cur != null && cur.getString("key_id") != d.getJSONObject("previous").getString("key_id")) {
                throw CoffreException("serveur", "Le coffre du lab a changé pendant le renouvellement de la clé : " +
                    "réimportez le fichier de clé depuis l'appareil qui l'a renouvelée.")
            }
            val passage = p.optJSONObject("passage")
            if (passage != null) remote.write(ns, EntryStore.PASSAGE_PATH, passage.toString()) else remote.remove(ns, EntryStore.PASSAGE_PATH)
            remote.write(ns, EntryStore.DESCRIPTOR_PATH, d.toString())
        }
        update { it.remove("rotation_en_cours") }
        return true
    }

    /** Un passage complet : reprise, rotation préparée déposée, synchronisation, résultat retenu. */
    @Synchronized
    fun sync(remote: RemoteFiles, ns: String): EntryStore.Report? {
        recover()
        val v = vault.peekKey() ?: return null
        finish(remote, ns)
        val r = entries.synchronize(remote, ns, v, currentDescriptor(vault.keyFile()!!), generation(v.keyId), now())
        update {
            if (r.late != null) {
                it.put("rotation_recue", r.late.toJson())
            } else {
                it.remove("rotation_recue")
                r.descriptor?.takeIf { d -> d.getString("key_id") == v.keyId }?.let { d -> current(it, d) }
            }
        }
        return r
    }

    /** Appareil en retard, période de transition : récupère la nouvelle clé avec la phrase de passe. */
    @Synchronized
    fun adopt(passphrase: String): JSONObject {
        val rec = late
        val passage = rec?.passage ?: throw CoffreException("rotation_forcee",
            rec?.let { lateMessage(it) } ?: "Cet appareil est à jour : rien à récupérer.")
        val kf = vault.keyFile() ?: throw CoffreException("aucun_coffre", "Aucun coffre sur ce téléphone.")
        val d = CoffreCrypto.parseDescriptor(rec.descriptor.toString())
        if (passage.getString("to") != d.getString("key_id")) throw CoffreException("serveur", "Le fichier de passage du lab est illisible ou altéré.")
        val oldRaw = CoffreCrypto.openKeyFileRaw(kf, passphrase)
        var newRaw: ByteArray? = null
        try {
            val old = CoffreCrypto.VaultKey(kf.getString("key_id"), CoffreCrypto.importVaultKey(oldRaw.copyOf()))
            newRaw = CoffreCrypto.openPassage(old, passage, now())
            val next = CoffreCrypto.VaultKey(d.getString("key_id"), CoffreCrypto.importVaultKey(newRaw.copyOf()))
            CoffreCrypto.verifyDescriptor(next.key, d)
            val keyFile = CoffreCrypto.keyFileFor(newRaw, d.getString("key_id"), passphrase, d.getString("created"),
                kf.getJSONObject("kdf").getInt("iterations"))
            // Ordre tenu : 1. le cache (lisible par les deux clés), 2. la clé, 3. l'état.
            entries.rekey(old, next)
            vault.replaceKey(keyFile, newRaw.copyOf())
            update { it.remove("rotation_recue"); current(it, d); it.put("cle_a_sauvegarder", true) }
            return keyFile
        } finally {
            oldRaw.fill(0)
            newRaw?.fill(0)
        }
    }

    /**
     * Appareil plus à jour : importe le fichier de clé en service (venu d'un appareil à jour). Les modifications
     * locales sont rechiffrées si l'ancienne clé est encore ouverte ; sinon elles sont perdues (rendues comptées).
     */
    @Synchronized
    fun importKey(keyFile: JSONObject, passphrase: String): Int {
        val rec = late ?: throw CoffreException("reglage", "Cet appareil est à jour : rien à réimporter.")
        val d = CoffreCrypto.parseDescriptor(rec.descriptor.toString())
        if (keyFile.optString("key_id") != d.getString("key_id")) {
            throw CoffreException("autre_cle", "Ce fichier de clé n'est pas celui en service sur le lab : prenez-le sur un appareil à jour.")
        }
        val raw = CoffreCrypto.openKeyFileRaw(keyFile, passphrase)
        try {
            val next = CoffreCrypto.VaultKey(d.getString("key_id"), CoffreCrypto.importVaultKey(raw.copyOf()))
            CoffreCrypto.verifyDescriptor(next.key, d)
            val lost = entries.rekey(vault.peekKey(), next)
            vault.replaceKey(keyFile, raw.copyOf())
            update { it.remove("rotation_recue"); current(it, d) }
            return lost
        } finally {
            raw.fill(0)
        }
    }

    /** Le renouvellement mensuel est-il dû ? (Appareil à jour, rien en attente, 30 jours depuis le précédent.) */
    fun due(): Boolean {
        if (pending != null || late != null) return false
        val kf = vault.keyFile() ?: return false
        val d = currentDescriptor(kf)
        val since = try {
            Instant.parse(if (d.optInt("version") == 2) d.getString("rotated") else kf.getString("created"))
        } catch (e: Exception) { return false }
        return !now().isBefore(since.plusSeconds(PERIOD_DAYS * 86_400))
    }

    /** Le nouveau fichier de clé a été enregistré (sur clé USB) : l'avertissement disparaît. */
    fun backedUp() = update { it.remove("cle_a_sauvegarder") }

    /** Retrait du coffre : l'état de rotation n'a plus rien à faire ici. */
    fun clear() = store.write(null)
}
