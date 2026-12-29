import request from "@/utils/request";

export const getTags = (signal?: AbortSignal) => {
  return request({
    url: "/v1/tags",
    method: "get",
    ...(signal ? { signal } : {}),
  });
};
