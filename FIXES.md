# Issue #1 全部修复与优化说明

对应 <https://github.com/LianXia233/atomdns-openwrt/issues/1> 中 2026-12-08 提出、仓库当时尚未处理的 3 个问题，外加验证中发现的根因与配套优化。基线：`main` @ `1d1aea1`。

本次改动同时把 `PKG_RELEASE` 由 `4` 递增到 `5`（改了 LuCI 前端、`configctl` 与打包脚本，按项目约定应递增），并同步了 `docs/release-v1.0.0.md`（CI 会用它当新 Release 的说明）与 `docs/index.html` 里写死的 `r3` 文件名、旧 apk 哈希；重新编译出的 apk 为 `1.0.0-r5`。

## 改了什么

### 1. 源包 404 / mt7986a 架构不匹配（根因修复）

问题不在"CPU 被识别成 aarch64"，而是 `Makefile` 根本没识别架构，只有一个写死的 `ATOMDNS_ARCH?=aarch64`，而 CI 的发布矩阵（`.github/matrix.json`）里没有这个架构，v1.0.0 Release 自然也没有 `atomdns-openwrt-1.0.0-aarch64.tar.gz`。

- `Makefile`：改为优先用 SDK `rules.mk` 提供的 `ARCH_PACKAGES` 自动推导（mediatek/filogic → `aarch64_cortex-a53`，x86/64 → `x86_64`）；裸环境兜底 `aarch64_cortex-a53`，并打印当前架构。命令行 `ATOMDNS_ARCH=` 仍可覆盖。
- `build-bundle.sh`：缺省 `ARCH` 同步改为 `aarch64_cortex-a53`；架构不在 `matrix.json` 里时打印明确告警。
- `README.md`：补上 mt7986a / mediatek-filogic 的架构提示与 404 说明，示例改为 `aarch64_cortex-a53`。
- `Makefile` 顶部用法注释同步。

### 2. `PKG_HASH` 自动校验（优化）

原来各架构哈希全留空 → 退化 `skip`，等于下载时关闭完整性校验。现在若把 Release 的 `SOURCE_SHA256SUMS` 放进 `<sdk>/dl/`（或仓库根目录），`Makefile` 会按 `PKG_SOURCE` 文件名自动取出对应 64 位 sha256；取不到才退化 `skip` 并提示。本地自组源包仍可显式传 `PKG_HASH=<build-bundle.sh 打印的值>`。

### 3. 应用日志时间差 8 小时（修复，默认用 OpenWrt 系统时区）

`overview.js` 的 `formatAppTime()` 原先只把 UTC 时间戳切片后原样显示；`@SERVICE` 来自 `logread` syslog（路由器本地时间），所以只有应用错误/警告/信息偏 8 小时。

- `atomdns-configctl` 新增 `tz` 子命令，输出 `date +%z` 得到的数值偏移（如 `+0800`）和 `/etc/config/system` 的 `zonename`（如 `Asia/Shanghai`）。这反映**路由器系统当前生效的时区**，改了系统时区会自动跟随。
- `overview.js` 默认按该偏移换算：UTC 时间戳解析成绝对 epoch 后加上偏移，再用 UTC getter 取墙上时间，**全程不依赖浏览器所在电脑的时区**——电脑在别的时区时日志也不会和 syslog 对不上。
- 取不到系统时区（命令失败 / 输出异常）才退回浏览器本地时间兜底；`tz` 命令偶发失败时保留上一次的值。
- 保持原来的 `MM-DD HH:MM:SS` 短格式；非法时间戳原样返回，不会显示 `NaN`。
- 日志区动态标注当前使用的时区名称或 UTC 偏移。

### 4. 清除日志按钮（新增）

- `atomdns-configctl`：新增 `clear-logs`，只清空 `@APP` 来源的应用日志文件（`log_files()` 找到的路径 + `/tmp/atomdns.log` / `/tmp/mosdns.log`），跳过符号链接，用截断保证应用持有的 fd 仍可继续写；**不动 `logread` 系统日志**（OpenWrt 没有只清单服务日志的安全接口）。
- `overview.js`：日志区新增「清除应用日志」按钮，点击先二次确认（日志不可恢复），成功后立即 `loadStatus(true)` 重取，不必等 30 秒轮询。现有 `rpcd/acl.d` 已放行 `atomdns-configctl` 的 exec，无需改 ACL。

### 5. CI 优化：去掉按发行线的重复编译

旧矩阵是 `3 个 arch × 3 条发行线 = 9` 个 package job，每个 job 都要下载一整套 SDK 并打包；但 `openwrt-25.12 · aarch64_cortex-a53` 与 `immortalwrt-25.12 · aarch64_cortex-a53` 装的是**同一份静态 musl 二进制 + 同一份源包**，不链接目标系统 libc，对设备是等价的（旧 Release 里同 arch 两条正式线的 apk 体积也完全一致）。

