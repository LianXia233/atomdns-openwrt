# AtomDNS for OpenWrt <version>

> 若当前 tag 未提供专属说明文件（`docs/release-<tag>.md`），CI 将使用本模板生成 Release 说明。

## 包内容

单 apk 安装包（包含 `atomdns` 静态二进制、默认配置与 SRS 规则、procd 服务、DNS 接管/恢复脚本、LuCI 管理页面与 GPL-3.0 许可证）。

- 覆盖架构：`x86_64`、`aarch64_cortex-a53`、`aarch64_generic`（每架构 1 个通用 apk）
- 兼容发行线：`openwrt-25.12`、`openwrt-snapshot`、`immortalwrt-25.12`；包内是静态 musl 二进制，用统一的 OpenWrt 25.12 SDK 打包，同一架构跨发行线通用，无需按发行线分别下载

## 安装与升级

```sh
apk add --allow-untrusted /tmp/atomdns-<version>-r<release>-<arch>.apk
```

安装后即可在路由器后台 **服务 → AtomDNS 智能 DNS** 打开 LuCI 控制台，或访问 `http://<路由器IP>:9099/` 打开 AtomDNS WebUI。

> 若从仓库源包离线打包，请下载对应架构的 `atomdns-openwrt-<version>-<arch>.tar.gz`，并使用 `SOURCE_SHA256SUMS` 校验完整性。
