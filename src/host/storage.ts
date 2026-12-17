/**
 * Local plain-text & JSON storage engine for dsh-novel-panel.
 *
 * Design principles:
 *  - Plain Markdown for chapter prose (`chapters/<id>.md`), JSON for structured
 *    indices (`book.json`, `bible.json`, `threads.json`) so both the panel UI
 *    and DeepSeek Harness Agents can read/write the same workspace cleanly.
 *  - Atomic JSON writes (temp file + rename) to prevent corruption.
 *  - Strict ID validation to prevent path traversal.
 */
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { assertUnchanged, atomic, hash, noLink, readJsonFile, readText, writeJsonAtomic } from './files.ts'
import { atChapter, orderChapters, tagThread } from '../shared/continuity.ts'
import { archiveChapter, revision } from './versions.ts'
import { join, isAbsolute } from 'node:path'
import { homedir } from 'node:os'
import { readFileSync } from 'node:fs'
import type {
  BookData,
  BookStatus,
  ChapterMeta,
  ChapterStatus,
  CharacterCard,
  ContextPackOptions,
  ContextPackResult,
  DetectedEntities,
  LibraryBookSummary,
  LibraryIndex,
  PlotThread,
  StoryBible,
  TimelineEvent,
  VolumeMeta,
  WorldEntry,
} from '../shared/types.ts'

// A source checkout may opt into an existing library without publishing its path.
function defaultDataDir(): string {
  try {
    const local = readFileSync(new URL('../.novel-data-dir', import.meta.url), 'utf8').trim()
    if (!isAbsolute(local)) throw new Error('请在 .novel-data-dir 中填写书库绝对路径')
    return local
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return join(homedir(), 'DSH-Novels')
}

const DEFAULT_STYLE_GUIDE = [
  '- 保持叙事节奏紧凑，多用动作、细节与对话推进剧情，少用空泛心理独白。',
  '- 避免常见 AI 套话：禁止频繁使用“不由自主”“仿佛”“心中五味杂陈”“与此同时”“总而言之”等过渡词，禁止每章结尾强行升华主题。',
  '- 角色发言必须符合各自性格与口吻设定，不得出现 OOC（性格崩坏）。',
  '- 严格遵守人物动态状态账本中的位置、伤势、境界与随身物品，不得吃书。',
].join('\n')

export function resolveDataDir(): string {
  const env = process.env.DSH_NOVEL_DATA_DIR
  return typeof env === 'string' && env.trim() !== '' ? env.trim() : defaultDataDir()
}

const SAFE_ID = /^[a-zA-Z0-9_-]{1,64}$/

export function assertSafeId(id: string, label: string): string {
  if (typeof id !== 'string') throw new Error('invalid ' + label)
  const trimmed = id.trim()
  if (trimmed !== id || !SAFE_ID.test(trimmed) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(trimmed)) {
    throw new Error(`invalid ${label}: ${id}`)
  }
  return trimmed
}

export function makeId(prefix: string): string {
  const ts = Date.now().toString(36)
  const rand = Math.random().toString(36).slice(2, 6)
  return `${prefix}_${ts}${rand}`
}

const pad2 = (n: number): string => String(n).padStart(2, '0')

/** Current date in Asia/Shanghai as YYYY-MM-DD. */
export function shanghaiDate(nowMs = Date.now()): string {
  const d = new Date(nowMs + 8 * 3600_000)
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`
}

export function nowIso(): string {
  return new Date().toISOString()
}

/**
 * Count Chinese characters + alphanumeric words, ignoring Markdown syntax
 * punctuation and whitespace.
 */
export function countWords(text: string): number {
  const cleaned = text.replace(/```[\s\S]*?```/g, ' ').replace(/[#>*_`~\[\]()!]/g, ' ')
  const cjk = cleaned.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g)?.length ?? 0
  const latin = cleaned.replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ').match(/[a-zA-Z0-9]+/g)?.length ?? 0
  return cjk + latin
}

/* ------------------------------------------------------------ file helpers */

export function bookDirOf(bookId: string): string {
  return join(resolveDataDir(), assertSafeId(bookId, 'bookId'))
}

export function chapterFileOf(bookId: string, chapterId: string): string {
  return join(bookDirOf(bookId), 'chapters', `${assertSafeId(chapterId, 'chapterId')}.md`)
}

/* ------------------------------------------------------------ library */

const EMPTY_LIBRARY = (): LibraryIndex => ({
  version: 1,
  dailyGoal: 3000,
  dailyWords: {},
  books: [],
})

export async function readLibrary(): Promise<LibraryIndex> {
  const lib = await readJsonFile<LibraryIndex>(join(resolveDataDir(), 'library.json'), EMPTY_LIBRARY())
  if (
    lib?.version !== 1 ||
    !Array.isArray(lib.books) ||
    !lib.dailyWords ||
    typeof lib.dailyWords !== 'object' ||
    Object.values(lib.dailyWords).some((v) => !Number.isFinite(v)) ||
    Array.isArray(lib.dailyWords) ||
    lib.books.some((b) => !b || !b.id || typeof b.title !== 'string') ||
    new Set(lib.books.map((b) => assertSafeId(b.id, 'bookId').toLowerCase())).size !== lib.books.length
  )
    throw new Error('invalid library.json，已停止写入')
  return {
    ...lib,
    version: 1,
    activeBookId: lib.activeBookId,
    dailyGoal: Number.isFinite(lib.dailyGoal) && lib.dailyGoal > 0 ? lib.dailyGoal : 3000,
    dailyWords: lib.dailyWords && typeof lib.dailyWords === 'object' ? lib.dailyWords : {},
    books: Array.isArray(lib.books) ? lib.books : [],
  }
}

