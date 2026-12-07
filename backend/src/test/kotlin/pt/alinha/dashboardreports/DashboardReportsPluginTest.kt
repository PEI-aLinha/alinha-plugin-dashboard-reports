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
    fun `portfolio and traceability are the consultant's, the dashboard also the Designated Officer's, never the analyst's`() {
        assertEquals(setOf("portfolio:read", "traceability:read", "dashboard:read"), manifest.permissions)
        assertEquals(
            mapOf(
                "consultant" to setOf("portfolio:read", "traceability:read", "dashboard:read"),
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
