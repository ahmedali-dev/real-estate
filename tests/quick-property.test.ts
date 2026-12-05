import test from "node:test";
import assert from "node:assert/strict";
import { quickPropertySchema } from "../lib/validations/quick-property";
import { signVideo } from "../lib/local-video";

test("quick edits allow removing optional values without requiring the full listing", () => {
  assert.equal(quickPropertySchema.safeParse({ price: null, tiktokUrl: "", mapUrl: "" }).success, true);
  assert.deepEqual(quickPropertySchema.parse({ status: "rented" }), { status: "rented" });
});
test("quick edits reject unrelated fields and invalid prices and links", () => {
  for (const input of [{}, { title: "Unexpected change" }, { price: -1 }, { price: 0 }, { tiktokUrl: "https://tiktok.com.evil.example/video/1" }, { mapUrl: "https://example.com" }]) {
    assert.equal(quickPropertySchema.safeParse(input).success, false);
  }
});
test("quick description edits enforce the same limits as full editing", () => {
  assert.deepEqual(quickPropertySchema.parse({description:"  A complete property description.  "}), {description:"A complete property description."});
  for (const description of ["", "short", "x".repeat(5001)]) assert.equal(quickPropertySchema.safeParse({description}).success, false);
});

test("quick owner edits validate contact fields and allow explicit removal",()=>{
 assert.deepEqual(quickPropertySchema.parse({owner:{name:" Owner name ",phone:"0551234567",email:"owner@example.com",notes:"Contact note"}}),{owner:{name:"Owner name",phone:"0551234567",email:"owner@example.com",notes:"Contact note"}});
 assert.deepEqual(quickPropertySchema.parse({owner:null}),{owner:null});
 for(const owner of [{name:"A",phone:"0551234567"},{name:"Owner",phone:"1"},{name:"Owner",phone:"0551234567",email:"invalid"},{name:"Owner",phone:"0551234567",role:"admin"}])assert.equal(quickPropertySchema.safeParse({owner}).success,false);
});

test("quick video edits accept a signed completion receipt and allow detaching", () => {
  const previous = process.env.NEXTAUTH_SECRET; process.env.NEXTAUTH_SECRET = "quick-video-test";
  try {
    const receipt = signVideo({ kind: "complete", uploadId: "a".repeat(32), backend: "b".repeat(64), filename: "tour.mp4", size: 100 });
    assert.equal(quickPropertySchema.safeParse({ localVideo: receipt }).success, true);
    assert.equal(quickPropertySchema.safeParse({ localVideo: null }).success, true);
    assert.equal(quickPropertySchema.safeParse({ localVideo: "fake" }).success, false);
    // The legacy storedAs-only shape cannot be saved from the quick view
    // either: nothing can play, send or delete it.
    assert.equal(quickPropertySchema.safeParse({ localVideo: signVideo({ kind: "complete", storedAs: "video-id.mp4", filename: "tour.mp4", size: 100 }) }).success, false);
  } finally { if (previous === undefined) delete process.env.NEXTAUTH_SECRET; else process.env.NEXTAUTH_SECRET = previous; }
});
