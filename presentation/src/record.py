"""Record the product demo and the screenshots used by the deck, from the real app.

    NORTHSTAR_FAKE_LLM=1 NORTHSTAR_RATE_PER_MINUTE=500 .venv/bin/python scripts/webapp.py --demo
    .venv/bin/python presentation/src/record.py            # from the repository root

Needs a freshly started demo server, Playwright, ffmpeg and the spoken lines in src/voice/.
NORTHSTAR_DEMO_URL overrides http://127.0.0.1:8200. Narration and captions come from story.json.
"""

from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = os.environ.get("NORTHSTAR_DEMO_URL", "http://127.0.0.1:8200")
ROOT = Path(__file__).resolve().parent.parent
SHOTS, VIDEO = ROOT / "screenshots", ROOT / "video"
WORK = Path(tempfile.mkdtemp(prefix="northstar-video-"))
STORY = {s["id"]: s for s in json.loads((ROOT / "src" / "story.json").read_text())}
LEAD, TAIL, FADE = 0.6, 0.8, 0.4  # silence around each line, and the dissolve between scenes, seconds

# A visible pointer, a caption, and an honest label on every frame.
OVERLAY = """
(() => {
  const make = () => {
    if (!document.body || document.getElementById('ns-cursor') || document.body.dataset.card) return;
    const css = document.createElement('style');
    css.textContent = `
      #ns-cursor{position:fixed;left:-50px;top:-50px;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;
        background:rgba(184,154,99,.45);border:2px solid #20221F;z-index:2147483647;pointer-events:none;transition:transform .15s}
      #ns-cursor.down{transform:scale(.6)}
      #ns-cap{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);background:#20221F;color:#F7F6F2;z-index:2147483646;
        font:600 20px Geist,system-ui;padding:12px 24px;border-radius:8px;box-shadow:0 10px 30px rgba(0,0,0,.28);white-space:nowrap;pointer-events:none}
      #ns-cap:empty{display:none}
      #ns-tag{position:fixed;left:16px;bottom:62px;width:196px;color:#B5B2A7;background:#2B2D29;border:1px solid #3F413B;
        border-radius:6px;font:500 12px/1.45 Geist,system-ui;padding:8px 10px;z-index:2147483646;pointer-events:none}`;
    document.head.append(css);
    for (const [id] of [['ns-cursor'], ['ns-cap'], ['ns-tag']]) { const d = document.createElement('div'); d.id = id; document.body.append(d); }
    document.getElementById('ns-tag').textContent = 'Local demo: scripted sample agents, offline grader';
    document.getElementById('ns-cap').textContent = sessionStorage.getItem('ns-cap') || '';
    addEventListener('mousemove', e => { const c = document.getElementById('ns-cursor'); c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', () => document.getElementById('ns-cursor').classList.add('down'), true);
    addEventListener('mouseup', () => document.getElementById('ns-cursor').classList.remove('down'), true);
  };
  document.addEventListener('DOMContentLoaded', make); make();
})();
"""

STAR = "M12 .5l2.1 9.9 7.4 2.1-7.4 2.1L12 23.5l-2.1-8.9-7.4-2.1 7.4-2.1z"


