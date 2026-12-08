<div align="center">

# AtomDNS for OpenWrt

**单包 APK · LuCI 控制台 · DNS 自动接管与恢复 · 与 HomeProxy 共存**

[![Build](https://github.com/LianXia233/atomdns-openwrt/actions/workflows/build.yml/badge.svg)](https://github.com/LianXia233/atomdns-openwrt/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/LianXia233/atomdns-openwrt?style=flat-square&color=2f81f7&label=release)](https://github.com/LianXia233/atomdns-openwrt/releases)
[![License](https://img.shields.io/badge/license-GPL--3.0-3fb950?style=flat-square)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-OpenWrt%2025.12%20%7C%20SNAPSHOT%20%7C%20ImmortalWrt%2025.12-8957e5?style=flat-square)](#)
[![Arch](https://img.shields.io/badge/arch-amd64%20%7C%20arm64-0969da?style=flat-square)](#)
[![Upstream](https://img.shields.io/badge/upstream-atomdns%20v0.7.1-555?style=flat-square)](https://github.com/jasonxtt/atomdns)

<p>
  <a href="#-核心特性">核心特性</a> ·
  <a href="#-安装与使用">安装与使用</a> ·
  <a href="#-工作原理">工作原理</a> ·
  <a href="#-自行构建">自行构建</a> ·
  <a href="#-仓库结构">仓库结构</a>
</p>

</div>

---

将 [AtomDNS](https://github.com/jasonxtt/atomdns)（纯 Rust 实现的 MosDNS 兼容 DNS 分流与缓存服务器）打包为 **单个 OpenWrt `.apk`**，内置静态二进制、默认规则与配置、procd 服务、LuCI 管理页面以及 DNS 自动接管/还原脚本。

> [!IMPORTANT]
> **适用范围**：仅支持基于 `apk-tools` 3.x 的 **OpenWrt 25.12 / SNAPSHOT** 与 **ImmortalWrt 25.12**（`x86_64` / `aarch64_cortex-a53` / `aarch64_generic`）。
> 不支持使用 `opkg`/`ipk` 的 24.10 及更早版本，也不提供 mips / armv7 等 32 位架构包。

---

## ✨ 核心特性

| | 特性 | 说明 |
| --- | --- | --- |
| 🧩 | **单包即用** | 一个 `.apk` 打包主程序、默认配置、SRS 规则、LuCI 界面与接管脚本，仅依赖 `ca-bundle` |
| 🔀 | **自动接管与还原** | 启动自动接管 LAN DNS（`LAN :53 → dnsmasq → AtomDNS :5335`），停止或卸载自动恢复原 `dnsmasq` |
| 🛡 | **失败安全与保活** | 端口未就绪不接管；每 30s 自检一次，被 HomeProxy / fw4 重置时自动修回；连续 3 次不通自动退回 |
| 🖥 | **LuCI 控制台** | 集成状态监控、PID/内存/线程、终端风格统一日志（完整日期、按时间混排）与端口/模式/SOCKS5 高级设置；高级设置与原生 WebUI 自动同步 |
| 🚀 | **代理友好** | 默认 `realip` 模式，内置国内 DoH/DoT 与直连白名单，国外 DoH 可经 HomeProxy/sing-box TUN 或 SOCKS5 出站 |

---

## 📖 安装与使用

### 1. 确认路由器架构

SSH 登录路由器查看 `DISTRIB_ARCH`：

```sh
grep -m1 'DISTRIB_ARCH' /etc/openwrt_release
```

前往 [Releases](https://github.com/LianXia233/atomdns-openwrt/releases) 下载对应 `.apk`：

| `DISTRIB_ARCH` | 典型平台 / 设备 | 对应资产 |
| --- | --- | --- |
| `x86_64` | x86_64 软路由、虚拟机、NAS | `*-x86_64.apk` |
| `aarch64_cortex-a53` | MediaTek Filogic（MT7981/7986）、Qualcommax | `*-aarch64_cortex-a53.apk` |
| `aarch64_generic` | Rockchip/ARMv8、armsr/ARMv8、BCM4908 等通用 arm64 | `*-aarch64_generic.apk` |

> [!TIP]
> 每个架构只有**一个通用 apk**，文件名不带发行线后缀。包内是静态 musl 二进制，不链接目标系统 libc，用 OpenWrt 25.12 SDK 打包后可在 `openwrt-25.12`、`openwrt-snapshot`、`immortalwrt-25.12` 上安装（三者均为 `apk-tools` 3.x、同架构名一致）。CI 不再按发行线重复编译。

### 2. 安装、升级与卸载

将下载好的 `.apk` 上传至路由器 `/tmp/` 后执行：

```sh
# 安装（自建包无官方签名索引，需加 --allow-untrusted）
apk add --allow-untrusted /tmp/atomdns-*.apk
```

安装完成后会自动启用 `atomdns` 与 `atomdns-recover` 开机自启、启动服务并接管 LAN DNS。

- **升级**：上传新版 `.apk` 后重新执行 `apk add --allow-untrusted /tmp/atomdns-*.apk`。`/etc/atomdns/` 位于 apk 保护路径内，原有配置会保留，新默认配置会写出为 `*.apk-new`。
- **卸载**：执行 `apk del atomdns`，卸载前脚本会自动还原 `dnsmasq`、清理 nftables 规则并清除 LuCI 缓存。

### 3. LuCI 控制台与 WebUI

- **LuCI 管理页面**：路由器后台 **服务 → AtomDNS 智能 DNS**（`http://<路由器IP>/cgi-bin/luci/admin/services/atomdns`）
- **AtomDNS 原生 WebUI**：`http://<路由器IP>:9099/`（查看分流规则、缓存命中、审计日志与上游状态）

#### 高级设置参数说明

| 设置项 | 可选项 | 默认值 | 说明 |
| --- | --- | --- | --- |
| **客户端记录** | `relay` / `direct` | `relay` | `relay` 保留 `.lan` 本地主机名解析，审计显示 `127.0.0.1`；`direct` 审计显示 **真实客户端 IP** |
| **运行模式** | `realip` / `fakeip` | `realip` | 普通与 TUN 共存场景保持 `realip`；仅在具备本机 FakeIP 上游时切换 `fakeip` |
| **监听端口** | `1–65535` | `5335` | 避开 `dnsmasq`（`53`）与 `avahi/mDNS`（`5353`） |
| **SOCKS5 上游** | `IP:端口` | 留空 | 例如 `127.0.0.1:5330`，**禁止填写域名**以免引发解析回环；留空则直接走路由/TUN |

> [!NOTE]
> 在 LuCI 保存配置时，系统会自动先备份原文件并运行 `atomdns check` 校验，校验失败则自动回滚，避免错误配置导致服务无法启动。
>
> 高级设置的运行模式与 SOCKS5 上游会以 WebUI 已保存的值为准显示，两端保持一致；从 LuCI 修改并保存时，会同步写回配置并清除 WebUI 中的对应差异，避免两处显示不一致。

### 4. 与 HomeProxy / sing-box 共存

AtomDNS 在 `dstnat - 10` 挂载 nftables 链，优先级早于 HomeProxy/sing-box 的 `:53` 劫持（`dstnat - 1` / `dstnat + 2`），无需关闭 HomeProxy 即可接管分流。

> [!WARNING]
> **防回环要点**：
> 1. 不要将 HomeProxy/sing-box 自身的 bootstrap DNS 指向 AtomDNS 的 `5335` 端口。
> 2. 默认配置中的上游 DoH 均自带 `dial_addr`，建立连接不依赖外部域名解析。
> 3. 若配置 SOCKS5 代理，仅允许填写 `IP:端口`。

<details>
<summary><b>⌨️ 常用 CLI 命令速查（点击展开）</b></summary>

```sh
# 服务启停与重启
/etc/init.d/atomdns start
/etc/init.d/atomdns stop
/etc/init.d/atomdns restart

# 查看接管与保活状态（JSON）
atomdns-dnsctl status

# 手动触发接管 / 手动还原 dnsmasq
atomdns-dnsctl apply
atomdns-dnsctl restore

# 切换客户端记录模式（relay | direct）
atomdns-dnsctl set-client-mode direct

# 读取当前高级设置 / 查看最近 50 条日志
atomdns-configctl get
atomdns-configctl logs 50

# 修改端口 / 运行模式 / SOCKS5（修改后需重启 atomdns 生效）
atomdns-configctl set-port 5335
atomdns-configctl set-dns-mode realip
atomdns-configctl set-socks 127.0.0.1:5330

# LuCI 视图版本戳：读取当前戳，或在热更新 JS 后刷新原生缓存戳
atomdns-configctl ui-stamp
atomdns-configctl bump-stamp
```

</details>

<details>
<summary><b>🩺 常见故障排查（点击展开）</b></summary>

1. **服务未启动或端口未监听**
   - 查看系统日志：`logread -e atomdns`，或在 LuCI 页面查看「应用错误」分区。
   - 手动校验配置：`atomdns check -c /etc/atomdns/config_custom.yaml`。
   - 检查端口占用：`ss -lnup | grep 5335`。
2. **担心配置异常导致断网**
   - 启动阶段若进程或端口未就绪，`atomdns-dnsctl apply` 会直接放弃接管并还原 `dnsmasq`。
   - 运行期间若连续 3 次保活检测（每 30 秒一次）发现端口不可达，会自动撤回接管并还原 `dnsmasq`。
   - 禁用自启后重启路由器时，开机守卫 `/etc/init.d/atomdns-recover` 会自动恢复 `dnsmasq`。

</details>

---

## 🧠 工作原理

```text
LAN 客户端 (:53)
   │
   ▼  [nftables: inet atomdns / prerouting @ dstnat - 10]
   ├── relay 模式  ──▶ dnsmasq (:53, 本地 DHCP 名字) ──▶ 127.0.0.1:5335 (AtomDNS)
   └── direct 模式 ──▶ 127.0.0.1:5335 (AtomDNS，审计可见真实客户端 IP)
                           ├── 国内 / 白名单 ──▶ 阿里 / 腾讯 DoH（直连）
                           └── 国外域名     ──▶ Google / Cloudflare DoH（代理 / TUN）
```

| 生命周期操作 | 行为说明 |
| --- | --- |
| `start` / 开机 | 等待进程与监听端口就绪后建立 nft 链并切换 `dnsmasq` 上游；失败立即回滚 |
| `stop` | 删除 `inet atomdns` 表，按 `/etc/atomdns/dns-takeover.state` 快照还原 `dnsmasq` |
| `restart` | 先还原再接管（幂等） |
| `disable` + 重启 | `atomdns-recover` 检测到未启用 `S99atomdns` 时自动还原 `dnsmasq` |
| `apk del atomdns` | `prerm` 自动还原 DNS、停止服务、取消自启并清理 LuCI 缓存 |

---

## 🛠 自行构建

本仓库通过 [`.github/workflows/build.yml`](.github/workflows/build.yml) 自动完成「编译静态二进制 → 多平台 SDK 打包 → 发布 Release」。如需本地打包：

### 1. 准备源包（二选一）

- **方式 A：本地组装**（使用 `build-bundle.sh` 组装可复现源包，自动注入腾讯 DoH/DoT、[`config-extra/whitelist.txt`](config-extra/whitelist.txt) 与最新 SRS 规则）：

```sh
git clone https://github.com/LianXia233/atomdns-openwrt.git
cd atomdns-openwrt

curl -fsSLO https://github.com/jasonxtt/atomdns/releases/download/v0.7.1/config_rust.zip
echo "4a610c1477571f11dd0136ac9738cdbcc33050d125a9ad20d0a2ac8adc9a4868  config_rust.zip" | sha256sum -c -

# ARCH 必须与目标 SDK 的 ARCH_PACKAGES 一致（x86_64 / aarch64_cortex-a53 /
# aarch64_generic ...）；缺省 aarch64_cortex-a53，脚本会检查是否在发布矩阵内。
ARCH=aarch64_cortex-a53 VERSION=1.0.0 ./build-bundle.sh /path/to/atomdns-linux-arm64.tar.gz config_rust.zip dist
```

- **方式 B：下载源包**：从 [Releases](https://github.com/LianXia233/atomdns-openwrt/releases) 下载对应架构的 `atomdns-openwrt-<version>-<arch>.tar.gz` 与 `SOURCE_SHA256SUMS`。

> ⚠️ **mt7986a / mediatek-filogic 请用 `aarch64_cortex-a53`**。Release 只有 `aarch64_cortex-a53` / `aarch64_generic` / `x86_64` 三种源包，**没有裸 `aarch64`**，用它会得到 404（[Issue #1](https://github.com/LianXia233/atomdns-openwrt/issues/1)）。`Makefile` 现在默认从 SDK 的 `ARCH_PACKAGES` 自动推导，一般无需手动指定。

### 2. 放入 OpenWrt SDK 编译

```sh
mkdir -p <sdk>/package/atomdns
cp Makefile <sdk>/package/atomdns/Makefile
cp dist/atomdns-openwrt-1.0.0-aarch64_cortex-a53.tar.gz <sdk>/dl/
cp SOURCE_SHA256SUMS <sdk>/dl/     # 方式 B 下载的文件；Makefile 会自动取哈希

cd <sdk> && make defconfig
make PKG_VERSION=1.0.0 package/atomdns/compile V=s
```

`PKG_HASH` 会自动从 `<sdk>/dl/SOURCE_SHA256SUMS` 里匹配对应源包的那一行读取，下载完整性校验照常生效；本地自组源包时也可用 `build-bundle.sh` 打印的 sha256 显式传入：

```sh
make PKG_VERSION=1.0.0 ATOMDNS_ARCH=aarch64_cortex-a53 \
     PKG_HASH=<build-bundle.sh 打印的值> package/atomdns/compile V=s
```

编译产物位于 `<sdk>/bin/packages/<arch>/*/atomdns-*.apk`；在 `make menuconfig` 中位于 **LuCI → Applications → atomdns**。

LuCI 概览页把系统日志与应用日志合并为一条按时间排序的时间线，终端风格展示，时间戳统一为 `YYYY-MM-DD HH:MM:SS` 完整日期。应用日志时间按**路由器自身的系统时区**（`/etc/config/system` 的 `zonename`）换算，与系统日志同口径；浏览器电脑处于其它时区也不会错位。修改系统时区后页面会在下一次 30 秒刷新时自动跟随。页面每 5 秒刷新状态，滚动位置与折叠状态在刷新后保持。

页面标题旁的 `ui <版本戳>` 用于确认浏览器加载的是最新视图。LuCI 以 `luci.js?v=<版本>-<apk 数据库 mtime>` 作为所有模块 JS 的缓存戳：通过 `apk` 安装/升级会自动刷新；若直接替换了 `overview.js`（热更新），需执行 `atomdns-configctl bump-stamp` 刷新该戳，浏览器下次访问即可拉到新 JS，无需手动清缓存。

<details>
<summary><b>⚙️ 进阶：从源码编译二进制 & 扩展架构矩阵（点击展开）</b></summary>

- **从源码编译上游二进制**：使用 `rustup`（`1.96.0`）+ `cargo-zigbuild` 浅克隆 `jasonxtt/atomdns` 对应 tag 并核对 commit 哈希后编译 `atomdns-native-host`。
- **扩展架构**：构建矩阵统一维护在 [`.github/matrix.json`](.github/matrix.json)，在 `platform` 中新增条目即可（已预置 `aarch64_cortex-a72` / `aarch64_cortex-a76` 样例，`enabled: true` 即可启用）。每个 arch 只用 `sdk` 指定的一套 SDK 打一次通用 apk；要登记新的兼容发行线，往 `compatible` 追加字符串即可，不会增加编译次数。
- **离线组装源包**：本地执行 `build-bundle.sh` 时可传入 `UPDATE_RULES=0` 跳过在线更新 SRS 规则。

</details>

---

## 🗂 仓库结构

```text
atomdns-openwrt/
├── .github/
│   ├── matrix.json                                     # 平台架构 + 打包 SDK + 兼容发行线
│   └── workflows/build.yml                             # CI：lint → prepare → binary → package → release
├── config-extra/
│   └── whitelist.txt                                   # 构建期追加的直连域名白名单
├── docs/
│   ├── index.html                                      # GitHub Pages 介绍页（含 assets/tailwind.css）
│   ├── release-notes.md                                # Release 说明默认模板
│   └── release-v1.0.0.md                               # v1.0.0 Release 说明
├── files/
│   ├── etc/
│   │   ├── apk/protected_paths.d/atomdns.list          # apk 升级保护路径清单
│   │   └── init.d/
│   │       ├── atomdns                                 # procd 主服务脚本
│   │       └── atomdns-recover                         # 开机 DNS 还原守卫
│   └── usr/bin/
│       ├── atomdns-configctl                           # 配置读写、校验回滚与日志查询脚本
│       └── atomdns-dnsctl                              # DNS 接管、还原与保活脚本
├── luci-app-atomdns/
│   ├── htdocs/luci-static/resources/view/atomdns/
│   │   └── overview.js                                 # LuCI 纯 JS 管理视图
│   └── root/usr/share/
│       ├── luci/menu.d/luci-app-atomdns.json           # LuCI 菜单注册（admin/services/atomdns）
│       └── rpcd/acl.d/luci-app-atomdns.json            # rpcd 读写与执行权限声明
├── scripts/
│   ├── patch-config.py                                 # 注入腾讯 DoH/DoT 与直连白名单
│   └── update-rules.py                                 # 拉取并校验最新 SRS 分流规则
├── tools/
│   ├── check_luci_page.py                              # Playwright LuCI 页面校验工具
│   ├── check_pkg_structure.py                          # 打包结构与一致性自检脚本（CI lint）
│   └── sftp_put.py                                     # 调试用 SFTP 上传工具
├── build-bundle.sh                                     # 组装可复现源包（.tar.gz）
├── LICENSE                                             # GPL-3.0 许可证
└── Makefile                                            # OpenWrt 单 apk 包定义（LuCI -> Applications）
```

> [!CAUTION]
> **安全与使用提示**：
> 1. AtomDNS WebUI（端口 `9099`）默认无认证，请勿将其暴露到公网。
> 2. LuCI 页面与菜单文案当前仅提供中文。
> 3. OpenWrt 设备请统一通过安装新版 `.apk` 升级，勿使用上游内置的在线自更新。
> 4. 本地提交前可执行 `python3 tools/check_pkg_structure.py` 进行结构自检。

---

## 📄 许可与致谢

- 本仓库打包脚本、procd 服务脚本、DNS 接管脚本与 LuCI 前端均采用 **GPL-3.0** 协议（见 [LICENSE](LICENSE)）。
- AtomDNS 上游项目版权归 [jasonxtt/atomdns](https://github.com/jasonxtt/atomdns)（GPL-3.0）。
