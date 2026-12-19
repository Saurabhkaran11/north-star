"""The public page and the whole workspace, in a real browser, against the real demo server.

Nothing is mocked: the server runs the Inspector, Listing Doctor and Broker as agents with the
offline model and three sample marketplace agents, the same as `scripts/webapp.py --demo`.

    playwright install chromium                         # once
    pytest -q -m browser                                # only these
    NORTHSTAR_SCREENSHOTS=docs/screenshots pytest -q -m browser -k every_page   # also save pictures
"""

from __future__ import annotations

import json
import os
import re
import shutil
import socket
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from tests.test_integration import app, http  # noqa: F401 (the fixture that starts the demo server)

sync_api = pytest.importorskip("playwright.sync_api")
Axe = pytest.importorskip("axe_playwright_python.sync_playwright").Axe
expect = sync_api.expect
pytestmark = [pytest.mark.browser, pytest.mark.integration]

WIDTHS = (1920, 1440, 1280, 1024, 768, 430, 390, 375, 320)
RULES = {"runOnly": ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]}
PAINTED = "() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))"
ROUTES = {
    "overview": "overview", "marketplace": "marketplace", "agents": "agents", "agent": "agents/{namer}", "compare": "compare/{namer},{flyer},{planner}",
    "inspector": "inspector", "inspector-history": "inspector/history", "inspector-compare": "inspector/compare", "inspector-suites": "inspector/suites", "inspector-method": "inspector/method",
    "doctor": "doctor", "doctor-history": "doctor/history", "broker": "broker", "broker-job": "broker/job/{job}", "broker-approval": "broker/job/{waiting}", "broker-receipts": "broker/receipts", "broker-executions": "broker/executions",
    "analytics": "analytics", "developers": "developers", "developers-api": "developers/api", "developers-messages": "developers/messages", "developers-register": "developers/register", "developers-errors": "developers/errors",
    "admin": "admin", "admin-ledger": "admin/ledger", "admin-audit": "admin/audit", "admin-access": "admin/access", "admin-settings": "admin/settings",
}


@pytest.fixture(scope="module")
def site(app):  # noqa: F811
    """The demo server after some real work: tests, a job, a rewrite, and a plan left waiting."""
    base, samples = app["base"], app["data"]["samples"]
    ask = lambda tool, text: http(base + "/api/ask", {"tool": tool, "text": text}, timeout=90)[1]  # noqa: E731
    test = lambda s, prompt: ask("inspector", f"{s['address']}\nclaim: {s['claim']}\nruns: 2\nprompt: {prompt}")  # noqa: E731
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(lambda s: test(s, s["prompt"]), samples["inspector"]))
    need = samples["broker"]["need"]
    with ThreadPoolExecutor(4) as pool:  # none of these depends on another
        pool.submit(test, samples["inspector"][0], "Translate this contract into Finnish")  # off topic, so the score drops
        job = pool.submit(ask, "broker", need + " Budget: 60 credits")
        waiting = pool.submit(ask, "broker", need + " Budget: 40 credits. Ask me first.")
        pool.submit(ask, "doctor", samples["doctor"])
    job, waiting = job.result()["execution_id"], waiting.result()["execution_id"]
    namer, flyer, planner = (s["address"] for s in samples["inspector"])
    ids = {"namer": namer, "flyer": flyer, "planner": planner, "job": job, "waiting": waiting}
    return {"base": base, "routes": {k: v.format(**ids) for k, v in ROUTES.items()}, **ids}


@pytest.fixture(scope="module")
def browser():
    with sync_api.sync_playwright() as p:
        b = p.chromium.launch()
        yield b
        b.close()


@pytest.fixture
def page(browser):
    """A fresh visitor. Any error the page logs fails the test that caused it."""
    context = browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce", permissions=["clipboard-read", "clipboard-write"])
    p, errors = context.new_page(), []
    p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.errors = errors
    yield p
    context.close()
    assert errors == []


