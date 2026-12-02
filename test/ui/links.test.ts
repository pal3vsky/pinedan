import { describe, expect, it } from "bun:test";
import { relativePath, youtubeId } from "../../src/ui/links.ts";

describe("links.ts", () => {
  describe("relativePath", () => {
    it("climbs out of nested pages", () => {
      expect(relativePath("benslop/work/pax.html", "images/pax/a.jpg")).toBe("../../images/pax/a.jpg");
    });

    it("stays inside a shared folder", () => {
      expect(relativePath("benslop/work/pax.html", "benslop/work/delineate.html")).toBe("delineate.html");
    });

    it("works from the site root", () => {
      expect(relativePath("index.html", "images/pax/a.jpg")).toBe("images/pax/a.jpg");
    });
  });

  describe("youtubeId", () => {
    it.each([
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtu.be/dQw4w9WgXcQ?si=abc",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
      "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      "https://www.youtube.com/watch?list=x&v=dQw4w9WgXcQ",
    ])("reads the id from %s", (url) => {
      expect(youtubeId(url)).toBe("dQw4w9WgXcQ");
    });

    it("returns null for other links", () => {
      expect(youtubeId("https://vimeo.com/123")).toBeNull();
    });
  });
});