- `.github/matrix.json`：`distro` 数组拆成 `sdk`（唯一用于打包的 OpenWrt 25.12 SDK）与 `compatible`（仅登记验证过可安装的发行线，纯文档，不进入构建矩阵）。
- `.github/workflows/build.yml`：prepare 的矩阵生成去掉发行线笛卡尔积，从 9 行降到 3 行；job 名、SDK 下载步骤、artifact 名去掉发行线；apk 产物改名为不带发行线后缀的通用命名 `atomdns-<ver>-rN-<arch>.apk`；`IMMORTALWRT_RELEASE` 环境变量不再需要，已删除。
- 文档（README / Pages / 两份 release notes）同步：Release 现在只有 **3 个通用 apk + 3 个源包 + 两份校验和**，安装时按 `DISTRIB_ARCH` 选文件即可。

效果：SDK 下载与打包次数 **9 → 3**，Release 资产 **9 个 apk → 3 个通用 apk**；`compatible` 以后可以随便加发行线，不会增加编译次数。

## 验证记录（本地沙盒）

| 项 | 结果 |
|---|---|
| `make` 变量展开：无 `ARCH_PACKAGES` | `ATOMDNS_ARCH=aarch64_cortex-a53`，`PKG_SOURCE=atomdns-openwrt-1.0.0-aarch64_cortex-a53.tar.gz` |
| `make` 变量展开：模拟 `ARCH_PACKAGES=x86_64` | 自动得到 `x86_64` 与对应源包名 |
| `make` 变量展开：命令行显式覆盖 | 覆盖生效，哈希表按覆盖值查找 |
| `SOURCE_SHA256SUMS` 自动取哈希 | 用合成哈希验证：命中对应行并填入 `PKG_HASH`；命令行显式传值优先；哈希不合法或文件缺失时按预期退化 `skip` |
| `node --check overview.js` | 语法通过 |
| `formatAppTime` 单测 | 带 `Z` / 不带 `Z` / 带 `+08:00` 偏移 / 非法串均正确；**关键用例：把浏览器时区设成 `America/New_York`，传入系统偏移 `+480`，仍输出 `12-08 11:20:11`**（证明不跟浏览器时区跑） |
| `configctl tz` 功能测试 | `TZ=Asia/Shanghai` 返回 `offset=+0800`；`TZ=UTC` 返回 `offset=+0000`；uci 缺失时 name 为空但偏移仍可用 |
| `parseTz` 单测 | `+0800` / `+08:00` / `-05:30` / 非法行 / 空输出均符合预期 |
| `sh -n atomdns-configctl` | 语法通过 |
| `clear-logs` 功能测试 | 临时目录造日志 → 清空成功，系统日志未触碰，符号链接被跳过 |
| `build-bundle.sh` 默认 ARCH | 产出 `atomdns-openwrt-1.0.0-aarch64_cortex-a53.tar.gz`，ELF 校验通过 |
| 矩阵外架构告警 | 传入自定义架构时打印预期告警，脚本仍可打包 |
| 新矩阵生成脚本 | 用真实 `matrix.json` + `OPENWRT_RELEASE` 跑 prepare 的 Python 片段，输出 3 行（x86_64 / aarch64_cortex-a53 / aarch64_generic），每行 `sdk_base` 正确展开；`enabled:false` 的两条未进入矩阵 |
| workflow 静态检查 | YAML 可由 `yaml.safe_load` 解析；`build.yml` / `matrix.json` 里发行线维度的构建引用（旧版本变量、笛卡尔积、带发行线后缀的产物名）已全部移除 |

限制：沙盒无 OpenWrt SDK，未跑真实 `package/atomdns/compile`；LuCI 按钮为浏览器端行为，只做了语法与逻辑核对，未在真机点击验证。

## 怎么应用

- 直接用本修复版源码覆盖原仓库即可；
- 或拿 `Issue1修复补丁.patch` 在原仓库根目录执行 `git apply Issue1修复补丁.patch`；
- 装机后需清 LuCI 缓存让新 JS 生效：`rm -rf /tmp/luci-modulecache /tmp/luci-indexcache*` 并刷新页面（强制刷新一次以避开浏览器缓存）。

## 仍需上游作者决定的事

- `aarch64_cortex-a72` / `aarch64_cortex-a76` 在 `matrix.json` 里仍是 `enabled: false`，新架构发版需自行启用并重跑 CI。
- `PKG_HASH.<arch>` 表仍留空（没有把 Release 哈希写死进 Makefile），依赖 `SOURCE_SHA256SUMS` 自动读取；若希望完全离线且强校验，可在发版后把 `SOURCE_SHA256SUMS` 的值固化进表。
