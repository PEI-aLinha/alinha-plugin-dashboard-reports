import { definePlugin } from '@alinha/plugin-sdk'
import { CalendarDays, ClipboardCheck, Gauge, History, Home, LayoutDashboard, ListTree, ShieldCheck } from 'lucide-react'
import { ClientHomePage } from './pages/ClientHomePage'
import { ConsultantOverviewPage } from './pages/DashboardReportsPage'
import { HistoryPage } from './pages/HistoryPage'
import { ReviewQueuePage } from './review/ReviewQueuePage'
import { PortfolioDashboardPage } from './pages/PortfolioDashboardPage'
import { ConsultantCalendarPage } from './calendar/CalendarPage'
import { AuditReadinessPage } from './readiness/AuditReadinessPage'
import { TraceabilityPage } from './traceability/TraceabilityPage'

/**
 * The plugin's frontend entry point. The shell reads this object and mounts
 * the routes and the menu — nothing to register by hand in the shell.
 *   area 'client'     → /org/:org/<path>
 *   area 'consultant' → /portfolio/:org/<path>
 *   area 'portfolio'  → /portfolio/<path> (all clients, no organization; ADR 0006)
 * User-visible text (title, label) is in European Portuguese, plain language
 * (UI requirement in the technical report). Paths are in English.
 *
 * Every entry names the permission that opens it (alinha#209). The client home uses the plugin's own
 * `dashboard:read` (#4): it shows the organization's overall results, which belong to the Designated Officer and
 * not to an analyst (least privilege, docs/rbac.md). The consultant's overview of one client uses `portfolio:read`,
 * the consultant's own permission for their clients.
 */
export default definePlugin({
  id: 'dashboard-reports',
  name: 'Dashboard & Reports',
  routes: {
    client: [
      { path: 'dashboard', handle: { title: 'Início', resource: 'dashboard', action: 'read' }, Component: ClientHomePage },
      { path: 'audit-readiness', handle: { title: 'Pronto para auditoria', resource: 'dashboard', action: 'read' }, Component: AuditReadinessPage },
    ],
    // Portfolio dashboard (#3): every client of the consultant.
    portfolio: [
      { path: 'overview', handle: { title: 'Painel da carteira', resource: 'portfolio' }, Component: PortfolioDashboardPage },
      // Submitted assessments waiting for the consultant, across their clients; only a consultant holds assessment:review.
      { path: 'review', handle: { title: 'Fila de revisão', resource: 'assessment', action: 'review' }, Component: ReviewQueuePage },
    ],
    consultant: [
      { path: 'dashboard', handle: { title: 'Visão geral', resource: 'portfolio' }, Component: ConsultantOverviewPage },
      // Change history (#6): consultant only, read from the core's audit trail.
      { path: 'history', handle: { title: 'Histórico', resource: 'audit' }, Component: HistoryPage },
      // Requirement -> controls -> gaps -> actions -> evidence (alinha#26): consultant only.
      { path: 'traceability', handle: { title: 'Rastreabilidade', resource: 'traceability' }, Component: TraceabilityPage },
      { path: 'audit-readiness', handle: { title: 'Pronto para auditoria', resource: 'dashboard', action: 'read' }, Component: AuditReadinessPage },
      { path: 'calendar', handle: { title: 'Calendário', resource: 'dashboard', action: 'read' }, Component: ConsultantCalendarPage },
    ],
  },
  nav: [
    { label: 'Início', path: 'dashboard', area: 'client', icon: Home, resource: 'dashboard', action: 'read', order: 10, mobileOrder: 10 },
    { label: 'Pronto para auditoria', path: 'audit-readiness', area: 'client', icon: ShieldCheck, resource: 'dashboard', action: 'read', order: 12 },
    { label: 'Pronto para auditoria', path: 'audit-readiness', area: 'consultant', icon: ShieldCheck, resource: 'dashboard', action: 'read', order: 12 },
    { label: 'Calendário', path: 'calendar', area: 'consultant', icon: CalendarDays, resource: 'dashboard', action: 'read', order: 13 },
    { label: 'Visão geral', path: 'dashboard', area: 'consultant', icon: LayoutDashboard, resource: 'portfolio', order: 10 },
    { label: 'Rastreabilidade', path: 'traceability', area: 'consultant', icon: ListTree, resource: 'traceability', order: 40 },
    { label: 'Histórico', path: 'history', area: 'consultant', icon: History, resource: 'audit', order: 900 },
    { label: 'Painel da carteira', path: 'overview', area: 'portfolio', icon: Gauge, resource: 'portfolio', order: 10 },
    { label: 'Fila de revisão', path: 'review', area: 'portfolio', icon: ClipboardCheck, resource: 'assessment', action: 'review', order: 20 },
  ],
})
