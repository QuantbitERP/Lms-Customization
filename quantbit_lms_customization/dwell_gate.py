from __future__ import annotations

import frappe
from lms.lms.utils import (
	can_modify_course,
	get_completed_lessons,
	get_lesson as base_get_lesson,
	get_membership,
	get_outline_chapter,
	get_outline_lessons,
)


def get_lesson_dwell_time() -> int:
	"""Return configured Lesson Dwell Time in seconds from LMS Settings (0 if disabled)."""
	try:
		val = frappe.db.get_single_value("LMS Settings", "lesson_dwell_time")
		seconds = int(val or 0)
		return seconds if seconds > 0 else 0
	except Exception:
		return 0


def get_ordered_course_lessons(course: str) -> list[dict]:
	"""Return all lessons of `course` in sequential outline order with unlock state."""
	chapters = get_outline_chapter(course)
	if not chapters:
		return []

	lesson_rows = get_outline_lessons([c.name for c in chapters])
	if not lesson_rows:
		return []

	chapter_idx_by_name = {c.name: c.idx for c in chapters}
	completed = get_completed_lessons(course, lesson_rows)
	dwell_time = get_lesson_dwell_time()

	# Sort globally by (chapter_idx, lesson_idx) so sequential progression crosses chapters cleanly.
	sorted_rows = sorted(
		lesson_rows,
		key=lambda lr: (chapter_idx_by_name.get(lr.chapter_name, 0), lr.lesson_idx or 0),
	)

	ordered: list[dict] = []
	prev_unlocked_and_complete = True
	for idx, lr in enumerate(sorted_rows):
		ch_idx = chapter_idx_by_name.get(lr.chapter_name, 0)
		ls_idx = lr.lesson_idx or 0
		is_complete = lr.name in completed
		unlocked = True if (dwell_time <= 0 or idx == 0) else prev_unlocked_and_complete
		ordered.append(
			{
				"number": f"{ch_idx}-{ls_idx}",
				"chapter_number": ch_idx,
				"lesson_number": ls_idx,
				"name": lr.name,
				"title": lr.title,
				"is_complete": is_complete,
				"unlocked": unlocked,
			}
		)
		prev_unlocked_and_complete = unlocked and is_complete

	return ordered


def get_dwell_status_payload(
	course: str,
	chapter: int | str | None = None,
	lesson: int | str | None = None,
) -> dict:
	"""Compute sequential lesson unlock state for a course and optional active lesson."""
	if not course or not frappe.db.exists("LMS Course", course):
		return {
			"course": course,
			"lesson_dwell_time": 0,
			"gating_enabled": False,
			"is_instructor": False,
			"is_enrolled": False,
			"ordered_lessons": [],
			"current_lesson": None,
		}

	dwell_time = get_lesson_dwell_time()
	is_instructor = bool(can_modify_course(course))
	is_enrolled = bool(get_membership(course)) if frappe.session.user != "Guest" else False
	ordered = get_ordered_course_lessons(course)

	current = None
	if chapter is not None and lesson is not None:
		try:
			target_num = f"{int(chapter)}-{int(lesson)}"
			current = next((item for item in ordered if item["number"] == target_num), None)
		except (TypeError, ValueError):
			current = None

	total_lessons = len(ordered)
	completed_count = sum(1 for item in ordered if item["is_complete"])
	progress_percent = min(100, round((completed_count / total_lessons) * 100)) if total_lessons else 0

	return {
		"course": course,
		"lesson_dwell_time": dwell_time,
		"gating_enabled": dwell_time > 0,
		"is_instructor": is_instructor,
		"is_enrolled": is_enrolled,
		"total_lessons": total_lessons,
		"completed_count": completed_count,
		"progress_percent": progress_percent,
		"ordered_lessons": ordered,
		"current_lesson": current,
	}


@frappe.whitelist(allow_guest=True)
def get_lesson_with_dwell_gate(course: str, chapter: int, lesson: int) -> dict:
	"""Override lms.lms.utils.get_lesson to enforce sequential lesson_dwell_time unlocking."""
	data = base_get_lesson(course=course, chapter=chapter, lesson=lesson)
	if not data or data.get("no_preview") or data.get("is_scorm_package"):
		return data

	dwell_time = get_lesson_dwell_time()
	if dwell_time <= 0 or can_modify_course(course):
		return data

	try:
		target_num = f"{int(chapter)}-{int(lesson)}"
	except (TypeError, ValueError):
		return data

	ordered = get_ordered_course_lessons(course)
	target = next((item for item in ordered if item["number"] == target_num), None)
	if target and not target["unlocked"]:
		return {
			"no_preview": 1,
			"dwell_locked": 1,
			"title": data.get("title"),
			"course_title": data.get("course_title"),
			"disable_self_learning": data.get("disable_self_learning"),
		}

	return data

