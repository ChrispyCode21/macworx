// The text a word's clip is spoken from (SPEC §6.11). The stored word and sentence never change; this is built only
// for the voice. A period after the word stops it sounding clipped, and the sentence gives the voice context.

/** `.`, `!` or `?`, optionally followed by closing quotes or brackets. */
const ENDS_SENTENCE = /[.!?][)\]}"'”’»]*$/

/** The word with its first letter capitalised, any leading apostrophe or hyphen kept: "don't" is "Don't". */
function capitalised(word: string): string {
  const at = word.search(/\p{L}/u)
  if (at < 0) return word
  const letter = String.fromCodePoint(word.codePointAt(at)!)
  return word.slice(0, at) + letter.toUpperCase() + word.slice(at + letter.length)
}

/** `<Word>.`, or `<Word>. <sentence>` when the word has a sentence, which gets a period if it ends in none (E24-E27). */
export function speechText(word: string, sentence: string): string {
  const spoken = `${capitalised(word.trim())}.`
  const said = sentence.trim()
  if (said === '') return spoken
  return `${spoken} ${said}${ENDS_SENTENCE.test(said) ? '' : '.'}`
}
