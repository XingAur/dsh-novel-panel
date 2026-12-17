import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChapterMeta, ChapterPayload, LibraryIndex } from '../shared/types.ts'
import { rpcCall } from './api.ts'

export type Meta = Pick<ChapterMeta, 'title' | 'status' | 'goal' | 'outline' | 'hook' | 'summary'>
export type BufferState = {
  scope: string
  bookId: string
  chapterId: string
  content: string
  meta: Meta
  revision: string
}
type Saved = ChapterPayload & { dailyWordsToday: number; library: LibraryIndex }
export function fields({ title, status, goal, outline, hook, summary }: ChapterMeta): Meta {
  return { title, status, goal, outline, hook, summary }
}
const keyOf = (d: BufferState) => 'novel:pending:' + d.scope + ':' + d.bookId + ':' + d.chapterId

export function useDraft(onSaved: (res: Saved) => void, notify: (message: string) => void) {
  const [draft, render] = useState<BufferState | null>(null)
  const [state, setState] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle')
  const [conflict, setConflict] = useState<ChapterPayload | null>(null)
  const current = useRef<BufferState | null>(null)
  const pending = useRef(false)
  const saving = useRef<Promise<boolean> | null>(null)
  const blocked = useRef(false)
  const effects = useRef({ onSaved, notify })
  effects.current = { onSaved, notify }
  const cache = (d: BufferState, remove = false) => {
    try {
      if (typeof localStorage === 'undefined') return
      if (remove) localStorage.removeItem(keyOf(d))
      else localStorage.setItem(keyOf(d), JSON.stringify(d))
    } catch {
      effects.current.notify('本地草稿缓存不可用，请保存后再关闭')
    }
  }

  const open = useCallback((bookId: string, res: ChapterPayload | null, scope = '') => {
    const next = res
      ? {
          bookId,
          scope,
          chapterId: res.chapter.id,
          content: res.content,
          meta: fields(res.chapter),
          revision: res.revision,
        }
      : null
    blocked.current = false
    setConflict(null)
    pending.current = false
    current.current = next
    render(next)
    setState('idle')
    if (next) {
      try {
        const raw = typeof localStorage !== 'undefined' && localStorage.getItem(keyOf(next))
        if (!raw) return
        const stored = JSON.parse(raw)
        if (
          stored.bookId !== bookId ||
          stored.chapterId !== next.chapterId ||
          typeof stored.content !== 'string' ||
          !stored.meta
        )
          return
        if (stored.content === next.content && JSON.stringify(stored.meta) === JSON.stringify(next.meta))
          return cache(next, true)
        pending.current = true
        blocked.current = true
        current.current = stored
        render(stored)
        setConflict(res)
        setState('error')
      } catch {
        effects.current.notify('上次编辑的缓存无法读取')
      }
    }
  }, [])

  function edit(patch: Partial<Pick<BufferState, 'content' | 'meta'>>) {
    if (!current.current) return
    const next = { ...current.current, ...patch }
    current.current = next
    cache(next)
    pending.current = true
    render(next)
    setState('dirty')
  }

  const save = useCallback((): Promise<boolean> => {
    if (saving.current) return saving.current
    if (blocked.current) return Promise.resolve(false)
    if (!pending.current) return Promise.resolve(true)
    const flush = async () => {
      while (pending.current && current.current) {
        const sent = current.current
        setState('saving')
        try {
          const res = await rpcCall<Saved>('chapter.save', {
            bookId: sent.bookId,
            chapterId: sent.chapterId,
            revision: sent.revision,
            content: sent.content,
            meta: sent.meta,
          })
          const latest = current.current
          if (!latest || latest.bookId !== sent.bookId || latest.chapterId !== sent.chapterId) return false
          effects.current.onSaved(res)
          pending.current = latest !== sent
          current.current = {
            ...latest,
            revision: res.revision,
            meta: pending.current ? latest.meta : fields(res.chapter),
          }
          cache(current.current, !pending.current)
          render(current.current)
          if (!pending.current) setState('saved')
        } catch (error) {
          setState('error')
          const msg = error instanceof Error ? error.message : '保存失败'
          effects.current.notify(msg)
          if (msg.includes('CONFLICT')) {
            try {
              const disk = await rpcCall<ChapterPayload>('chapter.get', {
                bookId: sent.bookId,
                chapterId: sent.chapterId,
              })
              blocked.current = true
              setConflict(disk)
            } catch {
              effects.current.notify('无法读取磁盘版本，本地草稿已保留')
            }
          }
          return false
        }
      }
      return true
    }
    saving.current = flush().finally(() => {
      saving.current = null
    })
    return saving.current
  }, [])

  function resolve(content: string, meta: Meta) {
    if (!current.current || !conflict) return
    blocked.current = false
    current.current = { ...current.current, revision: conflict.revision }
    setConflict(null)
    if (content === conflict.content && JSON.stringify(meta) === JSON.stringify(fields(conflict.chapter))) {
      cache(current.current, true)
      open(current.current.bookId, conflict, current.current.scope)
    } else edit({ content, meta })
  }

  useEffect(() => {
    if (state !== 'dirty' || blocked.current) return
    const timer = setTimeout(() => void save(), 1500)
    return () => clearTimeout(timer)
  }, [state, draft, save])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void save()
      }
    }
    const before = (e: BeforeUnloadEvent) => {
      if (pending.current) {
        e.preventDefault()
        e.returnValue = ''
        void save()
      }
    }
    window.addEventListener('keydown', key)
    window.addEventListener('beforeunload', before)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('beforeunload', before)
      void save()
    }
  }, [save])

  return { draft, open, save, edit, resolve, conflict, state, dirty: pending.current }
}
