"""Re-record the README demo with a built dist/, Chrome and Chinese fonts.

In a Python 3.10+ environment with playwright>=1.48, pillow and imageio-ffmpeg:
    python scripts/demo/record.py
The isolated browser only receives local build assets and synthetic responses.
"""

import base64
import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

import imageio_ffmpeg
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
DIST = HERE.parents[1] / "dist"
OUTPUT = HERE.parents[1] / "assets/readme"
ORIGIN = "http://127.0.0.1:58543"
FPS = 20
TICK = 1000 // FPS
SIZE = (970, 892)  # Includes 56 pixels for the separate caption bar.


def studio(browser):
    ctx = browser.new_context(
        viewport=dict(zip(("width", "height"), SIZE)), device_scale_factor=2,
        offline=True, service_workers="block", locale="zh-CN", color_scheme="light",
    )
    errors = []
    replies = {name: [] for name in ("profiles", "contacts", "models", "conversations", "usage", "providers")}
    replies.update(version={"platform": "darwin"}, health={"ok": True}, settings={"theme": "light"})

    def serve(route):
        req = route.request
        path = urlsplit(req.url).path
        if req.method == "GET" and req.url.startswith(ORIGIN + "/"):
            if path == "/demo":
                return route.fulfill(path=HERE / "overlay.html")
            if path == "/":
                return route.fulfill(path=DIST / "index.html")
            if path.startswith("/assets/"):
                asset = (DIST / path[1:]).resolve()
                if asset.is_relative_to(DIST / "assets") and asset.is_file():
                    return route.fulfill(path=asset)
            key = path.removeprefix("/api/v1/")
            if path.startswith("/api/v1/") and key in replies:
                return route.fulfill(json=replies[key])
        errors.append("Unexpected browser request: " + path)
        route.abort()

    ctx.route("**/*", serve)
    ctx.route_web_socket("**/*", lambda socket: socket.close())
    ctx.add_init_script(path=HERE / "fixture.js")
    page = ctx.new_page()
    page.set_default_timeout(4000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(ORIGIN + "/demo")
    app = page.frame(name="app")
    app.get_by_role("button", name="声音工作室", exact=True).click()
    app.locator(".studio-pick").wait_for()
    page.clock.install(time="2026-01-01T00:00:00Z")
    page.clock.pause_at("2026-01-01T00:00:10Z")
    page.evaluate("document.fonts.ready")
    app.evaluate("document.fonts.ready")
    return page, errors


class Film:
    def __init__(self, page, tmp):
        self.page, self.tmp = page, tmp
        self.app = page.frame(name="app")
        self.n, self.stage = 0, 0
        self.pos = (-40, -40)
        self.page.mouse.move(0, 0)

    def frame(self, hold=1, pulse=-1, *, still=False):
        x, y = (-40, -40) if still else self.pos
        self.page.evaluate("data => demoFrame(data)", {
            "x": x, "y": y, "stage": self.stage, "pulse": pulse, "time": self.n * TICK,
        })
        if still:
            self.page.screenshot(path=self.tmp / "demo.png", caret="hide", scale="device")
            return
        path = self.tmp / f"{self.n:04}.png"
        self.page.screenshot(path=path, caret="hide", scale="css")
        for i in range(1, hold):
            os.link(path, self.tmp / f"{self.n + i:04}.png")
        self.n += hold
        self.page.clock.run_for(TICK * hold)

    def move(self, to, steps):
        x, y = self.pos
        for step in range(1, steps + 1):
            u = step / steps
            eased = u * u * (3 - 2 * u)
            self.pos = (round(x + (to[0] - x) * eased), round(y + (to[1] - y) * eased))
            self.page.mouse.move(*self.pos)
            self.frame()

    def click(self, selector, dx=.5, dy=.5, steps=11, stage=None):
        element = self.app.locator(selector)
        box = element.bounding_box()
        target = (box["x"] + box["width"] * dx, box["y"] + box["height"] * dy)
        if not element.is_enabled() or not element.evaluate(
            "(el, pt) => el.contains(document.elementFromPoint(...pt))", target
        ):
            raise RuntimeError(f"Control unavailable: {selector}")
        self.move(target, steps)
        self.frame(2)
        self.page.mouse.click(*self.pos)
        if stage is not None:
            self.stage = stage
        for i in range(4):
            self.frame(pulse=i / 4)

    def close_loop(self):
        initial = (self.tmp / "0000.png").read_bytes()
        self.page.evaluate("""async data => {
            const img = document.createElement('img');
            img.src = 'data:image/png;base64,' + data;
            img.style.cssText = 'position:fixed;inset:0;opacity:0;pointer-events:none;z-index:2147483647';
            await img.decode();
            document.body.append(img);
            window.demoStart = img;
        }""", base64.b64encode(initial).decode())
        for opacity in (.04, .13, .27, .45, .65, .81, .92, .98, 1):
            self.page.evaluate("v => demoStart.style.opacity = v", opacity)
            self.frame()

    def record(self):
        self.frame(14)
        self.pos = (SIZE[0] + 10, 130)
        self.click(".studio-mode button:last-child", .67, .65, 10)
        self.frame(5)
        self.click(".studio-pick", .56, .70, 8)
        self.app.locator(".studio-file").wait_for()
        self.frame(5)
        self.click("#voice-display-name", .2,.58,8)
        for char in "雨后散步":
            self.page.keyboard.insert_text(char)
            self.frame(2)
        self.click(".studio-check input", steps=7)
        self.frame(6)
        self.click(".studio-submit .primary", .72, .73, 8, stage=1)
        self.app.locator(".studio-progress").wait_for()
        self.move((SIZE[0]+12,530),10)
        for _ in range(58): self.frame()
        self.app.locator(".studio-success").wait_for()
        self.stage=2
        self.frame(10)
        self.click(".scene-choices button:nth-child(2)",steps=9)
        self.click(".studio-buttons .primary", steps=10)
        for _ in range(30):self.frame()
        self.frame(7)
        self.frame(still=True)
        self.click(".studio-buttons .quick-action",steps=9,stage=3)
        self.app.locator(".quick-chats button").wait_for()
        self.frame(7)
        self.click(".quick-chats button", steps=10)
        self.frame(6)
        self.click(".quick-script textarea",steps=6)
        for part in ("雨停啦，","要不要一起","出去走走？"):
            self.page.keyboard.insert_text(part)
            self.frame(4)
        self.click(".quick-footer button:first-child",steps=7)
        for _ in range(31): self.frame()
        self.frame(6)
        self.click(".quick-footer .primary",steps=7)
        self.frame(5)
        self.app.locator(".quick-success").wait_for()
        self.move((SIZE[0]+12,550),8)
        self.frame(19)
        self.close_loop()


def encode(tmp, count):
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    frames = [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-framerate", str(FPS),
              "-i", str(tmp / "%04d.png")]
    palette, gif = tmp / "palette.png", tmp / "demo.gif"
    subprocess.run(frames + ["-vf", "palettegen", "-frames:v", "1", str(palette)], check=True)
    subprocess.run(frames + ["-i", str(palette), "-lavfi", "paletteuse=dither=none:diff_mode=rectangle",
                             "-loop", "0", str(gif)], check=True)
    with Image.open(gif) as movie:
        start = movie.convert("RGB")
        duration = 0
        for i in range(movie.n_frames):
            movie.seek(i)
            duration += movie.info["duration"]
        if (movie.size != SIZE or movie.info["loop"] != 0 or duration != count * TICK
                or not 10000 <= duration <= 22000 or gif.stat().st_size > 5_000_000
                or ImageChops.difference(start, movie.convert("RGB")).getbbox()):
            raise RuntimeError(f"GIF check failed: {movie.size}, {duration}ms, {gif.stat().st_size} bytes, {count} frames")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for name in ("demo.png", "demo.gif"):
        shutil.copyfile(tmp / name, OUTPUT / name)
    print(f"Verified {count} frames · {duration / 1000:g} s · {gif.stat().st_size / 1e6:.2f} MB")


def main():
    if not (DIST / "index.html").exists():
        raise SystemExit("Build the React app first with pnpm build.")
    with tempfile.TemporaryDirectory(prefix="xiaohui-demo-") as folder:
        tmp = Path(folder)
        for variable in ("HOME", "ASSISTANT_DATA"):
            (tmp / variable).mkdir()
            os.environ[variable] = str(tmp / variable)
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(channel="chrome", headless=True)
            page, errors = studio(browser)
            movie = Film(page, tmp)
            movie.record()
            checks = movie.app.evaluate("demoChecks")
            previews = checks["previews"]
            if (errors or checks["errors"] or [p[0] for p in previews] != ["no"] or checks["sent"]!=1):
                raise RuntimeError(f"Check the offline preview and delivery fixture: {errors} {checks['errors']}")
            browser.close()
        encode(tmp, movie.n)


if __name__ == "__main__":
    main()
