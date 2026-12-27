#!/bin/sh
# Installs crewbot for this user: curl -fsSL https://calydra.fun/sh/install | sh
# With Node 22.18 or later it installs the program. Without Node it uses the Docker image. It does not use sudo.
set -eu

main() {
	bin="$HOME/.local/bin"
	if command -v npm >/dev/null 2>&1 && node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1)' 2>/dev/null; then
		echo "Installing crewbot with Node $(node --version)."
		# npm does not replace the file that the Docker path of this script writes.
		if [ -f "$bin/crewbot" ] && [ ! -L "$bin/crewbot" ] && grep -q ghcr.io/calydra-fun/crewbot "$bin/crewbot"; then rm "$bin/crewbot"; fi
		npm install --global --prefix "$HOME/.local" --no-fund --no-audit --no-update-notifier --loglevel=error https://github.com/calydra-fun/crewbot/releases/latest/download/crewbot.tgz
	elif command -v docker >/dev/null 2>&1; then
		echo "Node 22.18 or later is not on this computer. Installing crewbot with Docker."
		docker pull ghcr.io/calydra-fun/crewbot:latest
		mkdir -p "$bin"
		rm -f "$bin/crewbot"
		cat >"$bin/crewbot" <<'RUN'
#!/bin/sh
# Written by https://calydra.fun/sh/install. The fixed name stops a second crew on the same books.
mkdir -p "$HOME/.calydra"
exec docker run --rm --name crewbot --user "$(id -u):$(id -g)" -p "127.0.0.1:${CREWBOT_PORT:-3420}:3420" -v "$HOME/.calydra:/data" \
	-e SOLANA_RPC_URL -e AI_URL -e AI_MODEL -e AI_KEY -e NOTIFY_URL ghcr.io/calydra-fun/crewbot:latest "$@"
RUN
		chmod +x "$bin/crewbot"
		echo "To connect Codex or OpenCode, install Node and run this script again."
	else
		echo "Install Node 22.18 or later (https://nodejs.org) or Docker. Then run this script again." >&2
		exit 1
	fi
	case ":$PATH:" in *":$bin:"*) start=crewbot ;; *) start="$bin/crewbot" ;; esac
	printf '\nCrewbot is ready. Start it with this command:\n\n  %s\n\nThen open http://127.0.0.1:3420. Paper mode is the default: no wallet and no real orders.\n' "$start"
}

# The last line starts the work, so a download that stops in the middle does nothing.
main
