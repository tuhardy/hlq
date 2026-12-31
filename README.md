# 晴海舰队 · 海战棋

部署地址：https://tuhardy.github.io/hlq/

## 当前文件

- `index.html`：玩具港湾风格的页面与交互层（HTML/CSS/JS），通过 ES Module 加载规则引擎。
- `src/engine.ts`：纯 TypeScript 规则引擎（无 DOM、无浏览器 API），可复用、可测试。
- `dist/engine.js`：`src/engine.ts` 的编译产物，由页面直接加载（已提交，保证站点无需构建即可运行）。
- `test/engine.test.mjs`：引擎单元测试（Node 内置 test runner）。
- `assets/fonts/`：页面实际使用的 Nunito、Noto Sans SC 字体及许可证。
- `PRODUCT.md`：产品目标、玩法和架构约束。

## 开发

```bash
npm install        # 安装 TypeScript（仅 dev 依赖）
npm run build      # 编译 src/engine.ts → dist/engine.js
npm test           # 编译并运行引擎单元测试
npm run typecheck  # 仅类型检查
```

> 页面使用 `<script type="module">` 引入 `dist/engine.js`，本地直接双击打开 `index.html` 会因浏览器对 `file://` 的模块限制而无法加载引擎。本地调试请用 HTTP 服务（如 `npx serve` 或 `python -m http.server`），或直接打开部署地址。

## 已实现内容

- 首页、拖拽部署与位置调整、点选布船位置预览与确认、旋转、随机布船。
- P1／P2 分别布船，经隐私交接依次进行。
- 完整双人回合：命中继续、未命中换人、击沉与胜利判定。
- 双方舰队状态只展示当前玩家可见信息，对方坐标不进入战斗界面。
- 真实结算（攻击次数、命中数、击沉数）和再来一局。
- 独立的演示模式，使用标注数据，不进入正常对局流程。

规则与会话已抽离为纯 TypeScript 引擎（`src/engine.ts` 的 `GameSession`），界面只通过 `viewFor(player)` 读取当前玩家可见数据。不含存档、账号或联网功能。

## 旧文件备份

旧版页面、A–E 视觉方案、调研图片、评审截图、未使用字体和旧设计文档已移至：

`C:\Users\EDY\Desktop\hlq-cleanup-backup-2026-12-30`

这些内容没有永久删除，不需要时可由用户自行清理该备份目录。
