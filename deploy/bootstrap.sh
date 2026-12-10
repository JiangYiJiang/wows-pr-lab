#!/usr/bin/env bash
# 一键部署脚本：把 wows-pr-lab 装到一台干净的 Ubuntu 22.04/24.04 上
#
#   sudo WG_APP_ID=xxxx ./bootstrap.sh                      # 只要站点（IP:5173）
#   sudo WG_APP_ID=xxxx ./bootstrap.sh --napcat --site-url https://pr.example.com
#                                                          # 只跑机器人，链接指向已有站点
#   sudo WG_APP_ID=xxxx ./bootstrap.sh --domain pr.example.com   # + Caddy 自动 HTTPS
#   sudo WG_APP_ID=xxxx ./bootstrap.sh --domain pr.example.com --napcat
#
# 重复执行是安全的：会 git pull、重装依赖、重启服务。

set -euo pipefail

DOMAIN=""
SITE_URL=""
WITH_NAPCAT=0
REPO_URL="https://github.com/JiangYiJiang/wows-pr-lab.git"
APP_DIR="/opt/wows-pr"
APP_USER="wows"
ENV_FILE="/etc/wows-pr.env"
PORT="5173"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --site-url) SITE_URL="${2:-}"; shift 2 ;;
    --napcat) WITH_NAPCAT=1; shift ;;
    --repo) REPO_URL="${2:-}"; shift 2 ;;
    --dir) APP_DIR="${2:-}"; shift 2 ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "未知参数：$1"; exit 1 ;;
  esac
done

log() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31m[失败] %s\033[0m\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "请用 root 运行（sudo -i 之后执行）"
[[ -n "${WG_APP_ID:-}" ]] || die "缺少 WG_APP_ID，例如：sudo WG_APP_ID=7221c704af3d377d97645d090650d4bb ./bootstrap.sh"

export DEBIAN_FRONTEND=noninteractive

log "1/8 安装基础依赖（含中文字体，卡片渲染必需）"
apt-get update -qq
apt-get install -y -qq ca-certificates curl git fontconfig fonts-noto-cjk unzip >/dev/null
fc-list :lang=zh | head -n 1 || echo "警告：没找到中文字体，卡片可能显示方块"

log "2/8 安装 Node.js 22"
if ! command -v node >/dev/null || [[ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
node -v

log "3/8 拉取代码到 $APP_DIR"
id -u "$APP_USER" >/dev/null 2>&1 || useradd -r -m -d "/home/$APP_USER" -s /usr/sbin/nologin "$APP_USER"
if [[ -d "$APP_DIR/.git" ]]; then
  # 仓库属主是 $APP_USER，root 直接跑 git 会报 dubious ownership
  git config --global --add safe.directory "$APP_DIR" 2>/dev/null || true
  sudo -u "$APP_USER" git -C "$APP_DIR" pull --ff-only || \
    git -C "$APP_DIR" pull --ff-only
else
  mkdir -p "$APP_DIR"
  git clone --depth 1 "$REPO_URL" "$APP_DIR"
  git config --global --add safe.directory "$APP_DIR" 2>/dev/null || true
fi
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

log "4/8 安装依赖（sharp 是预编译包，一般几十秒）"
sudo -u "$APP_USER" bash -lc "cd '$APP_DIR' && npm ci --omit=dev --no-audit --no-fund"

log "5/8 写配置 $ENV_FILE"
if [[ -f "$ENV_FILE" ]]; then
  echo "已存在，保留原值（如需改 WG_APP_ID 请手动编辑）"
else
  TOKEN="$(openssl rand -hex 24)"
  cat >"$ENV_FILE" <<EOF
WG_APP_ID=$WG_APP_ID
HOST=0.0.0.0
PORT=$PORT
ONEBOT_TOKEN=$TOKEN
ONEBOT_API_BASE=http://127.0.0.1:3000
EOF
  [[ -n "$DOMAIN" ]] && echo "ONEBOT_SITE_ORIGIN=https://$DOMAIN" >>"$ENV_FILE"
  [[ -z "$DOMAIN" && -n "$SITE_URL" ]] && echo "ONEBOT_SITE_ORIGIN=$SITE_URL" >>"$ENV_FILE"
  chmod 600 "$ENV_FILE"
  chown root:"$APP_USER" "$ENV_FILE"
  echo "已生成 ONEBOT_TOKEN=$TOKEN（NapCat 里要用同一个）"
fi

log "6/8 防火墙：只放行 22/80/443，5173 仅对内网开放"
if command -v ufw >/dev/null; then
  ufw allow 22/tcp >/dev/null 2>&1 || true
  if [[ -n "$DOMAIN" ]]; then
    ufw allow 80/tcp >/dev/null 2>&1 || true
    ufw allow 443/tcp >/dev/null 2>&1 || true
  fi
  ufw allow from 172.16.0.0/12 to any port "$PORT" proto tcp >/dev/null 2>&1 || true
  ufw deny "$PORT" >/dev/null 2>&1 || true
  yes | ufw enable >/dev/null 2>&1 || true
  ufw status | sed -n '1,12p'
else
  echo "没装 ufw，跳过（请自行确认 $PORT 没有暴露公网）"
fi

log "7/8 安装 systemd 服务"
cp "$APP_DIR/deploy/wows-pr.service" /etc/systemd/system/wows-pr.service
systemctl daemon-reload
systemctl enable --now wows-pr >/dev/null
sleep 2
systemctl is-active --quiet wows-pr || { journalctl -u wows-pr -n 40 --no-pager; die "服务没起来"; }

log "自检"
curl -fsS "http://127.0.0.1:$PORT/api/meta" | head -c 100; echo
curl -fsS -o /tmp/card.png "http://127.0.0.1:$PORT/card/player?q=JiangYi_HuaiXi" || echo "（卡片接口暂时失败，可能是 WG API 抖动，稍后重试）"
[[ -s /tmp/card.png ]] && file /tmp/card.png

if [[ -n "$DOMAIN" ]]; then
  log "8/8 配置 Caddy（自动申请 HTTPS 证书）"
  if ! command -v caddy >/dev/null; then
    apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https >/dev/null
    curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key \
      | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt \
      > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq && apt-get install -y -qq caddy >/dev/null
  fi
  cat >/etc/caddy/Caddyfile <<EOF
$DOMAIN {
	encode zstd gzip
	reverse_proxy 127.0.0.1:$PORT {
		header_up X-Real-IP {remote_host}
		transport http {
			read_timeout 90s
			write_timeout 90s
		}
	}
}
EOF
  systemctl reload caddy 2>/dev/null || systemctl restart caddy
  echo "证书申请中，10 秒后试：https://$DOMAIN"
else
  log "8/8 跳过 Caddy（没给 --domain）"
fi

if [[ "$WITH_NAPCAT" -eq 1 ]]; then
  log "附加：安装 Docker 并启动 NapCat"
  if ! command -v docker >/dev/null; then
    # 国内直连 get.docker.com 常被 reset，优先走发行版仓库（腾讯/阿里镜像秒下）
    if ! apt-get install -y -qq docker.io docker-compose-v2 >/dev/null 2>&1; then
      apt-get install -y -qq docker.io docker-compose >/dev/null 2>&1 || true
    fi
    if ! command -v docker >/dev/null; then
      curl -fsSL --connect-timeout 20 https://get.docker.com | sh >/dev/null \
        || curl -fsSL --connect-timeout 20 https://get.docker.com | sh -s -- --mirror Aliyun >/dev/null \
        || die "Docker 装不上：手动执行 apt install -y docker.io docker-compose-v2 后重跑本脚本"
    fi
  fi
  systemctl enable --now docker >/dev/null 2>&1 || true

  # 镜像加速：只在没配过时写，避免覆盖用户自己的设置
  if [[ ! -f /etc/docker/daemon.json ]]; then
    mkdir -p /etc/docker
    cat >/etc/docker/daemon.json <<'JSON'
{
  "registry-mirrors": [
    "https://docker.m.daocloud.io",
    "https://docker.1ms.run",
    "https://dockerproxy.net"
  ]
}
JSON
    systemctl restart docker >/dev/null 2>&1 || true
  fi

  mkdir -p "$APP_DIR/deploy/napcat/data"
  chown -R 1000:1000 "$APP_DIR/deploy/napcat/data"
  if docker compose version >/dev/null 2>&1; then
    ( cd "$APP_DIR/deploy/napcat" && docker compose up -d )
  else
    ( cd "$APP_DIR/deploy/napcat" && docker-compose up -d )
  fi
  echo
  echo "NapCat 已启动。扫码方式："
  echo "  ssh -L 6099:127.0.0.1:6099 root@<本机IP>"
  echo "  浏览器打开 http://127.0.0.1:6099"
  echo "  WebUI token： docker compose -f $APP_DIR/deploy/napcat/docker-compose.yml logs napcat | grep -i token"
fi

cat <<EOF

────────────────────────────────────────────
部署完成

  本机自检     http://127.0.0.1:$PORT
$( [[ -n "$DOMAIN" ]] && echo "  对外访问     https://$DOMAIN" )
  配置文件     $ENV_FILE
  日志         journalctl -u wows-pr -f
  重启         systemctl restart wows-pr

还要去做：
  1. 如填了 --domain，把域名 A 记录指向本机 IP（Cloudflare 记得先关小云朵，拿到证书再打开）
  2. NapCat：WebUI 里扫码登录小号 → 网络配置加「HTTP 服务器 3000」和
     「HTTP 上报 http://host.docker.internal:5173/api/onebot/event」
     两处 Token 都填 $ENV_FILE 里的 ONEBOT_TOKEN
  3. 群里发 /pr 昵称 试一下
────────────────────────────────────────────
EOF
