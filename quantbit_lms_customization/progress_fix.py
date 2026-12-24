from __future__ import annotations

import frappe
from frappe import _
from frappe.query_builder import functions as fn
from frappe.utils import flt
from lms.lms.api import get_average_course_progress, get_progress_distribution
from lms.lms.utils import can_modify_course
from lms.lms.utils import get_course_details as base_get_course_details


def get_active_lesson_names(course: str) -> list[str]:
	"""Return distinct Course Lesson names currently linked in this course's outline."""
	chapters = frappe.get_all("Chapter Reference", filters={"parent": course}, pluck="chapter")
	if not chapters:
		return []
	lessons = frappe.get_all(
		"Lesson Reference",
		filters={"parent": ("in", chapters)},
		pluck="lesson",
	)
	# Preserve uniqueness while avoiding orphaned/deleted lesson references
	seen: set[str] = set()
	active: list[str] = []
	for lesson in lessons:
		if lesson and lesson not in seen and frappe.db.exists("Course Lesson", lesson):
			seen.add(lesson)
			active.append(lesson)
	return active


def compute_clamped_course_progress(course: str, member: str) -> float:
	"""Compute member's course completion % strictly across active outline lessons, clamped to [0, 100]."""
	active_lessons = get_active_lesson_names(course)
	total = len(active_lessons)
	if not total or not member:
		return 0.0

	completed = frappe.db.count(
		"LMS Course Progress",
		{
			"course": course,
			"member": member,
			"status": "Complete",
			"lesson": ("in", active_lessons),
		},
	)
	if completed >= total:
		return 100.0

	precision = frappe.get_system_settings("float_precision") or 3
	pct = flt((completed / total) * 100, precision)
	return max(0.0, min(100.0, pct))


def refresh_course_counts(course: str) -> tuple[int, int]:
	"""Keep cached LMS Course.lessons and LMS Course.enrollments accurate."""
	if not course or not frappe.db.exists("LMS Course", course):
		return 0, 0

	lessons_count = len(get_active_lesson_names(course))
	enrollments_count = frappe.db.count("LMS Enrollment", {"course": course})

	current = frappe.db.get_value("LMS Course", course, ["lessons", "enrollments"], as_dict=True) or {}
	updates = {}
	if int(current.get("lessons") or 0) != lessons_count:
		updates["lessons"] = lessons_count
	if int(current.get("enrollments") or 0) != enrollments_count:
		updates["enrollments"] = enrollments_count
	if updates:
		frappe.db.set_value("LMS Course", course, updates, update_modified=False)

	return lessons_count, enrollments_count


def sync_course_enrollments_progress(course: str) -> list[float]:
	"""Recompute and clamp LMS Enrollment.progress (0..100%) for all enrolled members of `course`."""
	refresh_course_counts(course)
	enrollments = frappe.get_all(
		"LMS Enrollment",
		filters={"course": course},
		fields=["name", "member", "progress"],
	)
	progress_values: list[float] = []
	for row in enrollments:
		accurate = compute_clamped_course_progress(course, row.member)
		if abs(flt(row.progress) - accurate) > 0.001 or flt(row.progress) > 100.0:
			frappe.db.set_value("LMS Enrollment", row.name, "progress", accurate, update_modified=False)
		progress_values.append(accurate)
	return progress_values


def sync_all_courses_progress():
	"""Repair any >100% enrollment progress or stale course lesson/enrollment counts across all courses."""
	for course in frappe.get_all("LMS Course", pluck="name"):
		sync_course_enrollments_progress(course)


def on_course_progress_change(doc, method=None):
	"""Ensure LMS Enrollment.progress stays clamped in [0, 100] after any LMS Course Progress write/delete."""
	course = doc.get("course") or (
		frappe.db.get_value("Course Lesson", doc.get("lesson"), "course") if doc.get("lesson") else None
	)
	member = doc.get("member")
	if not course or not member:
		return

	enrollment = frappe.db.get_value(
		"LMS Enrollment",
		{"course": course, "member": member},
		["name", "progress"],
		as_dict=True,
	)
	if not enrollment:
		return

	accurate = compute_clamped_course_progress(course, member)
	if abs(flt(enrollment.progress) - accurate) > 0.001 or flt(enrollment.progress) > 100.0:
		frappe.db.set_value("LMS Enrollment", enrollment.name, "progress", accurate, update_modified=False)


