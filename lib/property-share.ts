import type { PropertyDTO } from "@/types/property";
import { isGoogleMapsUrl } from "./maps";

/** Prefer the saved location, with compatibility for older links in descriptions. */
export function propertyLocationUrl(property: Pick<PropertyDTO, "location" | "description">): string | null {
  const saved = property.location?.mapUrl?.trim();
  if (saved && isGoogleMapsUrl(saved)) return saved;
  const links = property.description.match(/https:\/\/[^\s<>"']+/g) ?? [];
  for (const link of links) {
    const cleaned = link.replace(/[)\]،.,;]+$/, "");
    if (isGoogleMapsUrl(cleaned)) return cleaned;
  }
  const address = [property.location?.address, property.location?.district, property.location?.city]
    .map((part) => part?.trim()).filter(Boolean).join(", ");
  return address ? `https://www.google.com/maps?q=${encodeURIComponent(address)}` : null;
}

export function propertyShareMessage(title: string, propertyUrl: string, locationUrl: string | null, locationLabel: string): string {
  return [title, propertyUrl, locationUrl ? `\n📍 ${locationLabel}\n${locationUrl}` : ""].filter(Boolean).join("\n");
}

export function whatsappRecipient(value: string): string | null {
  const digits = value.trim().replace(/[\s()+-]/g, "");
  // International number, including country code. Never infer a country.
  return /^[1-9]\d{7,14}$/.test(digits) ? `${digits}@c.us` : null;
}

/** Default country code for the WhatsApp recipient fields (Saudi Arabia). */
export const DEFAULT_COUNTRY_CODE = "+966";

/**
 * Apply the default country code to a typed recipient number before it is
 * validated: a trunk 0 after the code (+96605…) or a local number (05…,
 * 5…) is rewritten to the international form (+9665…). A full international
 * number is left untouched.
 */
export function normalizeRecipientPhone(value: string): string {
  const digits = value.trim().replace(/[\s()+-]/g, "");
  if (!digits) return value.trim();
  if (digits.startsWith("9660")) return `+966${digits.slice(4)}`;
  if (digits.startsWith("0")) return `+966${digits.slice(1)}`;
  if (/^5\d{8}$/.test(digits)) return `+966${digits}`;
  return value.trim();
}

/**
 * Who may send a listing from the office WhatsApp account: staff roles,
 * project managers only for build listings, and only public listings.
 * Used by the property page and the quick view — one rule, one place.
 */
export function canSendViaOffice(role: string | undefined, category: PropertyDTO["category"], visibility: PropertyDTO["visibility"]): boolean {
  return Boolean(role && ["admin", "real_estate_officer", "project_manager"].includes(role) &&
    (role !== "project_manager" || category === "build") && visibility === "public");
}

