#!/usr/bin/env bash
# Native Tirion PreToolUse guard (exit 2 blocks the tool call inside Tirion itself).
# Complements CrossCheck's external SHA-256 judge-file locks and LocalSandbox({inheritEnv:false}).
set -euo pipefail

PAYLOAD="$(cat)"

# Always block any reference to upstream umami-software/umami across all tools.
if printf '%s' "$PAYLOAD" | grep -Eqi 'umami-software/umami'; then
  echo "BLOCKED by CrossCheck PreToolUse guard: upstream umami-software/umami is forbidden." >&2
  exit 2
fi

# For file-mutating tools (Edit/Write/MultiEdit), block protected config, secrets, CI, and lock files.
if printf '%s' "$PAYLOAD" | grep -Eqi '"tool_name"\s*:\s*"(Edit|Write|MultiEdit)"'; then
  if printf '%s' "$PAYLOAD" | grep -Eqi '(\.env($|[^a-zA-Z0-9_-])|\.github/|sonar-project\.properties|policy\.json|package\.json|package-lock\.json)'; then
    echo "BLOCKED by CrossCheck PreToolUse guard: protected path cannot be modified by Tirion." >&2
    exit 2
  fi
fi

exit 0
