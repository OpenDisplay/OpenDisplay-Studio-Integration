import { html, svg, type TemplateResult } from "lit";
import { uprightPlacement } from "./sent-picture";
import * as api from "./studio-api";
import type { HomeAssistant, SentPicture } from "./types";

/** A picture that is loaded, and the size it has. */
export interface LoadedPicture extends SentPicture {
  width: number;
  height: number;
}

/** Gets the picture of an earlier send, as the display got it. */
export const loadSentPicture = async (
  hass: HomeAssistant,
  deviceId: string,
  sendId: string,
  isSmall = false
): Promise<LoadedPicture> => {
  const sent = await api.sentPicture(hass, deviceId, sendId, isSmall);
  const image = new Image();
  image.src = sent.picture;
  await image.decode();
  const { naturalWidth: width, naturalHeight: height } = image;
  return { ...sent, width, height };
};

/** Draws it turned back, so that it is upright whatever way the display hangs. */
export const renderUpright = (
  shown: LoadedPicture,
  label: string
): TemplateResult => {
  const { width, height, transform } = uprightPlacement(shown, shown.rotation);
  return html`
    <svg
      role="img"
      aria-label=${label}
      style=${`--shape: ${width / height}`}
      viewBox=${`0 0 ${width} ${height}`}
      width=${width}
    >
      ${svg`<image
        href=${shown.picture}
        width=${shown.width}
        height=${shown.height}
        transform=${transform}
      ></image>`}
    </svg>
  `;
};
