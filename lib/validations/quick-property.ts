import { z } from "zod";
import { ownerSchema } from "./property";
import { isGoogleMapsUrl } from "@/lib/maps";
import { validVideoReceipt } from "@/lib/local-video";

export const quickPropertySchema = z.object({
  owner:ownerSchema.strict().nullable().optional(),
  description: z.string().trim().min(10, "Description must be at least 10 characters.").max(5000).optional(),
  price: z.number().positive().finite().nullable().optional(),
  status: z.enum(["available", "sold", "rented"]).optional(),
  tiktokUrl: z.string().trim().max(4096).refine(value => {
    if (!value) return true;
    try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password && (url.hostname === "tiktok.com" || url.hostname.endsWith(".tiktok.com")); } catch { return false; }
  }, "Enter a valid HTTPS TikTok URL.").optional(),
  mapUrl: z.string().trim().max(4096).refine(value => !value || isGoogleMapsUrl(value), "Enter a Google Maps location URL.").optional(),
  // A signed completion receipt, or null to detach the video. Validated with
  // the same check as the full listing form, so a receipt the form would
  // reject cannot be saved from the quick view either.
  localVideo: z.string().max(4096).refine(validVideoReceipt, "Attach a completed video upload.").nullable().optional(),
}).strict().refine(value => Object.keys(value).length > 0, "Choose a field to update.");
