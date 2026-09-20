"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { formatAmount } from "@/lib/format";
import type { DisplaySettings } from "@/lib/capture/devices";

type Phase = "boot" | "pairing" | "live" | "revoked" | "blocked";

interface Ev {
  id: string;
  packageName: string;
  appName: string;
  title: string | null;
  text: string;
  postedAt: string;
  receivedAt: string;
  isTest: boolean;
  amount: number | null;
  currency: string | null;
  reference: string | null;
  senderName: string | null;
  walletCode: string | null;
  color: string | null;
  replay?: boolean;
}

const DEFAULTS: DisplaySettings = { mode: "list", listSize: 5, holdSeconds: 0, pinUntilAck: false, sound: true, volume: 0.7, showOriginalText: true, nightMode: false };
const CACHE_KEY = "wasel.display.cache";
const SETTINGS_KEY = "wasel.display.settings";

const timeFmt = new Intl.DateTimeFormat("ar-YE-u-nu-latn", { timeZone: "Asia/Aden", hour: "2-digit", minute: "2-digit", hour12: true });
const clockFmt = new Intl.DateTimeFormat("ar-YE-u-nu-latn", { timeZone: "Asia/Aden", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hour12: true });

function chime(volume: number) {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    const play = (freq: number, at: number, dur: number) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(Math.max(volume, 0.01), ctx.currentTime + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + dur);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + at);
      o.stop(ctx.currentTime + at + dur + 0.05);
    };
    play(880, 0, 0.25);
    play(1174.66, 0.18, 0.35);
    setTimeout(() => ctx.close(), 1200);
  } catch {
    /* audio not available (autoplay policy until first interaction) */
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<{ status: number; body: T }> {
  const res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) }, credentials: "same-origin" });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as T };
}

