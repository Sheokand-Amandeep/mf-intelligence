import { useEffect, useRef, useState } from 'react'
import { HELP_GLOSSARY, type HelpEntry, type HelpTopicId } from '../data/glossary'

const LONG_PRESS_MS = 850
const MOVE_CANCEL_PX = 8

function isHelpTopic(value: string | undefined): value is HelpTopicId {
  return Boolean(value && value in HELP_GLOSSARY)
}

export function LongPressHelp() {
  const [activeTopic, setActiveTopic] = useState<HelpTopicId | null>(null)
  const timerRef = useRef<number | null>(null)
  const startPosRef = useRef<{ x: number; y: number } | null>(null)
  const suppressClickRef = useRef(false)
  const activeElementRef = useRef<HTMLElement | null>(null)

  const entry: HelpEntry | null = activeTopic ? HELP_GLOSSARY[activeTopic] : null

  useEffect(() => {
    function clearPress() {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
      if (activeElementRef.current) {
        activeElementRef.current.classList.remove('help-pressing')
        activeElementRef.current = null
      }
      startPosRef.current = null
    }

    function handlePointerDown(event: PointerEvent) {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      const target = event.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-help]')
        : null
      if (!target) return

      const topic = target.dataset.help
      if (!isHelpTopic(topic)) return

      clearPress()
      startPosRef.current = { x: event.clientX, y: event.clientY }
      activeElementRef.current = target
      target.classList.add('help-pressing')

      timerRef.current = window.setTimeout(() => {
        suppressClickRef.current = true
        setActiveTopic(topic)
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(15)
        }
        clearPress()
      }, LONG_PRESS_MS)
    }

    function handlePointerMove(event: PointerEvent) {
      if (!startPosRef.current) return
      const dx = event.clientX - startPosRef.current.x
      const dy = event.clientY - startPosRef.current.y
      if (Math.hypot(dx, dy) > MOVE_CANCEL_PX) {
        clearPress()
      }
    }

    function handleClickCapture(event: MouseEvent) {
      if (!suppressClickRef.current) return
      suppressClickRef.current = false
      event.preventDefault()
      event.stopPropagation()
    }

    function handleContextMenu(event: MouseEvent) {
      const target = event.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-help]')
        : null
      if (target && (activeElementRef.current === target || suppressClickRef.current)) {
        event.preventDefault()
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('pointermove', handlePointerMove)
    document.addEventListener('pointerup', clearPress)
    document.addEventListener('pointercancel', clearPress)
    document.addEventListener('click', handleClickCapture, true)
    document.addEventListener('contextmenu', handleContextMenu)

    return () => {
      clearPress()
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('pointermove', handlePointerMove)
      document.removeEventListener('pointerup', clearPress)
      document.removeEventListener('pointercancel', clearPress)
      document.removeEventListener('click', handleClickCapture, true)
      document.removeEventListener('contextmenu', handleContextMenu)
    }
  }, [])

  useEffect(() => {
    if (!activeTopic) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setActiveTopic(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeTopic])

  if (!entry) return null

  return (
    <div
      className="help-backdrop"
      role="presentation"
      onClick={() => setActiveTopic(null)}
    >
      <div
        className="help-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-dialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <p className="help-eyebrow">UI Helper</p>
        <h3 id="help-dialog-title">{entry.title}</h3>
        <p className="help-definition">{entry.definition}</p>

        {entry.calculation && (
          <div className="help-section">
            <span className="help-section-label">How it is calculated</span>
            <pre className="help-formula">{entry.calculation}</pre>
          </div>
        )}

        {entry.example && (
          <div className="help-section">
            <span className="help-section-label">Example</span>
            <p className="help-text">{entry.example}</p>
          </div>
        )}

        {entry.note && (
          <div className="help-note">{entry.note}</div>
        )}

        <div className="help-actions">
          <button
            type="button"
            className="primary help-ok"
            autoFocus
            onClick={() => setActiveTopic(null)}
          >
            OK
          </button>
        </div>
      </div>
    </div>
  )
}
