// Fails on code that breaks the mechanical rules in CLAUDE.md, "Architecture rules" and "Tests":
// - the engine (src/engine/) has no .tsx files (no JSX) and no Math.random; randomness comes from
//   the seed (SPEC §8). Imports and globals (fetch, the DOM, Date) are oxlint's job (.oxlintrc.json).
// - grade labels appear only in the config module (src/engine/config.ts).
// - never-negative wording: no failure words in the app's strings or JSX text (src/).
// - no skipped, todo or focused tests, so a test named with a SPEC §7 ID always runs.
// - shared UI: <Button> from src/ui/ instead of a raw <button> (<IconButton> when it is only an icon), and number formatting only in
//   src/ui/format.ts; on-screen text only in src/copy.ts; colors only as tokens in src/index.css; in
//   src/screens/parent/, status and alert lines only inside <LiveRegion> from src/ui/.
// - no literal invisible (default-ignorable) or bidi characters in src/, worker/, e2e/, scripts/ or
//   migrations/, comments and tests included: remove them or write them as escapes.
//
// A line can opt out with a comment containing `conventions-ignore` and a reason, e.g.
//   {/* conventions-ignore: "Great Wall" is a place name, not a grade */}
// except from the invisible and bidi character rule, which has no opt-out.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

function files(dir, pattern) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name)
    if (e.isDirectory()) return files(path, pattern)
    return pattern.test(e.name) ? [path] : []
  })
}

const problems = []
const shown = (file) => relative('.', file).replaceAll('\\', '/')
// The script's own tests add and remove probe files while it runs: a file gone since it was listed breaks
// no rule.
function read(file) {
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return ''
    throw error
  }
}
function check(file, rules) {
  const lines = read(file).split('\n')
  lines.forEach((line, i) => {
    if (line.includes('conventions-ignore') || /^\s*(\/\/|\*|\/\*)/.test(line)) return
    for (const { test, message } of rules) {
      if (test(line)) problems.push(`${shown(file)}:${i + 1}  ${message}\n    ${line.trim()}`)
    }
  })
}

const isTest = (f) => /\.test\.tsx?$/.test(f)
const source = files('src', /\.tsx?$/).filter((f) => !isTest(f))
const tests = [...files('src', /\.test\.tsx?$/), ...files('worker', /\.test\.ts$/)]
const inEngine = (f) => f.startsWith(join('src', 'engine'))

