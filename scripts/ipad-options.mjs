// The options of `npm run ipad`: landscape 1180x820 by default, --portrait for 820x1180, --size WxH for any size,
// --short for ordinary short content.

/** @returns {{ width: number, height: number, short: boolean }} */
export function parseIpadArgs(args) {
  let width = 1180
  let height = 820
  let short = false
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--portrait') [width, height] = [820, 1180]
    else if (arg === '--short') short = true
    else if (arg === '--size' || arg.startsWith('--size=')) {
      const value = arg === '--size' ? args[++i] : arg.slice('--size='.length)
      const m = /^(\d{3,4})x(\d{3,4})$/i.exec(value ?? '')
      if (!m) throw new Error(`--size needs a width and height like 744x1133 (got "${value ?? ''}").`)
      width = Number(m[1])
      height = Number(m[2])
    } else throw new Error(`Unknown option "${arg}". Use --portrait, --size WxH or --short.`)
  }
  return { width, height, short }
}
