package io.github.sacha37420.coffre

import android.app.Activity
import android.app.AlertDialog
import android.content.DialogInterface
import android.content.Intent
import android.net.Uri
import android.os.Looper
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.RadioButton
import android.widget.TextView
import io.github.sacha37420.coffre.core.CoffreCrypto
import io.github.sacha37420.coffre.core.EntryFiles
import io.github.sacha37420.coffre.core.EntryStore
import io.github.sacha37420.coffre.core.Http
import io.github.sacha37420.coffre.core.HttpResponse
import io.github.sacha37420.coffre.core.KeyRotation
import io.github.sacha37420.coffre.core.RemoteFiles
import io.github.sacha37420.coffre.core.RotationStorage
import io.github.sacha37420.coffre.core.VaultState
import io.github.sacha37420.coffre.core.VaultStorage
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.URLDecoder
import java.time.Instant

/**
 * Lot 15 sur la JVM : rotation de la clé du coffre vue du téléphone (docs/FORMAT.md §8). Un « autre appareil » est
 * simulé par le cœur Kotlin, sur le même faux lab.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class RotationEcransTest {
    private val root = File(System.getProperty("coffre.racine") ?: "../..")
    private val vectors = JSONObject(File(root, "tests/vecteurs/v1.json").readText())
    private val phrase = vectors.getString("passphrase")
    private val autre = "nouvelle phrase bien plus longue"

    /** Faux Keycloak + faux storage (avec la suppression), mêmes réponses que les vrais. */
    private class FakeLab : Http, RemoteFiles {
        val files = linkedMapOf<String, Pair<String, String>>()
        val issued = mutableSetOf<String>()
        var n = 0
        private fun stamp() = Instant.ofEpochSecond(1_800_000_000L + ++n).toString()
        override fun request(method: String, url: String, headers: Map<String, String>, body: ByteArray?): HttpResponse {
            val path = url.substringAfter("https://lab.essai.fr").substringBefore("?")
            if (path.endsWith("/openid-connect/token")) {
                val a = "A${++n}"; issued.add(a)
                return HttpResponse(200, JSONObject().put("access_token", a).put("refresh_token", "R$n").put("expires_in", 300).put("refresh_expires_in", 1800).toString().toByteArray())
            }
            if (path.endsWith("/revoke")) return HttpResponse(200, ByteArray(0))
            if (headers["Authorization"]?.removePrefix("Bearer ") !in issued) return HttpResponse(403, ByteArray(0))
            if (path == "/storage-api/api/me/") return HttpResponse(200, """{"username":"moi"}""".toByteArray())
            if (path == "/storage-api/api/files/moi/" && method == "GET") {
                val prefix = URLDecoder.decode(url.substringAfter("prefix="), "UTF-8")
                val arr = JSONArray()
                list("moi", prefix).forEach { arr.put(JSONObject().put("relative_path", it.path).put("updated_at", it.updated)) }
                return HttpResponse(200, arr.toString().toByteArray())
            }
            if (path == "/storage-api/api/files/moi/" && method == "POST") {
                val parts = String(body!!, Charsets.UTF_8).split("\r\n")
                val rel = parts[parts.indexOfFirst { it.contains("name=\"relative_path\"") } + 2]
                val content = parts[parts.indexOfFirst { it.startsWith("Content-Type: application/octet-stream") } + 2]
                return HttpResponse(201, JSONObject().put("updated_at", write("moi", rel, content)).toString().toByteArray())
            }
            if (path.startsWith("/storage-api/api/files/moi/content/")) {
                val rel = path.removePrefix("/storage-api/api/files/moi/content/").split("/").joinToString("/") { URLDecoder.decode(it, "UTF-8") }
                if (method == "DELETE") { remove("moi", rel); return HttpResponse(204, ByteArray(0)) }
                return read("moi", rel)?.let { HttpResponse(200, it.toByteArray()) } ?: HttpResponse(404, ByteArray(0))
            }
            return HttpResponse(404, ByteArray(0))
        }
        // Accès direct de « l'autre appareil ».
        override fun list(ns: String, prefix: String) = files.filterKeys { it.startsWith(prefix) }.map { RemoteFiles.Item(it.key, it.value.second) }
        override fun read(ns: String, path: String) = files[path]?.first
        override fun write(ns: String, path: String, text: String): String = stamp().also { files[path] = text to it }
        override fun remove(ns: String, path: String) { files.remove(path) }
        fun snapshot() = files.map { it.key to it.value.first }.sortedBy { it.first }.toString()
        fun json(path: String) = files[path]?.let { JSONObject(it.first) }
    }

    /** L'autre appareil : le cœur Kotlin, en mémoire. */
    private class Other(val lab: FakeLab, keyFile: JSONObject, phrase: String) {
        private class Mem : VaultStorage, EntryFiles, RotationStorage {
            var kf: JSONObject? = null; var j: String? = null
            override fun readKeyFile() = kf
            override fun writeKeyFile(keyFile: JSONObject) { kf = JSONObject(keyFile.toString()) }
            override fun deleteKeyFile() { kf = null }
            override fun readAutoLockMinutes(): Int? = null
            override fun writeAutoLockMinutes(minutes: Int) {}
            override fun load() = j?.let { JSONObject(it) }
            override fun save(state: JSONObject) { j = state.toString() }
            override fun read() = load()
            override fun write(state: JSONObject?) { j = state?.toString() }
        }
        val vault = VaultState(Mem())
        private val entries = EntryStore(Mem())
        val rot = KeyRotation(Mem(), vault, entries)
        init { vault.install(keyFile, phrase) }
        fun sync() = rot.sync(lab, "moi")!!
    }

    // Plusieurs dérivations PBKDF2 (600 000 itérations) de suite : lent sur les machines de publication.
    private var waitN = 0
    private fun waitFor(cond: () -> Boolean) {
        val n = ++waitN // numéro de l'attente, pour savoir laquelle n'a pas abouti
        val end = System.currentTimeMillis() + 180_000
        while (System.currentTimeMillis() < end) {
            shadowOf(Looper.getMainLooper()).idle()
            if (cond()) return
            Thread.sleep(50)
        }
        throw AssertionError("délai dépassé (attente n° $n)")
    }

    private fun <T : View> Activity.v(id: Int): T = findViewById(id)

    private fun home(): Activity = Robolectric.buildActivity(MainActivity::class.java).setup().get()

    /** Téléphone connecté au faux lab (même parcours que ConnexionTest), coffre ouvert. */
    private fun connectedPhone(lab: FakeLab): CoffreApp {
        val a0 = home()
        val app = a0.coffre
        app.http = lab
        app.setupLab("https://lab.essai.fr")
        app.vault.install(vectors.getJSONObject("keyFile"), phrase)
        app.entries.put(app.vault.key()!!, JSONObject(vectors.getJSONObject("entry").toString()))
        val a = home()
        a.v<Button>(R.id.lab_login).performClick()
        val state = shadowOf(a).nextStartedActivity.data!!.getQueryParameter("state")!!
        val retour = Robolectric.buildActivity(RetourActivity::class.java,
            Intent(Intent.ACTION_VIEW, Uri.parse("https://lab.essai.fr/coffre-retour/?state=$state&code=CODE"))).setup()
        waitFor { retour.get().isFinishing && app.lastSync()?.ok == true }
        return app
    }

    private fun clickPositive() {
        val d = ShadowDialog.getLatestDialog() as AlertDialog
        d.getButton(DialogInterface.BUTTON_POSITIVE).performClick()
    }

    @Test fun `appareil en retard - recupere la cle, puis reimporte apres une rotation forcee, export du fichier`() {
        val lab = FakeLab()
        val app = connectedPhone(lab)
        val other = Other(lab, vectors.getJSONObject("keyFile"), phrase)
        other.sync()

        // L'autre appareil renouvelle la clé (douce) ; le téléphone, en retard, ne dépose rien.
        other.rot.start("douce", phrase); other.sync()
        val before = lab.snapshot()
        assertFalse(app.syncBlocking()!!.ok)
        assertEquals(before, lab.snapshot())
        var a = home()
        assertEquals(View.VISIBLE, a.v<View>(R.id.late_box).visibility)
        assertEquals(View.GONE, a.v<View>(R.id.rotate_box).visibility)
        assertTrue(a.v<TextView>(R.id.late_text).text.contains("plus à jour"))
        assertEquals(a.getString(R.string.late_adopt), a.v<Button>(R.id.late_go).text.toString())
        a.v<EditText>(R.id.late_pass).setText(phrase)
        a.v<Button>(R.id.late_go).performClick()
        waitFor { app.vault.keyId() == other.vault.keyId() && app.rotation.late == null }
        assertTrue("session du lab gardée sous la nouvelle clé", app.lab!!.connected())
        a = home()
        assertEquals(View.VISIBLE, a.v<View>(R.id.backup_box).visibility)
        assertEquals(View.GONE, a.v<View>(R.id.late_box).visibility)

        // Copie du fichier de clé : sélecteur de fichiers du système, fichier = celui du téléphone.
        a.v<Button>(R.id.backup_save).performClick()
        val save = shadowOf(a).nextStartedActivityForResult
        assertEquals(Intent.ACTION_CREATE_DOCUMENT, save.intent.action)
        assertTrue(save.intent.getStringExtra(Intent.EXTRA_TITLE)!!.endsWith(".coffre-cle"))
        val out = ByteArrayOutputStream()
        val dest = Uri.parse("content://essai/copie.coffre-cle")
        shadowOf(a.contentResolver).registerOutputStream(dest, out)
        shadowOf(a).receiveResult(save.intent, Activity.RESULT_OK, Intent().setData(dest))
        assertEquals(app.vault.keyFile()!!.toString(), JSONObject(out.toString("UTF-8")).toString())
        a.v<Button>(R.id.backup_done).performClick()
        clickPositive()
        waitFor { !app.rotation.mustBackUp }

        // Rotation forcée ailleurs : le téléphone refuse et demande le nouveau fichier.
        val forcedFile = other.rot.start("forcee", phrase, autre); other.sync()
        val before2 = lab.snapshot()
        app.syncBlocking()
        assertEquals(before2, lab.snapshot())
        a = home()
        assertEquals(a.getString(R.string.late_import), a.v<Button>(R.id.late_go).text.toString())
        assertFalse(a.v<Button>(R.id.late_go).isEnabled)
        a.v<Button>(R.id.late_choose).performClick()
        val pick = shadowOf(a).nextStartedActivityForResult
        val src = Uri.parse("content://essai/nouvelle.coffre-cle")
        shadowOf(a.contentResolver).registerInputStream(src, ByteArrayInputStream(forcedFile.toString().toByteArray()))
        shadowOf(a).receiveResult(pick.intent, Activity.RESULT_OK, Intent().setData(src))
        assertTrue(a.v<Button>(R.id.late_go).isEnabled)
        a.v<EditText>(R.id.late_pass).setText(phrase)
        a.v<Button>(R.id.late_go).performClick()
        waitFor { a.v<TextView>(R.id.late_msg).visibility == View.VISIBLE }
        assertNotEquals("ancienne phrase refusée", forcedFile.getString("key_id"), app.vault.keyId())
        // Le même fichier, sa phrase.
        a = home()
        a.v<Button>(R.id.late_choose).performClick()
        val pick2 = shadowOf(a).nextStartedActivityForResult
        shadowOf(a.contentResolver).registerInputStream(src, ByteArrayInputStream(forcedFile.toString().toByteArray()))
        shadowOf(a).receiveResult(pick2.intent, Activity.RESULT_OK, Intent().setData(src))
        a.v<EditText>(R.id.late_pass).setText(autre)
        a.v<Button>(R.id.late_go).performClick()
        waitFor { app.vault.keyId() == forcedFile.getString("key_id") && app.lastSync()?.ok == true }
        assertEquals("secret de l'entrée toujours lisible", 1, app.entries.decryptAll(app.vault.peekKey()!!).first.size)
    }

    @Test fun `renouveler la cle depuis le telephone, puis renouvellement mensuel au deverrouillage`() {
        val lab = FakeLab()
        val app = connectedPhone(lab)
        val old = app.vault.keyId()
        var a = home()
        assertEquals(View.VISIBLE, a.v<View>(R.id.rotate_box).visibility)
        a.v<RadioButton>(R.id.rotate_forcee).isChecked = true
        assertEquals(View.VISIBLE, a.v<View>(R.id.rotate_leak).visibility)
        a.v<RadioButton>(R.id.rotate_douce).isChecked = true
        assertEquals(View.GONE, a.v<View>(R.id.rotate_new1).visibility)
        a.v<EditText>(R.id.rotate_old).setText(phrase)
        a.v<Button>(R.id.rotate_go).performClick()
        clickPositive()
        waitFor { app.vault.keyId() != old && app.rotation.pending == null && app.lastSync()?.ok == true }
        val d = lab.json(EntryStore.DESCRIPTOR_PATH)!!
        assertEquals(2, d.getInt("version")); assertEquals("douce", d.getString("mode"))
        assertEquals(app.vault.keyId(), d.getString("key_id"))
        assertTrue(lab.json(EntryStore.PASSAGE_PATH) != null)
        assertTrue(app.rotation.mustBackUp)

        // Un mois plus tard : le déverrouillage par la phrase renouvelle la clé de lui-même.
        val k1 = app.vault.keyId()
        app.clockOffsetForTests += 31L * 86_400_000
        app.vault.lock(); app.onLocked()
        a = home()
        a.v<EditText>(R.id.unlock_pass).setText(phrase)
        a.v<Button>(R.id.unlock_go).performClick()
        waitFor { app.vault.peekKey() != null && app.vault.keyId() != k1 && app.rotation.pending == null }
        assertEquals(2, lab.json(EntryStore.DESCRIPTOR_PATH)!!.getInt("generation"))
        assertTrue(CoffreCrypto.parsePassage(lab.files[EntryStore.PASSAGE_PATH]!!.first).getString("from") == k1)
    }

}