const engineRules = [
  {
    test: (l) => /\bMath\s*(\.\s*random\b|\[\s*['"`]random)/.test(l),
    message: 'The engine takes randomness from the seed (SPEC §8), not Math.random.',
  },
]
const gradeRules = [
  {
    test: (l) => /['"`](Excellent|Great|Good|Improving)['"`]/.test(l),
    message: 'Grade labels live in src/engine/config.ts (CLAUDE.md); import them from there.',
  },
]
const NEGATIVE = /\b(wrong|fail(s|ed|ure)?|incorrect|bad|lose|lost|loser|penalty|mistakes?|oops)\b/i
const wordingRules = [
  {
    // Inside a string literal, or JSX text between tags; identifiers like `failed` are fine.
    test: (l) =>
      [...l.matchAll(/(['"`])((?:(?!\1).)*)\1|>([^<{]+)/g)].some((m) => NEGATIVE.test(m[2] ?? m[3])),
    message: 'Never-negative wording (CLAUDE.md): no text frames a result as failure.',
  },
]
const testRules = [
  {
    test: (l) => /\b(it|test|describe)\.(skip|todo|only)\b|\bx(it|describe)\(/.test(l),
    message: 'No skipped, todo or focused tests: every spec example must run (CLAUDE.md, "Tests").',
  },
]

// Shared building blocks (ARCHITECTURE.md, "UI"): one Button, one Safeguard notice, one place for display formatting.
const reuseRules = [
  {
    test: (l) => /<button[\s>]/.test(l),
    message: 'Use <Button> from src/ui/Button, not a raw <button>.',
  },
  {
    test: (l) => /["'`][^"'`]*(?<![\w-])practice-panel(?:-(?:problem|warm|soft))?(?![\w-])/.test(l),
    message: 'Use <PracticePanel> from src/ui/PracticePanel, not a hand-written .practice-panel element.',
  },
  {
    test: (l) => /["'`][^"'`]*(?<![\w-])parent-section(?![\w-])/.test(l),
    message: 'Use <Panel> from src/ui/Panel, not a hand-written .parent-section element.',
  },
  {
    // The class as a word inside any string, so a template literal, clsx call or wrapped className is caught,
    // while `my-safeguard` is not.
    test: (l) => /["'`][^"'`]*(?<![\w-])safeguard(?:-(?:info|warn))?(?![\w-])/.test(l),
    message: 'Use <Safeguard> from src/ui/Safeguard, not a hand-written .safeguard element.',
  },
  {
    // The old name too: a leftover `device-sample` would be unstyled and unnoticed.
    test: (l) => /["'`][^"'`]*(?<![\w-])(?:parent|device)-sample(?![\w-])/.test(l),
    message: 'Use <SampleLabel> from src/ui/SampleLabel, not a hand-written .parent-sample element.',
  },
  {
    test: (l) => /\.(toLocaleString|toFixed)\(|\bIntl\./.test(l),
    message: 'Format numbers with src/ui/format.ts, not inline.',
  },
]
const inUi = (f) => f.startsWith(join('src', 'ui'))
// A portal status or alert line goes inside <LiveRegion> (ARCHITECTURE.md, "UI"), whose own role prop is fine.
const liveRules = [
  {
    // The closing quote keeps role="alertdialog" out.
    test: (l) => /(?<!<LiveRegion )(?<![\w-])role=\{?["'`](status|alert)["'`]/.test(l),
    message: 'Put a status or alert line inside <LiveRegion> from src/ui/LiveRegion, not on its own element.',
  },
  {
    test: (l) => /["'`][^"'`]*(?<![\w-])live-region(?![\w-])/.test(l),
    message: 'Use <LiveRegion> from src/ui/LiveRegion, not a hand-written .live-region element.',
  },
]
const inParent = (f) => f.startsWith(join('src', 'screens', 'parent'))
// Text she sees lives in src/copy.ts: no words written straight into JSX.
const copyRules = [
  {
    // Text between tags, or Prettier-wrapped JSX text on a line of its own: two or more words, which
    // a line of code (an identifier in a wrapped import, say) never is.
    test: (l) =>
      />\s*[A-Za-z][^<{}]*</.test(l) ||
      /^\s*(?!(return|const|let|await|throw|case|export|import|if|else)\b)[A-Za-z][\w,.!?']*( [\w,.!?']+)+$/.test(
        l,
      ),
    message: 'Put on-screen text in src/copy.ts and use it from there.',
  },
]
// Colors are tokens: a hex value only where a custom property is defined (--name: #...).
const cssRules = [
  {
    test: (l) => /#[0-9a-fA-F]{3,8}\b/.test(l) && !/^\s*--[\w-]+\s*:/.test(l),
    message: 'Use a color token from the top of src/index.css, not a raw hex value.',
  },
]

for (const f of source.filter((f) => !inUi(f))) check(f, reuseRules)
for (const f of source.filter(inParent)) check(f, liveRules)
// A bare <Button> around nothing but an icon. Prettier puts it on several lines, so this reads the whole file.
const ICON_BUTTON = /<Button\b(?=[^<]*\bvariant="bare")[^<]*>\s*<\w+Icon\b[^<>]*\/>\s*<\/Button>/g
for (const f of source.filter((f) => !inUi(f) && f.endsWith('.tsx'))) {
  const text = read(f)
  for (const m of text.matchAll(ICON_BUTTON)) {
    if (m[0].includes('conventions-ignore')) continue
    const line = text.slice(0, m.index).split('\n').length
    problems.push(
      `${shown(f)}:${line}  Use <IconButton> from src/ui/IconButton, not a bare <Button> around an icon.`,
    )
  }
}
for (const f of source.filter((f) => f.endsWith('.tsx'))) check(f, copyRules)
for (const f of files('src', /\.css$/)) check(f, cssRules)
for (const f of source.filter((f) => inEngine(f) && f.endsWith('.tsx')))
  problems.push(`${shown(f)}  The engine is pure TypeScript: no .tsx files or JSX (CLAUDE.md).`)
for (const f of source.filter(inEngine)) check(f, engineRules)
for (const f of source.filter((f) => f !== join('src', 'engine', 'config.ts'))) check(f, gradeRules)
for (const f of source) check(f, wordingRules)
for (const f of tests) check(f, testRules)

// Characters no editor shows (Trojan Source and stray zero-widths). Not through check(): comments
// count too, there is no opt-out, and this rule prints only the code point and column, not the line.
const HIDDEN = /[\p{Default_Ignorable_Code_Point}\p{Bidi_Control}]/gu
const textFile = /\.(tsx?|mjs|js|css|sql|json|txt)$/
for (const f of ['src', 'worker', 'e2e', 'scripts', 'migrations'].flatMap((d) => files(d, textFile))) {
  read(f)
    .split('\n')
    .forEach((line, i) => {
      for (const m of line.matchAll(HIDDEN)) {
        const code = m[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0')
        if (code === 'FEFF' && i === 0 && m.index === 0) {
          problems.push(`${shown(f)}:1  File starts with a byte-order mark: save it as UTF-8 without BOM.`)
          continue
        }
        problems.push(
          `${shown(f)}:${i + 1}  Invisible or bidi character U+${code} at column ${m.index + 1}: remove it, or write it as an escape (\\u.... in a JS/TS string, \\.... in CSS, char(...) in SQL).`,
        )
      }
    })
}

// The Playwright job runs in Microsoft's image, whose tag must match the installed Playwright exactly.
const playwrightVersion = JSON.parse(readFileSync('package.json', 'utf8')).devDependencies['@playwright/test']
const lockedVersion = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages[
  'node_modules/@playwright/test'
].version
const imageVersion = readFileSync('.github/workflows/ci.yml', 'utf8').match(
  /mcr\.microsoft\.com\/playwright:v(\S+?)-/,
)?.[1]
if (playwrightVersion !== lockedVersion || imageVersion !== lockedVersion)
  problems.push(
    `Playwright versions differ: package.json "${playwrightVersion}" (must be exact), package-lock.json ${lockedVersion}, ` +
      `.github/workflows/ci.yml image ${imageVersion}. Bump all three together.`,
  )

if (problems.length > 0) {
  console.error(`Convention problems (CLAUDE.md, "Architecture rules"):\n\n${problems.join('\n\n')}`)
  process.exit(1)
}
console.log('Engine, grade labels, wording, tests and characters follow the conventions.')
