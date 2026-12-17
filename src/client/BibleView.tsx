import { Picker, chapterOptions } from './Picker.tsx'
import { RemoveEntry } from './RemoveEntry.tsx'
import { label as translate } from './labels.ts'
import { useMemo, useState, type ReactNode } from 'react'
import type {
  ChapterMeta,
  CharacterCard,
  StoryBible,
  TimelineEvent,
  WorldCategory,
  WorldEntry,
} from '../shared/types.ts'
import { ROLE_LABELS, T, WORLD_CATEGORY_LABELS, avatarColor, rpcCall } from './api.ts'

interface Props {
  chapters: ChapterMeta[]
  bookId: string
  bible: StoryBible
  onUpdated: (bible: StoryBible) => void
  onToast: (msg: string) => void
}

type Tab = 'graph' | 'characters' | 'world' | 'timeline'

const emptyChar = (): CharacterCard => ({
  id: '',
  name: '',
  aliases: [],
  role: 'supporting',
  faction: '',
  profile: '',
  voiceStyle: '',
  state: {
    location: '',
    levelOrStatus: '',
    inventory: '',
    relationships: '',
    lastUpdatedChapter: '',
  },
  firstAppearance: '',
  notes: '',
})

const emptyWorld = (): WorldEntry => ({
  id: '',
  category: 'faction',
  name: '',
  aliases: [],
  summary: '',
  details: '',
})

const emptyEvent = (): TimelineEvent => ({
  id: '',
  era: '',
  title: '',
  chapterRef: '',
  description: '',
})

