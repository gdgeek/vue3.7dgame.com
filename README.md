# Mixed Reality Programming Platform - Frontend

混合现实编程平台前端项目，基于 Vue 3 + Vite 5 + TypeScript + Element Plus 构建。

## 技术栈

- Vue 3.5 + Composition API
- Vite 5
- TypeScript 5
- Element Plus
- Pinia 状态管理
- Vue Router
- Vue I18n（中文/英文/繁体中文/泰语/日语）
- Vitest 单元测试

## 运行环境与部署

Node.js 24.x（`>=24.0.0 <25`），pnpm 9.15.0。主前端部署管理入口为 <https://port.voxel.cn/>；API 使用 xrteeth/tmrpp 双后端，插件由 <https://port.7dgame.com/> 管理。`port.*` 是管理入口，业务地址及运行时变量见 [部署指南](docs/deployment-guide.md)。

## 快速开始

```bash
# 安装依赖
pnpm install

# 本地开发
pnpm run dev

# 构建生产版本
pnpm run build

# 运行测试
pnpm run test:run
```

## 多环境构建

```bash
pnpm run build              # 生产环境
pnpm run build:staging      # 预发布环境
pnpm run build:mrpp_com     # mrpp.com
pnpm run build:4mr_cn       # 4mr.cn
pnpm run build:01xr_com     # 01xr.com
pnpm run build:7dgame_com   # 7dgame.com
pnpm run build:1ucb_com     # 1ucb.com
pnpm run build:voxelparty_com # voxelparty.com
```

## 项目结构

```
src/
├── api/              # API 接口定义
│   ├── auth/         # 认证相关
│   ├── v1/           # v1 版本 API
│   └── ...
├── components/       # 公共组件
├── lang/             # 国际化文案
├── layout/           # 布局组件
├── router/           # 路由配置
├── services/         # 业务服务层
├── store/            # Pinia 状态管理
├── utils/            # 工具函数
├── views/            # 页面视图
└── typings/          # 类型声明
test/
└── unit/             # 单元测试
```

## Docker 部署

```bash
docker build -t mrpp-frontend .
docker run -p 80:80 \
  -e APP_API_1_URL=https://api.xrteeth.com \
  -e APP_API_2_URL=https://api.tmrpp.com \
  mrpp-frontend
# 上述仅配置业务 API；完整部署还需按部署指南配置认证、插件与配置服务。
```

## License

MIT