def card_html(title: str, sub: str, foot: str) -> str:
    """Title and end cards: the North Star mark over a ring of three agents, drawn in CSS 3D."""
    nodes = "".join(
        f'<div class="node" style="--a:{a}deg"><span>{n}</span></div>' for a, n in ((0, "Inspector"), (120, "Listing Doctor"), (240, "Broker"))
    )
    return f"""<!doctype html><body data-card="1"><style>
    body{{margin:0;width:1280px;height:720px;overflow:hidden;background:radial-gradient(circle at 74% 45%,#34362F,#20221F 62%);color:#F7F6F2;font-family:Geist,-apple-system,system-ui}}
    .copy{{position:absolute;left:84px;top:190px;width:640px}} h1{{font-size:54px;line-height:1.08;letter-spacing:-.025em;margin:22px 0 20px;font-weight:600}}
    .eyebrow{{color:#C6AA76;font-size:17px;letter-spacing:.2em;text-transform:uppercase}} p{{color:#B5B2A7;font-size:21px;line-height:1.5;margin:0}}
    .foot{{position:absolute;left:84px;bottom:52px;color:#8F8D83;font-size:14px}}
    .scene{{position:absolute;left:730px;top:130px;width:460px;height:460px;perspective:1100px}}
    .orbit{{position:absolute;inset:0;transform-style:preserve-3d;transform:rotateX(64deg);}}
    .ring{{position:absolute;inset:30px;border:1.5px solid #6F6247;border-radius:50%}} .ring.two{{inset:105px;border-color:#4A4C44}}
    .spin{{position:absolute;inset:0;transform-style:preserve-3d;animation:s 24s linear infinite}}
    .node{{position:absolute;left:50%;top:50%;transform-style:preserve-3d;transform:rotate(var(--a)) translateX(200px)}}
    .node span{{position:absolute;white-space:nowrap;transform:translate(-50%,-50%);animation:u 24s linear infinite;
      background:#2B2D29;border:1px solid #6F6247;border-radius:8px;padding:11px 16px;font-size:16px;box-shadow:0 14px 30px #0007}}
    @keyframes s{{to{{transform:rotateZ(360deg)}}}}
    @keyframes u{{from{{transform:translate(-50%,-50%) rotate(calc(-1*var(--a))) rotateX(-64deg)}}to{{transform:translate(-50%,-50%) rotate(calc(-1*var(--a) - 360deg)) rotateX(-64deg)}}}}
    svg{{position:absolute;left:170px;top:150px;width:120px;height:160px;fill:#C6AA76;filter:drop-shadow(0 0 26px #B89A6388)}}
    </style><div class="copy"><div class="eyebrow">North Star</div><h1>{title}</h1><p>{sub}</p></div><div class="foot">{foot}</div>
    <div class="scene"><div class="orbit"><div class="ring"></div><div class="ring two"></div><div class="spin">{nodes}</div></div><svg viewBox="0 0 24 24"><path d="{STAR}"/></svg></div></body>"""


def post(path: str, body: dict) -> dict:
    request = urllib.request.Request(BASE + path, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.load(response)


def seed() -> dict:
    """Real work before filming, so the pages have something to show: three tests and one job."""
    for _ in range(90):
        try:
            data = json.load(urllib.request.urlopen(BASE + "/api/data"))
            if data["samples"]:
                break
        except OSError:
            pass
        time.sleep(1)
    time.sleep(5)  # the agents start just after the page
    samples = data["samples"]
    for s in samples["inspector"]:
        post("/api/ask", {"tool": "inspector", "text": f"{s['address']}\nclaim: {s['claim']}\nruns: 2\nprompt: {s['prompt']}"})
    job = post("/api/ask", {"tool": "broker", "text": samples["broker"]["need"] + " Budget: 60 credits"})
    assert job["ok"], job
    return {s["label"]: s["address"] for s in samples["inspector"]}


def narrate(scene: str) -> tuple[Path, float]:
    out = ROOT / "src" / "voice" / f"{scene}.m4a"  # made by voice.py; run it again after changing story.json
    seconds = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(out)], capture_output=True, text=True, check=True)
    return out, float(seconds.stdout)


