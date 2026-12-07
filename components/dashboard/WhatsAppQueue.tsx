"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { Icon } from "@/components/ui/Icon";
import { parseVideoServerQueue, QUEUE_JOB_STATUSES, type QueueJob, type QueueJobStatus, type VideoServerQueue } from "@/lib/video-delivery";

type Filter = "all" | QueueJobStatus;
const FILTERS: Filter[] = ["all", ...QUEUE_JOB_STATUSES];

function statusLabel(status: QueueJobStatus, ar: boolean) {
  switch (status) {
    case "queued": return ar ? "بالانتظار" : "Waiting";
    case "sending": return ar ? "جارٍ الإرسال" : "Sending";
    case "sent": return ar ? "تم الإرسال" : "Sent";
    case "failed": return ar ? "فشل" : "Failed";
    case "unconfirmed": return ar ? "غير مؤكد" : "Unconfirmed";
    case "cancelled": return ar ? "ملغى" : "Cancelled";
  }
}

function statusChip(status: QueueJobStatus) {
  switch (status) {
    case "queued": return "bg-stone-100 text-ink-600";
    case "sending": return "bg-sky-50 text-sky-700";
    case "sent": return "bg-moss-50 text-moss-600";
    case "failed": return "bg-red-50 text-red-700";
    case "unconfirmed": return "bg-amber-50 text-amber-700";
    case "cancelled": return "bg-stone-100 text-ink-400";
  }
}

function formatSeconds(value: number) {
  return `${value.toFixed(1)}s`;
}

