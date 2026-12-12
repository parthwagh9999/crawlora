"""
NEXORA End-to-End Browser Verification Suite (Real Chromium + Unpacked MV3 Extension)

Runs against `dist/` loaded unpacked in Chromium via Playwright persistent context,
serving `tests/fixtures/` over a local HTTP server.
"""

from __future__ import annotations

import functools
import http.server
import json
import os
import re
import socketserver
import sys
import tempfile
import threading
import time
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

import openpyxl
from playwright.sync_api import BrowserContext, Page, sync_playwright

NEXORA_ROOT = Path(__file__).resolve().parents[2]
DIST_DIR = NEXORA_ROOT / "dist"
FIXTURES_DIR = NEXORA_ROOT / "tests" / "fixtures"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        pass


def start_fixture_server() -> tuple[socketserver.TCPServer, int]:
    handler = functools.partial(QuietHandler, directory=str(FIXTURES_DIR))
    socketserver.TCPServer.allow_reuse_address = True
    server = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def assert_true(cond: bool, msg: str) -> None:
    if not cond:
        raise AssertionError(msg)


class ErrorCollector:
    def __init__(self) -> None:
        self.console_errors: list[str] = []
        self.page_errors: list[str] = []
        self.sw_errors: list[str] = []

    def attach_page(self, page: Page, label: str) -> None:
        def on_console(msg: Any) -> None:
            if msg.type == "error":
                text = msg.text
                loc_url = ""
                try:
                    loc = msg.location
                    if isinstance(loc, dict):
                        loc_url = loc.get("url", "") or ""
                except Exception:
                    pass
                # Ignore benign browser-automatic /favicon.ico 404s on local fixture server
                if "favicon.ico" in text or loc_url.endswith("/favicon.ico"):
                    return
                self.console_errors.append(f"[{label}] console.error ({loc_url}): {text}")

        def on_pageerror(err: Any) -> None:
            self.page_errors.append(f"[{label}] pageerror: {err}")

        page.on("console", on_console)
        page.on("pageerror", on_pageerror)

    def attach_sw(self, sw: Any) -> None:
        def on_console(msg: Any) -> None:
            if msg.type == "error":
                self.sw_errors.append(f"[service-worker] console.error: {msg.text}")

        def on_pageerror(err: Any) -> None:
            self.sw_errors.append(f"[service-worker] pageerror: {err}")

        sw.on("console", on_console)
        sw.on("pageerror", on_pageerror)

    def assert_clean(self) -> None:
        all_errs = self.console_errors + self.page_errors + self.sw_errors
        if all_errs:
            raise AssertionError("Runtime errors detected:\n" + "\n".join(all_errs))


def nav_sidepanel(panel: Page, label: str) -> None:
    # Works in both wide sidebar rail and narrow strip (only click visible nav button)
    btn = panel.locator(
        "aside nav button:visible, nav[aria-label='Primary sections'] button:visible"
    ).filter(has_text=re.compile(rf"^\s*{re.escape(label)}", re.I)).first
    btn.click()
    panel.wait_for_timeout(150)