def visit(page, site, route):
    page.goto(f"{site['base']}/app#/{route}")
    ready(page)


def ready(page):
    page.locator("main h1").first.wait_for()
    expect(page.locator("main .skeleton")).to_have_count(0, timeout=15000)
    page.evaluate("() => document.fonts.ready.then(() => 1)")
    page.evaluate(PAINTED)


def problems(page, within=None) -> list[str]:
    found = Axe().run(page, context=within, options=RULES).response["violations"]
    return [f"{v['id']}: {v['nodes'][0]['html'][:160]}" for v in found]


def overflow(page) -> int:
    page.evaluate(PAINTED)
    return page.evaluate("() => document.documentElement.scrollWidth - innerWidth")


def spilled(page) -> list[str]:
    """Table text that runs out of its own cell, over its neighbour."""
    return page.evaluate("""() => [...document.querySelectorAll('main td, main th')].filter(c => {
      const text = document.createRange(); text.selectNodeContents(c); const t = text.getBoundingClientRect(), box = c.getBoundingClientRect();
      return t.width && (t.right > box.right + 1 || t.left < box.left - 1); }).map(c => c.textContent.slice(0, 60))""")


def picture(page, name):
    if folder := os.environ.get("NORTHSTAR_SCREENSHOTS"):
        Path(folder).mkdir(parents=True, exist_ok=True)
        page.evaluate("() => scrollTo(0, 0)")
        page.evaluate(PAINTED)
        page.screenshot(path=f"{folder}/{name}.jpg", type="jpeg", quality=72, full_page=True)


# ---------------------------------------------------------------- every page
@pytest.mark.parametrize("name", ROUTES)
def test_every_page_is_accessible_and_fits_every_width(page, site, name):
    visit(page, site, site["routes"][name])
    assert spilled(page) == []
    broken = page.evaluate("() => [...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.src)")
    assert broken == []
    for theme in ("light", "dark"):
        page.evaluate("t => { document.documentElement.dataset.theme = t }", theme)
        page.evaluate(PAINTED)
        assert problems(page) == [], theme
        picture(page, f"{name}-desktop" + ("-dark" if theme == "dark" else ""))
    page.evaluate("() => { document.documentElement.dataset.theme = 'light' }")
    for width in WIDTHS:
        page.set_viewport_size({"width": width, "height": 844})
        assert overflow(page) <= 0, width
        if width == 390:
            page.reload()  # as it opens on a phone, not as a shrunken desktop
            ready(page)
            assert overflow(page) <= 0 and spilled(page) == []
            assert problems(page) == [], "phone"
            picture(page, f"{name}-mobile")
            page.evaluate("() => { document.documentElement.dataset.theme = 'dark' }")
            assert problems(page) == [], "phone, dark"
            picture(page, f"{name}-mobile-dark")
            page.evaluate("() => { document.documentElement.dataset.theme = 'light' }")


WATCH = """() => {
  window.__did = 0;
  new MutationObserver(list => { if (list.some(m => !m.target.closest?.('time'))) window.__did++; }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  addEventListener('hashchange', () => window.__did++); window.print = () => window.__did++;
  document.addEventListener('click', e => { if (e.target.closest('a[download]')) window.__did++; }, true);
}"""


@pytest.mark.parametrize("name", [n for n in ROUTES if n != "broker-approval"])
def test_no_button_is_dead(page, site, name):
    """Press each differently named button on a fresh page: something has to happen."""
    visit(page, site, site["routes"][name])
    label = "b => (b.getAttribute('aria-label') || b.textContent).trim()"
    names = page.locator("main button:visible:enabled").evaluate_all(f"all => [...new Set(all.map({label}))]")
    for wanted in names:
        page.goto("about:blank")
        visit(page, site, site["routes"][name])
        handles = page.locator("main button:visible:enabled").element_handles()
        button = next(h for h in handles if h.evaluate(label) == wanted)
        button.scroll_into_view_if_needed()
        page.evaluate(WATCH)
        button.click()
        try:
            page.wait_for_function("() => window.__did > 0", timeout=3000)
        except sync_api.TimeoutError:
            pytest.fail(f"nothing happens when {wanted!r} is pressed")


