import asyncio
import base64
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import edge_tts
import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageFont
import websockets

ROOT_DIR = Path(__file__).resolve().parent.parent
SCRATCH_DIR = Path(
    r"C:\Users\DELL\.gemini\antigravity\brain\ec961cf2-b9a4-4404-b440-f591a109a5ec\scratch\tour_build"
)
OUT_VIDEO = ROOT_DIR / "docs" / "EnterpriseX-Website-Tour.mp4"
CHROME_PATH = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
FFMPEG_PATH = imageio_ffmpeg.get_ffmpeg_exe()
MALE_VOICE = "en-US-AndrewNeural"

SCENES = [
    {
        "id": "01_intro_login",
        "title": "Scene 1: Meet EnterpriseX & Secure Role-Based Sign-In",
        "badge": "PROJECT OVERVIEW & RBAC SECURITY",
        "subtitle": "One connected system for Finance, Buying, Inventory, and Sales — replacing spreadsheets with real-time truth.",
        "visual": "live_login",
        "narration": (
            "Hello and welcome to the complete guided tour of EnterpriseX. "
            "Think about how messy a growing company gets when sales orders sit in emails, warehouse stock counts live in spreadsheets, and accounting software only updates days later. "
            "EnterpriseX solves that problem completely. It is a production-grade modular Enterprise Resource Planning system built to unite finance, procurement, warehouse inventory, and sales inside one single source of truth. "
            "Right here on the sign-in screen, notice how clean and intentional the security model is. "
            "Instead of giving everyone dangerously wide access, EnterpriseX enforces strict role-based access control across six realistic company personas, including the Buyer, Warehouse Clerk, Finance Controller, Accountant, Department Manager, and ERP Administrator. "
            "Authentication runs on signed JSON Web Tokens with short fifteen-minute access lifespans and rotating refresh tokens, backed by per-role approval limits directly in the database."
        ),
    },
    {
        "id": "02_tech_stack",
        "title": "Scene 2: Full Polyglot Tech Stack & Production Architecture",
        "badge": "ARCHITECTURE & STACK",
        "subtitle": "Next.js 16 + React 19 + Node.js Express + Python FastAPI + PostgreSQL 16 + Redis/BullMQ + Netlify Blobs",
        "visual": "slide_tech_stack",
        "narration": (
            "Let us look under the hood at the EnterpriseX technology stack, explained in plain simple words. "
            "For everything the user sees and clicks, the frontend runs on Next.js sixteen and React nineteen, styled cleanly with Tailwind CSS and Lucide icons. "
            "TypeScript checks every piece of data at compile time, Zod validates every form and JSON payload at runtime, and TanStack Query automatically keeps dashboards synchronized without annoying page reloads. "
            "Behind the screen sits a dual backend architecture. Next.js API route handlers and an Express five REST server orchestrate workflows, JWT authentication, optimistic concurrency, idempotency protection, and BullMQ background queues with Redis. "
            "Whenever heavy financial math runs, such as double-entry trial balance audits, tax calculations, or inventory valuation, requests route cleanly to a dedicated Python three FastAPI microservice. "
            "Data persists safely inside normalized PostgreSQL sixteen tables with integer-cent math so rounding bugs can never exist, and seamlessly uses strongly consistent Netlify Blobs in serverless cloud deployments."
        ),
    },
    {
        "id": "03_overview_dashboard",
        "title": "Scene 3: Executive Overview & Live KPI Command Center",
        "badge": "REAL-TIME FINANCIAL TELEMETRY",
        "subtitle": "Live cash balances, pending approvals, open orders, journal checks, and instant drill-down controls.",
        "visual": "live_overview",
        "narration": (
            "Now let us sign in as the ERP Administrator and tour the live EnterpriseX workspace step by step. "
            "Every single number you see on the Executive Overview loads live from the backend API rather than static fake cards. "
            "Along the top strip, executives immediately see total cash balances, open receivables, inventory valuation, and pending purchase order approvals waiting for manager sign-off. "
            "If an operational alert or failed background integration occurs, the workspace flips clear warning banners at the top so nothing ever slips quietly through the cracks. "
            "From the left sidebar, every authorized employee can move directly between Procurement, Approvals, Inventory, Vendors, Sales Fulfillment, Invoices, General Ledger Finance, the Capstone Purchase-to-Pay workflow, Integrations, the Incident Recovery Lab, and the immutable Audit Trail."
        ),
    },
    {
        "id": "04_procurement_approvals",
        "title": "Scene 4: Procurement, Approvals Queue & Maker-Checker Governance",
        "badge": "PROCUREMENT & APPROVAL RULES",
        "subtitle": "Threshold rules, maker-checker separation, and audit-stamped approvals block unauthorized spending.",
        "visual": "live_procurement_approvals",
        "narration": (
            "First, let us explore Procurement and the Approvals Queue. "
            "When a buyer selects a vendor and builds a purchase order for raw materials or equipment, the server calculates subtotals, tax rules, and total exposure in exact integer cents. "
            "Small routine orders can move quickly, while larger orders above threshold limits automatically pause and enter the Approvals Queue. "
            "Here is a key enterprise safeguard built right into EnterpriseX: strict maker-checker separation. Even a manager or administrator is blocked by the server from approving their own self-created order or self-approved invoice. "
            "Every approve or reject decision demands a human reason and writes a tamper-proof audit entry showing who decided, when they decided, and why."
        ),
    },
    {
        "id": "05_inventory_vendors",
        "title": "Scene 5: Multi-Warehouse Inventory & Append-Only Stock Ledger",
        "badge": "WAREHOUSE INVENTORY ENGINE",
        "subtitle": "Three regional hubs track on-hand, reserved, and available quantities through an immutable stock ledger.",
        "visual": "live_inventory_vendors",
        "narration": (
            "Once a purchase order is approved and delivery trucks arrive at the dock, warehouse staff switch to Inventory and Goods Receipts. "
            "EnterpriseX tracks stock across multiple physical warehouses, including Main Hub, West Fulfillment Center, and East Distribution Hub. "
            "Instead of dangerously overwriting one stock counter, every receiving slip, customer reservation, shipment, or return adds an unchangeable movement row into the Inventory Ledger. "
            "Total stock on hand stays cleanly separated from reserved stock committed to open sales orders, ensuring two sales reps can never accidentally oversell the same remaining pallet in the warehouse."
        ),
    },
    {
        "id": "06_sales_invoices",
        "title": "Scene 6: Sales Fulfillment, 3-Way Invoice Match & Idempotent Payments",
        "badge": "ORDER-TO-CASH & 3-WAY MATCH",
        "subtitle": "Customer shipment reserves stock, creates COGS entries, matches PO + GRN + Invoice, and blocks double pay.",
        "visual": "live_sales_invoices",
        "narration": (
            "Now follow money flowing the other direction inside Sales, Invoices, and Payments. "
            "Creating a sales order immediately reserves warehouse stock so it cannot be promised elsewhere. "
            "When the warehouse ships that order, a single server action deducts inventory, posts balanced Cost of Goods Sold and Revenue journal lines to accounting, and readies billing. "
            "On the accounts payable side, before any vendor bill can be paid, EnterpriseX performs an automated three-way match comparing the original Purchase Order, the actual Goods Receipt quantity, and the Vendor Invoice price. "
            "Finally, payment settlement enforces unique idempotency keys, meaning clicking Pay twice on slow Wi-Fi replays the safe receipt instead of wiring the vendor twice."
        ),
    },
    {
        "id": "07_finance_coa",
        "title": "Scene 7: Double-Entry General Ledger & Python Analytics Service",
        "badge": "DOUBLE-ENTRY ACCOUNTING",
        "subtitle": "Eleven GL accounts, period close guards, and strict Debits == Credits mathematical verification.",
        "visual": "live_finance",
        "narration": (
            "Inside Finance and Chart of Accounts sits the financial heart of EnterpriseX. "
            "Every operational event, from receiving goods to shipping customer orders or settling cash, posts balanced double-entry journal lines where total debits always equal total credits to the exact cent. "
            "Closed accounting periods automatically block accidental backdated entries, keeping audited quarterly reports completely safe from edits. "
            "Both the Node server and the Python FastAPI finance microservice compute real-time trial balances, aging schedules, inventory valuations, and CSV financial exports so finance controllers close the books in minutes instead of weeks."
        ),
    },
    {
        "id": "08_capstone_p2p",
        "title": "Scene 8: Purchase-to-Pay Capstone Flow & Automatic Rollback",
        "badge": "ATOMIC TRANSACTION & COMPENSATION",
        "subtitle": "PO -> Approval -> Receipt -> 3-Way Match -> Payment -> Ledger, plus mid-flight failure rollback test.",
        "visual": "live_capstone",
        "narration": (
            "Here is one of the strongest engineering proofs in the entire project: the Purchase-to-Pay Capstone Flow. "
            "In a single orchestrated transaction, EnterpriseX walks an order through approval, warehouse receiving, stock ledger insertion, three-way invoice matching, vendor payment, and double-entry ledger posting. "
            "Right beside the happy-path button sits a real mid-flight failure simulation switch. "
            "If you simulate a crash halfway through, EnterpriseX automatically executes compensating rollbacks, reversing stock additions, voiding invoices, refunding payment records, and recording zero half-broken database state, while logging the full trace for evaluators."
        ),
    },
    {
        "id": "09_integrations_incidents_audit",
        "title": "Scene 9: Integrations, Incident Recovery Lab & Full Audit Trail",
        "badge": "RELIABILITY & OBSERVABILITY",
        "subtitle": "HMAC webhooks, stuck job recovery, reconciliation repair, and before/after JSON change logs.",
        "visual": "live_ops",
        "narration": (
            "Real production systems must survive bad days gracefully, and EnterpriseX proves that inside Integrations, the Incident Lab, and the Audit Trail. "
            "External carrier and banking webhooks use cryptographic HMAC signatures and bounded exponential retries so temporary partner outages never lose events. "
            "Administrators can open the Incident Recovery Lab to simulate stuck jobs, mismatched stock counts, or retry storms, then click one recovery action to repair integrity safely. "
            "Meanwhile, every login, order change, approval, payment, and incident fix writes an immutable Audit Trail entry with correlation IDs and before-and-after snapshots."
        ),
    },
    {
        "id": "10_apidocs_usecases_outro",
        "title": "Scene 10: OpenAPI 3.1 Docs, Real-World Use Cases & Deployment",
        "badge": "USE CASES & PRODUCTION READY",
        "subtitle": "Swagger API Explorer, Architecture Matrix, Manufacturing/Wholesale/Retail Use Cases & Live Cloud URL.",
        "visual": "slide_use_cases",
        "narration": (
            "To tie everything together, EnterpriseX ships a built-in OpenAPI three point one reference explorer, an Architecture and Assessments evidence matrix mapping all fifteen hands-on engineering checks, PostgreSQL migration scripts, Docker containers, GitHub Actions CI/CD, and this Netlify cloud deployment. "
            "In real businesses, wholesale distributors use it to stop overselling across warehouses, medical and regulated firms rely on its maker-checker approvals and audit logs, factories coordinate raw material procurement cleanly, and finance teams close monthly periods fast with zero ledger drift. "
            "Thank you for watching this complete walkthrough of EnterpriseX. Explore the live website, test the interactive workflows, inspect the thirty-seven-page technical book, and enjoy a rock-solid ERP built from the ground up."
        ),
    },
]


