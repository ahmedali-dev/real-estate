import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeRecipientPhone, propertyLocationUrl, propertyShareMessage, canSendViaOffice, whatsappRecipient } from "../lib/property-share";

test("office WhatsApp send is staff-only, builds-only for project managers, public-only", () => {
  // Admins and officers can send any public listing.
  for (const category of ["apartment", "land", "build"] as const) {
    assert.equal(canSendViaOffice("admin", category, "public"), true);
    assert.equal(canSendViaOffice("real_estate_officer", category, "public"), true);
  }
  // Project managers only for builds.
  assert.equal(canSendViaOffice("project_manager", "build", "public"), true);
  assert.equal(canSendViaOffice("project_manager", "apartment", "public"), false);
  assert.equal(canSendViaOffice("project_manager", "land", "public"), false);
  // Private listings can never be sent from the office account, for anyone.
  for (const role of ["admin", "real_estate_officer", "project_manager"]) {
    assert.equal(canSendViaOffice(role, "apartment", "private"), false);
  }
  // Signed-out visitors and other roles cannot send.
  assert.equal(canSendViaOffice(undefined, "apartment", "public"), false);
  assert.equal(canSendViaOffice("viewer", "apartment", "public"), false);
});

test("sharing includes the listing and its saved location URL", () => {
  const location = propertyLocationUrl({ description: "Spacious apartment", location: { mapUrl: "https://maps.app.goo.gl/example" } });
  assert.equal(location, "https://maps.app.goo.gl/example");
  assert.equal(propertyShareMessage("Apartment 104", "https://www.41real-estate.site/properties/123", location, "Location"), "Apartment 104\nhttps://www.41real-estate.site/properties/123\n\n📍 Location\nhttps://maps.app.goo.gl/example");
});

test("older descriptions with map links produce a location button", () => {
  assert.equal(propertyLocationUrl({ description: "Apartment https://maps.google.com/?q=25.905355,45.375950" }), "https://maps.google.com/?q=25.905355,45.375950");
  assert.equal(propertyLocationUrl({ description: "Location: https://maps.app.goo.gl/example)." }), "https://maps.app.goo.gl/example");
});

test("address-only listings have a maps search link; absent locations are omitted", () => {
  assert.equal(propertyLocationUrl({ description: "Apartment", location: { city: "Riyadh", district: "Al Waha" } }), "https://www.google.com/maps?q=Al%20Waha%2C%20Riyadh");
  assert.equal(propertyLocationUrl({ description: "https://evil.example/maps" }), null);
  assert.equal(propertyShareMessage("Apartment", "https://example.com/properties/1", null, "Location"), "Apartment\nhttps://example.com/properties/1");
});

test("default country code: local and trunk-zero numbers rewrite to +966", () => {
  assert.equal(normalizeRecipientPhone("+966554430357"), "+966554430357");
  assert.equal(normalizeRecipientPhone("+9660554430357"), "+966554430357");
  assert.equal(normalizeRecipientPhone("0554430357"), "+966554430357");
  assert.equal(normalizeRecipientPhone("554430357"), "+966554430357");
  assert.equal(normalizeRecipientPhone("+1 415 555 0132"), "+1 415 555 0132");
  assert.equal(normalizeRecipientPhone(""), "");
  // The rewritten forms all pass the recipient check.
  for (const typed of ["+9660554430357", "0554430357", "554430357"]) {
    assert.equal(whatsappRecipient(normalizeRecipientPhone(typed)), "966554430357@c.us");
  }
});
