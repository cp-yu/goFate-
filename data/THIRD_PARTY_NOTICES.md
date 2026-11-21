# 第三方内容来源说明

`data/remake.json` 由 [VickScarlet/remake](https://github.com/VickScarlet/remake)（人生重开模拟器）的开放数据转换而来。

## 来源与许可

- 仓库：https://github.com/VickScarlet/remake （MIT License，Copyright (c) 2021-2026 神戸小鳥 and 神户小德）
- 源文件：`packages/data/src/event.xlsx`、`packages/data/src/age.xlsx`、`packages/data/src/talent.xlsx`
- 转换脚本：`scripts/import-remake.ts`（`npm run import:remake`，可重复运行）

## 转换内容

- 事件：文本、追加文本、稀有度、对属性与生命的影响、前置条件（include/exclude）、分支、是否为非随机事件。
- 天赋：名称、描述、触发条件、触发上限、稀有度、专属标记、初始属性点调整、互斥天赋、天赋盲盒替换。
- 年龄事件池：按年龄的事件权重与优先级分层。
- 游戏规则（条件表达式、天赋触发、天赋盲盒、事件分支、分数与评级）参照上游 `packages/core` 的实现重新编写。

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
