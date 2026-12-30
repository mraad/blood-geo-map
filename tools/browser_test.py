"""Usage: uv run tools/browser_test.py [PICTURES.png]   Uses the page in Chrome as a person does, and fails on any error. Needs web/data/."""
# /// script
# requires-python = ">=3.12"
# dependencies = ["playwright"]
# ///
import re, sys, threading
from playwright.sync_api import sync_playwright

from serve import server as make_server

server = make_server(0)
threading.Thread(target=server.serve_forever, daemon=True).start()
problems = []
with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", args=["--use-angle=metal"] if sys.platform == "darwin" else [])
    page = browser.new_page(viewport={"width": 1440, "height": 860})
    page.set_default_timeout(15000)
    page.on("console", lambda m: problems.append(f"{m.type}: {m.text}") if m.type in ("error", "warning") else None)
    if "--requests" in sys.argv:
        page.on("request", lambda r: print(r.method, r.url.split("/")[-1], r.headers.get("range")) if "parquet" in r.url else None)
    page.on("pageerror", lambda e: problems.append(f"page: {e}"))
    shots = next((a for a in sys.argv[1:] if a.endswith(".png")), None)

    def shot(name):
        if shots: page.screenshot(path=shots.replace(".png", f"-{name}.png"))

    def press(role, name):
        """Clicks where a person does: Blood draws the control on a canvas, and the button in the page only gives its place."""
        node = page.get_by_role(role, name=name, exact=True).first
        node.wait_for(state="attached")
        node.evaluate("n => n.scrollIntoView({ block: 'nearest' })")
        page.wait_for_timeout(100)
        b = node.bounding_box()
        page.mouse.click(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
        page.wait_for_timeout(400)

    state = """() => { const [z, p] = document.querySelector('arcgis-map').view.map.layers.toArray()
        return { zones: z.visible, points: p.visible, count: p.count, found: p.found?.length ?? 0,
                 inside: p.found?.reduce((n, z) => n + (z !== 0xffffffff), 0) ?? 0 } }"""
    try:
        page.goto(f"http://127.0.0.1:{server.server_port}/")
        page.get_by_role("button", name="Open the map").wait_for(state="attached")
        page.wait_for_function("() => document.querySelector('arcgis-map')?.view?.map?.layers?.at(1)?.points")
        layer = page.evaluate("""async () => {
            const v = document.querySelector('arcgis-map').view, zones = v.map.layers.at(0)
            const lv = await v.whenLayerView(zones)
            for (let i = 0; i < 300 && (v.updating || lv.updating); i++) await new Promise(r => setTimeout(r, 100))
            const q = zones.createQuery()
            q.where = "TZID = 'Europe/Oslo'"
            q.returnGeometry = true
            const { features: [oslo] } = await zones.queryFeatures(q)
            return { zones: await zones.queryFeatureCount(), rings: oslo.geometry?.rings.length ?? 0 }
        }""")
        print(layer)
        # A layer without shapes still counts its rows.
        assert layer["zones"] == 418 and layer["rings"] > 0
        shot("splash")
        press("button", "Open the map")
        assert not page.evaluate("() => document.body.classList.contains('intro')")
        # Browser extensions add elements to the body. For the rest of the test there is one at each end.
        page.evaluate("() => { document.body.prepend(document.createElement('div')); document.body.append(document.createElement('div')) }")
        page.wait_for_timeout(300)
        box = page.locator("arcgis-map").bounding_box()
        assert box == {"x": 320, "y": 0, "width": 1120, "height": 860}, box
        shot("start")
        box = page.locator("arcgis-map").bounding_box()
        page.mouse.move(box["x"] + box["width"] / 2 + 30, box["y"] + box["height"] / 2)
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        for label, count, inside in (("100,000", 100_000, 34_360), ("500,000", 500_000, 171_673), ("1,000,000", 1_000_000, 343_262)):
            press("button", label)
            now = page.evaluate(state)
            assert now["count"] == count and now["found"] == 0, now
            press("button", "Find time zones")
            page.wait_for_function("() => document.querySelector('arcgis-map').view.map.layers.at(1).found")
            page.wait_for_timeout(400)
            now = page.evaluate(state)
            print(now)
            assert now["found"] == count and abs(now["inside"] - inside) <= 1, now
            shot(label.replace(",", ""))
        press("switch", "Points")
        assert page.evaluate(state)["points"] is False
        press("switch", "Points")
        press("button", "Clear")
        now = page.evaluate(state)
        assert now["count"] == 0 and now["found"] == 0, now
        shot("clear")
        press("button", "About this map")
        assert page.evaluate("() => document.body.classList.contains('intro')")
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        assert not page.evaluate("() => document.body.classList.contains('intro')")
        page.set_viewport_size({"width": 390, "height": 844})
        page.wait_for_timeout(800)
        shot("phone")
        press("button", "About this map")
        assert page.evaluate("() => document.body.classList.contains('intro')")
        shot("phone-splash")
        press("button", "Open the map")
        assert not page.evaluate("() => document.body.classList.contains('intro')")
    finally:
        print("\n".join(problems[:15]) or "no errors or warnings")
        print("page error box:", page.locator("#error").inner_text() if page.locator("#error").is_visible() else "none")
        browser.close()
sys.exit(1 if problems else 0)
