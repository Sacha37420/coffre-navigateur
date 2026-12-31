package io.github.sacha37420.coffre

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.text.style.StyleSpan
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.ListView
import android.widget.SimpleAdapter
import android.widget.TextView
import io.github.sacha37420.coffre.core.Entries
import io.github.sacha37420.coffre.core.Solidite
import org.json.JSONObject

/** « Mes mots de passe » : liste triée et recherche. Les entrées en clair ne vivent qu'en mémoire de l'écran. */
class EntreesActivity : Activity() {
    private var entries: List<JSONObject> = emptyList()
    private var shown: List<JSONObject> = emptyList()
    private val handler = Handler(Looper.getMainLooper())
    private val watch = object : Runnable {
        override fun run() {
            if (coffre.vault.peekKey() == null) return close()
            handler.postDelayed(this, 15_000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
        setContentView(R.layout.screen_entrees)
        findViewById<EditText>(R.id.e_recherche).addTextChangedListener(object : TextWatcher {
            override fun afterTextChanged(s: Editable?) = render()
            override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
        })
        findViewById<Button>(R.id.e_ajouter).setOnClickListener { startActivity(Intent(this, FicheActivity::class.java)) }
        findViewById<ListView>(R.id.e_liste).setOnItemClickListener { _, _, pos, _ ->
            startActivity(Intent(this, FicheActivity::class.java).putExtra(FicheActivity.EXTRA_ID, shown[pos].getString("id")))
        }
    }

    override fun onResume() {
        super.onResume()
        val v = coffre.vault.key() ?: return close()
        entries = coffre.entries.decryptAll(v).first
        render()
        handler.postDelayed(watch, 15_000)
    }

    override fun onPause() {
        super.onPause()
        handler.removeCallbacks(watch)
    }

    override fun onUserInteraction() {
        super.onUserInteraction()
        coffre.vault.key()
    }

    private fun close() {
        entries = emptyList()
        shown = emptyList()
        finish()
    }

    private fun render() {
        val q = findViewById<EditText>(R.id.e_recherche).text.toString()
        shown = Entries.search(entries, q)
        val total = entries.count { !it.optBoolean("deleted") }
        findViewById<TextView>(R.id.e_compte).text = if (q.isBlank()) getString(R.string.entrees_compte, total)
        else getString(R.string.entrees_compte_filtre, shown.size, total)
        findViewById<TextView>(R.id.e_vide).visibility = if (total == 0) View.VISIBLE else View.GONE
        val ratings = Solidite.rateAll(entries, coffre.commonPasswords)
        val weak = ratings.values.count { it.level == "tres_faible" }
        val reused = ratings.values.count { "reutilise" in it.reasons || "semblable" in it.reasons }
        val ages = entries.mapNotNull { Entries.passwordAge(it) }
        val old = ages.count { it.level == "ancien" }
        val unknown = ages.count { it.level == "inconnu" }
        val watch = ages.count { it.level == "surveiller" }
        findViewById<TextView>(R.id.e_age).apply {
            visibility = if (weak + reused + old + unknown + watch > 0) View.VISIBLE else View.GONE
            text = listOfNotNull(
                if (weak > 0) getString(R.string.force_tres_faible, weak) else null,
                if (reused > 0) getString(R.string.force_reutilise, reused) else null,
                if (unknown > 0) getString(R.string.age_inconnu, unknown) else null,
                if (old > 0) getString(R.string.age_ancien, old) else null,
                if (watch > 0) getString(R.string.age_surveiller, watch) else null,
                getString(R.string.force_pourquoi), getString(R.string.age_pourquoi)).joinToString("\n")
        }
        val rows = shown.map { e ->
            val sous = SpannableStringBuilder()
            ratings[e.optString("id")]?.let { s -> appendStrength(sous, s, this); sous.append("\n") }
            Entries.passwordAge(e)?.let { a -> appendAge(sous, a, this); sous.append("\n") }
            sous.append((listOf(e.optString("username")) + Entries.origins(e).map { Saisie.host(it) }).filter { it.isNotEmpty() }.joinToString(" · "))
            mapOf("titre" to e.optString("name"), "sous" to sous)
        }
        findViewById<ListView>(R.id.e_liste).adapter = SimpleAdapter(this, rows, android.R.layout.simple_list_item_2,
            arrayOf("titre", "sous"), intArrayOf(android.R.id.text1, android.R.id.text2)).apply {
            // Garde la couleur de la pastille (SimpleAdapter ne garde sinon que le texte).
            viewBinder = SimpleAdapter.ViewBinder { view, data, _ -> if (data is CharSequence && view is TextView) { view.text = data; true } else false }
        }
    }

    companion object {
        /** « ◆ solidité : très faible · réutilisé » : couleur et libellé. */
        fun appendStrength(sb: SpannableStringBuilder, s: Solidite.Rating, ctx: android.content.Context) {
            val start = sb.length
            sb.append("◆ solidité : ${Solidite.LEVEL_LABELS[s.level]}")
            if ("reutilise" in s.reasons) sb.append(" · réutilisé") else if ("semblable" in s.reasons) sb.append(" · presque réutilisé")
            val color = when (s.level) { "fort", "correct" -> R.color.ok; "faible" -> R.color.warn; else -> R.color.danger }
            sb.setSpan(ForegroundColorSpan(ctx.getColor(color)), start, sb.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            sb.setSpan(StyleSpan(android.graphics.Typeface.BOLD), start, sb.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }

        /** « ● à changer · changé il y a 2 ans » : pastille et libellé colorés, la couleur n'est jamais seule. */
        fun appendAge(sb: SpannableStringBuilder, a: Entries.Age, ctx: android.content.Context) {
            val start = sb.length
            sb.append(if (a.level == "inconnu") "○ " else "● ").append(Entries.ageBadgeText(a))
            val color = when (a.level) { "recent" -> R.color.ok; "surveiller" -> R.color.warn; else -> R.color.danger }
            val c = ctx.getColor(color)
            sb.setSpan(ForegroundColorSpan(c), start, sb.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            sb.setSpan(StyleSpan(android.graphics.Typeface.BOLD), start, sb.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
    }
}
