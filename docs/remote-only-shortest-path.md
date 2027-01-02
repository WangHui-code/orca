# 从官方 Orca 制作 remote-only Windows 客户端

**在官方 `main` 上一次移入 31 个文件的补丁，复用桌面组件和加密客户端，只打包远程入口可达的文件。** 官方仓库不含远程专用打包脚本，需要下文指定的功能提交或由它导出的补丁。已有 `codex/remote-only-client` 源码可直接从第 2 步开始。

验收看两件事。第一，打开后仍是熟悉的 Orca 桌面，保留顶部栏、应用栏、可折叠侧栏、工作区、设置和明暗主题，只提供远程主机接入与管理。第二，即使未配对、断线或加载失败，也不启动本地 runtime、daemon、桌面 preload、文件选择器、shell、浏览器面板或 agent，不扫描项目，不回退到本机。客户端只需读取随包资源并管理自己的配对数据。

## 1. 从干净的官方主线移入差异

下面用 Bash，开始时当前目录下有一份 `orca-remote-only/` 作为只读补丁来源，`orca-repro/` 尚不存在。先选基线，再应用同一份差异。

- **跟进最新主线**时用下方默认的 `origin/main`，记录实际检出的提交。上游会移动，需重新验证。
- **复现已验收的 v1.4.330** 将 `start=origin/main` 改为 `start=$base`。固定点是官方主线 `7fd8e5894`，功能提交 `a96c6e87f` 已包含发布标签 `v1.4.330`（`7ab6a84d2`）的版本号。只检出标签会漏掉较新的主线修复。

```bash
set -euo pipefail
source_repo="$PWD/orca-remote-only"
base=7fd8e5894964b1422bf53878b6c38a1015577567
tip=a96c6e87f97c7b5aedaeb1eb1cdc49bf1659ede0
git clone --branch main --single-branch --no-tags https://github.com/stablyai/orca.git orca-repro
cd orca-repro
start=origin/main
git switch -c codex/remote-only-client "$start"
git rev-parse HEAD
git -C "$source_repo" diff --binary --full-index "$base" "$tip" -- . \
  ':(exclude)docs/**' ':(exclude)config/scripts/desktop-distribution/windows/measure-remote-only.ps1' |
  git apply --3way --index
git diff --cached --check
git diff --cached --stat
node -p 'require("./package.json").version'
```

固定基线演练中，除旧说明和可选的内存测量脚本外，移植后所有文件均与功能提交一致。差异含 `package.json` 的 `1.4.214 → 1.4.330`。在新主线上遇到冲突先停下，保留目标主线的修复、依赖及目标版本，合入两个打包脚本和下文的入口约束，逐个解决后再检查暂存区。不要把新构建直接标成已验收的旧版本。

**后续同步直接合并上游**，无需重复打补丁。在已有开发分支先 `git fetch --no-tags origin main`，再 `git merge origin/main`，需要对齐发布版时另行核对标签。本次先合主线（`6a1878cb9`），再合标签（`ccafb6b02`），保留主线的工作区删除保护、聊天、公告和本地化。这样保留原来的 8 个提交及其验收记录，避免长期 rebase 时逐个重放入口、分块和打包冲突。

## 2. 安装并出包

固定版本用 Node.js 24、pnpm 12.18.0。跟进主线时核对 `package.json` 的 `engines` 和 `packageManager`。每个检出单独安装依赖，跳过完整桌面的原生模块安装，只重建 Bun。不要把另一个检出的 `node_modules` 链接进来，否则 pnpm 可能重新安装原生模块，并把共享链接改到临时目录。首次构建需联网下载 Electron 和 electron-builder 工具。

**Windows x64** 在已移入差异的仓库根目录打开 PowerShell。两条打包脚本都会重建工作区包和 Electron Vite 输出。只要一种产物时执行对应的一条即可。使用 Windows 原生工具链，无需 Wine。

```powershell
$env:ORCA_PNPM_GLOBAL_VIRTUAL_STORE = '0'
pnpm install --frozen-lockfile --ignore-scripts
pnpm rebuild bun
pnpm build:win:remote-only
pnpm build:win:remote-only-portable
```

