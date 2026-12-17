import { useEffect, useRef, type ReactNode } from 'react'
import { Trash2, X } from 'lucide-react'

export function StudioDialog({
  title,
  close,
  children,
  icon,
  busy,
  wide,
}: {
  title: string
  close: () => void
  children: ReactNode
  icon: ReactNode
  busy?: boolean
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current
    el?.showModal()
    el?.querySelector<HTMLInputElement>('[data-select]')?.select()
    return () => el?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      role="dialog"
      className={'ns-writer ns-studio-dialog' + (wide ? ' wide' : '')}
      aria-label={title}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <header className="ns-line">
        {icon}
        <b>{title}</b>
        <span className="ns-spacer" />
        <button type="button" className="ns-icon" disabled={busy} aria-label={'关闭' + title} onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  )
}

export function RecycleDialog({
  title,
  book,
  close,
  confirm,
}: {
  title: string
  book?: boolean
  close: () => void
  confirm: () => void
}) {
  return (
    <StudioDialog title={book ? '删除作品' : '删除章节'} close={close} icon={<Trash2 size={18} />}>
      <div className="ns-write-body">
        <strong>将{book ? '《' + title + '》' : '「' + title + '」'}移到回收站？</strong>
        <p>{book ? '作品、全部章节和设定将一起移入回收站。' : ''}之后可以从工作台右上角的回收站恢复。</p>
      </div>
      <footer className="dnp-actions">
        <button className="dnp-btn" autoFocus onClick={close}>
          取消
        </button>
        <button
          className="dnp-btn ns-danger"
          onClick={() => {
            close()
            confirm()
          }}
        >
          移到回收站
        </button>
      </footer>
    </StudioDialog>
  )
}
