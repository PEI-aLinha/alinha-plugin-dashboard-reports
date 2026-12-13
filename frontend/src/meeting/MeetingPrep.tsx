import { useInlineAssistant, useHost } from '@alinha/plugin-sdk'
import { InlineAi } from '@alinha/ui'

/** Asked of the agent; it reads the client's briefing, readiness, roadmap and risks with its own tools. */
export const MEETING_QUESTION =
  'Prepara-me para uma reunião com este cliente: o que mudou desde a última vez, o que está em atraso, ' +
  'o que a plataforma já verifica sozinha e o que devo propor que a equipa do cliente faça a seguir. ' +
  'Responde com pontos curtos.'

/**
 * "Preparar reunião" on a client's overview (consultant): an AI-labelled brief of what changed, what is late and what
 * to propose, from the same data the pages show. Proposal only: it is not stored and changes nothing; the consultant
 * decides what to say.
 */
export function MeetingPrep() {
  const { can } = useHost()
  const ai = useInlineAssistant()
  if (!can('conversation', 'write')) return null
  return <InlineAi className="mb-6" label="Preparar reunião com IA" question={MEETING_QUESTION} {...ai} />
}