class Film:
    def __init__(self, page):
        self.page, self.frames, self.scenes, self.recording = page, [], [], False
        self.cdp = page.context.new_cdp_session(page)
        self.cdp.on("Page.screencastFrame", self._frame)
        self.cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 92, "maxWidth": 1920, "maxHeight": 1080})

    def _frame(self, event):
        if self.recording:
            path = WORK / f"f{len(list(self.frames))}-{len(self.scenes)}.jpg"
            path.write_bytes(base64.b64decode(event["data"]))
            self.frames.append((time.monotonic(), path))
        self.cdp.send("Page.screencastFrameAck", {"sessionId": event["sessionId"]})

    def scene(self, name: str, act, before=None):
        """Set up off camera, then film `act` for at least as long as its line takes to say."""
        audio, spoken = narrate(name)
        if before:
            before()
        caption = STORY[name]["caption"]
        self.page.evaluate("c => { try { sessionStorage.setItem('ns-cap', c) } catch {} const e = document.getElementById('ns-cap'); if (e) e.textContent = c }", caption)
        self.page.wait_for_timeout(300)
        self.frames, self.recording = [], True
        start = time.monotonic()
        last = self.page.screenshot(type="jpeg", quality=92, scale="device")
        first = WORK / f"first-{name}.jpg"
        first.write_bytes(last)
        self.frames.append((start, first))
        act()
        wanted = spoken + LEAD + TAIL
        remaining = wanted - (time.monotonic() - start)
        if remaining > 0:
            self.page.wait_for_timeout(remaining * 1000)
        end = time.monotonic()
        self.recording = False
        self.scenes.append({"name": name, "frames": self.frames, "end": end, "start": start, "audio": audio, "spoken": spoken})
        print(f"{name:12} {end - start:5.1f}s (narration {spoken:4.1f}s, {len(self.frames)} frames)", flush=True)

    # ---- on-camera actions
    def click(self, locator, pause=500):
        locator.scroll_into_view_if_needed()
        box = locator.bounding_box()
        self.page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2, steps=18)
        self.page.wait_for_timeout(180)
        locator.click()
        self.page.wait_for_timeout(pause)

    def scroll(self, to: int, seconds: float = 1.4):
        self.page.evaluate(
            """([to, ms]) => new Promise(done => { const from = scrollY, t0 = performance.now();
                 const step = t => { const k = Math.min(1, (t - t0) / ms), e = k < .5 ? 2*k*k : 1 - Math.pow(-2*k+2, 2)/2;
                   scrollTo({top: from + (to - from) * e, behavior: 'instant'}); k < 1 ? requestAnimationFrame(step) : done(); };
                 requestAnimationFrame(step); })""",
            [to, seconds * 1000],
        )

    def reveal(self, locator, offset=110, seconds=1.2):
        y = locator.evaluate("e => e.getBoundingClientRect().top + scrollY")
        self.scroll(max(0, int(y - offset)), seconds)


def shot(page, name: str, keep_overlay: bool = False):
    """A clean screenshot for the deck: no pointer, caption or label."""
    toggle = "v => document.querySelectorAll('#ns-cursor,#ns-cap,#ns-tag').forEach(e => e.style.visibility = v)"
    page.evaluate(toggle, "visible" if keep_overlay else "hidden")
    page.screenshot(path=str(SHOTS / f"{name}.jpg"), type="jpeg", quality=88, scale="device")
    page.evaluate(toggle, "visible")


def stamp(t: float) -> str:
    return f"{int(t // 3600):02}:{int(t % 3600 // 60):02}:{int(t % 60):02},{int(t * 1000 % 1000):03}"


