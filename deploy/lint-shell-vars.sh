#!/usr/bin/env bash
# ============================================================
# 检查 shell 脚本里的「变量边界」问题
#
# 在中文环境写 shell 有个隐蔽的坑：
#   echo "共 $COUNT 个"        ← 正常
#   echo "（模式 $mode）"      ← $mode 后面紧跟全角括号
#
# bash 在 UTF-8 locale 下会把全角标点当成变量名的一部分，
# 于是去找一个叫 "mode）" 的变量，配合 set -u 直接报：
#   bash: mode?: unbound variable
#
# 修法：把变量写成花括号形式，用花括号明确界定边界。
#
# 本脚本扫描仓库里所有 .sh，有问题就退出码 1。
# 打包脚本会先跑它，避免带着这种错误去发布。
# ============================================================
set -uo pipefail
cd "$(dirname "$0")/.."

python3 - <<'PYEOF'
import glob, re, sys


def code_only(line):
    """去掉注释和单引号区域，只保留会发生变量展开的部分。"""
    out = []
    quote = None
    i = 0
    n = len(line)
    while i < n:
        c = line[i]
        if c == '\\' and i + 1 < n:
            out.append('  ')
            i += 2
            continue
        if quote is None:
            if c == '#':
                break                      # 注释开始
            if c in ("'", '"'):
                quote = c
                out.append(' ')
            else:
                out.append(c)
        else:
            if c == quote:
                quote = None
                out.append(' ')
            else:
                # 双引号内变量会展开，单引号内不会
                out.append(c if quote == '"' else ' ')
        i += 1
    return ''.join(out)


files = sorted(glob.glob('deploy/*.sh')) + sorted(glob.glob('*.sh'))
problems = 0

for path in files:
    try:
        lines = open(path, encoding='utf-8').read().split('\n')
    except OSError:
        continue
    for i, line in enumerate(lines, 1):
        stripped = line.lstrip()
        if stripped.startswith('#'):
            continue
        code = code_only(line)
        for m in re.finditer(r'\$([A-Za-z_][A-Za-z0-9_]*)', code):
            end = m.end()
            if end < len(code) and ord(code[end]) > 127:
                print(f'{path}:{i}: ${m.group(1)} 后面紧跟 {code[end]!r}，'
                      f'bash 会把它当变量名的一部分')
                print(f'    {stripped[:70]}')
                print('    改成花括号形式即可')
                problems += 1

if problems:
    print(f'\n发现 {problems} 处变量边界问题')
    sys.exit(1)

print('变量边界检查通过')
PYEOF
