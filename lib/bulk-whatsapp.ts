/**
 * Bulk WhatsApp send: one listing after another through the existing
 * per-listing endpoint (POST /api/properties/:id/whatsapp), so each send
 * builds the same caption and goes through the same video checks as
 * sending it from its own page. Sequential awaits keep the messages in
 * list order on the recipient's phone.
 *
 * A listing whose video cannot be sent (videoUnavailable / videoTooLarge)
 * is retried once as text-only and reported as "sentWithoutVideo" when
 * that succeeds, so one bad video never blocks the rest of the batch.
 * Any other failure is reported as "failed" with the endpoint's code, and
 * the loop continues with the next listing.
 */
export type BulkSendStatus = "sent" | "sentWithoutVideo" | "failed";
export type BulkSendResult = { id: string; status: BulkSendStatus; code?: string };
export type BulkSendListing = { _id: string; localVideo?: string | null };

const VIDEO_FAILURE_CODES = new Set(["videoUnavailable", "videoTooLarge"]);

export async function sendPropertiesToWhatsApp(
  listings: BulkSendListing[],
  options: { phone: string; locale: "ar" | "en"; attachVideos: boolean },
  fetcher: typeof fetch = fetch
): Promise<BulkSendResult[]> {
  const results: BulkSendResult[] = [];
  for (const listing of listings) {
    const includeVideo = options.attachVideos && Boolean(listing.localVideo);
    const attempt = async (withVideo: boolean): Promise<{ ok: boolean; code?: string }> => {
      try {
        const response = await fetcher(`/api/properties/${listing._id}/whatsapp`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: options.phone, locale: options.locale, includeVideo: withVideo }),
        });
        const data: unknown = await response.json().catch(() => ({}));
        const code = data && typeof data === "object" && typeof (data as Record<string, unknown>).code === "string"
          ? (data as Record<string, string>).code
          : undefined;
        return { ok: response.ok, code };
      } catch {
        return { ok: false, code: "sendFailed" };
      }
    };
    const first = await attempt(includeVideo);
    if (first.ok) {
      results.push({ id: listing._id, status: "sent" });
      continue;
    }
    if (includeVideo && first.code && VIDEO_FAILURE_CODES.has(first.code)) {
      const retry = await attempt(false);
      if (retry.ok) {
        results.push({ id: listing._id, status: "sentWithoutVideo" });
        continue;
      }
      results.push({ id: listing._id, status: "failed", code: retry.code ?? first.code });
      continue;
    }
    results.push({ id: listing._id, status: "failed", code: first.code });
  }
  return results;
}
