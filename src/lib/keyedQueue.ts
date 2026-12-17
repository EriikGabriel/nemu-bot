export function createKeyedQueue() {
  const pending = new Map<string, Promise<unknown>>()

  return async function enqueue<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = pending.get(key) ?? Promise.resolve()
    const next = previous.catch(() => {}).then(work)
    pending.set(key, next)

    try {
      return await next
    } finally {
      if (pending.get(key) === next) pending.delete(key)
    }
  }
}
