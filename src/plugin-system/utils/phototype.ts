export const PHOTOTYPE_PLUGIN_ID = "phototype";
export const PHOTOTYPE_PATH = `/plugins/${PHOTOTYPE_PLUGIN_ID}`;
export const PHOTOTYPE_CAPABILITY = "platform.phototypes.manage";

/** Keep legacy phototype bookmarks inside the registered plugin origin. */
export function phototypeLocation(
  page: "list" | "edit" = "list",
  id?: string | null
) {
  const pluginUrl =
    page === "edit"
      ? `/prefabs/edit${id ? `?${new URLSearchParams({ id }).toString()}` : ""}`
      : "/prefabs";

  return {
    path: PHOTOTYPE_PATH,
    query: { pluginUrl },
  };
}
