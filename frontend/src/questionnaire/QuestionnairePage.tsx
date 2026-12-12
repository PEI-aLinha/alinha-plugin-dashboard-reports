import { useState } from 'react'
import { useAskAssistant } from '@alinha/plugin-sdk'
import { InlineAi, Note, PageHeader, TextArea } from '@alinha/ui'
import { MAX_QUESTIONS_CHARS, questionnairePrompt } from './questionnaire'

/**
 * "Questionários de clientes": paste the questions a customer sent and get a draft answer to each, from the
 * organization's own data, with its source or "não coberto". Draft only: it is not stored, nothing is sent to the
 * customer, and the person who reads it decides what to answer.
 */
export function QuestionnairePage() {
  const ask = useAskAssistant()
  const [text, setText] = useState('')
  const questions = text.trim()
  return (
    <>
      <PageHeader title="Questionários de clientes" subtitle="Cole as perguntas que um cliente enviou e receba um rascunho de resposta, com a fonte de cada uma." />
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="questionnaire-text" className="text-[0.8125rem] font-semibold text-ink-soft">Perguntas do cliente</label>
          <TextArea id="questionnaire-text" rows={7} maxLength={MAX_QUESTIONS_CHARS} value={text} onChange={(e) => setText(e.target.value)}
            placeholder="Por exemplo: 1. Usam autenticação multifator? 2. Fazem cópias de segurança?" />
          <p className="self-end text-[0.75rem] text-muted">{text.length}/{MAX_QUESTIONS_CHARS}</p>
        </div>
        <Note>
          Cole poucas perguntas de cada vez e sem dados pessoais. O rascunho não fica guardado e não é enviado ao cliente: confirme cada resposta antes de a usar.
        </Note>
        {/* A new text starts a new answer. */}
        <InlineAi key={questions} label="Responder com IA" question={questionnairePrompt(questions)} onAsk={ask} disabled={questions.length === 0} />
      </div>
    </>
  )
}
