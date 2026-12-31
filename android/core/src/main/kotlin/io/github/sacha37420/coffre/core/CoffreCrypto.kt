package io.github.sacha37420.coffre.core

import org.json.JSONException
import org.json.JSONObject
import java.security.GeneralSecurityException
import java.security.SecureRandom
import java.text.Normalizer
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Implémentation Kotlin de docs/FORMAT.md v1, à l'identique de src/lib/crypto.js de l'extension :
 * mêmes champs, mêmes données associées, mêmes bornes, mêmes refus, mêmes codes d'erreur.
 * Toute évolution du format est une version 2, lue à côté de la v1.
 */
object CoffreCrypto {
    const val KEY_FORMAT = "coffre-navigateur/cle"
    const val ENTRY_FORMAT = "coffre-navigateur/entree"
    const val VAULT_FORMAT = "coffre-navigateur/coffre"
    const val VERSION = 1
    const val MIN_ITERATIONS = 600_000
    const val MAX_ITERATIONS = 10_000_000
    const val MIN_PASSPHRASE = 12
    const val PASSAGE_FORMAT = "coffre-navigateur/passage"
    const val PREVIOUS_FORMAT = "coffre-navigateur/precedente"
    const val ROTATION_DAYS = 7L
    val ROTATION_MODES = listOf("douce", "forcee")

    private val random = SecureRandom()
    private val UUID_RE = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")

    /** Clé de coffre utilisable, et son identifiant public. */
    class VaultKey(val keyId: String, val key: SecretKey)

    private fun random(n: Int) = ByteArray(n).also { random.nextBytes(it) }

    private fun utf8(s: String) = s.toByteArray(Charsets.UTF_8)

    private fun nfc(s: String) = Normalizer.normalize(s, Normalizer.Form.NFC)

    private fun bytesField(obj: JSONObject, name: String, len: Int? = null): ByteArray {
        val v = try {
            Base64Url.decode(obj.getString(name))
        } catch (e: JSONException) {
            throw CoffreException("format", "Champ « $name » invalide.")
        } catch (e: IllegalArgumentException) {
            throw CoffreException("format", "Champ « $name » invalide.")
        }
        if (len != null && v.size != len) throw CoffreException("format", "Champ « $name » de taille inattendue.")
        return v
    }

    private fun checkHeader(obj: JSONObject, format: String) {
        if (obj.optString("format") != format) throw CoffreException("format", "Ce fichier n'est pas au format attendu.")
        if (obj.opt("version") != VERSION) throw CoffreException("format", "Version de format non prise en charge.")
        bytesField(obj, "key_id", 16)
    }

    private fun gcm(mode: Int, key: SecretKey, iv: ByteArray, aad: ByteArray, data: ByteArray): ByteArray {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(mode, key, GCMParameterSpec(128, iv))
        c.updateAAD(aad)
        return c.doFinal(data)
    }

    private fun wrappingKey(passphrase: String, salt: ByteArray, iterations: Int): SecretKey {
        val pw = utf8(nfc(passphrase))
        val k = Pbkdf2.hmacSha256(pw, salt, iterations, 32)
        pw.fill(0)
        return SecretKeySpec(k, "AES").also { k.fill(0) }
    }

    private fun keyAad(keyId: String) = utf8("$KEY_FORMAT|$VERSION|$keyId")

    private fun entryAad(keyId: String, id: String) = utf8("$ENTRY_FORMAT|$VERSION|$keyId|$id")

    private fun checkPassphrase(passphrase: String) {
        if (nfc(passphrase).codePointCount(0, nfc(passphrase).length) < MIN_PASSPHRASE) {
            throw CoffreException("phrase_courte", "La phrase de passe doit faire au moins $MIN_PASSPHRASE caractères.")
        }
    }

    /** Importe une clé brute de 32 octets. */
    fun importVaultKey(raw: ByteArray): SecretKey {
        if (raw.size != 32) throw CoffreException("format", "Clé de coffre invalide.")
        return SecretKeySpec(raw, "AES")
    }

