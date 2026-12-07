import { describe, expect, it } from "vitest";
import { pathFromLink } from "./index";

describe("pathFromLink", () => {
  it("maps invite and account links into the app", () => {
    expect(pathFromLink("https://fairshare.app/join/abc123")).toBe(
      "/join/abc123"
    );
    expect(pathFromLink("fairshare://join/abc123")).toBe("/join/abc123");
    expect(pathFromLink("https://fairshare.app/reset-password?token=t1")).toBe(
      "/reset-password?token=t1"
    );
  });

  it("ignores anything else", () => {
    expect(pathFromLink("https://fairshare.app/admin")).toBeNull();
    expect(pathFromLink("not a url")).toBeNull();
    expect(pathFromLink("fairshare://joined")).toBeNull();
  });
});
