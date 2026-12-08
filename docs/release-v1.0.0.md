# AtomDNS for OpenWrt v1.0.0

首个正式版：把 AtomDNS 打包成单个 OpenWrt apk，带 LuCI 控制台和可逆的 DNS 接管。

> **本次为 v1.0.0 的重新构建（r5）**，已清空旧 Release 并从修复后的 `main` 全量重编。包含 [Issue #1](https://github.com/LianXia233/atomdns-openwrt/issues/1) 的修复：
> - `Makefile` 按 SDK 的 `ARCH_PACKAGES` 自动推导包架构（mt7986a / mediatek-filogic → `aarch64_cortex-a53`），不再写死矩阵外的 `aarch64`，源包 404 根因消除；
> - `PKG_HASH` 可从 `<sdk>/dl/SOURCE_SHA256SUMS` 自动按源包名读取，下载校验不再一律跳过；
> - LuCI 应用日志时间按**路由器系统时区**换算，与「接管与服务」的系统日志同口径；
> - 日志区新增「清除应用日志」（带二次确认，仅清应用日志、不动系统日志）。
>
> 升级后请清 LuCI 缓存并强制刷新页面：`rm -rf /tmp/luci-modulecache /tmp/luci-indexcache*`。

> **CI 优化：** 同一 arch 下不同发行线打出的 apk 对设备是等价的（静态 musl 二进制，不链接目标系统 libc），旧矩阵的 3 arch × 3 发行线 = 9 次 SDK 编译已合并为**每架构 1 次**。本次 Release 只有 **3 个通用 apk**，文件名不再带发行线后缀。

## 资产

每个包架构 1 个通用 apk，共 3 个，文件名 `atomdns-1.0.0-r5-<arch>.apk`：

| `<arch>` | 适用平台 |
| --- | --- |
| `x86_64` | x86/64 软路由、虚拟机、NAS |
| `aarch64_cortex-a53` | mediatek/filogic、qualcommax 等 |
| `aarch64_generic` | rockchip/armv8、armsr/armv8 等通用 arm64 |

统一用 OpenWrt 25.12 SDK 打包（apk-tools 3.x），兼容 `openwrt-25.12`、`openwrt-snapshot`、`immortalwrt-25.12`；只要设备 `DISTRIB_ARCH` 与 `<arch>` 一致即可安装，无需按发行线挑选文件。

- 每个 apk 均为单包（程序 + 默认配置 + procd 服务 + LuCI 页面 + 接管脚本）
- `SHA256SUMS` — 全部 apk 的校验和
- `atomdns-openwrt-1.0.0-<arch>.tar.gz` — 打包用源包（每架构一份，可直接放进 SDK 的 `dl/`）
- `SOURCE_SHA256SUMS` — 全部源包的校验和，可作 `PKG_HASH` 传入

## 构成

- 程序：上游 [AtomDNS](https://github.com/jasonxtt/atomdns) **v0.7.1** 源码
- 工具链：**rustup 官方 Rust 1.96.0** + `x86_64-unknown-linux-musl` / `aarch64-unknown-linux-musl` + `cargo-zigbuild`（静态 musl）
- 打包：OpenWrt 25.12 apk SDK（apk-tools 3.x，每架构 1 次，共 3 次），**不编译 Rust**
- 版本号：程序与 WebUI 清单均注入 `v1.0.0`

## 安装

```sh
# 先查设备包架构：grep -m1 DISTRIB_ARCH /etc/openwrt_release
scp atomdns-1.0.0-r5-aarch64_cortex-a53.apk root@<router>:/tmp/
ssh root@<router>
apk add --allow-untrusted /tmp/atomdns-1.0.0-r5-aarch64_cortex-a53.apk
```

安装后：DNS 监听 `5335`（UDP/TCP），WebUI `http://<router>:9099/`，
LuCI 入口「服务 → AtomDNS 智能 DNS」，路径 `/cgi-bin/luci/admin/services/atomdns`。

让 dnsmasq 转发（服务启动时也会自动接管）：

```sh
uci set dhcp.@dnsmasq[0].noresolv='1'
uci -q delete dhcp.@dnsmasq[0].server
uci add_list dhcp.@dnsmasq[0].server='127.0.0.1#5335'
uci commit dhcp
/etc/init.d/dnsmasq restart
```

## 亮点

- **可逆接管**：启动时在 `prerouting priority dstnat - 10` 抢回 LAN 的 53，
  停止时删除规则并还原 dnsmasq；失败安全，不会把 DNS 指向死端口。
- **LuCI 控制台**：状态/PID/内存/版本、接管开关、端口/模式/SOCKS 高级设置、
  插件内中文细分日志。
- **代理友好**：默认 RealIP，国外 DoH 经 HomeProxy/sing-box 的 TUN 自动代理；
  也可在高级设置里填 SOCKS5。
- **开机守卫**：禁用自启后重启也会自动还原 dnsmasq。

## 注意

- 默认 RealIP；没有 FakeIP 上游时不要切回 fakeip。
- WebUI/API 无认证，9099 仅限内网。
- 5353 常被 avahi 占用，因此默认使用 5335。

完整说明见仓库 [README](https://github.com/LianXia233/atomdns-openwrt#readme)。
