package pt.alinha.dashboardreports.internal.readiness

import pt.alinha.core.aigateway.AssistantFact
import java.util.Locale

private val STATUS_WORDS = mapOf(
    ReadinessStatus.READY to "pronto para a avaliação",
    ReadinessStatus.CLOSE to "perto de estar pronto",
    ReadinessStatus.IN_PROGRESS to "ainda em preparação",
    ReadinessStatus.UNKNOWN to "estado desconhecido",
)

private fun plural(n: Int, one: String, many: String) = if (n == 1) "1 $one" else "$n $many"

/**
 * The readiness as plain facts for the assistant (ADR 0023) and for the AI summary on the page: the engine's numbers
 * in words, nothing the model could use to change a status. Coverage is unknown, never 0, when the engine did not give it.
 */
fun readinessFacts(readiness: AuditReadiness): List<AssistantFact> {
    if (readiness.frameworks.isEmpty()) {
        return listOf(AssistantFact("Prontidão", "ainda não há nenhuma avaliação validada: o primeiro passo é concluir e validar a avaliação"))
    }
    val frameworks = readiness.frameworks.map {
        val coverage = it.coverage?.let { c -> "${String.format(Locale.ROOT, "%.0f", c * 100)}%" } ?: "desconhecida"
        val gaps = it.openGaps?.let { g -> plural(g, "lacuna", "lacunas") } ?: "lacunas desconhecidas"
        AssistantFact(it.framework, "${STATUS_WORDS.getValue(it.status)}; cobertura $coverage; $gaps")
    }
    val system = AssistantFact(
        "Verificações automáticas",
        "${readiness.system.checksPassing} a passar; ${readiness.system.checksFailing} a falhar",
    )
    val team = readiness.team
    val teamParts = mutableListOf(plural(team.openGaps, "lacuna por fechar", "lacunas por fechar"))
    teamParts += plural(team.overdueActions, "ação em atraso", "ações em atraso")
    team.nextDueOn?.let { teamParts += "próximo prazo $it" }
    return frameworks + system + AssistantFact("Trabalho da equipa", teamParts.joinToString("; "))
}
