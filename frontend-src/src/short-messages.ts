/** Whether this is the ID of a short message. It stands in the place of a dashboard ID. */
export const isMessage = (dashboardId: string | undefined): boolean =>
  dashboardId?.startsWith("message-") ?? false;
