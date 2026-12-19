#!/usr/bin/env python3
"""Apply this repository's defaults to an extracted AtomDNS config.

Idempotent. Used by build-bundle.sh so CI and local builds ship the same defaults:

1. move the main listener from :53 to :5335 (53 stays with dnsmasq);
2. set the dns_mode feature flag default to realip;
3. domestic upstream group gets Tencent DoH + DoT (119.29.29.29) and concurrent=4;
4. extra direct-DoH domains from config-extra/whitelist.txt are appended to
   rule/whitelist.txt;
5. stamp ui-manifest.json with UI_VERSION (the release version) when provided.

Paths are discovered by walking the extracted config instead of hardcoding a
single layout, so an upstream config rearrangement does not silently skip a
patch. Every mandatory patch asserts that it actually matched.
"""
from __future__ import annotations

import json
import os
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent
EXTRA_WHITELIST = HERE.parent / "config-extra" / "whitelist.txt"

DOMESTIC_CONCURRENT = 4
LISTEN_PORT = 5335
DNS_MODE = "realip"

TENCENT = [
    ("腾讯DOH", "https://doh.pub/dns-query", "119.29.29.29"),
    ("腾讯DOT", "tls://dot.pub", "119.29.29.29"),
]

LISTEN_RE = re.compile(r'(?m)^([ \t]*listen:[ \t]*)(["\']?)([^\s"\']+)\2[ \t]*(?:#.*)?$')
DNS_MODE_RE = re.compile(
    r"(?ms)^([ \t]*-[ \t]*tag:[ \t]*dns_mode\b[^\n]*\n)(.*?)(?=^[ \t]*-[ \t]*tag:|\Z)"
)


def yaml_files(config: pathlib.Path) -> list[pathlib.Path]:
    return sorted(p for p in config.rglob("*.yaml") if p.is_file())


def patch_listen_port(config: pathlib.Path) -> list[str]:
    """Replace every `listen: "...:53"` with the local DNS proxy port."""
    notes: list[str] = []
    changed = 0
    already = 0
    for path in yaml_files(config):
        text = path.read_text(encoding="utf-8")
        parts: list[str] = []
        cursor = 0
        found_here = 0
        for match in LISTEN_RE.finditer(text):
            parts.append(text[cursor:match.start()])
            addr = match.group(3)
            if re.search(r":53$", addr):
                parts.append(
                    f"{match.group(1)}{match.group(2)}"
                    f"{addr[:-len(':53')]}:{LISTEN_PORT}{match.group(2)}"
                )
                found_here += 1
            else:
                parts.append(match.group(0))
                if addr.endswith(f":{LISTEN_PORT}"):
                    already += 1
            cursor = match.end()
        parts.append(text[cursor:])
        if found_here:
            path.write_text("".join(parts), encoding="utf-8")
            changed += found_here
            notes.append(f"listen 端口 :53 → :{LISTEN_PORT} ×{found_here}")
    if not changed and not already:
        raise SystemExit("找不到 listen: ...:53 或 ...:5335，上游配置结构变了？")
    return notes


def patch_dns_mode(config: pathlib.Path) -> list[str]:
    """Set the `dns_mode` feature-flag default to realip."""
    notes: list[str] = []
    verified = 0
    for path in yaml_files(config):
        text = path.read_text(encoding="utf-8")
        match = DNS_MODE_RE.search(text)
        if match is None:
            continue
        block = match.group(2)
        default_re = re.compile(r"(?m)^([ \t]*default:[ \t]*)([A-Za-z0-9_]+)(.*)$")
        found = default_re.search(block)
        if found is None:
            raise SystemExit(f"{path}: dns_mode 块里没有 default 字段")
        verified += 1
        if found.group(2) == DNS_MODE:
            notes.append("dns_mode 默认已为 realip")
            continue
        replacement = f"{found.group(1)}{DNS_MODE}{found.group(3)}"
        new_block = block[:found.start()] + replacement + block[found.end():]
        path.write_text(
            text[:match.start()] + match.group(1) + new_block + text[match.end():],
            encoding="utf-8",
        )
        notes.append(f"dns_mode 默认值 → {DNS_MODE}")
    if not verified:
        raise SystemExit("找不到 dns_mode feature_flag，上游配置结构变了？")
    return notes


def tag_line_re(tag: str) -> re.Pattern[str]:
    return re.compile(
        rf"(?m)^([ \t]*)-[ \t]*tag:[ \t]*{re.escape(tag)}[ \t]*(?:#.*)?$"
    )


def indent_of(line: str) -> str:
    return line[: len(line) - len(line.lstrip(" \t"))]


def find_block_end(lines: list[str], start: int, indent: str) -> int:
    """Return the index right after the list item starting at `lines[start]`.

    A list item ends at the first non-blank, non-comment line indented no deeper
    than the item itself (the next sibling tag). Comments at the item's indent
    are treated as trailing notes for the previous item, so the insertion point
    stays before them.
    """
    j = start + 1
    while j < len(lines):
        raw = lines[j].rstrip("\r\n")
        if raw.strip() == "":
            j += 1
            continue
        if raw.lstrip().startswith("#"):
            break
        if len(indent_of(raw)) <= len(indent):
            break
        j += 1
    return j


