# 小说工作台 · Novel Workbench

**在 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 里写长篇小说。** 用本地 Markdown 保存正文，按卷章管理人物、世界观和伏笔。AI 可以按本章蓝图起草，作者逐段比较、修改，决定哪些文字进入正文。

[安装](#安装) · [写完一章](#写完一章) · [书库与隐私](#书库与隐私) · [开发](#开发) · [反馈](https://github.com/XingAur/dsh-novel-panel/issues)

`dsh-novel-panel` · v0.7.0 · 社区插件 · [MIT](LICENSE)

## 工作台一览

| 顶部页签 | 可以做什么 |
| --- | --- |
| **写作** | 建卷、改卷名、排序、置顶和查找章节。编辑 Markdown 正文，切换预览或专注模式，随手记录目标、场景细纲、章末钩子与摘要。 |
| **设定集** | 维护人物、别名、口吻、世界观和时间线。按生效章节记录位置、伤势和持有物，回看旧章时能查到当时的状态。 |
| **伏笔板** | 记录埋设、预计回收和实际回收章节，按人物或章节筛选。本章助手会提示临近回收的线索。 |
| **发布** | 切换作品和章节，检查标题、字数、正文与定稿状态。复制正文并打开起点或番茄作者后台，按平台设置本地发文提醒。 |
| **书架** | 点书名或封面直接修改。按书名、题材搜索，按更新、书名或字数排序。切换卡片和列表，查看每日目标与近 12 周写作记录。 |

界面支持珊瑚红、晴空蓝、深色、OLED 真黑和跟随系统。字号、字体、行距和纸张可以单独调整。

## 安装

需要带图形界面的 DeepSeek Harness。开发验证基线为 DSH `0.2.1-rc.5`，其他版本以实际提供的插件接口为准。插件与 DSH Host 共享本机文件权限，安装前请确认仓库和版本。

### 从 GitHub 安装

仓库已包含 Host 和 Client 的构建产物，无需在安装时运行构建脚本。使用 DSH CLI 时，选择你实际使用的 profile。以下命令二选一。

```sh
# Web
dsh plugin --profile web add github:XingAur/dsh-novel-panel#v0.7.0

# Desktop
dsh plugin --profile desktop add github:XingAur/dsh-novel-panel#v0.7.0
```

如果桌面端和命令行使用不同的 DSH 目录，优先通过桌面端的插件管理页安装。完成后按宿主提示重新加载，打开左侧的「小说工作台」。同一 profile 只需安装一次。

### 从「插件 → 发现」安装

支持[自定义插件市场](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.zh.md)的 DSH 版本可以使用本项目维护的单插件索引。

1. 在「插件 → 实验性插件 → 更多」中启用「自定义插件市场」。
2. 打开「发现 → 添加索引源」，粘贴下面的地址。
3. 切换到「XingAur 小说工具」，搜索「小说工作台」或 `dsh-novel-panel`，核对 GitHub 来源后安装。

```text
https://raw.githubusercontent.com/XingAur/dsh-novel-panel/main/market.json
```

这是项目自己的索引。其他社区目录有各自的收录流程。也可以在 GitHub 的 [dsh-plugin 话题](https://github.com/topics/dsh-plugin) 下发现插件。

## 写完一章

1. **建书。** 在「书架」新建作品，或用内置的虚构示例《青冥问道》试用。点封面可上传、更换或移除 3 MB 以内的 JPG、PNG、WebP。建议用 3:4 竖图，未上传时显示文字书封。
2. **准备蓝图。** 在「写作」选择一章，填写本章目标、细纲与钩子。在「资料」查看与正文相关的人物、词条和伏笔。姓名与别名匹配可能有误，请自行核对。
3. **写初稿。** 可以自己写，也可以点「AI 助手 → 自动写本章」。设置目标字数和要求，展开「查看发送内容」检查材料与模型，再决定是否生成。已有正文会加入请求，上下文预算不包含这部分和指令。
4. **审稿。** 生成完成后先保存为候选稿。可先编辑候选稿，再点「对比并采用」，逐段选择、全部采用或保留原文。生成中断、取消或输出截断时不会把半成品写入正文。
5. **整理与发布。** 补充摘要、人物状态和伏笔。打开「发布」，确认目标作品与章节。可分别复制标题、正文，或复制正文并打开[阅文作家专区](https://write.qq.com/)或[番茄作家专区](https://fanqienovel.com/writer/zone)。复制内容保留 Markdown 标记，请在网页核对排版后提交。

**发文提醒只在本机生效。** 顶部「发布」会显示到期数量，点击提醒可回到相应作品、章节和平台。关闭工作台期间不会后台运行，下次打开会补显到期提醒。插件不读取平台登录凭据，不会自动提交或代为排期。需要定时发布时，请使用平台提供的功能，例如[番茄定时发文](https://fanqienovel.com/writer/zone/article/7482607861307015230)。

### 常用操作

| 操作 | 入口 |
| --- | --- |
| 保存正文或候选稿 | `Ctrl+S`，正文也会在停止输入约 1.5 秒后自动保存 |
| 查找本章 / 搜索全书 | `Ctrl+F` / `Ctrl+Shift+F` |
| 改卷名 | 卷章目录中卷名旁的铅笔 |
| 导入 TXT | 书架下方「当前作品设置」，按章标题拆分并追加到第一卷 |
| 导出 MD / TXT | 书架作品上的「…」菜单 |
| 恢复历史版本 | 正文工具栏的「历史」，每章保留最近 100 次保存前的快照 |
| 恢复作品或章节 | 右上角「回收站」。单独删除的设定条目与伏笔无法从这里恢复 |

### 配合 Agent

可单独复制上下文，或选择续写、润色、摘要、核查设定等任务，预览后粘贴到 DSH 对话。上下文预算为估算值，超出时会列出省略的部分。点击「写入上下文文件」会生成本地 `_ai_context.md`。

仓库包含可选的 [novel-workbench Skill](skill/novel-workbench/SKILL.md)。按所用 Agent 的技能加载方式启用后，可让它将候选稿写入 `suggestions/<chapterId>.md`，再回到工作台做「AI 对比」。外部修改后请手动同步。发生保存冲突时，先比较本地稿和磁盘稿，再决定如何合并。

## 书库与隐私

新安装默认使用运行 DSH Host 的用户主目录下的 `DSH-Novels`。实际位置显示在「书架」底部。启动 Host 前设置环境变量 `DSH_NOVEL_DATA_DIR` 可切换目录。源码用户也可在项目根目录的 `.novel-data-dir` 中填写一行绝对路径，环境变量优先。

**升级或更换安装方式前，请记下原书库位置，备份整个目录并指定原路径。** 切换路径不会自动移动作品。若打开后书架为空，请先核对路径和当前 profile。

```text
DSH-Novels/
├── library.json                 书目、每日目标和字数统计
├── .trash/                      整书回收站
└── <bookId>/
    ├── book.json                作品信息、卷章顺序、蓝图和摘要
    ├── chapters/<chapterId>.md  正文
    ├── bible.json               人物、状态、世界观和时间线
    ├── threads.json             伏笔
    ├── cover-*                  上传的封面
    ├── suggestions/             候选稿及归档
    ├── .history/                章节快照
    ├── .trash/                  章节回收站
    └── _ai_context.md           可选的上下文文件
```

- 请将书库放在插件源码目录之外。备份时包含隐藏目录。更换或移除封面后，旧图片文件仍会保留。避免多个 Host 同时写入同一书库。
- 未保存的草稿、视图偏好及本地发文提醒会使用当前浏览器配置的 localStorage。共享设备上请注意访问权限。
- 本地编辑、保存和预览无需调用模型。点击生成或重新生成时，会把预览中的指令、正文和相关资料交给 DSH 默认模型。在线服务可能收费，数据处理取决于所选服务商。
- 插件本身不要求另填模型密钥。若提示未连接模型，请检查 DSH 默认模型。若出现 `unknown endpoint: writer.prepare`，请保存稿件，确认插件的 Host 与 Client 来自同一版本，并完全退出后重新启动 DSH。

## 开发

建议使用 Node.js 22.19+ 或 24 LTS。React 由宿主提供。

```sh
git clone https://github.com/XingAur/dsh-novel-panel.git
cd dsh-novel-panel
npm ci
npm run check
npm pack --ignore-scripts
```

`npm run check` 会执行 TypeScript 检查、双端构建、插件注册检查和自动化测试。测试使用临时书库和模拟模型，不需要在线模型或作家账号。仅重建运行文件可执行 `npm run bundle`。提交源码变更时请同步更新 `lib/index.js` 和 `lib/client.js`。

- [Host 接口](src/index.ts) · [存储逻辑](src/host/storage.ts) · [写作服务](src/host/writer.ts)
- [工作台界面](src/client/NovelPanel.tsx) · [共享数据类型](src/shared/types.ts) · [测试](scripts/)

欢迎通过 [Issues](https://github.com/XingAur/dsh-novel-panel/issues) 提交复现步骤、系统和 DSH 版本。请使用示例作品复现，隐去真实稿件、个人路径和密钥。

[MIT License](LICENSE) · [第三方组件许可](THIRD_PARTY_NOTICES.md)
