from __future__ import annotations

import frappe
from frappe import _
from lms.lms.utils import can_modify_course

from quantbit_lms_customization.dwell_gate import get_dwell_status_payload
from quantbit_lms_customization.ppt_importer import get_capabilities, import_presentation


@frappe.whitelist(allow_guest=True)
def get_lesson_dwell_status(
	course: str,
	chapter: int | str | None = None,
	lesson: int | str | None = None,
) -> dict:
	"""Return LMS Settings lesson_dwell_time and per-lesson sequential unlock state."""
	return get_dwell_status_payload(course=course, chapter=chapter, lesson=lesson)


@frappe.whitelist()
def get_ppt_import_capabilities() -> dict:
	"""Return server PPT conversion capabilities for UI hints and validation."""
	return get_capabilities()


@frappe.whitelist()
def get_course_chapters(course: str) -> list[dict]:
	"""Return chapters in outline order for a course the user can edit."""
	if not course or not frappe.db.exists("LMS Course", course):
		frappe.throw(_("Invalid Course."))
	if not can_modify_course(course):
		frappe.throw(_("You do not have permission to view chapters for this course."), frappe.PermissionError)

	refs = frappe.get_all(
		"Chapter Reference",
		filters={"parent": course},
		fields=["chapter", "idx"],
		order_by="idx asc",
	)
	if not refs:
		return []

	chapters = frappe.get_all(
		"Course Chapter",
		filters={"name": ("in", [r.chapter for r in refs]), "is_scorm_package": 0},
		fields=["name", "title"],
	)
	title_map = {c.name: c.title for c in chapters}
	return [
		{"name": r.chapter, "title": title_map[r.chapter], "idx": r.idx}
		for r in refs
		if r.chapter in title_map
	]


@frappe.whitelist()
def import_ppt_to_lessons(
	ppt_file: str,
	course: str | None = None,
	chapter: str | None = None,
	create_new_chapter: int | bool = 0,
	chapter_title: str | None = None,
	import_docname: str | None = None,
) -> dict:
	"""Upload a PPT/PPTX file and create one Course Lesson per slide."""
	result = import_presentation(
		ppt_file=ppt_file,
		course=course,
		chapter=chapter,
		create_new_chapter=bool(int(create_new_chapter)) if isinstance(create_new_chapter, (int, str)) else bool(create_new_chapter),
		chapter_title=chapter_title,
	)

	if import_docname and frappe.db.exists("PPT Lesson Import", import_docname):
		doc = frappe.get_doc("PPT Lesson Import", import_docname)
		doc.check_permission("write")
		doc.record_import_result(result)

	return result