    /** Lit un texte comme fichier de clé ; erreur fixe si ce n'en est pas un. */
    fun parseKeyFile(text: String): JSONObject {
        val obj = try { JSONObject(text) } catch (e: JSONException) {
            throw CoffreException("format", "Ce fichier n'est pas un fichier de clé.")
        }
        checkHeader(obj, KEY_FORMAT)
        return obj
    }

    /** Ouvre un fichier de clé ; rend la clé brute (l'appelant l'efface après usage). */
    fun openKeyFileRaw(keyFile: JSONObject, passphrase: String): ByteArray {
        checkHeader(keyFile, KEY_FORMAT)
        val kdf = keyFile.optJSONObject("kdf") ?: throw CoffreException("format", "Paramètres de dérivation refusés.")
        val iterations = kdf.opt("iterations")
        if (kdf.optString("name") != "PBKDF2-SHA256" || iterations !is Int
            || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS
        ) throw CoffreException("format", "Paramètres de dérivation refusés.")
        val salt = bytesField(kdf, "salt", 16)
        val iv = bytesField(keyFile, "iv", 12)
        val wrapped = bytesField(keyFile, "wrapped", 48)
        val wk = wrappingKey(passphrase, salt, iterations)
        return try {
            gcm(Cipher.DECRYPT_MODE, wk, iv, keyAad(keyFile.getString("key_id")), wrapped)
        } catch (e: GeneralSecurityException) {
            throw CoffreException("phrase_ou_fichier", "Phrase de passe incorrecte, ou fichier de clé abîmé.")
        }
    }

    fun openKeyFile(keyFile: JSONObject, passphrase: String): VaultKey {
        val raw = openKeyFileRaw(keyFile, passphrase)
        try {
            return VaultKey(keyFile.getString("key_id"), importVaultKey(raw.copyOf()))
        } finally {
            raw.fill(0)
        }
    }

    private fun wrap(raw: ByteArray, keyId: String, passphrase: String, iterations: Int, into: JSONObject) {
        val salt = random(16)
        val iv = random(12)
        val wrapped = gcm(Cipher.ENCRYPT_MODE, wrappingKey(passphrase, salt, iterations), iv, keyAad(keyId), raw)
        into.put("kdf", JSONObject().put("name", "PBKDF2-SHA256").put("iterations", iterations).put("salt", Base64Url.encode(salt)))
        into.put("iv", Base64Url.encode(iv))
        into.put("wrapped", Base64Url.encode(wrapped))
    }

    /** Crée un coffre : rend le fichier de clé (à enregistrer sur clé USB) et la clé utilisable. */
    fun createVault(passphrase: String, iterations: Int = MIN_ITERATIONS, now: Instant = Instant.now()): Pair<JSONObject, VaultKey> {
        checkPassphrase(passphrase)
        if (iterations < MIN_ITERATIONS) throw CoffreException("format", "Nombre d'itérations insuffisant.")
        val raw = random(32)
        try {
            val keyId = Base64Url.encode(random(16))
            val kf = JSONObject().put("format", KEY_FORMAT).put("version", VERSION).put("key_id", keyId)
                .put("created", now.toString())
            wrap(raw, keyId, passphrase, iterations, kf)
            return kf to VaultKey(keyId, importVaultKey(raw.copyOf()))
        } finally {
            raw.fill(0)
        }
    }

    /** Même clé de coffre, autre phrase : nouveau fichier de clé. */
    fun changePassphrase(keyFile: JSONObject, oldPassphrase: String, newPassphrase: String): JSONObject {
        checkPassphrase(newPassphrase)
        val raw = openKeyFileRaw(keyFile, oldPassphrase)
        try {
            val keyId = keyFile.getString("key_id")
            val next = JSONObject().put("format", KEY_FORMAT).put("version", VERSION).put("key_id", keyId)
                .put("created", keyFile.optString("created"))
            val it = maxOf(keyFile.getJSONObject("kdf").getInt("iterations"), MIN_ITERATIONS)
            wrap(raw, keyId, newPassphrase, it, next)
            return next
        } finally {
            raw.fill(0)
        }
    }

