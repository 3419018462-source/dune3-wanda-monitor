#!/usr/bin/env bash
# 沙丘3 排片监测 —— 云服务器一键部署脚本
# 在宝塔面板「终端」里以 root 运行： bash <(curl -fsSL https://raw.githubusercontent.com/3419018462-source/dune3-wanda-monitor/main/deploy.sh)
set -e

APP_DIR=/opt/dune3
REPO=https://github.com/3419018462-source/dune3-wanda-monitor.git
POLL_MS=${WANDA_POLL_MS:-300000}   # 默认 5 分钟检测一次（毫秒），可设环境变量覆盖

if [ "$(id -u)" -ne 0 ]; then
  echo "请以 root 运行（宝塔终端默认就是 root）"
  exit 1
fi

echo "==> 1/5 检查 Node.js"
if ! command -v node >/dev/null 2>&1; then
  echo "    未检测到 Node，正在安装 Node.js 20 ..."
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
NODE_BIN=$(command -v node)
echo "    Node: $($NODE_BIN -v) @ $NODE_BIN"

echo "==> 2/5 拉取代码"
if [ -d "$APP_DIR/.git" ]; then
  cd "$APP_DIR" && git pull --ff-only
else
  git clone "$REPO" "$APP_DIR"
fi
cd "$APP_DIR"

echo "==> 3/5 配置 Server酱 SendKey"
KEY="${1:-${SERVERCHAN_SENDKEY:-}}"
if [ -z "$KEY" ]; then
  echo "    ✗ 缺少 SendKey。请这样运行："
  echo "      sudo bash deploy.sh 'SCT你的SendKey'"
  exit 1
fi
printf 'SERVERCHAN_SENDKEY=%s\n' "$KEY" > .env
chmod 600 .env
echo "    .env 已写入"

echo "==> 4/5 配置 systemd 开机自启"
cat > /etc/systemd/system/dune3.service <<EOF
[Unit]
Description=Dune3 Wanda showtime monitor
After=network.target

[Service]
WorkingDirectory=$APP_DIR
ExecStart=$NODE_BIN $APP_DIR/server.mjs
Restart=always
RestartSec=10
Environment=PORT=4321
Environment=WANDA_POLL_MS=$POLL_MS

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable dune3 >/dev/null 2>&1

echo "==> 5/5 启动服务"
systemctl restart dune3
sleep 3
systemctl is-active dune3 >/dev/null 2>&1 && echo "    ✓ 服务运行中" || echo "    ✗ 启动失败，看下面状态"
systemctl status dune3 --no-pager | head -8 || true

echo ""
echo "✅ 部署完成！"
echo "   · 检测间隔：$((POLL_MS/1000)) 秒"
echo "   · 看日志：journalctl -u dune3 -f"
echo "   · 更新代码：cd $APP_DIR && git pull && systemctl restart dune3"
