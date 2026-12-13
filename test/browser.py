"""Repeatable UI smoke test. Run with a running local app and Python Playwright/Chromium."""
import os
from playwright.sync_api import sync_playwright, expect

origin = os.environ.get("FP_ORIGIN", "http://localhost:8080")
with sync_playwright() as pw:
    chrome = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM") or None, args=["--no-sandbox"])
    host = chrome.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    guest = chrome.new_context(viewport={"width": 320, "height": 750}, is_mobile=True, has_touch=True)
    errors = []
    a, b = host.new_page(), guest.new_page()
    for page in [a, b]:
        page.on("pageerror", lambda e: errors.append(str(e)))
    a.goto(origin)
    expect(a.locator("h1")).to_contain_text("Wie gut kennt")
    if os.environ.get("FP_SCREENSHOTS"):
        a.screenshot(path=os.path.join(os.environ["FP_SCREENSHOTS"],"fp-home.png"))
    a.get_by_label("Dein Name").fill("Alex")
    a.get_by_label("Name des Raums").fill("Spiel am Küchentisch")
    a.get_by_role("button", name="Raum eröffnen").click()
    expect(a.get_by_role("heading",name="Spiel am Küchentisch")).to_be_visible()
    b.goto(a.url)
    b.get_by_label("Dein Name").fill("Bo")
    b.get_by_role("button",name="Mitspielen").click()
    expect(a.get_by_text("Bo",exact=True)).to_be_visible()
    a.get_by_text("Eigene Frage hinzufügen",exact=False).click()
    a.get_by_label("Frage",exact=True).fill("Abend am See?")
    a.get_by_label("Links",exact=True).fill("Spazieren")
    a.get_by_label("Rechts",exact=True).fill("Lesen")
    a.get_by_role("button",name="Frage für diesen Raum speichern").click()
    expect(a.get_by_text("Eigene Frage hinzufügen (1)")).to_be_visible()
    a.get_by_role("button",name="Runde starten").click()
    expect(b.get_by_text("Was würde Alex wählen?")).to_be_visible()
    for page in [a,b]:
        expect(page.locator(".choice")).to_have_count(2)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    if os.environ.get("FP_SCREENSHOTS"):
        a.screenshot(path=os.path.join(os.environ["FP_SCREENSHOTS"],"fp-round.png"))
    b.locator(".choice").first.click()
    b.reload()
    expect(b.get_by_text("Ebene 2 / 3")).to_be_visible()
    b.get_by_role("button",name="Letzte Wahl ändern").click()
    expect(b.get_by_text("Ebene 1 / 3")).to_be_visible()
    for page in [a,b]:
        for _ in range(3):
            page.locator(".choice").first.click()
        page.get_by_role("button",name="Pfad einloggen").click()
    expect(a.get_by_role("heading",name="Auflösung")).to_be_visible()
    expect(b.get_by_text("Genauer Pfad")).to_be_visible()
    expect(b.get_by_text("6 Pkt.",exact=True)).to_have_count(2)
    a.get_by_role("button",name="Nächste Runde").click()
    expect(b.get_by_text("Du bist im Fokus. Antworte für dich.")).to_be_visible()
    assert a.evaluate("navigator.serviceWorker.ready.then(r => Boolean(r.active))")
    assert not errors, errors
    chrome.close()
    print("Zwei mobile Browserprofile: vollständige Runde, Reload, Rückgängig, Punkte, Rotation und PWA-Shell OK.")