def test_no_link_is_broken(page, site):
    """Every address any page links to opens, inside the app and out of it."""
    targets: dict[str, str] = {}
    for route in (None, *site["routes"].values()):
        if route is None:
            page.goto(site["base"] + "/")
            page.locator("#dev-code .code").first.wait_for()
        else:
            visit(page, site, route)
        for href in page.locator("a[href]").evaluate_all("all => all.map(a => a.href)"):
            targets.setdefault(href, route or "/")
    for href, source in targets.items():
        assert href.startswith(site["base"]), f"{source} links outside: {href}"
        path, _, anchor = href.removeprefix(site["base"]).partition("#")
        if anchor.startswith("/"):
            assert path == "/app", f"{source}: {href}"
            page.goto(href)
            ready(page)
            headings = " ".join(page.locator("main :is(h1, h2)").all_inner_texts())
            assert not re.search("not here|no such|not found|unknown", headings, re.I), f"{source} links to a missing page: {href}"
        elif anchor and path == "/":
            page.goto(site["base"] + "/")
            assert page.locator(f"[id='{anchor}']").count() == 1, f"{source}: {href}"
        else:
            assert page.request.get(href).ok, f"{source}: {href}"


# ---------------------------------------------------------------- the public page
@pytest.mark.parametrize("theme", ["light", "dark"])
def test_landing_is_accessible_and_fits_every_width(page, site, theme):
    page.emulate_media(color_scheme=theme)
    page.goto(site["base"] + "/")
    page.locator("#run-graph .flow").wait_for()
    for width in WIDTHS:
        page.set_viewport_size({"width": width, "height": 844})
        assert overflow(page) <= 0, width
        if width in (1440, 390):
            assert problems(page) == [], width
            picture(page, ("landing-desktop" if width == 1440 else "landing-mobile") + ("-dark" if theme == "dark" else ""))


def test_landing_sections_navigation_and_actions(page, site):
    page.goto(site["base"] + "/")
    assert "The Operating System for AI Agents" in page.title() and "The Operating System for AI Agents" in page.locator("footer").inner_text()
    for section in ("product", "how", "marketplace", "inspector", "broker", "solutions", "developers"):
        assert page.locator(f"#{section} h2").count() >= 1, section
    page.locator(".nav").get_by_role("link", name="Product").click()
    expect(page.locator("#product-title")).to_be_in_viewport()
    hero = page.locator(".hero")
    assert hero.get_by_role("link", name="Explore Marketplace").get_attribute("href") == "/app#/marketplace"
    assert hero.get_by_role("link", name="Explore Platform").get_attribute("href") == "/app"
    for tab in ("Evaluate", "Orchestrate", "Discover"):
        page.get_by_role("tab", name=tab).click()
        expect(page.locator(f"#p-{tab.lower()}")).to_be_visible()
    page.get_by_role("button", name="Replay the run").click()
    expect(page.locator("#run-steps")).to_contain_text("Finished", timeout=30000)
    for name in ("Marketplace", "Inspector", "Listing Doctor", "Broker", "Documentation", "API reference", "Scoring method"):
        assert page.locator("footer").get_by_role("link", name=name, exact=True).count() == 1, name
    hero.get_by_role("link", name="Explore Marketplace").click()
    expect(page.locator("main h1")).to_have_text("Marketplace")


def test_landing_menu_on_a_phone(page, site):
    page.set_viewport_size({"width": 390, "height": 844})
    page.goto(site["base"] + "/")
    menu = page.locator("#nav-toggle")
    expect(page.locator("#nav-links")).to_be_hidden()
    menu.click()
    expect(menu).to_have_attribute("aria-expanded", "true")
    page.locator("#nav-links").get_by_role("link", name="Solutions").click()
    expect(page.locator("#solutions-title")).to_be_in_viewport()


