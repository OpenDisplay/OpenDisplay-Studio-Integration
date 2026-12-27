import { loadProblem } from "./sent-picture";
import type { HomeAssistant, LastPicture } from "./types";
import { loadSentPicture, type LoadedPicture } from "./upright-picture";

interface Known {
  sendId: string;
  picture: Promise<LoadedPicture>;
}

/** The last pictures of the displays in both sizes, so that each is asked for only once. */
export class KeptPictures {
  private readonly known = new Map<string, Known>();

  /** Always the same answer for the same send. None if the backend has no picture of it. */
  public get(
    hass: HomeAssistant,
    deviceId: string,
    last: LastPicture | undefined,
    isSmall: boolean
  ): Promise<LoadedPicture> | undefined {
    const key = `${deviceId}/${isSmall}`;
    if (last?.picture !== "kept") {
      this.known.delete(key);
      return undefined;
    }
    const { sendId } = last;
    const known = this.known.get(key);
    if (known?.sendId === sendId) return known.picture;
    const picture = loadSentPicture(hass, deviceId, sendId, isSmall);
    this.known.set(key, { sendId, picture });
    picture.catch((error: unknown) => {
      const mayFollow = loadProblem(error).next === "again";
      if (mayFollow && this.known.get(key)?.picture === picture) {
        this.known.delete(key);
      }
    });
    return picture;
  }
}
