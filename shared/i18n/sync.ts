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
  private closed = false
  private readFirst = true
  private flight: AbortController | null = null
  private interval: ReturnType<typeof setInterval> | undefined
  private storage: Promise<boolean> = Promise.resolve(true)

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

  private publish(): void {
    const { account, pending } = this.cache
    this.snapshot = {
      userId: this.user, language: pending?.language ?? account.language ?? this.device, account,
      status: conflict(this.cache) ? "conflict" : this.failed ? "error" : pending ? "pending" : "idle",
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

  private schedule(): void {
    if (!this.user || !this.active || !this.online || this.closed) return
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
      this.cache = selected ? { account: saved.account, pending: {
        language: selected.language, expectedRevision: saved.pending?.expectedRevision ?? saved.account.revision,
      } } : saved
      this.hydrated = true
      if (selected) this.persist()
      this.publish()
      this.schedule()
    } catch {
      if (session === this.session) { this.failed = true; this.publish() }
    }
  }

  private persist(): void {
    const user = this.user
    if (!user || !this.hydrated) return
    const value = this.cache
    const session = this.session
    this.storage = this.storage.then(async () => {
      try {
        await this.ports.saveAccount(user, value)
        return true
      } catch {
        if (session === this.session && value === this.cache) { this.failed = true; this.publish() }
        return false
      }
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
      this.failed = false
      const session = this.session
      this.storage = this.storage.then(async () => {
        try { await this.ports.saveDevice(language); return true }
        catch {
          if (session === this.session && this.device === language) { this.failed = true; this.publish() }
          return false
        }
      })
      this.publish()
      return
    }
    const { account, pending } = this.cache
    const retryLoad = !this.hydrated && this.failed
    if (!this.hydrated) this.storeEarlySelection(this.user, language)
    this.change({ account, pending: { language, expectedRevision: pending?.expectedRevision ?? account.revision } })
    if (retryLoad) void this.restore(this.user, this.session)
    else this.run()
  }

  private storeEarlySelection(user: string, language: Locale): void {
    const session = this.session
    this.storage = this.storage.then(async () => {
      try {
        const saved = await this.ports.loadAccount(user) ?? empty
        await this.ports.saveAccount(user, {
          account: saved.account, pending: { language, expectedRevision: saved.pending?.expectedRevision ?? saved.account.revision },
        })
        return true
      } catch {
        if (session === this.session) { this.failed = true; this.publish() }
        return false
      }
    })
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

  refresh(): void {
    if (this.closed || !this.active || this.flight) return
    if (!this.user && this.failed) return this.select(this.device)
    if (!this.online) return
    if (this.user && !this.hydrated && this.failed) {
      this.failed = false
      void this.restore(this.user, this.session)
      return
    }
    if (this.failed) this.persist()
    this.readFirst = true
    this.run()
  }

  private accept(value: LanguageValue, saved?: LanguageEdit): void {
    const { account, pending } = this.cache
    if (value.revision < account.revision) return
    const next = !pending || pending.language === value.language ? null :
      saved && saved.expectedRevision === pending.expectedRevision
        ? { ...pending, expectedRevision: value.revision } : pending
    if (account.revision === value.revision && account.language === value.language && next === pending) {
      if (this.failed) { this.failed = false; this.publish() }
      return
    }
    this.change({ account: value, pending: next })
  }

  private run(): void {
    if (this.closed || !this.user || !this.hydrated || !this.active || !this.online || this.flight) return
    const controller = new AbortController()
    this.flight = controller
    void this.exchange(this.user, controller)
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
      while (this.cache.pending && !conflict(this.cache)) {
        const pending = this.cache.pending
        if (!await this.storage || signal.aborted) return
        if (pending !== this.cache.pending) continue
        const result = await this.ports.write(user, pending, signal)
        if (signal.aborted) return
        this.accept(result.value, result.kind === "saved" ? pending : undefined)
        if (result.value.revision <= pending.expectedRevision) return
      }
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