def test_old_workspace_links_still_open(page, site):
    page.goto(site["base"] + "/#/marketplace")
    page.wait_for_url("**/app#/marketplace")
    expect(page.locator("main h1")).to_have_text("Marketplace")


# ---------------------------------------------------------------- the shell
def test_sidebar_shortcuts_and_collapse(page, site):
    visit(page, site, "overview")
    for link in ("Marketplace", "Agents", "Inspector", "Listing Doctor", "Broker", "Analytics", "Developer Portal", "Administration", "Overview"):
        page.locator("#nav").get_by_role("link", name=link).click()
        expect(page.locator("main h1")).to_have_text(link)
        expect(page.locator("#nav [aria-current=page]")).to_contain_text(link)
    page.keyboard.press("g")
    page.keyboard.press("b")
    expect(page.locator("main h1")).to_have_text("Broker")
    page.locator("#collapse").click()
    page.reload()
    ready(page)
    assert page.locator(".shell.collapsed").count() == 1


def test_search_finds_agents_pages_and_actions(page, site):
    visit(page, site, "overview")
    page.keyboard.press("Control+k")
    page.locator("dialog.palette input").fill("flyer")
    page.keyboard.press("Enter")
    expect(page.locator("main h1")).to_have_text("Flyer Writer")
    page.keyboard.press("/")
    page.locator("dialog.palette input").fill("theme dark")
    page.keyboard.press("Enter")
    expect(page.locator("html")).to_have_attribute("data-theme", "dark")


def test_theme_is_remembered_and_menus_return_focus(page, site):
    visit(page, site, "overview")
    page.locator("#theme").click()
    page.locator("#theme-pop [data-theme-choice=dark]").click()
    page.reload()
    ready(page)
    expect(page.locator("html")).to_have_attribute("data-theme", "dark")
    for menu in ("theme", "help", "bell", "account"):
        page.locator(f"#{menu}").click()
        expect(page.locator(f"#{menu}-pop")).to_be_visible()
        assert problems(page, f"#{menu}-pop") == [], menu
        page.keyboard.press("Escape")
        assert page.evaluate("() => document.activeElement.id") == menu


def test_drawer_on_a_phone(page, site):
    page.set_viewport_size({"width": 390, "height": 844})
    visit(page, site, "overview")
    page.locator("#menu").click()
    assert page.evaluate("() => document.querySelector('.main').inert")  # the page behind cannot be reached
    page.keyboard.press("Escape")
    assert page.evaluate("() => document.activeElement.id") == "menu"
    page.locator("#menu").click()
    page.locator("#nav").get_by_role("link", name="Broker").click()
    expect(page.locator("main h1")).to_have_text("Broker")


@pytest.mark.parametrize("route", ["inspector-history", "broker-executions", "developers", "marketplace"])
def test_keyboard_focus_is_never_hidden(page, site, route):
    page.set_viewport_size({"width": 1280, "height": 700})
    visit(page, site, site["routes"][route])
    seen = set()
    for _ in range(90):
        page.keyboard.press("Tab")
        page.evaluate(PAINTED)
        at = page.evaluate("""() => { const e = document.activeElement; if (!e || e === document.body) return null;
          const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + Math.min(r.width / 2, 20), r.top + r.height / 2);
          const own = [...(e.labels || [])].some(l => l.contains(t));
          return [e.dataset.seen ||= Math.random(), !!t && (e.contains(t) || t.contains(e) || own), e.outerHTML.slice(0, 140)]; }""")
        if at is None or at[0] in seen:
            break
        seen.add(at[0])
        assert at[1], f"covered while focused: {at[2]}"
    assert len(seen) > 15


