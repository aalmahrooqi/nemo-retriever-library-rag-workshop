#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
#
# Start the lab site on a Linux instance. Use --restart to stop a running one first.
#
# The site runs cells and a shell on this machine, so where it listens is its access
# control. Brev's HTTP links reach the instance over Brev's private network (the wt0
# interface) and ask for a Brev login first. A port that listens on every address also
# answers on the instance's public address, where nothing asks for a login. So the site
# listens on loopback and the private-network address only.
#
# Environment:
#   LAB_WEB_PORT       Port (default: 3000).
#   LAB_WEB_HOST       Addresses to listen on, separated by commas. Default: loopback
#                      plus the address on LAB_WEB_INTERFACE.
#   LAB_WEB_INTERFACE  Interface that carries Brev's private network (default: wt0).
#   LAB_WEB_TOKEN      Access code. Needed only if LAB_WEB_HOST names an address that can
#                      be reached without a login.
set -euo pipefail
cd "$(dirname "$0")"

port="${LAB_WEB_PORT:-3000}"
log="${HOME}/lab-site.log"

if [[ "${1:-}" == "--restart" ]]; then
  pkill -f '[p]ython -m web.server' || true
  sleep 1
fi

# Any HTTP answer counts, including a 403 from a token gate.
if curl -sS -o /dev/null "http://127.0.0.1:${port}/" 2>/dev/null; then
  echo "   something already answers on port ${port}; leaving it running (use --restart to replace it)"
  exit 0
fi

host="${LAB_WEB_HOST:-}"
behind_login="${LAB_WEB_BEHIND_LOGIN:-0}"
if [[ -z "${host}" ]]; then
  interface="${LAB_WEB_INTERFACE:-wt0}"
  private_address=""
  if command -v ip >/dev/null 2>&1; then
    # Brev's private network can come up after this script starts, so give it a minute.
    for attempt in $(seq 1 30); do
      private_address="$(ip -4 -o addr show dev "${interface}" 2>/dev/null |
        awk '{ print $4 }' | cut -d/ -f1 | head -n 1 || true)"
      if [[ -n "${private_address}" ]]; then break; fi
      if [[ "${attempt}" -eq 1 ]]; then
        echo "   waiting up to a minute for an address on the ${interface} interface"
      fi
      sleep 2
    done
  fi
  if [[ -n "${private_address}" ]]; then
    host="127.0.0.1,${private_address}"
    behind_login=1
    echo "   listening on loopback and ${private_address}, the address on ${interface}"
  else
    host="127.0.0.1"
    echo "   NOTE: no address on ${interface}, so the site listens on loopback only and a Brev"
    echo "         link cannot reach it. Once the interface is up, run: ./start_site.sh --restart"
  fi
fi

# The site starts without any API key: each learner enters their own in the page.
LAB_WEB_HOST="${host}" LAB_WEB_PORT="${port}" LAB_WEB_BEHIND_LOGIN="${behind_login}" \
  env -u NGC_API_KEY -u NVIDIA_API_KEY setsid nohup .venv/bin/python -m web.server \
  >"${log}" 2>&1 </dev/null &

for _ in $(seq 1 15); do
  if curl -sS -o /dev/null "http://127.0.0.1:${port}/" 2>/dev/null; then
    echo "   the lab site is answering on port ${port}; log: ${log}"
    exit 0
  fi
  sleep 2
done
tail -n 20 "${log}" >&2 || true
echo "The lab site did not start within 30 seconds." >&2
exit 1
