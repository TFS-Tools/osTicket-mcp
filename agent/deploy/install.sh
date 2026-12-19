#!/usr/bin/env bash
# Install the osTicket Assistant agent on Debian 12+.
# Run as root from a clone of this repository, or pass REPO_DIR.
set -euo pipefail

if [[ ${EUID} -ne 0 ]]; then
  echo "Run as root (sudo)." >&2
  exit 1
fi

REPO_DIR="${REPO_DIR:-/opt/osticket-mcp}"
SRC_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
NODE_MAJOR="${NODE_MAJOR:-20}"

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl git rsync python3 make g++

if ! command -v node >/dev/null 2>&1; then
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
fi

if ! id agent >/dev/null 2>&1; then
  useradd --system --home /var/lib/agent-gateway --create-home --shell /usr/sbin/nologin agent
fi

if [[ "${SRC_DIR}" != "${REPO_DIR}" ]]; then
  mkdir -p "$(dirname "${REPO_DIR}")"
  rsync -a --delete --exclude node_modules --exclude dist --exclude .git "${SRC_DIR}/" "${REPO_DIR}/"
fi

install -d -m 0750 -o agent -g agent /etc/agent-gateway
install -d -m 0750 -o agent -g agent /var/lib/agent-gateway/sessions
install -d -m 0755 -o agent -g agent /srv/agent/workspace/.cursor
# SQLite file is created on first agent start at AGENT_DB_PATH

if [[ ! -f /etc/agent-gateway/agent.env ]]; then
  cp "${REPO_DIR}/agent/deploy/agent.env.example" /etc/agent-gateway/agent.env
  chmod 0640 /etc/agent-gateway/agent.env
  chown root:agent /etc/agent-gateway/agent.env
  echo "Created /etc/agent-gateway/agent.env — edit tokens and API URLs before starting."
fi

cd "${REPO_DIR}"
npm install
npm run build
cd "${REPO_DIR}/agent"
npm install
npm run build
chown -R agent:agent "${REPO_DIR}"

install -m 0644 "${REPO_DIR}/agent/deploy/osticket-assistant-agent.service" /etc/systemd/system/osticket-assistant-agent.service
systemctl daemon-reload
systemctl enable osticket-assistant-agent.service

echo
echo "Next:"
echo "  1. Edit /etc/agent-gateway/agent.env (seed values). Add-on tokens: AGENT_TOKEN, then Admin → API-Keys"
echo "  2. Set ADMIN_PASSWORD in agent.env to enable the HTML portal at /admin"
echo "  3. Put TLS in front (see agent/deploy/nginx-agent.conf.example) or set AGENT_TLS_*"
echo "  4. systemctl start osticket-assistant-agent  (first start copies seed values into SQLite)"
echo "  5. Configure MCP servers under Admin → Ressourcen (not mcp.json / osticket.env)"
echo "  6. curl -fsS http://127.0.0.1:8788/v1/health"
echo "  7. Point the Firefox add-on at https://your-agent-host and the same token"
echo "  8. Further prompt/secret/resource edits: https://your-agent-host/admin"
