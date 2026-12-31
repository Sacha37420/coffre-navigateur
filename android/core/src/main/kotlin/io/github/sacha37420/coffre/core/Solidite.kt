package io.github.sacha37420.coffre.core

import org.json.JSONObject
import java.text.Normalizer
import kotlin.math.ln

/**
 * Solidité des mots de passe (lot 18), à l'identique de src/lib/solidite.js : vecteurs croisés
 * tests/vecteurs/solidite.json. Tout se calcule sur l'appareil : rien n'est envoyé.
 */
object Solidite {
    class Rating(var level: String, val reasons: MutableList<String>, var with: List<String> = emptyList())

    val LEVEL_LABELS = mapOf("tres_faible" to "très faible", "faible" to "faible", "correct" to "correct", "fort" to "fort")
    val REASONS = mapOf(
        "courant" to "fait partie des mots de passe les plus utilisés",
        "proche" to "très proche d’un mot de passe courant (majuscules, chiffres ou symboles ajoutés, lettres remplacées)",
        "suite" to "suite ou répétition de caractères",
        "court" to "moins de 8 caractères",
        "chiffres" to "seulement des chiffres",
        "court12" to "moins de 12 caractères",
        "peu_varie" to "peu de variété (ajoutez majuscules, chiffres et symboles, ou allongez-le)",
        "reutilise" to "utilisé aussi pour un autre compte",
        "semblable" to "presque identique à celui d’un autre compte",
    )

    private val LEET = mapOf("@" to "a", "4" to "a", "0" to "o", "3" to "e", "!" to "i", "$" to "s", "5" to "s",
        "7" to "t", "+" to "t", "8" to "b", "9" to "g", "€" to "e")
    private val ROWS = listOf("azertyuiop", "qwertyuiop", "qsdfghjklm", "asdfghjkl", "wxcvbn", "zxcvbnm", "1234567890",
        "abcdefghijklmnopqrstuvwxyz")
    private val STRIP = Regex("^[^\\p{L}]+|[^\\p{L}]+$")

    /** Caractères au sens de JavaScript `[...s]` : points de code. */
    private fun chars(s: String): List<String> {
        val out = mutableListOf<String>()
        var i = 0
        while (i < s.length) { val cp = s.codePointAt(i); out.add(String(Character.toChars(cp))); i += Character.charCount(cp) }
        return out
    }

    private fun nfc(s: String) = Normalizer.normalize(s, Normalizer.Form.NFC)
    private fun lower(pw: String) = nfc(pw).lowercase()
    private fun strip(s: String) = s.replace(STRIP, "")
    private fun leet(s: String, one: String) = chars(s).joinToString("") { if (it == "1") one else LEET[it] ?: it }

    fun bases(pw: String): List<String> {
        val l = lower(pw)
        val out = linkedSetOf(l, strip(l))
        for (one in listOf("i", "l")) {
            out.add(leet(l, one)); out.add(leet(strip(l), one)); out.add(strip(leet(l, one)))
        }
        return out.filter { chars(it).size >= 4 }
    }

    fun similarityKey(pw: String): String? = strip(lower(pw)).takeIf { chars(it).size >= 6 }

    private fun isSequence(l: String): Boolean {
        val c = chars(l)
        if (c.size < 4) return false
        if (c.all { it == c[0] }) return true
        val codes = c.map { it.codePointAt(0) }
        val steps = codes.zipWithNext { a, b -> b - a }
        if (steps.all { it == 1 } || steps.all { it == -1 }) return true
        val rev = c.reversed().joinToString("")
        return ROWS.any { it.contains(l) || it.contains(rev) }
    }

    private fun nearCommon(b: String, common: Set<String>): Boolean {
        val c = chars(b)
        if (c.size < 5) return false
        for (i in c.indices) if (common.contains((c.subList(0, i) + c.subList(i + 1, c.size)).joinToString(""))) return true
        return false
    }

    fun bits(pw: String): Double {
        val c = chars(nfc(pw))
        var pool = 0
        if (c.any { it.length == 1 && it[0] in 'a'..'z' }) pool += 26
        if (c.any { it.length == 1 && it[0] in 'A'..'Z' }) pool += 26
        if (c.any { it.length == 1 && it[0] in '0'..'9' }) pool += 10
        if (c.any { it.length == 1 && (it[0] in ' '..'/' || it[0] in ':'..'@' || it[0] in '['..'`' || it[0] in '{'..'~') }) pool += 33
        if (c.any { it.codePointAt(0) > 126 }) pool += 100
        return if (pool == 0) 0.0 else c.size * (ln(pool.toDouble()) / ln(2.0))
    }

    fun rate(pw: String, common: Set<String>): Rating? {
        if (pw.isEmpty()) return null
        val l = lower(pw)
        val n = chars(nfc(pw)).size
        val reasons = mutableListOf<String>()
        if (common.contains(l)) reasons.add("courant")
        else if (bases(pw).any { common.contains(it) || nearCommon(it, common) }) reasons.add("proche")
        if (isSequence(l)) reasons.add("suite")
        if (n < 8) reasons.add("court")
        if (Regex("^[0-9]+$").matches(l) && n < 10) reasons.add("chiffres")
        if (reasons.isNotEmpty()) return Rating("tres_faible", reasons)
        val b = bits(pw)
        if (n < 12) return Rating("faible", mutableListOf("court12"))
        if (b < 50) return Rating("faible", mutableListOf("peu_varie"))
        if (b < 75) return Rating("correct", mutableListOf())
        return Rating("fort", mutableListOf())
    }

    /** Évaluation d'une liste d'entrées, réutilisation comprise : id → Rating. */
    fun rateAll(entries: List<JSONObject>, common: Set<String>): Map<String, Rating> {
        val live = entries.filter { !it.optBoolean("deleted") && it.optString("password").isNotEmpty() }
        val byPw = live.groupBy { it.getString("password") }
        val byKey = live.mapNotNull { e -> similarityKey(e.getString("password"))?.let { it to e } }.groupBy({ it.first }, { it.second })
        val out = linkedMapOf<String, Rating>()
        for (e in live) {
            val id = e.getString("id"); val pw = e.getString("password")
            val s = rate(pw, common)!!
            val same = byPw[pw]!!.filter { it.getString("id") != id }.map { it.optString("name") }
            val similar = similarityKey(pw)?.let { k -> byKey[k]!!.filter { it.getString("id") != id && it.getString("password") != pw }.map { it.optString("name") } } ?: emptyList()
            if (same.isNotEmpty()) { s.level = "tres_faible"; s.reasons.add("reutilise"); s.with = same }
            else if (similar.isNotEmpty()) {
                if (s.level == "fort" || s.level == "correct") s.level = "faible"
                s.reasons.add("semblable"); s.with = similar
            }
            out[id] = s
        }
        return out
    }

    fun parseCommon(text: String): Set<String> = text.split("\n").map { it.trim() }.filter { it.isNotEmpty() }.toHashSet()
}
