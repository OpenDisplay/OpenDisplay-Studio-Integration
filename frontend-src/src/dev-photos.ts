import { refusal } from "./dev-refusal";
import type { CheckedDrawing, Dashboard, SmallPicture } from "./types";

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

/** A picture of that size with lines at every tenth, so that one sees which part is shown. */
const linedPicture = (width: number, height: number): string => {
  const lines = Array.from({ length: 9 }, (_, index) => {
    const x = ((index + 1) * width) / 10;
    const y = ((index + 1) * height) / 10;
    return `<path d="M${x} 0V${height}M0 ${y}H${width}"/>`;
  });
  const sun = `<circle cx="${width / 4}" cy="${height / 3}" r="${height / 6}" fill="gold"/>`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<rect width="100%" height="100%" fill="skyblue"/>${sun}` +
    `<rect y="70%" width="100%" height="30%" fill="seagreen"/>` +
    `<g stroke="white" stroke-width="4">${lines.join("")}</g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};

/** The backend answers with a PNG, whatever a drawing is made of. */
const pngPicture = (width: number, height: number): string => {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width, height });
  const context = canvas.getContext("2d");
  if (context) context.fillStyle = "steelblue";
  context?.fillRect(width / 10, height / 10, width * 0.8, height * 0.8);
  return canvas.toDataURL("image/png");
};

/** Home Assistant's local media: it keeps one file for each name, as the real one does. */
export class MockPhotos {
  /** The names of the media folders in `configuration.yaml`. */
  public folders = ["local"];
  /** With another status than 200 every upload fails with it. */
  public status = 200;
  /** Why no photo can be loaded for the dialog that chooses its part. */
  public previewFailure = "";
  public previewSize = { width: 1200, height: 800 };
  /** How many characters a picture has that is kept in a dashboard. */
  public embeddedLength = 48_000;
  /** The code with which every SVG drawing is refused. */
  public drawingRefusal = "";
  public ignored: CheckedDrawing["ignored"] = [];
  private heldPreviews?: Array<() => void>;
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

  /** The photos for the dialog wait until they are released. */
  public readonly holdPreviews = (): void => {
    this.heldPreviews = [];
  };

  public readonly releasePreviews = (): void => {
    for (const goOn of this.heldPreviews ?? []) goOn();
    this.heldPreviews = undefined;
  };

  public async preview(): Promise<SmallPicture> {
    const { heldPreviews } = this;
    if (heldPreviews) {
      await new Promise<void>((resolve) => heldPreviews.push(resolve));
    }
    if (this.previewFailure) throw refusal("image_failed", this.previewFailure);
    const { width, height } = this.previewSize;
    return { picture: linedPicture(width, height), width, height };
  }

  /** Pictures that are to be kept in a dashboard wait like those for the dialog. */
  public async embed(left: number): Promise<{ url: string }> {
    await this.preview();
    if (this.embeddedLength > left) {
      throw refusal("image_too_large", "the picture is too large");
    }
    return { url: "data:image/webp;base64,".padEnd(this.embeddedLength, "A") };
  }

  /** Checks nothing in an SVG drawing, and waits like the photos for the dialog. */
  public async check(text: string, left: number): Promise<CheckedDrawing> {
    if (this.drawingRefusal) throw refusal(this.drawingRefusal, "refused");
    const { width, height } = await this.preview();
    const picture = pngPicture(width, height);
    const bytes = String.fromCharCode(...new TextEncoder().encode(text));
    const url = `data:image/svg+xml;base64,${btoa(bytes)}`;
    if (url.length > left) throw refusal("image_too_large", "too large");
    return { picture, width, height, url, ignored: this.ignored };
  }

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
