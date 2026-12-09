#!/usr/bin/env python3
"""
把 OCI layout tar 转成 legacy docker archive tar。

Docker Desktop 29（containerd image store）的 `docker save` 和
`docker buildx build --output type=docker` 都导出 OCI layout（blobs/sha256/...），
而群晖 Container Manager / 威联通 Container Station 底层的 docker load
（Docker 20.10）只认 legacy 格式（manifest.json + <layer>/layer.tar）。
本脚本做这个转换，产物可直接 `docker load -i` 或从 NAS 网页端导入。

用法：
    python3 deploy/oci-to-docker-archive.py <oci-layout.tar> <out.tar> [repo:tag] [os/arch]

例：
    python3 deploy/oci-to-docker-archive.py oci.tar out.tar home-nav:latest linux/arm64
"""

import gzip
import hashlib
import io
import json
import os
import shutil
import sys
import tarfile

WORK = "blobs"


def read_blob(root, digest):
    algo, hexd = digest.split(":", 1)
    with open(os.path.join(root, WORK, algo, hexd), "rb") as f:
        return f.read()


def add_bytes(tf, name, data):
    info = tarfile.TarInfo(name)
    info.size = len(data)
    info.mode = 0o644
    info.mtime = 0
    tf.addfile(info, io.BytesIO(data))


def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)

    src, dest = sys.argv[1], sys.argv[2]
    repo_tag = sys.argv[3] if len(sys.argv) > 3 else "home-nav:latest"
    want_os, want_arch = (
        sys.argv[4].split("/", 1) if len(sys.argv) > 4 else ("linux", "arm64")
    )

    # 先判断输入是哪种格式：
    #   legacy = manifest.json + <sha>.json + <sha>/layer.tar
    #   OCI    = index.json + oci-layout + blobs/sha256/...
    # buildx 在不同环境下导出的格式可能不同（本地 Docker Desktop 29 给 OCI，
    # CI 的 buildkit 某些版本直接给 legacy），两种都要能处理。
    with tarfile.open(src, "r") as tf:
        names = tf.getnames()
    has_blobs = any(n.startswith("blobs/") for n in names)
    if "manifest.json" in names and not has_blobs:
        shutil.copyfile(src, dest)
        print("输入已经是 legacy docker archive，直接复制：%s" % dest)
        return

    work = dest + ".work"
    if os.path.exists(work):
        shutil.rmtree(work)
    os.makedirs(work)

    with tarfile.open(src, "r") as tf:
        tf.extractall(work)

    index = json.load(open(os.path.join(work, "index.json")))
    target = None
    for m in index.get("manifests", []):
        ann = m.get("annotations", {})
        if ann.get("vnd.docker.reference.type") == "attestation-manifest":
            continue  # buildx 会附带构建证明清单，不是真正的镜像
        plat = m.get("platform", {})
        if plat.get("os") == want_os and plat.get("architecture") == want_arch:
            target = m
            break
    if target is None:
        raise SystemExit("在 index.json 里找不到 %s/%s 的镜像清单" % (want_os, want_arch))

    manifest = json.loads(read_blob(work, target["digest"]))
    cfg_digest = manifest["config"]["digest"]
    layers = manifest["layers"]

    cfg_hex = cfg_digest.split(":", 1)[1]
    cfg_data = read_blob(work, cfg_digest)
    cfg = json.loads(cfg_data)
    diff_ids = cfg.get("rootfs", {}).get("diff_ids", [])

    layer_names = []
    uncompressed = []
    for layer in layers:
        raw = read_blob(work, layer["digest"])
        if layer["mediaType"].endswith("+gzip"):
            raw = gzip.decompress(raw)
        uncompressed.append(raw)

    # 校验解压后的层摘要与 config 里的 diff_ids 一致，否则 docker load 会拒绝
    for i, raw in enumerate(uncompressed):
        if i < len(diff_ids):
            got = "sha256:" + hashlib.sha256(raw).hexdigest()
            if got != diff_ids[i]:
                raise SystemExit("层 %d 摘要不匹配：%s != %s" % (i, got, diff_ids[i]))

    with tarfile.open(dest, "w") as out:
        add_bytes(out, cfg_hex + ".json", cfg_data)
        for i, raw in enumerate(uncompressed):
            # 目录名沿用压缩层摘要，与 docker save 产出的 legacy 归档保持一致
            name = layers[i]["digest"].split(":", 1)[1] + "/layer.tar"
            layer_names.append(name)
            add_bytes(out, name, raw)

        repo, tag = repo_tag.rsplit(":", 1)
        add_bytes(
            out,
            "manifest.json",
            json.dumps(
                [{"Config": cfg_hex + ".json", "RepoTags": [repo_tag], "Layers": layer_names}]
            ).encode(),
        )
        add_bytes(
            out,
            "repositories",
            json.dumps({repo: {tag: target["digest"].split(":", 1)[1]}}).encode(),
        )

    shutil.rmtree(work)
    size = os.path.getsize(dest) / 1024 / 1024
    print("已生成 %s（%.1f MB，%d 层，标签 %s）" % (dest, size, len(layer_names), repo_tag))


if __name__ == "__main__":
    main()