    /** Chiffre une entrée (objet docs/FORMAT.md §3) en enveloppe. */
    fun encryptEntry(vault: VaultKey, entry: JSONObject): JSONObject {
        val id = entry.optString("id")
        if (!UUID_RE.matches(id)) throw CoffreException("format", "Identifiant d'entrée invalide.")
        val iv = random(12)
        val ct = gcm(Cipher.ENCRYPT_MODE, vault.key, iv, entryAad(vault.keyId, id), utf8(entry.toString()))
        return JSONObject().put("format", ENTRY_FORMAT).put("version", VERSION).put("key_id", vault.keyId)
            .put("id", id).put("iv", Base64Url.encode(iv)).put("ct", Base64Url.encode(ct))
    }

    /** Déchiffre une enveloppe ; refuse une autre clé, un autre id ou une altération. */
    fun decryptEntry(vault: VaultKey, envelope: JSONObject): JSONObject {
        checkHeader(envelope, ENTRY_FORMAT)
        val id = envelope.optString("id")
        if (!UUID_RE.matches(id)) throw CoffreException("format", "Identifiant d'entrée invalide.")
        if (envelope.getString("key_id") != vault.keyId) {
            throw CoffreException("autre_cle", "Cette entrée appartient à un autre coffre.")
        }
        val iv = bytesField(envelope, "iv", 12)
        val ct = bytesField(envelope, "ct")
        val entry = try {
            JSONObject(String(gcm(Cipher.DECRYPT_MODE, vault.key, iv, entryAad(vault.keyId, id), ct), Charsets.UTF_8))
        } catch (e: GeneralSecurityException) {
            throw CoffreException("entree_alteree", "Entrée illisible ou altérée.")
        } catch (e: JSONException) {
            throw CoffreException("entree_alteree", "Entrée illisible ou altérée.")
        }
        if (entry.optString("id") != id) throw CoffreException("entree_alteree", "Entrée illisible ou altérée.")
        return entry
    }

    /** Descripteur public déposé à côté des entrées (docs/FORMAT.md §4). */
    fun vaultDescriptor(keyFile: JSONObject): JSONObject = JSONObject().put("format", VAULT_FORMAT)
        .put("version", VERSION).put("key_id", keyFile.getString("key_id")).put("created", keyFile.optString("created"))

    // ---------- Rotation de la clé (docs/FORMAT.md §8), à l'identique de src/lib/crypto.js ----------