export function BibleView({ chapters, bookId, bible, onUpdated, onToast }: Props): ReactNode {
  const [tab, setTab] = useState<Tab>('characters')
  const [query, setQuery] = useState('')
  const [worldCat, setWorldCat] = useState<string>('all')

  const [editingChar, setEditingChar] = useState<CharacterCard | null>(null)
  const [charAliasesText, setCharAliasesText] = useState('')

  const [editingWorld, setEditingWorld] = useState<WorldEntry | null>(null)
  const [worldAliasesText, setWorldAliasesText] = useState('')

  const [editingEvent, setEditingEvent] = useState<TimelineEvent | null>(null)
  const [busy, setBusy] = useState(false)

  const q = query.trim().toLowerCase()

  const filteredChars = useMemo(() => {
    if (!q) return bible.characters
    return bible.characters.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.aliases.some((a) => a.toLowerCase().includes(q)) ||
        c.faction.toLowerCase().includes(q) ||
        c.profile.toLowerCase().includes(q),
    )
  }, [bible.characters, q])

  const filteredWorld = useMemo(() => {
    return bible.world.filter((w) => {
      if (worldCat !== 'all' && w.category !== worldCat) return false
      if (!q) return true
      return (
        w.name.toLowerCase().includes(q) ||
        w.aliases?.some((a) => a.toLowerCase().includes(q)) ||
        w.summary.toLowerCase().includes(q) ||
        w.details.toLowerCase().includes(q)
      )
    })
  }, [bible.world, worldCat, q])

  const filteredTimeline = useMemo(() => {
    if (!q) return bible.timeline
    return bible.timeline.filter(
      (e) =>
        e.title.toLowerCase().includes(q) ||
        e.era.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q),
    )
  }, [bible.timeline, q])

  async function saveChar(): Promise<void> {
    if (!editingChar || !editingChar.name.trim()) return onToast('请输入人物姓名')
    setBusy(true)
    try {
      const res = await rpcCall<{ bible: StoryBible }>('bible', {
        bookId,
        base: bible,
        section: 'characters',
        action: 'upsert',
        item: { ...editingChar, aliases: charAliasesText },
      })
      onUpdated(res.bible)
      setEditingChar(null)
      onToast('人物卡已保存')
    } catch (e) {
      onToast(e instanceof Error ? e.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }

  async function deleteItem(section: Exclude<Tab, 'graph'>, id: string): Promise<void> {
    setBusy(true)
    try {
      const res = await rpcCall<{ bible: StoryBible }>('bible', {
        bookId,
        base: bible,
        section,
        action: 'delete',
        id,
      })
      onUpdated(res.bible)
      onToast('已删除')
    } catch (e) {
      onToast(e instanceof Error ? e.message : '删除失败')
    } finally {
      setBusy(false)
    }
  }

  async function saveWorld(): Promise<void> {
    if (!editingWorld || !editingWorld.name.trim()) return onToast('请输入词条名称')
    setBusy(true)
    try {
      const res = await rpcCall<{ bible: StoryBible }>('bible', {
        bookId,
        base: bible,
        section: 'world',
        action: 'upsert',
        item: { ...editingWorld, aliases: worldAliasesText },
      })
      onUpdated(res.bible)
      setEditingWorld(null)
      onToast('设定词条已保存')
    } catch (e) {
      onToast(e instanceof Error ? e.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }

  async function saveEvent(): Promise<void> {
    if (!editingEvent || !editingEvent.title.trim()) return onToast('请输入事件标题')
    setBusy(true)
    try {
      const res = await rpcCall<{ bible: StoryBible }>('bible', {
        bookId,
        base: bible,
        section: 'timeline',
        action: 'upsert',
        item: editingEvent,
      })
      onUpdated(res.bible)
      setEditingEvent(null)
      onToast('时间线事件已保存')
    } catch (e) {
      onToast(e instanceof Error ? e.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="dnp-scroll ns-collection"
      style={{ padding: '20px 26px 40px', height: '100%', overflow: 'auto' }}
    >
      <div style={{ maxWidth: 1120, margin: '0 auto' }}>
        <header className="ns-collection-head">
          <h2>{translate('设定集')}</h2>
          <span>
            {new Set(bible.characters.map((c) => c.faction.trim()).filter(Boolean)).size} 个阵营 ·{' '}
            {bible.characters.length} 位人物 · {bible.world.length} 条世界设定
          </span>
        </header>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 16 }}>
          <div className="dnp-seg">
            {(
              [
                ['characters', `${translate('人物卡')} (${bible.characters.length})`],
                ['world', `${translate('世界观')} (${bible.world.length})`],
                ['graph', translate('人物关系')],
                ['timeline', `${translate('时间线')} (${bible.timeline.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                className={`dnp-seg-btn ${tab === key ? 'active' : ''}`}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <input
            className="dnp-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              tab === 'timeline'
                ? '搜索纪年、事件或说明…'
                : tab === 'world'
                  ? '搜索词条、别名或详情…'
                  : '搜索姓名、别名、阵营…'
            }
            style={{ width: 240, marginLeft: 'auto' }}
          />

          {tab === 'characters' && (
            <button
              className="dnp-btn dnp-btn-primary"
              onClick={() => {
                setEditingChar(emptyChar())
                setCharAliasesText('')
              }}
            >
              {translate('+ 新建人物')}
            </button>
          )}
          {tab === 'world' && (
            <button
              className="dnp-btn dnp-btn-primary"
              onClick={() => {
                setEditingWorld(emptyWorld())
                setWorldAliasesText('')
              }}
            >
              {translate('+ 新建词条')}
            </button>
          )}
          {tab === 'timeline' && (
            <button className="dnp-btn dnp-btn-primary" onClick={() => setEditingEvent(emptyEvent())}>
              {translate('+ 新建事件')}
            </button>
          )}
        </div>

        {/* ---------------- CHARACTERS ---------------- */}
        {tab === 'characters' && (
          <>
            {editingChar && (
              <div className="dnp-card" style={{ marginBottom: 18 }}>
                <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 12 }}>
                  {editingChar.id ? `编辑人物：${editingChar.name}` : '新建人物卡'}
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                    gap: 10,
                    marginBottom: 10,
                  }}
                >
                  <div>
                    <label className="dnp-label">姓名 *</label>
                    <input
                      className="dnp-input"
                      value={editingChar.name}
                      onChange={(e) => setEditingChar({ ...editingChar, name: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="dnp-label">别名/称呼（逗号分隔，正文自动识别）</label>
                    <input
                      className="dnp-input"
                      value={charAliasesText}
                      onChange={(e) => setCharAliasesText(e.target.value)}
                      placeholder="如：林师兄, 渊儿"
                    />
                  </div>
                  <div>
                    <label className="dnp-label">定位</label>
                    <Picker
                      name="人物定位"
                      value={editingChar.role}
                      onPick={(v) => setEditingChar({ ...editingChar, role: v as CharacterCard['role'] })}
                      options={Object.entries(ROLE_LABELS).map(([value, v]) => ({ value, label: v }))}
                    />
                  </div>
                  <div>
                    <label className="dnp-label">阵营/门派</label>
                    <input
                      className="dnp-input"
                      value={editingChar.faction}
                      onChange={(e) => setEditingChar({ ...editingChar, faction: e.target.value })}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
                  <div>
                    <label className="dnp-label">静态档案（性格、背景、核心动机）</label>
                    <textarea
                      rows={3}
                      className="dnp-textarea"
                      value={editingChar.profile}
                      onChange={(e) => setEditingChar({ ...editingChar, profile: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="dnp-label">说话口吻 / 防 OOC 特征</label>
                    <textarea
                      rows={3}
                      className="dnp-textarea"
                      value={editingChar.voiceStyle}
                      onChange={(e) => setEditingChar({ ...editingChar, voiceStyle: e.target.value })}
                      placeholder="如：惜字如金，习惯反问，绝不轻易示弱"
                    />
                  </div>
                </div>

                <div className="dnp-ledger-box" style={{ marginBottom: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: T.accent, marginBottom: 6 }}>
                    {translate('动态状态账本')}
                    <Picker
                      name="状态生效章节"
                      value={
                        chapters.find(
                          (c) =>
                            c.id === editingChar.state.lastUpdatedChapter ||
                            c.title === editingChar.state.lastUpdatedChapter,
                        )?.id ?? ''
                      }
                      onPick={(id) =>
                        setEditingChar({
                          ...editingChar,
                          state: {
                            ...(editingChar.history?.[id] ?? editingChar.state),
                            lastUpdatedChapter: id,
                          },
                        })
                      }
                      options={[
                        { value: '', label: translate('未指定章节 · 基础状态') },
                        ...chapters.map((c) => ({
                          value: c.id,
                          label: c.title + (editingChar.history?.[c.id] ? ' · 已记录' : ''),
                        })),
                      ]}
                    />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }}>
                    <div>
                      <label className="dnp-label">{translate('当前位置')}</label>
                      <input
                        className="dnp-input"
                        value={editingChar.state.location}
                        onChange={(e) =>
                          setEditingChar({
                            ...editingChar,
                            state: { ...editingChar.state, location: e.target.value },
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="dnp-label">{translate('境界 / 伤势 / 状态')}</label>
                      <input
                        className="dnp-input"
                        value={editingChar.state.levelOrStatus}
                        onChange={(e) =>
                          setEditingChar({
                            ...editingChar,
                            state: { ...editingChar.state, levelOrStatus: e.target.value },
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="dnp-label">{translate('关键随身物品')}</label>
                      <input
                        className="dnp-input"
                        value={editingChar.state.inventory}
                        onChange={(e) =>
                          setEditingChar({
                            ...editingChar,
                            state: { ...editingChar.state, inventory: e.target.value },
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="dnp-label">{translate('近期关系变动')}</label>
                      <input
                        className="dnp-input"
                        value={editingChar.state.relationships}
                        onChange={(e) =>
                          setEditingChar({
                            ...editingChar,
                            state: { ...editingChar.state, relationships: e.target.value },
                          })
                        }
                      />
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button className="dnp-btn" onClick={() => setEditingChar(null)}>
                    {translate('取消')}
                  </button>
                  <button className="dnp-btn dnp-btn-primary" disabled={busy} onClick={() => void saveChar()}>
                    {translate('保存人物')}
                  </button>
                </div>
              </div>
            )}

            {filteredChars.length === 0 ? (
              <div className="dnp-card" style={{ textAlign: 'center', padding: 36, color: T.dim }}>
                暂无人物卡。点击右上角「+ 新建人物」建立角色档案与动态状态账本。
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 330px), 1fr))',
                  gap: 14,
                }}
              >
                {filteredChars.map((c) => (
                  <div key={c.id} className="dnp-card dnp-card-hover">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                      <div
                        className="dnp-avatar"
                        data-role={c.role}
                        style={{ background: avatarColor(c.role) }}
                      >
                        {c.name.slice(0, 1)}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 15 }}>{c.name}</strong>
                          <span className="dnp-badge">{translate(ROLE_LABELS[c.role] ?? c.role)}</span>
                          {c.faction && <span className="dnp-badge">{c.faction}</span>}
                        </div>
                        {c.aliases.length > 0 && (
                          <div style={{ fontSize: 11, color: T.dim, marginTop: 2 }}>
                            别名：{c.aliases.join('、')}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          className="dnp-btn dnp-btn-sm"
                          onClick={() => {
                            setEditingChar(c)
                            setCharAliasesText(c.aliases.join(', '))
                          }}
                        >
                          {translate('编辑')}
                        </button>
                        <RemoveEntry
                          busy={busy}
                          name={c.name}
                          remove={() => deleteItem('characters', c.id)}
                        />
                      </div>
                    </div>

                    {c.profile && (
                      <div style={{ fontSize: 12.5, lineHeight: 1.6, marginBottom: 6 }}>{c.profile}</div>
                    )}
                    {c.voiceStyle && <div style={{ fontSize: 12, color: T.dim }}>口吻：{c.voiceStyle}</div>}

                    <div className="dnp-ledger-box">
                      <div style={{ fontSize: 11, fontWeight: 600, color: T.accent }}>
                        {translate('动态状态账本')}
                      </div>
                      {c.state.location && (
                        <div>
                          <span style={{ color: T.dim }}>位置：</span>
                          {c.state.location}
                        </div>
                      )}
                      {c.state.levelOrStatus && (
                        <div>
                          <span style={{ color: T.dim }}>状态：</span>
                          {c.state.levelOrStatus}
                        </div>
                      )}
                      {c.state.inventory && (
                        <div>
                          <span style={{ color: T.dim }}>物品：</span>
                          {c.state.inventory}
                        </div>
                      )}
                      {c.state.relationships && (
                        <div>
                          <span style={{ color: T.dim }}>关系：</span>
                          {c.state.relationships}
                        </div>
                      )}
                      {!c.state.location &&
                        !c.state.levelOrStatus &&
                        !c.state.inventory &&
                        !c.state.relationships && <div style={{ color: T.dim }}>尚未记录动态状态</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* ---------------- WORLD ---------------- */}
        {tab === 'world' && (
          <>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
              <button
                className={`dnp-btn dnp-btn-sm ${worldCat === 'all' ? 'dnp-btn-primary' : ''}`}
                onClick={() => setWorldCat('all')}
              >
                全部
              </button>
              {Object.entries(WORLD_CATEGORY_LABELS).map(([k, v]) => (
                <button
                  key={k}
                  className={`dnp-btn dnp-btn-sm ${worldCat === k ? 'dnp-btn-primary' : ''}`}
                  onClick={() => setWorldCat(k)}
                >
                  {v}
                </button>
              ))}
            </div>

            {editingWorld && (
              <div className="dnp-card" style={{ marginBottom: 16 }}>
                <div
                  style={{ display: 'grid', gridTemplateColumns: '1fr 160px 1fr', gap: 10, marginBottom: 10 }}
                >
                  <div>
                    <label className="dnp-label">词条名称 *</label>
                    <input
                      className="dnp-input"
                      value={editingWorld.name}
                      onChange={(e) => setEditingWorld({ ...editingWorld, name: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="dnp-label">分类</label>
                    <Picker
                      name="设定分类"
                      value={editingWorld.category}
                      onPick={(v) => setEditingWorld({ ...editingWorld, category: v as WorldCategory })}
                      options={Object.entries(WORLD_CATEGORY_LABELS).map(([value, v]) => ({
                        value,
                        label: v,
                      }))}
                    />
                  </div>
                  <div>
                    <label className="dnp-label">别名（逗号分隔）</label>
                    <input
                      className="dnp-input"
                      value={worldAliasesText}
                      onChange={(e) => setWorldAliasesText(e.target.value)}
                    />
                  </div>
                </div>
                <div style={{ marginBottom: 10 }}>
                  <label className="dnp-label">一句话摘要（优先注入上下文包）</label>
                  <input
                    className="dnp-input"
                    value={editingWorld.summary}
                    onChange={(e) => setEditingWorld({ ...editingWorld, summary: e.target.value })}
                  />
                </div>
                <div style={{ marginBottom: 10 }}>
                  <label className="dnp-label">详细设定</label>
                  <textarea
                    rows={3}
                    className="dnp-textarea"
                    value={editingWorld.details}
                    onChange={(e) => setEditingWorld({ ...editingWorld, details: e.target.value })}
                  />
                </div>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button className="dnp-btn" onClick={() => setEditingWorld(null)}>
                    {translate('取消')}
                  </button>
                  <button
                    className="dnp-btn dnp-btn-primary"
                    disabled={busy}
                    onClick={() => void saveWorld()}
                  >
                    {translate('保存词条')}
                  </button>
                </div>
              </div>
            )}

            {filteredWorld.length === 0 ? (
              <div className="dnp-card" style={{ textAlign: 'center', padding: 36, color: T.dim }}>
                暂无世界观词条。
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 310px), 1fr))',
                  gap: 12,
                }}
              >
                {filteredWorld.map((w) => (
                  <div key={w.id} className="dnp-card dnp-card-hover">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                      <strong style={{ fontSize: 14.5 }}>{w.name}</strong>
                      <span className="dnp-badge">{WORLD_CATEGORY_LABELS[w.category] ?? w.category}</span>
                      <div style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
                        <button
                          className="dnp-btn dnp-btn-sm"
                          onClick={() => {
                            setEditingWorld(w)
                            setWorldAliasesText(w.aliases.join(', '))
                          }}
                        >
                          {translate('编辑')}
                        </button>
                        <RemoveEntry busy={busy} name={w.name} remove={() => deleteItem('world', w.id)} />
                      </div>
                    </div>
                    {w.summary && (
                      <div style={{ fontSize: 12.5, fontWeight: 500, marginBottom: 5 }}>{w.summary}</div>
                    )}
                    {w.details && (
                      <div style={{ fontSize: 12, color: T.dim, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                        {w.details}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* ---------------- TIMELINE ---------------- */}
        {tab === 'graph' && <Relations key={query} characters={filteredChars} all={bible.characters} />}
        {tab === 'timeline' && (
          <>
            {editingEvent && (
              <div className="dnp-card" style={{ marginBottom: 16 }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '160px 1fr 160px',
                    gap: 10,
                    marginBottom: 10,
                  }}
                >
                  <div>
                    <label className="dnp-label">{translate('纪年 / 时间节点')}</label>
                    <input
                      className="dnp-input"
                      value={editingEvent.era}
                      onChange={(e) => setEditingEvent({ ...editingEvent, era: e.target.value })}
                      placeholder="如：天元三年秋"
                    />
                  </div>
                  <div>
                    <label className="dnp-label">{translate('事件标题 *')}</label>
                    <input
                      className="dnp-input"
                      value={editingEvent.title}
                      onChange={(e) => setEditingEvent({ ...editingEvent, title: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="dnp-label">{translate('关联章节')}</label>
                    <Picker
                      name="关联章节"
                      editable
                      value={editingEvent.chapterRef}
                      onPick={(v) => setEditingEvent({ ...editingEvent, chapterRef: v })}
                      options={chapterOptions(chapters)}
                      placeholder="如：第12章"
                    />
                  </div>
                </div>
                <div style={{ marginBottom: 10 }}>
                  <label className="dnp-label">{translate('事件经过与影响')}</label>
                  <textarea
                    rows={2}
                    className="dnp-textarea"
                    value={editingEvent.description}
                    onChange={(e) => setEditingEvent({ ...editingEvent, description: e.target.value })}
                  />
                </div>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button className="dnp-btn" onClick={() => setEditingEvent(null)}>
                    {translate('取消')}
                  </button>
                  <button
                    className="dnp-btn dnp-btn-primary"
                    disabled={busy}
                    onClick={() => void saveEvent()}
                  >
                    {translate('保存事件')}
                  </button>
                </div>
              </div>
            )}

            {filteredTimeline.length === 0 ? (
              <div className="dnp-card" style={{ textAlign: 'center', padding: 36, color: T.dim }}>
                暂无时间线记录。
              </div>
            ) : (
              <div className="dnp-timeline">
                {filteredTimeline.map((ev) => (
                  <div
                    key={ev.id}
                    className="dnp-card dnp-card-hover"
                    style={{
                      display: 'flex',
                      gap: 16,
                      alignItems: 'flex-start',
                      borderLeft: `3px solid ${T.accent}`,
                    }}
                  >
                    <div style={{ minWidth: 116, fontSize: 12.5, color: T.accent, fontWeight: 600 }}>
                      {ev.era || '未标时间'}
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                        <strong style={{ fontSize: 14 }}>{ev.title}</strong>
                        {ev.chapterRef && <span className="dnp-badge">{ev.chapterRef}</span>}
                      </div>
                      {ev.description && (
                        <div style={{ fontSize: 12.5, color: T.dim, lineHeight: 1.6 }}>{ev.description}</div>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 5 }}>
                      <button className="dnp-btn dnp-btn-sm" onClick={() => setEditingEvent(ev)}>
                        {translate('编辑')}
                      </button>
                      <RemoveEntry busy={busy} name={ev.title} remove={() => deleteItem('timeline', ev.id)} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function Relations({ characters, all }: { characters: CharacterCard[]; all: CharacterCard[] }) {
  const [id, choose] = useState('')
  const center = all.find((c) => c.id === id) ?? characters[0]
  if (!center) return <p>暂无匹配人物</p>
  const mentions = (a: CharacterCard, b: CharacterCard) =>
    [b.name, ...b.aliases].some((n) => n && a.state.relationships.includes(n))
  const links = all.filter((c) => c !== center && (mentions(center, c) || mentions(c, center)))
  const height = Math.max(130, links.length * 68)
  return (
    <div className="dnp-card">
      <Picker
        name="关系图中心人物"
        value={center.id}
        onPick={choose}
        options={(characters.includes(center) ? characters : [center, ...characters]).map((c) => ({
          value: c.id,
          label: c.name,
        }))}
      />
      <p>按人物卡「近期关系变动」里提到的姓名或别名推断，点击关联人物可切换视角。</p>
      <p>{center.state.relationships || '未填写关系'}</p>
      {links.length ? (
        <svg className="ns-rel-map" viewBox={'0 0 720 ' + height} style={{ width: '100%', maxWidth: 900 }}>
          {links.map((c, i) => {
            const y = 34 + i * 68
            const detail = mentions(c, center) ? c.state.relationships : center.state.relationships
            return (
              <g
                key={c.id}
                role="button"
                tabIndex={0}
                aria-label={'查看' + c.name + '的关系'}
                onKeyDown={(e) => {
                  if (['Enter', ' '].includes(e.key)) {
                    e.preventDefault()
                    choose(c.id)
                  }
                }}
                onClick={() => choose(c.id)}
                style={{ cursor: 'pointer' }}
              >
                <title>{detail}</title>
                <path
                  d={'M 155 ' + height / 2 + ' C 220 ' + height / 2 + ' 200 ' + y + ' 285 ' + y}
                  stroke={T.dim}
                  fill="none"
                />
                <rect x="285" y={y - 23} width="420" height="46" rx="8" fill={T.card} stroke={T.line} />
                <text x="300" y={y - 4} fill={T.ink} fontSize="14">
                  {c.name}
                </text>
                <text x="300" y={y + 14} fill={T.dim} fontSize="12">
                  {detail.slice(0, 31)}
                </text>
              </g>
            )
          })}
          <rect x="15" y={height / 2 - 20} width="140" height="40" rx="8" fill={T.accent} />
          <text x="85" y={height / 2 + 5} fill="white" textAnchor="middle">
            {center.name}
          </text>
        </svg>
      ) : (
        <p>尚未识别出与其他人物的关联。</p>
      )}
      <div className="ns-rel-list">
        {links.map((c) => (
          <button key={c.id} onClick={() => choose(c.id)}>
            <strong>{c.name}</strong>
            {mentions(c, center) ? c.state.relationships : center.state.relationships}
          </button>
        ))}
      </div>
    </div>
  )
}
