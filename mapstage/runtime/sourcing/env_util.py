# -*- coding: utf-8 -*-
"""读取 MapStage 仓库根目录的 .env.local / .env（KEY=VALUE，一行一个）。

环境变量里已有的值优先，不会被配置文件覆盖。

  from env_util import load_env
  load_env()
"""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


def parse_env(path):
    values = {}
    if not path.exists():
        return values
    for raw in path.read_text(encoding='utf-8-sig').splitlines():
        line = raw.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        if line.startswith('export '):
            line = line[7:].strip()
        key, value = line.split('=', 1)
        key, value = key.strip(), value.strip()
        if not key:
            continue
        if len(value) >= 2 and value[0] == value[-1] and value[0] in '"\'':
            value = value[1:-1]
        else:
            value = value.split(' #', 1)[0].rstrip()
        values[key] = value
    return values


def load_env(path=None):
    """把仓库根目录 .env.local / .env 里的变量放进 os.environ（已存在的同名环境变量优先）。"""
    if path:
        paths = [Path(path)]
    else:
        paths = [ROOT / '.env.local', ROOT / '.env']
    merged = {}
    for p in paths:
        for key, value in parse_env(p).items():
            merged.setdefault(key, value)
    for key, value in merged.items():
        os.environ.setdefault(key, value)
    return merged


def external_env():
    """第三方上传命令和生图 CLI 不需要项目的服务密钥。"""
    return {k: v for k, v in os.environ.items()
            if not k.upper().endswith('_API_KEY') and k.upper() != 'AUTODL_UPLOAD_AUTHORIZATION'}
