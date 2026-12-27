import { html, svg, type TemplateResult } from "lit";
import type { Size } from "./display-shape";
import { uprightPlacement } from "./sent-picture";
import * as api from "./studio-api";
import type { HomeAssistant, SentPicture } from "./types";

/** The picture of an earlier send that is loaded, and the size it has. */
export type LoadedPicture = SentPicture & Size;

/** Loads a picture that the backend answered, and adds the size it has. */
export const withSize = async <Answer extends { picture: string }>(
  answer: Answer
): Promise<Answer & Size> => {
  const image = new Image();
  image.src = answer.picture;
  await image.decode();
  const { naturalWidth: width, naturalHeight: height } = image;
  return { ...answer, width, height };
};

/** Gets the picture of an earlier send, as the display got it. */
export const loadSentPicture = async (
  hass: HomeAssistant,
  deviceId: string,
  sendId: string,
  isSmall = false
): Promise<LoadedPicture> =>
  withSize(await api.sentPicture(hass, deviceId, sendId, isSmall));

/** Draws it turned back, so that it is upright whatever way the display hangs. */
export const renderUpright = (
  shown: Pick<LoadedPicture, "picture" | "rotation" | keyof Size>,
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
