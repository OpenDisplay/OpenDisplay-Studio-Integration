import { refusal } from "./dev-refusal";
import type { Dashboard } from "./types";

const UPLOAD_ADDRESS = "/api/media_source/local_source/upload";
const LOCAL_MEDIA = "media-source://media_source";

/** Reads a file as an address that a picture can have in it. */
const asAddress = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** Home Assistant's local media: it keeps one file for each name, as the real one does. */
export class MockPhotos {
  /** The names of the media folders in `configuration.yaml`. */
  public folders = ["local"];
  /** With another status than 200 every upload fails with it. */
  public status = 200;
  private readonly files = new Map<string, string>();
  private readonly waiting: Array<() => void> = [];
  private isHeld = false;

  /** Lets the next uploads wait until they are released. */
  public readonly hold = (): void => {
    this.isHeld = true;
  };

  public readonly release = (): void => {
    this.isHeld = false;
    for (const goOn of this.waiting.splice(0)) goOn();
  };

  public readonly waitingUploads = (): number => this.waiting.length;

  public readonly saved = (): string[] => [...this.files.keys()];

  public browse(): object {
    const folders = this.folders.map((name) => ({
      media_content_id: `${LOCAL_MEDIA}/${name}/.`,
      title: `${name} files`,
      children: [],
    }));
    if (folders.length === 0) {
      throw refusal("browse_media_failed", "Media directory does not exist.");
    }
    if (folders.length === 1) return folders[0];
    return { media_content_id: LOCAL_MEDIA, title: "", children: folders };
  }

  /** Answers an upload; another request is not for this. */
  public async answer(
    path: string,
    init?: RequestInit
  ): Promise<Response | undefined> {
    if (path !== UPLOAD_ADDRESS || !(init?.body instanceof FormData)) {
      return undefined;
    }
    const folder = init.body.get("media_content_id");
    const file = init.body.get("file");
    if (!(file instanceof File) || !file.type.startsWith("image/")) {
      return new Response(null, { status: 400 });
    }
    const address = await asAddress(file);
    if (this.isHeld) {
      await new Promise<void>((resolve, reject) => {
        this.waiting.push(resolve);
        init.signal?.addEventListener("abort", () => {
          this.waiting.splice(this.waiting.indexOf(resolve), 1);
          reject(new DOMException("aborted", "AbortError"));
        });
      });
    }
    if (this.status !== 200) {
      return new Response(null, { status: this.status });
    }
    const id = `${String(folder)}/${file.name}`;
    this.files.set(id.replace(`${LOCAL_MEDIA}/`, "/media/"), address);
    return Response.json({ media_content_id: id });
  }

  /** The uploaded photos on the display, as far as the harness goes. */
  public drawn({ items }: Dashboard): string {
    return items
      .flatMap((item) => {
        if (item.kind !== "primitive" || item.primitive.type !== "dlimg") {
          return [];
        }
        const { url, x, y, xsize, ysize } = item.primitive;
        const address = this.files.get(String(url));
        const box = `x="${x}" y="${y}" width="${xsize}" height="${ysize}"`;
        const fit = 'preserveAspectRatio="xMidYMid slice"';
        return address ? [`<image href="${address}" ${box} ${fit}/>`] : [];
      })
      .join("");
  }
}