def wrap_text(text: str, font: ImageFont.FreeTypeFont, max_width: int, draw: ImageDraw.ImageDraw) -> list[str]:
    words = text.split()
    lines: list[str] = []
    cur = ""
    for w in words:
        test = (cur + " " + w).strip()
        bbox = draw.textbbox((0, 0), test, font=font)
        if bbox[2] - bbox[0] <= max_width:
            cur = test
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def load_font(size: int, bold: bool = False):
    candidates = (
        [r"C:\Windows\Fonts\segoeuib.ttf", r"C:\Windows\Fonts\arialbd.ttf"]
        if bold
        else [r"C:\Windows\Fonts\segoeui.ttf", r"C:\Windows\Fonts\arial.ttf"]
    )
    for p in candidates:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def add_overlay_frame(
    src_img_path: Path, out_img_path: Path, title: str, badge: str, subtitle: str, scene_num: int, total_scenes: int
):
    base = Image.open(src_img_path).convert("RGBA").resize((1280, 720), Image.Resampling.LANCZOS)
    overlay = Image.new("RGBA", (1280, 720), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    # Bottom clean gradient bar
    bar_top = 606
    draw.rectangle([(0, bar_top), (1280, 720)], fill=(15, 23, 42, 235))
    draw.rectangle([(0, bar_top), (1280, bar_top + 3)], fill=(37, 99, 235, 255))

    f_badge = load_font(13, bold=True)
    f_title = load_font(22, bold=True)
    f_sub = load_font(15, bold=False)
    f_idx = load_font(14, bold=True)

    # Badge pill
    badge_w = draw.textbbox((0, 0), badge, font=f_badge)[2] + 22
    draw.rounded_rectangle([(28, bar_top + 12), (28 + badge_w, bar_top + 34)], radius=6, fill=(37, 99, 235, 255))
    draw.text((39, bar_top + 15), badge, font=f_badge, fill=(255, 255, 255, 255))

    # Counter top-right of lower-third
    cnt_txt = f"{scene_num:02d} / {total_scenes:02d}   •   EnterpriseX Live Tour"
    cnt_w = draw.textbbox((0, 0), cnt_txt, font=f_idx)[2]
    draw.text((1252 - cnt_w, bar_top + 15), cnt_txt, font=f_idx, fill=(147, 197, 253, 255))

    # Main scene title & subtitle
    draw.text((28, bar_top + 41), title, font=f_title, fill=(255, 255, 255, 255))
    draw.text((28, bar_top + 73), subtitle, font=f_sub, fill=(203, 213, 225, 255))

    combined = Image.alpha_composite(base, overlay).convert("RGB")
    combined.save(out_img_path, format="PNG")


def build_tech_stack_slide(arch_screenshot: Path, out_img_path: Path):
    canvas = Image.new("RGB", (1280, 720), (15, 23, 42))
    draw = ImageDraw.Draw(canvas)
    f_h1 = load_font(30, bold=True)
    f_card_t = load_font(17, bold=True)
    f_card_b = load_font(13, bold=False)

    draw.text((36, 26), "EnterpriseX Technology Stack & Layered Cloud Architecture", font=f_h1, fill=(255, 255, 255))

    cards = [
        ("1. Frontend & Type Safety", (37, 99, 235), [
            "• Next.js 16 App Router + React 19 UI",
            "• TypeScript strict schemas + Zod validation",
            "• Tailwind CSS + TanStack Query live cache",
        ]),
        ("2. APIs, RBAC & Workers", (16, 185, 129), [
            "• Next.js /api/v1 BFF + Express 5 REST API",
            "• JWT Access + Refresh Token Rotation (6 Roles)",
            "• BullMQ + Redis Queues & HMAC Webhooks",
        ]),
        ("3. Python Finance Microservice", (139, 92, 246), [
            "• Python 3.12 + FastAPI Analytics Service",
            "• Integer-cent Trial Balance & Period Audits",
            "• Valuation, Tax & Journal Verification Rules",
        ]),
        ("4. Data, Cloud & DevOps", (245, 158, 11), [
            "• PostgreSQL 16 (21 normalized ERP tables)",
            "• Netlify Blobs atomic persistence on cloud",
            "• Docker Compose + GitHub Actions CI/CD",
        ]),
    ]

    for idx, (ctitle, color, bullets) in enumerate(cards):
        y = 88 + idx * 124
        draw.rounded_rectangle([(36, y), (620, y + 110)], radius=12, fill=(30, 41, 59), outline=color, width=2)
        draw.text((54, y + 14), ctitle, font=f_card_t, fill=(248, 250, 252))
        for b_idx, b in enumerate(bullets):
            draw.text((54, y + 42 + b_idx * 21), b, font=f_card_b, fill=(203, 213, 225))

    # Right panel: inset real screenshot of live /architecture page
    if arch_screenshot.exists():
        panel = Image.open(arch_screenshot).convert("RGB").resize((590, 480), Image.Resampling.LANCZOS)
        draw.rounded_rectangle([(648, 84), (1248, 578)], radius=12, fill=(30, 41, 59), outline=(71, 85, 105), width=2)
        canvas.paste(panel, (653, 89))

    canvas.save(out_img_path, format="PNG")


def build_use_cases_slide(apidocs_screenshot: Path, out_img_path: Path):
    canvas = Image.new("RGB", (1280, 720), (15, 23, 42))
    draw = ImageDraw.Draw(canvas)
    f_h1 = load_font(30, bold=True)
    f_card_t = load_font(17, bold=True)
    f_card_b = load_font(13, bold=False)

    draw.text((36, 26), "Real-World Industry Use Cases & Production Readiness", font=f_h1, fill=(255, 255, 255))

    cards = [
        ("Wholesale & Distribution", (37, 99, 235), [
            "Multi-warehouse reservation stops overselling stock across hubs.",
            "3-way PO + GRN + Invoice match blocks supplier overbilling.",
        ]),
        ("Manufacturing & Supply Chain", (16, 185, 129), [
            "Approved procurement runs feed atomic raw material receipts.",
            "Double-entry COGS journals tie shop shipments to finance live.",
        ]),
        ("Regulated & Healthcare Audits", (139, 92, 246), [
            "Maker-checker rules enforce dual human sign-off on spending.",
            "Before/after immutable Audit Trail supports SOC & ISO audits.",
        ]),
        ("Cloud-Native Delivery & Docs", (245, 158, 11), [
            "OpenAPI 3.1 Swagger, 37-Page Manual, Node + Python tests.",
            "Verified localhost:3000 + GitHub + live Netlify Edge deployment.",
        ]),
    ]

    for idx, (ctitle, color, bullets) in enumerate(cards):
        y = 88 + idx * 124
        draw.rounded_rectangle([(36, y), (620, y + 110)], radius=12, fill=(30, 41, 59), outline=color, width=2)
        draw.text((54, y + 14), ctitle, font=f_card_t, fill=(248, 250, 252))
        for b_idx, b in enumerate(bullets):
            draw.text((54, y + 44 + b_idx * 24), "• " + b, font=f_card_b, fill=(203, 213, 225))

    if apidocs_screenshot.exists():
        panel = Image.open(apidocs_screenshot).convert("RGB").resize((590, 480), Image.Resampling.LANCZOS)
        draw.rounded_rectangle([(648, 84), (1248, 578)], radius=12, fill=(30, 41, 59), outline=(71, 85, 105), width=2)
        canvas.paste(panel, (653, 89))

    canvas.save(out_img_path, format="PNG")


async def generate_all_audio(audio_dir: Path):
    audio_dir.mkdir(parents=True, exist_ok=True)
    for sc in SCENES:
        out_mp3 = audio_dir / f"{sc['id']}.mp3"
        if out_mp3.exists() and out_mp3.stat().st_size > 5000:
            continue
        comm = edge_tts.Communicate(sc["narration"], voice=MALE_VOICE, rate="+4%")
        await comm.save(str(out_mp3))
        print(f"TTS generated: {out_mp3.name} ({out_mp3.stat().st_size} bytes)")


async def cdp_call(ws, msg_id: int, method: str, params: dict | None = None):
    await ws.send(json.dumps({"id": msg_id, "method": method, "params": params or {}}))
    while True:
        raw = await ws.recv()
        data = json.loads(raw)
        if data.get("id") == msg_id:
            return data


async def capture_live_screenshots(raw_dir: Path, base_url: str = "http://127.0.0.1:3000"):
    for k in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY"):
        os.environ.pop(k, None)
    raw_dir.mkdir(parents=True, exist_ok=True)
    chrome_profile = SCRATCH_DIR / "chrome_profile"
    shutil.rmtree(chrome_profile, ignore_errors=True)
    chrome_profile.mkdir(parents=True, exist_ok=True)

    proc = subprocess.Popen(
        [
            CHROME_PATH,
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--proxy-server=direct://",
            "--remote-debugging-port=9295",
            "--remote-allow-origins=*",
            f"--user-data-dir={chrome_profile}",
            "--window-size=1280,720",
            f"{base_url}/",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    try:
        ws_url = None
        for _ in range(40):
            try:
                targets = json.loads(urllib.request.urlopen("http://127.0.0.1:9295/json/list").read())
                ws_url = next(t["webSocketDebuggerUrl"] for t in targets if t.get("type") == "page")
                break
            except Exception:
                time.sleep(0.3)
        if not ws_url:
            raise RuntimeError("Failed to connect to headless Chrome CDP on port 9295")

        async with websockets.connect(ws_url, max_size=50 * 1024 * 1024) as ws:
            mid = 1

            async def snap(name: str, wait_s: float = 1.4):
                nonlocal mid
                await asyncio.sleep(wait_s)
                mid += 1
                res = await cdp_call(ws, mid, "Page.captureScreenshot", {"format": "png"})
                (raw_dir / f"{name}.png").write_bytes(base64.b64decode(res["result"]["data"]))
                print(f"Captured raw UI: {name}.png")

            async def eval_js(expr: str):
                nonlocal mid
                mid += 1
                return await cdp_call(ws, mid, "Runtime.evaluate", {"expression": expr, "awaitPromise": True})

            async def nav(path: str):
                nonlocal mid
                mid += 1
                await cdp_call(ws, mid, "Page.navigate", {"url": f"{base_url}{path}"})
                await asyncio.sleep(1.8)

            async def click_sidebar(label: str):
                js = f"""
                (() => {{
                  const btns = Array.from(document.querySelectorAll('button'));
                  const target = btns.find(b => b.textContent && b.textContent.trim().includes({json.dumps(label)}));
                  if (target) {{ target.click(); return true; }}
                  return false;
                }})();
                """
                await eval_js(js)

            # Capture /architecture and /api-docs before login as public reference pages
            await nav("/architecture")
            await snap("page_architecture", 1.8)

            await nav("/api-docs")
            await snap("page_apidocs", 1.8)

            # Capture login screen & sign in
            await nav("/")
            await snap("live_login", 1.8)

            # Click Sign In button and wait cleanly until workspace KPI telemetry renders
            await eval_js("""
            (() => {
              const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'Sign In');
              if (btn) btn.click();
            })();
            """)
            for _ in range(30):
                await asyncio.sleep(0.5)
                chk = await eval_js("document.body && document.body.innerText && document.body.innerText.includes('EnterpriseX Global Manufacturing Corp')")
                if chk.get("result", {}).get("result", {}).get("value") is True:
                    break
            await snap("live_overview", 1.2)

            # Procurement & Approvals composite
            await click_sidebar("Procurement & POs")
            await snap("tab_procurement", 1.2)
            await click_sidebar("Approvals Queue")
            await snap("tab_approvals", 1.2)

            # Inventory & Vendors
            await click_sidebar("Inventory & Ledger")
            await snap("tab_inventory", 1.2)
            await click_sidebar("Vendors")
            await snap("tab_vendors", 1.2)

            # Sales & Invoices
            await click_sidebar("Sales & Fulfillment")
            await snap("tab_sales", 1.2)
            await click_sidebar("Invoices & Payments")
            await snap("tab_invoices", 1.2)

            # Finance & COA
            await click_sidebar("Finance & COA")
            await snap("live_finance", 1.2)

            # P2P Capstone Flow (execute atomic flow button if present so live result shows)
            await click_sidebar("P2P Capstone Flow")
            await asyncio.sleep(1.0)
            await eval_js("""
            (() => {
              const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Execute Workflow Transaction'));
              if (btn) btn.click();
            })();
            """)
            await snap("live_capstone", 2.4)

            # Incident Lab & Audit Trail
            await click_sidebar("Incident Lab")
            await snap("tab_incidents", 1.2)
            await click_sidebar("Audit Trail")
            await snap("tab_audit", 1.2)

    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()


def stitch_two_up(img_a: Path, img_b: Path, out_path: Path):
    # Preserve exact 16:9 aspect ratio with crisp dual cards on slate background
    a = Image.open(img_a).convert("RGB").resize((604, 340), Image.Resampling.LANCZOS)
    b = Image.open(img_b).convert("RGB").resize((604, 340), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (1280, 720), (15, 23, 42))
    draw = ImageDraw.Draw(canvas)
    f_hdr = load_font(18, bold=True)
    f_sub = load_font(13, bold=False)
    draw.text((26, 48), "Live Interactive Workspace Walkthrough", font=load_font(26, bold=True), fill=(255, 255, 255))
    draw.text((26, 86), "Synchronized state across connected EnterpriseX ERP operational views", font=f_sub, fill=(148, 163, 184))

    draw.rounded_rectangle([(24, 126), (632, 474)], radius=10, fill=(30, 41, 59), outline=(59, 130, 246), width=2)
    canvas.paste(a, (26, 130))
    draw.text((28, 484), "Primary Operational Module", font=f_hdr, fill=(226, 232, 240))

    draw.rounded_rectangle([(648, 126), (1256, 474)], radius=10, fill=(30, 41, 59), outline=(16, 185, 129), width=2)
    canvas.paste(b, (650, 130))
    draw.text((652, 484), "Connected Governance / Downstream View", font=f_hdr, fill=(226, 232, 240))
    canvas.save(out_path, format="PNG")


def render_final_video(audio_dir: Path, raw_dir: Path, frame_dir: Path, seg_dir: Path):
    frame_dir.mkdir(parents=True, exist_ok=True)
    seg_dir.mkdir(parents=True, exist_ok=True)
    OUT_VIDEO.parent.mkdir(parents=True, exist_ok=True)

    # Compose derived composite visuals
    build_tech_stack_slide(raw_dir / "page_architecture.png", raw_dir / "slide_tech_stack.png")
    build_use_cases_slide(raw_dir / "page_apidocs.png", raw_dir / "slide_use_cases.png")
    stitch_two_up(raw_dir / "tab_procurement.png", raw_dir / "tab_approvals.png", raw_dir / "live_procurement_approvals.png")
    stitch_two_up(raw_dir / "tab_inventory.png", raw_dir / "tab_vendors.png", raw_dir / "live_inventory_vendors.png")
    stitch_two_up(raw_dir / "tab_sales.png", raw_dir / "tab_invoices.png", raw_dir / "live_sales_invoices.png")
    stitch_two_up(raw_dir / "tab_incidents.png", raw_dir / "tab_audit.png", raw_dir / "live_ops.png")

    seg_files: list[Path] = []
    total = len(SCENES)
    for idx, sc in enumerate(SCENES, start=1):
        src_img = raw_dir / f"{sc['visual']}.png"
        frame_img = frame_dir / f"{sc['id']}.png"
        add_overlay_frame(
            src_img, frame_img, sc["title"], sc["badge"], sc["subtitle"], idx, total
        )
        mp3_path = audio_dir / f"{sc['id']}.mp3"
        seg_mp4 = seg_dir / f"{sc['id']}.mp4"
        cmd = [
            FFMPEG_PATH,
            "-y",
            "-loop",
            "1",
            "-framerate",
            "24",
            "-i",
            str(frame_img),
            "-i",
            str(mp3_path),
            "-vf",
            "scale=1280:720,format=yuv420p",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "24",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-ar",
            "44100",
            "-ac",
            "2",
            "-shortest",
            "-movflags",
            "+faststart",
            str(seg_mp4),
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        seg_files.append(seg_mp4)
        print(f"Rendered segment {idx}/{total}: {seg_mp4.name}")

    concat_txt = seg_dir / "concat.txt"
    concat_txt.write_text(
        "\n".join(f"file '{p.as_posix()}'" for p in seg_files), encoding="utf-8"
    )
    concat_cmd = [
        FFMPEG_PATH,
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        str(concat_txt),
        "-c",
        "copy",
        "-movflags",
        "+faststart",
        str(OUT_VIDEO),
    ]
    subprocess.run(concat_cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    size_mb = OUT_VIDEO.stat().st_size / (1024 * 1024)
    print(f"FINAL TOUR VIDEO GENERATED: {OUT_VIDEO} ({size_mb:.2f} MB)")


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "all"
    audio_dir = SCRATCH_DIR / "audio"
    raw_dir = SCRATCH_DIR / "raw_screens"
    frame_dir = SCRATCH_DIR / "final_frames"
    seg_dir = SCRATCH_DIR / "segments"

    if mode in ("all", "audio"):
        asyncio.run(generate_all_audio(audio_dir))
    if mode in ("all", "capture"):
        url = sys.argv[2] if len(sys.argv) > 2 else "http://127.0.0.1:3000"
        asyncio.run(capture_live_screenshots(raw_dir, url))
    if mode in ("all", "render"):
        render_final_video(audio_dir, raw_dir, frame_dir, seg_dir)


if __name__ == "__main__":
    main()
