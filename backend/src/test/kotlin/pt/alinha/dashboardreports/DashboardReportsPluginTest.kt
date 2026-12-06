package pt.alinha.dashboardreports

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.io.File

class DashboardReportsPluginTest {
    private val manifest = DashboardReportsPlugin().manifest

    @Test
    fun `manifest has the plugin id`() {
        assertEquals("dashboard-reports", manifest.id)
    }

    @Test
    fun `consultants read the portfolio and traceability, the Designated Officer only the dashboard`() {
        assertEquals(setOf("portfolio:read", "traceability:read", "dashboard:read"), manifest.permissions)
        assertEquals(
            mapOf(
                "consultant" to setOf("portfolio:read", "traceability:read", "dashboard:read"),
                // The compliance dashboard (#4); never the analyst.
                "responsible" to setOf("dashboard:read"),
            ),
            manifest.rolePermissions,
        )
    }

    @Test
    fun `plugin yaml lists the same permissions as the manifest`() {
        val pluginYaml = File("../plugin.yaml").readText()
        manifest.permissions.forEach { assertEquals(true, pluginYaml.contains("- $it"), "plugin.yaml is missing $it") }
    }
}