def encode(scenes: list[dict]) -> None:
    """One pass: each scene dissolves into the next, and its line starts LEAD seconds in."""
    inputs, graph, cues, clock = [], [], [], 0.0
    for i, s in enumerate(scenes):
        lines = []
        for n, (at, path) in enumerate(s["frames"]):
            until = s["frames"][n + 1][0] if n + 1 < len(s["frames"]) else s["end"]
            lines.append(f"file '{path}'\nduration {max(0.001, until - at):.4f}")
        listing = WORK / f"{s['name']}.txt"
        listing.write_text("\n".join(lines) + f"\nfile '{s['frames'][-1][1]}'")
        inputs += ["-f", "concat", "-safe", "0", "-i", str(listing)]
        s["length"] = s["end"] - s["start"]
        graph.append(f"[{i}:v]fps=30,scale=1920:1080:flags=lanczos,format=yuv420p,settb=AVTB,tpad=stop_mode=clone:stop_duration=1,trim=duration={s['length']:.4f},setpts=PTS-STARTPTS[v{i}]")
    for s in scenes:
        inputs += ["-i", str(s["audio"])]
    last = "v0"
    for i, s in enumerate(scenes):
        s["at"] = clock
        if i:
            graph.append(f"[{last}][v{i}]xfade=transition=fade:duration={FADE}:offset={clock:.4f}[x{i}]")
            last = f"x{i}"
        graph.append(f"[{len(scenes) + i}:a]adelay={int((clock + LEAD) * 1000)}:all=1[a{i}]")
        said = re.split(r"(?<=[.]) ", STORY[s["name"]]["say"])  # one cue a sentence, timed by its length
        begin, total = clock + LEAD, sum(map(len, said))
        for sentence in said:
            end = begin + s["spoken"] * len(sentence) / total
            cues.append(f"{len(cues) + 1}\n{stamp(begin)} --> {stamp(end)}\n{sentence}\n")
            begin = end
        clock += s["length"] - FADE
    length = clock + FADE
    graph.append(f"[{last}]fade=in:d=0.5,fade=out:st={length - 0.7:.3f}:d=0.7[v]")
    graph.append("".join(f"[a{i}]" for i in range(len(scenes))) + f"amix=inputs={len(scenes)}:normalize=0:duration=longest,apad[a]")
    subprocess.run(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join(graph), "-map", "[v]", "-map", "[a]", "-t", f"{length:.3f}",
                    "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-c:a", "aac", "-b:a", "160k", "-ac", "2", "-movflags", "+faststart", str(VIDEO / "north-star-demo.mp4")], check=True)
    (VIDEO / "north-star-demo.srt").write_text("\n".join(cues))
    (VIDEO / "timings.json").write_text(json.dumps([{"scene": s["name"], "start": round(s["at"], 1), "seconds": round(s["length"], 1)} for s in scenes], indent=1) + "\n")
    print(f"video: {length:.1f}s")