**Linux x64 无显示器的构建机**可一次构建、两次封装。准备 Xvfb 和带 32 位支持的 Wine（v1.4.330 使用 Wine 11 WoW64）。仅 Windows 封装阶段需要 Windows 工具或 Wine。下面先让 NSIS 脚本构建，再将同一份 `out/` 交给 ZIP 入口。两次封装之间不要修改源码、配置或输出。若无法确认 `out/` 是否最新，改用上面的 `pnpm build:win:remote-only-portable` 重新构建。

```bash
export ORCA_PNPM_GLOBAL_VIRTUAL_STORE=0 ORCA_BACKGROUND_LAUNCH=1
pnpm install --frozen-lockfile --ignore-scripts
pnpm rebuild bun
xvfb-run -a pnpm build:win:remote-only
xvfb-run -a node config/scripts/desktop-distribution/windows/build-remote-only.mjs --portable
```

**本地交互预览**用普通桌面构建的分流入口。在有图形界面的独立终端中由本人运行，已构建可省略前两行。只有精确值 `1` 会分流。避免开发启动器顺带启动其他服务。专用安装包和 ZIP 直接进入远程模式，无需环境变量。

```bash
pnpm build:packages
pnpm exec electron-vite build
ORCA_REMOTE_ONLY=1 pnpm exec electron .
```

需要完整验收时，安装依赖后直接按第 4 节执行，可避免重复打包。

## 3. 移植时按什么顺序改

### 先切断本地启动，再复用桌面

1. 在 `config/build-plugins/main-build-entry-points.ts`、`config/build-plugins/plain-node-entry-guard.ts` 和 `electron.vite.config.ts` 注册独立的主进程与 [remote-only.html](../src/renderer/remote-only.html)。[CJS 分流](../config/build-plugins/main-cjs-entry-shim.ts)在加载宿主模块之前选择一次 `require` 的目标。两个字面量重导出会让 Node 的 ESM 加载器提前读取两个包。构建时拒绝远程主入口的动态导入和 `electron`、`node:path`、`node:url` 以外的外部依赖。
2. [独立窗口](../src/main/startup/remote-only/remote-only-entry.ts)使用独立用户目录、单实例锁和 `persist:remote-only` 分区，开启沙箱、上下文隔离，禁用 Node 集成和 webview，不挂 preload。页面 CSP 从 `default-src 'none'` 开始。[请求白名单](../src/main/startup/remote-only/remote-only-policy.ts)只让主框架打开 `orca-remote://client/remote-only.html`，只读指定的 `assets/` 文件，单独校验 WebSocket。拒绝子框架、外跳、新窗、下载和权限申请。
3. [RemoteDesktop](../src/renderer/src/remote-only/RemoteDesktop.tsx)复用 `LandingBrand`、`AppRailButton`、键盘导航、`SettingsGroup`、桌面 CSS 和系统主题，沿用 36 px 顶栏、40 px 应用栏和工作区卡片。单独抽出 `SettingsSubsectionHeader`，避免连带表单和窗口关闭逻辑。从零造壳会重复实现布局、焦点和主题。直接挂载完整 `App` 和桌面 store 又会引入本地服务。先在入口和 API 层切断本地能力，再删掉 UI 里的本地主机、文件和启动操作，隐藏按钮本身挡不住后台调用。

### 配对、切换与移除共用一套连接规则