# ---------------------------------------------------------------- marketplace and agents
def test_marketplace_filters_sorting_and_comparison(page, site):
    visit(page, site, "marketplace")
    cards = page.locator(".agent-card")
    expect(cards).to_have_count(3)
    page.locator("#flt-price").fill("20")
    expect(cards).to_have_count(2)
    page.locator("#flt-price").fill("")
    page.locator("#flt-q").fill("omar flyer")
    expect(cards).to_have_count(1)
    page.locator("#flt-q").fill("nothing like this")
    expect(page.get_by_text("No agent matches")).to_be_visible()
    page.locator("#flt-q").fill("")
    page.get_by_label("Did not deliver").check()
    expect(cards).to_have_count(1)
    page.get_by_label("Did not deliver").uncheck()
    page.locator("#flt-sort").select_option("name")
    expect(cards.first).to_contain_text("Flyer Writer")
    for name in ("Shop Namer", "Flyer Writer"):
        page.get_by_label("Compare " + name).check()
    page.get_by_role("link", name="Compare 2 agents").click()
    expect(page.locator("main h1")).to_have_text("Compare agents")
    expect(page.locator("main table")).to_contain_text("Median reply")


def test_agent_profile_separates_claims_from_results(page, site):
    visit(page, site, site["routes"]["agent"])
    expect(page.locator("main h1")).to_have_text("Shop Namer")
    body = page.locator("main")
    for words in ("Stated by the creator", "Measured by the Inspector", "Language model's opinion", "Translate this contract into Finnish"):
        expect(body).to_contain_text(words)


# ---------------------------------------------------------------- Inspector
def test_inspector_validates_runs_explains_and_compares(page, site):
    visit(page, site, "inspector")
    page.get_by_role("button", name="Run evaluation").click()
    expect(page.locator("[aria-invalid=true]")).to_have_count(3)
    page.get_by_label("Known agent").select_option(label="Shop Namer")
    expect(page.get_by_label("Agent address")).to_have_value(site["namer"])
    page.get_by_role("textbox", name="Test message").fill("Translate this contract into Finnish")
    page.get_by_label("Times to send it").select_option("1")
    expect(page.get_by_text("This sends 1 message to the agent")).to_be_visible()
    page.get_by_role("button", name="Run evaluation").click()
    expect(page.locator(".evidence")).to_be_visible(timeout=30000)
    expect(page.locator(".lost")).to_contain_text("Quality, 40 lost")
    with page.expect_download() as got:
        page.get_by_role("button", name="Export data (JSON)").click()
    card = json.loads(Path(got.value.path()).read_text())
    assert (card.get("scorecard") or card)["address"] == site["namer"]
    page.get_by_role("link", name="Compare the two").click()
    expect(page.locator("main table")).to_contain_text("Worse by")


def test_inspector_names_a_regression(page, site):
    visit(page, site, "inspector/compare")
    tests = page.locator("#cmp-cmpA option").evaluate_all("all => all.map(o => [o.value, o.textContent])")
    best = next(v for v, words in tests if "scored 100" in words)
    page.locator("#cmp-cmpA").select_option(best)
    expect(page.locator(".note-warn")).to_contain_text("Regression in quality")


def test_saved_suites_fill_the_form(page, site):
    visit(page, site, "inspector")
    page.get_by_label("Known agent").select_option(label="Flyer Writer")
    page.get_by_role("button", name="Save as suite").click()
    page.get_by_label("Suite name").fill("Flyers")
    page.get_by_role("button", name="Save suite").click()
    expect(page.get_by_label("Saved suite")).to_be_visible()
    visit(page, site, "inspector/suites")
    expect(page.locator("main")).to_contain_text("Flyers")


