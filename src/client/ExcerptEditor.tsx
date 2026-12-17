import { useEffect, useMemo, useRef, useState } from 'react'
import { diffChars } from 'diff'
import { Check, Copy, Sparkles, Square } from 'lucide-react'
import {
  excerptActions,
  excerptPrompt,
  excerptSystem,
  type ExcerptMode,
  type WriterPlan,
  type WriterState,
} from '../shared/writing.ts'
import type { BufferState } from './useDraft.ts'
import { StudioDialog } from './StudioDialog.tsx'
import { rpcCall } from './api.ts'

export type Passage = { start: number; end: number; text: string; mode: ExcerptMode }
type Props = {
  draft: BufferState
  selected: Passage
  close: () => void
  apply: (replacement: string) => void
}
type Job = { id?: string; timer?: ReturnType<typeof setTimeout> }
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function ExcerptEditor({ draft, selected, close, apply }: Props) {
  const { start, end, text } = selected
  const [mode, choose] = useState(selected.mode)
  const [notes, annotate] = useState('')
  const [plan, setPlan] = useState<WriterPlan>()
  const [error, warn] = useState('')
  const [answer, setAnswer] = useState<string>()
  const [partial, stream] = useState<string>()
  const [notice, notify] = useState('')
  const [confirm, ask] = useState(false)
  const job = useRef<Job>()
  const working = partial !== undefined
  const base = { bookId: draft.bookId, chapterId: draft.chapterId, revision: draft.revision, start, end }
  const changed = answer !== undefined && answer !== text
  const parts = useMemo(() => {
    if (!changed || answer === undefined) return [{ value: text }]
    return (
      diffChars(text, answer, { timeout: 35, maxEditLength: 1200 }) ?? [
        { value: text, removed: true },
        { value: answer, added: true },
      ]
    )
  }, [text, answer, changed])
  function clear() {
    const request = job.current
    job.current = undefined
    if (request?.timer) clearTimeout(request.timer)
    if (request?.id) void rpcCall('writer.cancel', { id: request.id }).catch(() => {})
  }
  useEffect(() => {
    let live = true
    rpcCall<WriterPlan>('writer.excerpt.prepare', base)
      .then((p) => {
        if (!live) return
        if (p.materials !== text) warn('原文与选段不一致，请同步后重新选择。')
        else setPlan(p)
      })
      .catch((e) => {
        if (live)
          warn(
            /unknown endpoint|未知写作请求/i.test(message(e))
              ? '请完全退出并重启 DSH，确保使用新版小说插件。也可以手动修改选段。'
              : message(e),
          )
      })
    return () => {
      live = false
      clear()
    }
  }, [])
  useEffect(() => {
    if (!changed) return
    function guard(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [changed])
  async function generate() {
    if (job.current || !plan?.model) return
    const request: Job = {}
    job.current = request
    stream('')
    warn('')
    notify('')
    function fail(e: unknown) {
      if (job.current !== request) return
      clear()
      stream(undefined)
      warn(message(e))
    }
    async function poll() {
      try {
        const state = await rpcCall<WriterState>('writer.status', { id: request.id })
        if (job.current !== request) return
        if (state.status === 'writing') {
          stream(state.text)
          request.timer = setTimeout(() => void poll(), 450)
        } else if (state.status === 'done' && state.text.trim()) {
          clear()
          stream(undefined)
          setAnswer(state.text)
        } else throw new Error(state.error || '没有收到可用的改稿建议。')
      } catch (e) {
        fail(e)
      }
    }
    try {
      const { id } = await rpcCall<{ id: string }>('writer.excerpt.start', {
        ...base,
        fingerprint: plan.fingerprint,
        mode,
        notes,
      })
      if (job.current !== request) {
        void rpcCall('writer.cancel', { id }).catch(() => {})
        return
      }
      request.id = id
      await poll()
    } catch (e) {
      fail(e)
    }
  }
  function exit() {
    if (changed) ask(true)
    else close()
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(excerptSystem + '\n\n' + excerptPrompt(mode, text, notes))
      notify('已复制选段与改稿要求，可在 DSH 对话中使用。')
    } catch {
      warn('请检查剪贴板权限。')
    }
  }
  return (
    <StudioDialog title="选段改稿" icon={<Sparkles size={18} />} close={exit} wide>
      <div className="ns-write-body ns-excerpt">
        <div className="ns-line ns-modes">
          {Object.entries(excerptActions).map(([id, label]) => (
            <button
              key={id}
              className="dnp-btn"
              disabled={working}
              aria-pressed={mode === id}
              onClick={() => {
                choose(id as ExcerptMode)
                notify('')
              }}
            >
              {label}
            </button>
          ))}
          <span className="ns-spacer" />
          <small>{text.length} 字符</small>
        </div>
        <div className="ns-diff" aria-label="选段差异">
          <small>原文</small>
          <div>
            {parts.map((p, i) =>
              'added' in p && p.added ? null : 'removed' in p && p.removed ? (
                <del key={i}>{p.value}</del>
              ) : (
                p.value
              ),
            )}
          </div>
          {changed && (
            <>
              <small>修改后</small>
              <div>
                {parts.map((p, i) =>
                  'removed' in p && p.removed ? null : 'added' in p && p.added ? (
                    <ins key={i}>{p.value}</ins>
                  ) : (
                    p.value
                  ),
                )}
              </div>
            </>
          )}
        </div>
        {answer !== undefined && (
          <label>
            调整建议
            <textarea
              className="dnp-textarea"
              aria-label="调整选段建议"
              rows={5}
              value={answer}
              readOnly={working}
              onChange={(e) => {
                setAnswer(e.target.value)
                ask(false)
              }}
            />
          </label>
        )}
        {working ? (
          <div role="status" className="ns-diff">
            {partial || '正在生成建议…'}
          </div>
        ) : (
          <>
            <input
              className="dnp-input"
              aria-label="改稿要求"
              maxLength={2000}
              value={notes}
              onChange={(e) => annotate(e.target.value)}
              placeholder="可选要求，例如保留对白，让动作更利落"
            />
            {plan?.model ? (
              <small>
                仅将选段及改稿要求发送至 {plan.provider} / {plan.model}。
                {answer !== undefined ? '重新生成成功后会替换上方建议。' : ''}
              </small>
            ) : (
              !error && <small>{plan ? '未连接默认模型。可复制指令或手动改写。' : '正在核对选段…'}</small>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="ns-write-error">
            {error}
          </p>
        )}
        {notice && <small role="status">{notice}</small>}
        {confirm && (
          <div className="ns-line ns-modes" role="alert">
            放弃当前建议？
            <button className="dnp-btn" onClick={() => ask(false)}>
              继续修改
            </button>
            <button className="dnp-btn ns-danger" onClick={close}>
              放弃建议
            </button>
          </div>
        )}
      </div>
      <footer className="dnp-actions">
        <button className="dnp-btn" onClick={exit}>
          保留原文
        </button>
        {!working && (
          <button className="dnp-btn" onClick={() => void copy()}>
            <Copy size={14} />
            复制指令
          </button>
        )}
        {answer === undefined && !working && (
          <button className="dnp-btn" onClick={() => setAnswer(text)}>
            手动修改
          </button>
        )}
        {working ? (
          <button
            className="dnp-btn"
            onClick={() => {
              clear()
              stream(undefined)
            }}
          >
            <Square size={14} />
            停止
          </button>
        ) : (
          <button
            className={'dnp-btn ' + (answer === undefined ? 'dnp-btn-primary' : '')}
            disabled={!plan?.model}
            onClick={() => void generate()}
          >
            <Sparkles size={15} />
            {answer === undefined ? '生成建议' : '重新生成'}
          </button>
        )}
        {answer !== undefined && (
          <button
            className="dnp-btn dnp-btn-primary"
            disabled={!changed || !answer.trim() || working}
            onClick={() => apply(answer)}
          >
            <Check size={15} />
            采用修改
          </button>
        )}
      </footer>
    </StudioDialog>
  )
}
