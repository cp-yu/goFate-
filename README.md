# goFate!

快节奏的人生模拟网页游戏：一局约 10 分钟，看着一个人从出生到死亡（或 100 岁）过完一生，偶尔“推一把”。结果由规则、Jev 给出的概率和骰子裁定，LLM 只负责写文字。

## 运行要求

- Node.js 22.21+（用到 `--use-env-proxy`；开发环境实测 v22.23.1）

## 配置（环境变量或项目根目录的 `.env`）

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `PORT` / `HOST` | 端口与监听地址。局域网访问需显式设置 `HOST=0.0.0.0` | 3000 / 127.0.0.1 |
| `SAVE_DIR` | 人生存档目录，每局一个 JSON 文件 | `.data/lives` |
| `TYPE_SAFE_API_KEY` / `TYPE_SAFE_API_URL` / `TYPE_SAFE_API_MODEL` | Jev 判断（TypeSafe） | —（缺失时调用明确报错）/ `https://api.typesafe.ai` / `jev-latest` |
| `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL` | 文字撰写（OpenAI Chat Completions 兼容；基础地址可写域名、`…/v1` 或完整的 `…/v1/chat/completions`） | —（缺失时调用明确报错） |

也兼容小写别名键：`type_safe_api`（密钥）、`type_safe_api_url`、`llm_api`（密钥）、`llm_api_url`、`llm_model`。密钥只在服务端读取，不会出现在浏览器构建或任何接口响应里。

需要通过代理访问外部服务时，设置 `HTTPS_PROXY` 即可（`npm start` 等脚本已带 `--use-env-proxy`）。

## 常用命令

```bash
npm install
npm run dev              # 服务端（自动重启）+ Vite 开发服务器
npm run build            # 构建网页与服务端
npm start                # 启动（同一个端口提供网页与接口）
npm test                 # Vitest 规则测试
npm run test:e2e         # Playwright 浏览器测试（假 Jev/LLM）
npm run typecheck
npm run import:remake    # 从上游重新导入 remake 数据到 data/remake.json
npm run verify:providers # 一次性验收：用真实 Jev/LLM 跑一段人生并打印耗时
```

## 玩法

- 开局：随机给出 10 个天赋选 3 个，分配属性点，再给 5 项性格（野心、冒险、情义、自律、叛逆，各 -5～5）分配点数，总和不能超过本局随机的上限 X（-3～8）。
- 人生默认自动播放，每年停留 7 秒（可调 0.5×/1×/2×，也可切换为手动）。点进输入框会自动暂停。
- 9 岁起可以在输入框写下想推的方向。Jev 判断这件事今年就能见分晓，还是需要持续多年的目标，并用 7 级打分题给出成功把握（成功率 = 各级概率 × 代表值，限定 2%～98%）；骰子由本局种子决定，失败重试不会改变结果。多年目标进行中界面显示“进行中：<目标>”，Jev 每年判断是否到了见分晓的时候，最长 10 年。
- 第一次推一把之后，后台会为这局人生写一批接下来 3 年可能发生的事（剧情池），和事件库一起参与抽取，让后面几年接得上你推的方向。后台生成最多让下一年多等 15 秒，失败了也不影响游戏。
- 没推的年份由 Jev 判断事件“合理并符合他的人生走向”；没有合适的事件时，由 LLM 当场写，这一年会多等几秒。
- 旧版本的存档不兼容，打开时会提示“这局人生来自旧版本，无法继续”。
- 人生在死亡或 100 岁时结束，给出分数、评级、你推过的几次，以及 LLM 写的称号和总结。

## 数据与边界

- 事件、天赋来自 [remake](https://github.com/VickScarlet/remake)（MIT），来源声明见 `data/THIRD_PARTY_NOTICES.md`。
- 默认只监听本机；开放给局域网后，知道链接的人都能打开并推进那一局人生（没有账号系统）。
- 已知限制：本局种子由浏览器带回，没有账号体系，所以懂代码的玩家可以挑种子、预算骰子。这个 demo 接受这一点，不做防作弊。
- 暂不做：可配置时间粒度、存档分支（只预留）、动态世界、多人玩法、分享图。
