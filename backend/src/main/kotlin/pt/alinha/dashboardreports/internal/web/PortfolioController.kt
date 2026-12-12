package pt.alinha.dashboardreports.internal.web

import org.springframework.http.HttpStatus
import org.springframework.http.ProblemDetail
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.bind.annotation.RestControllerAdvice
import pt.alinha.core.access.RequiresPermission
import pt.alinha.core.tenant.TenantAgnostic
import pt.alinha.dashboardreports.internal.portfolio.PortfolioClient
import pt.alinha.dashboardreports.internal.portfolio.PortfolioQuery

private const val DEFAULT_PAGE_SIZE = 20
private const val MAX_PAGE_SIZE = 100

/** `page` below 0 or `pageSize` outside 1..100. */
class InvalidPageException(val field: String) : RuntimeException("Invalid query parameter $field")

/** `PortfolioPage` in the contract: `PortfolioSummary` plus `PageMeta`. */
data class PortfolioPage(val items: List<PortfolioClient>, val page: Int, val pageSize: Int, val total: Long)

/**
 * The consultant's portfolio dashboard (dashboard-reports#23, `/portfolio/overview`). No `X-Alinha-Tenant`: it reads
 * every client in the token's `tenants` claim, never one chosen by the caller (ADR 0006, ADR 0010).
 *
 * Paging is additive: without `page` and `pageSize` the whole `PortfolioSummary`, as always; with either, a
 * `PortfolioPage` (a `PortfolioSummary` that also has `page`, `pageSize` and `total`). Clients are ordered by tenant id.
 */
@RestController
@RequestMapping("/api/dashboard-reports/portfolio")
class PortfolioController(private val portfolio: PortfolioQuery) {

    @TenantAgnostic
    @RequiresPermission("portfolio", "read")
    @GetMapping
    fun summary(@RequestParam(required = false) page: Int?, @RequestParam(required = false) pageSize: Int?): Any {
        val all = portfolio.summary()
        if (page == null && pageSize == null) return all
        val number = page ?: 0
        val size = pageSize ?: DEFAULT_PAGE_SIZE
        if (number < 0) throw InvalidPageException("page")
        if (size !in 1..MAX_PAGE_SIZE) throw InvalidPageException("pageSize")
        val from = number.toLong() * size
        val items = if (from >= all.items.size) emptyList() else all.items.subList(from.toInt(), minOf(all.items.size.toLong(), from + size).toInt())
        return PortfolioPage(items, number, size, all.items.size.toLong())
    }
}

@RestControllerAdvice(basePackageClasses = [PortfolioController::class])
class PortfolioProblems {
    @ExceptionHandler
    fun invalidPage(e: InvalidPageException): ProblemDetail =
        ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Há dados por corrigir.").apply {
            setProperty("code", "VALIDATION_FAILED")
            setProperty("errors", listOf(mapOf("field" to e.field, "message" to "Este valor não é válido.")))
        }
}
