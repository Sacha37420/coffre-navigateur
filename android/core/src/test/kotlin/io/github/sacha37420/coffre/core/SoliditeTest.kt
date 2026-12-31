package io.github.sacha37420.coffre.core

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Mêmes cas que tests/solidite.test.mjs, et vecteurs croisés tests/vecteurs/solidite.json produits par l'extension. */
class SoliditeTest {
    private val root = File(System.getProperty("coffre.racine") ?: "../..")
    private val common = Solidite.parseCommon(File(root, "src/data/mots-de-passe-courants.txt").readText())
    private val v = JSONObject(File(root, "tests/vecteurs/solidite.json").readText())

    @Test fun `vecteurs croises - memes niveaux, raisons et diversite que l'extension`() {
        val cases = v.getJSONArray("cases")
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val pw = c.getString("password")
            val r = Solidite.rate(pw, common)!!
            assertEquals(pw, c.getString("level"), r.level)
            val reasons = c.getJSONArray("reasons").let { a -> (0 until a.length()).map { a.getString(it) } }
            assertEquals(pw, reasons, r.reasons)
            assertEquals(pw, c.getDouble("bits"), Solidite.bits(pw), 0.001)
        }
    }

    @Test fun `vecteurs croises - reutilisation`() {
        val entries = v.getJSONArray("entries").let { a -> (0 until a.length()).map { a.getJSONObject(it) } }
        val all = Solidite.rateAll(entries, common)
        val rated = v.getJSONObject("rated")
        for (id in rated.keys()) {
            val exp = rated.getJSONObject(id)
            assertEquals(id, exp.getString("level"), all[id]!!.level)
            assertEquals(id, exp.getJSONArray("reasons").let { a -> (0 until a.length()).map { a.getString(it) } }, all[id]!!.reasons)
            val with = exp.optJSONArray("with")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList()
            assertEquals(id, with, all[id]!!.with)
        }
    }

    @Test fun `le generateur donne des mots de passe forts, vide sans note`() {
        repeat(200) { assertEquals("fort", Solidite.rate(Generator.generate(), common)!!.level) }
        assertNull(Solidite.rate("", common))
        assertTrue(Solidite.rate("m0td3p4ss3!", common)!!.reasons == listOf("proche"))
    }
}
