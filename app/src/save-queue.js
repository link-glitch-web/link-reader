// Serialize disk writes and retain the latest unsaved snapshot until it succeeds.
export function createSaveQueue(persist, report) {
  let pending = Promise.resolve()
  let failed = null
  function save(book) {
    const snapshot = { ...book, progress: { ...book.progress } }
    pending = pending.then(async () => {
      try {
        await persist(snapshot)
        failed = null
        report(null)
      } catch (error) {
        failed = snapshot
        report(error)
      }
    })
    return pending
  }
  async function flush() {
    if (failed) {
      await pending
      if (failed) save(failed)
    }
    let current
    do {
      current = pending
      await current
    } while (current !== pending)
    return !failed
  }
  return { save, flush }
}