    private val ISO_RE = Regex("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{3})?Z$")
    private val B64U_RE = Regex("^[A-Za-z0-9_-]+$")
    private val ISO_MS = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC)

    /** Date au format de `Date.toISOString()` de l'extension (millisecondes, toujours trois chiffres). */
    fun iso(t: Instant): String = ISO_MS.format(t)

    private fun isoField(o: JSONObject, name: String): String {
        val v = o.opt(name)
        if (v !is String || !ISO_RE.matches(v)) throw CoffreException("format", "Champ « $name » invalide.")
        return v
    }

    private fun idField(o: JSONObject, name: String): String {
        bytesField(o, name, 16)
        val v = o.getString(name)
        if (!B64U_RE.matches(v)) throw CoffreException("format", "Champ « $name » invalide.")
        return v
    }

    private fun intField(o: JSONObject, name: String, min: Int, max: Int): Int {
        val v = o.opt(name)
        if (v !is Int || v < min || v > max) throw CoffreException("format", "Champ « $name » invalide.")
        return v
    }

    private fun sealAad(d: JSONObject): ByteArray {
        val p = d.getJSONObject("previous")
        return utf8(listOf(VAULT_FORMAT, "2", d.getString("key_id"), d.getString("created"), d.getInt("generation").toString(),
            d.getString("rotated"), d.getString("mode"), p.getString("key_id"), p.getString("iv"), p.getString("wrapped")).joinToString("|"))
    }

    private fun previousAad(keyId: String, prevId: String, generation: Int) = utf8("$PREVIOUS_FORMAT|2|$keyId|$prevId|$generation")
    private fun passageAad(p: JSONObject) = utf8("$PASSAGE_FORMAT|1|${p.getString("from")}|${p.getString("to")}|${p.getInt("generation")}|${p.getString("expires")}")

    private fun descriptorError() = CoffreException("serveur", "Le descripteur du coffre sur le lab est illisible ou altéré.")
    private fun passageError() = CoffreException("serveur", "Le fichier de passage du lab est illisible ou altéré.")

    /** Génération d'un descripteur (0 pour un descripteur v1). */
    fun generation(d: JSONObject): Int = if (d.optInt("version") == 2) d.getInt("generation") else 0

    /** Lit un descripteur du serveur (§4 ou §8.1) ; erreur fixe s'il n'est pas conforme. */
    fun parseDescriptor(text: String): JSONObject {
        val d = try { JSONObject(text) } catch (e: JSONException) { null }
        if (d == null || d.optString("format") != VAULT_FORMAT) {
            throw CoffreException("serveur", "Le dossier coffre/ du lab contient un fichier inattendu.")
        }
        try {
            when (d.opt("version")) {
                1 -> { idField(d, "key_id"); return d }
                2 -> {}
                else -> throw CoffreException("format", "Version de format non prise en charge.")
            }
            idField(d, "key_id"); isoField(d, "created"); isoField(d, "rotated")
            intField(d, "generation", 1, 1_000_000)
            if (d.optString("mode") !in ROTATION_MODES) throw CoffreException("format", "Champ « mode » invalide.")
            val p = d.optJSONObject("previous") ?: throw CoffreException("format", "x")
            idField(p, "key_id"); bytesField(p, "iv", 12); bytesField(p, "wrapped", 48)
            val s = d.optJSONObject("seal") ?: throw CoffreException("format", "x")
            bytesField(s, "iv", 12); bytesField(s, "tag", 16)
            if (p.getString("key_id") == d.getString("key_id")) throw CoffreException("format", "x")
            return d
        } catch (e: CoffreException) {
            throw descriptorError()
        } catch (e: JSONException) {
            throw descriptorError()
        }
    }

    /** Le sceau du descripteur v2 se vérifie-t-il avec cette clé ? (v1 : rien à vérifier.) */
    fun verifyDescriptor(key: SecretKey, d: JSONObject) {
        if (d.optInt("version") != 2) return
        val s = d.getJSONObject("seal")
        try {
            gcm(Cipher.DECRYPT_MODE, key, Base64Url.decode(s.getString("iv")), sealAad(d), Base64Url.decode(s.getString("tag")))
        } catch (e: GeneralSecurityException) {
            throw descriptorError()
        }
    }

    /** Clé précédente d'un descripteur v2, ouverte par la clé en service. */
    fun openPrevious(key: SecretKey, d: JSONObject): VaultKey {
        val p = d.getJSONObject("previous")
        val raw = try {
            gcm(Cipher.DECRYPT_MODE, key, Base64Url.decode(p.getString("iv")),
                previousAad(d.getString("key_id"), p.getString("key_id"), d.getInt("generation")), Base64Url.decode(p.getString("wrapped")))
        } catch (e: GeneralSecurityException) {
            throw descriptorError()
        }
        try { return VaultKey(p.getString("key_id"), importVaultKey(raw.copyOf())) } finally { raw.fill(0) }
    }

    /** Lit un passage (§8.2) ; erreur fixe s'il n'est pas conforme. */
    fun parsePassage(text: String): JSONObject {
        try {
            val p = JSONObject(text)
            if (p.optString("format") != PASSAGE_FORMAT || p.opt("version") != 1) throw passageError()
            idField(p, "from"); idField(p, "to"); isoField(p, "created"); isoField(p, "expires")
            intField(p, "generation", 1, Int.MAX_VALUE)
            bytesField(p, "iv", 12); bytesField(p, "wrapped", 48)
            return p
        } catch (e: CoffreException) {
            throw passageError()
        } catch (e: JSONException) {
            throw passageError()
        }
    }

    fun passageOpen(p: JSONObject, now: Instant): Boolean = now.isBefore(Instant.parse(p.getString("expires")))

    /** Ouvre un passage avec la clé précédente : rend la nouvelle clé **brute** (l'appelant l'efface). */
    fun openPassage(old: VaultKey, p: JSONObject, now: Instant): ByteArray {
        if (p.getString("from") != old.keyId) throw CoffreException("rotation_forcee", "Le passage ne part pas de la clé de cet appareil.")
        if (!passageOpen(p, now)) throw CoffreException("rotation_forcee", "La période de transition est terminée.")
        return try {
            gcm(Cipher.DECRYPT_MODE, old.key, Base64Url.decode(p.getString("iv")), passageAad(p), Base64Url.decode(p.getString("wrapped")))
        } catch (e: GeneralSecurityException) {
            throw passageError()
        }
    }

    /** Fichier de clé v1 pour une clé brute donnée (rotation, récupération). */
    fun keyFileFor(raw: ByteArray, keyId: String, passphrase: String, created: String, iterations: Int = MIN_ITERATIONS): JSONObject {
        checkPassphrase(passphrase)
        val kf = JSONObject().put("format", KEY_FORMAT).put("version", VERSION).put("key_id", keyId).put("created", created)
        wrap(raw, keyId, passphrase, iterations, kf)
        return kf
    }

    /** Rotation préparée (§8.4, étape 2). `raw` ne sert qu'à ouvrir la session : l'appelant l'efface. */
    class Rotation(val keyFile: JSONObject, val vault: VaultKey, val raw: ByteArray, val descriptor: JSONObject, val passage: JSONObject?)

    fun createRotation(oldRaw: ByteArray, oldKeyId: String, generation: Int, mode: String, passphrase: String,
                       now: Instant = Instant.now(), days: Long = ROTATION_DAYS): Rotation {
        if (mode !in ROTATION_MODES) throw CoffreException("format", "Mode de rotation inconnu.")
        if (generation < 0) throw CoffreException("format", "Génération invalide.")
        checkPassphrase(passphrase)
        val raw = random(32)
        try {
            val keyId = Base64Url.encode(random(16))
            val key = importVaultKey(raw.copyOf())
            val created = iso(now)
            val keyFile = keyFileFor(raw, keyId, passphrase, created)
            val next = generation + 1
            val piv = random(12)
            val wrapped = gcm(Cipher.ENCRYPT_MODE, key, piv, previousAad(keyId, oldKeyId, next), oldRaw)
            val d = JSONObject().put("format", VAULT_FORMAT).put("version", 2).put("key_id", keyId).put("created", created)
                .put("generation", next).put("rotated", created).put("mode", mode)
                .put("previous", JSONObject().put("key_id", oldKeyId).put("iv", Base64Url.encode(piv)).put("wrapped", Base64Url.encode(wrapped)))
            val siv = random(12)
            val tag = gcm(Cipher.ENCRYPT_MODE, key, siv, sealAad(d), ByteArray(0))
            d.put("seal", JSONObject().put("iv", Base64Url.encode(siv)).put("tag", Base64Url.encode(tag)))
            var passage: JSONObject? = null
            if (mode == "douce") {
                val p = JSONObject().put("format", PASSAGE_FORMAT).put("version", 1).put("from", oldKeyId).put("to", keyId)
                    .put("generation", next).put("created", created).put("expires", iso(now.plusSeconds(days * 86_400)))
                val iv = random(12)
                p.put("iv", Base64Url.encode(iv))
                p.put("wrapped", Base64Url.encode(gcm(Cipher.ENCRYPT_MODE, importVaultKey(oldRaw.copyOf()), iv, passageAad(p), raw)))
                passage = p
            }
            return Rotation(keyFile, VaultKey(keyId, key), raw, d, passage)
        } catch (e: Exception) {
            raw.fill(0)
            throw e
        }
    }
}
