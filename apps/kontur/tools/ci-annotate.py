#!/usr/bin/env python3
"""Печатает хвост лога ошибками GitHub Actions, чтобы видеть текст без скачивания артефактов."""
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "/tmp/log"
lines = [line for line in open(path, encoding="utf-8", errors="replace").read().splitlines() if line.strip()]
tail = lines[-40:]
for i in range(0, len(tail), 6):
    print("::error::" + " | ".join(tail[i:i + 6])[:6000].replace("%", "%25").replace("\r", ""))
