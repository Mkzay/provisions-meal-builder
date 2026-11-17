import { describe, expect, it } from "vitest";
import { getSessionAccount, getSessionOwner } from "@/lib/owner-authorization";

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

  it("builds the account from the session's user id and owner name", () => {
    expect(getSessionAccount({ user: { id: "12", ownerName: "Esther" } })).toEqual({ userId: 12, ownerName: "Esther" });
  });

  it("refuses a session with no usable numeric user id", () => {
    for (const id of [undefined, null, "", "abc", "0", "-1", "1.5", "1e3"]) {
      expect(getSessionAccount({ user: { id, ownerName: "Esther" } })).toBeNull();
    }
    expect(getSessionAccount({ user: { id: "12", ownerName: " " } })).toBeNull();
    expect(getSessionAccount(null)).toBeNull();
  });
});
