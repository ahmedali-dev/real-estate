"use client";

import { Icon } from "@/components/ui/Icon";
import Link from "next/link";
import { useState } from "react";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { propertyTextMessage, propertyVideoServerCaption } from "@/lib/property-message";
import type { PropertyDTO } from "@/types/property";
import { SegmentedControl } from "@/components/forms/fields/ListingControls";
import { DEFAULT_COUNTRY_CODE, normalizeRecipientPhone, whatsappRecipient } from "@/lib/property-share";

export function WhatsAppSendForm({ property, publicOrigin, onClose, compact }: { property: PropertyDTO; publicOrigin: string; onClose: () => void; compact?: boolean }) {
  const { t, locale } = useLanguage();
  const [messageLocale, setMessageLocale] = useState<"en" | "ar">(locale);
  const message = propertyTextMessage(property, publicOrigin, messageLocale);
  const [phone, setPhone] = useState(DEFAULT_COUNTRY_CODE);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [sent, setSent] = useState(false);
  const [includeVideo, setIncludeVideo] = useState(false);
  // In the narrow quick-view drawer the preview starts collapsed so the
  // phone field and send button are visible without scrolling; on the full
  // property page it stays open as before.
  const [previewOpen, setPreviewOpen] = useState(!compact);
  const previewLabel = includeVideo ? (locale === "ar" ? "معاينة التعليق على الفيديو" : "Video caption preview") : t("property.messagePreview");
  const previewText = includeVideo ? propertyVideoServerCaption(property, publicOrigin, messageLocale) : message;
  const previewBubble = <p className={`whitespace-pre-wrap break-words rounded-2xl p-3 text-sm leading-relaxed text-ink-800 shadow-sm ${messageLocale === "ar" ? "rounded-tl-sm" : "rounded-tr-sm"} bg-[#dcf8c6]`}>{previewText}</p>;

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (busy || sent) return;
    const to = normalizeRecipientPhone(phone);
    if (!whatsappRecipient(to)) { setNotice("invalidRecipient"); return; }
    setBusy(true); setNotice("");
    try {
      const response = await fetch(`/api/properties/${property._id}/whatsapp`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: to, locale: messageLocale, includeVideo }),
      });
      const result = await response.json();
      const allowed = ["videoServerSetup", "invalidRecipient", "privateShare", "videoUnavailable", "videoTooLarge"];
      if (!response.ok) { setNotice(allowed.includes(result.code) ? result.code : "sendFailed"); return; }
      setSent(true); setNotice(result?.whatsapp && result.whatsapp !== "connected" ? "sendQueuedOffline" : "sendAccepted");
    } catch { setNotice("sendFailed"); }
    finally { setBusy(false); }
  }

  return <section id="whatsapp-send-panel" aria-label={t("property.sendViaOffice")} className="mt-5 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
    <div className="flex items-center justify-between gap-3 bg-[#315c4b] px-4 py-3 text-white sm:px-5"><h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold"><Icon name="whatsapp" className="h-5 w-5 shrink-0" /><span className="truncate">{t("property.sendViaOffice")}</span></h2><button type="button" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/90 transition hover:bg-white/15" data-tooltip={t("common.close")} aria-label={t("common.close")} disabled={busy} onClick={onClose}><Icon name="close" /></button></div>
    <form id="whatsapp-send-form" onSubmit={send} className={compact ? "grid gap-4 p-4" : "grid gap-5 p-4 sm:grid-cols-2 sm:p-5"}>
      <div>
        <p className="mb-3 text-sm text-ink-500">{t("property.videoServerHint")}</p>
        {property.localVideo && <label className="mb-4 flex cursor-pointer items-start gap-3 rounded-xl border border-ink-100 bg-stone-50 p-3 text-sm text-ink-700"><input className="mt-0.5 h-4 w-4 accent-moss-600" type="checkbox" checked={includeVideo} disabled={busy || sent} onChange={event => { setIncludeVideo(event.target.checked); setSent(false); setNotice(""); }} /><span><span className="block font-semibold">{locale === "ar" ? "إرفاق فيديو العقار" : "Attach the property video"}</span><span className="mt-1 block text-xs text-ink-500">{locale === "ar" ? "يُرسل الفيديو كملف عبر خادم الفيديو مع الوصف والسعر." : "Sends the video as a file through the video server, with the description and price."}</span></span></label>}
        <fieldset disabled={busy} className="mb-4">
          <SegmentedControl name="whatsapp-message-language" label={t("property.messageLanguage")} value={messageLocale}
            options={[{ value: "ar", label: "العربية" }, { value: "en", label: "English" }]}
            onChange={(value) => { setMessageLocale(value); setSent(false); setNotice(""); }} />
          <p className="mt-2 text-xs text-ink-500">{t("property.messageLanguageHint")}</p>
        </fieldset>
        <label htmlFor="whatsapp-recipient" className="label-field">{t("property.recipientPhone")}</label>
        <input id="whatsapp-recipient" className="input-field" type="tel" dir="ltr" placeholder="+9665XXXXXXXX" maxLength={25} required value={phone} disabled={busy} onChange={(e) => { setPhone(e.target.value); setSent(false); setNotice(""); }} />
        <button className="btn-whatsapp mt-3 w-full" disabled={busy || sent}>{t(busy ? "property.sendingProperty" : includeVideo ? "property.sendPropertyVideo" : "property.sendProperty")}</button>
        {notice && <p role="status" className="mt-3 text-sm text-ink-600">{t(`property.${notice}`)}{notice === "sendQueuedOffline" && <> <Link href="/dashboard/whatsapp-queue" className="font-semibold text-sky-700 underline underline-offset-4">{t("property.viewQueue")}</Link></>}</p>}
      </div>
      {compact ? <div className="overflow-hidden rounded-xl border border-ink-100">
        <button type="button" aria-expanded={previewOpen} onClick={() => setPreviewOpen(v => !v)} className="flex w-full items-center justify-between gap-2 px-4 py-3 text-xs font-semibold text-ink-600 transition hover:bg-stone-50"><span>{previewLabel}</span><Icon name="chevronDown" className={`h-4 w-4 shrink-0 text-ink-400 transition-transform ${previewOpen ? "rotate-180" : ""}`} /></button>
        {previewOpen && <div dir={messageLocale === "ar" ? "rtl" : "ltr"} className="max-h-64 overflow-y-auto bg-[#efeae2] p-3">{previewBubble}</div>}
      </div> : <div className="rounded-xl bg-[#efeae2] p-4">
        <p className="mb-2 text-xs font-semibold text-ink-500">{previewLabel}</p>
        <div dir={messageLocale === "ar" ? "rtl" : "ltr"} className="max-h-[32rem] overflow-y-auto">{previewBubble}</div>
      </div>}
    </form>
  </section>;
}
