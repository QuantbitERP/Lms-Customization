# Copyright (c) 2026, Quantbit Technologies Pvt Ltd and Contributors
# See license.txt

from __future__ import annotations

import io
import json
import tempfile
from pathlib import Path

import frappe
from frappe.tests import IntegrationTestCase
from PIL import Image
from pptx import Presentation
from pptx.util import Inches, Pt

from quantbit_lms_customization.dwell_gate import get_dwell_status_payload, get_lesson_with_dwell_gate
from quantbit_lms_customization.ppt_importer import import_presentation


def _build_sample_pptx(path: str) -> None:
	prs = Presentation()

	# Slide 1: title + bullets + speaker notes
	slide1 = prs.slides.add_slide(prs.slide_layouts[1])
	slide1.shapes.title.text = "Introduction to ERP"
	tf = slide1.placeholders[1].text_frame
	tf.text = "Module overview"
	p2 = tf.add_paragraph()
	p2.text = "Course goals"
	slide1.notes_slide.notes_text_frame.text = "Instructor note 1"

	# Slide 2: title + table + embedded PNG image
	slide2 = prs.slides.add_slide(prs.slide_layouts[5])
	slide2.shapes.title.text = "System Architecture"
	table_shape = slide2.shapes.add_table(3, 2, Inches(0.5), Inches(1.5), Inches(4), Inches(1.5))
	table = table_shape.table
	table.cell(0, 0).text = "Layer"
	table.cell(0, 1).text = "Tech"
	table.cell(1, 0).text = "Backend"
	table.cell(1, 1).text = "Frappe"
	table.cell(2, 0).text = "Frontend"
	table.cell(2, 1).text = "Vue"

	img_buf = io.BytesIO()
	Image.new("RGB", (40, 40), color=(20, 120, 200)).save(img_buf, format="PNG")
	img_buf.seek(0)
	slide2.shapes.add_picture(img_buf, Inches(5.0), Inches(1.5), Inches(1.5), Inches(1.5))

	# Slide 3: blank layout with small running header + large slide title (no title placeholder)
	slide3 = prs.slides.add_slide(prs.slide_layouts[6])
	hdr = slide3.shapes.add_textbox(Inches(0.5), Inches(0.2), Inches(2), Inches(0.3))
	hdr_run = hdr.text_frame.paragraphs[0].add_run()
	hdr_run.text = "WmsPro"
	hdr_run.font.size = Pt(8)

	title_tb = slide3.shapes.add_textbox(Inches(0.5), Inches(0.8), Inches(6), Inches(0.8))
	title_run = title_tb.text_frame.paragraphs[0].add_run()
	title_run.text = "What is WmsPro?"
	title_run.font.size = Pt(24)

	body_tb = slide3.shapes.add_textbox(Inches(0.5), Inches(1.8), Inches(6), Inches(1))
	body_run = body_tb.text_frame.paragraphs[0].add_run()
	body_run.text = "Summary slide content"
	body_run.font.size = Pt(12)

	prs.save(path)


class TestPPTLessonImport(IntegrationTestCase):
	def test_import_pptx_creates_lesson_per_slide(self):
		course = frappe.get_doc(
			{
				"doctype": "LMS Course",
				"title": f"Test PPT Course {frappe.generate_hash(length=6)}",
				"short_introduction": "Test course for PPT import",
				"description": "Test description",
				"instructors": [{"instructor": "Administrator"}],
			}
		).insert()

		with tempfile.TemporaryDirectory() as tmpdir:
			pptx_path = str(Path(tmpdir) / "sample_deck.pptx")
			_build_sample_pptx(pptx_path)
			with open(pptx_path, "rb") as f:
				ppt_file = frappe.get_doc(
					{
						"doctype": "File",
						"file_name": "sample_deck.pptx",
						"content": f.read(),
						"is_private": 1,
					}
				).save(ignore_permissions=True)

		result = import_presentation(
			ppt_file=ppt_file.name,
			course=course.name,
			create_new_chapter=True,
			chapter_title="Deck Chapter",
		)

		self.assertEqual(result["total_slides"], 3)
		self.assertEqual(result["chapter_title"], "Deck Chapter")
		self.assertEqual(len(result["lessons"]), 3)

		lesson1 = frappe.get_doc("Course Lesson", result["lessons"][0]["name"])
		self.assertEqual(lesson1.title, "Introduction to ERP")
		blocks1 = json.loads(lesson1.content)["blocks"]
		self.assertEqual(blocks1[0]["type"], "header")
		self.assertTrue(any(b["type"] == "list" for b in blocks1))
		self.assertIn("Instructor note 1", lesson1.instructor_content)

		lesson2 = frappe.get_doc("Course Lesson", result["lessons"][1]["name"])
		self.assertEqual(lesson2.title, "System Architecture")
		blocks2 = json.loads(lesson2.content)["blocks"]
		self.assertTrue(any(b["type"] == "table" for b in blocks2))
		upload_blocks2 = [b for b in blocks2 if b["type"] == "upload"]
		self.assertEqual(len(upload_blocks2), 1)
		self.assertTrue(
			frappe.db.exists(
				"File",
				{
					"file_url": upload_blocks2[0]["data"]["file_url"],
					"attached_to_doctype": "Course Lesson",
					"attached_to_name": lesson2.name,
				},
			)
		)

		lesson3 = frappe.get_doc("Course Lesson", result["lessons"][2]["name"])
		self.assertEqual(lesson3.title, "What is WmsPro?")
