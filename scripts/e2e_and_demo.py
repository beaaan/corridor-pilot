import os
import shutil
import subprocess
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "demo-artifacts"
OUT_DIR.mkdir(parents=True, exist_ok=True)
PORT = 3499
BASE_URL = f"http://127.0.0.1:{PORT}"


def wait_for_health(timeout_s: float = 20.0) -> None:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{BASE_URL}/api/health", timeout=2) as r:
                if r.status == 200:
                    return
        except Exception:
            time.sleep(0.3)
    raise RuntimeError("CorridorPilot server did not become healthy in time")


def build_demo_mp4(slides: list[tuple[Path, float]], output_mp4: Path) -> None:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        print("[E2E] ffmpeg not found; skipping MP4 build")
        return

    concat_list = OUT_DIR / "slides.txt"
    lines: list[str] = []
    for img_path, duration_s in slides:
        escaped = str(img_path).replace("\\", "/").replace("'", "'\\''")
        lines.append(f"file '{escaped}'")
        lines.append(f"duration {duration_s:.2f}")
    # Repeat last image for ffmpeg concat demuxer
    last_escaped = str(slides[-1][0]).replace("\\", "/").replace("'", "'\\''")
    lines.append(f"file '{last_escaped}'")
    concat_list.write_text("\n".join(lines) + "\n", encoding="utf-8")

    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(concat_list),
            "-vf",
            "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=#f6f4ec,fps=30",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(output_mp4),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    print(f"[E2E] Encoded HD 1280x720 demo video: {output_mp4} ({output_mp4.stat().st_size:,} bytes)")


