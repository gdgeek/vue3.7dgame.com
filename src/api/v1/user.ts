import { v4 as uuidv4 } from "uuid";
import type { AxiosError } from "axios";
import env from "@/environment";
import request from "@/utils/request";
import qs from "querystringify";
import { UserInfoReturnType } from "../user/model";

export type userCreationData = {
  pictureCount: number;
  polygenCount: number;
  videoCount: number;
  postCount: number;
  likeCount: number;
  verseCount: number;
};

type ProfileWriteErrorBody = {
  code?: string;
  message?: string;
};

export const getUserCreation = () => {
  const query = {
    expand:
      "pictureCount,videoCount,polygenCount,postCount,likeCount, verseCount",
  };
  return request<userCreationData>({
    url: `/v1/user/creation${qs.stringify(query, true)}`,
    method: "get",
  });
};

export const putUserData = async (data: unknown) => {
  const config = {
    url: "/v1/user/update",
    method: "put",
    data,
    headers: { "Idempotency-Key": uuidv4() },
  };
  if (env.authApi) {
    try {
      return await request<UserInfoReturnType>({
        ...config,
        baseURL: env.authApi,
        skipErrorMessage: true,
      });
    } catch (error) {
      // Switch routes only when Identity explicitly did not execute this write.
      if (!shouldFallbackToLegacyProfileWrite(error)) throw error;
    }
  }
  return request<UserInfoReturnType>(config);
};

function shouldFallbackToLegacyProfileWrite(error: unknown): boolean {
  const axiosError = error as AxiosError;
  const response = axiosError.response;

  if (response?.status !== 404) return false;
  const body = response.data as ProfileWriteErrorBody | null;
  return (
    body?.code === "PROFILE_WRITE_DISABLED" ||
    body?.code === "PROFILE_WRITE_UNSUPPORTED_MODE" ||
    (!body?.code && body?.message === "Cannot PUT /v1/user/update")
  );
}

export const info = () => {
  return request<UserInfoReturnType>({
    url: `/v1/user/info`,
    method: "get",
  });
};
