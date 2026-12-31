package io.github.sacha37420.coffre.core

import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.text.Normalizer
import java.time.Instant
import java.util.UUID

/** Modèle d'entrée (docs/FORMAT.md §3) — mêmes règles que src/lib/entries.js et src/lib/sites.js. */
object Entries {
    /** « exemple.fr/login » ou « https://exemple.fr/x » → origine exacte. */
    fun normalizeOrigin(input: String): String {
        var text = input.trim()
        if (text.isEmpty()) throw CoffreException("format", "Adresse de site vide.")
        if (!Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://").containsMatchIn(text)) text = "https://$text"
        val u = try { URI(text) } catch (e: Exception) { throw CoffreException("format", "Adresse de site invalide.") }
        val scheme = u.scheme?.lowercase()
        val host = u.host?.lowercase()
        if ((scheme != "https" && scheme != "http") || host.isNullOrEmpty()) throw CoffreException("format", "Adresse de site invalide.")
        val default = if (scheme == "https") 443 else 80
        return if (u.port == -1 || u.port == default) "$scheme://$host" else "$scheme://$host:${u.port}"
    }

    private fun iso(ms: Long) = Instant.ofEpochMilli(ms).toString().let {
        // Même forme que JavaScript (toISOString) : millisecondes sur trois chiffres.
        if (it.length == 20) it.dropLast(1) + ".000Z" else it
    }

    private fun nextStamp(prev: String, now: Long): String {
        val t = iso(now)
        return if (t > prev) t else iso(Instant.parse(prev).toEpochMilli() + 1)
    }

    private fun clean(name: String, origins: List<String>, username: String, password: String, notes: String): JSONObject {
        val o = origins.map { normalizeOrigin(it) }.distinct()
        val n = name.trim().ifEmpty { o.firstOrNull()?.let { URI(it).host } ?: "" }
        if (n.isEmpty()) throw CoffreException("format", "Donnez un nom ou une adresse de site.")
        return JSONObject().put("name", n.take(200)).put("origins", JSONArray(o)).put("username", username.take(500))
            .put("password", password.take(2000)).put("notes", notes.take(10_000))
    }

    fun newEntry(name: String, origins: List<String>, username: String, password: String, notes: String = "", now: Long = System.currentTimeMillis()): JSONObject {
        val t = iso(now)
        val c = clean(name, origins, username, password, notes)
        return JSONObject().put("id", UUID.randomUUID().toString()).put("type", "login").put("name", c.getString("name"))
            .put("origins", c.getJSONArray("origins")).put("username", c.getString("username")).put("password", c.getString("password"))
            .put("notes", c.getString("notes")).put("created", t).put("updated", t).put("password_changed", t).put("deleted", false)
    }

    /** Date du dernier changement du mot de passe lui-même (docs/FORMAT.md §3), seulement s'il a changé. */
    private fun stampPassword(before: JSONObject, after: JSONObject): JSONObject {
        if (after.optString("password") != before.optString("password")) after.put("password_changed", after.getString("updated"))
        return after
    }

    const val AGE_RECENT_DAYS = 30L
    const val AGE_OLD_DAYS = 365L

    /** Âge d'un mot de passe : niveau (« recent », « surveiller », « ancien », « inconnu »), date, jours écoulés. */
    class Age(val level: String, val since: String?, val days: Long?)

    /**
     * Même règle que `passwordAge` de src/lib/entries.js : moins de 30 jours récent, moins d'un an à surveiller, au-delà
     * à changer ; sans `password_changed` (enregistré avant la 0.10.0) ou date illisible : « inconnu », à remplacer en
     * priorité ; null sans mot de passe.
     */
    fun passwordAge(e: JSONObject, now: Long = System.currentTimeMillis()): Age? {
        if (e.optBoolean("deleted") || e.optString("password").isEmpty()) return null
        val since = e.optString("password_changed")
        val t = try { Instant.parse(since).toEpochMilli() } catch (x: Exception) { return Age("inconnu", null, null) }
        val days = maxOf(0L, Math.floorDiv(now - t, 86_400_000L))
        val exact = (now - t) / 86_400_000.0
        val level = if (exact < AGE_RECENT_DAYS) "recent" else if (exact < AGE_OLD_DAYS) "surveiller" else "ancien"
        return Age(level, since, days)
    }

    /** Texte d'une pastille, comme `ageBadgeText` de l'extension. */
    fun ageBadgeText(a: Age): String =
        if (a.level == "inconnu") "date inconnue · à remplacer" else "${AGE_LABELS[a.level]} · changé ${ageText(a.days ?: 0)}"

    /** Durée lisible, comme `ageText` de l'extension. */
    fun ageText(days: Long): String = when {
        days < 1 -> "aujourd'hui"
        days < 60 -> "il y a $days jour${if (days > 1) "s" else ""}"
        days < 730 -> "il y a ${(days / 30.44).toInt()} mois"
        else -> "il y a ${(days / 365.25).toInt()} ans"
    }

    val AGE_LABELS = mapOf("recent" to "récent", "surveiller" to "à surveiller", "ancien" to "à changer", "inconnu" to "date inconnue")

    fun withPassword(entry: JSONObject, password: String, now: Long = System.currentTimeMillis()): JSONObject {
        if (entry.optBoolean("deleted")) throw CoffreException("format", "Cette entrée a été supprimée.")
        return stampPassword(entry, JSONObject(entry.toString()).put("password", password.take(2000)).put("updated", nextStamp(entry.getString("updated"), now)))
    }

    /** Modification complète (nom, sites, identifiant, mot de passe, notes) ; `updated` strictement croissant. */
    fun edit(entry: JSONObject, name: String, origins: List<String>, username: String, password: String, notes: String,
             now: Long = System.currentTimeMillis()): JSONObject {
        if (entry.optBoolean("deleted")) throw CoffreException("format", "Cette entrée a été supprimée.")
        val c = clean(name, origins, username, password, notes)
        return stampPassword(entry, JSONObject(entry.toString()).put("name", c.getString("name")).put("origins", c.getJSONArray("origins"))
            .put("username", c.getString("username")).put("password", c.getString("password")).put("notes", c.getString("notes"))
            .put("updated", nextStamp(entry.getString("updated"), now)))
    }

    /** Suppression : pierre tombale, champs secrets vidés (docs/FORMAT.md §3). */
    fun tombstone(entry: JSONObject, now: Long = System.currentTimeMillis()): JSONObject = JSONObject()
        .put("id", entry.getString("id")).put("type", entry.optString("type", "login")).put("name", "").put("origins", JSONArray())
        .put("username", "").put("password", "").put("notes", "").put("created", entry.getString("created"))
        .put("updated", nextStamp(entry.getString("updated"), now)).put("deleted", true)

    fun origins(e: JSONObject): List<String> = e.optJSONArray("origins")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList()

    /** Entrées vivantes de l'origine exacte, triées par nom puis identifiant. */
    fun forOrigin(entries: List<JSONObject>, origin: String): List<JSONObject> = entries
        .filter { !it.optBoolean("deleted") && origin in origins(it) }
        .sortedWith(compareBy({ it.optString("name").lowercase() }, { it.optString("username").lowercase() }))

    /** Après une saisie : null (déjà enregistré tel quel), ou nouveau / mise à jour d'une entrée existante. */
    class Proposal(val kind: String, val entryId: String?)

    fun proposalFor(entries: List<JSONObject>, origin: String, username: String, password: String): Proposal? {
        val same = forOrigin(entries, origin)
        if (same.any { it.optString("username") == username && it.optString("password") == password }) return null
        val existing = same.firstOrNull { it.optString("username") == username }
        return if (existing != null) Proposal("maj", existing.getString("id")) else Proposal("nouveau", null)
    }

    private fun fold(s: String) = Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{M}"), "").lowercase()

    /** Recherche sans accents ni casse, plusieurs mots ; pierres tombales masquées. */
    fun search(entries: List<JSONObject>, query: String): List<JSONObject> {
        val words = fold(query).split(Regex("\\s+")).filter { it.isNotEmpty() }
        return entries.filter { !it.optBoolean("deleted") }.filter { e ->
            val hay = fold((listOf(e.optString("name"), e.optString("username")) + origins(e)).joinToString(" "))
            words.all { hay.contains(it) }
        }.sortedWith(compareBy({ fold(it.optString("name")) }, { it.optString("id") }))
    }
}
