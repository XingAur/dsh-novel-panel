/**
 * Shared wire & storage types for dsh-novel-panel.
 */

export type BookStatus = 'planning' | 'ongoing' | 'completed' | 'hiatus'
export type ChapterStatus = 'outline' | 'draft' | 'revising' | 'done'
export type ThreadStatus = 'open' | 'advancing' | 'resolved' | 'dropped'
export type WorldCategory = 'faction' | 'location' | 'item' | 'power' | 'rule' | 'other'

export interface LibraryBookSummary {
  cover?: string
  id: string
  title: string
  genre: string
  status: BookStatus
  blurb: string
  targetWords: number
  totalWords: number
  chapterCount: number
  updatedAt: string
  createdAt: string
}

export interface LibraryIndex {
  version: number
  activeBookId?: string
  dailyGoal: number
  /** Map of YYYY-MM-DD (Asia/Shanghai) -> net words written that day. */
  dailyWords: Record<string, number>
  books: LibraryBookSummary[]
}

export interface VolumeMeta {
  id: string
  title: string
  summary: string
}

export interface ChapterMeta {
  id: string
  volumeId: string
  title: string
  status: ChapterStatus
  words: number
  /** Core objective / selling point (爽点 / 冲突目标). */
  goal: string
  /** Scene-by-scene outline / beats. */
  outline: string
  /** End-of-chapter hook / cliffhanger (章末钩子). */
  hook: string
  /** 100-300 char recap after writing, used for AI previous-chapter context. */
  summary: string
  /** Manually pinned character IDs in addition to auto-detected ones. */
  characterIds: string[]
  updatedAt: string
}

export interface BookData {
  cover?: string
  id: string
  title: string
  genre: string
  status: BookStatus
  blurb: string
  targetWords: number
  /** Style rules & anti-AI-cliche constraints injected into AI context packs. */
  styleGuide: string
  volumes: VolumeMeta[]
  chapters: ChapterMeta[]
  createdAt: string
  updatedAt: string
}

/**
 * Character card: separates static profile from dynamic state ledger
 * so long-form writing prevents continuity errors ("吃书").
 */
export interface CharacterCard {
  id: string
  name: string
  aliases: string[]
  role: 'protagonist' | 'deuteragonist' | 'antagonist' | 'supporting' | 'minor'
  faction: string
  /** Static profile: personality, backstory, speech style. */
  profile: string
  voiceStyle: string
  /** Dynamic state ledger: updated as chapters progress. */
  state: {
    location: string
    levelOrStatus: string
    inventory: string
    relationships: string
    lastUpdatedChapter: string
  }
  history?: Record<string, CharacterCard['state']>
  firstAppearance: string
  notes: string
}

export interface WorldEntry {
  id: string
  category: WorldCategory
  name: string
  aliases: string[]
  summary: string
  details: string
}

export interface TimelineEvent {
  id: string
  era: string
  title: string
  chapterRef: string
  description: string
}

export interface StoryBible {
  characters: CharacterCard[]
  world: WorldEntry[]
  timeline: TimelineEvent[]
}

export interface PlotThread {
  id: string
  title: string
  detail: string
  plantedChapterId?: string
  targetChapterId?: string
  resolvedChapterId?: string
  plantedAt: string
  targetAt: string
  resolvedAt: string
  status: ThreadStatus
  relatedCharacters: string[]
}

export interface DetectedEntities {
  characterIds: string[]
  worldIds: string[]
  threadIds: string[]
}

export interface ChapterPayload {
  revision: string
  chapter: ChapterMeta
  content: string
  detected: DetectedEntities
}

export interface ContextPackOptions {
  bookId: string
  chapterId: string
  includeStyleGuide: boolean
  prevSummariesCount: number
  includePrevTailChars: number
  includeOutline: boolean
  includeCharacters: boolean
  includeWorld: boolean
  includeOpenThreads: boolean
  /** Optional: also write to `<bookDir>/_ai_context.md` for direct Agent reading. */
  tokenBudget?: number
  writeToFile?: boolean
}

export interface ContextPackResult {
  markdown: string
  chars: number
  estimatedTokens: number
  omissions: string[]
  writtenPath?: string
  includedCharacters: string[]
  includedWorld: string[]
  includedThreads: string[]
}