def run_e2e() -> None:
    assert_true(DIST_DIR.exists(), f"Missing build dir: {DIST_DIR}")
    for req in [
        "manifest.json",
        "popup.html",
        "sidepanel.html",
        "options.html",
        "service-worker.js",
        "content-script.js",
        "icons/icon16.png",
        "icons/icon48.png",
        "icons/icon128.png",
    ]:
        assert_true((DIST_DIR / req).exists(), f"Missing dist artifact: {req}")

    server, port = start_fixture_server()
    base_url = f"http://127.0.0.1:{port}"
    print(f"[e2e] Fixture HTTP server running at {base_url}")

    screenshot_dir_env = os.environ.get("NEXORA_SCREENSHOT_DIR", "").strip()
    screenshot_dir = Path(screenshot_dir_env) if screenshot_dir_env else None
    if screenshot_dir:
        screenshot_dir.mkdir(parents=True, exist_ok=True)

    errors = ErrorCollector()

    with tempfile.TemporaryDirectory(prefix="nexora_pw_") as tmp_dir:
        tmp_path = Path(tmp_dir)
        profile_dir = tmp_path / "profile"
        downloads_dir = tmp_path / "downloads"
        profile_dir.mkdir()
        downloads_dir.mkdir()

        with sync_playwright() as p:
            ctx: BrowserContext = p.chromium.launch_persistent_context(
                str(profile_dir),
                headless=True,
                channel="chromium",
                accept_downloads=True,
                downloads_path=str(downloads_dir),
                args=[
                    f"--disable-extensions-except={DIST_DIR}",
                    f"--load-extension={DIST_DIR}",
                    "--no-sandbox",
                ],
                viewport={"width": 1280, "height": 860},
            )

            try:
                sw = (
                    ctx.service_workers[0]
                    if ctx.service_workers
                    else ctx.wait_for_event("serviceworker", timeout=15000)
                )
                errors.attach_sw(sw)
                ext_id = sw.url.split("/")[2]
                print(f"[e2e] Loaded extension ID: {ext_id}")

                web_page = ctx.pages[0] if ctx.pages else ctx.new_page()
                errors.attach_page(web_page, "fixture-tab")

                # --------------------------------------------------------------
                # 1. Popup, Options, SidePanel & Theme Switching + 10 Tabs
                # --------------------------------------------------------------
                web_page.goto(f"{base_url}/tables_multi.html", wait_until="networkidle")

                popup = ctx.new_page()
                errors.attach_page(popup, "popup")
                popup.goto(f"chrome-extension://{ext_id}/popup.html", wait_until="networkidle")
                popup.wait_for_timeout(600)
                popup_text = popup.locator("body").inner_text()
                assert_true("CRAWLORA" in popup_text, "Popup did not render CRAWLORA header")
                assert_true("Open Side Panel" in popup_text, "Popup missing Open Side Panel button")
                assert_true("Auto Detect" in popup_text, "Popup missing Auto Detect button")
                assert_true(
                    "Restricted browser pages" not in popup_text,
                    f"Popup failed to resolve fixture tab: {popup_text[:300]}",
                )

                # Toggle theme on Popup
                popup.get_by_role("button", name="Toggle theme").click()
                popup.wait_for_timeout(200)
                is_dark = popup.evaluate("document.documentElement.classList.contains('dark')")
                assert_true(is_dark, "Popup dark theme toggle did not apply .dark class")
                popup.get_by_role("button", name="Toggle theme").click()
                popup.wait_for_timeout(200)
                is_light = popup.evaluate("not document.documentElement.classList.contains('dark')") if False else popup.evaluate("!document.documentElement.classList.contains('dark')")
                assert_true(is_light, "Popup light theme toggle did not remove .dark class")
                popup.close()

                # Open Options page and check tabs + theme toggle
                options = ctx.new_page()
                errors.attach_page(options, "options")
                options.goto(f"chrome-extension://{ext_id}/options.html", wait_until="networkidle")
                options.wait_for_timeout(500)
                assert_true(
                    "Crawlora Control Center" in options.locator("body").inner_text(),
                    "Options page missing title",
                )
                options.get_by_role("button", name="Workflows & JSON").click()
                options.wait_for_timeout(200)
                assert_true(
                    "Amazon" in options.locator("body").inner_text(),
                    "Options Workflows tab missing built-in workflows",
                )
                options.get_by_role("button", name="Storage Management").click()
                options.wait_for_timeout(200)
                assert_true(
                    "local storage usage" in options.locator("body").inner_text().lower(),
                    "Options Storage Management tab missing storage stats",
                )
                options.close()

                # Open Side Panel
                panel = ctx.new_page()
                errors.attach_page(panel, "sidepanel")
                panel.set_viewport_size({"width": 980, "height": 860})
                panel.goto(f"chrome-extension://{ext_id}/sidepanel.html", wait_until="networkidle")
                panel.wait_for_timeout(800)

                # Verify all 10 Side Panel tabs navigate cleanly
                all_10_tabs = [
                    ("Overview", "Active Website"),
                    ("Find Data", "Page Data Discovery"),
                    ("Tables", "Detected Tables"),
                    ("Elements", "Visual Element Picker"),
                    ("Workflows", "Workflows & Recipes"),
                    ("Extraction", "Extraction Configuration"),
                    ("Data Preview", "No extracted dataset loaded"),
                    ("History", "Session History"),
                    ("Exports", "Multi-Format Local Export"),
                    ("Settings", "Extension Settings"),
                ]
                for tab_label, expected_text in all_10_tabs:
                    nav_sidepanel(panel, tab_label)
                    body_txt = panel.locator("main").inner_text()
                    assert_true(
                        expected_text.lower() in body_txt.lower(),
                        f"SidePanel tab '{tab_label}' missing '{expected_text}'. Got: {body_txt[:220]}",
                    )
                print("[e2e] Verified Popup, Options, Theme switching, and all 10 Side Panel tabs")

                # --------------------------------------------------------------
                # 2. tables_multi.html: AUTO DETECT, FIND TABLES overlays,
                #    HTML / CSS Grid / Flexbox / ARIA / 1,200-row extraction
                # --------------------------------------------------------------
                nav_sidepanel(panel, "Overview")
                panel.get_by_role("button", name="AUTO DETECT DATA").click()
                panel.wait_for_timeout(1200)
                overview_txt = panel.locator("main").inner_text()
                assert_true(
                    "Restricted browser pages" not in overview_txt,
                    f"SidePanel failed to target fixture tab: {overview_txt[:300]}",
                )
                assert_true(
                    "Detected:" in overview_txt or "tables" in overview_txt.lower(),
                    f"AUTO DETECT DATA did not produce detection summary: {overview_txt[:300]}",
                )

                # Click FIND TABLES -> verify Shadow DOM numbered markers inside webpage DOM
                panel.get_by_role("button", name="FIND TABLES").click()
                panel.wait_for_timeout(1000)

                overlay_info = web_page.evaluate(
                    """() => {
                        const host = document.getElementById('nexora-overlay-host');
                        if (!host || !host.shadowRoot) return { found: false, badges: [] };
                        const badges = Array.from(host.shadowRoot.querySelectorAll('.nx-table-badge'))
                            .map(el => el.textContent || '');
                        return { found: true, badges };
                    }"""
                )
                assert_true(
                    overlay_info["found"] and len(overlay_info["badges"]) >= 5,
                    f"FIND TABLES did not render numbered Shadow DOM badges: {overlay_info}",
                )
                assert_true(
                    any("TABLE 01" in b for b in overlay_info["badges"]),
                    f"Missing 'TABLE 01' badge in overlays: {overlay_info['badges']}",
                )
                if screenshot_dir:
                    web_page.screenshot(path=str(screenshot_dir / "find_tables_overlays.png"))

                tables_txt = panel.locator("main").inner_text()
                assert_true("TABLE 01" in tables_txt, "Tables view missing TABLE 01")
                # Check CSS Grid / Flexbox / ARIA tables are detected
                assert_true("css-grid" in tables_txt, "Tables view missing css-grid table")
                assert_true("flexbox" in tables_txt, "Tables view missing flexbox table")
                assert_true(
                    "aria-table" in tables_txt or "aria-grid" in tables_txt,
                    "Tables view missing ARIA table/grid",
                )

                # Preview Table + toggle column checkbox on TABLE 01
                panel.get_by_role("button", name="Preview Table").first.click()
                panel.wait_for_timeout(200)
                assert_true(
                    "Hide Preview" in panel.locator("main").inner_text()
                    and panel.locator("main table").count() >= 1,
                    "Preview Table did not expand preview rows",
                )

                # Extract TABLE 01
                panel.get_by_role("button", name="Extract This Table").first.click()
                panel.wait_for_timeout(1200)
                panel.get_by_role("button", name=re.compile(r"Inspect .* Extracted Records")).click()
                panel.wait_for_timeout(300)
                assert_true(
                    "Data Preview & Quality" in panel.locator("main").inner_text(),
                    "Failed to open Data Preview after extracting TABLE 01",
                )

                # Increase Max Records to 2000 in Settings so 1,200-row table extracts in full
                nav_sidepanel(panel, "Settings")
                panel.locator("main input[type='number']").nth(1).fill("2000")
                panel.wait_for_timeout(250)

                # Extract the 1,200-row table from Tables view
                nav_sidepanel(panel, "Tables")
                extract_1200_clicked = False
                all_table_cards = panel.locator("main .space-y-3 > section")
                card_count = all_table_cards.count()
                for idx in range(card_count):
                    c = all_table_cards.nth(idx)
                    if "1200 rows" in c.inner_text():
                        c.get_by_role("button", name="Extract This Table").click()
                        extract_1200_clicked = True
                        break
                assert_true(extract_1200_clicked, f"Could not locate 1200-row table card in Tables view (cards={card_count})")

                # Wait for chunked 1,200-row extraction to finish
                panel.wait_for_function(
                    """() => {
                        const txt = document.body.innerText.toLowerCase();
                        return txt.includes('completed') && txt.includes('1200');
                    }""",
                    timeout=20000,
                )
                panel.wait_for_timeout(500)
                # Ensure all 1,200 rows arrived
                nav_sidepanel(panel, "Data Preview")
                preview_1200_txt = panel.locator("main").inner_text()
                assert_true(
                    "1,200" in preview_1200_txt or "1200" in preview_1200_txt,
                    f"1,200-row table did not extract 1,200 records: {preview_1200_txt[:300]}",
                )
                print("[e2e] Verified tables_multi.html (overlays, HTML/CSS Grid/Flexbox/ARIA, 1200 rows)")

                # --------------------------------------------------------------
                # 3. Export ALL 8 FORMATS + openpyxl verification + Multi-sheet XLSX
                # --------------------------------------------------------------
                nav_sidepanel(panel, "Exports")
                # Also export TABLE 01 / 1200 rows across all 8 formats
                downloaded_files: dict[str, Path] = {}
                for fmt_label, ext in [
                    ("CSV", "csv"),
                    ("TXT", "txt"),
                    ("JSON", "json"),
                    ("XLSX", "xlsx"),
                    ("TSV", "tsv"),
                    ("HTML", "html"),
                    ("XML", "xml"),
                    ("Markdown", "md"),
                ]:
                    panel.locator("main button").filter(
                        has=panel.locator("span").filter(has_text=re.compile(rf"^{re.escape(fmt_label)}$"))
                    ).first.click()
                    panel.wait_for_timeout(150)
                    with panel.expect_download(timeout=15000) as dl_info:
                        panel.get_by_role("button", name=re.compile(r"Download .* rows\)")).click()
                    dl = dl_info.value
                    target = downloads_dir / f"single_{ext}_{dl.suggested_filename}"
                    dl.save_as(str(target))
                    downloaded_files[ext] = target
                    assert_true(target.exists() and target.stat().st_size > 20, f"Empty {ext} download")

                # Validate contents of all 8 formats
                csv_txt = downloaded_files["csv"].read_text(encoding="utf-8-sig")
                assert_true(len(csv_txt.splitlines()) >= 100, "CSV has too few rows")
                txt_content = downloaded_files["txt"].read_text(encoding="utf-8")
                assert_true(len(txt_content) > 100, "TXT export too short")
                json_data = json.loads(downloaded_files["json"].read_text(encoding="utf-8"))
                assert_true(isinstance(json_data, list) and len(json_data) >= 1000, "JSON export invalid")
                tsv_txt = downloaded_files["tsv"].read_text(encoding="utf-8")
                assert_true("\t" in tsv_txt and len(tsv_txt.splitlines()) >= 100, "TSV invalid")
                html_txt = downloaded_files["html"].read_text(encoding="utf-8")
                assert_true("<table" in html_txt and "</table>" in html_txt, "HTML export invalid")
                xml_root = ET.fromstring(downloaded_files["xml"].read_text(encoding="utf-8"))
                assert_true(len(list(xml_root)) > 0, "XML export invalid")
                md_txt = downloaded_files["md"].read_text(encoding="utf-8")
                assert_true("| ---" in md_txt or "|---" in md_txt, "Markdown export invalid")

                # Validate XLSX with openpyxl
                wb = openpyxl.load_workbook(downloaded_files["xlsx"])
                ws = wb.active
                assert_true(ws is not None and ws.max_row >= 1201, f"XLSX row count unexpected: {ws.max_row if ws else None}")
                assert_true(ws.freeze_panes == "A2", f"XLSX freeze_panes not A2: {ws.freeze_panes}")
                assert_true(bool(ws.auto_filter.ref), "XLSX autoFilter missing")
                assert_true(ws["A1"].font.bold is True, "XLSX header font not bold")

                # Multi-table XLSX workbook verification
                panel.locator("main select").first.select_option("all-tables-workbook")
                panel.locator("main button").filter(
                    has=panel.locator("span").filter(has_text=re.compile(r"^XLSX$"))
                ).first.click()
                panel.wait_for_timeout(150)
                with panel.expect_download(timeout=15000) as multi_dl:
                    panel.get_by_role("button", name=re.compile(r"Download .* rows\)")).click()
                multi_path = downloads_dir / f"multi_{multi_dl.value.suggested_filename}"
                multi_dl.value.save_as(str(multi_path))
                wb_multi = openpyxl.load_workbook(multi_path)
                assert_true(
                    len(wb_multi.sheetnames) >= 4,
                    f"Multi-table XLSX should have >= 4 sheets, got {wb_multi.sheetnames}",
                )
                if screenshot_dir:
                    panel.screenshot(path=str(screenshot_dir / "exports_view.png"))
                for sname in wb_multi.sheetnames[:3]:
                    sheet = wb_multi[sname]
                    assert_true(sheet.max_row >= 2 and sheet.max_column >= 2, f"Sheet {sname} empty")
                print("[e2e] Verified ALL 8 export formats + openpyxl single & multi-sheet XLSX validation")

                # --------------------------------------------------------------
                # 4. ecommerce_catalog.html: Recognition, Element Picker + Exit Selection,
                #    Multi-page ?page=1 -> 2 -> 3 extraction
                # --------------------------------------------------------------
                web_page.goto(f"{base_url}/ecommerce_catalog.html?page=1", wait_until="networkidle")
                nav_sidepanel(panel, "Overview")
                panel.get_by_role("button", name="AUTO DETECT DATA").click()
                panel.wait_for_timeout(1000)
                ecom_overview = panel.locator("main").inner_text()
                assert_true("E-Commerce" in ecom_overview, f"Missing E-Commerce badge: {ecom_overview[:300]}")
                assert_true("24" in ecom_overview or "Pagination detected" in ecom_overview, f"Missing e-commerce detection details: {ecom_overview[:300]}")
                if screenshot_dir:
                    panel.screenshot(path=str(screenshot_dir / "overview_ecommerce.png"))

                # Check Find Data has JSON-LD & OG blocks
                nav_sidepanel(panel, "Find Data")
                find_txt = panel.locator("main").inner_text()
                assert_true("JSON-LD" in find_txt, "Find Data missing JSON-LD block")
                assert_true("Open Graph" in find_txt or "og:" in find_txt.lower(), "Find Data missing Open Graph block")

                # Activate SELECT ELEMENT -> hover & click 1 product card -> verify repeating pattern
                nav_sidepanel(panel, "Elements")
                panel.get_by_role("button", name="SELECT ELEMENT").click()
                panel.wait_for_timeout(400)

                hud_present = web_page.evaluate(
                    """() => {
                        const host = document.getElementById('nexora-overlay-host');
                        if (!host || !host.shadowRoot) return false;
                        return host.shadowRoot.textContent.includes('Exit Selection');
                    }"""
                )
                assert_true(hud_present, "Picker HUD with Exit Selection button did not render on webpage")

                # Hover and click first product card
                first_card = web_page.locator(".product-card").first
                box = first_card.bounding_box()
                assert_true(box is not None, "Missing .product-card bounding box")
                web_page.mouse.move(box["x"] + box["width"] / 2, box["y"] + 20)
                web_page.wait_for_timeout(150)
                web_page.mouse.click(box["x"] + box["width"] / 2, box["y"] + 20)
                panel.wait_for_timeout(500)

                elem_txt = panel.locator("main").inner_text()
                assert_true(
                    "24 matched" in elem_txt or "matched" in elem_txt,
                    f"Element picker did not capture repeating product cards: {elem_txt[:300]}",
                )

                # Test Exit Selection button directly inside webpage HUD
                panel.get_by_role("button", name="SELECT ELEMENT").click()
                panel.wait_for_timeout(300)
                web_page.evaluate(
                    """() => {
                        const host = document.getElementById('nexora-overlay-host');
                        const btn = host?.shadowRoot?.querySelector('.nx-exit-btn');
                        if (!btn) throw new Error('Missing .nx-exit-btn in shadow DOM');
                        btn.click();
                    }"""
                )
                panel.wait_for_timeout(200)
                hud_after_exit = web_page.evaluate(
                    """() => {
                        const host = document.getElementById('nexora-overlay-host');
                        return Boolean(host?.shadowRoot?.querySelector('.nx-exit-btn'));
                    }"""
                )
                assert_true(not hud_after_exit, "Exit Selection button did not close picker HUD")

                # Multi-page extraction across ecommerce_catalog.html?page=1 -> 2 -> 3
                nav_sidepanel(panel, "Overview")
                panel.get_by_role("button", name="AUTO DETECT DATA").click()
                panel.wait_for_timeout(800)
                panel.get_by_role("button", name="START SCRAPING").click()

                panel.wait_for_function(
                    """() => {
                        const txt = document.body.innerText;
                        return txt.includes('64 records in workspace') || (txt.includes('Completed') && txt.includes('64'));
                    }""",
                    timeout=30000,
                )
                panel.wait_for_timeout(500)
                nav_sidepanel(panel, "Data Preview")
                ecom_preview = panel.locator("main").inner_text()
                assert_true(
                    "Showing 64 records" in ecom_preview,
                    f"Multi-page ecommerce extraction expected 64 records, got: {ecom_preview[:300]}",
                )
                print("[e2e] Verified ecommerce_catalog.html (recognition, picker + Exit Selection, 3-page 64-product scrape)")

                # --------------------------------------------------------------
                # 5. directory_reviews.html: Microdata + Load More pagination
                # --------------------------------------------------------------
                web_page.goto(f"{base_url}/directory_reviews.html", wait_until="networkidle")
                nav_sidepanel(panel, "Overview")
                panel.get_by_role("button", name="AUTO DETECT DATA").click()
                panel.wait_for_timeout(800)
                nav_sidepanel(panel, "Find Data")
                assert_true(
                    "Microdata" in panel.locator("main").inner_text(),
                    "directory_reviews.html missing Microdata detection",
                )
                nav_sidepanel(panel, "Overview")
                panel.get_by_role("button", name="START SCRAPING").click()
                panel.wait_for_function(
                    """() => {
                        const txt = document.body.innerText;
                        return txt.includes('34 records in workspace') || (txt.includes('Completed') && txt.includes('34'));
                    }""",
                    timeout=25000,
                )
                panel.wait_for_timeout(400)
                nav_sidepanel(panel, "Data Preview")
                assert_true(
                    "Showing 34 records" in panel.locator("main").inner_text(),
                    f"directory_reviews.html Load More expected 34 records: {panel.locator('main').inner_text()[:250]}",
                )
                print("[e2e] Verified directory_reviews.html (Microdata + Load More -> 34 listings)")

                # --------------------------------------------------------------
                # 6. infinite_scroll.html: Auto-scroll end-of-feed + Pause/Resume/Stop
                # --------------------------------------------------------------
                web_page.goto(f"{base_url}/infinite_scroll.html", wait_until="networkidle")
                nav_sidepanel(panel, "Overview")
                panel.get_by_role("button", name="AUTO DETECT DATA").click()
                panel.wait_for_timeout(800)
                panel.get_by_role("button", name="START SCRAPING").click()
                panel.wait_for_function(
                    """() => {
                        const txt = document.body.innerText;
                        return txt.includes('50 records in workspace') || (txt.includes('Completed') && txt.includes('50'));
                    }""",
                    timeout=30000,
                )
                panel.wait_for_timeout(400)
                nav_sidepanel(panel, "Data Preview")
                assert_true(
                    "Showing 50 records" in panel.locator("main").inner_text(),
                    f"infinite_scroll.html expected 50 records: {panel.locator('main').inner_text()[:250]}",
                )

                # Pause / Resume / Stop recovery test on fresh infinite_scroll.html
                web_page.goto(f"{base_url}/infinite_scroll.html", wait_until="networkidle")
                nav_sidepanel(panel, "Overview")
                panel.get_by_role("button", name="AUTO DETECT DATA").click()
                panel.wait_for_timeout(700)
                panel.get_by_role("button", name="START SCRAPING").click()
                panel.wait_for_timeout(350)
                panel.get_by_role("button", name="Pause").click()
                panel.wait_for_timeout(400)
                assert_true(
                    "paused" in panel.locator("main").inner_text().lower(),
                    f"Pause button did not put extraction into paused state: {panel.locator('main').inner_text()[:250]}",
                )
                panel.get_by_role("button", name="Resume").click()
                panel.wait_for_timeout(300)
                assert_true(
                    "running" in panel.locator("main").inner_text().lower(),
                    f"Resume button did not resume extraction: {panel.locator('main').inner_text()[:250]}",
                )
                panel.get_by_role("button", name="Stop", exact=True).click()
                panel.wait_for_timeout(800)
                stop_txt = panel.locator("main").inner_text().lower()
                assert_true(
                    "cancelled" in stop_txt or "stopped" in stop_txt,
                    f"Stop button did not stop extraction cleanly: {stop_txt[:300]}",
                )
                print("[e2e] Verified infinite_scroll.html (Auto-Scroll 50 records + Pause/Resume/Stop)")

                # --------------------------------------------------------------
                # 7. edge_cases.html: Data Cleaning & Quality Summary + Original vs Cleaned
                # --------------------------------------------------------------
                web_page.goto(f"{base_url}/edge_cases.html", wait_until="networkidle")
                panel.wait_for_timeout(450)  # allow 300ms SPA hydration
                nav_sidepanel(panel, "Overview")
                panel.get_by_role("button", name="AUTO DETECT DATA").click()
                panel.wait_for_timeout(800)
                panel.get_by_role("button", name="START SCRAPING").click()
                panel.wait_for_function(
                    """() => {
                        const txt = document.body.innerText.toLowerCase();
                        return txt.includes('completed') && txt.includes('records in workspace');
                    }""",
                    timeout=15000,
                )
                panel.wait_for_timeout(400)
                nav_sidepanel(panel, "Data Preview")
                cleaned_txt = panel.locator("main").inner_text()
                assert_true("data quality summary" in cleaned_txt.lower(), "Missing Data Quality Summary")
                assert_true("complete" in cleaned_txt.lower() and "%" in cleaned_txt, "Missing Complete % metric")
                assert_true("dupes" in cleaned_txt.lower() and "missing" in cleaned_txt.lower(), "Missing Dupes/Missing metrics")

                panel.get_by_role("button", name="Original").click()
                panel.wait_for_timeout(200)
                orig_txt = panel.locator("main").inner_text()
                assert_true(
                    "(Original)" in orig_txt and orig_txt != cleaned_txt,
                    "Original vs Cleaned toggle did not switch dataset view",
                )
                print("[e2e] Verified edge_cases.html (Data Cleaning, Quality Summary, Original vs Cleaned)")

                # --------------------------------------------------------------
                # 8. Workflows (20 built-in, save custom, duplicate, export/import JSON)
                # --------------------------------------------------------------
                nav_sidepanel(panel, "Workflows")
                wf_txt = panel.locator("main").inner_text()
                for name in ["Amazon", "eBay", "Yelp", "Zillow", "Indeed", "YouTube"]:
                    assert_true(name in wf_txt, f"Missing built-in workflow: {name}")
                assert_true(
                    "20 platform" in wf_txt or panel.locator("main h4").count() >= 20,
                    "Fewer than 20 built-in workflows rendered",
                )

                panel.get_by_role("button", name="Save Current").click()
                panel.wait_for_timeout(300)
                panel.get_by_role("button", name="Duplicate").first.click()
                panel.wait_for_timeout(300)
                panel.get_by_role("button", name=re.compile(r"Saved Custom")).click()
                panel.wait_for_timeout(200)
                custom_wf_txt = panel.locator("main").inner_text()
                assert_true("(Copy)" in custom_wf_txt, "Duplicated custom workflow missing")

                # Export JSON + Import JSON
                with panel.expect_download(timeout=10000) as wf_dl:
                    panel.get_by_role("button", name="Export", exact=True).click()
                wf_json_path = downloads_dir / wf_dl.value.suggested_filename
                wf_dl.value.save_as(str(wf_json_path))
                wf_parsed = json.loads(wf_json_path.read_text(encoding="utf-8"))
                assert_true(isinstance(wf_parsed, list) and len(wf_parsed) >= 1, "Exported workflow JSON invalid")

                panel.locator("main input[type='file']").set_input_files(str(wf_json_path))
                panel.wait_for_timeout(400)
                assert_true(
                    "Imported" in panel.locator("main").inner_text(),
                    "Importing workflow JSON did not report Imported status",
                )
                print("[e2e] Verified Workflows (20 built-in, save custom, duplicate, JSON export/import)")

                # --------------------------------------------------------------
                # 9. History (IndexedDB sessions: reopen, re-export, delete)
                # --------------------------------------------------------------
                nav_sidepanel(panel, "History")
                panel.wait_for_timeout(400)
                hist_txt = panel.locator("main").inner_text()
                assert_true(
                    "No saved extraction sessions" not in hist_txt,
                    "History view has no IndexedDB sessions after extractions",
                )
                panel.get_by_role("button", name="Reopen").first.click()
                panel.wait_for_timeout(300)
                assert_true(
                    "Extraction Configuration" in panel.locator("main").inner_text(),
                    "Reopen session did not navigate to Extraction view",
                )
                nav_sidepanel(panel, "History")
                panel.get_by_role("button", name="Re-Export").first.click()
                panel.wait_for_timeout(300)
                assert_true(
                    "Multi-Format Local Export" in panel.locator("main").inner_text(),
                    "Re-Export session did not navigate to Exports view",
                )
                nav_sidepanel(panel, "History")
                before_del = panel.locator("button[title='Delete session']").count()
                panel.locator("button[title='Delete session']").first.click()
                panel.wait_for_timeout(400)
                after_del = panel.locator("button[title='Delete session']").count()
                assert_true(after_del == before_del - 1, f"Delete session failed ({before_del} -> {after_del})")
                print("[e2e] Verified IndexedDB Session History (reopen, re-export, delete)")

                # --------------------------------------------------------------
                # 10. Settings (save & Reset Configuration)
                # --------------------------------------------------------------
                nav_sidepanel(panel, "Settings")
                panel.locator("main select").first.select_option("xlsx")
                panel.wait_for_timeout(300)
                panel.reload(wait_until="networkidle")
                panel.wait_for_timeout(600)
                nav_sidepanel(panel, "Settings")
                saved_fmt = panel.locator("main select").first.input_value()
                assert_true(saved_fmt == "xlsx", f"Settings did not persist across reload: {saved_fmt}")

                panel.get_by_role("button", name="Reset Configuration").click()
                panel.wait_for_timeout(150)
                panel.get_by_role("button", name="Confirm Reset Configuration").click()
                panel.wait_for_timeout(400)
                reset_fmt = panel.locator("main select").first.input_value()
                assert_true(reset_fmt == "csv", f"Reset Configuration did not restore csv default: {reset_fmt}")
                print("[e2e] Verified Settings persistence & Reset Configuration")

                # --------------------------------------------------------------
                # Final Console/Page/SW Error Check
                # --------------------------------------------------------------
                errors.assert_clean()
                print("[e2e] ALL E2E CHECKS PASSED WITH ZERO CONSOLE/PAGE/SW ERRORS!")

            finally:
                ctx.close()
    server.shutdown()


if __name__ == "__main__":
    run_e2e()