- [端点策略](../src/shared/remote-runtime/pairing/remote-only-endpoint.ts)用于配对、已存主机校验和发起连接。优先 WSS，兼容远端 WS。用 URL 规范化后拒绝本地别名、回环、未指定地址、缩写或映射的回环 IP、内嵌凭据和片段。此处检查地址字面值，仍允许远端局域网地址。`WebConnect` 拒绝 mobile-only 授权，复用 `WebRuntimeClient` 的加密通道，先用 `status.get` 验证身份和兼容性。
- [RemoteHosts](../src/renderer/src/remote-only/remote-hosts.ts)启动时只列出已保存主机。配对码只在内存中，设备密钥注册成功后才持久化主机记录，密钥留在 IndexedDB。`Session only` 退出即失效。移除时只关 socket 会漏掉正在生成或注册的密钥。[forgetWebRuntimeCredential](../src/renderer/src/web/runtime/client/web-runtime-credentials.ts)先按配对版本取消在途操作、移除缓存，再删对应密钥。生成和注册的异步写入前也要检查取消信号，防止晚到的结果把密钥写回。
- 自动恢复卡在握手时，`Reconnect` 必须关闭旧客户端并新建连接。只接收当前客户端发布的状态。[页面根节点](../src/renderer/src/remote-only/main.tsx)按主机 ID、`connectionEpoch` 和 `runtimeId` 重建，切换时取消读取，清掉草稿、筛选、分页和刷新定时器。同一时刻只操作一个验证通过的主机，即使两台主机的工作区和机器人 ID 相同。
- [remoteSession](../src/renderer/src/remote-only/remote-session.ts)用 RPC 白名单限定读写，在调用前、真正发送前及返回后检查连接代次和运行时，再核对响应的 `_meta.runtimeId`。聊天发送使用宿主认可的 `clientOperationId`（时间戳与 UUID）和 `expectedRuntimeFence`。断线后不自动重放写入，结果不明先查远端。

### 只补齐管理所需的页面与写入

| 页面         | 最小能力和限制                                                                                                                                                                                                                                 |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 远程主机     | 添加、连接、切换、断开、重连、移除、本机别名及版本。改名保存失败回滚，分别提示主机已替换、版本不兼容和拒绝访问。                                                                                                                               |
| 机器人与任务 | 聊天列表、待处理状态、工作进度、任务详情、已关闭任务翻页及关联聊天。                                                                                                                                                                           |
| 工作区与聊天 | `session.tabs.list` 只接受匹配工作区且有权威会话信息的快照，排除已撤回、文件和浏览器标签。保留只读标记。聊天按游标每页最多 60 条，翻历史保留草稿，只有可写的最新页能发送文本。                                                                 |
| 终端         | 按工作区路径区分同名终端。先在全主机清单判定 handle 唯一，再按工作区筛选。清单截断、重复 handle、缺少实例 ID、未连接或不可写时均禁止输入。读写携带 `expectedIncarnationId`，刷新发现进程退出就撤掉输入框。发送一行包含 Enter，并要求主机确认。 |
| 主机设置     | 展示版本、平台、工作区状态和活动标签数。仅在主机声明支持时读取 `updater.getStatus`，不触发检查、下载和安装。                                                                                                                                   |

[读取逻辑](../src/renderer/src/remote-only/session-pages.ts)对工作区和终端各请求最多 1,000 项，[列表](../src/renderer/src/remote-only/use-page.tsx)只筛选已加载结果，每页显示 100 行。终端保留末尾 120 行且最多 65,536 个 UTF-16 码元，标出截断。这限制的是响应到达后保留的文本，不能据此推断网络包或进程内存上限。最新聊天和终端可选每次成功读取后 5 秒刷新，发送、失败、翻历史或离开页面时停止。

### 最后按依赖图裁剪 Windows 包

- **远程页可达分块从 1,497 个降至 26 个**，关键在于修正启动分组。上游把远程页的懒加载依赖和主窗口功能放进共享分块，沿动态导入遍历就带进了整批桌面页面。在 [renderer-chunk-groups.ts](../config/build-plugins/renderer-chunk-groups.ts) 的 `SECONDARY_WINDOWS` 加入 `remote-only`，让分组识别该窗口独有的依赖。再由 [stageClient](../config/scripts/desktop-distribution/windows/build-remote-only.mjs) 从 `out/renderer/.vite/manifest.json` 的 `remote-only.html` 遍历 `imports` 和 `dynamicImports`，只放行入口懒加载的 `WebConnect` 和 `HostSessions`，遇到其他入口或意外懒加载就中止。26 是该版实测值。升级后先查是否有新的跨窗口导入，不要把分块数写死。
- **从空目录装配**时只复制包元数据、许可、`main/remote-only.js`、远程页面和必需资源。用 `beforeBuild` 阻止收集宿主依赖，省掉本地运行时、桌面 preload、`node_modules`、sourcemap 和更新器提权助手。NSIS 生成按用户安装的 EXE，绿色版选 `zip` 目标，electron-builder 的 `portable` 目标会生成自解压 EXE。
- 远程页内联英文，可**先裁剪语言资源**，按 Vite 源路径排除桌面翻译 JSON。保留 14 个 Chromium 语言包（含简繁中文），未覆盖的系统语言可能回退英文。原生菜单语言包不会翻译远程页面。保留 Electron 主程序、Chromium PAK、ICU、V8 快照、GPU 和软件渲染库、媒体库、许可证、共享 CSS 与终端符号字体。NSIS 和 ZIP 已压缩，UPX 还会改写可执行文件，增加启动解压和兼容性验证成本，因此不采用。

