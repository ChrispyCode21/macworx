// The question engine's public API (SPEC §8). Pure TypeScript, shared by the app and the Worker.
export {
  MATH_ASSIGNMENT,
  MATH_ASSIGNMENT_SIZE,
  GENERATOR,
  GRADES,
  LEVELS,
  MAX_PICKS,
  MAX_ANSWER,
  PAYOUT,
  RANGES,
  READING_QUESTIONS,
  SPELLING,
  VOICE,
  REWARDS,
  type Grade,
  type RewardId,
} from './config'
export { checkChoice } from './choice'
export { grade } from './grade'
export {
  leftEarlyPayout,
  payout,
  spellingPayout,
  type LeftEarlyInput,
  type Payout,
  type PayoutInput,
} from './payout'
export {
  generateMathAssignment,
  isMix,
  makeProblem,
  pickSizes,
  type Level,
  type Mix,
  type Operation,
  type Pick,
  type Problem,
} from './problems'
export { scoreReading } from './reading'
export { speechText } from './speech'
export { checkSpelling, normalizeTyped, scoreSpelling } from './spelling'
export { checkWord, parseWords, type WordCheck, type WordEntry } from './words'
export { wordAdvice, type Lookup, type WordAdvice } from './dictionary'
export {
  checkPassage,
  parsePassageJson,
  PASSAGE_LIMITS,
  tooLong,
  type CheckedPassage,
  type CheckedQuestion,
  type PassageCheck,
} from './passage'
export { checkAnswer } from './score'
export { addDays, dayNumber, nextStreak, type StreakResult, type StreakState } from './streak'
export { MAX_PICTURE, PICTURE_HEAD, pictureProblem, pictureType, type PictureType } from './picture'
