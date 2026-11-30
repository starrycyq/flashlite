#!/usr/bin/env python3
"""把 docs/JOURNEY.html 同步回 docs/JOURNEY.md（保留 AI生成 水印行）。

用法: py -3.10 tools/sync_md_from_html.py [html路径] [md路径]
约定: HTML 是底稿，改完必须跑本脚本回写 Markdown。
"""
import re
import sys
from pathlib import Path


def html_to_md(html: str) -> str:
    # 去掉样式与脚本块（它们不属于正文）
    html = re.sub(r"<style[^>]*>.*?</style>", "", html, flags=re.S | re.I)
    html = re.sub(r"<script[^>]*>.*?</script>", "", html, flags=re.S | re.I)
    # 标题
    html = re.sub(r"<h1[^>]*>(.*?)</h1>", lambda m: "\n# " + m.group(1).strip() + "\n", html, flags=re.S)
    html = re.sub(r"<h2[^>]*>(.*?)</h2>", lambda m: "\n## " + m.group(1).strip() + "\n", html, flags=re.S)
    html = re.sub(r"<h3[^>]*>(.*?)</h3>", lambda m: "\n### " + m.group(1).strip() + "\n", html, flags=re.S)
    # 段落与换行
    html = re.sub(r"<br\s*/?>", "\n", html)
    html = re.sub(r"</p>", "\n\n", html)
    html = re.sub(r"</tr>", "\n", html)
    html = re.sub(r"</t[dh]>", " | ", html)
    html = re.sub(r"</(ul|ol)>", "\n", html)
    html = re.sub(r"<li[^>]*>", "- ", html)
    # 强调
    html = re.sub(r"<b>(.*?)</b>", r"**\1**", html, flags=re.S)
    html = re.sub(r"<code>(.*?)</code>", r"`\1`", html, flags=re.S)
    # 样式块降级为普通引用
    html = re.sub(r'<div class="lesson">(.*?)</div>', lambda m: "\n> " + m.group(1).strip() + "\n", html, flags=re.S)
    html = re.sub(r'<p class="meta">(.*?)</p>', lambda m: "> " + m.group(1).strip() + "\n", html, flags=re.S)
    # 去掉剩余标签
    html = re.sub(r"<[^>]+>", "", html)
    # 规整空白
    html = re.sub(r"\n{3,}", "\n\n", html)
    return html.strip() + "\n"


def main() -> None:
    html_path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("docs/JOURNEY.html")
    md_path = Path(sys.argv[2]) if len(sys.argv) > 2 else html_path.with_suffix(".md")
    md = html_to_md(html_path.read_text(encoding="utf-8"))
    md_path.write_text(md, encoding="utf-8")
    print(f"synced: {html_path} -> {md_path} ({len(md)} chars)")


if __name__ == "__main__":
    main()