## 4. 验证链

### 先验代码，再用两个合成主机回放

在 Linux x64 仓库根目录完成第 2 步的安装和 `pnpm rebuild bun` 后执行。以下顺序可替代第 2 步的打包命令，只需运行一次 Electron Vite 构建。静态检查针对第 1 步刚暂存的移植文件。若在已有分支复核固定版本，把两个 `git diff --cached` 换成 `git diff "$base" "$tip"`，沿用第 1 步的变量。

```bash
set -euo pipefail
export ORCA_PNPM_GLOBAL_VIRTUAL_STORE=0 ORCA_BACKGROUND_LAUNCH=1
pnpm build:packages
pnpm tc:node
pnpm tc:web
pnpm typecheck:e2e
git diff --cached --name-only -z -- '*.ts' '*.tsx' '*.mjs' |
  xargs -0 -r pnpm exec oxlint --threads=2
git diff --cached --name-only -z -- '*.ts' '*.tsx' '*.mjs' '*.html' 'package.json' |
  xargs -0 -r pnpm exec oxfmt --threads=2 --check
timeout 240s node config/scripts/test-runtime/execution-policy/run-vitest.mjs run \
  --config config/vitest.config.ts \
  src/main/startup/remote-only/remote-only-policy.test.ts \
  src/renderer/src/remote-only/remote-session.test.ts \
  src/renderer/src/web/runtime/security/web-runtime-credential-source.test.ts \
  --maxWorkers=2
pnpm exec electron-vite build
journey=tests/e2e/golden-journeys/golden-remote-only.ts
timeout 100s xvfb-run -a pnpm exec tsx "$journey"
builder=config/scripts/desktop-distribution/windows/build-remote-only.mjs
xvfb-run -a node "$builder"
xvfb-run -a node "$builder" --portable
timeout 100s xvfb-run -a pnpm exec tsx "$journey" --packaged
```

固定版本的记录为 3 个定向测试文件共 16 项通过，两次[隐藏 Electron 回放](../tests/e2e/golden-journeys/golden-remote-only.ts)均通过。第一次加载 `out/main/remote-only.js`，`--packaged` 加载 NSIS 构建留下的 `win-unpacked/resources/app.asar`。仅构建 ZIP 不会刷新这个目录。两次均用临时配置和合成数据，无需真实凭据或运行中的 Orca。

- **验证切换与恢复时**，让 A、B 共用业务 ID，核对各自的设置和数据，切换后旧连接归零、新连接为一。先验证自动恢复，再让一次自动握手挂起，用手动重连替换。重载后用已注册的密钥登录，取消移除、依次移除两台并重载，IndexedDB 计数应为 `2 → 2 → 1 → 0`。
- 用 **1,200 条聊天摘要**验证筛选和分页，检查历史页禁写、返回最新页草稿仍在、只读会话、同名终端和退出后禁写。截断后的终端尾标记仍须可见。另用定向测试覆盖连接变化时的迟到响应、队列写入和不完整终端清单。
- **排查设置页回放超时**时，先等当前主机的 `snapshot 1`，点刷新再等 `snapshot 2`，核对更新能力差异后截图。隐藏窗口关闭后台节流，用低分辨率 CDP screencast 持续确认并丢弃帧，保持绘制。聊天正文曾因读屏角色文字干扰出现 `Timeout 8000ms exceeded`，改为在 `article` 内匹配正文。两种问题分开定位，避免靠加长等待掩盖错误。

