import controls from './controls.css'
import studio from './studio.css'
import library from './library.css'
import release from './release.css'
// Only the plugin root owns theme variables. DSH chrome keeps its own appearance.
const STYLE_ID = 'dsh-novel-panel-styles-04'

const CSS = `
.dnp-root {
  --dnp-radius: 10px;
  --dnp-radius-sm: 7px;

  height: 100%;
  display: flex;
  flex-direction: column;
  color: var(--dnp-ink);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  overflow: hidden;
  -webkit-font-smoothing: antialiased;
}

.dnp-root *, .dnp-root *::before, .dnp-root *::after {
  box-sizing: border-box;
}

.dnp-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
.dnp-scroll::-webkit-scrollbar-track { background: transparent; }
.dnp-scroll::-webkit-scrollbar-thumb { background: var(--dnp-border-strong); border-radius: 99px; }
.dnp-scroll::-webkit-scrollbar-thumb:hover { background: var(--dnp-muted); }

.dnp-dropdown-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  min-width: 248px;
  max-height: 320px;
  overflow: auto;
  padding: 6px;
  border-radius: 11px;
  border: 1px solid var(--dnp-border-strong);
  background: var(--base);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.14);
  z-index: 80;
}

.dnp-dropdown-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--dnp-ink);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s ease;
}
.dnp-dropdown-item:hover { background: var(--dnp-hover); }
.dnp-dropdown-item.active {
  background: var(--dnp-accent-soft);
  color: var(--dnp-accent);
  font-weight: 600;
}

.dnp-seg {
  display: inline-flex;
  padding: 3px;
  border-radius: 9px;
  background: var(--dnp-subtle);
  border: 1px solid var(--dnp-border);
  gap: 2px;
}

.dnp-seg-btn {
  padding: 5px 13px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--dnp-dim);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;
  white-space: nowrap;
}
.dnp-seg-btn:hover:not(:disabled) { color: var(--dnp-ink); }
.dnp-seg-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.dnp-seg-btn.active {
  background: var(--dnp-accent);
  color: #ffffff;
  box-shadow: 0 1px 3px var(--dnp-border);
}

/* ---------------- Buttons & Inputs ---------------- */
.dnp-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 6px 12px;
  border-radius: var(--dnp-radius-sm);
  border: 1px solid var(--dnp-border);
  background: var(--dnp-surface);
  color: var(--dnp-ink);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.14s ease;
  white-space: nowrap;
  text-decoration: none;
}
.dnp-btn:hover:not(:disabled) {
  background: var(--dnp-hover);
  border-color: var(--dnp-border-strong);
}
.dnp-btn:disabled { opacity: 0.5; cursor: not-allowed; }

.dnp-btn-primary {
  background: var(--dnp-accent);
  border-color: var(--dnp-accent);
  color: #ffffff;
}
.dnp-btn-primary:hover:not(:disabled) {
  background: var(--button-hover);
  border-color: var(--button-hover);
}

.dnp-btn-ghost {
  background: transparent;
  border-color: transparent;
  color: var(--dnp-dim);
}
.dnp-btn-ghost:hover:not(:disabled) {
  background: var(--dnp-hover);
  color: var(--dnp-ink);
}
.dnp-btn-ghost.active {
  background: var(--dnp-accent-soft);
  color: var(--dnp-accent);
}

.dnp-btn-danger {
  background: transparent;
  border-color: rgba(220, 38, 38, 0.35);
  color: var(--dnp-err);
}
.dnp-btn-danger:hover:not(:disabled) {
  background: rgba(220, 38, 38, 0.1);
}

.dnp-btn-sm {
  padding: 3px 8px;
  font-size: 11.5px;
  border-radius: 6px;
}

.dnp-input, .dnp-textarea, .dnp-select {
  width: 100%;
  padding: 7px 10px;
  border-radius: var(--dnp-radius-sm);
  border: 1px solid var(--dnp-border);
  background: transparent;
  color: var(--dnp-ink);
  font-size: 13px;
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
  font-family: inherit;
}
.dnp-input:focus, .dnp-textarea:focus, .dnp-select:focus {
  border-color: var(--dnp-accent);
  box-shadow: 0 0 0 3px var(--dnp-accent-soft);
}
.dnp-textarea { line-height: 1.65; resize: vertical; }

.dnp-label {
  display: block;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--dnp-dim);
  margin-bottom: 5px;
}

.dnp-card {
  background: var(--dnp-surface);
  border: 1px solid var(--dnp-border);
  border-radius: var(--dnp-radius);
  padding: 16px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.dnp-card-hover:hover {
  border-color: var(--dnp-border-strong);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.06);
}

.dnp-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 99px;
  font-size: 11px;
  font-weight: 500;
  background: var(--dnp-subtle);
  color: var(--dnp-dim);
  border: 1px solid var(--dnp-border);
  line-height: 1.4;
}

/* ---------------- Goal Pill ---------------- */
.dnp-progress-track {
  width: 64px;
  height: 6px;
  border-radius: 99px;
  background: var(--dnp-border);
  overflow: hidden;
}
.dnp-progress-fill {
  height: 100%;
  border-radius: 99px;
  transition: width 0.25s ease;
}

/* ---------------- Writing 3-Pane Layout ---------------- */
.dnp-hero {
  max-width: 680px;
  margin: 48px auto;
  padding: 36px 32px;
  border-radius: 16px;
  border: 1px solid var(--dnp-border);
  background: var(--base);
  text-align: center;
}

.dnp-kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}
.dnp-kpi-card {
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px solid var(--dnp-border);
  background: var(--dnp-surface);
}
.dnp-kpi-val {
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
  margin-top: 4px;
}

.dnp-avatar {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 14px;
  color: #ffffff;
  flex-shrink: 0;
}

.dnp-ledger-box {
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--dnp-subtle);
  border: 1px dashed var(--dnp-border-strong);
  font-size: 12px;
  display: grid;
  gap: 4px;
}


.dnp-root[data-paper="warm"] .dnp-paper-bg {background:#f7f0df;color:#423a2a}
.dnp-root[data-paper="night"] .dnp-paper-bg {background:#1c222c;color:#dbdcd6}
.dnp-paper-bg .dnp-prose-textarea {color:inherit}
.dnp-veil {position:absolute;inset:0;z-index:55;background:rgba(12,18,34,.46);display:grid;place-items:center;padding:16px}
.dnp-root {position:relative;container-type:inline-size}
.dnp-dialog {display:flex;flex-direction:column;gap:14px;width:min(780px,100%);max-height:88%;padding:22px;border:1px solid var(--dnp-border);border-radius:16px;background:var(--base);color:var(--dnp-ink);box-shadow:0 18px 60px #0002;overflow:auto;min-width:0}
.dnp-veil {grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr)}
.dnp-dialog>* {flex-shrink:0}
.dnp-dialog header,.dnp-actions {display:flex;align-items:center;gap:8px;justify-content:space-between;flex-wrap:wrap}
.dnp-dialog pre,.dnp-reading pre {font:inherit;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere;margin:0}
.dnp-compare {display:grid;grid-template-columns:22px minmax(0,1fr) minmax(0,1fr);gap:8px;align-items:start}
.dnp-compare pre {padding:10px;border-radius:8px;background:rgba(230,95,54,.09)}
.dnp-compare pre:last-child {background:rgba(34,175,124,.11)}
.dnp-reading {white-space:normal;overflow-wrap:anywhere}
.dnp-reading blockquote {margin:12px 0;padding-left:16px;border-left:3px solid var(--dnp-accent);color:var(--dnp-dim)}
.dnp-timeline {border-left:1px solid var(--dnp-border-strong);display:grid;gap:16px;padding:6px 0 6px 26px;margin-left:12px}
.dnp-timeline>div {position:relative}
.dnp-timeline>div::before {content:'';position:absolute;top:20px;left:-35px;width:11px;height:11px;border-radius:50%;background:var(--dnp-accent);box-shadow:0 0 0 5px var(--dnp-accent-soft)}
.dnp-toast {
  position: fixed;
  right: 22px;
  bottom: 22px;
  z-index: 60;
  padding: 9px 15px;
  border-radius: 9px;
  background: #18181b;
  color: #ffffff;
  font-size: 12.5px;
  font-weight: 500;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.24);
  border: 1px solid rgba(255, 255, 255, 0.12);
}
`

export function ensureStyles(): void {
  if (typeof document === 'undefined') return
  const el = document.getElementById(STYLE_ID) ?? document.createElement('style')
  el.id = STYLE_ID
  const css = CSS + studio + library + release + controls
  if (el.textContent !== css) el.textContent = css
  if (!el.parentNode) document.head.appendChild(el)
}
