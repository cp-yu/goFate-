# 第三方内容来源说明

`data/remake-events.json`、`data/remake-buffs.json` 与 `data/remake-event-pools.json` 由
[VickScarlet/remake](https://github.com/VickScarlet/remake)（人生重开模拟器）的开放数据转换而来。

## 来源与许可

- 仓库：https://github.com/VickScarlet/remake （MIT License，Copyright (c) 2021-2026 神戸小鳥 and 神户小德）
- 源文件：`packages/data/src/event.xlsx`、`packages/data/src/age.xlsx`、`packages/data/src/talent.xlsx`
- 提取中间件：`data/remake-source/{events,ages,talents}.json`（由上述 xlsx 一次性提取）

## 转换边界

- 仅保留事件文本、冲突标记与年龄池归属；remake 的固定数值效果、`include`/`exclude`、branch 条件树与独立天赋规则不进入 goFate! 运行时。
- 事件是否具备发生前提由 goFate! 的 Jev 判断；年龄池只做粗召回。
- 天赋仅映射为 goFate! Buff 名称、描述与既有能力维度的初始调整，不引入天赋抽取、互斥或触发系统。

## 许可证全文

```
MIT License

Copyright (c) 2021-2026 神戸小鳥 and 神户小德

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
