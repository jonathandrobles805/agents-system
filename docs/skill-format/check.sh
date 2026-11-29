#!/usr/bin/env bash
# Run before every push: bash docs/skill-format/check.sh [--staged] [base]
# All checks live in check.js (registry, impact, format, commands, future, tests).
cd "$(git rev-parse --show-toplevel)" && exec node docs/skill-format/check.js "$@"
