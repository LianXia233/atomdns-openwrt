# AtomDNS for OpenWrt v1.0.1

在 v1.0.0 基础上同步 LuCI 与原生 WebUI 的配置状态，重做终端风格日志视图，并加入视图版本缓存戳。已清空旧 Release 并从 `main` 全量重编。

> **本次改动：**
> - **状态自动同步**：`atomdns-configctl get` 优先读取 WebUI 已保存的设置（`flags.dns_mode` / `proxies.main_proxy.addr`），无差异时回退 YAML；从 LuCI 保存会写回配置并清除 WebUI 对应差异，两端不再各自显示不同值。
> - **日志视图重构**：系统日志与应用日志合并为单一终端风格窗口，去掉分类，按 `YYYY-MM-DD HH:MM:SS` 时间升序混排；应用日志按路由器系统时区换算；刷新后滚动位置保持。
> - **版本缓存戳**：LuCI 标题旁显示 `ui <戳>` 徽标；新增 `atomdns-configctl ui-stamp` / `bump-stamp`，热更新 JS 后可刷新 LuCI 原生缓存戳，无需手动清缓存。
> - 提示文案精简、按钮区 flex 布局，避免提示刷屏挤压页面。
>
> 升级后无需手动清缓存；若曾直接替换过 `overview.js`，执行一次 `atomdns-configctl bump-stamp` 即可。

## 资产

每个包架构 1 个通用 apk，共 3 个，文件名 `atomdns-1.0.1-r1-<arch>.apk`：

| `<arch>` | 适用平台 |
| --- | --- |
| `x86_64` | x86/64 软路由、虚拟机、NAS |
| `aarch64_cortex-a53` | mediatek/filogic、qualcommax 等 |
| `aarch64_generic` | rockchip/armv8、armsr/armv8 等通用 arm64 |

统一用 OpenWrt 25.12 SDK 打包（apk-tools 3.x，每架构 1 次，共 3 次），兼容 `openwrt-25.12`、`openwrt-snapshot`、`immortalwrt-25.12`；只要设备 `DISTRIB_ARCH` 与 `<arch>` 一致即可安装，无需按发行线挑选文件。

- 每个 apk 均为单包（程序 + 默认配置 + procd 服务 + LuCI 页面 + 接管脚本）
- `SHA256SUMS` — 全部 apk 的校验和
- `atomdns-openwrt-1.0.1-<arch>.tar.gz` — 打包用源包（每架构一份，可直接放进 SDK 的 `dl/`）
- `SOURCE_SHA256SUMS` — 全部源包的校验和，可作 `PKG_HASH` 传入

## 构成

- 程序：上游 [AtomDNS](https://github.com/jasonxtt/atomdns) **v0.7.1** 源码
- 工具链：**rustup 官方 Rust 1.96.0** + `x86_64-unknown-linux-musl` / `aarch64-unknown-linux-musl` + `cargo-zigbuild`（静态 musl）
- 打包：OpenWrt 25.12 apk SDK（apk-tools 3.x，每架构 1 次，共 3 次），**不编译 Rust**
- 版本号：程序与 WebUI 清单均注入 `v1.0.1`，apk 修订号 `r1`

## 安装与升级

```sh
# 先查设备包架构：grep -m1 DISTRIB_ARCH /etc/openwrt_release
scp atomdns-1.0.1-r1-aarch64_cortex-a53.apk root@<router>:/tmp/
ssh root@<router>
apk add --allow-untrusted /tmp/atomdns-1.0.1-r1-aarch64_cortex-a53.apk
```

`/etc/atomdns/` 在 apk 保护路径内，升级会保留原有配置，新默认值写成 `*.apk-new`。安装后：DNS 监听 `5335`（UDP/TCP），WebUI `http://<router>:9099/`，LuCI 入口「服务 → AtomDNS 智能 DNS」，路径 `/cgi-bin/luci/admin/services/atomdns`。

## 注意

- 默认 RealIP；没有 FakeIP 上游时不要切回 fakeip。
- WebUI/API 无认证，9099 仅限内网。
- 5353 常被 avahi 占用，因此默认使用 5335。

完整说明见仓库 [README](https://github.com/LianXia233/atomdns-openwrt#readme)。
