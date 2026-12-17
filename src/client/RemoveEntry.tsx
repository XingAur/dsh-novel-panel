import { useRef } from 'react'
import { Trash2 } from 'lucide-react'

export function RemoveEntry({ name, busy, remove }: { name: string; busy: boolean; remove: () => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  return (
    <>
      <button
        className="ns-icon ns-remove"
        title={'删除' + name}
        aria-label={'删除' + name}
        disabled={busy}
        onClick={() => dialog.current?.showModal()}
      >
        <Trash2 />
      </button>
      <dialog className="ns-confirm" ref={dialog} aria-label="确认删除" onKeyDown={(e) => e.stopPropagation()}>
        <h3>删除「{name}」？</h3>
        <p>这条记录将被永久删除，无法从回收站恢复。</p>
        <div className="ns-line">
          <button type="button" className="dnp-btn" onClick={() => dialog.current?.close()}>
            取消
          </button>
          <button
            type="button"
            className="dnp-btn dnp-btn-danger"
            disabled={busy}
            onClick={() => {
              dialog.current?.close()
              void remove()
            }}
          >
            确认删除
          </button>
        </div>
      </dialog>
    </>
  )
}
