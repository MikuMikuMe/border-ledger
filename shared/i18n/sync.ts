import type { Locale } from "./locales"

export type LanguageValue = { readonly language: Locale | null; readonly revision: number }
export type LanguageEdit = { readonly language: Locale; readonly expectedRevision: number }
export type LanguageCache = { readonly account: LanguageValue; readonly pending: LanguageEdit | null }
export type LanguageWrite = { readonly kind: "saved" | "conflict"; readonly value: LanguageValue }
export type LanguageSnapshot = {
  readonly userId: string | null
  readonly language: Locale
  readonly status: "idle" | "pending" | "conflict" | "error"
  readonly account: LanguageValue
}
type MaybePromise<T> = T | Promise<T>
export interface LanguagePorts {
  readonly deviceLanguage: Locale
  saveDevice(language: Locale): MaybePromise<void>
  loadAccount(userId: string): MaybePromise<LanguageCache | null>
  saveAccount(userId: string, value: LanguageCache): MaybePromise<void>
  read(userId: string, signal: AbortSignal): Promise<LanguageValue>
  write(userId: string, edit: LanguageEdit, signal: AbortSignal): Promise<LanguageWrite>
}

const empty: LanguageCache = { account: { language: null, revision: 0 }, pending: null }

function conflict({ account, pending }: LanguageCache): boolean {
  return pending !== null && account.revision > pending.expectedRevision && account.language !== pending.language
}

function withChoice({ account, pending }: LanguageCache, language: Locale): LanguageCache {
  return { account, pending: { language, expectedRevision: pending?.expectedRevision ?? account.revision } }
}

function reconcile(pending: LanguageEdit | null, value: LanguageValue, saved?: LanguageEdit): LanguageEdit | null {
  if (!pending || pending.language === value.language) return null
  if (saved?.expectedRevision !== pending.expectedRevision) return pending
  return { ...pending, expectedRevision: value.revision }
}

/** One instance per client. Requests and cached data are always bound to their account. */
export class LanguageSync {
  private readonly ports: LanguagePorts
  private readonly listeners = new Set<() => void>()
  private device: Locale
  private user: string | null = null
  private cache = empty
  private snapshot: LanguageSnapshot
  private session = 0
  private hydrated = false
  private active = true
  private online = true
  private failed = false
  private saveFailed = false
  private closed = false
  private readFirst = true
  private flight: AbortController | null = null
  private interval: ReturnType<typeof setInterval> | undefined
  private storage: Promise<void> = Promise.resolve()

