# AtomDNS for OpenWrt (apk / apk-tools 3, OpenWrt main & ImmortalWrt SNAPSHOT)
#
# 本包不编译 Rust：CI 用官方 rustup 工具链（aarch64-unknown-linux-musl +
# cargo-zigbuild）编出静态二进制，OpenWrt SDK 只负责把「二进制 + 默认配置 +
# procd 脚本 + LuCI 页面」打成一个 apk。
#
# 源包（atomdns-openwrt-<version>-<arch>.tar.gz）有两种获取方式：
#   1) 克隆本仓库后本地生成（推荐，见 README「本地构建」）：
#        VERSION=1.0.0 ./build-bundle.sh atomdns-linux-arm64.tar.gz config_rust.zip dist
#   2) 从本仓库 Release 下载已经构建好的同名源包（每个架构一个，附 SHA256SUMS）。
#
# 用法（详见 README.md）：
#   cp dist/atomdns-openwrt-1.0.0-aarch64.tar.gz <sdk>/dl/
#   cp Makefile <sdk>/package/atomdns/Makefile
#   cd <sdk> && make package/atomdns/compile V=s
#   （PKG_HASH 默认 skip 跳过校验；发布构建请用命令行 PKG_HASH=<真实 sha256> 覆盖）

include $(TOPDIR)/rules.mk

PKG_NAME:=atomdns
PKG_VERSION:=1.0.0
PKG_RELEASE:=3

PKG_LICENSE:=GPL-3.0-only
PKG_MAINTAINER:=jasonxtt <https://github.com/jasonxtt/atomdns>

# 目标包架构后缀，也是 apk 的 arch（x86_64 / aarch64_cortex-a53 / aarch64_generic /
# aarch64_cortex-a72 / aarch64_cortex-a76）。CI 用
#   make ATOMDNS_ARCH=<arch> PKG_HASH=<该源包的 sha256> package/atomdns/compile
# 覆盖；本地默认 aarch64。
ATOMDNS_ARCH?=aarch64

# 预编译包：由 build-bundle.sh 生成并随 Release 发布（每个架构一个）。
# PKG_HASH 默认 skip：本地把源包拷进 dl/ 后无需改 Makefile 即可编译；
# CI 与需要校验的场景请用命令行 PKG_HASH=<该源包 sha256> 覆盖真实值。
PKG_SOURCE:=atomdns-openwrt-$(PKG_VERSION)-$(ATOMDNS_ARCH).tar.gz
PKG_SOURCE_URL:=https://github.com/LianXia233/atomdns-openwrt/releases/download/v$(PKG_VERSION)
PKG_HASH:=skip
PKG_BUILD_DIR:=$(BUILD_DIR)/atomdns-openwrt-$(PKG_VERSION)-$(ATOMDNS_ARCH)

include $(INCLUDE_DIR)/package.mk

define Package/atomdns
  SECTION:=net
  CATEGORY:=Network
  SUBMENU:=DNS
  TITLE:=MosDNS-compatible DNS splitter and cache (Rust, static)
  URL:=https://github.com/jasonxtt/atomdns
  # DoH / DoT 上游与在线规则下载要走系统根证书（rustls-native-certs）。
  DEPENDS:=+ca-bundle
endef

define Package/atomdns/description
 AtomDNS is a pure-Rust reimplementation of MosDNS with a WebUI, dedicated
 routing groups, route learning, online rule subscriptions and query audit.
 This package ships the upstream static musl binary, a ready-to-run
 configuration rooted at /etc/atomdns and the LuCI overview page
 (Services -> AtomDNS, JavaScript view). Starting the service takes over DNS
 for the LAN (LAN :53 -> dnsmasq -> AtomDNS); stopping it restores the
 original dnsmasq settings and removes the takeover rules.
endef

define Build/Compile
endef

define Package/atomdns/install
	$(INSTALL_DIR) $(1)/usr/bin
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/atomdns $(1)/usr/bin/atomdns
	$(INSTALL_DIR) $(1)/etc/init.d
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/files/etc/init.d/atomdns $(1)/etc/init.d/
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/files/etc/init.d/atomdns-recover $(1)/etc/init.d/
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/files/usr/bin/atomdns-dnsctl $(1)/usr/bin/
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/files/usr/bin/atomdns-configctl $(1)/usr/bin/
	# apk 升级时保留用户对 /etc/atomdns 的修改（新默认值落成 *.apk-new）
	$(INSTALL_DIR) $(1)/etc/apk/protected_paths.d
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/files/etc/apk/protected_paths.d/atomdns.list \
		$(1)/etc/apk/protected_paths.d/
	$(INSTALL_DIR) $(1)/etc/atomdns
	$(CP) $(PKG_BUILD_DIR)/config/. $(1)/etc/atomdns/
	$(INSTALL_DIR) $(1)/etc/atomdns/cache $(1)/etc/atomdns/gen
	# LuCI 前端与主程序同一个包（方案 B：不拆 luci-app-atomdns）。
	# files/ 已按设备路径镜像，这里整目录拷，不再逐文件写路径。
	$(INSTALL_DIR) $(1)/www/luci-static/resources/view/atomdns
	$(CP) $(PKG_BUILD_DIR)/files/www/. $(1)/www/
	$(INSTALL_DIR) $(1)/usr/share/luci/menu.d
	$(CP) $(PKG_BUILD_DIR)/files/usr/share/luci/. $(1)/usr/share/luci/
	$(INSTALL_DIR) $(1)/usr/share/rpcd/acl.d
	$(CP) $(PKG_BUILD_DIR)/files/usr/share/rpcd/. $(1)/usr/share/rpcd/
endef

define Package/atomdns/conffiles
/etc/atomdns/config_custom.yaml
/etc/atomdns/sub_config/settings.yaml
/etc/atomdns/sub_config/flags.yaml
endef

define Package/atomdns/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
/etc/init.d/atomdns-recover enable
/etc/init.d/atomdns enable
/etc/init.d/atomdns restart
# 新装的 menu.d / acl.d 需要清缓存并让 rpcd 重新加载 ACL
rm -rf /tmp/luci-modulecache /tmp/luci-indexcache*
/etc/init.d/rpcd restart 2>/dev/null
echo "atomdns: 已启动并接管 DNS（LAN -> dnsmasq -> AtomDNS），WebUI http://<router>:9099/"
echo "atomdns: LuCI 页面在「服务 → AtomDNS」，高级设置里可改端口/模式/SOCKS 或取消接管"
echo "atomdns: 停止服务会自动恢复原 dnsmasq 配置"
exit 0
endef

define Package/atomdns/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
/usr/bin/atomdns-dnsctl restore >/dev/null 2>&1
/etc/init.d/atomdns stop
/etc/init.d/atomdns disable
/etc/init.d/atomdns-recover disable
exit 0
endef

$(eval $(call BuildPackage,atomdns))
