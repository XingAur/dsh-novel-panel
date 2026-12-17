import { Picker } from './Picker.tsx'
import { useState } from 'react'
import { Columns3 } from 'lucide-react'
import { CHAPTER_STATUS_LABELS, fmtWords } from './api.ts'
import type { BookData } from '../shared/types.ts'
import { StudioDialog } from './StudioDialog.tsx'
import { beats } from './reading.ts'

type Props = {
  book: BookData
  current: string
  close: () => void
  jump: (id: string) => void
}
export function ChapterBoard({ book, current, close, jump }: Props) {
  const [volume, filter] = useState('')
  const [query, search] = useState('')
  const key = query.trim().toLowerCase()
  const chapters = book.chapters.filter(
    (c) =>
      (!volume || c.volumeId === volume) &&
      (!key || [c.title, c.goal, c.outline, c.hook, c.summary].some((t) => t.toLowerCase().includes(key))),
  )
  return (
    <StudioDialog title="章节看板" icon={<Columns3 size={18} />} wide close={close}>
      <div className="ns-write-body ns-board">
        <div className="ns-line">
          <Picker
            name="按卷查看"
            value={volume}
            onPick={filter}
            options={[
              { value: '', label: '全部卷' },
              ...book.volumes.map((v) => ({ value: v.id, label: v.title })),
            ]}
          />
          <input
            className="dnp-input"
            data-select=""
            aria-label="筛选看板"
            placeholder="搜标题、蓝图、摘要"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <div className="ns-lanes">
          {Object.entries(CHAPTER_STATUS_LABELS).map(([key, status]) => {
            const cards = chapters.filter((c) => c.status === key)
            return (
              <section key={key}>
                <h3 className="ns-line" style={{ color: status.color }}>
                  {status.label}
                  <small>{cards.length}</small>
                </h3>
                {!cards.length && <small>暂无章节</small>}
                {cards.map((c) => {
                  const plan = beats(c.outline)
                  return (
                    <button
                      key={c.id}
                      onClick={() => jump(c.id)}
                      aria-current={current === c.id ? 'page' : undefined}
                    >
                      <b>{c.title}</b>
                      <span>{c.goal || c.summary || c.hook || plan[0]?.text || '还没填写蓝图'}</span>
                      <small>
                        {fmtWords(c.words)} 字
                        {plan.length
                          ? ' · 场景 ' + plan.filter((t) => t.done).length + ' / ' + plan.length
                          : ''}
                      </small>
                    </button>
                  )
                })}
              </section>
            )
          })}
        </div>
      </div>
    </StudioDialog>
  )
}
