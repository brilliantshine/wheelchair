'use strict';
module.exports = {
  "nativeMinVersion": "2.1.348",
  "serverMinVersion": "2.1.358",
  "steeredTurns": true,
  "stylePreview": true,
  "cli": "claude",
  "provider": "claude",
  "label": "Claude",
  "displayName": "Claude Code",
  "typesRoleMessage": false,
  "singleAccount": false,
  "readOnlyHelper": true,
  "capabilities": {
    "runtimeCompact": false,
    "usageProbe": true,
    "usageEvents": true,
    "preflight": false,
    "sandbox": false,
    "restartLoss": false,
    "projectTools": false,
    "recover": false,
    "spend": false,
    "liveSwitch": true,
    "aside": true,
    "versionCheck": false,
    "steps": false
  },
  "install": {
    "managedPrefix": "~/.local/share/claude",
    "lookup": "path",
    "command": "t=$(mktemp) && curl -fsSL https://claude.ai/install.sh -o \"$t\" && bash \"$t\"; r=$?; rm -f \"$t\"; exit $r",
    "binary": "claude",
    "label": "Claude Code",
    "versionArgs": [
      "--version"
    ],
    "pathRank": 1,
    "sensitivity": true
  },
  "settings": {
    "compaction": {"mode": "launch", "defaultLimit": null, "min": 100000, "max": 1000000, "placeholder": "Tool default", "note": "Sets Claude's auto-compact window size (--autocompact); Claude compacts slightly before this number. Applies to new sessions."},
    "roleInstructionsName": "Claude",
    "modelOptions": {"fixed": [["haiku", "Latest Haiku"], ["sonnet", "Latest Sonnet"], ["opus", "Latest Opus"], ["fable", "Latest Fable"], ["claude-haiku-5-5", "claude-haiku-5-5"], ["claude-sonnet-5-5", "claude-sonnet-5-5"], ["claude-opus-5-5", "claude-opus-5-5"], ["claude-fable-5-2", "claude-fable-5-2"]]},
    "scoutHelper": "Claude Code: the Agent tool",
    "modelPattern": "^[a-z0-9][a-z0-9._-]*$",
    "modelPlaceholder": "model-name",
    "cliLabel": "Claude Code",
    "vendor": "Anthropic",
    "setupUrl": "https://docs.claude.com/en/docs/claude-code/setup",
    "permissionMode": "permission_mode",
    "permissionName": "Claude",
    "permissionChoices": [
      [
        "auto",
        "Auto"
      ],
      [
        "bypass",
        "Bypass"
      ]
    ],
    "accountWarning": "Anthropic's terms say plan limits assume ordinary, individual use. Several Claude accounts behind one setup may get flagged.",
    "modelHeadsUp": false,
    "signInKind": "link",
    "reviewFamily": true,
    "plans": [
      [
        "unknown",
        "Not sure"
      ],
      [
        "pro",
        "Pro"
      ],
      [
        "max5",
        "Max 5x"
      ],
      [
        "max20",
        "Max 20x"
      ]
    ],
    "weights": {
      "unknown": 1,
      "pro": 1,
      "max5": 5,
      "max20": 20
    },
    "reportedPlans": {},
    "oldPlanWeights": {},
    "modelError": "Use lowercase letters, digits, dots, dashes and underscores, starting with a letter or digit.",
    "familyHint": null,
    "accountPolicy": null
  },
  "models": {
    "familyCommand": true,
    "pins": {
      "light": {
        "model": "claude-haiku-5-5"
      },
      "standard": {
        "model": "claude-sonnet-5-5"
      },
      "heavy": {
        "model": "claude-opus-5-5"
      },
      "critical": {
        "model": "claude-fable-5-2"
      },
      "lead": {
        "model": "claude-opus-5-5"
      }
    },
    "format": "^[a-z0-9][a-z0-9._-]{0,63}$",
    "efforts": [
      "low",
      "medium",
      "high",
      "xhigh",
      "max"
    ],
    "hubPattern": "^[a-z0-9][a-z0-9._-]{0,63}$",
    "slotAliases": {
      "haiku": "light",
      "sonnet": "standard",
      "opus": "heavy"
    },
    "effortError": "effort is invalid"
  },
  "placement": {
    "workerRank": 1,
    "leadDefault": true,
    "seenByDefault": true,
    "addOnMigration": true,
    "appendWhenRequested": false
  },
  "report": {
    "useHookText": true
  },
  "wrapProjectTools": true,
  "injectProjectKeys": true,
  "joinPaneLines": false,
  "stopWhenEnded": false,
  "asideParentField": "cli_session_id",
  "hook": {
    "payload": "stdin",
    "timing": {
      "eventField": "hook_event_name",
      "events": {
        "Stop": ["turn-ended"],
        "StopFailure": ["limit-hit", "turn-failed"]
      }
    }
  },
  "recoverRank": null,
  "recoverFallback": true,
  "usage": { "probeWhileLive": true }
};