def main() -> None:
    SHOTS.mkdir(exist_ok=True)
    VIDEO.mkdir(exist_ok=True)
    agents = seed()
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--force-device-scale-factor=1.5"])
        context = browser.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1.5, color_scheme="light")
        context.add_init_script(OVERLAY)
        page = context.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        film = Film(page)

        def ready():
            page.locator("main h1").first.wait_for()
            page.wait_for_function("() => !document.querySelector('main .skeleton')", timeout=20000)
            page.evaluate("() => document.fonts.ready.then(() => 1)")

        def go(route: str):
            page.goto(f"{BASE}/app#/{route}")
            ready()
            page.evaluate("scrollTo(0, 0)")
            page.wait_for_timeout(400)

        def button(name: str, exact: bool = True):
            return page.get_by_role("button", name=name, exact=exact)

        # 1. title card
        def open_card():
            page.set_content(card_html("The Operating System<br>for AI Agents", "Test them. Fix how they are listed.<br>Hire them, and pay only for work that passes.", "Product demonstration"))
            page.wait_for_timeout(500)

        film.scene("open", lambda: None, open_card)
        shot(page, "title-card")

        # 2. overview
        def overview():
            film.scroll(420, 2.2)
            page.wait_for_timeout(900)
            film.scroll(0, 1.4)

        go("overview")
        shot(page, "overview")
        film.scene("overview", overview)

        # 3. marketplace and comparison
        def market():
            for name in ("Shop Namer", "Flyer Writer"):
                film.click(page.get_by_label("Compare " + name), 500)
            film.click(page.get_by_role("link", name="Compare 2 agents"), 900)
            shot(page, "compare")
            film.scroll(300, 1.5)

        go("marketplace")
        shot(page, "marketplace")
        film.scene("marketplace", market)

        # 4. profile
        def profile():
            page.wait_for_timeout(1000)
            film.scroll(380, 2.0)
            page.wait_for_timeout(1200)
            film.scroll(820, 2.0)

        go("agents/" + agents["Shop Namer"])
        shot(page, "profile")
        film.scene("profile", profile)

        # 5. inspector
        def inspect():
            page.get_by_label("Known agent").select_option(label="Flyer Writer")
            page.wait_for_timeout(900)
            film.click(button("Run evaluation"), 300)
            page.locator(".evidence").wait_for(timeout=40000)
            page.wait_for_timeout(600)
            film.reveal(page.locator(".evidence"), 90)
            page.wait_for_timeout(1000)
            shot(page, "inspector")
            film.reveal(page.locator(".lost").first, 160)

        go("inspector")
        film.scene("inspector", inspect)

        # 6. listing doctor
        def doctor():
            film.click(button("An over-sold listing"), 700)
            film.click(button("Improve my listing"), 300)
            page.locator(".diff").wait_for(timeout=40000)
            page.wait_for_timeout(500)
            film.reveal(page.locator(".diff"), 140)
            page.wait_for_timeout(1400)
            shot(page, "listing-doctor")
            film.scroll(page.evaluate("scrollY") + 420, 2.0)

        go("doctor")
        film.scene("doctor", doctor)

        # 7. broker plan
        def open_broker(budget: int):
            go("broker")
            button("A pop-up shop launch").click()
            page.get_by_label("Show me the plan").set_checked(True)
            page.get_by_label("Budget in credits").fill(str(budget))

        def plan():
            page.wait_for_timeout(700)
            film.click(button("Plan this job"), 300)
            page.get_by_role("heading", name="Approve this plan?").wait_for(timeout=30000)
            page.wait_for_timeout(500)
            film.reveal(page.get_by_role("heading", name="Approve this plan?"), 90)
            page.wait_for_timeout(600)
            shot(page, "approval")

        open_broker(60)
        film.scene("plan", plan)

        # 8. live run
        def run():
            film.click(page.get_by_role("button", name="Approve, up to"), 300)
            page.locator(".flow-node.live").first.wait_for(timeout=20000)
            film.reveal(page.locator(".run .flow"), 110, 0.8)
            page.wait_for_timeout(900)
            shot(page, "execution-live")
            page.get_by_role("heading", name="Receipt").wait_for(timeout=90000)
            page.wait_for_timeout(800)
            film.reveal(page.locator(".run .flow"), 110, 0.8)
            shot(page, "execution-done")

        film.scene("run", run)

        # 9. receipt and ledger
        def receipt():
            film.reveal(page.get_by_role("heading", name="Receipt"), 90)
            page.wait_for_timeout(1500)
            shot(page, "receipt")
            film.click(page.get_by_text("Credit ledger, 6 entries"), 400)
            film.reveal(page.get_by_text("Credit ledger, 6 entries"), 120)
            page.wait_for_timeout(500)
            shot(page, "ledger")

        film.scene("receipt", receipt)

        # 10. rejection
        def reject():
            film.click(button("Reject plan"), 1200)
            film.scroll(0, 1.0)

        def waiting():
            open_broker(40)
            button("Plan this job").click()
            page.get_by_role("heading", name="Approve this plan?").wait_for(timeout=30000)
            film.reveal(button("Reject plan"), 420, 0.1)

        film.scene("reject", reject, waiting)

        # 11. executions and analytics
        def insights():
            page.wait_for_timeout(1300)
            film.click(page.locator('#nav a[href="#/analytics"]'), 600)
            ready()
            shot(page, "analytics")
            film.scroll(420, 1.8)

        go("broker/executions")
        shot(page, "executions")
        film.scene("insights", insights)

        # 12. developers and administration
        def developers():
            page.wait_for_timeout(1000)
            film.scroll(350, 1.6)
            film.click(page.locator('#nav a[href="#/admin"]'), 600)
            ready()
            shot(page, "admin")

        go("developers")
        shot(page, "developers")
        film.scene("developers", developers)

        # 13. close
        def close_card():
            page.set_content(card_html("Test first.<br>Then hire.", "Working today as a demo.<br>Next: production hosting and real marketplace agents.", "github.com/Saurabhkaran11/north-star"))
            page.wait_for_timeout(500)

        film.scene("close", lambda: None, close_card)
        # the cover art of the deck: the orbit alone, on the flat slide colour
        page.set_content(card_html("", "", "").replace('<div class="eyebrow">North Star</div>', "").replace("radial-gradient(circle at 74% 45%,#34362F,#20221F 62%)", "#20221F"))
        page.wait_for_timeout(2500)
        page.screenshot(path=str(SHOTS / "orbit.jpg"), type="jpeg", quality=92, scale="device", clip={"x": 690, "y": 90, "width": 540, "height": 540})
        browser.close()
    assert not errors, errors
    encode(film.scenes)


if __name__ == "__main__":
    main()
