package io.github.sacha37420.coffre.core

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import java.time.Instant
import java.util.UUID
import java.util.concurrent.TimeUnit

/** Mêmes cas que tests/rotation.test.mjs (docs/FORMAT.md §8), et vecteurs croisés v2 dans les deux sens. */
class RotationTest {
    private val root = File(System.getProperty("coffre.racine") ?: "../..")
    private val P = "cheval agrafe batterie correcte"
    private val P2 = "nouvelle phrase bien plus longue"
    private val DAY = 86_400L

    private class Clock(var t: Instant)

    private class Server : RemoteFiles {
        val files = linkedMapOf<String, Pair<String, String>>()
        var n = 0
        var broken = false
        override fun list(ns: String, prefix: String) = files.filterKeys { it.startsWith(prefix) }.map { RemoteFiles.Item(it.key, it.value.second) }
        override fun read(ns: String, path: String) = files[path]?.first
        override fun write(ns: String, path: String, text: String): String {
            if (broken) throw CoffreException("reseau", "Le lab est injoignable.")
            val u = Instant.ofEpochSecond(1_800_000_000L + ++n).toString()
            files[path] = text to u
            return u
        }
        override fun remove(ns: String, path: String) { files.remove(path) }
        fun snapshot() = files.map { it.key to it.value.first }.sortedBy { it.first }.toString()
        fun json(path: String) = files[path]?.let { JSONObject(it.first) }
        fun entryKeys() = files.filterKeys { it.startsWith(EntryStore.ENTRIES_PREFIX) }.values.map { JSONObject(it.first).getString("key_id") }.toSet()
    }

    private class MemVault : VaultStorage {
        var kf: JSONObject? = null; var min: Int? = null
        override fun readKeyFile() = kf?.let { JSONObject(it.toString()) }
        override fun writeKeyFile(keyFile: JSONObject) { kf = JSONObject(keyFile.toString()) }
        override fun deleteKeyFile() { kf = null }
        override fun readAutoLockMinutes() = min
        override fun writeAutoLockMinutes(minutes: Int) { min = minutes }
    }

    private class MemFiles : EntryFiles, RotationStorage {
        var j: String? = null
        override fun load() = j?.let { JSONObject(it) }
        override fun save(state: JSONObject) { j = state.toString() }
        override fun read() = load()
        override fun write(state: JSONObject?) { j = state?.toString() }
    }

    private inner class Device(val server: Server, keyFile: JSONObject, val clock: Clock) {
        val vault = VaultState(MemVault()) { clock.t.toEpochMilli() }
        val entries = EntryStore(MemFiles())
        val rot = KeyRotation(MemFiles(), vault, entries) { clock.t }
        init { vault.install(keyFile, P) }
        fun sync() = rot.sync(server, "moi")!!
        fun put(e: JSONObject) = entries.put(vault.key()!!, e)
        fun all() = entries.decryptAll(vault.peekKey()!!).first.sortedBy { it.getString("name") }
        fun keyId() = vault.keyId()!!
    }

    private fun entry(name: String, password: String = "p", updated: String = "2026-12-31T10:00:00.000Z", id: String = UUID.randomUUID().toString()) =
        JSONObject().put("id", id).put("type", "login").put("name", name).put("origins", JSONArray()).put("username", "")
            .put("password", password).put("notes", "").put("created", "2026-12-31T10:00:00.000Z").put("updated", updated).put("deleted", false)

    private fun setup(): Triple<Device, Device, JSONObject> {
        val clock = Clock(Instant.parse("2026-12-31T10:00:00Z"))
        val server = Server()
        val (keyFile, _) = CoffreCrypto.createVault(P, now = clock.t)
        val a = Device(server, keyFile, clock)
        val b = Device(server, keyFile, clock)
        val e1 = entry("Banque", "secret-1")
        a.put(e1)
        a.sync(); b.sync()
        return Triple(a, b, e1)
    }

