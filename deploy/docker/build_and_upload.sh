#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

if [[ "${1:-}" == --help || "${1:-}" == -h ]]; then
    cat <<'HELP'
用法: bash deploy/docker/build_and_upload.sh [镜像标签] [额外 docker build 参数...]

默认镜像标签: dingguagua:<pyproject.toml 版本>-amd64
默认本地目录: 项目下的 dist/docker-images
默认上传目录: root@192.168.3.85:/home/project/dingguagua/images

可用环境变量覆盖: OUTPUT_DIR、REMOTE_HOST、REMOTE_DIR
使用默认标签并传额外构建参数时，镜像标签可传空字符串。
服务器导入命令: docker load -i <镜像归档路径>
HELP
    exit 0
fi

image_tag="${1:-}"
if (( $# )); then shift; fi

if [[ -z "$image_tag" ]]; then
    version="$(awk '
        /^\[project\]/ { project = 1; next }
        /^\[/ { project = 0 }
        project && $1 == "version" { gsub(/"/, "", $3); print $3; exit }
    ' "$REPO_ROOT/pyproject.toml")"
    if [[ -z "$version" ]]; then
        echo "无法从 pyproject.toml 读取项目版本，请显式指定镜像标签。" >&2
        exit 1
    fi
    image_tag="dingguagua:$version-amd64"
fi

output_dir="${OUTPUT_DIR:-$REPO_ROOT/dist/docker-images}"
remote_host="${REMOTE_HOST:-root@192.168.3.85}"
remote_dir="${REMOTE_DIR:-/home/project/dingguagua/images}"
if [[ "$remote_host" == -* || ! "$remote_host" =~ ^[a-zA-Z0-9._@-]+$ ||
      ! "$remote_dir" =~ ^/[a-zA-Z0-9._/-]+$ ]]; then
    echo "请为 REMOTE_HOST 指定 SSH 主机名或 user@host，并为 REMOTE_DIR 指定不含空格的绝对路径。" >&2
    exit 1
fi

archive_name="${image_tag//\//_}"
archive_name="${archive_name//:/-}.tar.gz"
if [[ ! "$archive_name" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]]; then
    echo "镜像标签无法用作归档文件名: $image_tag" >&2
    exit 1
fi

mkdir -p -- "$output_dir"
archive="$output_dir/$archive_name"
bash "$SCRIPT_DIR/docker_build.sh" "$image_tag" "$@" --platform linux/amd64
platform="$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image_tag")"
if [[ "$platform" != linux/amd64 ]]; then
    echo "镜像架构为 $platform，服务器需要 linux/amd64。" >&2
    exit 1
fi

# 导出到临时文件，完整写入后再替换本地同名归档。
temp_archive="$(mktemp "$output_dir/.$archive_name.XXXXXX")"
trap 'rm -- "$temp_archive"' EXIT
docker image save "$image_tag" | gzip -1 > "$temp_archive"
if command -v sha256sum >/dev/null 2>&1; then
    checksum="$(sha256sum < "$temp_archive")"
else
    checksum="$(shasum -a 256 < "$temp_archive")"
fi
checksum="${checksum%% *}"
mv -f -- "$temp_archive" "$archive"
trap - EXIT
printf '镜像归档已保存: %s\n' "$archive"

# 用一次 SSH 连接传输和校验。失败时保留本地归档和原有远程文件。
ssh -T "$remote_host" "
    set -eu
    umask 077
    mkdir -p -- '$remote_dir'
    temp_archive=\$(mktemp '$remote_dir/.$archive_name.XXXXXX')
    trap 'rm -- \"\$temp_archive\"' EXIT
    cat > \"\$temp_archive\"
    actual=\$(sha256sum < \"\$temp_archive\")
    if [ \"\${actual%% *}\" != '$checksum' ]; then
        echo '上传文件的 SHA-256 校验失败。' >&2
        exit 1
    fi
    mv -f -- \"\$temp_archive\" '$remote_dir/$archive_name'
    trap - EXIT
" < "$archive"

printf '上传并校验成功: %s:%s/%s\n' "$remote_host" "$remote_dir" "$archive_name"
