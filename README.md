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

将 [AtomDNS](https://github.com/jasonxtt/atomdns)（纯 Rust 实现的 MosDNS 兼容 DNS 分流与缓存服务器）打包为 **单个 OpenWrt `.apk`**，内置静态二进制、默认规则与配置、procd 服务、LuCI 管理页面与 DNS 自动接管/还原脚本。

> **适用范围**：基于 `apk-tools` 3.x 的 **OpenWrt 25.12 / SNAPSHOT** 与 **ImmortalWrt 25.12**（`x86_64` / `aarch64_cortex-a53` / `aarch64_generic`）。
> 不支持使用 `opkg`/`ipk` 的 24.10 及更早版本，也不提供 mips / armv7 等 32 位架构包。

---

## ✨ 核心特性

- **单包即用**：一个 `.apk` 包含 `atomdns` 主程序、默认配置与分流规则、LuCI 控制台和接管脚本，无额外运行时依赖（仅依赖 `ca-bundle`）。
- **DNS 自动接管与可逆恢复**：启动后自动接管 LAN DNS（`LAN :53 → dnsmasq → AtomDNS :5335`），停止或卸载自动还原原 `dnsmasq` 配置并清理 nftables 规则。
- **失败安全与保活**：启动或端口未就绪时不接管；运行期每 30 秒自检一次，被 HomeProxy / fw4 重置时自动修回；连续 3 次检测到端口不通则自动退回原 `dnsmasq` 配置，避免断网。
- **LuCI 控制台**：提供运行状态、PID、内存/线程、接管状态、分块日志（接管/错误/警告/信息）以及端口、RealIP/FakeIP、客户端记录模式、SOCKS5 等高级设置。
- **代理友好**：默认 `realip` 模式，自带腾讯/阿里国内 DoH/DoT 与常用直连白名单，国外 DoH 可走 HomeProxy/sing-box TUN 或指定 SOCKS5 代理。

---

## 📖 安装与使用教程

### 第一步：确认路由器架构

SSH 登录路由器，执行以下命令查看包架构：

```sh
grep -m1 'DISTRIB_ARCH' /etc/openwrt_release
```

根据输出结果，从 [Releases](https://github.com/LianXia233/atomdns-openwrt/releases) 下载对应 `.apk`：

| `DISTRIB_ARCH` | 典型平台 / 设备 | 对应资产后缀 |
| --- | --- | --- |
| `x86_64` | x86_64 软路由、虚拟机、NAS | `*-x86_64-<发行线>.apk` |
| `aarch64_cortex-a53` | MediaTek Filogic（MT7981/7986）、Qualcommax | `*-aarch64_cortex-a53-<发行线>.apk` |
| `aarch64_generic` | Rockchip/ARMv8、armsr/ARMv8、BCM4908 等通用 arm64 | `*-aarch64_generic-<发行线>.apk` |

发行线可选 `openwrt-25.12`、`openwrt-snapshot`、`immortalwrt-25.12`。三者均使用 `apk-tools` 3.x，同架构 `.apk` 二进制内容一致。

### 第二步：安装、升级与卸载

将下载好的 `.apk` 上传到路由器 `/tmp/` 目录后执行：

```sh
# 1. 安装（自建包无官方签名索引，需加 --allow-untrusted）
apk add --allow-untrusted /tmp/atomdns-*.apk
```

安装完成后会自动启用 `atomdns` 与 `atomdns-recover` 开机自启、启动服务并接管 LAN DNS。

- **升级**：下载新版 `.apk` 后直接执行 `apk add --allow-untrusted /tmp/atomdns-*.apk`。`/etc/atomdns/` 处于 apk 保护路径中，用户修改过的配置会保留，新版本默认配置会以 `*.apk-new` 形式写出。
- **卸载**：
  ```sh
  apk del atomdns
  ```
  卸载前脚本会自动还原 `dnsmasq` 配置、删除接管规则、停止服务并清理 LuCI 缓存。

### 第三步：使用 LuCI 控制台与 WebUI

安装后可直接在路由器后台管理：

- **LuCI 管理页面**：登录 OpenWrt 后台 → **服务 → AtomDNS 智能 DNS**（`/cgi-bin/luci/admin/services/atomdns`）
- **AtomDNS 原生 WebUI**：`http://<路由器IP>:9099/`（可在内网直接查看规则、缓存、审计日志与上游状态）

#### LuCI 高级设置说明

1. **客户端记录模式**（立即生效）：
   - `relay`（默认）：`LAN :53 → dnsmasq → AtomDNS :5335`。保留本地 DHCP 主机名解析（`.lan`），AtomDNS 审计中客户端统一显示 `127.0.0.1`。
   - `direct`：`LAN :53 → AtomDNS :5335`。AtomDNS 审计中显示 **真实 LAN 客户端 IP**，但不会经过 `dnsmasq`（`.lan` 等内网域名需自行在 hosts 中维护）。
2. **运行模式**（修改并重启后生效）：
   - `realip`（默认）：直接返回真实解析 IP，适合与 HomeProxy / sing-box 等 TUN 模式共存。
   - `fakeip`：返回 FakeIP（需本机存在对应的 FakeIP 上游环境，普通场景请保持 `realip`）。
3. **监听端口**：默认 `5335`（避免与 `dnsmasq` 的 `53` 及 `avahi/mDNS` 的 `5353` 冲突）。
4. **SOCKS5 上游**：仅填写 `IP:端口`（例如 HomeProxy 提供的 `127.0.0.1:5330`），**不要填写域名**以免引发 DNS 解析回环；留空则由路由/TUN 规则接管流量。

> 修改设置点击保存时，系统会自动先备份配置并运行 `atomdns check` 校验，校验失败会自动回滚，防止错误配置导致服务无法启动。

### 第四步：与 HomeProxy / sing-box 共存

本包在设计上可直接与 HomeProxy（sing-box）共存：

1. **接管优先级**：HomeProxy 通常在 `dstnat - 1` / `dstnat + 2` 劫持 LAN `:53`；AtomDNS 在更早的 `dstnat - 10` 建立 `inet atomdns` 表，确保 LAN 查询先由 AtomDNS 处理分流，再由单播/TUN 出站。
2. **防回环要求**：
   - 不要把 HomeProxy/sing-box 自身的 bootstrap DNS 指回 AtomDNS 的 `5335` 端口。
   - 默认配置中的上游 DoH 均已附带 `dial_addr`（直连 IP），建立连接时不依赖额外域名解析。
   - 如填写了 `SOCKS5` 地址，只允许 `IP:端口`。

### 第五步：常用命令行速查

```sh
# 服务启停与重启
/etc/init.d/atomdns start
/etc/init.d/atomdns stop
/etc/init.d/atomdns restart

# 查看接管与保活状态（JSON 输出）
atomdns-dnsctl status

# 手动触发接管 / 手动恢复原 dnsmasq
atomdns-dnsctl apply
atomdns-dnsctl restore

# 切换客户端记录模式（relay | direct）
atomdns-dnsctl set-client-mode direct

# 读取当前高级设置 / 查看最近日志
atomdns-configctl get
atomdns-configctl logs 50

# 修改端口 / 运行模式 / SOCKS5（修改后需重启 atomdns 生效）
atomdns-configctl set-port 5335
atomdns-configctl set-dns-mode realip
atomdns-configctl set-socks 127.0.0.1:5330
```

### 第六步：常见故障排查

1. **服务未运行或端口未监听**
   - 检查日志：`logread -e atomdns` 或在 LuCI 页面查看「应用错误」分区。
   - 手动校验配置：`atomdns check -c /etc/atomdns/config_custom.yaml`。
   - 检查 `5335` 端口是否被占用：`ss -lnup | grep 5335`。
2. **担心断网 / DNS 黑洞**
   - 若启动时进程或端口未就绪，`atomdns-dnsctl apply` 会直接放弃接管并恢复 `dnsmasq`。
   - 若运行中端口连续 3 次自检（30 秒/次）不可达，保活机制会自动删除接管标记、清理 `inet atomdns` 表并还原 `dnsmasq`。
   - 若手动禁用了 `atomdns` 自启并重启路由器，开机守卫 `/etc/init.d/atomdns-recover` 会自动还原 `dnsmasq`。
3. **手动恢复默认配置**
   - 配置备份位于 `/etc/atomdns/dns-takeover.state`（dnsmasq 快照）与 `*.atomdns-bak`；升级保留的新默认文件为 `*.apk-new`。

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
| `start` / 开机 | 等待 `atomdns` 进程与监听端口就绪后创建 nft 规则并切换 dnsmasq 上游；任一步失败立即回滚 |
| `stop` | 删除 `inet atomdns` nft 表，按快照还原 `dnsmasq` |
| `restart` | 先还原再重新接管（幂等） |
| `disable` + 重启 | 开机守卫 `atomdns-recover` 检测到未启用 `S99atomdns` 时自动还原 `dnsmasq` |
| `apk del atomdns` | `prerm` 自动还原 DNS、停服务、禁自启并清理 LuCI 缓存 |

---

## 🛠 自行构建教程

仓库默认通过 [`.github/workflows/build.yml`](.github/workflows/build.yml) 自动完成「编译静态二进制 → 各平台 SDK 打包 → 发布 Release」。如需在本地或自建环境中打包，可按以下步骤操作：

### 1. 准备源包（二选一）

- **方式 A：本地组装源包**（需准备上游预编译二进制与 `config_rust.zip`）：

```sh
git clone https://github.com/LianXia233/atomdns-openwrt.git
cd atomdns-openwrt

# 下载并校验上游配套配置包（哈希见 .github/workflows/build.yml 的 CONFIG_ZIP_SHA256）
curl -fsSLO https://github.com/jasonxtt/atomdns/releases/download/v0.7.1/config_rust.zip
echo '4a610c1477571f11dd0136ac9738cdbcc33050d125a9ad20d0a2ac8adc9a4868  config_rust.zip' | sha256sum -c -

# 组装可复现源包（ARCH 可选 x86_64 / aarch64_cortex-a53 / aarch64_generic）
ARCH=x86_64 VERSION=1.0.0 ./build-bundle.sh /path/to/atomdns-linux-amd64-musl.tar.gz config_rust.zip dist
```

  > 本地组装会注入腾讯 DoH/DoT、追加 [`config-extra/whitelist.txt`](config-extra/whitelist.txt) 并拉取最新 SRS 规则（离线构建可加 `UPDATE_RULES=0`）。

- **方式 B：从 Release 下载源包**：直接从 [Releases](https://github.com/LianXia233/atomdns-openwrt/releases) 下载 `atomdns-openwrt-<version>-<arch>.tar.gz` 与 `SOURCE_SHA256SUMS` 校验。

### 2. 放入 OpenWrt SDK 打包

```sh
mkdir -p <sdk>/package/atomdns
cp Makefile <sdk>/package/atomdns/Makefile
cp dist/atomdns-openwrt-1.0.0-x86_64.tar.gz <sdk>/dl/

cd <sdk>
make defconfig
HASH=$(sha256sum dl/atomdns-openwrt-1.0.0-x86_64.tar.gz | cut -d' ' -f1)
make PKG_VERSION=1.0.0 ATOMDNS_ARCH=x86_64 PKG_HASH="$HASH" package/atomdns/compile V=s
```

编译产物位于 `<sdk>/bin/packages/<arch>/base/atomdns-*.apk`。

### 3. 从源码编译上游二进制（可选）

如需自行编译上游静态 musl 二进制，可按 CI `binary` job 流程：使用 `rustup`（`1.96.0`）+ `cargo-zigbuild` 浅克隆 `jasonxtt/atomdns` 对应 tag 并校验 commit 哈希后编译 `atomdns-native-host`。

### 4. 扩展架构或发行线

平台与发行线矩阵统一维护在 [`.github/matrix.json`](.github/matrix.json) 中：
- 新增架构：在 `platform` 数组添加条目（`arch` 需与目标 SDK 的 apk 架构名一致，文件内已预置 `aarch64_cortex-a72` / `aarch64_cortex-a76` 样例，`enabled: true` 即可启用）。
- 新增发行线：在 `distro` 数组添加条目并在 `build.yml` 中配置对应版本号环境变量。

---

## 🗂 仓库结构与注意事项

| 路径 | 说明 |
| --- | --- |
| `Makefile` | OpenWrt 包定义（单 apk 打包、`postinst`/`prerm`、`conffiles`、许可证安装） |
| `build-bundle.sh` | 组装可复现源包（含 ELF 架构检查、配置注入、SRS 规则更新与时间基准） |
| `files/` | 设备端运行时文件树（`etc/init.d/`、`usr/bin/`、`etc/apk/protected_paths.d/`） |
| `luci-app-atomdns/` | 标准 LuCI 插件目录（`htdocs/luci-static/resources/view/atomdns/overview.js`、`root/usr/share/{luci/menu.d,rpcd/acl.d}/luci-app-atomdns.json`） |
| `config-extra/` | 构建期追加的直连白名单（`whitelist.txt`） |
| `scripts/` | 构建期配置注入与 SRS 规则更新脚本（`patch-config.py`、`update-rules.py`） |
| `tools/` | 结构自检与调试工具（`check_pkg_structure.py`、`check_luci_page.py`、`sftp_put.py`） |
| `.github/` | CI 工作流（`workflows/build.yml`）与构建矩阵（`matrix.json`） |
| `docs/` | GitHub Pages 介绍页与 Release 说明模板 |

**注意事项**：
1. WebUI（端口 `9099`）默认无认证，请勿将 `9099` 端口暴露到公网。
2. LuCI 界面与菜单文案目前仅提供中文。
3. 在线自更新仅上游 x86_64 适用，OpenWrt 设备统一通过安装新版 `.apk` 升级。
4. 本地校验仓库结构可执行 `python3 tools/check_pkg_structure.py`。

---

## 📄 许可与致谢

- 本仓库打包脚本、procd 服务脚本、DNS 接管脚本与 LuCI 前端均采用 **GPL-3.0** 协议（见 [LICENSE](LICENSE)）。
- AtomDNS 上游项目版权归 [jasonxtt/atomdns](https://github.com/jasonxtt/atomdns)（GPL-3.0）。
