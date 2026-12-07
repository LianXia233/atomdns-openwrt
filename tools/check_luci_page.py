"""Headless check of the AtomDNS LuCI page, including the advanced panel.

注意：这里的“高级面板”检查会在真机上取消接管 / 立即接管 / 重启 AtomDNS。
因此默认只读（读状态、读表格），必须显式 SMOKE_CONFIRM=1 才执行这些写操作。
"""
import os
import sys

from playwright.sync_api import sync_playwright

HOST = os.environ.get("ROUTER_HOST")
PASS = os.environ.get("ROUTER_PASS")
# 页面里的「WebUI 版本」是打包版本（build-bundle.sh 注入 ui-manifest），
# 随发布 tag 变化；可用 RELEASE_VERSION 覆盖该断言。
RELEASE_VERSION = os.environ.get("RELEASE_VERSION", "v1.0.0")
if not HOST or not PASS:
    sys.exit("set ROUTER_HOST and ROUTER_PASS first")
BASE = "http://" + HOST + "/cgi-bin/luci"
VIEW = BASE + "/admin/services/atomdns"

errors = []


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page()
        page.on("console", lambda m: errors.append("console: " + m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))

        page.goto(BASE + "/", wait_until="domcontentloaded")
        if page.locator("#luci_password").count():
            page.fill("#luci_username", "root")
            page.fill("#luci_password", PASS)
            page.click("button[type=submit]")
            page.wait_for_load_state("networkidle")

        page.goto(VIEW, wait_until="domcontentloaded")
        page.wait_for_selector("text=高级设置", timeout=25000)

        body = page.inner_text("body")
        for key in ["AtomDNS", "运行中", "打开 WebUI", "5335", "9099", RELEASE_VERSION,
                    "DNS 接管", "已接管", "高级设置", "运行模式", "RealIP",
                    "SOCKS5 代理", "保存并重启"]:
            print(("OK   " if key in body else "MISS ") + key)

        print("STATUS_TABLE:")
        print(page.inner_text("table").replace("\n", " | "))

        print("ADVANCED_INPUTS:", {
            "port": page.input_value("#atomdns-adv-port"),
            "mode": page.input_value("#atomdns-adv-mode"),
            "socks": page.input_value("#atomdns-adv-socks"),
        })

        if not os.environ.get("SMOKE_CONFIRM"):
            print("只读模式结束：未执行接管/取消接管/保存重启（要跑请设 SMOKE_CONFIRM=1）")
            print("JS_ERRORS:", errors if errors else "none")
            browser.close()
            return

        print("--- 取消接管 ---")
        page.click("button:has-text('取消接管')")
        page.wait_for_selector("text=未接管", timeout=20000)
        print("RESTORE_UI_OK")

        print("--- 立即接管 ---")
        page.click("button:has-text('立即接管')")
        page.wait_for_selector("text=已接管", timeout=20000)
        print("APPLY_UI_OK")

        print("--- 保存并重启（值不变） ---")
        page.click("button:has-text('保存并重启')")
        page.wait_for_selector("text=已保存并重启 AtomDNS", timeout=30000)
        print("SAVE_UI_OK")
        page.wait_for_timeout(4000)
        print("STILL_RUNNING:", "运行中" in page.inner_text("body"))

        with page.expect_popup(timeout=8000) as popup:
            page.click("text=打开 WebUI")
        print("WEBUI_POPUP_URL:", popup.value.url)
        popup.value.close()

        print("JS_ERRORS:", errors if errors else "none")
        browser.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("FAILED:", repr(exc))
        print("JS_ERRORS:", errors if errors else "none")
        sys.exit(1)
