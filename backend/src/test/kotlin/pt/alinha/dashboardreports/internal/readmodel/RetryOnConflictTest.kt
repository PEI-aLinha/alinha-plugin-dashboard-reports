package pt.alinha.dashboardreports.internal.readmodel

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.dao.OptimisticLockingFailureException
import pt.alinha.dashboardreports.internal.readmodel.ReadModelListeners.Companion.MAX_ATTEMPTS
import pt.alinha.dashboardreports.internal.readmodel.ReadModelListeners.Companion.retryOnConflict
import java.sql.SQLException

class RetryOnConflictTest {
    @Test
    fun `a conflict is retried and the next attempt wins`() {
        var calls = 0
        retryOnConflict { if (++calls == 1) throw OptimisticLockingFailureException("stale") }
        assertEquals(2, calls)
    }

    @Test
    fun `a duplicate insert counts as a conflict too`() {
        var calls = 0
        retryOnConflict { if (++calls == 1) throw violation("23505") }
        assertEquals(2, calls)
    }

    @Test
    fun `another broken constraint is not retried`() {
        var calls = 0
        assertThrows<DataIntegrityViolationException> { retryOnConflict { calls++; throw violation("23514") } }
        assertEquals(1, calls)
    }

    private fun violation(sqlState: String) =
        DataIntegrityViolationException("constraint", RuntimeException(SQLException("constraint", sqlState)))

    @Test
    fun `after the last attempt the conflict propagates`() {
        var calls = 0
        assertThrows<OptimisticLockingFailureException> { retryOnConflict { calls++; throw OptimisticLockingFailureException("stale") } }
        assertEquals(MAX_ATTEMPTS, calls)
    }

    @Test
    fun `any other failure is not retried`() {
        var calls = 0
        assertThrows<IllegalStateException> { retryOnConflict { calls++; error("another tenant") } }
        assertEquals(1, calls)
    }
}
