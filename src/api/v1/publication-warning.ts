import { validRevision } from "./write-contract";
import type { ResourceInfoWarning } from "@/utils/confirmResourceInfo";

type InfoWarning = {
  confirmationKey: string;
  warnings: ResourceInfoWarning[];
};

export const publicationWarning = (error: unknown): InfoWarning | null => {
  const response = (
    error as { response?: { status: number; data?: Record<string, unknown> } }
  )?.response;
  const data = response?.data;
  if (
    response?.status !== 422 ||
    data?.code !== "resource_info_confirmation_required" ||
    !validRevision(data.confirmationKey) ||
    !Array.isArray(data.warnings) ||
    !data.warnings.length ||
    !data.warnings.every(
      (item) =>
        Number.isSafeInteger(item?.resourceId) &&
        item.resourceId > 0 &&
        Number.isSafeInteger(item.entityId) &&
        item.entityId > 0 &&
        typeof item.name === "string" &&
        typeof item.type === "string" &&
        ["duration", "size", "bounds", "info"].includes(item.reason)
    )
  )
    return null;
  return { confirmationKey: data.confirmationKey, warnings: data.warnings };
};
