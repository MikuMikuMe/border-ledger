import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { LanguageSync, type LanguageCache, type LanguageEdit, type LanguagePorts, type LanguageValue, type LanguageWrite } from "../shared/i18n/sync"
import type { Locale } from "../shared/i18n/locales"

function server() {
  const accounts = new Map<string, LanguageValue>()
  const read = async (id: string) => accounts.get(id) ?? { language: null, revision: 0 }
  const write = async (id: string, edit: LanguageEdit): Promise<LanguageWrite> => {
    const value = await read(id)
    if (value.revision !== edit.expectedRevision) return { kind: "conflict", value }
    const next = { language: edit.language, revision: value.revision + 1 }
    accounts.set(id, next)
    return { kind: "saved", value: next }
  }
  return { accounts, read, write }
}
function client(backend: ReturnType<typeof server>, overrides: Partial<LanguagePorts> = {}) {
  const saved = new Map<string, LanguageCache>()
  let device: Locale = "en"
  const saveAccount = (id: string, value: LanguageCache) => { saved.set(id, value) }
  const sync = new LanguageSync({
    deviceLanguage: device, saveDevice: l => { device = l }, loadAccount: id => saved.get(id) ?? null,
    saveAccount, read: backend.read, write: backend.write, ...overrides,
  })
  return { sync, saved, device: () => device }
}
const settle = () => vi.advanceTimersByTimeAsync(0)
function deferred<T>() {
  let finish: (value: T) => void = () => { throw new TypeError("Deferred request not initialized") }
  const promise = new Promise<T>(resolve => { finish = resolve })
  return { promise, finish }
}
describe("account language synchronization", () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it("sends a new choice after the initial cache read failed", async () => {
    const api = server()
    const loadAccount = vi.fn<LanguagePorts["loadAccount"]>()
      .mockRejectedValueOnce(new Error("temporary storage failure"))
      .mockResolvedValue(null)
    const {sync} = client(api, {loadAccount})
    sync.setIdentity("A")
    await settle()
    expect(sync.getSnapshot().status).toBe("error")
    sync.select("es")
    await vi.advanceTimersByTimeAsync(30_000)
    expect(api.accounts.get("A")).toEqual({language:"es", revision:1})
    expect(sync.getSnapshot().status).toBe("idle")
    sync.dispose()
  })

  it("retries saving the signed-out preference without contacting the account API", async () => {
    const api = server()
    let saved: Locale | undefined
    let available = false
    const {sync} = client(api, { saveDevice(language) {
      if (!available) throw new Error("storage unavailable")
      saved = language
    } })
    sync.select("fr")
    await settle()
    expect(sync.getSnapshot().status).toBe("error")
    available = true
    sync.refresh()
    await settle()
    expect(saved).toBe("fr")
    expect(sync.getSnapshot().status).toBe("idle")
    expect(api.accounts.size).toBe(0)
    sync.dispose()
  })

  it.each(["reconnect", "resume", "poll"] as const)("recovers a failed cache load on %s", async event => {
    const api = server()
    api.accounts.set("A", {language:"fr",revision:4})
    const loadAccount = vi.fn<LanguagePorts["loadAccount"]>()
      .mockRejectedValueOnce(new TypeError("storage temporarily unavailable"))
      .mockResolvedValue(null)
    const {sync} = client(api, {loadAccount})
    sync.setIdentity("A")
    await settle()
    expect(sync.getSnapshot().status).toBe("error")
    if (event === "resume") { sync.setActive(false); sync.setActive(true) }
    if (event === "reconnect") { sync.setOnline(false); sync.setOnline(true) }
    await vi.advanceTimersByTimeAsync(event === "poll" ? 15_000 : 0)
    expect(sync.getSnapshot()).toMatchObject({language:"fr",status:"idle",account:{revision:4}})
    sync.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })
  it("propagates both ways within one poll interval while another account stays unchanged", async () => {
    const api = server()
    api.accounts.set("B", { language: "fr", revision: 3 })
    const a = client(api).sync, b = client(api).sync, other = client(api).sync
    a.setIdentity("A"); b.setIdentity("A"); other.setIdentity("B")
    await settle()
    a.select("ja")
    expect(a.getSnapshot().language).toBe("ja")
    await vi.advanceTimersByTimeAsync(15_000)
    expect(b.getSnapshot().account).toEqual({ language: "ja", revision: 1 })
    b.select("es")
    await vi.advanceTimersByTimeAsync(15_000)
    expect(a.getSnapshot().account).toEqual({ language: "es", revision: 2 })
    expect(other.getSnapshot().account).toEqual({ language: "fr", revision: 3 })
    expect([...api.accounts]).toEqual([["B", { language: "fr", revision: 3 }], ["A", { language: "es", revision: 2 }]])
    a.dispose(); b.dispose(); other.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(["keep", "account"] as const)("resolves an offline divergence only after explicit %s", async resolution => {
    const api = server()
    const {sync, saved} = client(api)
    sync.setIdentity("A"); await settle()
    sync.setOnline(false); sync.select("ja"); sync.select("es")
    await settle()
    expect(saved.get("A")?.pending).toEqual({ language: "es", expectedRevision: 0 })
    api.accounts.set("A", { language: "fr", revision: 1 })
    sync.setOnline(true); await settle()
    expect(sync.getSnapshot()).toMatchObject({ language: "es", status: "conflict" })
    await vi.advanceTimersByTimeAsync(45_000)
    expect(api.accounts.get("A")).toEqual({ language: "fr", revision: 1 })
    if (resolution === "keep") sync.keepMyChoice()
    else sync.useAccountLanguage()
    await settle()
    const value = resolution === "keep" ? {language:"es",revision:2} : {language:"fr",revision:1}
    expect(api.accounts.get("A")).toEqual(value)
    expect(saved.get("A")).toEqual({ account: value, pending: null })
    expect(sync.getSnapshot()).toMatchObject({ language: value.language, status: "idle" })
    sync.dispose()
  })

  it("clears a pending edit after a committed response was lost without repeating the write", async () => {
    const api = server()
    const write = vi.fn(async (id: string, edit: LanguageEdit) => {
      await api.write(id, edit)
      throw new TypeError("connection closed")
    })
    const {sync, saved} = client(api, { write })
    sync.setIdentity("A"); await settle()
    sync.select("ja"); await settle()
    expect(sync.getSnapshot().status).toBe("error")
    sync.refresh(); await settle()
    expect(saved.get("A")).toEqual({ account: {language:"ja",revision:1}, pending: null })
    expect(write).toHaveBeenCalledTimes(1)
    sync.dispose()
  })

  it("coalesces an edit made during a save and persists the new base revision before sending it", async () => {
    const api = server(), ack = deferred<LanguageWrite>()
    const sent: LanguageEdit[] = []
    const {sync, saved} = client(api, {write: async (id, edit) => {
      expect(saved.get(id)?.pending).toEqual(edit)
      sent.push(edit)
      return sent.length === 1 ? ack.promise : api.write(id, edit)
    }})
    sync.setIdentity("A"); await settle()
    sync.select("ja"); await settle()
    sync.select("fr"); sync.select("es")
    ack.finish(await api.write("A", {language:"ja",expectedRevision:0})); await settle()
    expect(sent).toEqual([{language:"ja",expectedRevision:0}, {language:"es",expectedRevision:1}])
    expect(sync.getSnapshot()).toMatchObject({language:"es",status:"idle",account:{revision:2}})
    sync.dispose()
  })

  it("surfaces a write conflict even if the preceding read succeeded", async () => {
    const api = server()
    const {sync} = client(api)
    sync.setIdentity("A"); await settle()
    api.accounts.set("A", {language:"zh-Hant",revision:2})
    sync.select("fr"); await settle()
    expect(sync.getSnapshot()).toMatchObject({language:"fr",status:"conflict",account:{language:"zh-Hant",revision:2}})
    sync.dispose()
  })

  it("aborts active work on account switch, ignores late replies and keeps the device choice private", async () => {
    const api = server(), late = deferred<LanguageWrite>(), signals: AbortSignal[] = []
    const {sync, saved, device} = client(api, {write: async (_id, _edit, signal) => {
      signals.push(signal)
      return late.promise
    }})
    sync.select("zh-Hans")
    sync.setIdentity("A"); await settle()
    expect(sync.getSnapshot().language).toBe("zh-Hans")
    expect(api.accounts.size).toBe(0)
    sync.select("ja"); await settle()
    api.accounts.set("B", {language:"fr",revision:7})
    sync.setIdentity("B")
    expect(sync.getSnapshot().language).toBe("zh-Hans")
    await settle()
    expect(signals.map(signal => signal.aborted)).toEqual([true])
    late.finish({kind:"saved",value:{language:"ja",revision:1}}); await settle()
    expect(sync.getSnapshot()).toMatchObject({userId:"B",language:"fr",account:{revision:7}})
    expect(saved.get("A")?.pending?.language).toBe("ja")
    expect(device()).toBe("zh-Hans")
    sync.setIdentity(null)
    expect(sync.getSnapshot()).toMatchObject({language:"zh-Hans",status:"idle"})
    expect(vi.getTimerCount()).toBe(0)
    sync.dispose()
  })

  it("signs out during a save without exposing a late acknowledgement or keeping the poll alive", async () => {
    const api = server(), late = deferred<LanguageWrite>()
    let saving: AbortSignal | undefined
    const local = client(api, {write: async (_id, _edit, signal) => {
      saving = signal
      return late.promise
    }})
    local.sync.select("fr")
    local.sync.setIdentity("A"); await settle()
    local.sync.select("es"); await settle()
    expect(saving?.aborted).toBe(false)
    local.sync.setIdentity(null)
    expect(saving?.aborted).toBe(true)
    late.finish({kind:"saved",value:{language:"es",revision:1}}); await settle()
    expect(local.sync.getSnapshot()).toEqual({userId:null,language:"fr",status:"idle",account:{language:null,revision:0}})
    expect(local.device()).toBe("fr")
    expect(local.saved.get("A")?.pending).toEqual({language:"es",expectedRevision:0})
    expect(vi.getTimerCount()).toBe(0)
    local.sync.dispose()
  })
  it("keeps an offline edit with its originating account through handoff and restart", async () => {
    const api = server()
    const local = client(api)
    local.sync.setOnline(false)
    local.sync.setIdentity("A")
    local.sync.select("zh-Hant")
    local.sync.setIdentity("B")
    local.sync.setOnline(true)
    await settle()
    expect(api.accounts.size).toBe(0)
    expect(local.sync.getSnapshot()).toMatchObject({userId:"B",language:"en",status:"idle"})
    expect(local.saved.get("A")).toEqual({account:{language:null,revision:0},pending:{language:"zh-Hant",expectedRevision:0}})
    local.sync.dispose()
    const resumed = client(api, {loadAccount:id => local.saved.get(id) ?? null})
    resumed.sync.setIdentity("A"); await settle()
    expect([...api.accounts]).toEqual([["A",{language:"zh-Hant",revision:1}]])
    expect(resumed.sync.getSnapshot().status).toBe("idle")
    resumed.sync.dispose()
  })

  it("defers transmission until pending data is durable", async () => {
    const api = server()
    let available = false
    const {sync} = client(api, {saveAccount:() => { if (!available) throw new TypeError("storage offline") }})
    sync.setIdentity("A"); await settle()
    sync.select("ja"); await settle()
    expect(api.accounts.size).toBe(0)
    expect(sync.getSnapshot()).toMatchObject({language:"ja",status:"error"})
    available = true
    sync.refresh(); await settle()
    expect(api.accounts.get("A")).toEqual({language:"ja",revision:1})
    sync.dispose()
  })

  it("suspends polling in background, ignores stale and lower revisions, and never overlaps active reads", async () => {
    const first = deferred<LanguageValue>()
    const api = server()
    api.accounts.set("A", {language:"es",revision:6})
    const read = vi.fn<LanguagePorts["read"]>().mockImplementationOnce(() => first.promise).mockImplementation(api.read)
    const {sync} = client(api, {read})
    sync.setIdentity("A"); await settle()
    sync.refresh(); sync.setActive(true); await vi.advanceTimersByTimeAsync(45_000)
    expect(read).toHaveBeenCalledTimes(1)
    sync.setActive(false); await vi.advanceTimersByTimeAsync(45_000)
    expect(vi.getTimerCount()).toBe(0)
    sync.setActive(true); sync.setActive(true); await settle()
    first.finish({language:"ja",revision:99}); await settle()
    api.accounts.set("A", {language:"en",revision:1})
    sync.refresh(); await settle()
    expect(sync.getSnapshot().account).toEqual({language:"es",revision:6})
    expect(read).toHaveBeenCalledTimes(3)
    sync.dispose()
  })
})
