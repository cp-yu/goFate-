# goFate!

结合 TRPG 规则与双阶 AI（快思考 Jev + 慢思考 LLM）的人生模拟分支游戏：个人意志与命运因果碰撞，历史不可逆沉淀，人生可分支续写。

## 运行要求

- Node.js 22+（开发环境实测 v22.23.1 / npm 10.9.8）
- 已配置 `.env`（复制 `.env.example` 后填写）

## 配置

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `PORT` / `HOST` | 服务端口与监听地址 | 3000 / 127.0.0.1 |
| `SAVE_DIR` | 人生存档目录 | `.data/saves` |
| `DATA_DIR` | 游戏规则、Seed、事件样例目录 | `data` |
| `WEB_DIST` | 浏览器构建产物目录 | `dist/web` |
| `TYPE_SAFE_API_URL` / `TYPE_SAFE_API_MODEL` / `TYPE_SAFE_API_KEY` | TypeSafe API（Jev 判断） | 缺失时判断功能明确报错 |
| `LLM_BASE_URL` / `LLM_MODEL` / `LLM_API_KEY` | Chat Completions 兼容端点（叙事与世界生成） | 缺失时生成功能明确报错 |

也兼容主机常见的别名键（`type_safe_api`、`type_safe_api_url`、`llm_api`、`llm_api_url`、`llm_model`）。端点 URL 只写到主机名时，适配器自动补全 `/v1/systemone` 与 `/v1/chat/completions`。

## 常用命令

```bash
npm install          # 安装依赖
npm run dev          # 并行启动服务端（node --watch）与 Vite 开发服务器
npm run build        # 构建浏览器产物与 Node 服务
npm start            # 启动生产服务（同源提供页面与 API）
npm test             # Vitest 行为测试
npm run typecheck    # TypeScript 类型检查
npm run test:e2e     # Playwright 浏览器测试（自动构建并启动受控服务）
npm run verify:providers  # 一次性真实模型验收（需已配置 .env）
```

## 数据与备份

- 人生存档为 `SAVE_DIR` 下的 JSON 文件（带格式版本），备份即复制文件。
- 运行数据与 `.env` 都不入版本控制；卸载程序不会删除玩家存档。

## 分享与边界

- 默认仅本机监听；开放访问需主机显式设置 `HOST=0.0.0.0` 并自行承担模型费用与公开风险。第一版存档公开可读、载入后独立续写，不是账号系统。
- 页面断开只停止新的自动轮次，服务端不因此终止世界生成任务；进程退出后进行中的世界任务不会自动恢复。
- 历史只读：回到过去的恢复点必须通过载入入口创建新副本，源存档始终不变。
