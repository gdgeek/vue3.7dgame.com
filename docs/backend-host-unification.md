# 双后端 Host 与分流说明

更新日期：2026-09-12。本文件原先提出“统一 Host 后才能负载均衡”，该方案已被当前实现替代。

## 当前实现

`docker-entrypoint.sh` 已用 `split_clients` 和 `map` 实现多后端加权分流，并按选中的 URL 动态设置 Host：

- 正常请求：`proxy_pass $api_backend_url`，`proxy_set_header Host $api_backend_host`。
- 故障切换：`proxy_pass $api_fb_url`，`proxy_set_header Host $api_fb_host`。
- 默认从 `APP_API_N_URL` 提取 Host；需要时可显式设置 `APP_API_N_HOST`。
- 主请求和 failover 均启用 `proxy_ssl_server_name on`。

因此当前双后端不要求 `api.xrteeth.com` 接受 `api.tmrpp.com` 的 Host，反向也一样。旧文档要求修改后端 `server_name`、统一证书和 Host 的步骤不再是当前部署前提。CORS 的 Origin 应对应实际浏览器来源，而非按后端名称互相添加。

## 地址与配置

业务 API 的生产 Compose 示例为 `https://api.xrteeth.com` 和 `https://api.tmrpp.com`。管理入口分别是 <https://port.xrteeth.com/> 与 <https://port.tmrpp.com/>；不要将管理入口配置到 API 池。

完整的权重、状态码与一次 failover 语义见 [部署指南](deployment-guide.md)；超级项目管理入口见 [部署拓扑](../../docs/deployment-topology.md)。

## 核验边界

此结论来自仓库的生成脚本，不表示已读取线上 Nginx 配置。部署时核对实际容器生成的 URL/Host 映射、两侧独立健康状态及镜像版本；历史“交叉 Host 返回 404”的记录不能作为当前线上测试结果。
