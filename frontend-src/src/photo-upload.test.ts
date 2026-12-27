import { beforeEach, describe, expect, it, vi } from "vitest";
import { PhotoUpload } from "./photo-upload";
import type { HomeAssistant } from "./types";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const photo = (name = "image.jpg"): File => new File([JPEG], name);
const folder = (name: string) => ({
  media_content_id: `media-source://media_source/${name}/.`,
  title: name,
});
const severalFolders = {
  media_content_id: "media-source://media_source",
  title: "My media",
  children: [folder("nas"), folder("local")],
};

interface Server {
  media?: () => object;
  upload?: (init: RequestInit) => Response | Promise<Response>;
}

/** Home Assistant answers with the folder it was given and the name of the file. */
const store = ({ body }: RequestInit): Response => {
  if (!(body instanceof FormData)) throw new Error("no form");
  const file = body.get("file") as File;
  return Response.json({
    media_content_id: `${String(body.get("media_content_id"))}/${file.name}`,
  });
};

const uploader = ({
  media = () => folder("local"),
  upload = store,
}: Server) => {
  const warnings: string[] = [];
  const work = new PhotoUpload({
    hass: () =>
      ({
        callWS: async () => media(),
        fetchWithAuth: async (_: string, init: RequestInit) => upload(init),
      }) as unknown as HomeAssistant,
    warn: (text) => warnings.push(text),
    changed: () => undefined,
  });
  return { work, warnings };
};

describe("PhotoUpload", () => {
  beforeEach(() => {
    vi.stubGlobal("createImageBitmap", async () => ({
      close: () => undefined,
    }));
  });

  it.each([
    ["the only folder", folder("pictures"), "/media/pictures", "My media / "],
    ["the first of several", severalFolders, "/media/nas", "My media / nas / "],
  ])("saves in %s", async (_, media, path, place) => {
    const { work, warnings } = uploader({ media: () => media });
    let used = "";

    await work.send([photo()], (picture) => {
      used = picture;
      return true;
    });

    expect(used).toMatch(
      new RegExp(`^${path}/opendisplay_studio/image-\\w{8}\\.jpg$`)
    );
    expect(work.news).toContain(`${place}opendisplay_studio.`);
    expect(warnings).toEqual([]);
    expect(work.name).toBe("");
  });

  const failingWith = (status: number): Server => ({
    upload: () => new Response(null, { status }),
  });
  it.each<[string, Server, string]>([
    [
      "there is no media folder",
      {
        media: () => {
          throw { code: "browse_media_failed", message: "no directory" };
        },
      },
      "every folder under “media_dirs”",
    ],
    [
      "the login is over, or the user may not",
      failingWith(401),
      "Sign in again",
    ],
    ["a proxy takes less", failingWith(413), "too large for the way"],
    ["the disk is full", failingWith(500), "could not save the photo"],
    ["something else is wrong", failingWith(400), "error 400"],
    [
      "the connection breaks",
      { upload: () => Promise.reject(new TypeError("Failed to fetch")) },
      "“image.jpg” could not be uploaded. Check the connection",
    ],
    [
      "another server would get the photo",
      {
        // As a browser does with an answer that leads to another address.
        upload: (init) =>
          init.redirect === "error"
            ? Promise.reject(new TypeError("Failed to fetch"))
            : store(init),
      },
      "could not be uploaded",
    ],
    [
      "the answer names another picture",
      {
        upload: () =>
          Response.json({
            media_content_id: "https://elsewhere.example/a.jpg",
          }),
      },
      "could not be uploaded",
    ],
  ])("says in words that %s", async (_, server, words) => {
    const { work, warnings } = uploader(server);

    await work.send([photo()], () => {
      throw new Error("nothing was saved");
    });

    expect(warnings).toEqual([expect.stringContaining(words)]);
    expect(work.news).toBe("");
    expect(work.name).toBe("");
  });

  it("takes one photo at a time, and none after it was cancelled", async () => {
    const answers: Array<() => void> = [];
    const { work, warnings } = uploader({
      upload: async (init) => {
        await new Promise<void>((resolve) => answers.push(resolve));
        return store(init);
      },
    });
    const used: string[] = [];
    const use = (picture: string) => used.push(picture) > 0;

    const first = work.send([photo("first.jpg")], use);
    await work.send([photo("second.jpg")], use);
    expect(warnings).toEqual([expect.stringContaining("“first.jpg”")]);
    await expect.poll(() => answers.length).toBe(1);
    expect(work.stop()).toBe(true);
    // The answer was on its way already.
    answers[0]();
    await first;

    expect(used).toEqual([]);
    expect(work.news).toContain("The upload was stopped");
    expect(warnings).toHaveLength(1);
  });
});
