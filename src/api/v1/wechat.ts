import request from "@/utils/request";
import type {
  WechatLoginRequest,
  WechatLoginResponse,
  WechatLinkRequest,
  WechatLinkResponse,
} from "./types/wechat";

export const login = (data: WechatLoginRequest) => {
  return request<WechatLoginResponse>({
    url: `/v1/wechat/login`,
    method: "post",
    data,
  });
};
export const link = (data: WechatLinkRequest) => {
  return request<WechatLinkResponse>({
    url: `/v1/wechat/link`,
    method: "post",
    data,
  });
};
