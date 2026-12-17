import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ClipboardCopy, GitCompare, PenLine, Sparkles, Square, X } from 'lucide-react'
import {
  writingPrompt,
  writingSystem,
  type WriterPlan,
  type WriterState,
  type WritingOptions,
} from '../shared/writing.ts'
import type { BufferState } from './useDraft.ts'
import { rpcCall, localWordCount } from './api.ts'
import { Compare } from './RevisionTools.tsx'

type Props = { draft: BufferState; options: WritingOptions; close: () => void; apply: (content: string) => void }
type Suggestion = { hash: string; content: string | null }
type ActiveJob = { id?: string; timer?: ReturnType<typeof setTimeout> }
type Stage = 'setup' | 'writing' | 'edit' | 'compare'
const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

export function AutoWrite({ draft, options, close, apply }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const streaming = useRef<HTMLTextAreaElement>(null)
  const [plan, setPlan] = useState<WriterPlan>()
  const [stage, view] = useState<Stage>('setup')
  const [notes, setNotes] = useState('')
  const [words, setWords] = useState('2000')
  const [attempt, retry] = useState(0)
  const [error, warn] = useState('')
  const [notice, notify] = useState('')
  const [saving, lock] = useState(false)
  const [saved, stored] = useState<Suggestion>()
  const [candidate, edit] = useState('')
  const [partial, preview] = useState('')
  const [confirm, ask] = useState(false)
  const [promptOpen, expand] = useState(false)
  const progress = useRef<ActiveJob | null>(null)
  const ids = { bookId: draft.bookId, chapterId: draft.chapterId }
  const base = { ...options, ...ids, revision: draft.revision }
  const dirty = candidate !== (saved?.content ?? '')
  const valid = Number.isInteger(+words) && +words >= 100 && +words <= 10000
  const prompt = plan ? writingPrompt(plan.materials, +words, notes) : ''
  const missingOutline = plan?.omissions.some((x) => x.startsWith('## 本章蓝图'))
  const available = !!plan?.model && !!plan.provider
  function clear() {
    const current = progress.current
    progress.current = null
    if (current?.timer) clearTimeout(current.timer)
    if (current?.id) void rpcCall('writer.cancel', { id: current.id }).catch(() => {})
  }
  useEffect(() => {
    let active = true
    const el = dialog.current
    warn('')
    el?.showModal()
    Promise.all([rpcCall<WriterPlan>('writer.prepare', base), rpcCall<Suggestion>('suggestion.get', ids)])
      .then(([prepared, existing]) => {
        if (!active) return
        setPlan(prepared)
        stored(existing)
        edit(existing.content ?? '')
      })
      .catch((e) => {
        if (active)
          warn(
            /unknown endpoint.*(writer|suggestion)/i.test(message(e))
              ? '当前小说服务不支持自动写本章。请保存稿件，从托盘完全退出 DSH 再打开。若仍有提示，请更新桌面端加载的小说插件。'
              : message(e),
          )
      })
    return () => {
      active = false
      clear()
      el?.close()
    }
  }, [attempt])
  useEffect(() => {
    if (!dirty) return
    function guard(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [dirty])
  useEffect(() => {
    const el = streaming.current
    if (el) el.scrollTop = el.scrollHeight
  }, [partial])
  function exit() {
    if (saving) return
    if (stage === 'writing' || dirty) {
      ask(true)
      return
    }
    close()
  }
  async function save(text = candidate) {
    if (!saved || saving || !text.trim()) return false
    if (saved.content === text) return true
    ask(false)
    lock(true)
    warn('')
    notify('')
    try {
      const result = await rpcCall<{ hash: string }>('suggestion.save', { ...ids, key: saved.hash, content: text })
      stored({ hash: result.hash, content: text })
      notify(saved.content === null ? '已暂存候选稿，原稿未修改。' : '已保存候选稿，上一版已归档。')
      return true
    } catch (e) {
      warn(message(e))
      return false
    } finally {
      lock(false)
    }
  }
  async function start() {
    if (!plan || !available || !valid || progress.current || saving || dirty || missingOutline) return
    const job: ActiveJob = {}
    progress.current = job
    view('writing')
    warn('')
    notify('')
    preview('')
    expand(false)
    function failed(e: unknown) {
      if (progress.current !== job) return
      clear()
      view('setup')
      warn(message(e))
      ask(false)
    }
    async function poll() {
      try {
        const state = await rpcCall<WriterState>('writer.status', { id: job.id })
        if (progress.current !== job) return
        if (state.status === 'writing') {
          preview(state.text)
          job.timer = setTimeout(() => void poll(), 650)
          return
        }
        if (state.status === 'error') throw new Error(state.error || '生成失败')
        clear()
        ask(false)
        edit(state.text)
        view('edit')
        await save(state.text)
      } catch (e) {
        failed(e)
      }
    }
    try {
      const { id } = await rpcCall<{ id: string }>('writer.start', {
        ...base,
        words: +words,
        notes,
        fingerprint: plan.fingerprint,
      })
      if (progress.current !== job) {
        void rpcCall('writer.cancel', { id }).catch(() => {})
        return
      }
      job.id = id
      await poll()
    } catch (e) {
      failed(e)
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(writingSystem + '\n\n' + prompt)
      notify('已复制整章指令，可交给 DSH 对话生成。')
    } catch {
      expand(true)
      warn('无法访问剪贴板，请在下方选中并复制指令。')
    }
  }
  function back() {
    view('setup')
    notify('')
    warn('')
  }
  return (
    <dialog
      className={'ns-writer' + (!plan && error ? ' ns-writer-failed' : '')}
      ref={dialog}
      aria-label="自动写本章"
      onCancel={(e) => {
        e.preventDefault()
        exit()
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault()
          if (stage === 'edit') void save()
        }
      }}
    >
      <header className="ns-line">
        <Sparkles size={19} />
        <b>自动写本章</b>
        <span className="ns-truncate">{draft.meta.title}</span>
        <span className="ns-spacer" />
        <button className="ns-icon" aria-label="关闭自动写本章" disabled={saving} onClick={exit}>
          <X />
        </button>
      </header>
      {confirm && (
        <div role="alert" className="dnp-actions ns-confirm-exit">
          <span>
            {stage === 'writing' ? '关闭将停止生成，未完成的文字不会保存。' : '还有未保存的修改，确定放弃吗？'}
          </span>
          <button className="dnp-btn" onClick={() => ask(false)}>
            返回
          </button>
          <button
            className="dnp-btn dnp-btn-danger"
            onClick={() => {
              clear()
              close()
            }}
          >
            放弃并关闭
          </button>
        </div>
      )}
      {stage === 'setup' && (
        <div className="ns-write-body dnp-scroll">
          {!plan && !error && <p>正在整理本章资料…</p>}
          {plan && (
            <>
              <div className="ns-line ns-model">
                <span>{available ? 'DSH 默认模型' : '未连接 DSH 模型'}</span>
                {available && (
                  <b>
                    {plan.provider} / {plan.model}
                  </b>
                )}
              </div>
              <p className="ns-quiet">
                {available
                  ? '点击生成会将下方材料交给所示模型。在线服务可能产生费用。'
                  : '请在 DSH 中配置默认模型并加载插件。也可以复制整章指令，在对话中生成后粘贴回来。'}
                生成结果仅保存为候选稿。
              </p>
              <label className="ns-length">
                目标字数{' '}
                <input
                  className="dnp-input"
                  type="number"
                  min="100"
                  max="10000"
                  step="100"
                  value={words}
                  onChange={(e) => setWords(e.target.value)}
                />{' '}
                字{!valid && <small>请输入 100 到 10000 的整数</small>}
              </label>
              <label className="ns-notes">
                作者要求 <small>选填</small>
                <textarea
                  className="dnp-textarea"
                  rows={3}
                  maxLength={2000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="例如，用主角视角写，保留开头两段，在敲门声响起时收尾。"
                />
              </label>
              <details open={promptOpen} onToggle={(e) => expand(e.currentTarget.open)}>
                <summary>
                  查看发送内容 · {draft.content.trim() ? '含已有正文和上下文' : '含本章上下文'} · 约{' '}
                  {Math.ceil((writingSystem.length + prompt.length) / 1.5)} tokens
                </summary>
                <textarea
                  className="dnp-textarea"
                  readOnly
                  rows={9}
                  aria-label="整章指令"
                  value={writingSystem + '\n\n' + prompt}
                  onFocus={(e) => e.target.select()}
                />
              </details>
              {!!plan.omissions.length && (
                <p className="ns-quiet">
                  预算不足，已略去 {plan.omissions.join('、')}。可返回 AI 助手调整上下文设置。
                </p>
              )}
              {candidate && <p className="ns-quiet">已有候选稿。生成成功后，旧候选稿将自动归档。</p>}
            </>
          )}
        </div>
      )}
      {(stage === 'writing' || stage === 'edit') && (
        <div className="ns-write-body dnp-scroll">
          <div className="ns-line">
            <b>{stage === 'writing' ? '正在写作…' : '修改候选稿'}</b>
            <span className="ns-quiet">
              {localWordCount(stage === 'writing' ? partial : candidate).toLocaleString()} 字
            </span>
            <span className="ns-spacer" />
            <small>
              {saving
                ? '正在保存'
                : stage === 'writing'
                  ? '原稿保持不变'
                  : dirty
                    ? '修改未保存'
                    : candidate
                      ? '候选稿已保存'
                      : '可粘贴生成结果'}
            </small>
          </div>
          {stage === 'writing' ? (
            <textarea
              ref={streaming}
              className="dnp-textarea ns-candidate"
              aria-label="生成进度"
              readOnly
              value={partial}
              placeholder="正在等待模型开始输出…"
            />
          ) : (
            <textarea
              className="dnp-textarea ns-candidate"
              aria-label="修改候选稿"
              readOnly={saving}
              value={candidate}
              onChange={(e) => {
                edit(e.target.value)
                notify('')
              }}
              placeholder="将完整初稿粘贴到这里，修改后再对比采用。"
            />
          )}
        </div>
      )}
      {stage === 'compare' && (
        <div className="ns-write-body ns-review dnp-scroll">
          <button className="ns-link" onClick={() => view('edit')}>
            <ArrowLeft />
            继续修改候选稿
          </button>
          <Compare draft={draft} right={candidate} apply={(value) => apply(value)} />
        </div>
      )}
      {error && (
        <p role="alert" className="ns-write-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="ns-write-note">
          {notice}
        </p>
      )}
      {stage !== 'compare' && (
        <footer className="dnp-actions">
          {!plan && error && (
            <>
              <button className="dnp-btn" onClick={exit}>
                返回编辑
              </button>
              <button className="dnp-btn dnp-btn-primary" onClick={() => retry((n) => n + 1)}>
                重新连接
              </button>
            </>
          )}
          {stage === 'setup' && plan && (
            <>
              <button className="dnp-btn" disabled={!valid} onClick={() => void copy()}>
                <ClipboardCopy size={15} />
                复制整章指令
              </button>
              <button
                className="dnp-btn"
                onClick={() => {
                  view('edit')
                  notify('')
                  warn('')
                }}
              >
                <PenLine size={15} />
                {candidate ? '编辑已有候选稿' : '粘贴候选稿'}
              </button>
              <button
                className="dnp-btn dnp-btn-primary"
                disabled={!valid || !available || missingOutline || dirty}
                onClick={() => void start()}
              >
                <Sparkles size={15} />
                {candidate ? '重新生成初稿' : '生成本章初稿'}
              </button>
            </>
          )}
          {stage === 'writing' && (
            <button
              className="dnp-btn"
              onClick={() => {
                clear()
                ask(false)
                back()
                notify('已停止，原稿和已保存的候选稿均未修改。')
              }}
            >
              <Square size={14} />
              停止生成
            </button>
          )}
          {stage === 'edit' && (
            <>
              <button className="dnp-btn" disabled={saving || dirty} onClick={back}>
                返回设置
              </button>
              {dirty && saved?.content && (
                <button
                  className="dnp-btn"
                  disabled={saving}
                  onClick={() => {
                    edit(saved.content ?? '')
                    warn('')
                    ask(false)
                  }}
                >
                  还原已保存稿
                </button>
              )}
              <button
                className="dnp-btn"
                disabled={saving || !candidate.trim() || !dirty}
                onClick={() => void save()}
              >
                保存候选稿
              </button>
              <button
                className="dnp-btn dnp-btn-primary"
                disabled={saving || !candidate.trim()}
                onClick={async () => {
                  if (await save()) {
                    notify('')
                    view('compare')
                  }
                }}
              >
                <GitCompare size={16} />
                对比并采用
              </button>
            </>
          )}
        </footer>
      )}
    </dialog>
  )
}
