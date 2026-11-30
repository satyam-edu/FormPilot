import type { BrowserWindow } from './approval'

export function waitFor<T>(view: BrowserWindow, root: Node, probe: () => T | undefined, timeout: number): Promise<T | undefined> {
  const existing = probe()
  if (existing !== undefined) return Promise.resolve(existing)
  return new Promise(resolve => {
    function finish(value: T | undefined) {
      observer.disconnect()
      view.clearTimeout(timer)
      resolve(value)
    }
    const observer = new view.MutationObserver(() => {
      const value = probe()
      if (value !== undefined) finish(value)
    })
    observer.observe(root, { childList: true, subtree: true, attributes: true, characterData: true })
    const timer = view.setTimeout(() => finish(probe()), timeout)
  })
}
