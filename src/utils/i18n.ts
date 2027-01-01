// translate router.meta.title, be used in breadcrumb sidebar tagsview
import i18n from "@/lang/index";

export function translateRouteTitle(title: string | undefined): string {
  if (!title) return "";
  const key = title.startsWith("sidebar.") ? title : "route." + title;
  return i18n.global.te(key) ? i18n.global.t(key) : title;
}
