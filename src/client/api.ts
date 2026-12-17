/* ---------------------------------------------------------------- tokens */

export const T = {
  ink: 'var(--dnp-ink)',
  dim: 'var(--dnp-dim)',
  line: 'var(--dsw-alias-border-l3, rgba(120, 120, 130, 0.2))',
  card: 'var(--dsw-alias-settings-card-fill, rgba(128, 128, 140, 0.05))',
  accent: 'var(--dnp-accent)',
  ok: 'var(--dnp-ok)',
  warn: 'var(--dnp-warn)',
  err: 'var(--dnp-err)',
} as const

/* ---------------------------------------------------------------- RPC bridge */

export interface RpcCaller {
  call(
    channel: string,
    endpoint: string,
    payload: unknown,
  ): Promise<{ ok: true; value: unknown } | { ok: false; error: { code?: string; message?: string } }>
}

let activeRpc: RpcCaller | undefined

export function setRpcClient(rpc: RpcCaller | undefined): void {
  activeRpc = rpc
}

/**
 * Invoke a Host action through `ctx.connection.rpc` on the shared `/api` channel
 * (`POST /api/novel`), which is dispatched by `connection.fetch.register` in
 * both Electron Desktop (IPC carrier) and Web (`dsh web`).
 */
export async function rpcCall<T>(endpoint: string, payload: unknown = {}): Promise<T> {
  if (!activeRpc) {
    throw new Error('DSH Connection RPC 尚未就绪，请稍候点击同步重试')
  }
  const result = await activeRpc.call('/api', 'novel', { endpoint, payload })
  if (!result.ok) {
    throw new Error(result.error?.message || result.error?.code || `RPC ${endpoint} failed`)
  }
  return result.value as T
}

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/* ---------------------------------------------------------------- helpers */

export function fmtWords(n: number): string {
  if (!Number.isFinite(n)) return '0'
  if (n >= 10_000) return `${(n / 10_000).toFixed(1)}万`
  return n.toLocaleString('zh-CN')
}

export function avatarColor(role: string): string {
  if (role === 'protagonist') return 'var(--button)'
  if (role === 'deuteragonist') return '#6066ab'
  if (role === 'antagonist') return '#ad604c'
  return '#64748b'
}

export const CHAPTER_STATUS_LABELS: Record<string, { label: string; dot: string; color: string }> = {
  outline: { label: '大纲', dot: '○', color: T.dim },
  draft: { label: '草稿', dot: '◐', color: T.warn },
  revising: { label: '精修', dot: '◑', color: T.accent },
  done: { label: '定稿', dot: '●', color: T.ok },
}

export const BOOK_STATUS_LABELS: Record<string, string> = {
  planning: '构思中',
  ongoing: '连载中',
  completed: '已完结',
  hiatus: '暂休',
}

export const ROLE_LABELS: Record<string, string> = {
  protagonist: '主角',
  deuteragonist: '重要配角',
  antagonist: '反派',
  supporting: '配角',
  minor: '龙套',
}

export const WORLD_CATEGORY_LABELS: Record<string, string> = {
  faction: '势力',
  location: '地点',
  item: '道具/法宝',
  power: '力量体系',
  rule: '世界规则',
  other: '其他',
}

export const THREAD_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  open: { label: '未回收', color: T.dim },
  advancing: { label: '推进中', color: T.warn },
  resolved: { label: '已回收', color: T.ok },
  dropped: { label: '已废弃', color: T.dim },
}

export function localWordCount(text: string): number {
  const cleaned = text.replace(/```[\s\S]*?```/g, ' ').replace(/[#>*_`~\[\]()!]/g, ' ')
  const cjk = cleaned.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g)?.length ?? 0
  const latin = cleaned.replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ').match(/[a-zA-Z0-9]+/g)?.length ?? 0
  return cjk + latin
}
