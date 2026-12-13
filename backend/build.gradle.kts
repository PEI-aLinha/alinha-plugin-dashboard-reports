// Subproject ":dashboard-reports" of the main repo's build (included automatically by
// its settings.gradle.kts). Does not build outside that checkout.
plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.kotlin.spring)
    alias(libs.plugins.kotlin.jpa)
}

dependencies {
    implementation(platform(libs.spring.boot.bom))
    implementation(platform(libs.spring.modulith.bom))

    implementation(project(":plugin-api"))
    implementation(project(":core"))
    // Only these plugins' `.events` packages, for the read models (dashboard-reports#2), and assessment's `.api`
    // (AssessmentApi: the portfolio's roadmap deadlines and the traceability view's roadmap actions); ModularityTest
    // holds it there.
    // None of them depends on this plugin, so there is no cycle.
    implementation(project(":assessment"))
    implementation(project(":risk-assets"))
    implementation(project(":organization"))

    implementation(libs.spring.boot.starter.webmvc)
    implementation(libs.spring.boot.starter.data.jpa)
    implementation(libs.spring.modulith.starter.core)
    // The board/auditor PDF (dashboard-reports#5): server-side template, no embedded fonts (standard Helvetica).
    // Pinned here, not in the main repo's version catalogue: a plugin owns its own dependencies, so this repo builds
    // against the main repo's main without a coordinated change there.
    implementation("org.apache.pdfbox:pdfbox:3.0.8")

    testImplementation(libs.spring.boot.starter.test)
    // Integration tests: real core RBAC and tenant resolution (TraceabilityTestApplication)
    testImplementation(libs.spring.boot.starter.webmvc.test)
    testImplementation(libs.spring.boot.starter.security.oauth2.resource.server)
    testImplementation(libs.spring.boot.starter.flyway)
    testImplementation(libs.testcontainers.junit.jupiter)
    testImplementation(libs.testcontainers.postgresql)
    testRuntimeOnly(libs.flyway.postgresql)
    testRuntimeOnly(libs.postgresql) // JDBC driver for the Testcontainers database
}
