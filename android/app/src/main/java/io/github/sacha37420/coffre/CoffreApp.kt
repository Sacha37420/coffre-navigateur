package io.github.sacha37420.coffre

import android.app.Application
import android.content.Context
import android.util.AtomicFile
import io.github.sacha37420.coffre.core.CoffreException
import io.github.sacha37420.coffre.core.EntryFiles
import io.github.sacha37420.coffre.core.EntryStore
import io.github.sacha37420.coffre.core.Http
import io.github.sacha37420.coffre.core.KeyRotation
import io.github.sacha37420.coffre.core.RotationStorage
import io.github.sacha37420.coffre.core.Lab
import io.github.sacha37420.coffre.core.LabSession
import io.github.sacha37420.coffre.core.LabStorage
import io.github.sacha37420.coffre.core.UrlConnectionHttp
import io.github.sacha37420.coffre.core.CoffreCrypto
import io.github.sacha37420.coffre.core.VaultState
import io.github.sacha37420.coffre.core.VaultStorage
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

/** Un seul état par processus : coffre, cache des entrées, session du lab. */
class CoffreApp : Application() {
    lateinit var vault: VaultState
        private set
    lateinit var biometrie: Biometrie
        private set
    lateinit var entries: EntryStore
        private set
    lateinit var rotation: KeyRotation
        private set
    /** Remplaçable par les tests. */
    var http: Http = UrlConnectionHttp()
    /** Tests seulement : avance l'horloge du coffre (délais de verrouillage et de redemande de la phrase). */
    var clockOffsetForTests = 0L
    /** null si l'APK a été construite sans adresse de lab. */
    var lab: LabSession? = null
        private set
    private val syncExecutor = Executors.newSingleThreadExecutor()
    private val prefs by lazy { getSharedPreferences("lab", Context.MODE_PRIVATE) }

    override fun onCreate() {
        super.onCreate()
        vault = VaultState(FileVaultStorage(this)) { System.currentTimeMillis() + clockOffsetForTests }
        biometrie = Biometrie(this)
        entries = EntryStore(AtomicJsonFile(File(filesDir, "entrees.json")))
        val rotationFile = AtomicJsonFile(File(filesDir, "rotation.json"))
        rotation = KeyRotation(object : RotationStorage {
            override fun read() = rotationFile.load()
            override fun write(state: JSONObject?) = rotationFile.write(state)
        }, vault, entries) { java.time.Instant.ofEpochMilli(System.currentTimeMillis() + clockOffsetForTests) }
        rotation.recover()
        setupLab(getString(R.string.lab_origin))
    }

    /** Appelé au démarrage ; les tests le rappellent avec l'adresse de leur faux lab. */
    fun setupLab(origin: String) {
        lab = origin.takeIf { it.isNotEmpty() }?.let {
            // peekKey : une synchronisation ne repousse pas le verrouillage automatique.
            LabSession(Lab.Endpoints(Lab.normalize(it)), FileLabStorage(this), HttpProxy(this), { vault.peekKey() })
        }
    }

    /** Liste intégrée des mots de passe courants (lot 18), lue une fois depuis le paquet, jamais depuis le réseau. */
    val commonPasswords: Set<String> by lazy {
        try { io.github.sacha37420.coffre.core.Solidite.parseCommon(assets.open("mots-de-passe-courants.txt").use { String(it.readBytes(), Charsets.UTF_8) }) }
        catch (e: Exception) { emptySet() }
    }

    /** Résultat du dernier passage (nombres seulement, ou message fixe). */
    class SyncStatus(val at: Long, val ok: Boolean, val text: String)

    fun lastSync(): SyncStatus? = prefs.getLong("synchro_at", 0).takeIf { it > 0 }?.let {
        SyncStatus(it, prefs.getBoolean("synchro_ok", false), prefs.getString("synchro_texte", "").orEmpty())
    }

    /** Un passage complet, sur le fil appelant (jamais celui de l'interface) ; rend le statut retenu, ou null. */
    @Synchronized
    fun syncBlocking(): SyncStatus? {
        val l = lab
        val user = l?.username
        if (l == null || vault.peekKey() == null || user == null) return null
        val status = try {
            val r = rotation.sync(l.storage(), user) ?: return null
            val late = r.late
            if (late != null) {
                SyncStatus(System.currentTimeMillis(), false, KeyRotation.lateMessage(late))
            } else {
                SyncStatus(System.currentTimeMillis(), true, getString(R.string.sync_report, r.received, r.sent) +
                    (if (r.restored > 0) getString(R.string.sync_restored, r.restored) else "") +
                    (if (r.ignored > 0) getString(R.string.sync_ignored, r.ignored) else "") +
                    (if (r.alert != null) " " + getString(R.string.sync_alert) else ""))
            }
        } catch (e: CoffreException) {
            SyncStatus(System.currentTimeMillis(), false, e.message.orEmpty())
        } catch (e: Exception) {
            SyncStatus(System.currentTimeMillis(), false, getString(R.string.unexpected))
        }
        prefs.edit().putLong("synchro_at", status.at).putBoolean("synchro_ok", status.ok).putString("synchro_texte", status.text).apply()
        return status
    }

