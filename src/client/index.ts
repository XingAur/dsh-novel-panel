/**
 * Client half: one main panel page plus its left-sidebar entry.
 *
 * Uses `ctx.connection.rpc` as the transport-independent bridge to the Host
 * plugin (works identically in Electron Desktop IPC and Web deployments).
 */
import { bindLanguage } from './labels.ts'
import { setRpcClient, type RpcCaller } from './api.ts'
import { NovelIcon } from './Icon.tsx'
import { NovelPanelPage } from './NovelPanel.tsx'

const PANEL_ID = 'novel'
const NS = 'novel.panel'

const zh = {
  panel: '小说工作台',
  write: '写作',
  bible: '设定集',
  threads: '伏笔板',
  library: '书架',
}
const en = {
  panel: 'Novel Studio',
  write: 'Write',
  bible: 'Story Bible',
  threads: 'Threads',
  library: 'Library',
}

interface ClientContext {
  connection: { rpc?: RpcCaller }
  effect(fn: () => unknown, label: string): unknown
  locale: {
    register(ns: string, labels: { zh: typeof zh; en: typeof en }): unknown
    bind(ns: string): (key: keyof typeof zh) => string
  }
  slots: {
    inject(name: string, factory: () => unknown): unknown
    register(options: Record<string, unknown>, page: typeof NovelPanelPage | typeof NovelIcon): unknown
  }
}

export const inject = ['slots', 'locale', 'connection']

export function apply(ctx: ClientContext): void {
  const conn = ctx.connection
  ctx.effect(() => {
    setRpcClient(conn?.rpc)
    return () => setRpcClient(undefined)
  }, 'dsh-novel-panel: rpc binding')

  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-novel-panel: dictionaries')

  const locale = ctx.locale.bind(NS)
  bindLanguage(() => locale('write') === en.write)
  ctx.slots.inject('main', function* () {
    yield ctx.slots.register(
      {
        name: 'main',
        key: PANEL_ID,
        locale: NS,
        inject: () => ({}),
      },
      NovelPanelPage,
    )
  })

  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      {
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 7,
        locale: NS,
        label: () => ctx.locale.bind(NS)('panel'),
      },
      NovelIcon,
    ),
  )
}
