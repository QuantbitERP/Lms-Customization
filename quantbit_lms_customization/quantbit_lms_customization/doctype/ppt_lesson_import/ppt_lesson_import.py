# Copyright (c) 2026, Quantbit Technologies Pvt Ltd and contributors
# For license information, please see license.txt

from __future__ import annotations

import frappe
from frappe import _
from frappe.model.document import Document

from quantbit_lms_customization.ppt_importer import import_presentation


class PPTLessonImport(Document):
	def validate(self):
		if not self.create_new_chapter and not self.chapter:
			frappe.throw(_("Please select a Chapter or check Create New Chapter."))
		if self.chapter and self.course:
			chapter_course = frappe.db.get_value("Course Chapter", self.chapter, "course")
			if chapter_course and chapter_course != self.course:
				frappe.throw(_("Chapter {0} does not belong to Course {1}.").format(self.chapter, self.course))

	def record_import_result(self, result: dict) -> None:
		"""Persist conversion results onto this import record."""
		self.chapter = result["chapter"]
		self.create_new_chapter = 0
		self.chapter_title = result["chapter_title"]
		self.conversion_mode = result["mode"]
		self.total_slides = result["total_slides"]
		self.status = "Completed"
		self.error_log = ""
		self.set("lessons", [])
		for item in result["lessons"]:
			self.append(
				"lessons",
				{
					"slide_number": item["slide_number"],
					"lesson": item["name"],
					"lesson_title": item["title"],
				},
			)
		self.save(ignore_permissions=True)

	@frappe.whitelist()
	def generate_lessons(self) -> dict:
		"""Convert the attached PPT/PPTX file into per-slide Course Lessons."""
		self.check_permission("write")
		try:
			result = import_presentation(
				ppt_file=self.ppt_file,
				course=self.course,
				chapter=self.chapter,
				create_new_chapter=bool(self.create_new_chapter),
				chapter_title=self.chapter_title,
			)
			self.record_import_result(result)
			return result
		except Exception as exc:
			self.db_set("status", "Failed", update_modified=False)
			self.db_set("error_log", str(exc)[:500], update_modified=False)
			raise

