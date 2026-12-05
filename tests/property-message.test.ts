import assert from "node:assert/strict";
import { test } from "node:test";
import { propertyVideoServerCaption } from "../lib/property-message";
import type { PropertyDTO } from "../types/property";

const property: PropertyDTO = {
  _id: "abc", title: "Apartment 12", description: "Spacious apartment with a balcony.", category: "apartment", listingType: "rent",
  price: 2500, rentalPeriod: "monthly", status: "available", visibility: "public",
  location: { mapUrl: "https://maps.app.goo.gl/example" }, units: [], images: [], createdAt: "", updatedAt: "",
  owner: { name: "Private owner", phone: "private" }, tenant: { name: "Private tenant" },
};

test("video-server caption carries title, price, description and link", () => {
  const caption = propertyVideoServerCaption(property, "https://example.com", "en");
  assert.match(caption, /\*Apartment 12\*/);
  assert.match(caption, /Spacious apartment with a balcony\./);
  assert.match(caption, /https:\/\/example\.com\/properties\/abc/);
  assert.ok(caption.length <= 1024);
});

test("video-server caption without a description is just title, price and link", () => {
  const caption = propertyVideoServerCaption({ ...property, description: "   " }, "https://example.com", "en");
  assert.equal(caption.split("\n").length, 3);
  assert.match(caption, /https:\/\/example\.com\/properties\/abc/);
  assert.ok(caption.length <= 1024);
});

test("video-server caption cuts a long description to fit 1024 characters at a word boundary", () => {
  const listing = { ...property, description: "Word ".repeat(500) };
  const caption = propertyVideoServerCaption(listing, "https://example.com", "en");
  assert.ok(caption.length <= 1024);
  assert.match(caption, /\*Apartment 12\*/);
  assert.match(caption, /https:\/\/example\.com\/properties\/abc/);
  // Layout is title, price, blank line, description, blank line, link.
  const descriptionPart = caption.split("\n\n")[1] || "";
  assert.equal(descriptionPart.endsWith("Word"), true);
});
