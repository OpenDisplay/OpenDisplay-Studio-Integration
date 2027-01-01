import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PHOTO_BYTES, photoName, preparePhoto } from "./photo-file";

const STARTS = {
  jpg: "\xff\xd8\xff\xe0",
  png: "\x89PNG\r\n\x1a\n",
  gif: "GIF89a",
  bmp: "BM\x00\x00",
  webp: "RIFF\x10\x00\x00\x00WEBP",
  heic: "\x00\x00\x00\x18ftypheic",
};

const fileWith = (start: string, name = "image.jpg", size = 20): File => {
  const bytes = new Uint8Array(size);
  bytes.set([...start].map((sign) => sign.charCodeAt(0)));
  return new File([bytes], name);
};

describe("photoName", () => {
  it("keeps what Home Assistant and an address can take of a name", () => {
    const named = (name: string) => photoName(name, "jpg", "0123abcd-rest");

    expect(named("image.jpg")).toBe("image-0123abcd.jpg");
    expect(named("Müller 100% (2).tar.png")).toBe(
      "Müller-100-2-tar-0123abcd.jpg"
    );
    expect(named("../../~/etc\\pass?wd#.jpg")).toBe("etc-pass-wd-0123abcd.jpg");
    expect(named("….jpg")).toBe("photo-0123abcd.jpg");
    expect(
      new TextEncoder().encode(named("𠀀".repeat(300))).length
    ).toBeLessThan(255);
  });
});

describe("preparePhoto", () => {
  // Node has no pictures. Whether one can be read is a question for the browser tests.
  beforeEach(() => {
    vi.stubGlobal("createImageBitmap", async () => ({
      close: () => undefined,
    }));
  });

  it.each([
    ["jpg", "image/jpeg"],
    ["png", "image/png"],
    ["gif", "image/gif"],
    ["bmp", "image/bmp"],
    ["webp", "image/webp"],
  ] as const)("knows a %s by what is in it", async (extension, type) => {
    const photo = await preparePhoto(
      fileWith(STARTS[extension], "holiday.heic")
    );

    if (!(photo instanceof File)) throw new Error(photo);
    expect(photo.type).toBe(type);
    expect(photo.name).toMatch(new RegExp(`^holiday-\\w{8}\\.${extension}$`));
    expect(photo.size).toBe(20);
  });

  it("says why it cannot send a file", async () => {
    const tooLarge = fileWith(STARTS.jpg, "a.jpg", MAX_PHOTO_BYTES + 1);
    const largest = fileWith(STARTS.jpg, "a.jpg", MAX_PHOTO_BYTES);
    const folder = fileWith("");
    folder.slice = () => {
      throw new DOMException("a folder", "NotFoundError");
    };

    expect(await preparePhoto(tooLarge)).toBe("tooLarge");
    expect(await preparePhoto(largest)).toBeInstanceOf(File);
    // A phone or a user can call it a JPEG all the same.
    expect(await preparePhoto(fileWith(STARTS.heic, "a.jpg"))).toBe("heic");
    expect(await preparePhoto(fileWith("<svg xmlns=", "a.png"))).toBe(
      "notAPhoto"
    );
    expect(await preparePhoto(folder)).toBe("unreadable");
  });
});
