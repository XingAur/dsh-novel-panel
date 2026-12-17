export type Position = { start: number; end: number; scroll: number; signature: number }
export type Destination = { id: string; caret?: number; query?: string; position?: Position }
const memory = new Map<string, Position>()
export function signature(body: string) {
  let value = 2166136261
  for (let i = 0; i < body.length; i++) value = Math.imul(value ^ body.charCodeAt(i), 16777619)
  return value >>> 0
}
export function capture(el: HTMLTextAreaElement): Position {
  return {
    start: el.selectionStart,
    end: el.selectionEnd,
    scroll: el.scrollTop,
    signature: signature(el.value),
  }
}
export function persist(chapter: string, el: HTMLTextAreaElement) {
  const value = capture(el)
  memory.set(chapter, value)
  if (memory.size > 100) memory.delete(memory.keys().next().value!)
  try {
    localStorage.setItem('novel:position:' + chapter, JSON.stringify(value))
  } catch {}
}
export function position(chapter: string, body: string) {
  try {
    const p: Position =
      memory.get(chapter) ?? JSON.parse(localStorage.getItem('novel:position:' + chapter) ?? 'null')
    if (
      p &&
      p.signature === signature(body) &&
      Number.isInteger(p.start) &&
      Number.isInteger(p.end) &&
      p.start >= 0 &&
      p.end >= p.start &&
      p.end <= body.length &&
      Number.isFinite(p.scroll)
    )
      return p
  } catch {}
}
export function reveal(el: HTMLTextAreaElement, start: number, end: number, scroll?: number) {
  el.focus({ preventScroll: true })
  el.setSelectionRange(start, end)
  if (scroll !== undefined) {
    el.scrollTop = scroll
    return
  }
  el.scrollTop = Math.max(0, lineBottom(el, start) - el.clientHeight / 2)
}
export function lineBottom(el: HTMLTextAreaElement, start: number) {
  const mirror = document.createElement('div')
  const css = getComputedStyle(el)
  Object.assign(mirror.style, {
    position: 'fixed',
    left: '-10000px',
    visibility: 'hidden',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    width: el.clientWidth - parseFloat(css.paddingRight || '0') + 'px',
    font: css.font,
    lineHeight: css.lineHeight,
    letterSpacing: css.letterSpacing,
  })
  mirror.textContent = el.value.slice(0, start) + '\u200b'
  document.body.appendChild(mirror)
  const y = mirror.offsetHeight
  mirror.remove()
  return y
}

export function beats(outline: string) {
  return outline
    .split('\n')
    .map((line, index) => ({
      index,
      done: /^\s*(?:- )?\[[xX]\]\s+/.test(line),
      text: line
        .replace(/^\s*(?:- )?\[[ xX]\]\s+/, '')
        .replace(/^\s*\d+[.、)]\s*/, '')
        .trim(),
    }))
    .filter((item) => item.text)
}
export function toggleBeat(outline: string, index: number) {
  const lines = outline.split('\n')
  const line = lines[index]
  const prefix = /^(\s*(?:- )?)\[([ xX])\](?=\s)/
  lines[index] = prefix.test(line)
    ? line.replace(prefix, (_, pad, mark) => pad + (mark === ' ' ? '[x]' : '[ ]'))
    : '[x] ' + line
  return lines.join('\n')
}

export function replacePassage(
  content: string,
  start: number,
  end: number,
  text: string,
  replacement: string,
) {
  if (start < 0 || end <= start || end - start !== text.length || !text.trim() || !replacement.trim()) return
  const normalized = content.replace(/\r\n?/g, '\n')
  if (normalized.slice(start, end) !== text) {
    return
  }
  // Preserve all line endings outside the selected range.
  function offset(n: number) {
    let extra = 0
    for (let i = 0; i < n; i++) {
      if (content.startsWith('\r\n', i + extra)) extra++
    }
    return n + extra
  }
  const formatted = content.includes('\r\n') ? replacement.replace(/\n/g, '\r\n') : replacement
  return content.slice(0, offset(start)) + formatted + content.slice(offset(end))
}
