package pt.alinha.dashboardreports.internal.dashboard

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test

class ClientDashboardConsultantTest {
    @Test
    fun `toString masks the name, e-mail and emergency phone, so a log line never carries them`() {
        // Arrange
        val consultant = ClientDashboardConsultant("Ana Sousa", "ana@consultora.pt", "+351912345678")

        // Act
        val text = consultant.toString()

        // Assert
        assertThat(text).doesNotContain("Ana", "ana@consultora.pt", "912345678")
        assertThat(text).isEqualTo("ClientDashboardConsultant(name=***, email=***, emergencyPhone=***)")
    }

    @Test
    fun `toString shows which details are missing`() {
        assertThat(ClientDashboardConsultant(null, null, null).toString())
            .isEqualTo("ClientDashboardConsultant(name=null, email=null, emergencyPhone=null)")
    }
}
