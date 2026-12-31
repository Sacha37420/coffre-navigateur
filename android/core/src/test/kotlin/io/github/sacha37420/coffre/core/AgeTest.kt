package io.github.sacha37420.coffre.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Test

/** Mêmes cas que tests/age.test.mjs (lot 16). */
class AgeTest {
    private val day = 86_400_000L
    private val t0 = 1_735_689_600_000L // 2025-01-01T00:00:00Z

    @Test fun `seuils`() {
        val e = Entries.newEntry("Banque", emptyList(), "", "x", now = t0)
        assertEquals(e.getString("created"), e.getString("password_changed"))
        assertEquals("recent", Entries.passwordAge(e, t0 + 29 * day)!!.level)
        assertEquals("surveiller", Entries.passwordAge(e, t0 + 30 * day)!!.level)
        assertEquals("surveiller", Entries.passwordAge(e, t0 + 364 * day)!!.level)
        assertEquals("ancien", Entries.passwordAge(e, t0 + 365 * day)!!.level)
    }

    @Test fun `seul un changement du mot de passe remet l'age a zero`() {
        val e = Entries.newEntry("Mail", emptyList(), "moi", "ancien", now = t0)
        val notes = Entries.edit(e, "Mail", emptyList(), "autre", "ancien", "note", now = t0 + 400 * day)
        assertEquals(e.getString("password_changed"), notes.getString("password_changed"))
        assertEquals("ancien", Entries.passwordAge(notes, t0 + 401 * day)!!.level)
        val pw = Entries.withPassword(notes, "nouveau", now = t0 + 402 * day)
        assertEquals(pw.getString("updated"), pw.getString("password_changed"))
        assertEquals("recent", Entries.passwordAge(pw, t0 + 403 * day)!!.level)
        val same = Entries.edit(pw, "Mail", emptyList(), "autre", "nouveau", "note", now = t0 + 500 * day)
        assertEquals(pw.getString("password_changed"), same.getString("password_changed"))
    }

    @Test fun `entree sans le champ ou date illisible - date inconnue, a remplacer`() {
        val e = Entries.newEntry("Vieux", emptyList(), "", "x", now = t0)
        e.remove("password_changed")
        val a = Entries.passwordAge(e, t0 + day)!!
        assertEquals("inconnu", a.level)
        assertNull(a.since)
        assertEquals("date inconnue · à remplacer", Entries.ageBadgeText(a))
        assertEquals("inconnu", Entries.passwordAge(JSONObject(e.toString()).put("password_changed", "pas une date"), t0)!!.level)
        val replaced = Entries.withPassword(e, "neuf", now = t0 + 2 * day)
        assertEquals("recent", Entries.passwordAge(replaced, t0 + 3 * day)!!.level)
    }

    @Test fun `pas d'age sans mot de passe ni pour une pierre tombale`() {
        assertNull(Entries.passwordAge(Entries.newEntry("Sans", emptyList(), "", "", now = t0), t0))
        assertNull(Entries.passwordAge(Entries.tombstone(Entries.newEntry("x", emptyList(), "", "p", now = t0), t0 + day), t0 + 2 * day))
    }

    @Test fun `durees lisibles`() {
        assertEquals("aujourd'hui", Entries.ageText(0))
        assertEquals("il y a 1 jour", Entries.ageText(1))
        assertEquals("il y a 12 jours", Entries.ageText(12))
        assertEquals("il y a 3 mois", Entries.ageText(95))
        assertEquals("il y a 2 ans", Entries.ageText(800))
    }
}
