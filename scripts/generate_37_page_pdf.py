"""
EnterpriseX 37-Page Documentation PDF Generator & Strict Validator
Requirements enforced programmatically:
- Exactly 37 Topics -> Exactly 37 Pages (1 topic per page)
- Each page contains EXACTLY 7 medium-sized paragraphs
- Each paragraph contains EXACTLY 17 medium-sized sentences
- Zero internal periods inside sentences; super simple words, detailed technical/use-case content
"""
from __future__ import annotations

import os
import sys

from pypdf import PdfReader
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(SCRIPT_DIR)
sys.path.insert(0, SCRIPT_DIR)

from pdf_topics.batch1 import TOPICS_1_TO_8
from pdf_topics.batch2 import TOPICS_9_TO_16
from pdf_topics.batch3 import TOPICS_17_TO_23
from pdf_topics.batch4 import TOPICS_24_TO_30
from pdf_topics.batch5 import TOPICS_31_TO_37

ALL_TOPICS = (
    TOPICS_1_TO_8
    + TOPICS_9_TO_16
    + TOPICS_17_TO_23
    + TOPICS_24_TO_30
    + TOPICS_31_TO_37
)


def split_sentences(paragraph: str | list[str]) -> list[str]:
    text = " ".join(paragraph) if isinstance(paragraph, list) else paragraph
    # Split strictly by '.' and confirm each ends cleanly
    parts = [p.strip() for p in text.split(".") if p.strip()]
    return parts


def validate_all_topics():
    errors = []
    if len(ALL_TOPICS) != 37:
        errors.append(f"Expected 37 topics, got {len(ALL_TOPICS)}")

    seen_sentences = set()
    duplicate_count = 0

    for idx, topic in enumerate(ALL_TOPICS, start=1):
        if topic["num"] != idx:
            errors.append(f"Topic index mismatch: expected {idx}, got {topic['num']}")
        paras = topic["paragraphs"]
        if len(paras) != 7:
            errors.append(f"Topic {idx} ({topic['title']}): expected 7 paragraphs, got {len(paras)}")
            continue
        for p_idx, para in enumerate(paras, start=1):
            raw_text = " ".join(para) if isinstance(para, list) else para
            if "?" in raw_text or "!" in raw_text:
                errors.append(f"Topic {idx} P{p_idx}: contains '?' or '!' which breaks strict '.' sentence checks")
            sents = split_sentences(raw_text)
            if len(sents) != 17:
                errors.append(
                    f"Topic {idx} P{p_idx} ({topic['title']}): expected 17 sentences, got {len(sents)}"
                )
            for s_idx, s in enumerate(sents, start=1):
                wc = len(s.split())
                if wc < 7 or wc > 32:
                    errors.append(
                        f"Topic {idx} P{p_idx} S{s_idx}: sentence word count {wc} outside 7..32 -> '{s[:60]}'"
                    )
                norm = s.lower()
                if norm in seen_sentences:
                    duplicate_count += 1
                seen_sentences.add(norm)

    if duplicate_count > 0:
        errors.append(f"Found {duplicate_count} duplicate sentences")

    if errors:
        print("VALIDATION FAILED:")
        for e in errors:
            print(" -", e)
        sys.exit(1)

    print(
        f"VALIDATION PASSED: {len(ALL_TOPICS)} topics, "
        f"{sum(len(t['paragraphs']) for t in ALL_TOPICS)} paragraphs, "
        f"{len(seen_sentences)} unique sentences!"
    )


def build_pdf(output_path: str):
    validate_all_topics()
    os.makedirs(os.path.dirname(output_path), exist_ok=True)

    page_w, page_h = A4  # 595.27 x 841.89 pt
    margin_x = 28
    content_w = page_w - 2 * margin_x

    styles = getSampleStyleSheet()
    body_style = ParagraphStyle(
        "DocBody",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=6.9,
        leading=8.05,
        textColor=colors.HexColor("#1e293b"),
        alignment=0,
    )
    title_style = ParagraphStyle(
        "TopicTitle",
        parent=styles["Heading1"],
        fontName="Helvetica-Bold",
        fontSize=11.5,
        leading=13.5,
        textColor=colors.HexColor("#0f172a"),
    )

    c = canvas.Canvas(output_path, pagesize=A4)
    c.setTitle("EnterpriseX ERP — 37-Topic Comprehensive Technical & Business Documentation")
    c.setAuthor("EnterpriseX Engineering")

    for topic in ALL_TOPICS:
        num = topic["num"]
        title = topic["title"]

        # Header Strip
        c.setFillColor(colors.HexColor("#0f172a"))
        c.rect(0, page_h - 28, page_w, 28, stroke=0, fill=1)
        c.setFillColor(colors.HexColor("#93c5fd"))
        c.setFont("Helvetica-Bold", 7.8)
        c.drawString(margin_x, page_h - 17, "ENTERPRISEX ERP  |  COMPREHENSIVE DOCUMENTATION")
        c.setFillColor(colors.white)
        c.setFont("Helvetica", 7.8)
        c.drawRightString(page_w - margin_x, page_h - 17, f"Topic {num:02d} of 37")

        # Topic Title Bar
        y_cursor = page_h - 38
        title_para = Paragraph(f"Topic {num}: {title}", title_style)
        tw, th = title_para.wrap(content_w, 36)
        title_para.drawOn(c, margin_x, y_cursor - th)
        y_cursor -= th + 3

        c.setStrokeColor(colors.HexColor("#2563eb"))
        c.setLineWidth(1.2)
        c.line(margin_x, y_cursor, page_w - margin_x, y_cursor)
        y_cursor -= 7

        # Draw all 7 paragraphs on this exact single page
        para_gap = 4.5
        for p_idx, para_raw in enumerate(topic["paragraphs"], start=1):
            para_text = " ".join(para_raw) if isinstance(para_raw, list) else para_raw
            p = Paragraph(para_text, body_style)
            pw, ph = p.wrap(content_w, y_cursor - 24)
            if y_cursor - ph < 24:
                raise RuntimeError(
                    f"Page overflow on Topic {num} ({title}) at paragraph {p_idx}! Remaining y={y_cursor - ph:.1f}"
                )
            p.drawOn(c, margin_x, y_cursor - ph)
            y_cursor -= ph + para_gap

        # Footer
        c.setStrokeColor(colors.HexColor("#cbd5e1"))
        c.setLineWidth(0.5)
        c.line(margin_x, 22, page_w - margin_x, 22)
        c.setFillColor(colors.HexColor("#64748b"))
        c.setFont("Helvetica", 7.2)
        c.drawString(margin_x, 12, "EnterpriseX — Integrated Finance, Procurement, Inventory & Sales ERP")
        c.drawRightString(page_w - margin_x, 12, f"Page {num} of 37")

        c.showPage()

    c.save()

    # Post-render verification using pypdf
    reader = PdfReader(output_path)
    assert len(reader.pages) == 37, f"Expected 37 pages, found {len(reader.pages)}"
    for i, page in enumerate(reader.pages, start=1):
        txt = page.extract_text() or ""
        assert f"Topic {i}:" in txt, f"Missing Topic {i} header on PDF page {i}"
        assert f"Page {i} of 37" in txt, f"Missing footer on PDF page {i}"
    print(f"PDF GENERATED & VERIFIED: {output_path} ({len(reader.pages)} pages)")


if __name__ == "__main__":
    out_file = os.path.join(ROOT_DIR, "docs", "EnterpriseX-37-Page-Documentation.pdf")
    build_pdf(out_file)