export async function writeLibrary(lib: LibraryIndex): Promise<void> {
  await mkdir(resolveDataDir(), { recursive: true })
  await writeJsonAtomic(join(resolveDataDir(), 'library.json'), lib)
}

function summarizeBook(book: BookData): LibraryBookSummary {
  const totalWords = book.chapters.reduce((sum, c) => sum + (Number.isFinite(c.words) ? c.words : 0), 0)
  return {
    id: book.id,
    title: book.title,
    cover: book.cover,
    genre: book.genre,
    status: book.status,
    blurb: book.blurb,
    targetWords: book.targetWords,
    totalWords,
    chapterCount: book.chapters.length,
    createdAt: book.createdAt,
    updatedAt: book.updatedAt,
  }
}

export async function syncBookToLibrary(book: BookData, wordDelta = 0, activate = false): Promise<LibraryIndex> {
  const lib = await readLibrary()
  const summary = summarizeBook(book)
  const idx = lib.books.findIndex((b) => b.id === book.id)
  if (idx >= 0) lib.books[idx] = summary
  else lib.books.unshift(summary)
  if (activate || !lib.activeBookId) lib.activeBookId = book.id
  if (wordDelta !== 0) {
    const today = shanghaiDate()
    const prev = Number.isFinite(lib.dailyWords[today]) ? lib.dailyWords[today] : 0
    lib.dailyWords[today] = Math.max(0, prev + wordDelta)
  }
  await writeLibrary(lib)
  return lib
}

/* ------------------------------------------------------------ books */

const EMPTY_BIBLE = (): StoryBible => ({
  characters: [],
  world: [],
  timeline: [],
})