function JobCard({ job, ar }: { job: QueueJob; ar: boolean }) {
  const timings = job.timings ? [
    job.timings.check !== null ? `check ${formatSeconds(job.timings.check)}` : null,
    job.timings.convert !== null ? `convert ${formatSeconds(job.timings.convert)}` : null,
    job.timings.send !== null ? `send ${formatSeconds(job.timings.send)}` : null,
  ].filter((part): part is string => part !== null) : [];
  const created = job.created_at ? new Intl.DateTimeFormat(ar ? "ar-SA" : "en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(job.created_at)) : "";
  return <article className="rounded-2xl border border-ink-100 bg-white p-4">
    <div className="flex flex-wrap items-center gap-2">
      <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusChip(job.status)}`}>{statusLabel(job.status, ar)}</span>
      <span dir="ltr" className="text-sm font-semibold text-ink-800">{job.to}</span>
      {created && <span className="ms-auto text-xs text-ink-400">{created}</span>}
    </div>
    <p dir="auto" className="mt-2 truncate text-sm font-semibold text-ink-700" title={job.filename}>{job.filename}</p>
    <p className="mt-1 text-xs text-ink-400" dir="ltr">{job.media_kind}{job.attempts > 1 ? ` · ${job.attempts} attempts` : ""}{job.sent_as ? ` · ${job.sent_as}` : ""}</p>
    {job.status === "queued" && job.position !== undefined && <p className="mt-2 text-xs font-medium text-ink-600">{ar ? `رقم ${job.position} في القائمة` : `#${job.position} in the queue`}</p>}
    {job.status === "sending" && job.progress && <div className="mt-3 space-y-1.5">
      <div className="flex items-center justify-between gap-3 text-xs font-medium text-ink-600"><span>{job.progress.stage}</span>{job.progress.fraction !== null && <span className="tabular-nums" dir="ltr">{Math.round(job.progress.fraction * 100)}%</span>}</div>
      <div className="h-2 overflow-hidden rounded-full bg-ink-100"><div className="h-full rounded-full bg-sky-500 transition-[width]" style={{ width: `${job.progress.fraction !== null ? Math.round(job.progress.fraction * 100) : 0}%` }} /></div>
    </div>}
    {timings.length > 0 && <p className="mt-2 text-xs text-ink-500" dir="ltr">{timings.join(" · ")}</p>}
    {job.note && <p className="mt-2 text-xs leading-5 text-ink-500">{job.note}</p>}
    {job.unconfirmed && <p role="note" className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-700">{ar ? "قد تكون الرسالة وصلت بالفعل — تحقق من واتساب قبل إعادة المحاولة." : "This message may already have arrived — check WhatsApp before retrying."}</p>}
    {job.error && <p role="alert" className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-xs leading-5 text-red-700">{job.error}</p>}
  </article>;
}

export function WhatsAppQueue() {
  const { locale } = useLanguage(); const ar = locale === "ar";
  const { data: session } = useSession();
  const [data, setData] = useState<VideoServerQueue | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "setup" | "error">("loading");
  const [filter, setFilter] = useState<Filter>("all");
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(async (silent: boolean) => {
    try {
      const params = filter === "all" ? "" : `?status=${filter}`;
      const response = await fetch(`/api/whatsapp/queue${params}`, { cache: "no-store" });
      const result: unknown = await response.json().catch(() => null);
      if (response.status === 503) { if (!silent) setState("setup"); return; }
      if (!response.ok) throw new Error("Could not load queue");
      setData(parseVideoServerQueue(result));
      setUpdatedAt(new Date());
      setState("ready");
    } catch {
      if (!silent) setState("error");
    }
  }, [filter]);

  useEffect(() => { setState("loading"); void load(false); }, [load]);
  useEffect(() => {
    const timer = window.setInterval(() => { void load(true); }, 5000);
    return () => window.clearInterval(timer);
  }, [load]);

  const total = data ? QUEUE_JOB_STATUSES.reduce((sum, status) => sum + data.counts[status], 0) : 0;
  return <div className="mx-auto w-full max-w-5xl space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex items-start gap-4">
        <span className="rounded-2xl border border-ink-100 bg-white p-3 text-moss-600"><Icon name="whatsapp" className="h-7 w-7" /></span>
        <div>
          <h1 className="font-display text-3xl font-semibold text-ink-800">{ar ? "قائمة انتظار واتساب" : "WhatsApp queue"}</h1>
          <p className="mt-2 text-sm text-ink-500">{ar ? "عمليات الإرسال من حساب واتساب المكتب، مباشرة من خادم الفيديو. للعرض فقط." : "Sends from the office WhatsApp account, live from the video server. Read-only."}</p>
          {data && <p className="mt-1 text-xs text-ink-400">{ar ? "حالة واتساب: " : "WhatsApp: "}{data.whatsapp}{updatedAt ? ` · ${new Intl.DateTimeFormat(ar ? "ar-SA" : "en", { timeStyle: "medium" }).format(updatedAt)}` : ""}</p>}
        </div>
      </div>
      <button type="button" className="btn-secondary" disabled={refreshing || state === "loading"} onClick={() => { setRefreshing(true); void load(false).finally(() => setRefreshing(false)); }}>{refreshing ? (ar ? "جارٍ التحديث…" : "Refreshing…") : (ar ? "تحديث" : "Refresh")}</button>
    </header>

    {data?.paused && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">{ar ? "واتساب غير متصل — عمليات الإرسال الجديدة تنتظر في القائمة حتى إعادة الاتصال." : "WhatsApp is not connected — new sends wait in the queue until it reconnects."}</p>}
    {data?.user_paused && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">{ar ? "القائمة متوقفة مؤقتًا من لوحة خادم الفيديو — تستأنف عند إلغاء الإيقاف." : "The queue is paused from the video server dashboard — it resumes when unpaused there."}</p>}

    {state === "loading" && <p role="status" className="text-sm text-ink-500">{ar ? "جارٍ تحميل القائمة…" : "Loading the queue…"}</p>}
    {state === "setup" && <section className="rounded-2xl border border-ink-100 bg-white p-6">
      <h2 className="text-lg font-semibold text-ink-800">{ar ? "خادم الفيديو غير مهيأ" : "Video server not set up"}</h2>
      <p className="mt-2 text-sm leading-6 text-ink-500">{ar ? "خادم الفيديو غير مهيأ للإرسال عبر واتساب." : "The video server isn't configured for WhatsApp sending."}</p>
      {session?.user.role === "admin"
        ? <Link href="/dashboard/video-upload" className="btn-primary mt-4">{ar ? "فتح إعدادات رفع الفيديو" : "Open video upload settings"}</Link>
        : <p className="mt-2 text-sm text-ink-500">{ar ? "اطلب من المشرف تهيئته في إعدادات رفع الفيديو." : "Ask an admin to set it up in the video upload settings."}</p>}
    </section>}
    {state === "error" && <section className="rounded-2xl border border-ink-100 bg-white p-6">
      <h2 className="text-lg font-semibold text-ink-800">{ar ? "تعذر تحميل القائمة" : "Could not load the queue"}</h2>
      <p className="mt-2 text-sm leading-6 text-ink-500">{ar ? "تعذر الوصول إلى خادم الفيديو. تحقق من أنه يعمل ثم حاول مجددًا." : "The video server could not be reached. Check that it is running, then try again."}</p>
      <button type="button" className="btn-secondary mt-4" onClick={() => { setState("loading"); void load(false); }}>{ar ? "إعادة المحاولة" : "Try again"}</button>
    </section>}

    {state === "ready" && data && <>
      <div className="flex flex-wrap gap-2" role="group" aria-label={ar ? "تصفية حسب الحالة" : "Filter by status"}>
        {FILTERS.map(item => {
          const count = item === "all" ? total : data.counts[item];
          const active = filter === item;
          return <button key={item} type="button" aria-pressed={active} onClick={() => setFilter(item)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${active ? "border-ink-800 bg-ink-800 text-stone-50" : "border-ink-200 bg-white text-ink-600 hover:border-ink-400"}`}>{item === "all" ? (ar ? "الكل" : "All") : statusLabel(item, ar)} · <span dir="ltr">{count}</span></button>;
        })}
      </div>
      <p className="text-xs text-ink-400">{ar ? "تُحدَّث القائمة تلقائيًا كل 5 ثوانٍ." : "The queue refreshes automatically every 5 seconds."}</p>
      {data.jobs.length === 0
        ? <p role="status" className="rounded-2xl border border-ink-100 bg-white p-6 text-sm text-ink-500">{filter === "all" ? (ar ? "لا توجد عمليات إرسال بعد." : "No sends yet.") : (ar ? "لا توجد عمليات بهذه الحالة." : "No jobs with this status.")}</p>
        : <div className="space-y-3">{data.jobs.map(job => <JobCard key={job.id} job={job} ar={ar} />)}</div>}
    </>}
  </div>;
}
