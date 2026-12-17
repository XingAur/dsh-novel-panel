import { useState, useEffect } from 'react'
import {
  BookMarked,
  Circle,
  CircleCheck,
  ChevronRight,
  ClipboardCopy,
  FileDown,
  FileText,
  GitCompare,
  Lightbulb,
  ListTree,
  NotebookPen,
  Pencil,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  Target,
  UsersRound,
  WandSparkles,
  X,
} from 'lucide-react'
import type { CharacterCard, ContextPackResult, PlotThread, WorldEntry } from '../shared/types.ts'
import type { WritingOptions } from '../shared/writing.ts'
import type { Meta } from './useDraft.ts'
import { label as t } from './labels.ts'
import { beats, toggleBeat } from './reading.ts'
import { rpcCall } from './api.ts'

type Props = {
  bookId: string
  chapterId: string
  meta: Meta
  change: (m: Meta) => void
  disabled: boolean
  characters: CharacterCard[]
  world: WorldEntry[]
  threads: PlotThread[]
  close: () => void
  compose: (options: WritingOptions) => void
  compare: () => void
  toast: (s: string) => void
  run: (fn: () => Promise<void>) => Promise<void>
  content: string
  selection: () => string
  lookup: (query: string) => void
  source: (id: string) => void
  openBible: () => void
  openThreads: () => void
}
const commands = [
  ['续写本章', '从当前章结尾自然续写，保持人称、人物口吻与叙事节奏。'],
  ['润色段落', '在不改变剧情的前提下润色指定段落，保留原有语气。'],
  ['生成摘要', '概括本章已发生的事实，给出 120–220 字摘要。'],
  ['核查设定', '逐条检查人物位置、物品、时间和伏笔，引用原文并给出修正建议。'],
]
function Context({ compose, bookId, chapterId, toast, run, content, selection, compare, meta }: Props) {
  const [options, config] = useState({
    includeStyleGuide: true,
    includeOutline: true,
    includeCharacters: true,
    includeWorld: true,
    includeOpenThreads: true,
    tokenBudget: 8000,
    prevSummariesCount: 5,
    includePrevTailChars: 600,
  })
  const [result, show] = useState<ContextPackResult | null>(null)
  const [task, choose] = useState<number | null>(null)
  const [excerpt, quote] = useState('')
  useEffect(() => {
    show(null)
    quote('')
  }, [content, meta, options, chapterId, task])
  async function generate(file: boolean) {
    const chosen = !file && task === 1 ? selection() : ''
    if (!file && task === 1 && !chosen) {
      toast('请先在正文中选中要润色的文字')
      return
    }
    const instruction =
      file || task === null
        ? ''
        : commands[task][1] +
          ' 请读取本章正式正文。' +
          (task < 2
            ? '请将完整候选稿写入 suggestions/' + chapterId + '.md，保留正式稿。'
            : '只输出建议，不改动原稿。') +
          (chosen ? '\n\n选段：\n' + chosen : '') +
          '\n\n'
    const remaining = options.tokenBudget - Math.ceil(instruction.length / 1.5)
    if (remaining < 256) {
      toast('请提高预算或缩短选段')
      return
    }
    const data = await rpcCall<ContextPackResult>('context-pack', {
      ...options,
      tokenBudget: remaining,
      bookId,
      chapterId,
      writeToFile: file,
    })
    const markdown = instruction + data.markdown
    show({ ...data, markdown, estimatedTokens: Math.ceil(markdown.length / 1.5) })
    quote(chosen)
    if (file) {
      toast('上下文已写入 _ai_context.md')
      return
    }
    try {
      await navigator.clipboard.writeText(markdown)
      toast('已复制，可粘贴到 DSH 对话中')
    } catch {
      toast('请从下方预览中手动复制')
    }
  }
  return (
    <div className="ns-context">
      <button className="ns-write-card" aria-label="自动写本章" onClick={() => compose(options)}>
        <Sparkles size={20} />
        <span>
          <b>自动写本章</b>
          <small>生成完整初稿，由你修改和采用</small>
        </span>
        <ChevronRight size={16} />
      </button>
      <h4>
        <WandSparkles />
        快捷指令
      </h4>
      <div className="ns-commands">
        {commands.map(([label], i) => (
          <button key={label} aria-pressed={task === i} onClick={() => choose(i === task ? null : i)}>
            {label}
          </button>
        ))}
      </div>
      <p className="ns-quiet">
        {task === null
          ? '可直接复制上下文，或选择写作任务后一起复制。'
          : task === 1
            ? '在正文中选中段落，再点击复制指令。'
            : commands[task][1]}
      </p>
      <button className="dnp-btn dnp-btn-primary" onClick={() => void run(() => generate(false))}>
        <ClipboardCopy size={16} />
        {task === null ? '复制上下文' : '复制指令和上下文'}
      </button>
      <button
        className="dnp-btn"
        title="仅写入上下文，不包含快捷指令"
        onClick={() => void run(() => generate(true))}
      >
        <FileDown size={16} />
        写入上下文文件
      </button>
      <button className="dnp-btn" aria-label={t('AI 对比')} onClick={compare}>
        <GitCompare size={16} />
        {t('AI 对比')}
      </button>
      <details>
        <summary>
          <SlidersHorizontal />
          上下文设置 <small>约 {options.tokenBudget} tokens</small>
        </summary>
        {(
          [
            ['tokenBudget', '预算上限', 256, 128000],
            ['prevSummariesCount', '前情章节数', 0, 20],
            ['includePrevTailChars', '上章结尾字数', 0, 4000],
          ] as const
        ).map(([k, title, min, max]) => (
          <label key={k}>
            {title}
            <input
              type="number"
              min={min}
              max={max}
              value={options[k]}
              onChange={(e) => config({ ...options, [k]: +e.target.value })}
              onBlur={() => config({ ...options, [k]: Math.min(max, Math.max(min, Math.floor(options[k]))) })}
            />
          </label>
        ))}
        {(
          [
            ['includeStyleGuide', '文风规范'],
            ['includeOutline', '本章蓝图'],
            ['includeCharacters', '人物与状态'],
            ['includeWorld', '关联设定'],
            ['includeOpenThreads', '待回收伏笔'],
          ] as const
        ).map(([k, title]) => (
          <label key={k}>
            {title}
            <input
              type="checkbox"
              checked={options[k]}
              onChange={(e) => config({ ...options, [k]: e.target.checked })}
            />
          </label>
        ))}
      </details>
      {result && (
        <>
          <b>预览 · 约 {result.estimatedTokens} tokens</b>
          {excerpt && <small>包含 {excerpt.length} 字选段</small>}
          {!!result.omissions.length && <small>已超预算，略去 {result.omissions.join('、')}</small>}
          {result.writtenPath && <code>{result.writtenPath}</code>}
          <textarea
            className="dnp-textarea"
            aria-label="上下文预览"
            rows={10}
            readOnly
            value={result.markdown}
            onFocus={(e) => e.target.select()}
          />
        </>
      )}
    </div>
  )
}
export function Inspector(props: Props) {
  const { meta, change, characters, world, threads, disabled, close, openBible, openThreads, compare } = props
  const [tab, set] = useState<'plan' | 'lore' | 'ai'>('plan')
  const [editing, edit] = useState('')
  const tasks = beats(meta.outline)
  useEffect(() => edit(''), [props.chapterId])
  return (
    <aside className="ns-inspector">
      <div className="ns-line ns-inspector-top">
        <NotebookPen />
        <b>本章助手</b>
        <span className="ns-spacer" />
        <button className="ns-icon" title="收起助手" onClick={close}>
          <X />
        </button>
      </div>
      <div className="ns-tabs">
        {(
          [
            ['plan', '蓝图'],
            ['lore', '资料'],
            ['ai', 'AI 助手'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} aria-pressed={tab === id} onClick={() => set(id)}>
            {id === 'ai' && <Sparkles />}
            {label}
          </button>
        ))}
      </div>
      <div className="ns-inside dnp-scroll">
        {tab === 'plan' && (
          <>
            {(
              [
                ['goal', Target, '本章目标', '写下本章要达成的目标'],
                ['outline', ListTree, '场景细纲', '每行记录一个场景'],
                ['hook', Lightbulb, '章末钩子', '留给读者的悬念'],
                ['summary', ScrollText, '章末摘要', '概括这一章的关键进展'],
              ] as const
            ).map(([key, Icon, label, hint]) => (
              <section className={'ns-field ' + key} key={key}>
                <h4>
                  <Icon />
                  {label}
                  {key === 'outline' && tasks.length > 0 && (
                    <small>
                      {tasks.filter((t) => t.done).length} / {tasks.length}
                    </small>
                  )}
                  <button
                    className="ns-icon"
                    title={'编辑' + label}
                    onClick={() => edit(editing === key ? '' : key)}
                  >
                    <Pencil />
                  </button>
                </h4>
                {editing === key ? (
                  <textarea
                    autoFocus
                    className="dnp-textarea"
                    rows={key === 'outline' ? 6 : 4}
                    value={meta[key]}
                    aria-label={label}
                    placeholder={hint}
                    readOnly={disabled}
                    onChange={(e) => change({ ...meta, [key]: e.target.value })}
                    onBlur={() => edit('')}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation()
                        edit('')
                      }
                    }}
                  />
                ) : key === 'outline' && tasks.length ? (
                  <div className="ns-tasks">
                    <progress value={tasks.filter((t) => t.done).length} max={tasks.length} />
                    {tasks.map(({ index, done, text }) => (
                      <button
                        className="ns-line"
                        aria-pressed={done}
                        disabled={disabled}
                        key={index}
                        onClick={() => change({ ...meta, outline: toggleBeat(meta.outline, index) })}
                      >
                        {done ? <CircleCheck size={16} /> : <Circle size={16} />}
                        <span>{text}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <button className="ns-value" title={'点击编辑' + label} onClick={() => edit(key)}>
                    {meta[key] || <span className="ns-quiet">{hint}</span>}
                  </button>
                )}
              </section>
            ))}
            <section className="ns-field">
              <h4>
                <UsersRound />
                出场人物 <small>{characters.length}</small>
              </h4>
              <div className="ns-names">
                {characters.map((c) => (
                  <button key={c.id} onClick={() => props.lookup('@' + c.name)}>
                    {c.name}
                  </button>
                ))}
                <button className="ns-link" onClick={() => set('lore')}>
                  查看资料
                  <ChevronRight size={14} />
                </button>
              </div>
            </section>
            {threads.length > 0 && (
              <section className="ns-field">
                <h4>
                  <BookMarked />
                  关联伏笔 <small>{threads.length}</small>
                </h4>
                {threads.slice(0, 3).map((th) => (
                  <button
                    className="ns-value ns-line"
                    key={th.id}
                    onClick={() => props.lookup('#' + th.title)}
                  >
                    {th.title}
                    <ChevronRight size={14} />
                  </button>
                ))}
              </section>
            )}
          </>
        )}
        {tab === 'lore' && (
          <>
            <h4>
              <UsersRound />
              出场人物{' '}
              <button className="ns-link" onClick={openBible}>
                设定集
                <ChevronRight />
              </button>
            </h4>
            {characters.map((c) => (
              <details className="ns-person" key={c.id} open>
                <summary>
                  <strong>{c.name.slice(0, 1)}</strong>
                  {c.name}
                  <small>{c.faction}</small>
                </summary>
                {[
                  c.state.location,
                  c.state.levelOrStatus,
                  c.state.inventory,
                  c.state.relationships,
                  c.voiceStyle,
                ]
                  .filter(Boolean)
                  .map((text, i) => (
                    <p key={i}>{text}</p>
                  ))}
              </details>
            ))}
            {!characters.length && <p className="ns-quiet">保存后按姓名和别名关联人物。</p>}
            <h4>
              <BookMarked />
              关联伏笔{' '}
              <button className="ns-link" onClick={openThreads}>
                伏笔板
                <ChevronRight />
              </button>
            </h4>
            {threads.map((th) => (
              <details className="ns-person" key={th.id}>
                <summary>{th.title}</summary>
                <p>{th.detail}</p>
                <small>预计回收 · {th.targetAt || '待定'}</small>
                {th.plantedChapterId && (
                  <button className="ns-link" onClick={() => props.source(th.plantedChapterId!)}>
                    前往埋设章节
                    <ChevronRight size={14} />
                  </button>
                )}
              </details>
            ))}
            {!threads.length && <p className="ns-quiet">暂无相关伏笔</p>}
            <h4>
              <FileText />
              世界观
            </h4>
            {world.map((w) => (
              <details className="ns-person" key={w.id}>
                <summary>{w.name}</summary>
                <p>{w.summary}</p>
                <p>{w.details}</p>
              </details>
            ))}
            {!world.length && <p className="ns-quiet">本章暂无关联词条</p>}
          </>
        )}
        <div hidden={tab !== 'ai'}>
          <Context {...props} />
        </div>
      </div>
      {tab !== 'ai' && (
        <div className="ns-inspector-foot">
          <button className="ns-ai" onClick={() => set('ai')}>
            <Sparkles />
            AI 创作助手
          </button>
          <button className="ns-icon" aria-label={t('AI 对比')} title="AI 候选稿对比" onClick={compare}>
            <GitCompare />
          </button>
        </div>
      )}
    </aside>
  )
}