### 核对安装包、绿色版和 ASAR

在同一个 Linux 构建目录执行。用 `-t7z` 指定 NSIS 内嵌的 7z 载荷，否则可能解出外层安装器。两个 `diff` 都应无输出。NSIS 外层可能出现 `There are data after the end of archive`，仍须确认解压成功、ZIP 校验通过且所有文件逐字节相同。

```bash
(
  set -eu
  dist=dist/remote-only-win
  prefix="$dist/orca-remote-windows-$(node -p 'require("./package.json").version')-x64"
  asar="$dist/win-unpacked/resources/app.asar"
  seven=$(node config/scripts/archives/seven-zip/resolve-7za-path.mjs)
  audit=$(mktemp -d "$dist/audit.XXXXXXXX")
  trap 'rm -rf -- "$audit"' EXIT
  "$seven" -mmt2 t -tzip "$prefix-portable.zip"
  "$seven" -mmt2 x -tzip "$prefix-portable.zip" "-o$audit/zip"
  "$seven" -mmt2 x -t7z "$prefix-setup.exe" "-o$audit/nsis"
  diff -qr "$dist/win-unpacked" "$audit/zip"
  diff -qr "$dist/win-unpacked" "$audit/nsis"
  pnpm exec asar list "$asar"
  node -e 'console.log(JSON.parse(require("@electron/asar").extractFile(process.argv[1], "package.json")).main)' "$asar"
  sha256sum "$prefix-setup.exe" "$prefix-portable.zip" "$asar"
)
```

检查 ASAR 的 `main` 是 `main/remote-only.js`，顶层只有 `LICENSE`、`package.json`、`main/` 和 `renderer/`。`resources/` 只有 `app.asar`。打包脚本还会检查 ASAR 文件清单、语言包、安装归档和 ZIP 内的 ASAR。全目录比对可再发现漏掉的 DLL、额外的助手或两次封装之间的资源变化。

## 5. v1.4.330 产物与限制

输出目录为 `dist/remote-only-win/`。下表记录功能提交 `a96c6e87f` 的未签名 Windows x64 产物，原始记录见 [Windows x64 verification (1.4.330)](./remote-only.md#windows-x64-verification-14330)。重建时归档哈希可能改变，逐字节比对应在同批构建的三份展开内容间进行。

| 文件                                           |        字节 | SHA-256                                                            |
| ---------------------------------------------- | ----------: | ------------------------------------------------------------------ |
| `orca-remote-windows-1.4.330-x64-setup.exe`    |  96,568,564 | `c89d1703abf1d58dac32c03767e7ccca8c125860f483c480e549f5bca0f708cf` |
| `orca-remote-windows-1.4.330-x64-portable.zip` | 146,181,163 | `1f92d4f509a378eb85be00b1b36e179148aef9c51054085182049da725253997` |
| `win-unpacked/resources/app.asar`              |   3,479,160 | `ce9b50cf360e07007591ad4e1b49c7cc98dbbeabae4bc464513002fdf4d44982` |

三份展开内容均为 **31 个文件、337,504,955 字节**。ASAR 内有 30 个渲染文件。按清单从入口只跟静态导入，首屏 JS 为 1,182,224 字节。加上动态导入共 26 个分块，JS 为 1,362,710 字节。

- **Windows 真机尚未验收**，安装、启动、连接和卸载由用户验证。绿色版须完整解压，两版共享同一 Windows 用户的独立远程配置和单实例锁。删除 ZIP 目录不会清除配对，先用 `Forget → Remove`，要终止授权还需在主机撤销设备。
- **聊天和终端使用快照**，没有实时流或附件。远程写入仅限可写聊天的最新页发送文本，以及向唯一识别的可写终端发送一行输入。尚未实现任务或设置写入、新建工作区或进程、机器人迁移、团队权限变更和更新安装。
