/**
 * [text] as a sentence: a full stop at the end, unless it already ends in one. An organization's name often does
 * ("Componentes Águeda, Lda."), and "Lda.." reads as a typo (alinha#44).
 */
export function endSentence(text: string): string {
  return /[.!?…]$/.test(text.trimEnd()) ? text.trimEnd() : `${text.trimEnd()}.`
}