  constructor(ports: LanguagePorts) {
    this.ports = ports
    this.device = ports.deviceLanguage
    this.snapshot = { userId: null, language: this.device, status: "idle", account: empty.account }
  }
  getSnapshot = (): LanguageSnapshot => this.snapshot
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }

  private get status(): LanguageSnapshot["status"] {
    if (conflict(this.cache)) return "conflict"
    if (this.failed || this.saveFailed) return "error"
    return this.cache.pending ? "pending" : "idle"
  }

  private publish(): void {
    const { account, pending } = this.cache
    this.snapshot = {
      userId: this.user, language: pending?.language ?? account.language ?? this.device, account,
      status: this.status,
    }
    for (const listener of this.listeners) listener()
  }

  private pause(): void {
    this.flight?.abort()
    this.flight = null
    clearInterval(this.interval)
    this.interval = undefined
    this.readFirst = true
  }

  private get activeClient(): boolean {
    return this.active && !this.closed
  }

  private schedule(): void {
    if (!this.user || !this.activeClient || !this.online) return
    this.interval ??= setInterval(() => this.refresh(), 15_000)
    this.refresh()
  }

  setIdentity(userId: string | null): void {
    if (this.closed || this.user === userId) return
    this.pause()
    const session = ++this.session
    this.user = userId
    this.hydrated = false
    this.failed = false
    this.saveFailed = false
    this.cache = empty
    this.publish()
    if (userId) {
      this.schedule()
      void this.restore(userId, session)
    }
  }

  private async restore(userId: string, session: number): Promise<void> {
    try {
      await this.storage
      const saved = await this.ports.loadAccount(userId) ?? empty
      if (session !== this.session) return
      const selected = this.cache.pending
      this.cache = selected ? withChoice(saved, selected.language) : saved
      this.hydrated = true
      if (selected) this.persist()
      this.publish()
      this.schedule()
    } catch {
      if (session === this.session) { this.failed = true; this.publish() }
    }
  }

  private enqueueSave(save: () => MaybePromise<void>): void {
    const { session, cache, device } = this
    this.storage = this.storage.then(async () => {
      let failed = false
      try { await save() }
      catch { failed = true }
      if (session !== this.session || cache !== this.cache || device !== this.device) return
      if (this.saveFailed === failed) return
      this.saveFailed = failed
      this.publish()
    })
  }

  private persist(): void {
    const { user, cache } = this
    if (!user) return
    if (this.hydrated) return this.enqueueSave(() => this.ports.saveAccount(user, cache))
    const selected = cache.pending
    if (!selected) return
    // Preserve an early choice even if the user signs out before restore finishes.
    this.enqueueSave(async () => {
      const saved = await this.ports.loadAccount(user) ?? empty
      await this.ports.saveAccount(user, withChoice(saved, selected.language))
    })
  }

  private change(value: LanguageCache): void {
    this.cache = value
    this.failed = false
    this.persist()
    this.publish()
  }

  select(language: Locale): void {
    if (this.closed) return
    if (!this.user) {
      this.device = language
      this.enqueueSave(() => this.ports.saveDevice(language))
      this.publish()
      return
    }
    const retryLoad = !this.hydrated && this.failed
    this.change(withChoice(this.cache, language))
    if (retryLoad) void this.restore(this.user, this.session)
    else this.run()
  }

  useAccountLanguage(): void {
    if (conflict(this.cache)) this.change({ account: this.cache.account, pending: null })
  }

  keepMyChoice(): void {
    const { account, pending } = this.cache
    if (!pending || !conflict(this.cache)) return
    this.change({ account, pending: { language: pending.language, expectedRevision: account.revision } })
    this.run()
  }

  setActive(active: boolean): void {
    if (active === this.active) return
    this.active = active
    if (active) this.schedule()
    else this.pause()
  }

  setOnline(online: boolean): void {
    if (online === this.online) return
    this.online = online
    if (online) this.schedule()
    else this.pause()
  }

  private retryRestore(user: string): void {
    if (!this.failed) return
    this.failed = false
    void this.restore(user, this.session)
  }

  refresh(): void {
    if (!this.activeClient || this.flight) return
    if (!this.user) {
      if (this.saveFailed) this.select(this.device)
      return
    }
    if (!this.online) return
    if (!this.hydrated) return this.retryRestore(this.user)
    if (this.saveFailed) this.persist()
    this.readFirst = true
    this.run()
  }

  private accept(value: LanguageValue, saved?: LanguageEdit): void {
    const { account, pending } = this.cache
    if (value.revision < account.revision) return
    const next = reconcile(pending, value, saved)
    const unchanged = account.revision === value.revision && account.language === value.language
    if (unchanged && next === pending) {
      if (this.failed) { this.failed = false; this.publish() }
      return
    }
    this.change({ account: value, pending: next })
  }

  private run(): void {
    if (!this.user || !this.hydrated) return
    if (!this.activeClient || !this.online || this.flight) return
    const controller = new AbortController()
    this.flight = controller
    void this.exchange(this.user, controller)
  }

  private async writePending(user: string, pending: LanguageEdit, signal: AbortSignal): Promise<boolean> {
    const result = await this.ports.write(user, pending, signal)
    if (signal.aborted) return false
    this.accept(result.value, result.kind === "saved" ? pending : undefined)
    return result.value.revision > pending.expectedRevision
  }

  private async flush(user: string, signal: AbortSignal): Promise<void> {
    while (this.cache.pending && !conflict(this.cache)) {
      const pending = this.cache.pending
      await this.storage
      if (signal.aborted) return
      if (pending !== this.cache.pending) continue
      if (this.saveFailed) return
      if (!await this.writePending(user, pending, signal)) return
    }
  }

  private async exchange(user: string, controller: AbortController): Promise<void> {
    const { signal } = controller
    try {
      if (this.readFirst) {
        const value = await this.ports.read(user, signal)
        if (signal.aborted) return
        this.readFirst = false
        this.accept(value)
      }
      await this.flush(user, signal)
    } catch {
      if (!signal.aborted) { this.failed = true; this.readFirst = true; this.publish() }
    } finally {
      if (this.flight === controller) this.flight = null
    }
  }

  dispose(): void {
    this.closed = true
    this.session++
    this.pause()
    this.listeners.clear()
  }
}
