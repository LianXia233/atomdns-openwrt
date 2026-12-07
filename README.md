<div align="center">

# AtomDNS for OpenWrt

**单包 APK · LuCI 控制台 · DNS 自动接管/恢复 · 与 HomeProxy 共存**

[![Build](https://github.com/LianXia233/atomdns-openwrt/actions/workflows/build.yml/badge.svg)](https://github.com/LianXia233/atomdns-openwrt/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/LianXia233/atomdns-openwrt?style=flat-square&color=2f81f7&label=release)](https://github.com/LianXia233/atomdns-openwrt/releases)
[![License](https://img.shields.io/badge/license-GPL--3.0-3fb950?style=flat-square)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-OpenWrt%2025.12%20%7C%20SNAPSHOT%20%7C%20ImmortalWrt%2025.12%20%7C%20amd64%2Farm64-8957e5?style=flat-square)](#)
[![Rust](https://img.shields.io/badge/rust-1.96%20official%20toolchain-orange?style=flat-square&logo=rust)](#)
[![Upstream](https://img.shields.io/badge/upstream-atomdns%20v0.7.1-555?style=flat-square)](https://github.com/jasonxtt/atomdns)

</div>

---

把 [AtomDNS](https://github.com/jasonxtt/atomdns)（纯 Rust 版 MosDNS）打包成 **一个 OpenWrt apk**：
程序、默认配置、procd 服务、LuCI 页面、DNS 接管/恢复脚本全部在内。
面向 `apk-tools` 3.x 的 **OpenWrt / ImmortalWrt 25.X 与 SNAPSHOT**，覆盖 amd64 与 arm64：

| apk 包架构 | 典型平台 / 设备 | 预编译二进制 |
| --- | --- | --- |
| `x86_64` | x86/64 软路由、虚拟机、NAS | `x86_64-unknown-linux-musl` |
| `aarch64_cortex-a53` | mediatek/filogic（Filogic 820/830）、qualcommax | `aarch64-unknown-linux-musl` |
| `aarch64_generic` | rockchip/armv8、armsr/armv8、bcm4908 等通用 arm64 | `aarch64-unknown-linux-musl` |

> **发布版本 v1.0.0** 是打包版本号；内置程序由上游 AtomDNS **v0.7.1** 源码编译，
> 使用 **rustup 官方工具链**（`x86_64-unknown-linux-musl` / `aarch64-unknown-linux-musl`
> + `cargo-zigbuild`）生成静态 musl 二进制；同一份 arm64 二进制按各 SDK 的包架构分别打 apk。
> OpenWrt SDK 只负责打包，**不在 OpenWrt 里编译 Rust**。
> 不产出 opkg/ipk，因此 **24.10 及更早版本不适用**；也不打 mips、armv7 等 32 位架构。

## ✨ 特性

| | 功能 | 说明 |
| --- | --- | --- |
| 🧩 | **单包安装** | 一个 `.apk` 内含程序、配置、LuCI、接管脚本，无额外依赖 |
| 🔀 | **DNS 自动接管** | 启动即把 LAN 的 `:53` 交给 dnsmasq，再转发到 AtomDNS `:5335` |
| ↩️ | **可逆恢复** | 停止服务自动还原 dnsmasq 配置并删除接管规则，断网风险为零 |
| 🛡 | **失败安全** | 进程/端口没起来就不接管；接管中途失败会自动还原 dnsmasq，不会把上游留在无人监听的端口 |
| 🖥 | **LuCI 控制台** | 状态、PID、内存、版本、接管开关、端口/模式/SOCKS 高级设置 |
| 📜 | **内置日志** | 中文标注 + 按来源/级别细分，不跳转系统日志页 |
| 🚀 | **代理友好** | 默认 RealIP，国外 DoH 经 HomeProxy/sing-box 的 TUN 自动代理 |
| 🔁 | **开机守卫** | 禁用自启后重启会自动还原 dnsmasq；端口连续 3 次自检不通也会自动退回原配置 |
| 🛡 | **接管保活** | 每 30s 自检 nft 链与 dnsmasq 上游，被 HomeProxy/fw4 重置时自动恢复 |
| 🧑‍💻 | **真实客户端** | 可切 `direct` 模式让审计/日志显示 LAN 真实源 IP |
| 🧬 | **构建注入** | CI 自动更新 SRS 规则、注入腾讯 DoH/DoT 与直连白名单 |
| 🧪 | **CI 构建** | GitHub Actions：amd64/arm64 二进制一次编译 → 各平台 SDK 打包 → 自动发布 Release |

## 🚀 快速开始

### 1. 确认包架构

每个平台 × 发行线各有一个 apk，文件名形如
`atomdns-1.0.0-r3-<arch>-<openwrt-25.12|openwrt-snapshot|immortalwrt-25.12>.apk`。
先在路由器上查自己的包架构：

```sh
grep -m1 'DISTRIB_ARCH' /etc/openwrt_release
```

| 查到的 `DISTRIB_ARCH` | 选哪个 apk |
| --- | --- |
| `x86_64` | `atomdns-1.0.0-r3-x86_64-openwrt-25.12.apk`（或 `-openwrt-snapshot`） |
| `aarch64_cortex-a53` | `atomdns-1.0.0-r3-aarch64_cortex-a53-openwrt-25.12.apk` |
| `aarch64_generic` | `atomdns-1.0.0-r3-aarch64_generic-openwrt-25.12.apk` |

发行线后缀只表示用哪套 SDK 打包，内容是同一份静态 musl 二进制：

- `openwrt-25.12`：OpenWrt 25.12.x 正式版，CI 固定 `OPENWRT_RELEASE=25.12.6`；
- `openwrt-snapshot`：OpenWrt SNAPSHOT（25.12 之后的 main，gcc 15 工具链）；
- `immortalwrt-25.12`：ImmortalWrt 25.12.x，CI 固定 `IMMORTALWRT_RELEASE=25.12.2`。

ImmortalWrt 与 OpenWrt 的包架构名一致、apk 格式同为 apk-tools 3，同 arch 的包可互换安装；
实测 `aarch64_generic` 的 openwrt-25.12 与 immortalwrt-25.12 两个包字节完全相同。

### 2. 安装

```sh
scp atomdns-1.0.0-r3-aarch64_cortex-a53-openwrt-25.12.apk root@<router>:/tmp/
ssh root@<router>
apk add --allow-untrusted /tmp/atomdns-1.0.0-r3-aarch64_cortex-a53-openwrt-25.12.apk
```

> 自建包没有签名索引，必须带 `--allow-untrusted`。

安装完成后：

- DNS：`<router>:5335`（UDP/TCP）
- WebUI：`http://<router>:9099/`
- LuCI：**服务 → AtomDNS 智能 DNS**，路径 `http://<router>/cgi-bin/luci/admin/services/atomdns`
- 配置目录：`/etc/atomdns/`

### 3. 让 dnsmasq 转发给 AtomDNS

```sh
uci set dhcp.@dnsmasq[0].noresolv='1'
uci -q delete dhcp.@dnsmasq[0].server
uci add_list dhcp.@dnsmasq[0].server='127.0.0.1#5335'
uci commit dhcp
/etc/init.d/dnsmasq restart
```

> 服务启动时也会自动做同样的事（含回滚快照），手动执行只是为了初始化确认。

## 🧠 DNS 接管原理

很多路由器上 HomeProxy/sing-box 会抢先劫持 LAN 的 53 端口：

```text
sing-box prerouting_prematch   priority dstnat - 1
sing-box prerouting            priority dstnat + 2   → LAN :53 DNAT 到 TUN
dnsmasq prerouting             priority dstnat + 5   （被压在后面）
```

所以只改 dnsmasq 上游并不生效。本包在更早的位置插入自己的 nat 链：

```text
table inet atomdns
└── chain prerouting          priority dstnat - 10
    ├── iifname br-lan udp dport 53 redirect to :53
    └── iifname br-lan tcp dport 53 redirect to :53
```

```text
LAN 客户端 ──:53──▶ dnsmasq（本地 DHCP 名字）
                        │
                        └──▶ 127.0.0.1:5335 AtomDNS
                                  ├── 国内：DoH 阿里（直连）
                                  └── 国外：DoH Google/Cloudflare（经 sing-box 代理）
```

- 原 `noresolv` / `server` 快照保存在 `/etc/atomdns/dns-takeover.state`；
- 停止服务时删表、还原快照，LAN 立即回到 HomeProxy 的 DNS；
- 生命周期与失败安全：

| 操作 | 行为 |
| --- | --- |
| `start` / 开机 | 等进程和端口就绪后接管；失败则不改 DNS |
| `stop` | 删除 nft 表、还原 dnsmasq |
| `restart` | 先还原再接管（幂等） |
| `disable` + `stop` | 停止并还原，重启后不再接管 |
| 禁用自启后重启 | `atomdns-recover` 自动还原 |
| 卸载 | `prerm` 先还原再停止 |

## 🖥 LuCI 页面

**服务 → AtomDNS 智能 DNS**（纯 JS 视图 + rpcd ACL，不使用 Lua），
菜单路径 `admin/services/atomdns`，即 `/cgi-bin/luci/admin/services/atomdns`；
菜单标题、页面标题、ACL 描述与页面文案均已汉化：

- **服务状态**：运行中/已停止、PID、运行时长、内存/线程、程序/WebUI 版本；
- **DNS 接管**：已接管/未接管、`LAN :53 → dnsmasq → AtomDNS`；
- **配置 schema**：读 `/api/v1/system/health`，全新安装显示“程序要求 7，已应用 0”；
- **日志**：分四块——接管与服务 / 应用错误 / 应用警告 / 应用信息，
  级别和来源用中文标注（如 `01:38:07 [错误] DNS 接管 · …`），日志正文保持原文；
- **操作**：启动 / 停止 / 重启 / 停止并禁用自启 / 打开 WebUI；
- **高级设置**：立即接管、取消接管、DNS 端口、RealIP/FakeIP、SOCKS5、保存并重启。

> 保存配置时先备份、写后跑 `atomdns check` 整体校验，失败自动回滚；多项设置串行下发
> （避免并发写入互相看到半成品）。只下发**真正变化了的项**：端口留空不会再报 `bad port`，
> 三项都没改动时直接提示“设置没有变化”，不会白白重启一次 AtomDNS（重启会打断正在进行的解析）。
>
> 页面运行在同一个 apk 里（有意不做 `luci-app-atomdns` 拆分，见「注意事项」）：
> `menu.d` / `acl.d` / JS 视图都由 `atomdns` 包安装，`postinst` 与 `prerm` 对称清理
> `/tmp/luci-modulecache`、`/tmp/luci-indexcache*` 并 `HUP rpcd`，卸载后不会留下幽灵菜单。

## 🧬 构建时默认注入

`build-bundle.sh` 在打包前会执行两个脚本，CI 与本地构建行为一致：

- `scripts/patch-config.py`
  - 国内组默认加入 **腾讯 DoH/DoT**（`doh.pub` / `dot.pub`，`dial_addr 119.29.29.29`），
    `concurrent` 调整为 4；
  - 把 `config-extra/whitelist.txt` 的直连域名追加到 `rule/whitelist.txt`
    （白名单 → 直连 → 国内组），默认包含 8 个游戏/平台域名。
- `scripts/update-rules.py`
  - 读取 `srs/*.json` 里的 `url`，从 MetaCubeX meta-rules-dat / nekolsd sing-geosite
    拉取最新 SRS 分流规则；
  - 校验 `SRS` 魔数后原子替换，内容变化时更新 `last_updated`；
  - 单个规则下载失败只告警，保留随包版本，不阻塞发布（`RULES_STRICT=1` 可改为失败）；
  - 构建记录写入 `webinfo/rules-updated.json`。

> 关闭在线规则更新：`UPDATE_RULES=0 VERSION=1.0.0 ./build-bundle.sh ...`

## 🔁 接管保活

服务启动后会运行一个 procd `watchdog` 实例，每 **30 秒**自检：

- `inet atomdns` 接管链里带 `comment "atomdns-lan-dns"` 的规则是否存在、
  `redirect` 目标是否已随「客户端记录」模式变化而过期（按 comment 精确认领取自己的规则，
  不会误认别人塞进 `prerouting` 的转发）；
- dnsmasq 是否仍为 `noresolv=1` 且唯一上游 `127.0.0.1#5335`；
- AtomDNS 端口是否真的在监听（优先用 `ss`，没有 `ss` 时回退 `netstat`）。

被 HomeProxy / fw4 / 手工改动重置时自动修回，并写一条 `保活：…` 日志。
只有 `/etc/atomdns/takeover.wanted` 存在（当前处于“已接管”意图）时才动手；
点“取消接管”后不会自己抢回来。LuCI 页面状态 5 秒轮询、日志 30 秒轮询。

**两道兜底（都不会静默）**：

- `dnsctl apply` 的任何一步失败（进程没起来 / 找不到端口 / 端口没监听 / nft 建规则失败）
  都会调用 `restore_dnsmasq` 还原并删掉 `takeover.wanted`。这一步很关键：dnsmasq 的
  `noresolv=1` + 单上游写在 overlay 里，而 nft 表是运行时的——重启后 nft 没了、
  dnsmasq 还指着 `127.0.0.1#5335`，若 AtomDNS 这次起不来就是全网 DNS 黑洞。
- 保活自检若**连续 3 次**发现“进程在但端口不通”，同样还原 dnsmasq 并撤掉接管意图。
  修好配置后在 LuCI 里重新点“立即接管”即可。
- 还原前会比对 dnsmasq 当前上游与快照/接管值，若期间被别的程序改过，会打印一条
  `注意: dnsmasq 上游已被其它程序改为 …` 到日志（`logread` 可见），说明还原的是接管前的值。

## 🧑‍💻 客户端记录

AtomDNS 的客户端身份只取 socket 源地址（不会从 ECS/审计头推断）。因此接管有两种模式：

| 模式 | 路径 | 客户端记录 | 本地 DHCP 名字（`.lan`） |
| --- | --- | --- | --- |
| `relay`（默认） | LAN :53 → dnsmasq → AtomDNS | 统一显示 `127.0.0.1` | ✅ |
| `direct` | LAN :53 → AtomDNS :5335 | **真实客户端 IP** | ❌（需要就写 hosts） |

在 LuCI 高级设置「客户端记录」里切换，立即生效；模式记在 `/etc/atomdns/takeover.mode`。

**国外组与代理**：`foreign` / `foreignecs` 的条目默认 `use_proxy: true`，填写
`main_proxy` 后优先经 SOCKS 代理解析；为空时直连（仍由 sing-box TUN 分流）。
为防止 DNS 回环：

- SOCKS 地址只接受 `IP:端口`（如 HomeProxy 的 `127.0.0.1:5330`），**不接受域名**；
- AtomDNS 自己的上游 DoH 都带 `dial_addr`，连接代理不需要再解析域名；
- 代理（HomeProxy/sing-box）的内部 DNS 不要指到 AtomDNS `5335`，
  保持它自己的 bootstrap/DoH 上游。

## 🛠 构建

### CI（推荐）

`.github/workflows/build.yml` 在 **tag `v*`** 或手动触发时运行，共四个 job：

0. **lint**：`sh -n` + `shellcheck` + `py_compile` + `node --check` + JSON/YAML 解析 +
   `tools/check_pkg_structure.py`（安装清单 ↔ LuCI 触点 ↔ ACL ↔ 子命令的一致性断言）；
1. **prepare**：从 `.github/matrix.json` 展开「平台 × 发行线」矩阵，解析版本号与
   `PKG_RELEASE`（`x86_64` / `aarch64_cortex-a53` / `aarch64_generic` ×
   `openwrt-25.12` / `openwrt-snapshot` / `immortalwrt-25.12`，共 9 个包）；
2. **binary**：amd64 与 arm64 各编一次静态 musl 二进制（rustup `1.96.0` +
   `cargo-zigbuild`，按 tag 浅克隆并校验上游提交哈希），作为 artifact 复用，避免每个平台重复编译；
3. **package**：每个矩阵项下载对应 SDK（**并校验同目录 `sha256sums`**），
   `build-bundle.sh` 组装源包（含 ELF 架构校验），用
   `make PKG_VERSION=<x.y.z> PKG_RELEASE=<N> ATOMDNS_ARCH=<arch> PKG_HASH=<源包 sha256> package/atomdns/compile`
   打包，校验 apk 的 `arch` / `version` / `license` 后上传；
4. **release**：tag 构建或 `publish=true` 时汇总全部 apk，重算总 `SHA256SUMS`，
   `gh release create` / 已存在则 `gh release upload --clobber`，并把
   `docs/release-<tag>.md` 同步为 Release 说明。

所有 SDK 均按目录实时解析文件名（`openwrt-sdk-*` / `immortalwrt-sdk-*`）并核对
`sha256sums`，发行版小版本升级只需同步 `build.yml` 里的
`OPENWRT_RELEASE` / `IMMORTALWRT_RELEASE` 与两条 `*_SDK_BASE`。

#### 维护：加平台 / 加发行线

平台清单在 **`.github/matrix.json`**（唯一事实来源，`build.yml` 不再内联 arch 名单）：

- **加一个包架构**：在 `platform` 追加一项
  `{"arch": ..., "board": ..., "subtarget": ..., "binary": "amd64"|"arm64", "rust": ...}`，
  `arch` 必须等于该 SDK 包索引里的 architecture 名；同一 `binary` 可被多个 arch 复用
  （例如 arm64 二进制同时打给 `aarch64_cortex-a72` / `aarch64_cortex-a76`，文件里已带样例，
  把 `enabled` 改成 `true` 即可启用）；
- **加一条发行线**：在 `distro` 追加 `{"source": ..., "sdk_base_env": ...}`，
  并在 `build.yml` 的 `env:` 里定义该变量；
- 新 CPU 架构（mips / armv7）还要在 `binary` job 的 matrix 与 `rust_target` 里补 Rust target
  （上游 v0.7.1 已经发布 `atomdns-linux-armv7.tar.gz`，armv7 只需要加一个 musleabihf target）。
- 文件里预置了未启用的 `aarch64_cortex-a72` / `_a76`（树莓派 4 / 5，SDK 目录
  `targets/bcm27xx/bcm2711`、`bcm2712` 已核实存在，与 a53 共用同一份 arm64 二进制）；
  改成 `enabled: true` 前先跑一次 `workflow_dispatch`，确认该 SDK 打出的 apk arch 确实是这个名字。
  启用后 Release 资产从 9 个变 15 个，需同步下方「📦 发布」的命名说明与注意事项第 8 条。

### 本地

#### 先拿到源包（二选一）

源包名固定为 `atomdns-openwrt-<version>-<arch>.tar.gz`，内含静态二进制、默认配置、
procd 脚本与 LuCI 页面。获取方式：

- **方式 A：克隆本仓库后自己组装**（无需可信 Release，全程可复现）
  把上游预编译的静态 musl 二进制（见上游 Release 的
  `atomdns-linux-amd64-musl.tar.gz` / `atomdns-linux-arm64.tar.gz`）和配套
  `config_rust.zip` 放到本地，然后：

  ```sh
  git clone https://github.com/LianXia233/atomdns-openwrt.git
  cd atomdns-openwrt
  # 拉该 tag 的配套配置包并校验（哈希见 .github/workflows/build.yml 的 CONFIG_ZIP_SHA256）
  curl -fsSLO https://github.com/jasonxtt/atomdns/releases/download/v0.7.1/config_rust.zip
  echo '4a610c1477571f11dd0136ac9738cdbcc33050d125a9ad20d0a2ac8adc9a4868  config_rust.zip' | sha256sum -c -
  # ARCH 同时决定源包名与 apk 的 arch（x86_64 / aarch64_cortex-a53 / aarch64_generic）
  ARCH=x86_64 VERSION=1.0.0 ./build-bundle.sh /path/to/atomdns-linux-amd64-musl.tar.gz \
    config_rust.zip dist
  ```

- **方式 B：直接下载 CI 发布的源包**
  每个架构的源包随 Release 一起发布，见下方「📦 发布」；下载后可用
  `SOURCE_SHA256SUMS` 校验，再拷进 SDK 的 `dl/` 即可，无需本机装 Rust。

#### 进 SDK 打包

```sh
mkdir -p <sdk>/package/atomdns && cp Makefile <sdk>/package/atomdns/
cp dist/atomdns-openwrt-1.0.0-x86_64.tar.gz <sdk>/dl/   # 用方式 B 时把下载的包放这里
cd <sdk> && make defconfig
# PKG_HASH 按架构查表（Makefile 里的 PKG_HASH.<arch>，留空则退化为 skip 并打印提示）；
# 命令行传入真实 sha256 时无需改 Makefile：
HASH=$(sha256sum dist/atomdns-openwrt-1.0.0-x86_64.tar.gz | cut -d' ' -f1)
make PKG_VERSION=1.0.0 ATOMDNS_ARCH=x86_64 PKG_HASH="$HASH" package/atomdns/compile V=s
```

产物在 `<sdk>/bin/packages/<arch>/base/atomdns-<version>-r<release>.apk`。
`PKG_VERSION` / `PKG_RELEASE` 都用 `?=` 声明，所以命令行（或 CI）可以直接覆盖；
**打新版本时务必传 `PKG_VERSION`**，否则源包名会按 Makefile 的缺省值拼，找不到源包。

产物在 `<sdk>/bin/packages/<arch>/base/atomdns-<version>-r<release>.apk`。

> 若想完全从源码重新编译上游二进制（而不是用预编译包），参照 CI 的 `binary` job：
> `git clone --depth 1 --branch v0.7.1 https://github.com/jasonxtt/atomdns.git` 并核对
> 提交 `e9558b64dd436695800b8502eff135f1be80004e`，再用 `cargo zigbuild` 编译
> `atomdns-native-host`。`ATOMDNS_BUILD_VERSION` 决定注入的程序版本号。

## 📦 发布

当前正式版：**[v1.0.0](https://github.com/LianXia233/atomdns-openwrt/releases/tag/v1.0.0)**
（由 CI 自动构建并发布，tag 指向构建提交）

| 资产 | 说明 |
| --- | --- |
| `atomdns-1.0.0-r3-<arch>-<发行线>.apk` | 单包（程序 + 配置 + LuCI + 接管脚本），共 9 个 |
| `SHA256SUMS` | 全部 apk 的校验和 |
| `atomdns-openwrt-1.0.0-<arch>.tar.gz` | 打包用源包，每个架构一份（跨发行线共用），可直接放进 SDK 的 `dl/`；由 CI 的 release 步骤发布 |
| `SOURCE_SHA256SUMS` | 全部源包的校验和，下载后可用它核对并作为 `PKG_HASH` 传入 |

命名规则：`<arch>` ∈ `x86_64` / `aarch64_cortex-a53` / `aarch64_generic`，
`<发行线>` ∈ `openwrt-25.12` / `openwrt-snapshot` / `immortalwrt-25.12`。

Release 只保留最新 rN 的多架构资产（旧的单架构 `r1` 已移除）；每个 apk 的 `arch`、
`version` 与 `license` 均由 CI 用 `apk adbdump` 断言后才上传。源包按内容哈希去重
（同一 arch 的三条发行线是同一份 tar.gz），单独用 `SOURCE_SHA256SUMS` 列出。
若某个 tag 的 Release 里看不到源包，说明那次 release 步骤没跑成（历史 v1.0.0 就是这样），
请改用「方式 A」本地组装。

版本策略：`vX.Y.Z` 为打包发布版本；内置 AtomDNS 程序版本由
`ATOMDNS_BUILD_VERSION` 注入，WebUI 清单同步为该版本。上游源码固定为 `v0.7.1`
（提交 `e9558b64dd436695800b8502eff135f1be80004e`）。

## ⚠️ 注意

1. **默认 RealIP**：FakeIP 需要本机 6666/1053 的 FakeIP 上游，没有时不要切回 fakeip。
2. **WebUI/API 无认证**：9099 只应暴露在内网。
3. **端口 5335**：5353 通常被 avahi/mDNS 占用；改端口请用 LuCI 高级设置。
4. `/etc/atomdns/` 在 apk 保护路径内，升级时新默认值会落成 `*.apk-new`，旧配置保留。
   （`conffiles` 另名单独保护三个 YAML；`procd` 不使用 UCI 配置，`reload` 就是 stop+start，不会由 `uci commit atomdns` 自动触发。）
5. 在线自更新只支持 x86_64；x86_64 以外的设备升级统一走 apk。
6. SDK 按目录实时解析文件名，并核对同目录 `sha256sums` 后才解包使用；仅打 OpenWrt 25.12.6、
   OpenWrt SNAPSHOT、ImmortalWrt 25.12.2 三条发行线（升小版本只需改 `build.yml` 的 env）。
7. **LuCI 视图与菜单文案目前只有中文**（`overview.js` 里直接写死字符串，未走 `_()` +
   `po/zh_hans/atomdns.po`）。这是有意选择：本项目定位为中文用户的家用路由器面板，
   不做多语言。要提交进 `luci` feed 或被非中文用户使用前，需要先把可译文本抽出来；
8. 只提供 `x86_64` / `aarch64_cortex-a53` / `aarch64_generic` 三个包架构；
   Raspberry Pi 4/5 对应 `aarch64_cortex-a72` / `aarch64_cortex-a76`，二进制是同一份，
   矩阵项已预置但默认关闭（见「维护：加平台 / 加发行线」）。

## 📄 许可与上游

本仓库的打包脚本、procd 脚本、DNS 接管脚本与 LuCI 视图均为 **GPL-3.0**（见 [LICENSE](LICENSE)）。
AtomDNS 本体版权归 [jasonxtt/atomdns](https://github.com/jasonxtt/atomdns)（GPL-3.0）；
本仓库不直接分发上游源码，CI 在构建时按固定 tag 浅克隆，并校验提交哈希 `e9558b6`。

## 🗂 目录结构

| 路径 | 职责 |
| --- | --- |
| `Makefile` | OpenWrt 包定义（SECTION/CATEGORY/SUBMENU、安装段、postinst/prerm、conffiles）；拷到 SDK 的 `package/atomdns/` 即可。`PKG_VERSION` / `PKG_RELEASE` / `PKG_HASH.<arch>` 都可命令行覆盖 |
| `.github/matrix.json` | 包架构 × 目标平台 × 发行线的矩阵清单（唯一事实来源，含未启用的 a72/a76 样例） |
| `build-bundle.sh` | 把静态二进制 + 默认配置 + procd/LuCI 组装成 `atomdns-openwrt-<ver>-<arch>.tar.gz` 源包，固定 mtime 保证可复现 |
| `config-extra/` | 构建时追加的直连白名单（`whitelist.txt`）等额外配置 |
| `files/` | **按设备安装路径镜像**的运行时文件树：`files/etc/init.d/atomdns`（procd 服务）、`files/etc/init.d/atomdns-recover`（开机守卫）、`files/usr/bin/atomdns-dnsctl`（接管/保活）、`files/usr/bin/atomdns-configctl`（读写高级设置）、`files/etc/apk/protected_paths.d/atomdns.list` |
| `luci-app-atomdns/` | 标准 LuCI 插件目录结构：`htdocs/luci-static/resources/view/atomdns/overview.js`（JS 视图）、`root/usr/share/luci/menu.d/luci-app-atomdns.json`、`root/usr/share/rpcd/acl.d/luci-app-atomdns.json`（打包时与主程序同打入单 apk） |
| `scripts/` | 构建期配置注入脚本：`patch-config.py`（注入腾讯 DoH、白名单）、`update-rules.py`（在线更新 SRS 分流规则）；由 `build-bundle.sh` 调用 |
| `tools/` | 开发与调试工具：`check_pkg_structure.py`（打包结构自检，进 CI lint job）、`check_luci_page.py`（Playwright 无头校验；默认只读，设 `SMOKE_CONFIRM=1` 才会在真机上做取消接管/保存重启）、`sftp_put.py`（SFTP 上传，校验 known_hosts）。不参与构建 |
| `.github/workflows/build.yml` | CI：编静态二进制 → 各 SDK 打包 apk → 随 Release 发布 apk 与源包 |
| `docs/` | GitHub Pages 介绍页与 Release 说明（`release-<tag>.md`） |

路径约定：所有打包相关输入都在仓库根目录或上述固定子目录，`build-bundle.sh` 通过
`HERE`（脚本所在目录）拼接路径，因此在任意工作目录下调用都不会错位；产物统一输出到
`dist/`（已在 `.gitignore` 中忽略）。源码换行统一 LF（见 `.gitattributes`）。
