# 部署与运行指南

## 部署管理入口

主前端由 <https://port.f.01xr.com/> 管理；双后端分别由 <https://port.b0.01xr.com/> 和 <https://port.b1.01xr.com/> 管理；插件由 <https://port.7dgame.com/> 管理。`port.*` 是 Portainer 管理入口，不是主站、API 或 iframe 业务地址。超级项目中的统一索引见 [部署拓扑](../../docs/deployment-topology.md)。

## 架构概览

本项目是一个 Vue 3 + Vite 前端应用，生产环境使用 Nginx 托管静态文件并提供反向代理。

主 API（`/api/`）采用 Nginx 多后端加权分流与 failover：`split_clients` 按请求分流，`map` 动态选择 URL 与 Host，失败时尝试环形下一后端一次。后端数量与权重通过编号环境变量配置。域名白牌信息不再请求域名信息后端，改为读取 `public/config/domains/*.json` 静态文件。

```text
浏览器
├─ /api/*            → Nginx 加权分流与 failover → xrteeth / tmrpp
├─ /api-auth/*       → Identity 认证服务
├─ /api-config/*     → system-admin 配置服务
├─ /config/domains/* → 白牌静态 JSON
├─ /api-doc/*        → WordPress 文档 API
└─ 其他静态资源      → dist 文件
```

---

## 1. 本地开发

### 前置条件

- Node.js 24.x（`>=24.0.0 <25`，见 `package.json`）
- pnpm 9.15.0（项目强制使用 pnpm）

### 启动步骤

```bash
# 安装依赖
pnpm install

# 启动开发服务器（默认端口 3001）
pnpm dev
```

### 环境变量

本地开发读取 `.env.development`，主业务 API 地址通过 `VITE_APP_API_URL` 读取；宿主配置接口仍走 Vite 的 `/api-config` 代理：

| 变量 | 说明 | 默认值 |
|------|------|--------|
| `VITE_APP_API_URL` | 主 API 地址 | `http://localhost:8081` |
| `VITE_APP_BLOCKLY_URL` | Blockly 编辑器地址 | `http://localhost:3000/` |
| `VITE_APP_EDITOR_URL` | 3D 场景编辑器地址 | `http://localhost:3002/` |
| `VITE_APP_DOC_API` | 文档 API | `https://hololens2.cn/wp-json/wp/v2/` |
| `VITE_MOCK_DEV_SERVER` | 是否启用 Mock | `false` |

本地开发时，主业务请求使用 `VITE_APP_API_URL` 指定的后端，不经过生产 Nginx；宿主配置 API 使用 `/api-config/api`，代理目标由 `VITE_APP_CONFIG_API_URL` 设置，通常为本地 `http://localhost:8088`。

---

## 2. Docker Compose 生产部署

### 构建并启动

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

### 环境变量配置

在 `docker-compose.prod.yml` 的 `environment` 中配置运行时变量：

```yaml
environment:
  # 业务 API 地址，不能填 port.* 管理入口
  - APP_API_1_URL=https://api.xrteeth.com
  - APP_API_2_URL=https://api.tmrpp.com

  # system-admin 后端 origin，不要附加 /api
  - APP_CONFIG_1_URL=http://system-admin-backend:8088

  # 编辑器 iframe 地址，运行时写入 /__env.js
  - APP_BLOCKLY_URL=https://blockly.bujiaban.com
  - APP_EDITOR_URL=https://editor.bujiaban.com

  # 文档 API 上游（使用文档功能时设置）
  - APP_DOC_API_URL=https://hololens2.cn/wp-json/wp/v2
```

### 多后端加权分流与 Failover

`docker-entrypoint.sh` 连续读取 `APP_API_N_URL`（N 从 1 开始，编号不可跳号），并生成以下配置：

1. 单后端时生成普通反向代理；多后端通过 `split_clients "$request_id"` 选择请求后端。
2. `APP_API_N_WEIGHT` 指定相对权重；全部未设置时平均分配，部分未设置时缺省权重为 1。
3. 用 `map` 同时映射 URL 和 Host，无需统一两个后端的 Host。
4. `/api/` 遇到 `502/503/504` 时，经 `@api_failover` 尝试环形下一后端一次。该 location 不继续串联重试；三个以上后端时也不会遍历整个池。
5. `/api-auth/` 读取 `APP_AUTH_N_URL`，采用相同机制；`/api-config/` 读取 `APP_CONFIG_N_URL`，切换状态码为 `401/502/503/504`。

例如将两个业务 API 按 60:40 分流：

```yaml
environment:
  - APP_API_1_URL=https://api.xrteeth.com
  - APP_API_1_WEIGHT=60
  - APP_API_2_URL=https://api.tmrpp.com
  - APP_API_2_WEIGHT=40
```

这描述当前代码生成的代理行为；实际在线权重、镜像与会话/数据一致性需要分别核验两个后端。不要将编号 1 理解为所有请求首先访问的主节点。

### 运行时配置注入机制

容器使用自定义 `docker-entrypoint.sh` 替代 nginx 官方镜像的 envsubst 机制：

1. 解析编号环境变量，动态生成 API/Auth/Config 的加权分流和 failover 配置
2. 对模板中的 `${APP_*}` 变量执行 envsubst 替换
3. 输出最终的 `/etc/nginx/conf.d/default.conf`
4. 生成 `/__env.js` 运行时配置和基础插件 `plugins.json`
5. 执行 `nginx -g 'daemon off;'`

### 健康检查

```yaml
healthcheck:
  test: ["CMD", "curl", "-f", "http://localhost/"]
  interval: 30s
  timeout: 10s
  retries: 3
  start_period: 10s
```

