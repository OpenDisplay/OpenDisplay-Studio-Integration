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

  /** The next photos are stored, but their answers wait until they are released. */
  public readonly hold = (): void => {
    this.isHeld = true;
  };

  public readonly release = (): void => {
    this.isHeld = false;
    for (const goOn of this.waiting.splice(0)) goOn();
  };

  public readonly waitingUploads = (): number => this.waiting.length;

  public readonly saved = (): string[] => [...this.files.keys()];

  public browse(mediaContentId: unknown): object {
    if (mediaContentId !== LOCAL_MEDIA) {
      throw refusal("browse_media_failed", "Unknown media source.");
    }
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
    if (path !== UPLOAD_ADDRESS) return undefined;
    if (init?.method !== "POST" || !(init.body instanceof FormData)) {
      return new Response(null, { status: 405 });
    }
    const folder = String(init.body.get("media_content_id"));
    const isKnown = this.folders.some((name) =>
      folder.startsWith(`${LOCAL_MEDIA}/${name}/`)
    );
    const file = init.body.get("file");
    const isPhoto = file instanceof File && file.type.startsWith("image/");
    if (!isKnown || !isPhoto) {
      return new Response(null, { status: 400 });
    }
    const id = `${folder}/${file.name}`;
    if (this.status === 200) {
      const stored = id.replace(`${LOCAL_MEDIA}/`, "/media/");
      this.files.set(stored, await asAddress(file));
    }
    if (this.isHeld) await this.untilReleased(init.signal);
    return this.status === 200
      ? Response.json({ media_content_id: id })
      : new Response(null, { status: this.status });
  }

  private untilReleased(signal?: AbortSignal | null): Promise<void> {
    return new Promise((resolve, reject) => {
      this.waiting.push(resolve);
      signal?.addEventListener("abort", () => {
        this.waiting.splice(this.waiting.indexOf(resolve), 1);
        reject(new DOMException("aborted", "AbortError"));
      });
    });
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