# ---------------------------------------------------------------- Listing Doctor
def test_listing_doctor_shows_what_changed_and_keeps_history(page, site):
    visit(page, site, "doctor")
    page.get_by_role("button", name="Improve my listing").click()
    expect(page.locator("[aria-invalid=true]")).to_have_count(1)
    page.get_by_role("button", name="An over-sold listing").click()
    page.get_by_role("button", name="Improve my listing").click()
    expect(page.locator(".diff")).to_be_visible(timeout=30000)
    expect(page.locator(".diff del")).to_contain_text("business")  # a word the rewrite dropped
    result = page.get_by_role("region", name="Suggested listing")
    for words in ("What changed, and why", "Claim by claim", "Cannot be tested", "nothing to approve or roll back"):
        expect(result).to_contain_text(words)
    result.get_by_role("button", name="Copy suggested listing").click()
    assert site["namer"] in page.evaluate("() => navigator.clipboard.readText()")  # the facts survive the rewrite
    visit(page, site, "doctor/history")
    page.get_by_role("button", name="Open the rewrite").first.click()
    expect(page.locator("dialog.drawer .diff")).to_be_visible()


# ---------------------------------------------------------------- Broker
def start_job(page, site, *, budget, review):
    visit(page, site, "broker")
    page.get_by_role("button", name="A pop-up shop launch").click()
    page.get_by_label("Show me the plan").set_checked(review)
    page.get_by_label("Budget in credits").fill(str(budget))  # then straight to the button, as a person would
    page.get_by_role("button", name="Plan this job" if review else "Hire agents").click()
    page.wait_for_url("**/job/**")
    expect(page.locator(".run .flow")).to_be_visible()


def test_broker_plan_approval_run_and_receipt(page, site):
    start_job(page, site, budget=60, review=True)
    expect(page.get_by_role("heading", name="Approve this plan?")).to_be_visible(timeout=20000)
    expect(page.locator(".flow-node", has_text="Not hired yet")).to_have_count(3)
    expect(page.locator(".stages .now")).to_contain_text("Awaiting approval")
    page.get_by_role("button", name=re.compile("^Approve")).click()
    expect(page.locator(".flow-node.live").first).to_be_visible(timeout=15000)  # seen while it is happening
    page.reload()  # and it carries on without the page
    expect(page.get_by_role("heading", name="Receipt")).to_be_visible(timeout=60000)
    expect(page.locator(".run")).to_contain_text("Partly delivered")
    expect(page.locator(".flow-node.bad")).to_have_count(2)
    expect(page.locator(".receipt .total")).to_contain_text("10 of 60")
    expect(page.locator(".tally").first).to_contain_text("10")
    page.get_by_text("Credit ledger, 6 entries").click()
    expect(page.get_by_role("region", name="Credit ledger for this job")).to_contain_text("Given back")


def test_broker_plan_can_be_rejected(page, site):
    start_job(page, site, budget=40, review=True)
    page.get_by_role("button", name="Reject plan").click()
    expect(page.locator(".stages")).to_contain_text("Plan rejected", timeout=15000)
    expect(page.locator(".flow-node", has_text="Not hired")).to_have_count(2)


def test_broker_job_can_be_cancelled(page, site):
    start_job(page, site, budget=60, review=False)
    page.get_by_role("button", name="Cancel job").click()
    page.get_by_role("button", name="Cancel the job").click()
    expect(page.locator(".stages")).to_contain_text("Cancelled", timeout=20000)


def test_a_job_that_does_not_exist_says_so(page, site):
    page.goto(site["base"] + "/app#/broker/job/x_missing")
    expect(page.get_by_role("heading", name="This job is not here")).to_be_visible()
    assert len(page.errors) == 1 and "404" in page.errors[0]  # the browser logs the answer itself
    page.errors.clear()


def test_a_refused_server_is_explained_not_hidden(page, site):
    """The only intercepted request in this file: the demo cannot be made to fail on demand."""
    page.route("**/api/executions", lambda r: r.fulfill(status=503, content_type="application/json", body='{"ok": false, "reply": "Storage is down."}'))
    page.goto(site["base"] + "/app#/broker/executions")
    expect(page.locator("main .state-error")).to_be_visible()
    assert page.errors and all("503" in e for e in page.errors)
    page.errors.clear()