export function DisplayApp() {
  const [phase, setPhase] = useState<Phase>("boot");
  const [pairing, setPairing] = useState<{ code: string; secret: string; expiresAt: string; qr: string } | null>(null);
  const [info, setInfo] = useState<{ business: string; device: string; access: string }>({ business: "", device: "", access: "ACTIVE" });
  const [settings, setSettings] = useState<DisplaySettings>(DEFAULTS);
  const [events, setEvents] = useState<Ev[]>([]);
  const [connected, setConnected] = useState(false);
  const [clock, setClock] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [chromeVisible, setChromeVisible] = useState(true);
  const chromeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const esRef = useRef<EventSource | null>(null);
  const ackedRef = useRef<Set<string>>(new Set());

  /* ---------- boot: paired? ---------- */
  useEffect(() => {
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) setEvents(JSON.parse(cached));
      const s = localStorage.getItem(SETTINGS_KEY);
      if (s) setSettings({ ...DEFAULTS, ...JSON.parse(s) });
    } catch {
      /* ignore */
    }
    (async () => {
      const r = await api<{ ok: boolean; access?: { ok: boolean; status: string }; device?: { name: string }; business?: { name: string }; settings?: DisplaySettings }>("/api/devices/display/settings");
      if (r.status === 200 && r.body.ok) {
        setInfo({ business: r.body.business?.name ?? "", device: r.body.device?.name ?? "", access: r.body.access?.status ?? "ACTIVE" });
        if (r.body.settings) setSettings(r.body.settings);
        setPhase(r.body.access?.ok ? "live" : "blocked");
      } else {
        setPhase("pairing");
      }
    })();
  }, []);

  /* ---------- clock ---------- */
  useEffect(() => {
    const tick = () => setClock(clockFmt.format(new Date()));
    tick();
    const t = setInterval(tick, 15_000);
    return () => clearInterval(t);
  }, []);

  /* ---------- auto-hide chrome ---------- */
  useEffect(() => {
    const poke = () => {
      setChromeVisible(true);
      if (chromeTimer.current) clearTimeout(chromeTimer.current);
      chromeTimer.current = setTimeout(() => setChromeVisible(false), 6000);
    };
    poke();
    window.addEventListener("mousemove", poke);
    window.addEventListener("keydown", poke);
    return () => {
      window.removeEventListener("mousemove", poke);
      window.removeEventListener("keydown", poke);
    };
  }, []);

  /* ---------- pairing ---------- */
  useEffect(() => {
    if (phase !== "pairing") return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      const start = await api<{ ok: boolean; code: string; secret: string; expiresAt: string }>("/api/devices/display/pair", {
        method: "POST",
        body: JSON.stringify({ action: "start", displayName: "شاشة", platform: navigator.userAgent.includes("Android") ? "android-tv-web" : "web" }),
      });
      if (!start.body.ok) return;
      const claimUrl = `${location.origin}/app/devices?pair=${start.body.code}`;
      const qr = await QRCode.toDataURL(claimUrl, { margin: 1, width: 260, color: { dark: "#12263a", light: "#ffffff" } });
      setPairing({ ...start.body, qr });
      const poll = async () => {
        if (stop) return;
        const r = await api<{ ok: boolean; status: string; businessName?: string; deviceId?: string }>("/api/devices/display/pair", {
          method: "POST",
          body: JSON.stringify({ action: "poll", code: start.body.code, secret: start.body.secret, wantCookie: true }),
        });
        if (r.body.status === "CLAIMED") {
          setInfo((i) => ({ ...i, business: r.body.businessName ?? "" }));
          setPairing(null);
          setPhase("boot");
          // re-run boot to load settings with the new cookie
          const s = await api<{ ok: boolean; access?: { ok: boolean; status: string }; device?: { name: string }; business?: { name: string }; settings?: DisplaySettings }>("/api/devices/display/settings");
          if (s.body.ok) {
            setInfo({ business: s.body.business?.name ?? "", device: s.body.device?.name ?? "", access: s.body.access?.status ?? "ACTIVE" });
            if (s.body.settings) setSettings(s.body.settings);
            setPhase(s.body.access?.ok ? "live" : "blocked");
          }
          return;
        }
        if (r.body.status === "EXPIRED" || r.status === 404) {
          setPairing(null);
          setPhase("boot");
          setTimeout(() => setPhase("pairing"), 500);
          return;
        }
        timer = setTimeout(poll, 3000);
      };
      timer = setTimeout(poll, 3000);
    })();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [phase]);

  /* ---------- live stream ---------- */
  const acknowledge = useCallback(async (id: string) => {
    if (ackedRef.current.has(id)) return;
    ackedRef.current.add(id);
    await api(`/api/notifications/${id}/acknowledge`, { method: "POST", body: "{}" }).catch(() => {});
  }, []);

  useEffect(() => {
    if (phase !== "live") return;
    const es = new EventSource("/api/devices/display/stream");
    esRef.current = es;
    es.addEventListener("ready", () => setConnected(true));
    es.onerror = () => setConnected(false);
    es.addEventListener("revoked", () => {
      es.close();
      setPhase("revoked");
    });
    es.addEventListener("notification", (msg) => {
      const e = JSON.parse((msg as MessageEvent).data) as Ev;
      setEvents((prev) => {
        if (prev.some((p) => p.id === e.id)) return prev;
        const next = [e, ...prev].slice(0, 30);
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
      if (!e.replay && settings.sound) chime(settings.volume);
      if (!settings.pinUntilAck) void acknowledge(e.id);
    });
    return () => {
      es.close();
      esRef.current = null;
    };
    // settings intentionally captured at (re)connect time
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, acknowledge, settings.sound, settings.volume, settings.pinUntilAck]);

  /* ---------- keyboard: Enter = acknowledge newest pinned, F = fullscreen, S = settings ---------- */
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Enter" && settings.pinUntilAck && events[0] && !ackedRef.current.has(events[0].id)) void acknowledge(events[0].id).then(() => setEvents((p) => [...p]));
      if (ev.key.toLowerCase() === "f") document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {});
      if (ev.key.toLowerCase() === "s") setShowSettings((v) => !v);
      if (ev.key === "Escape") setShowSettings(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [events, settings.pinUntilAck, acknowledge]);

  const saveSettings = async (patch: Partial<DisplaySettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    await api("/api/devices/display/settings", { method: "PUT", body: JSON.stringify(patch) }).catch(() => {});
  };

  const unpair = async () => {
    await api("/api/devices/display/pair", { method: "POST", body: JSON.stringify({ action: "reset" }) }).catch(() => {});
    setEvents([]);
    try {
      localStorage.removeItem(CACHE_KEY);
    } catch {
      /* ignore */
    }
    setPhase("pairing");
  };

  const dark = settings.nightMode;
  const bg = dark ? "#0b1420" : "#f3f4f1";
  const fg = dark ? "#f4f6f8" : "#172029";
  const muted = dark ? "rgba(244,246,248,.6)" : "#5b6874";
  const card = dark ? "#132033" : "#ffffff";

  const visible = useMemo(() => (settings.mode === "latest" ? events.slice(0, 1) : events.slice(0, Math.max(1, settings.listSize))), [events, settings.mode, settings.listSize]);

  return (
    <div dir="rtl" style={{ background: bg, color: fg, minHeight: "100dvh", fontFamily: "var(--font-sans)", transition: "background .3s" }}>
      {/* top bar */}
      <header
        style={{ opacity: chromeVisible || phase !== "live" ? 1 : 0.15, transition: "opacity .4s" }}
        className="flex items-center justify-between px-6 py-3 text-base"
      >
        <div className="flex items-center gap-3">
          <span className="inline-flex size-8 items-center justify-center rounded-md bg-ink font-display font-bold text-saffron">و</span>
          <span className="font-display text-xl font-semibold">واصل شاشة</span>
          {info.business && <span style={{ color: muted }}>· {info.business}</span>}
          {info.device && <span style={{ color: muted }}>· {info.device}</span>}
        </div>
        <div className="flex items-center gap-4">
          <span className="tnum" style={{ color: muted }}>
            {clock}
          </span>
          <span className="flex items-center gap-2 text-sm">
            <span className={`inline-block size-2.5 rounded-full ${connected ? "bg-emerald live-dot" : "bg-crimson"}`} />
            {phase === "live" ? (connected ? "متصل" : "غير متصل — إعادة المحاولة…") : "—"}
          </span>
          {phase === "live" && (
            <button type="button" onClick={() => setShowSettings((v) => !v)} className="rounded-md border px-3 py-1 text-sm" style={{ borderColor: muted, color: fg }}>
              الإعدادات (S)
            </button>
          )}
        </div>
      </header>

      {!connected && phase === "live" && (
        <div className="mx-6 mb-3 rounded-md px-4 py-2 text-center text-lg font-semibold" style={{ background: "#c23b3b", color: "#fff" }}>
          غير متصل بالخادم — تُعرض آخر الإشعارات المحفوظة، وستصل الإشعارات الجديدة عند عودة الاتصال
        </div>
      )}

      <main className="px-6 pb-8">
        {phase === "boot" && <Center muted={muted}>جارٍ التحميل…</Center>}

        {phase === "pairing" && (
          <div className="mx-auto mt-6 grid max-w-5xl gap-10 lg:grid-cols-[1fr_auto]">
            <div>
              <div className="text-2xl font-semibold">إضافة شاشة</div>
              <p className="mt-2 text-lg" style={{ color: muted }}>
                من لوحة تحكم واصل أو تطبيق الهاتف اختر «إضافة شاشة» وأدخل هذا الرمز. الرمز صالح لخمس دقائق ويُستخدم مرة واحدة.
              </p>
              <div className="amount mt-8 text-[9rem] font-bold leading-none tracking-[0.15em]" style={{ letterSpacing: "0.15em" }}>
                {pairing?.code ?? "······"}
              </div>
              <p className="mt-6 text-base" style={{ color: muted }}>
                {location.origin}/app/devices
              </p>
            </div>
            {pairing?.qr && (
              <div className="self-center rounded-xl bg-white p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={pairing.qr} alt="QR" width={260} height={260} />
              </div>
            )}
          </div>
        )}

        {phase === "blocked" && (
          <Center muted={muted}>
            <div className="text-3xl font-semibold">الشاشة مرتبطة لكن حساب المنشأة غير فعّال ({info.access})</div>
            <div className="mt-3 text-xl">تواصل مع مالك النظام. ستعود الإشعارات فور إعادة التفعيل.</div>
            <button type="button" onClick={() => location.reload()} className="mt-8 rounded-md border px-5 py-2 text-lg" style={{ borderColor: muted }}>
              تحديث
            </button>
          </Center>
        )}

        {phase === "revoked" && (
          <Center muted={muted}>
            <div className="text-3xl font-semibold">تم إلغاء ربط هذه الشاشة</div>
            <button type="button" onClick={unpair} className="mt-8 rounded-md border px-5 py-2 text-lg" style={{ borderColor: muted }}>
              إعادة الربط
            </button>
          </Center>
        )}

        {phase === "live" && visible.length === 0 && (
          <Center muted={muted}>
            <div className="text-3xl font-semibold">بانتظار الإشعارات</div>
            <div className="mt-3 text-xl">ستظهر هنا فور وصولها إلى هاتف المحل</div>
          </Center>
        )}

        {phase === "live" && visible.length > 0 && (
          <div className="mx-auto flex max-w-6xl flex-col gap-4">
            {visible.map((e, i) => (
              <Card key={e.id} e={e} big={i === 0} isNew={i === 0 && Date.now() - new Date(e.receivedAt).getTime() < 2 * 60 * 1000} dark={dark} card={card} muted={muted} showText={settings.showOriginalText} pinned={settings.pinUntilAck && !ackedRef.current.has(e.id)} onAck={() => acknowledge(e.id).then(() => setEvents((p) => [...p]))} />
            ))}
          </div>
        )}
      </main>

      {showSettings && phase === "live" && (
        <div className="fixed inset-y-0 start-0 z-50 w-[min(92vw,420px)] overflow-y-auto p-6 shadow-pop" style={{ background: card, color: fg }}>
          <div className="mb-4 flex items-center justify-between">
            <div className="text-xl font-semibold">إعدادات العرض</div>
            <button type="button" onClick={() => setShowSettings(false)} className="text-2xl leading-none">
              ×
            </button>
          </div>
          <div className="space-y-4 text-base">
            <Row label="نمط العرض">
              <select value={settings.mode} onChange={(ev) => saveSettings({ mode: ev.target.value as DisplaySettings["mode"] })} className="rounded border px-2 py-1" style={{ background: bg, color: fg }}>
                <option value="latest">آخر إشعار فقط</option>
                <option value="list">قائمة آخر الإشعارات</option>
              </select>
            </Row>
            <Row label="عدد الإشعارات في القائمة">
              <input type="number" min={1} max={20} value={settings.listSize} onChange={(ev) => saveSettings({ listSize: Number(ev.target.value) || 5 })} className="w-20 rounded border px-2 py-1" style={{ background: bg, color: fg }} />
            </Row>
            <Row label="تثبيت الإشعار حتى تأكيده (Enter)">
              <input type="checkbox" checked={settings.pinUntilAck} onChange={(ev) => saveSettings({ pinUntilAck: ev.target.checked })} />
            </Row>
            <Row label="صوت عند الوصول">
              <input type="checkbox" checked={settings.sound} onChange={(ev) => saveSettings({ sound: ev.target.checked })} />
            </Row>
            <Row label="مستوى الصوت">
              <input type="range" min={0} max={1} step={0.1} value={settings.volume} onChange={(ev) => saveSettings({ volume: Number(ev.target.value) })} />
              <button type="button" onClick={() => chime(settings.volume)} className="ms-2 rounded border px-2 py-0.5 text-sm" style={{ borderColor: muted }}>
                تجربة
              </button>
            </Row>
            <Row label="إظهار النص الأصلي">
              <input type="checkbox" checked={settings.showOriginalText} onChange={(ev) => saveSettings({ showOriginalText: ev.target.checked })} />
            </Row>
            <Row label="الوضع الليلي">
              <input type="checkbox" checked={settings.nightMode} onChange={(ev) => saveSettings({ nightMode: ev.target.checked })} />
            </Row>
            <Row label="ملء الشاشة (F)">
              <button type="button" onClick={() => document.documentElement.requestFullscreen().catch(() => {})} className="rounded border px-3 py-1" style={{ borderColor: muted }}>
                تفعيل
              </button>
            </Row>
            <div className="pt-6 text-sm" style={{ color: muted }}>
              الشاشة: {info.device} · المنشأة: {info.business}
            </div>
            <button type="button" onClick={unpair} className="rounded border px-3 py-1 text-sm" style={{ borderColor: "#c23b3b", color: "#c23b3b" }}>
              إلغاء ربط هذه الشاشة
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Center({ children, muted }: { children: React.ReactNode; muted: string }) {
  return (
    <div className="flex min-h-[70dvh] flex-col items-center justify-center text-center" style={{ color: muted }}>
      {children}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-4">
      <span>{label}</span>
      <span className="flex items-center">{children}</span>
    </label>
  );
}

function Card({ e, big, isNew, dark, card, muted, showText, pinned, onAck }: { e: Ev; big: boolean; isNew: boolean; dark: boolean; card: string; muted: string; showText: boolean; pinned: boolean; onAck: () => void }) {
  const color = e.color ?? "#37587e";
  const amount = e.amount !== null && e.amount !== undefined ? formatAmount(e.amount, e.currency ?? "YER") : null;
  return (
    <div
      className={`stub rounded-2xl ${isNew ? "arrive" : ""}`}
      style={{ ["--stub-color" as string]: color, background: card, padding: big ? "2rem 2.5rem" : "1rem 1.5rem", boxShadow: big ? "0 20px 50px -20px rgba(0,0,0,.35)" : undefined, borderInlineStart: `10px solid ${color}` }}
    >
      <div className="flex flex-wrap items-center gap-3" style={{ color: muted, fontSize: big ? "1.35rem" : "1rem" }}>
        <span className="inline-flex items-center justify-center rounded-full font-display font-bold text-white" style={{ background: color, width: big ? 48 : 32, height: big ? 48 : 32, fontSize: big ? 22 : 16 }}>
          {e.appName.slice(0, 1)}
        </span>
        <span className="font-semibold" style={{ color: dark ? "#fff" : "#172029" }}>
          {e.appName}
        </span>
        {isNew && (
          <span className="rounded-full px-3 py-0.5 font-semibold" style={{ background: "#d99a1e", color: "#12263a" }}>
            إشعار جديد
          </span>
        )}
        {e.isTest && <span className="rounded-full border px-2 py-0.5 text-sm">تجريبي</span>}
        <span className="ms-auto tnum">{timeFmt.format(new Date(e.postedAt))}</span>
      </div>

      {amount && (
        <div className="amount mt-3 font-bold leading-none" style={{ fontSize: big ? "6.5rem" : "2.5rem", color: dark ? "#fff" : "#172029" }}>
          {amount.split(" ")[0]}
          <span className="ms-3 font-sans font-normal" style={{ fontSize: big ? "2rem" : "1rem", color: muted }}>
            {amount.split(" ").slice(1).join(" ")}
          </span>
        </div>
      )}
      {e.title && (
        <div className="mt-3 font-semibold" style={{ fontSize: big ? "2rem" : "1.2rem" }}>
          {e.title}
        </div>
      )}
      {showText && (
        <p className="mt-2 whitespace-pre-wrap leading-relaxed" style={{ fontSize: big ? (amount ? "1.8rem" : "2.6rem") : "1.1rem" }}>
          {e.text}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-4" style={{ color: muted, fontSize: big ? "1.2rem" : "0.95rem" }}>
        {e.reference && (
          <span>
            رقم العملية: <span className="font-mono ltr">{e.reference}</span>
          </span>
        )}
        {e.senderName && <span>من: {e.senderName}</span>}
        {pinned && (
          <button type="button" onClick={onAck} className="ms-auto rounded-md px-5 py-2 text-lg font-semibold text-white" style={{ background: color }}>
            تم (Enter)
          </button>
        )}
      </div>
    </div>
  );
}
