import type { BookData, CharacterCard, PlotThread, StoryBible } from './types.ts'

export function orderChapters(book: BookData) {
  const ranks = new Map(book.volumes.map((v, i) => [v.id, i]))
  book.chapters.sort((a, b) => ranks.get(a.volumeId)! - ranks.get(b.volumeId)!)
}

export function resolveChapter(book: BookData, ref: string): string | undefined {
  const key = ref?.trim()
  if (!key) return
  const exact = book.chapters.find((c) => c.id === key)
  if (exact) return exact.id
  const hits = book.chapters.filter(
    (c) => c.title === key || c.title.startsWith(key + ' ') || c.title.startsWith(key + '　'),
  )
  if (hits.length === 1) return hits[0].id
}

export function tagThread(book: BookData, t: PlotThread, prev?: PlotThread) {
  for (const [text, field] of [
    ['plantedAt', 'plantedChapterId'],
    ['targetAt', 'targetChapterId'],
    ['resolvedAt', 'resolvedChapterId'],
  ] as const) {
    t[field] = (prev && t[text] === prev[text] && prev[field]) || resolveChapter(book, t[text])
  }
  return t
}

export function recordState(book: BookData, card: CharacterCard, old?: CharacterCard) {
  const history = { ...old?.history }
  for (const c of [old, card]) {
    if (!c) continue
    const id = resolveChapter(book, c.state.lastUpdatedChapter)
    if (id) history[id] = { ...c.state, lastUpdatedChapter: id }
  }
  card.history = history
  const latest = book.chapters.filter((c) => Object.hasOwn(history, c.id)).at(-1)
  if (latest && resolveChapter(book, card.state.lastUpdatedChapter)) card.state = history[latest.id]
  return card
}

// An undated legacy state is a baseline. An unresolvable dated state is never projected backwards.
export function atChapter(book: BookData, chapterId: string, bible: StoryBible, threads: PlotThread[]) {
  const ranks = new Map(book.chapters.map((c, i) => [c.id, i]))
  const rank = ranks.get(chapterId)!
  const pos = (id?: string) => (id ? (ranks.get(id) ?? Infinity) : Infinity)
  const characters = bible.characters
    .filter((c) => {
      const first = resolveChapter(book, c.firstAppearance)
      return !first || pos(first) <= rank
    })
    .map((c) => {
      const known = { ...c.history }
      const latest = resolveChapter(book, c.state.lastUpdatedChapter)
      if (latest) known[latest] = c.state
      const best = Object.keys(known)
        .filter((id) => pos(id) <= rank)
        .sort((a, b) => pos(b) - pos(a))[0]
      const state = best
        ? known[best]
        : !c.state.lastUpdatedChapter && !Object.keys(known).length
          ? c.state
          : {
              location: '',
              levelOrStatus: '本章暂无已知状态',
              inventory: '',
              relationships: '',
              lastUpdatedChapter: '',
            }
      return { ...c, state }
    })
  const active = threads
    .map((t) => tagThread(book, { ...t }, t))
    .filter((t) => {
      if ((t.plantedAt || t.plantedChapterId) && pos(t.plantedChapterId) > rank) return false
      if (t.status === 'resolved') return !!t.resolvedChapterId && pos(t.resolvedChapterId) > rank
      return t.status !== 'dropped'
    })
    .map((t) => (t.status === 'resolved' ? { ...t, status: 'open' as const, resolvedAt: '' } : t))
  const distance = (t: PlotThread) => Math.abs(pos(t.targetChapterId) - rank)
  active.sort((a, b) => distance(a) - distance(b))
  return { bible: { ...bible, characters }, threads: active, nearby: active.filter((t) => distance(t) <= 2) }
}