# ---------------------------------------------------------------- analytics, developers, administration
def test_analytics_filters_and_drills_down(page, site):
    visit(page, site, "analytics")
    started = page.locator(".metric dd").first
    everything = int(started.inner_text())
    page.get_by_label("Tool", exact=True).select_option(label="Listing Doctor")
    expect(started).not_to_have_text(str(everything))
    page.get_by_label("Tool", exact=True).select_option(label="All")
    page.get_by_label("Agent tested or hired").select_option(label="Week Planner")
    expect(page.get_by_role("region", name="Agent performance").locator("tbody tr")).to_have_count(1)
    page.get_by_label("Runs over time").first.focus()
    page.keyboard.press("End")
    page.keyboard.press("Enter")
    expect(page.get_by_text("Only runs started from")).to_be_visible()


def copied(page, language):
    page.get_by_role("tab", name=language).click()
    page.get_by_role("button", name="Copy", exact=True).first.click()
    return page.evaluate("() => navigator.clipboard.readText()")


def test_developer_examples_run_as_copied(page, site, tmp_path):
    visit(page, site, "developers")
    python, script = copied(page, "Python"), tmp_path / "example.mjs"
    script.write_text(copied(page, "JavaScript"))
    runs = [[sys.executable, "-c", python]] + ([["node", str(script)]] if shutil.which("node") else [])
    for command in runs:
        done = subprocess.run(command, capture_output=True, text=True, timeout=90)
        assert done.returncode == 0 and "succeeded" in done.stdout and "Receipt" in done.stdout, done.stderr[-400:]
    visit(page, site, "developers/register")
    page.get_by_role("button", name="Copy", exact=True).first.click()
    agent = page.evaluate("() => navigator.clipboard.readText()").replace("agent.run()", "pass")  # everything but going online
    done = subprocess.run([sys.executable, "-c", agent], capture_output=True, text=True, timeout=90, cwd=tmp_path)
    assert done.returncode == 0 and "agent1q" in done.stdout, done.stderr[-400:]


def test_administration_shows_the_real_state(page, site):
    visit(page, site, "admin")
    expect(page.locator(".health")).to_contain_text("Reachable")
    page.get_by_role("link", name="Settings").click()
    expect(page.locator("main")).to_contain_text("Offline stand-in, no model is called")
    page.get_by_role("link", name="Credit ledger").click()
    expect(page.get_by_role("region", name="Credit ledger")).to_contain_text("Given back")
    page.get_by_role("link", name="Audit log").click()
    page.get_by_label("Search the audit log").fill("web.ask")
    expect(page.get_by_role("region", name="Audit log").locator("tbody tr").first).to_contain_text("web.ask")


# ---------------------------------------------------------------- the hosted demo
def test_the_hosted_demo_serves_both_pages_and_finishes_a_job(page, tmp_path):
    """The same pages from api/index.py, where work finishes inside the request."""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    code = f"import sys; sys.path.insert(0, 'api'); import index; from http.server import ThreadingHTTPServer as S; S(('127.0.0.1', {port}), index.handler).serve_forever()"
    env = {k: v for k, v in os.environ.items() if k not in ("ANTHROPIC_API_KEY", "NORTHSTAR_DATABASE_URL")}
    process = subprocess.Popen([sys.executable, "-c", code], cwd=Path(__file__).resolve().parent.parent, env={**env, "NORTHSTAR_DATA_DIR": str(tmp_path), "NORTHSTAR_FAKE_LLM": "1"}, stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:
                socket.create_connection(("127.0.0.1", port), timeout=1).close()
                break
            except OSError:
                page.wait_for_timeout(200)
        hosted = {"base": f"http://127.0.0.1:{port}"}
        page.goto(hosted["base"] + "/")
        expect(page.locator("#hero-title")).to_be_visible()
        start_job(page, hosted, budget=60, review=False)
        expect(page.get_by_role("heading", name="Receipt")).to_be_visible(timeout=30000)
        assert page.locator("#nav").get_by_role("link", name="Administration").count() == 0  # visitors are not administrators
    finally:
        process.terminate()
        process.wait(timeout=20)