---

## 3. URL 路由策略

### 走 nginx 反向代理的路径（仅生产环境）

| 路径 | 代理目标 | 说明 |
|------|---------|------|
| `/api/*` | `APP_API_N_URL` | 加权分流 + 一次 failover |
| `/api-auth/*` | `APP_AUTH_N_URL` | Identity/认证服务，加权分流 + 一次 failover |
| `/api-config/*` | `APP_CONFIG_N_URL` | system-admin 配置服务，origin 不带路径 |
| `/webgl-preview/*` | `APP_UNITY_PREVIEW_UPSTREAM` | Unity WebGL 运行器同域代理 |
| `/api-doc/*` | `${APP_DOC_API_URL}` | WordPress 文档 API；镜像默认指向本机不可用端口 |

前端代码在生产环境中直接请求 `/api`、`/api-doc`，由 nginx 转发到实际后端。白牌域名信息直接读取 `/config/domains/{domain}.json` 或 `/config/domains/default.json` 静态文件，不再配置或调用 `APP_DOMAIN_N_URL`。跨端调用统一使用 Host 感知的 `/white-label/`，格式与字段约束见 [前端白牌 JSON 接入指南](./API_INTEGRATION_GUIDE.md)。

`src/environment.ts` 中的逻辑：

```typescript
api: import.meta.env.DEV ? import.meta.env.VITE_APP_API_URL : "/api",
doc: import.meta.env.DEV ? import.meta.env.VITE_APP_DOC_API : "/api-doc",
```

> `/api/` 生成的代理 location 包含 GEEK 自定义请求头和 WebSocket 支持。`/api-doc/` 始终在模板中；当前镜像的 `APP_DOC_API_URL` 默认值为 `http://127.0.0.1:65535`，前端生产 `environment.doc` 仍为 `/api-doc`。使用文档功能需要设置有效上游，不能将缺省配置理解为自动隐藏文档功能。

### 编辑器与插件运行时地址

| 容器环境变量 | 用途 | 生效方式 |
|------|------|------|
| `APP_BLOCKLY_URL` | Blockly iframe | `/__env.js` → `window.__ENV__.BLOCKLY_URL` |
| `APP_EDITOR_URL` | 3D 编辑器 iframe | `/__env.js` → `window.__ENV__.EDITOR_URL` |
| `APP_UNITY_PREVIEW_URL` | Unity WebGL 运行器 | `/__env.js`；可使用 `/webgl-preview/embed.html` |
| `APP_UNITY_PREVIEW_UPSTREAM` | WebGL 运行器代理目标 | Nginx 模板 |
| `PLUGIN_USER_MANAGEMENT_URL` | 用户管理插件入口 | 基础插件 `plugins.json` |
| `PLUGIN_SYSTEM_ADMIN_URL` | 系统管理插件入口 | 基础插件 `plugins.json` |

Blockly/Editor 优先采用运行时值，未设置时回退到构建时 `VITE_APP_BLOCKLY_URL` / `VITE_APP_EDITOR_URL`。修改容器环境变量后重新创建容器即可注入新值；修改构建时回退值仍需重新构建。

`docker-compose.prod.yml` 是部署示例：其中基础插件仍有 localhost 示例，Identity 地址也使用 `identity.d.*`。实际部署前必须核对并替换为同一环境的业务地址，不能直接认定为线上生产配置。

---

## 4. Dockerfile 说明

项目包含三个 Dockerfile：

| 文件 | 用途 | 构建命令 |
|------|------|---------|
| `Dockerfile` | 通用（含 dev 和 prod 两个 stage） | `pnpm run build` |
| `docker/production/Dockerfile` | 生产专用 | `pnpm run build` |
| `docker/staging/Dockerfile` | 预发布环境 | `pnpm run build:staging` |

三者的 nginx 阶段结构一致：

```dockerfile
FROM nginx:alpine
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
ENTRYPOINT ["/docker-entrypoint.sh"]
```

使用自定义 `docker-entrypoint.sh` 处理动态 API failover 配置生成和 envsubst 替换。

---

## 5. 快速参考

```bash
# 本地开发
pnpm dev

# 运行测试
pnpm test:run

# 生产构建
pnpm build

# Docker 生产部署
docker compose -f docker-compose.prod.yml up -d --build

# Docker 开发模式
docker compose -f docker-compose.dev.yml up

# 查看容器日志
docker logs vue3-prod -f
```

---

## 6. 发布后验证与常见误判

发布主前端时，CI/CD 全绿只代表代码通过检查并且 Docker 镜像构建推送成功，不代表 `www.bujiaban.com` 已经切换到新容器。应先在 `port.f.01xr.com` 核对实际镜像摘要/提交，再对照业务站点的入口 JS hash、页面版本与运行时配置；HTML 的 `Last-Modified` 仅作辅助证据。下面的域名是已有白牌站点示例，实际验证使用目标 stack 对应的业务域名。

```bash
curl -I 'https://www.bujiaban.com/?lang=zh-CN'
curl -L 'https://www.bujiaban.com/?lang=zh-CN' | rg 'index\.|__env'
```

如果 `Last-Modified` 仍是旧时间，或入口 JS hash 没变化，需要在生产环境拉取新镜像并重启 web 容器后再验证。

涉及 `homepage`、白牌域名配置、未登录跳转、公开首页挂载跳转时，必须参考 [首页自刷新问题复盘与防回归清单](./homepage-redirect-loop-runbook.md)。尤其注意：顶层 `homepage` 指向当前站点根路径时，可能和权限守卫形成循环；代码侧必须保留同站根路径防护，不能只依赖配置修正。
