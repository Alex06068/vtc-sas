import argparse
import os
import signal
import subprocess
import sys
import time


def listening_pids(port: int) -> list[int]:
    try:
        result = subprocess.run(
            ["lsof", "-nP", "-t", f"-iTCP:{port}", "-sTCP:LISTEN"],
            capture_output=True,
            text=True,
            check=False,
        )
    except FileNotFoundError:
        raise SystemExit("lsof is required; install it and try again.") from None

    if result.returncode not in (0, 1):
        raise SystemExit(result.stderr.strip() or "lsof failed to inspect the port.")

    return sorted({int(line) for line in result.stdout.splitlines() if line.strip()})


def main() -> int:
    parser = argparse.ArgumentParser(description="Stop processes listening on a TCP port.")
    parser.add_argument("port", nargs="?", type=int, default=8000)
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("port must be between 1 and 65535")

    pids = listening_pids(args.port)
    if not pids:
        print(f"No process is listening on TCP port {args.port}.")
        return 0

    print(f"TCP port {args.port} is used by PID(s): {', '.join(map(str, pids))}")
    if input("Send these processes SIGTERM? [y/N] ").strip().lower() not in {"y", "yes"}:
        print("Cancelled.")
        return 0

    failed = False
    for pid in pids:
        try:
            os.kill(pid, signal.SIGTERM)
            print(f"Sent SIGTERM to PID {pid}.")
        except ProcessLookupError:
            print(f"PID {pid} already exited.")
        except PermissionError:
            print(f"Permission denied when stopping PID {pid}.", file=sys.stderr)
            failed = True

    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        remaining = listening_pids(args.port)
        if not remaining:
            print(f"TCP port {args.port} is now free.")
            return int(failed)
        time.sleep(0.2)

    remaining = listening_pids(args.port)
    if remaining:
        print(
            f"TCP port {args.port} is still used by PID(s): {', '.join(map(str, remaining))}",
            file=sys.stderr,
        )
        return 1
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
