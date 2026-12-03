import { describe, expect, it } from 'vitest'
import { speechText } from './speech'

describe('speechText (SPEC §6.11)', () => {
  it('E24: puts the capitalised word and a period before its sentence', () => {
    expect(speechText('Because', "Because it's fun.")).toBe("Because. Because it's fun.")
  })

  it('E25: gives a word with no sentence just the word and a period', () => {
    expect(speechText('because', '')).toBe('Because.')
    expect(speechText('because', '   ')).toBe('Because.')
  })

  it('E26: adds a period to a sentence that lacks end punctuation and leaves ! and ? alone', () => {
    expect(speechText('because', "Because it's fun")).toBe("Because. Because it's fun.")
    expect(speechText('because', 'Is it fun?')).toBe('Because. Is it fun?')
    expect(speechText('because', 'Go!')).toBe('Because. Go!')
    expect(speechText('go', 'She said "Go!"')).toBe('Go. She said "Go!"')
  })

  it('E27: keeps apostrophes and hyphens and capitalises the first letter only', () => {
    expect(speechText("don't", '')).toBe("Don't.")
    expect(speechText('mother-in-law', '')).toBe('Mother-in-law.')
    expect(speechText('Friend', '')).toBe('Friend.')
    expect(speechText("'tis", '')).toBe("'Tis.")
    expect(speechText('élan', '')).toBe('Élan.')
  })
})
