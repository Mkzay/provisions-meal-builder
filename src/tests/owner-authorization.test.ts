import { describe, expect, it } from "vitest";
import { getSessionOwner } from "@/lib/owner-authorization";

describe("owner authorization", () => {
  it("derives the owner from the authenticated session", () => {
    expect(getSessionOwner({ user: { ownerName: " Esther " } })).toBe("Esther");
    expect(getSessionOwner({ user: { name: "Mkzay" } })).toBe("Mkzay");
  });

  it("returns null when there is no usable owner", () => {
    expect(getSessionOwner(null)).toBeNull();
    expect(getSessionOwner(undefined)).toBeNull();
    expect(getSessionOwner({ user: null })).toBeNull();
    expect(getSessionOwner({ user: { ownerName: "   " } })).toBeNull();
  });
});