def patch_domestic(config: pathlib.Path) -> list[str]:
    path = config / "sub_config" / "forward_local.yaml"
    text = path.read_text(encoding="utf-8")
    lines = text.splitlines(keepends=True)
    notes: list[str] = []

    # 每条腾讯上游单独判重：旧实现只看「腾讯DOH 在不在」，若只有 DOH 缺 DOT
    # 会整组跳过；反之若 DOH 缺失但 DOT 在，也会重复插入。
    missing = [
        (tag, addr, dial)
        for tag, addr, dial in TENCENT
        if not tag_line_re(tag).search(text)
    ]
    if missing:
        anchor = None
        for idx, line in enumerate(lines):
            if re.match(r"^[ \t]*-[ \t]*tag:[ \t]*阿里DOH[ \t]*(?:#.*)?$", line.rstrip("\r\n")):
                anchor = idx
                break
        if anchor is None:
            raise SystemExit(f"{path}: 找不到 阿里DOH 上游块，无法注入腾讯 DoH/DoT")
        indent = indent_of(lines[anchor].rstrip("\r\n"))
        insert_at = find_block_end(lines, anchor, indent)
        entries = [
            f"{indent}- tag: {tag}\n{indent}  addr: \"{addr}\"\n{indent}  dial_addr: \"{dial}\"\n"
            for tag, addr, dial in missing
        ]
        if insert_at > 0 and not lines[insert_at - 1].endswith("\n"):
            lines[insert_at - 1] += "\n"
        lines[insert_at:insert_at] = entries
        text = "".join(lines)
        notes.append("国内组 " + " ".join(f"+{tag}" for tag, _, _ in missing))

    start_m = tag_line_re("domestic").search(text)
    if start_m is None:
        raise SystemExit(f"{path}: 找不到 domestic 组")
    start = start_m.start()
    end = len(text)
    for nxt in re.finditer(r"(?m)^([ \t]*)-[ \t]*tag:", text[start_m.end():]):
        if len(nxt.group(1)) <= len(indent_of(start_m.group(1))):
            end = start_m.end() + nxt.start()
            break
    head, body = text[:start], text[start:end]

    # 用正则替换，不要按定长切片拼字符串：上游若写成 `concurrent: 12`，
    # 定长切片会留下尾数变成 `concurrent: 42`（并发数被悄悄改掉，且不报错）。
    pattern = re.compile(r"(?m)^([ \t]*concurrent:[ \t]*)([0-9]+)([ \t]*(?:#.*)?)$")
    match = pattern.search(body)
    if match is None:
        raise SystemExit(f"{path}: domestic 组没有找到 concurrent 数字行")
    if int(match.group(2)) != DOMESTIC_CONCURRENT:
        body = pattern.sub(
            lambda m: f"{m.group(1)}{DOMESTIC_CONCURRENT}{m.group(3)}", body, count=1
        )
        notes.append(f"国内组 concurrent={DOMESTIC_CONCURRENT}")
    path.write_text(head + body + text[end:], encoding="utf-8")
    return notes


def patch_whitelist(config: pathlib.Path) -> list[str]:
    target = config / "rule" / "whitelist.txt"
    text = target.read_text(encoding="utf-8") if target.exists() else ""
    seen = {line.strip() for line in text.splitlines() if line.strip()}
    added: list[str] = []
    for line in EXTRA_WHITELIST.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and line not in seen:
            seen.add(line)
            added.append(line)
    if added:
        if text and not text.endswith("\n"):
            text += "\n"
        target.write_text(text + "\n".join(added) + "\n", encoding="utf-8")
    return added


def patch_ui_version(config: pathlib.Path, version: str) -> list[str]:
    """Stamp every discovered ui-manifest.json with the packaging version."""
    if not version:
        return []
    version = version if version.startswith("v") else f"v{version}"
    notes: list[str] = []
    matched = 0
    for path in sorted(config.rglob("ui-manifest.json")):
        if not path.is_file():
            continue
        matched += 1
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (ValueError, OSError) as exc:
            print(f"WARN {path}: 无法解析 ui-manifest.json: {exc}", file=sys.stderr)
            continue
        if "ui_version" not in data:
            print(f"WARN {path}: 缺少 ui_version 字段，未写入版本戳", file=sys.stderr)
            continue
        data["ui_version"] = version
        path.write_text(
            json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
        )
        notes.append(f"{path.relative_to(config)} ui_version={version}")
    if matched == 0:
        print(f"WARN {config}: 没有找到 ui-manifest.json，WebUI 版本戳未更新", file=sys.stderr)
    return notes


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: patch-config.py <config-dir>", file=sys.stderr)
        return 2
    config = pathlib.Path(sys.argv[1])
    if not (config / "sub_config" / "forward_local.yaml").is_file():
        print(f"not an AtomDNS config dir: {config}", file=sys.stderr)
        return 2

    notes = patch_listen_port(config)
    notes += patch_dns_mode(config)
    notes += patch_domestic(config)
    added = patch_whitelist(config)
    ui_notes = patch_ui_version(config, os.environ.get("UI_VERSION", ""))

    for note in notes + ui_notes:
        print(f"defaults: {note}")
    if added:
        print(f"defaults: whitelist +{len(added)} 条（{', '.join(added)}）")
    if not notes and not added and not ui_notes:
        print("defaults: 已是目标状态")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