def main() -> None:
    env = os.environ.copy()
    env["PORT"] = str(PORT)
    env["PUBLIC_BASE_URL"] = BASE_URL

    server_proc = subprocess.Popen(
        ["bun", "run", "src/server/index.ts"],
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )

    console_errors: list[str] = []
    page_errors: list[str] = []
    app_request_failures: list[str] = []
    adguard_failures = 0
    slides: list[tuple[Path, float]] = []

    try:
        wait_for_health()
        print("[E2E] Server healthy on", BASE_URL)

        with sync_playwright() as p:
            browser = None
            for ch in ("msedge", "chrome", None):
                try:
                    browser = (
                        p.chromium.launch(headless=True, channel=ch)
                        if ch
                        else p.chromium.launch(headless=True)
                    )
                    print(f"[E2E] Launched Chromium via channel={ch or 'bundled'}")
                    break
                except Exception as launch_err:
                    print(f"[E2E] Channel {ch} unavailable: {launch_err}")
            if browser is None:
                raise RuntimeError("No Chromium/Chrome/Edge browser available for Playwright")

            context = browser.new_context(viewport={"width": 1280, "height": 720})
            page = context.new_page()
            def on_req_fail(req):
                nonlocal adguard_failures
                if "local.adguard.org" in req.url:
                    adguard_failures += 1
                else:
                    app_request_failures.append(f"{req.url} -> {req.failure}")

            page.on("requestfailed", on_req_fail)
            page.on(
                "console",
                lambda msg: console_errors.append(msg.text)
                if msg.type == "error"
                else None,
            )
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            # 1. Load Dashboard & Verify Live Textile FX Corridors
            print("[E2E] 1. Loading dashboard & live Celo Mainnet Textile FX quotes...")
            page.goto(BASE_URL, wait_until="networkidle")
            page.wait_for_selector(".corridor-tile", timeout=25000)
            page.wait_for_timeout(1000)
            s1 = OUT_DIR / "01-overview-and-corridors.png"
            page.screenshot(path=str(s1))
            slides.append((s1, 5.5))
            page.screenshot(path=str(OUT_DIR / "00-fullpage.png"), full_page=True)

            live_tiles = page.locator(".corridor-tile:not(.offline)").count()
            assert live_tiles >= 3, f"Expected >=3 live Textile corridors, got {live_tiles}"
            print(f"[E2E]    Live Textile FX corridors rendered: {live_tiles}")

            # 2. Unverified Bot Rejected by Self Agent ID Gate
            print("[E2E] 2. Testing Self Agent ID rejection for unverified bot...")
            page.locator(".invoices-card").scroll_into_view_if_needed()
            page.click("#modeUnverifiedBtn")
            page.wait_for_timeout(300)
            page.click('[data-invoice-id="INV-2026-101"] .settle-btn')
            page.wait_for_function(
                '() => (document.getElementById("settlementFeedback")?.textContent || "").includes("SELF_ID_UNVERIFIED")',
                timeout=15000,
            )
            page.wait_for_timeout(500)
            s2 = OUT_DIR / "02-self-id-rejected.png"
            page.screenshot(path=str(s2))
            slides.append((s2, 5.5))

            # 3. Verified Self Agent #1 settles Brazil (wBRL) & Nigeria (cNGN)
            print("[E2E] 3. Settling Brazil (wBRL) & Nigeria (cNGN) as Verified Self Agent #1...")
            page.click("#modeVerifiedBtn")
            page.wait_for_timeout(250)
            page.click('[data-invoice-id="INV-2026-101"] .settle-btn')
            page.wait_for_function(
                '() => (document.getElementById("settlementFeedback")?.textContent || "").includes("Settled INV-2026-101")',
                timeout=15000,
            )
            page.wait_for_timeout(400)

            page.click('[data-invoice-id="INV-2026-102"] .settle-btn')
            page.wait_for_function(
                '() => (document.getElementById("settlementFeedback")?.textContent || "").includes("Settled INV-2026-102")',
                timeout=15000,
            )
            page.wait_for_timeout(500)
            s3 = OUT_DIR / "03-settled-corridors.png"
            page.screenshot(path=str(s3))
            slides.append((s3, 6.0))

            # 4. Oversized Mateo ($18 wARS) exceeds Altana $25/day Spend Cap
            print("[E2E] 4. Testing Altana $25/day Spend Cap guard...")
            page.click('[data-invoice-id="INV-2026-104"] .settle-btn')
            page.wait_for_function(
                '() => (document.getElementById("settlementFeedback")?.textContent || "").includes("SPEND_CAP_EXCEEDED")',
                timeout=15000,
            )
            page.wait_for_timeout(500)
            s4 = OUT_DIR / "04-spend-cap-blocked.png"
            page.screenshot(path=str(s4))
            slides.append((s4, 5.5))

            # 5. Unallowlisted Contract Attack Blocked by Altana Policy
            print("[E2E] 5. Testing Altana Contract Allowlist guard...")
            page.locator("#sessionCard").scroll_into_view_if_needed()
            page.click("#btnProbeContract")
            page.wait_for_function(
                '() => (document.getElementById("sessionFeedback")?.textContent || "").includes("CONTRACT_NOT_ALLOWLISTED")',
                timeout=10000,
            )
            page.wait_for_timeout(500)
            s5 = OUT_DIR / "05-allowlist-blocked.png"
            page.screenshot(path=str(s5))
            slides.append((s5, 5.0))

            # 6. Emergency 1-Tx Session Revoke stops next agent execution
            print("[E2E] 6. Triggering Altana Emergency Revoke Kill Switch...")
            page.click("#btnRevokeSession")
            page.wait_for_function(
                '() => (document.getElementById("sessionStatusBadge")?.textContent || "").trim() === "REVOKED"',
                timeout=10000,
            )
            page.wait_for_timeout(500)
            s6 = OUT_DIR / "06-session-revoked.png"
            page.screenshot(path=str(s6))
            slides.append((s6, 5.0))

            page.locator('[data-invoice-id="INV-2026-103"]').scroll_into_view_if_needed()
            page.click('[data-invoice-id="INV-2026-103"] .settle-btn')
            page.wait_for_function(
                '() => (document.getElementById("settlementFeedback")?.textContent || "").includes("SESSION_REVOKED")',
                timeout=15000,
            )
            page.wait_for_timeout(500)
            s7 = OUT_DIR / "07-agent-halted-after-revoke.png"
            page.screenshot(path=str(s7))
            slides.append((s7, 5.5))

            # 7. Probe Live Celo x402 HTTP 402 Challenge & ERC-8004 Metadata
            print("[E2E] 7. Probing live Celo x402 HTTP 402 Challenge & ERC-8004 Registration JSON...")
            page.locator("#btnProbeX402").scroll_into_view_if_needed()
            page.click("#btnProbeX402")
            page.wait_for_function(
                '() => (document.getElementById("inspectorOutput")?.textContent || "").includes("\\"httpStatus\\": 402")',
                timeout=15000,
            )
            page.wait_for_timeout(500)
            s8 = OUT_DIR / "08-x402-and-audit.png"
            page.screenshot(path=str(s8))
            slides.append((s8, 6.0))

            page.click("#btnInspect8004")
            page.wait_for_function(
                '() => (document.getElementById("inspectorOutput")?.textContent || "").includes("eip-8004#registration-v1")',
                timeout=10000,
            )
            page.wait_for_timeout(400)
            s9 = OUT_DIR / "09-erc8004-registration.png"
            page.screenshot(path=str(s9))
            slides.append((s9, 5.0))

            context.close()
            browser.close()

        assert not page_errors, f"Page errors: {page_errors}"
        assert not app_request_failures, f"App request failures: {app_request_failures}"
        real_console_errors = [
            e
            for e in console_errors
            if "402" not in e
            and "403" not in e
            and "status of 4" not in e
            and not (adguard_failures > 0 and "ERR_CONNECTION_REFUSED" in e)
        ]
        assert not real_console_errors, f"Console errors: {real_console_errors}"

        build_demo_mp4(slides, OUT_DIR / "corridor-pilot-demo.mp4")
        print("[E2E] ALL PLAYWRIGHT E2E CHECKS PASSED WITH ZERO ERRORS!")
    finally:
        server_proc.terminate()
        try:
            server_proc.wait(timeout=5)
        except Exception:
            server_proc.kill()


if __name__ == "__main__":
    main()
