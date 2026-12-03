#!/usr/bin/env python3
"""Check CPU-hosted workflow installs before downloading dependencies (Inseme #199)."""
import re
from pathlib import Path
import yaml


def violations(workflow):
    for name, job in workflow.get("jobs", {}).items():
        runner = job.get("runs-on", "")
        if not isinstance(runner, str) or not runner.startswith(("ubuntu-", "windows-", "macos-")):
            continue
        for step in job.get("steps", []):
            for line in step.get("run", "").splitlines():
                if not re.search(r"\b(?:pnpm (?:install|i)|npm (?:ci|install))\b", line):
                    continue
                if re.search(r"--ignore-scripts\b|--global\b|(?:^|\s)-g(?:\s|$)", line):
                    continue
                env = {**workflow.get("env", {}), **job.get("env", {}), **step.get("env", {})}
                if env.get("ONNXRUNTIME_NODE_INSTALL_CUDA") != "skip":
                    yield f"{name}: {step.get('name', line.strip())}"


def main():
    root = Path(__file__).resolve().parents[2] / ".github/workflows"
    errors = []
    for path in sorted(root.glob("*.y*ml")):
        errors.extend(f"{path.name}: {error}" for error in violations(yaml.safe_load(path.read_text())))
    if errors:
        raise SystemExit("Missing CPU-only ONNX installation policy:\n" + "\n".join(errors))
    print("CPU-only ONNX workflow policy: PASS")


if __name__ == "__main__":
    main()
