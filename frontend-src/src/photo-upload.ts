import { NOTICE_MS } from "./delivery-watch";
import { codeFrom } from "./error-message";
import { mediaReference } from "./image-source";
import { preparePhoto } from "./photo-file";
import { strings } from "./strings";
import type { HomeAssistant } from "./types";

/** Home Assistant's own upload, which makes the folder too. It takes no address inside `/media`. */
const UPLOAD_ADDRESS = "/api/media_source/local_source/upload";
const LOCAL_MEDIA = "media-source://media_source";
const LOCAL_FOLDER = /^media-source:\/\/media_source\/[^/]+/;
const PHOTO_FOLDER = "opendisplay_studio";

interface BrowsedMedia {
  media_content_id: string;
  title: string;
  children?: BrowsedMedia[];
}

/** A failure in words for the user. */
class PhotoFailure extends Error {}

interface SavedPhoto {
  /** What an Image element stores. */
  picture: string;
  /** Where the user finds it in Home Assistant. */
  place: string;
}

/** The first local media folder. Its name is the user's choice in `configuration.yaml`. */
const mediaFolder = async (
  hass: HomeAssistant
): Promise<{ id: string; title: string[] }> => {
  let root: BrowsedMedia;
  try {
    root = await hass.callWS<BrowsedMedia>({
      type: "media_source/browse_media",
      media_content_id: LOCAL_MEDIA,
    });
  } catch (error) {
    if (codeFrom(error) !== "browse_media_failed") throw error;
    throw new PhotoFailure(strings.photo.noMediaFolder);
  }
  // With only one folder, that one comes at once.
  const [own] = LOCAL_FOLDER.exec(root.media_content_id) ?? [];
  if (own) return { id: own, title: [] };
  const [first] = root.children ?? [];
  const [id] = LOCAL_FOLDER.exec(first?.media_content_id ?? "") ?? [];
  if (!id) throw new PhotoFailure(strings.photo.noMediaFolder);
  return { id, title: [first.title] };
};

const refusalFrom = (status: number): PhotoFailure => {
  const { notAllowed, tooLargeForServer, notStored, refused } = strings.photo;
  if (status === 401 || status === 403) return new PhotoFailure(notAllowed);
  if (status === 413) return new PhotoFailure(tooLargeForServer);
  if (status === 500) return new PhotoFailure(notStored);
  return new PhotoFailure(refused(String(status)));
};

/** Saves a photo in Home Assistant's media, under a name that no other file has. */
const savePhoto = async (
  hass: HomeAssistant,
  file: File,
  signal: AbortSignal
): Promise<SavedPhoto> => {
  const photo = await preparePhoto(file);
  if (typeof photo === "string") {
    throw new PhotoFailure(strings.photo.problems[photo](file.name));
  }
  const folder = await mediaFolder(hass);
  signal.throwIfAborted();
  const place = `${folder.id}/${PHOTO_FOLDER}`;
  const body = new FormData();
  body.append("media_content_id", place);
  body.append("file", photo);
  const response = await hass.fetchWithAuth?.(UPLOAD_ADDRESS, {
    method: "POST",
    body,
    signal,
    // Another server must not get the photo, nor say which picture Studio loads.
    redirect: "error",
  });
  if (!response?.ok) throw refusalFrom(response?.status ?? 0);
  const saved: { media_content_id: string } = await response.json();
  const address = `${place}/${photo.name}`;
  if (saved.media_content_id !== address) throw new Error("unexpected answer");
  return {
    picture: mediaReference(address) ?? address,
    // Home Assistant has this name in every language.
    place: ["My media", ...folder.title, PHOTO_FOLDER].join(" / "),
  };
};

/** Puts the picture where it was meant for. False if that place is not there any more. */
export type UsePhoto = (
  picture: string,
  isWanted: () => boolean
) => boolean | Promise<boolean>;

interface PhotoResult {
  text: string;
  isUsed?: boolean;
}

interface PhotoOwner {
  hass: () => HomeAssistant | undefined;
  /** Says what went wrong. */
  warn: (text: string) => void;
  changed: () => void;
}

/**
 * Uploads one photo at a time. It belongs to the shell, because the field or the element that it
 * was meant for can be gone when the answer comes.
 */
export class PhotoUpload {
  /** What became of the last photo, for a moment. */
  public news = "";
  private newsTimer?: ReturnType<typeof setTimeout>;
  private readonly owner: PhotoOwner;
  private running?: { name: string; stopper: AbortController };

  public constructor(owner: PhotoOwner) {
    this.owner = owner;
  }

  /** The name of the file that is on its way. */
  public get name(): string {
    return this.running?.name ?? "";
  }

  public async send(files: File[], use: UsePhoto): Promise<void> {
    const { owner } = this;
    const hass = owner.hass();
    const [file] = files;
    if (!file || !hass) return;
    if (this.running) {
      owner.warn(strings.photo.busy(this.name));
      return;
    }
    const stopper = new AbortController();
    const { signal } = stopper;
    this.running = { name: file.name, stopper };
    this.tell("");
    let result: PhotoResult;
    try {
      result = await this.saveAndUse(hass, files, use, signal);
    } finally {
      if (!signal.aborted) {
        this.running = undefined;
        owner.changed();
      }
    }
    if (signal.aborted) return;
    if (result.isUsed) this.tell(result.text);
    else owner.warn(result.text);
  }

  /** What became of the photo, in words. */
  private async saveAndUse(
    hass: HomeAssistant,
    [file, ...others]: File[],
    use: UsePhoto,
    signal: AbortSignal
  ): Promise<PhotoResult> {
    const { saved, savedOnly, onlyFirst, offline } = strings.photo;
    let photo: SavedPhoto;
    try {
      photo = await savePhoto(hass, file, signal);
    } catch (error) {
      const isKnown = error instanceof PhotoFailure;
      return { text: isKnown ? error.message : offline(file.name) };
    }
    if (signal.aborted) return { text: "" };
    const isUsed = await use(photo.picture, () => !signal.aborted);
    const { place } = photo;
    const text = isUsed ? saved(place) : savedOnly(file.name, place);
    return { isUsed, text: others.length > 0 ? `${text} ${onlyFirst}` : text };
  }

  /** Says it as long as every notice of Studio is there. */
  private tell(text: string): void {
    clearTimeout(this.newsTimer);
    this.news = text;
    if (text) this.newsTimer = setTimeout(() => this.closeNews(), NOTICE_MS);
    this.owner.changed();
  }

  public readonly closeNews = (): void => this.tell("");

  /** Cancels the upload, and says whether there was one. */
  public readonly stop = (): boolean => {
    if (!this.running) return false;
    this.running.stopper.abort();
    this.running = undefined;
    this.tell(strings.photo.stopped);
    return true;
  };
}
