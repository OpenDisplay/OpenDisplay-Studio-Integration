/** Whether this is the ID of a short message. It stands in the place of a dashboard ID. */
export const isMessage = (dashboardId: string | undefined): boolean =>
  dashboardId?.startsWith("message-") ?? false;

/** Whether this is a test picture. It has no dashboard ID, and this instead of a name. */
export const isTestPicture = (
  dashboardId: string,
  dashboardName: string
): boolean => !dashboardId && dashboardName === "calibration_picture";