def on_course_structure_change(doc, method=None):
	"""Keep LMS Course.lessons and enrollment progress synced when lessons/chapters change."""
	course = doc.get("course")
	if not course and doc.doctype == "Course Chapter":
		course = frappe.db.get_value("Chapter Reference", {"chapter": doc.name}, "parent")
	if course and frappe.db.exists("LMS Course", course):
		sync_course_enrollments_progress(course)


def on_enrollment_change(doc, method=None):
	"""Keep LMS Course.enrollments synced when enrollments are created or deleted."""
	if doc.get("course") and frappe.db.exists("LMS Course", doc.course):
		refresh_course_counts(doc.course)


@frappe.whitelist(allow_guest=True)
def get_course_details_fixed(course: str):
	"""Override lms.lms.utils.get_course_details so lesson/enrollment totals reflect live counts."""
	data = base_get_course_details(course=course)
	if not data:
		return data
	lessons_count, enrollments_count = refresh_course_counts(course)
	data["lessons"] = lessons_count
	data["enrollments"] = enrollments_count
	if data.get("membership") and isinstance(data["membership"], dict):
		data["membership"]["progress"] = min(100.0, flt(data["membership"].get("progress") or 0))
	return data


@frappe.whitelist()
def get_course_progress_distribution_fixed(course: str):
	"""Override lms.lms.api.get_course_progress_distribution with clamped [0, 100] progress."""
	if not can_modify_course(course):
		frappe.throw(
			_("You do not have permission to access this course's progress data."),
			frappe.PermissionError,
		)

	all_progress = sync_course_enrollments_progress(course)
	average_progress = min(100.0, flt(get_average_course_progress(all_progress)))
	progress_distribution = get_progress_distribution(all_progress)

	return {
		"average_progress": average_progress,
		"progress_distribution": progress_distribution,
	}


@frappe.whitelist()
def get_lesson_completion_stats_fixed(course: str):
	"""Override lms.lms.api.get_lesson_completion_stats to count distinct enrolled members capped at 100%."""
	roles = frappe.get_roles()
	if "Course Creator" not in roles and "Moderator" not in roles:
		frappe.throw(_("You do not have permission to access lesson completion stats."))

	_, enrollments_count = refresh_course_counts(course)
	enrolled_members = frappe.get_all("LMS Enrollment", filters={"course": course}, pluck="member")

	CourseProgress = frappe.qb.DocType("LMS Course Progress")
	LessonReference = frappe.qb.DocType("Lesson Reference")
	ChapterReference = frappe.qb.DocType("Chapter Reference")
	Lesson = frappe.qb.DocType("Course Lesson")

	join_cond = (
		(CourseProgress.lesson == LessonReference.lesson)
		& (CourseProgress.course == course)
		& (CourseProgress.status == "Complete")
	)
	if enrolled_members:
		join_cond = join_cond & CourseProgress.member.isin(enrolled_members)
	else:
		# No enrolled members -> 0 completions
		join_cond = join_cond & (CourseProgress.member == "__no_enrolled_member__")

	rows = (
		frappe.qb.from_(LessonReference)
		.join(ChapterReference)
		.on(LessonReference.parent == ChapterReference.chapter)
		.join(Lesson)
		.on(LessonReference.lesson == Lesson.name)
		.left_join(CourseProgress)
		.on(join_cond)
		.select(
			LessonReference.idx,
			ChapterReference.idx.as_("chapter_idx"),
			CourseProgress.lesson,
			Lesson.title,
			Lesson.name.as_("lesson_name"),
			fn.Count(CourseProgress.member).distinct().as_("completion_count"),
		)
		.where(ChapterReference.parent == course)
		.groupby(LessonReference.lesson)
		.orderby(ChapterReference.idx, LessonReference.idx)
		.run(as_dict=True)
	)

	for row in rows:
		row["completion_count"] = min(int(row.get("completion_count") or 0), enrollments_count)

	return rows