    /** Lance un passage de synchronisation en arrière-plan (un seul à la fois) ; `done` sur le fil de l'exécuteur. */
    fun syncNow(done: (SyncStatus) -> Unit = {}) {
        syncExecutor.execute { syncBlocking()?.let(done) }
    }

    /**
     * Change la clé du coffre (rotation, récupération, réimport) : la session du lab est gardée et rescellée sous la
     * nouvelle clé, l'empreinte (liée à l'ancienne clé) est désactivée, puis un passage de synchronisation.
     */
    fun <T> changeKey(block: () -> T): T {
        lab?.holdForRekey()
        val r = block()
        lab?.reseal()
        if (!biometrie.enabledFor(vault.keyId())) biometrie.disable() // liée à l'ancienne clé
        syncBlocking()
        return r
    }

    /**
     * Après un déverrouillage par la phrase (hors du fil de l'interface) : récupère la nouvelle clé si elle a été
     * renouvelée ailleurs pendant la période de transition, sinon renouvelle la clé si le mois est écoulé (appareil
     * connecté et à jour). Un échec ne bloque pas l'ouverture : l'état reste affiché sur l'accueil.
     */
    fun catchUp(passphrase: String) {
        try {
            if (rotation.late?.passage != null) {
                changeKey { rotation.adopt(passphrase) }
            } else if (rotation.due() && lab?.connected() == true) {
                if (syncBlocking()?.ok == true && rotation.due()) changeKey { rotation.start("douce", passphrase) }
            }
        } catch (e: Exception) {
            // L'avertissement ou l'erreur de synchronisation restent visibles sur l'accueil.
        }
    }

    /** Retrait du coffre : son cache, sa session et son dernier passage n'ont plus rien à faire ici. */
    fun forgetAll() {
        biometrie.disable()
        vault.forget()
        entries.clear()
        rotation.clear()
        lab?.logout()
        prefs.edit().clear().apply()
    }

    fun onLocked() {
        lab?.forgetMemory()
    }
}

/** Relaie vers `CoffreApp.http`, pour qu'un test puisse le remplacer après la création de la session. */
private class HttpProxy(private val app: CoffreApp) : Http {
    override fun request(method: String, url: String, headers: Map<String, String>, body: ByteArray?) =
        app.http.request(method, url, headers, body)
}

val Context.coffre: CoffreApp get() = applicationContext as CoffreApp

/** Fichier JSON écrit de façon atomique dans le stockage privé. */
class AtomicJsonFile(file: File) : EntryFiles {
    private val f = AtomicFile(file)

    override fun load(): JSONObject? = try {
        JSONObject(String(f.readFully(), Charsets.UTF_8))
    } catch (e: java.io.FileNotFoundException) {
        null
    }

    override fun save(state: JSONObject) = write(state)

    fun write(j: JSONObject?) {
        if (j == null) { f.delete(); return }
        val out = f.startWrite()
        try {
            out.write(j.toString().toByteArray(Charsets.UTF_8))
            f.finishWrite(out)
        } catch (e: Exception) {
            f.failWrite(out)
            throw e
        }
    }
}

/** Session du lab : nom d'espace (préférences), jetons chiffrés par la clé du coffre, connexion en attente. */
class FileLabStorage(context: Context) : LabStorage {
    private val prefs = context.getSharedPreferences("lab", Context.MODE_PRIVATE)
    private val sealed = AtomicJsonFile(File(context.filesDir, "jetons.json"))
    private val pending = AtomicJsonFile(File(context.filesDir, "connexion-en-attente.json"))

    override fun readUsername(): String? = prefs.getString("espace", null)
    override fun writeUsername(username: String?) { prefs.edit().putString("espace", username).apply() }
    override fun readSealedTokens() = sealed.load()
    override fun writeSealedTokens(sealed: JSONObject?) = this.sealed.write(sealed)
    override fun readPending() = pending.load()
    override fun writePending(pending: JSONObject?) = this.pending.write(pending)
}

/**
 * Fichier de clé (déjà chiffré par la phrase) dans le stockage privé, écrit de façon atomique ; délai de
 * verrouillage dans les préférences. La clé déverrouillée reste en mémoire (VaultState).
 */
class FileVaultStorage(context: Context) : VaultStorage {
    private val file = AtomicJsonFile(File(context.filesDir, "cle.coffre-cle"))
    private val prefs = context.getSharedPreferences("reglages", Context.MODE_PRIVATE)

    override fun readKeyFile(): JSONObject? = file.load()
    override fun writeKeyFile(keyFile: JSONObject) = file.write(keyFile)
    override fun deleteKeyFile() = file.write(null)
    override fun readAutoLockMinutes(): Int? = prefs.getInt("verrouillage_min", -1).takeIf { it > 0 }
    override fun writeAutoLockMinutes(minutes: Int) { prefs.edit().putInt("verrouillage_min", minutes).apply() }
}