    private inline fun expect(code: String, block: () -> Unit) {
        try { block(); fail("attendu : $code") } catch (e: CoffreException) { assertEquals(e.message, code, e.code) }
    }

    @Test fun `rotation douce - nouvelle cle, passage, entrees rechiffrees, rien en clair`() {
        val (a, _, _) = setup()
        val old = a.keyId()
        val kf = a.rot.start("douce", P)
        a.sync()
        val d = a.server.json(EntryStore.DESCRIPTOR_PATH)!!
        assertEquals(2, d.getInt("version")); assertEquals(1, d.getInt("generation"))
        assertEquals(kf.getString("key_id"), d.getString("key_id"))
        assertEquals(old, d.getJSONObject("previous").getString("key_id"))
        val p = a.server.json(EntryStore.PASSAGE_PATH)!!
        assertEquals(old, p.getString("from")); assertEquals(d.getString("key_id"), p.getString("to"))
        assertEquals(DAY * 7, Instant.parse(p.getString("expires")).epochSecond - Instant.parse(p.getString("created")).epochSecond)
        assertEquals(setOf(d.getString("key_id")), a.server.entryKeys())
        assertTrue(a.server.files.values.none { it.first.contains("secret-1") || it.first.contains("Banque") })
        assertTrue(a.rot.mustBackUp)
        assertEquals("secret-1", a.all()[0].getString("password"))
    }

    @Test fun `appareil en retard pendant la periode - n'ecrit rien, recupere la cle avec sa phrase`() {
        val (a, b, e1) = setup()
        b.put(JSONObject(e1.toString()).put("password", "modifie-sur-B").put("updated", "2026-12-31T11:00:00.000Z"))
        a.rot.start("douce", P); a.sync()
        val before = a.server.snapshot()
        val r = b.sync()
        assertTrue(r.late?.passage != null)
        assertEquals(before, a.server.snapshot())
        assertTrue(KeyRotation.lateMessage(r.late!!).contains("plus à jour"))
        expect("phrase_ou_fichier") { b.rot.adopt("mauvaise phrase de passe") }
        b.rot.adopt(P)
        assertEquals(a.keyId(), b.keyId())
        b.sync(); a.sync()
        assertEquals("modifie-sur-B", a.all()[0].getString("password"))
        assertEquals(setOf(a.keyId()), a.server.entryKeys())
        b.vault.lock(); b.vault.unlock(P)
        assertEquals("modifie-sur-B", b.all()[0].getString("password"))
    }

    @Test fun `apres la periode - recuperation refusee, reimport du fichier`() {
        val (a, b, e1) = setup()
        b.put(JSONObject(e1.toString()).put("notes", "note de B").put("updated", "2026-12-31T10:00:01.000Z"))
        a.rot.start("douce", P); a.sync()
        b.clock.t = b.clock.t.plusSeconds(8 * DAY) // horloge commune aux deux appareils
        a.vault.unlock(P); b.vault.unlock(P)
        val before = a.server.snapshot()
        val r = b.sync()
        assertNull(r.late!!.passage)
        assertEquals(before, a.server.snapshot())
        expect("rotation_forcee") { b.rot.adopt(P) }
        b.rot.importKey(a.vault.keyFile()!!, P)
        b.sync()
        assertEquals("note de B", b.all()[0].getString("notes"))
        a.sync()
        assertNull(a.server.json(EntryStore.PASSAGE_PATH))
    }

    @Test fun `rotation forcee - nouvelle phrase exigee, aucun passage, reimport obligatoire`() {
        val (a, b, _) = setup()
        expect("phrase_courte") { a.rot.start("forcee", P) }
        expect("phrase_courte") { a.rot.start("forcee", P, P) }
        val kf = a.rot.start("forcee", P, P2)
        a.sync()
        assertNull(a.server.json(EntryStore.PASSAGE_PATH))
        assertEquals("forcee", a.server.json(EntryStore.DESCRIPTOR_PATH)!!.getString("mode"))
        val before = a.server.snapshot()
        assertNull(b.sync().late!!.passage)
        assertEquals(before, a.server.snapshot())
        expect("rotation_forcee") { b.rot.adopt(P) }
        expect("rotation_forcee") { b.rot.start("douce", P) }
        expect("phrase_ou_fichier") { b.rot.importKey(kf, P) }
        b.rot.importKey(kf, P2)
        b.sync()
        assertEquals("secret-1", b.all()[0].getString("password"))
    }

