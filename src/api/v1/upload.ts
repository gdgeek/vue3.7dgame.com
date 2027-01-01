import request from "@/utils/request";

export const uploadFile = (data: FormData) => {
  return request({
    url: `/v1/upload/file`,
    method: "post",
    data,
    headers: { "Content-Type": "multipart/form-data" },
  });
};