export async function createBook(input: {
  title: string
  genre?: string
  blurb?: string
  targetWords?: number
  styleGuide?: string
}): Promise<{ book: BookData; library: LibraryIndex }> {
  const title = input.title.trim()
  if (title === '') throw new Error('book title is required')
  const now = nowIso()
  const id = makeId('book')
  const volId = makeId('vol')
  const chId = makeId('ch')
  const book: BookData = {
    id,
    title,
    genre: (input.genre ?? '').trim() || '玄幻',
    status: 'ongoing',
    blurb: (input.blurb ?? '').trim(),
    targetWords:
      Number.isFinite(input.targetWords) && (input.targetWords ?? 0) > 0
        ? Math.floor(input.targetWords as number)
        : 500_000,
    styleGuide: (input.styleGuide ?? '').trim() || DEFAULT_STYLE_GUIDE,
    volumes: [{ id: volId, title: '第一卷', summary: '' }],
    chapters: [
      {
        id: chId,
        volumeId: volId,
        title: '第一章 开篇',
        status: 'outline',
        words: 0,
        goal: '',
        outline: '',
        hook: '',
        summary: '',
        characterIds: [],
        updatedAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  }
  const dir = bookDirOf(id)
  await readLibrary()
  await mkdir(resolveDataDir(), { recursive: true })
  await mkdir(dir)
  await mkdir(join(dir, 'chapters'))
  await writeJsonAtomic(join(dir, 'book.json'), book)
  await writeJsonAtomic(join(dir, 'bible.json'), EMPTY_BIBLE())
  await writeJsonAtomic(join(dir, 'threads.json'), [] satisfies PlotThread[])
  await writeFile(chapterFileOf(id, chId), '', 'utf8')
  const library = await syncBookToLibrary(book, 0, true)
  return { book, library }
}

/**
 * Seed a rich, realistic sample novel so first-time users can immediately
 * explore outlining, entity detection, state ledgers, plot threads, and
 * AI context packs.
 */
export async function seedDemoBook(): Promise<{ book: BookData; library: LibraryIndex }> {
  const now = nowIso()
  const id = makeId('book')
  const vol1 = makeId('vol')
  const vol2 = makeId('vol')
  const ch1 = makeId('ch')
  const ch2 = makeId('ch')
  const ch3 = makeId('ch')

  const body1 = [
    '秋雨连绵了三日，青云宗外门后山的石阶早已长满湿滑的青苔。',
    '',
    '林师兄收剑归鞘，指节因为长时间握剑而微微发白。他抬手按住左臂，布料下那道被黑风崖妖兽撕开的伤口仍在隐隐作痛。炼气七层的灵力在经脉中缓缓流转，却始终压不住怀里那股突如其来的寒意。',
    '',
    '他从衣襟内摸出那枚青冥玉佩。',
    '',
    '原本温润的玉面上，不知何时多了一道发丝般的裂纹。更诡异的是，每逢子时将近，裂纹深处便会透出一缕极淡的霜气，像是有什么沉睡百年的东西，正在借着他的灵力苏醒。',
    '',
    '“林渊，长老让你明日卯时去执事堂领下山腰牌。”石阶下方传来一道清冷的女声。苏清撑着一把油纸伞停在廊下，袖口沾着几滴泥点，目光却精准地落在他尚未收起的玉佩上，“你这枚玉佩的裂纹……比上个月又长了半寸。”',
  ].join('\n')

  const body2 = [
    '出山门三十里，便是青石古镇。',
    '',
    '官道两侧的松林在暮色中黑压压一片，林渊牵着借来的青骡放缓了脚步。苏清临行前塞给他的两张传讯符还贴在胸口，但此刻他更在意的是身后那道始终不远不近的气息——从离开外门石碑起，便有人缀在三百步外。',
    '',
    '“既然跟了十里路，阁下何必躲在树影里？”林渊停在破庙门槛前，反手握住腰间铁剑。',
    '',
    '松枝轻晃，一名身披玄色短打的男子缓缓落定。他未曾亮出兵器，只抬手抛出一枚刻着残月纹路的青铜令牌，声音沙哑：“青冥玉佩不是外门弟子能保得住的东西。交出来，留你一条生路。”',
  ].join('\n')

  const book: BookData = {
    id,
    title: '青冥问道（示例）',
    genre: '仙侠',
    status: 'ongoing',
    blurb: '外门弟子林渊偶得一枚裂纹玉佩，卷入青云宗与残月楼延续百年的秘境之争。',
    targetWords: 300_000,
    styleGuide: DEFAULT_STYLE_GUIDE,
    volumes: [
      { id: vol1, title: '第一卷 潜龙出山', summary: '林渊因玉佩异动被迫下山历练，初遇残月楼截杀。' },
      { id: vol2, title: '第二卷 古镇暗流', summary: '深入青石古镇查探残月令牌背后的宗门内鬼。' },
    ],
    chapters: [
      {
        id: ch1,
        volumeId: vol1,
        title: '第一章 雨夜裂玉',
        status: 'done',
        words: countWords(body1),
        goal: '确立主角外门处境，引出青冥玉佩异象与苏清的微妙态度',
        outline: '1. 后山练剑展示左臂旧伤与炼气七层修为\n2. 玉佩裂纹渗出寒气\n3. 苏清雨夜传讯，点破玉佩异常',
        hook: '苏清为何一眼认出玉佩裂纹变长？她究竟知道多少内情？',
        summary:
          '林渊在青云宗后山练剑时发现青冥玉佩裂纹扩大并渗出寒气；苏清雨夜前来通知他明日下山领差，并意外点破玉佩异状。',
        characterIds: [],
        updatedAt: now,
      },
      {
        id: ch2,
        volumeId: vol1,
        title: '第二章 山道截杀',
        status: 'draft',
        words: countWords(body2),
        goal: '首次实战遭遇残月楼探子，抛出残月令牌线索',
        outline: '1. 离开山门察觉尾随\n2. 破庙前摊牌对峙\n3. 残月楼黑衣人亮牌索要玉佩',
        hook: '黑衣人亮出的残月令牌，竟与青云宗藏经阁失窃案有关。',
        summary: '林渊下山途中在破庙前撞破尾随的玄衣男子，对方自报冲着青冥玉佩而来并亮出残月令牌。',
        characterIds: [],
        updatedAt: now,
      },
      {
        id: ch3,
        volumeId: vol2,
        title: '第三章 破庙反杀',
        status: 'outline',
        words: 0,
        goal: '以弱胜强，借破庙地形与玉佩寒气反杀黑衣人，夺取密信',
        outline:
          '1. 左臂旧伤牵制，林渊故意示弱退入破庙\n2. 玉佩子时寒气爆发短暂冻结对方灵力\n3. 铁剑一击毙命，从尸身搜出指向青石古镇客栈的密信',
        hook: '密信落款盖着青云宗执事堂的私印。',
        summary: '',
        characterIds: [],
        updatedAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  }

  const bible: StoryBible = {
    characters: [
      {
        id: makeId('char'),
        name: '林渊',
        aliases: ['林师兄', '渊儿'],
        role: 'protagonist',
        faction: '青云宗外门',
        profile: '出身山村，性格沉稳谨慎，遇事习惯留后手，不轻易展露底牌。',
        voiceStyle: '寡言克制，言简意赅，动手前少废话。',
        state: {
          location: '山门外三十里·破庙',
          levelOrStatus: '炼气七层｜左臂有妖兽旧伤未愈',
          inventory: '青冥玉佩（裂纹扩大）、铁剑、两张传讯符',
          relationships: '与苏清互有保留；已被残月楼盯上',
          lastUpdatedChapter: '第二章 山道截杀',
        },
        firstAppearance: '第一章 雨夜裂玉',
        notes: '金手指青冥玉佩不可过早全开，前期仅在危机时刻释放寒气辅助。',
      },
      {
        id: makeId('char'),
        name: '苏清',
        aliases: ['苏师姐'],
        role: 'deuteragonist',
        faction: '青云宗内门',
        profile: '内门执事长老记名弟子，心思缜密，外冷内热，暗中调查宗门秘闻。',
        voiceStyle: '清冷简练，擅长点到为止地提醒。',
        state: {
          location: '青云宗内门',
          levelOrStatus: '筑基初期｜状态完好',
          inventory: '油纸伞、执事堂玉简',
          relationships: '暗中照拂林渊，但未吐露真实目的',
          lastUpdatedChapter: '第一章 雨夜裂玉',
        },
        firstAppearance: '第一章 雨夜裂玉',
        notes: '',
      },
      {
        id: makeId('char'),
        name: '玄衣男子',
        aliases: ['黑衣人', '残月探子'],
        role: 'antagonist',
        faction: '残月楼',
        profile: '残月楼外围杀手，轻敌傲慢，习惯以势压人。',
        voiceStyle: '沙哑阴鸷，带居高临下的嘲弄感。',
        state: {
          location: '山门外三十里·破庙外',
          levelOrStatus: '炼气八层｜全盛状态',
          inventory: '残月青铜令牌、执事堂密信',
          relationships: '奉命截杀林渊夺玉',
          lastUpdatedChapter: '第二章 山道截杀',
        },
        firstAppearance: '第二章 山道截杀',
        notes: '预计在第三章退场，留下关键密信。',
      },
    ],
    world: [
      {
        id: makeId('world'),
        category: 'item',
        name: '青冥玉佩',
        aliases: ['裂纹玉佩', '玉佩'],
        summary: '封存古修神念的残缺法宝，子时会渗出极寒灵气。',
        details: '吸收宿主灵力缓慢修复裂纹，完整形态可开启青冥秘境入口。',
      },
      {
        id: makeId('world'),
        category: 'faction',
        name: '残月楼',
        aliases: ['残月'],
        summary: '活跃在青州暗面的情报与刺杀组织，与青云宗内鬼勾结。',
        details: '外围成员持青铜残月令，核心长老持玄铁令。',
      },
      {
        id: makeId('world'),
        category: 'location',
        name: '青石古镇',
        aliases: ['古镇'],
        summary: '青云宗山脚下的散修集市，鱼龙混杂。',
        details: '镇中“听雨客栈”实为残月楼联络点。',
      },
    ],
    timeline: [
      {
        id: makeId('evt'),
        era: '天元十二年秋',
        title: '藏经阁古籍失窃',
        chapterRef: '背景设定',
        description: '青云宗藏经阁丢失记载“青冥秘境”的残卷，内鬼线索中断。',
      },
      {
        id: makeId('evt'),
        era: '天元十三年秋',
        title: '林渊领差下山',
        chapterRef: '第一章 - 第二章',
        description: '玉佩异动引来残月楼尾随，主线正式展开。',
      },
    ],
  }

  const threads: PlotThread[] = [
    {
      id: makeId('thd'),
      title: '青冥玉佩裂纹渗出寒气',
      detail: '每逢子时爆发极寒之气，第三章反杀时首次在实战中派上用场，后续揭晓其为古修残魂苏醒前兆。',
      plantedAt: '第一章',
      targetAt: '第三章',
      resolvedAt: '',
      status: 'advancing',
      relatedCharacters: ['林渊'],
    },
    {
      id: makeId('thd'),
      title: '苏清为何认得玉佩裂纹变化',
      detail: '她早在半年前就见过类似玉佩的拓片，与她师父失踪案有关。',
      plantedAt: '第一章',
      targetAt: '第二卷中段',
      resolvedAt: '',
      status: 'open',
      relatedCharacters: ['苏清', '林渊'],
    },
    {
      id: makeId('thd'),
      title: '青云宗执事堂内鬼身份',
      detail: '是谁在林渊领下山腰牌的当天就把行踪泄露给残月楼？',
      plantedAt: '第二章',
      targetAt: '第一卷末',
      resolvedAt: '',
      status: 'open',
      relatedCharacters: ['林渊', '玄衣男子'],
    },
  ]

  const dir = bookDirOf(id)
  await readLibrary()
  await mkdir(resolveDataDir(), { recursive: true })
  await mkdir(dir)
  await mkdir(join(dir, 'chapters'))
  await writeJsonAtomic(join(dir, 'book.json'), book)
  bible.characters[0].history = {
    [ch1]: {
      location: '青云宗后山',
      levelOrStatus: '炼气七层，左臂旧伤',
      inventory: '青冥玉佩、铁剑',
      relationships: '与苏清互有保留',
      lastUpdatedChapter: ch1,
    },
    [ch2]: { ...bible.characters[0].state, lastUpdatedChapter: ch2 },
  }
  for (const t of threads) tagThread(book, t)
  await writeJsonAtomic(join(dir, 'bible.json'), bible)
  await writeJsonAtomic(join(dir, 'threads.json'), threads)
  await writeFile(chapterFileOf(id, ch1), body1, 'utf8')
  await writeFile(chapterFileOf(id, ch2), body2, 'utf8')
  await writeFile(chapterFileOf(id, ch3), '', 'utf8')

  const library = await syncBookToLibrary(book, 0, true)
  return { book, library }
}

export async function readBookBundle(bookId: string): Promise<{
  book: BookData
  bible: StoryBible
  threads: PlotThread[]
}> {
  const dir = bookDirOf(bookId)
  await noLink(dir)
  await noLink(join(dir, 'chapters'))
  const book = await readJsonFile<BookData>(join(dir, 'book.json'))
  const validRows = (items: { id: string }[]) =>
    Array.isArray(items) &&
    new Set(items.map((row) => assertSafeId(row?.id, 'id').toLowerCase())).size === items.length
  const strings = (...values: unknown[]) => values.every((v) => typeof v === 'string')
  const list = (v: unknown) => Array.isArray(v) && v.every((item) => typeof item === 'string')
  const state = (v: CharacterCard['state']) =>
    v && strings(v.inventory, v.location, v.levelOrStatus, v.relationships, v.lastUpdatedChapter)
  if (
    book?.id !== bookId ||
    !strings(book.title, book.genre, book.blurb, book.styleGuide) ||
    !validRows(book.volumes) ||
    !book.volumes.length ||
    !validRows(book.chapters) ||
    book.chapters.some(
      (ch) =>
        !book.volumes.some((v) => v.id === ch.volumeId) ||
        ![ch.title, ch.hook, ch.summary, ch.goal, ch.outline].every((v) => typeof v === 'string') ||
        !Number.isFinite(ch.words) ||
        !list(ch.characterIds),
    )
  )
    throw new Error('invalid book.json，已停止写入 ' + dir)
  orderChapters(book)
  const bible = await readJsonFile<StoryBible>(join(dir, 'bible.json'))
  if (
    !validRows(bible?.characters) ||
    !validRows(bible.world) ||
    !validRows(bible.timeline) ||
    bible.characters.some(
      (c) =>
        !state(c.state) ||
        !strings(c.name, c.profile, c.faction, c.voiceStyle) ||
        !list(c.aliases) ||
        (c.history !== undefined &&
          (!c.history ||
            Array.isArray(c.history) ||
            typeof c.history !== 'object' ||
            Object.values(c.history).some((v) => !state(v)))),
    ) ||
    bible.world.some((w) => !strings(w.name, w.summary, w.details) || !list(w.aliases)) ||
    bible.timeline.some((e) => !strings(e.title, e.era, e.description))
  )
    throw new Error('invalid bible.json，已停止写入 ' + dir)
  const threads = await readJsonFile<PlotThread[]>(join(dir, 'threads.json'))
  if (
    !validRows(threads) ||
    threads.some(
      (t) => !strings(t.title, t.targetAt, t.plantedAt, t.resolvedAt, t.detail) || !list(t.relatedCharacters),
    )
  )
    throw new Error('invalid threads.json，已停止写入 ' + dir)
  return { book, bible, threads }
}

export async function writeBookData(book: BookData): Promise<BookData> {
  orderChapters(book)
  book.updatedAt = nowIso()
  const path = join(bookDirOf(book.id), 'book.json')
  await assertUnchanged(path)
  const original = await readText(path)
  await writeJsonAtomic(path, book)
  try {
    await syncBookToLibrary(book)
  } catch (error) {
    await atomic(path, original)
    throw error
  }
  return book
}

export async function deleteBook(bookId: string): Promise<LibraryIndex> {
  const safe = assertSafeId(bookId, 'bookId')
  const lib = await readLibrary()
  if (!lib.books.some((b) => b.id === safe)) throw new Error('invalid 未登记作品')
  await readBookBundle(safe)
  const trash = join(resolveDataDir(), '.trash')
  await noLink(trash)
  await mkdir(trash, { recursive: true })
  const dest = join(trash, safe)
  await rename(bookDirOf(safe), dest)
  lib.books = lib.books.filter((b) => b.id !== safe)
  if (lib.activeBookId === safe) lib.activeBookId = lib.books[0]?.id
  try {
    await writeLibrary(lib)
  } catch (error) {
    await rename(dest, bookDirOf(safe))
    throw error
  }
  return lib
}

/* ------------------------------------------------------------ chapters */

export async function readChapterContent(bookId: string, chapterId: string): Promise<string> {
  return readText(chapterFileOf(bookId, chapterId))
}

export function detectEntitiesInText(
  text: string,
  chapter: ChapterMeta,
  bible: StoryBible,
  threads: PlotThread[],
): DetectedEntities {
  const haystack = `${chapter.title}\n${chapter.goal}\n${chapter.outline}\n${chapter.hook}\n${text}`
  const charSet = new Set<string>(chapter.characterIds ?? [])
  const charNames = new Set<string>()

  for (const ch of bible.characters) {
    const names = [ch.name, ...(ch.aliases ?? [])].map((s) => s.trim()).filter((s) => s.length >= 2)
    const matched = charSet.has(ch.id) || names.some((n) => haystack.includes(n))
    if (matched) {
      charSet.add(ch.id)
      charNames.add(ch.name)
    }
  }

  const worldIds: string[] = []
  for (const item of bible.world) {
    const names = [item.name, ...(item.aliases ?? [])].map((s) => s.trim()).filter((s) => s.length >= 2)
    if (names.some((n) => haystack.includes(n))) worldIds.push(item.id)
  }

  const threadIds: string[] = []
  for (const t of threads) {
    if (t.status === 'resolved' || t.status === 'dropped') continue
    const hitByChar = (t.relatedCharacters ?? []).some((name) => charNames.has(name))
    const hitByTitle = t.title.trim().length >= 2 && haystack.includes(t.title.trim())
    const hitByTarget = t.targetAt.trim() !== '' && chapter.title.includes(t.targetAt.trim())
    if (hitByChar || hitByTitle || hitByTarget) threadIds.push(t.id)
  }

  return {
    characterIds: [...charSet],
    worldIds,
    threadIds,
  }
}

export async function saveChapterContent(
  bookId: string,
  chapterId: string,
  content: string,
  expected: string,
  metaPatch?: Partial<
    Pick<ChapterMeta, 'title' | 'status' | 'goal' | 'outline' | 'hook' | 'summary' | 'characterIds'>
  >,
) {
  const { book, bible, threads } = await readBookBundle(bookId)
  const chapter = book.chapters.find((c) => c.id === chapterId)
  if (!chapter) throw new Error(`chapter not found: ${chapterId}`)

  const path = chapterFileOf(bookId, chapterId)
  const original = await readChapterContent(bookId, chapterId)
  if (revision(chapter, original) !== expected) throw new Error('CONFLICT 本章已在其他位置修改，请对比版本')
  const previousUpdate = book.updatedAt
  const before = { ...chapter }
  const prevWords = countWords(original)
  const nextWords = countWords(content)
  const delta = nextWords - prevWords

  if (metaPatch) {
    if (typeof metaPatch.title === 'string' && metaPatch.title.trim() !== '')
      chapter.title = metaPatch.title.trim()
    if (metaPatch.status) chapter.status = metaPatch.status
    if (typeof metaPatch.goal === 'string') chapter.goal = metaPatch.goal
    if (typeof metaPatch.outline === 'string') chapter.outline = metaPatch.outline
    if (typeof metaPatch.hook === 'string') chapter.hook = metaPatch.hook
    if (typeof metaPatch.summary === 'string') chapter.summary = metaPatch.summary
    if (Array.isArray(metaPatch.characterIds)) chapter.characterIds = metaPatch.characterIds
  }
  chapter.words = nextWords
  chapter.updatedAt = nowIso()
  book.updatedAt = chapter.updatedAt

  const scoped = atChapter(book, chapterId, bible, threads)
  const detected = detectEntitiesInText(content, chapter, scoped.bible, scoped.threads)
  const index = join(bookDirOf(bookId), 'book.json')
  await readLibrary()
  await archiveChapter(bookId, before, original)
  await assertUnchanged(index)
  await atomic(path, content)
  let lib: LibraryIndex
  try {
    await writeJsonAtomic(index, book)
    try {
      lib = await syncBookToLibrary(book, delta)
    } catch (error) {
      // Preserve external edits if another process updated the index in the meantime.
      Object.assign(chapter, before)
      book.updatedAt = previousUpdate
      await writeJsonAtomic(index, book)
      throw error
    }
  } catch (error) {
    await atomic(path, original)
    throw error
  }
  return {
    chapter,
    revision: revision(chapter, content),
    library: lib,
    detected,
    dailyWordsToday: lib.dailyWords[shanghaiDate()] ?? 0,
  }
}

export async function writeBible(bookId: string, bible: StoryBible): Promise<StoryBible> {
  await writeJsonAtomic(join(bookDirOf(bookId), 'bible.json'), bible)
  return bible
}

export async function writeThreads(bookId: string, threads: PlotThread[]): Promise<PlotThread[]> {
  await writeJsonAtomic(join(bookDirOf(bookId), 'threads.json'), threads)
  return threads
}

/* ------------------------------------------------------------ context pack */

export async function buildContextPack(opts: ContextPackOptions): Promise<ContextPackResult> {
  const bundle = await readBookBundle(opts.bookId)
  const { book } = bundle
  const { bible, threads, nearby } = atChapter(book, opts.chapterId, bundle.bible, bundle.threads)
  const idx = book.chapters.findIndex((c) => c.id === opts.chapterId)
  if (idx < 0) throw new Error(`chapter not found: ${opts.chapterId}`)

  const chapter = book.chapters[idx]
  const content = await readChapterContent(opts.bookId, opts.chapterId)
  const detected = detectEntitiesInText(content, chapter, bible, threads)

  const sections: string[] = []
  const stamp = revision(chapter, content)
  sections.push(
    '<!-- book=' + book.id + ' chapter=' + chapter.id + ' revision=' + stamp + ' source=' + hash(content) + ' -->',
  )
  sections.push(`# 创作上下文包：${book.title} — ${chapter.title}`)
  if (book.blurb.trim() !== '') {
    sections.push(`## 作品简介\n${book.blurb.trim()}`)
  }

  if (opts.includeStyleGuide && book.styleGuide.trim() !== '') {
    sections.push(`## 文风与去 AI 味约束\n${book.styleGuide.trim()}`)
  }

  if (opts.prevSummariesCount > 0 && idx > 0) {
    const start = Math.max(0, idx - opts.prevSummariesCount)
    const recapLines: string[] = []
    for (let i = start; i < idx; i += 1) {
      const prev = book.chapters[i]
      const text = prev.summary.trim() || prev.outline.trim() || '（暂无摘要）'
      recapLines.push(`- **${prev.title}**：${text}`)
    }
    sections.push(`## 前情提要（前 ${recapLines.length} 章）\n${recapLines.join('\n')}`)
  }

  if (opts.includePrevTailChars > 0 && idx > 0) {
    const prev = book.chapters[idx - 1]
    const prevBody = (await readChapterContent(opts.bookId, prev.id)).trim()
    if (prevBody !== '') {
      const tail =
        prevBody.length > opts.includePrevTailChars ? `…\n${prevBody.slice(-opts.includePrevTailChars)}` : prevBody
      sections.push(`## 上一章结尾衔接（${prev.title}）\n${tail}`)
    }
  }

  if (opts.includeOutline) {
    const parts: string[] = []
    if (chapter.goal.trim() !== '') parts.push(`- **本章核心目标 / 爽点**：${chapter.goal.trim()}`)
    if (chapter.outline.trim() !== '') parts.push(`- **细纲 / 场景推进**：\n${chapter.outline.trim()}`)
    if (chapter.hook.trim() !== '') parts.push(`- **章末钩子 / 悬念**：${chapter.hook.trim()}`)
    if (parts.length > 0) {
      sections.push(`## 本章蓝图（${chapter.title}）\n${parts.join('\n')}`)
    }
  }

  const includedCharacters: string[] = []
  if (opts.includeCharacters) {
    const picked = bible.characters.filter((c) => detected.characterIds.includes(c.id))
    const list = picked.length > 0 ? picked : bible.characters.filter((c) => c.role === 'protagonist').slice(0, 4)
    if (list.length > 0) {
      const blocks = list.map((c) => {
        includedCharacters.push(c.name)
        const aliases = c.aliases.length > 0 ? `（别名：${c.aliases.join('、')}）` : ''
        const stateLines = [
          c.state.location && `位置：${c.state.location}`,
          c.state.levelOrStatus && `状态/境界：${c.state.levelOrStatus}`,
          c.state.inventory && `关键物品：${c.state.inventory}`,
          c.state.relationships && `关系变动：${c.state.relationships}`,
        ].filter(Boolean)
        return [
          `### ${c.name}${aliases} [${c.role}${c.faction ? ` · ${c.faction}` : ''}]`,
          c.profile ? `- **档案**：${c.profile}` : '',
          c.voiceStyle ? `- **口吻/说话风格**：${c.voiceStyle}` : '',
          stateLines.length > 0 ? `- **当前状态账本**：${stateLines.join(' | ')}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      })
      sections.push(`## 出场人物与当前状态账本\n${blocks.join('\n\n')}`)
    }
  }

  const includedWorld: string[] = []
  if (opts.includeWorld) {
    const picked = bible.world.filter((w) => detected.worldIds.includes(w.id))
    if (picked.length > 0) {
      const lines = picked.map((w) => {
        includedWorld.push(w.name)
        return `- **${w.name}** [${w.category}]：${w.summary}${w.details ? `（${w.details}）` : ''}`
      })
      sections.push(`## 关联世界观与设定\n${lines.join('\n')}`)
    }
  }

  const includedThreads: string[] = []
  if (opts.includeOpenThreads) {
    const open = threads.filter((t) => t.status === 'open' || t.status === 'advancing')
    const prioritized = [
      ...nearby,
      ...open.filter((t) => !nearby.includes(t) && detected.threadIds.includes(t.id)),
      ...open.filter((t) => !nearby.includes(t) && !detected.threadIds.includes(t.id)),
    ].slice(0, 8)
    if (prioritized.length > 0) {
      const lines = prioritized.map((t) => {
        includedThreads.push(t.title)
        const tag = t.targetAt ? ` -> 预计回收：${t.targetAt}` : ''
        return `- **${t.title}**（埋于 ${t.plantedAt || '未标'}${tag}）：${t.detail}`
      })
      sections.push(`## 待推进 / 未回收伏笔\n${lines.join('\n')}`)
    }
  }

  const cap = Math.floor((opts.tokenBudget ?? 8000) * 1.5)
  const omissions: string[] = []
  const priorities = ['本章蓝图', '文风', '出场人物', '上一章', '前情', '待推进', '关联世界', '作品简介']
  const priority = (s: string) => priorities.findIndex((p) => s.startsWith('## ' + p))
  let markdown = sections.shift() + '\n'
  const selected = new Set<string>()
  for (const part of [...sections].sort((a, b) => priority(a) - priority(b))) {
    const cost = part.length + 7
    if (markdown.length + cost <= cap) {
      markdown += part + '\n\n---\n\n'
      selected.add(part)
    } else omissions.push(part.split('\n')[0].slice(0, 50))
  }
  if (![...selected].some((p) => p.startsWith('## 出场人物'))) includedCharacters.length = 0
  if (![...selected].some((p) => p.startsWith('## 关联世界'))) includedWorld.length = 0
  if (![...selected].some((p) => p.startsWith('## 待推进'))) includedThreads.length = 0
  const chars = markdown.length
  // Rough estimate for mixed CJK/English prose (~1.5 chars per token).
  const estimatedTokens = Math.ceil(chars / 1.5)

  let writtenPath: string | undefined
  if (opts.writeToFile) {
    writtenPath = join(bookDirOf(opts.bookId), '_ai_context.md')
    await atomic(writtenPath, markdown)
  }

  return {
    markdown,
    chars,
    estimatedTokens,
    omissions,
    writtenPath,
    includedCharacters,
    includedWorld,
    includedThreads,
  }
}

/* ------------------------------------------------------------ import / export */

const CHAPTER_HEADING_RE = /^(?:第[零一二三四五六七八九十百千万0-9]+[章回节卷][^\n]*|Chapter\s+\d+[^\n]*)$/im

export async function importTxtIntoBook(
  bookId: string,
  rawText: string,
  volumeId?: string,
): Promise<{ importedCount: number; book: BookData }> {
  const { book } = await readBookBundle(bookId)
  await readLibrary()
  const targetVolId =
    volumeId && book.volumes.some((v) => v.id === volumeId) ? volumeId : (book.volumes[0]?.id ?? makeId('vol'))
  if (!book.volumes.some((v) => v.id === targetVolId)) {
    book.volumes.push({ id: targetVolId, title: '第一卷', summary: '' })
  }

  const lines = rawText.replace(/\r\n/g, '\n').split('\n')
  const sections: Array<{ title: string; body: string[] }> = []
  let current: { title: string; body: string[] } | null = null

  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.length <= 60 && CHAPTER_HEADING_RE.test(trimmed)) {
      if (current) sections.push(current)
      current = { title: trimmed, body: [] }
    } else {
      if (!current) {
        if (trimmed === '') continue
        current = { title: '导入章节', body: [] }
      }
      current.body.push(line)
    }
  }
  if (current) sections.push(current)
  if (sections.length === 0) throw new Error('no readable text to import')

  const now = nowIso()
  await mkdir(join(bookDirOf(bookId), 'chapters'), { recursive: true })

  for (const sec of sections) {
    const chId = makeId('ch')
    const body = sec.body.join('\n').trim()
    const words = countWords(body)
    await writeFile(chapterFileOf(bookId, chId), body, { flag: 'wx' })
    book.chapters.push({
      id: chId,
      volumeId: targetVolId,
      title: sec.title,
      status: 'draft',
      words,
      goal: '',
      outline: '',
      hook: '',
      summary: '',
      characterIds: [],
      updatedAt: now,
    })
  }

  await writeBookData(book)
  return { importedCount: sections.length, book }
}

export async function exportBook(
  bookId: string,
  format: 'md' | 'txt',
): Promise<{ filename: string; content: string }> {
  const { book } = await readBookBundle(bookId)
  const volMap = new Map<string, VolumeMeta>(book.volumes.map((v) => [v.id, v]))
  const chunks: string[] = []

  if (format === 'md') {
    chunks.push(`# ${book.title}\n`)
    if (book.blurb.trim() !== '') chunks.push(`> ${book.blurb.trim()}\n`)
  } else {
    chunks.push(`${book.title}\n`)
    if (book.blurb.trim() !== '') chunks.push(`${book.blurb.trim()}\n`)
  }

  let lastVolId = ''
  for (const ch of book.chapters) {
    if (ch.volumeId !== lastVolId) {
      lastVolId = ch.volumeId
      const vol = volMap.get(ch.volumeId)
      if (vol) {
        chunks.push(format === 'md' ? `\n## ${vol.title}\n` : `\n=== ${vol.title} ===\n`)
      }
    }
    const body = (await readChapterContent(bookId, ch.id)).trim()
    if (format === 'md') {
      chunks.push(`\n### ${ch.title}\n\n${body}\n`)
    } else {
      chunks.push(`\n${ch.title}\n\n${body}\n`)
    }
  }

  const safeName = book.title.replace(/[\\/:*?"<>|]/g, '_').trim() || book.id
  return {
    filename: `${safeName}.${format}`,
    content: chunks.join('\n'),
  }
}

/* ------------------------------------------------------------ normalizers */

export function sanitizeStatus<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback
}

export const BOOK_STATUSES: readonly BookStatus[] = ['planning', 'ongoing', 'completed', 'hiatus']
export const CHAPTER_STATUSES: readonly ChapterStatus[] = ['outline', 'draft', 'revising', 'done']
export const THREAD_STATUSES = ['open', 'advancing', 'resolved', 'dropped'] as const
export const WORLD_CATEGORIES = ['faction', 'location', 'item', 'power', 'rule', 'other'] as const

export function normalizeCharacter(raw: Record<string, unknown>, existing?: CharacterCard): CharacterCard {
  const rawState =
    typeof raw.state === 'object' && raw.state !== null ? (raw.state as Record<string, unknown>) : {}
  const aliases = Array.isArray(raw.aliases)
    ? raw.aliases.map((v) => String(v).trim()).filter(Boolean)
    : typeof raw.aliases === 'string'
      ? raw.aliases
          .split(/[,，、\s]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : (existing?.aliases ?? [])
  return {
    ...existing,
    id: existing?.id ?? makeId('char'),
    name: String(raw.name ?? existing?.name ?? '').trim(),
    aliases,
    role: sanitizeStatus(
      raw.role,
      ['protagonist', 'deuteragonist', 'antagonist', 'supporting', 'minor'] as const,
      existing?.role ?? 'supporting',
    ),
    faction: String(raw.faction ?? existing?.faction ?? '').trim(),
    profile: String(raw.profile ?? existing?.profile ?? '').trim(),
    voiceStyle: String(raw.voiceStyle ?? existing?.voiceStyle ?? '').trim(),
    state: {
      location: String(rawState.location ?? existing?.state.location ?? '').trim(),
      levelOrStatus: String(rawState.levelOrStatus ?? existing?.state.levelOrStatus ?? '').trim(),
      inventory: String(rawState.inventory ?? existing?.state.inventory ?? '').trim(),
      relationships: String(rawState.relationships ?? existing?.state.relationships ?? '').trim(),
      lastUpdatedChapter: String(rawState.lastUpdatedChapter ?? existing?.state.lastUpdatedChapter ?? '').trim(),
    },
    firstAppearance: String(raw.firstAppearance ?? existing?.firstAppearance ?? '').trim(),
    notes: String(raw.notes ?? existing?.notes ?? '').trim(),
  }
}

export function normalizeWorld(raw: Record<string, unknown>, existing?: WorldEntry): WorldEntry {
  const aliases = Array.isArray(raw.aliases)
    ? raw.aliases.map((v) => String(v).trim()).filter(Boolean)
    : typeof raw.aliases === 'string'
      ? raw.aliases
          .split(/[,，、\s]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : (existing?.aliases ?? [])
  return {
    ...existing,
    id: existing?.id ?? makeId('world'),
    category: sanitizeStatus(raw.category, WORLD_CATEGORIES, existing?.category ?? 'other'),
    name: String(raw.name ?? existing?.name ?? '').trim(),
    aliases,
    summary: String(raw.summary ?? existing?.summary ?? '').trim(),
    details: String(raw.details ?? existing?.details ?? '').trim(),
  }
}

export function normalizeTimeline(raw: Record<string, unknown>, existing?: TimelineEvent): TimelineEvent {
  return {
    ...existing,
    id: existing?.id ?? makeId('evt'),
    era: String(raw.era ?? existing?.era ?? '').trim(),
    title: String(raw.title ?? existing?.title ?? '').trim(),
    chapterRef: String(raw.chapterRef ?? existing?.chapterRef ?? '').trim(),
    description: String(raw.description ?? existing?.description ?? '').trim(),
  }
}

export function normalizeThread(raw: Record<string, unknown>, existing?: PlotThread): PlotThread {
  const relatedCharacters = Array.isArray(raw.relatedCharacters)
    ? raw.relatedCharacters.map((v) => String(v).trim()).filter(Boolean)
    : typeof raw.relatedCharacters === 'string'
      ? raw.relatedCharacters
          .split(/[,，、\s]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : (existing?.relatedCharacters ?? [])
  return {
    ...existing,
    id: existing?.id ?? makeId('thd'),
    title: String(raw.title ?? existing?.title ?? '').trim(),
    detail: String(raw.detail ?? existing?.detail ?? '').trim(),
    plantedAt: String(raw.plantedAt ?? existing?.plantedAt ?? '').trim(),
    targetAt: String(raw.targetAt ?? existing?.targetAt ?? '').trim(),
    resolvedAt: String(raw.resolvedAt ?? existing?.resolvedAt ?? '').trim(),
    status: sanitizeStatus(raw.status, THREAD_STATUSES, existing?.status ?? 'open'),
    relatedCharacters,
  }
}