    @Test fun `faux passage apres une rotation forcee - supprime et signale`() {
        val (a, _, _) = setup()
        val old = a.keyId()
        a.rot.start("forcee", P, P2); a.sync()
        a.server.write("moi", EntryStore.PASSAGE_PATH, JSONObject().put("format", "coffre-navigateur/passage").put("version", 1)
            .put("from", old).put("to", "AAAAAAAAAAAAAAAAAAAAAA").put("generation", 2).put("created", "2026-12-31T10:00:00.000Z")
            .put("expires", "2027-02-01T10:00:00.000Z").put("iv", "AAAAAAAAAAAAAAAA").put("wrapped", "A".repeat(64)).toString())
        assertEquals("passage_suspect", a.sync().alert)
        assertNull(a.server.json(EntryStore.PASSAGE_PATH))
    }

    @Test fun `descripteur altere ou ancien descripteur servi - refus, rien n'est ecrit`() {
        val (a, _, _) = setup()
        val v1 = a.server.files[EntryStore.DESCRIPTOR_PATH]!!.first
        a.rot.start("douce", P); a.sync()
        val d = a.server.json(EntryStore.DESCRIPTOR_PATH)!!
        a.server.write("moi", EntryStore.DESCRIPTOR_PATH, d.put("mode", "forcee").toString())
        var before = a.server.snapshot()
        expect("serveur") { a.sync() }
        assertEquals(before, a.server.snapshot())
        a.server.write("moi", EntryStore.DESCRIPTOR_PATH, v1)
        before = a.server.snapshot()
        expect("autre_cle") { a.sync() }
        assertEquals(before, a.server.snapshot())
    }

    @Test fun `rotation interrompue - reprise, entrees restees sous l'ancienne cle rechiffrees`() {
        val (a, b, _) = setup()
        a.rot.start("douce", P)
        b.put(entry("Mail", "secret-2", "2026-12-31T10:00:05.000Z")); b.sync()
        a.server.broken = true
        expect("reseau") { a.sync() }
        assertTrue(a.rot.pending != null)
        a.server.broken = false
        a.sync()
        assertNull(a.rot.pending)
        assertEquals(setOf(a.keyId()), a.server.entryKeys())
        assertEquals(listOf("Banque", "Mail"), a.all().map { it.getString("name") })
    }

    @Test fun `arret entre l'etat et le fichier de cle - le nouveau fichier est remis`() {
        val (a, _, _) = setup()
        val old = a.vault.keyFile()!!
        a.rot.start("douce", P)
        val next = a.vault.keyFile()!!
        a.vault.restoreKeyFile(old) // comme si l'écriture du fichier de clé n'avait pas eu lieu
        a.rot.recover()
        assertEquals(next.getString("key_id"), a.vault.keyId())
        a.vault.unlock(P)
        a.sync()
        assertEquals("secret-1", a.all()[0].getString("password"))
    }

    @Test fun `jamais deux cles - un appareil en retard ne depose rien`() {
        val (a, b, _) = setup()
        a.rot.start("forcee", P, P2); a.sync()
        val before = a.server.snapshot()
        repeat(3) { b.sync() }
        b.put(entry("Hors ligne")); b.sync()
        assertEquals(before, a.server.snapshot())
    }

    @Test fun `rotation mensuelle - due apres 30 jours, pas sur un appareil en retard`() {
        val (a, b, _) = setup()
        assertFalse(a.rot.due())
        a.clock.t = a.clock.t.plusSeconds(30 * DAY)
        a.vault.unlock(P); b.vault.unlock(P)
        assertTrue(a.rot.due())
        a.rot.start("douce", P); a.sync()
        assertFalse(a.rot.due())
        assertTrue(b.rot.due()) // ne le sait pas encore : la synchronisation faite avant le lui apprend
        b.sync()
        assertFalse(b.rot.due())
    }

    // ---------- Vecteurs croisés v2 ----------

    @Test fun `vecteur v2 produit par l'extension`() {
        val v = JSONObject(File(root, "tests/vecteurs/v2.json").readText())
        val phrase = v.getString("passphrase")
        val old = CoffreCrypto.openKeyFile(v.getJSONObject("oldKeyFile"), phrase)
        val d = CoffreCrypto.parseDescriptor(v.getJSONObject("descriptor").toString())
        val p = CoffreCrypto.parsePassage(v.getJSONObject("passage").toString())
        val raw = CoffreCrypto.openPassage(old, p, Instant.parse(v.getString("now")))
        val next = CoffreCrypto.VaultKey(d.getString("key_id"), CoffreCrypto.importVaultKey(raw))
        CoffreCrypto.verifyDescriptor(next.key, d)
        assertEquals(old.keyId, CoffreCrypto.openPrevious(next.key, d).keyId)
        val fromFile = CoffreCrypto.openKeyFile(v.getJSONObject("newKeyFile"), phrase)
        assertEquals(d.getString("key_id"), fromFile.keyId)
        for (k in listOf(next, fromFile)) {
            assertEquals(v.getJSONObject("entry").toString(), CoffreCrypto.decryptEntry(k, v.getJSONObject("envelope")).toString())
        }
        try { CoffreCrypto.verifyDescriptor(next.key, JSONObject(d.toString()).put("mode", "forcee")); fail() } catch (e: CoffreException) { assertEquals("serveur", e.code) }
        try { CoffreCrypto.openPassage(old, p, Instant.parse("2027-03-01T00:00:00Z")); fail() } catch (e: CoffreException) { assertEquals("rotation_forcee", e.code) }
    }

    @Test fun `rotation produite par Kotlin verifiee par l'extension (Node)`() {
        val node = try { ProcessBuilder("node", "--version").start().waitFor(10, TimeUnit.SECONDS) } catch (e: Exception) { false }
        assumeTrue("node absent : vérification croisée sautée", node)
        val v1 = JSONObject(File(root, "tests/vecteurs/v1.json").readText())
        val phrase = v1.getString("passphrase")
        val oldKf = v1.getJSONObject("keyFile")
        val now = Instant.parse("2026-12-31T10:00:00.123Z")
        val oldRaw = CoffreCrypto.openKeyFileRaw(oldKf, phrase)
        val rot = CoffreCrypto.createRotation(oldRaw, oldKf.getString("key_id"), 0, "douce", phrase, now)
        oldRaw.fill(0); rot.raw.fill(0)
        assertNotEquals(oldKf.getString("key_id"), rot.vault.keyId)
        val e = JSONObject(v1.getJSONObject("entry").toString()).put("name", "Renouvelée sur Android")
        val out = File.createTempFile("rotation-kotlin", ".json")
        try {
            out.writeText(JSONObject().put("passphrase", phrase).put("oldKeyFile", oldKf).put("now", CoffreCrypto.iso(now))
                .put("descriptor", rot.descriptor).put("passage", rot.passage).put("newKeyFile", rot.keyFile)
                .put("envelope", CoffreCrypto.encryptEntry(rot.vault, e)).put("entry", e).toString())
            val p = ProcessBuilder("node", "scripts/verifier-rotation.mjs", out.absolutePath).directory(root).redirectErrorStream(true).start()
            val text = p.inputStream.bufferedReader().readText()
            assertTrue(p.waitFor(60, TimeUnit.SECONDS))
            assertEquals(text, 0, p.exitValue())
            assertTrue(text, text.contains("ok génération 1"))
        } finally {
            out.delete()
        }
    }
}
