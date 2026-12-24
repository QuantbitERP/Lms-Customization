from __future__ import annotations

import html
import io
import json
import os
import re
import shutil
import subprocess
import tempfile
from collections import Counter
from pathlib import Path

import frappe
from frappe import _
from lms.lms.utils import can_modify_course
from PIL import Image
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

MAX_LESSON_TITLE_LEN = 120
SUPPORTED_IMAGE_EXTS = {"png", "jpg", "jpeg", "gif", "webp"}
PPT_EXTENSIONS = {".ppt", ".pptx"}
EDITORJS_VERSION = "2.29.1"


def find_soffice() -> str | None:
	"""Return the LibreOffice binary path if installed on this host."""
	return shutil.which("soffice") or shutil.which("libreoffice")


def get_capabilities() -> dict:
	"""Report available server-side PowerPoint conversion capabilities."""
	has_libreoffice = bool(find_soffice())
	return {
		"libreoffice_available": has_libreoffice,
		"supported_extensions": [".pptx", ".ppt"] if has_libreoffice else [".pptx"],
		"mode": "libreoffice_slides" if has_libreoffice else "python_pptx_blocks",
	}


def _truncate_title(title: str, fallback: str) -> str:
	cleaned = re.sub(r"\s+", " ", (title or "")).strip()
	if not cleaned:
		return fallback
	if len(cleaned) <= MAX_LESSON_TITLE_LEN:
		return cleaned
	cut = cleaned[: MAX_LESSON_TITLE_LEN - 1].rsplit(" ", 1)[0]
	if len(cut) < 20:
		cut = cleaned[: MAX_LESSON_TITLE_LEN - 1]
	return f"{cut}…"


def _resolve_ppt_file(ppt_file: str):
	"""Resolve a File docname or file_url to a File document and verify its extension."""
	if not ppt_file or not isinstance(ppt_file, str):
		frappe.throw(_("Please provide a PowerPoint file (.pptx or .ppt)."))

	file_doc = None
	if frappe.db.exists("File", ppt_file):
		file_doc = frappe.get_doc("File", ppt_file)
	else:
		file_name = frappe.db.get_value("File", {"file_url": ppt_file}, "name", order_by="creation desc")
		if file_name:
			file_doc = frappe.get_doc("File", file_name)

	if not file_doc:
		frappe.throw(_("Uploaded file {0} could not be found.").format(frappe.bold(ppt_file)))

	full_path = file_doc.get_full_path()
	if not full_path or not os.path.isfile(full_path):
		frappe.throw(_("PowerPoint file is missing on disk: {0}").format(file_doc.file_name))

	ext = Path(file_doc.file_name or full_path).suffix.lower()
	if ext not in PPT_EXTENSIONS:
		frappe.throw(_("Only .pptx and .ppt files are supported."))

	return file_doc, full_path, ext


def _resolve_target_chapter(
	*,
	course: str | None = None,
	chapter: str | None = None,
	create_new_chapter: bool = False,
	chapter_title: str | None = None,
	source_filename: str = "",
) -> tuple[str, str, str]:
	"""Validate permissions and resolve or create the destination (course, chapter, title)."""
	if create_new_chapter:
		if not course or not frappe.db.exists("LMS Course", course):
			frappe.throw(_("Please select a valid Course."))
		if not can_modify_course(course):
			frappe.throw(_("You do not have permission to modify this course."), frappe.PermissionError)

		stem = Path(source_filename or "Presentation").stem.replace("_", " ").strip()
		resolved_title = (chapter_title or "").strip() or stem or _("Imported Presentation")

		chapter_doc = frappe.new_doc("Course Chapter")
		chapter_doc.update({"title": resolved_title, "course": course})
		chapter_doc.save()

		course_doc = frappe.get_doc("LMS Course", course)
		course_doc.append("chapters", {"chapter": chapter_doc.name})
		course_doc.save()
		return course, chapter_doc.name, chapter_doc.title

	if not chapter or not frappe.db.exists("Course Chapter", chapter):
		frappe.throw(_("Please select a valid Chapter."))

	chapter_row = frappe.db.get_value(
		"Course Chapter", chapter, ["course", "title", "is_scorm_package"], as_dict=True
	)
	resolved_course = course or (chapter_row.course if chapter_row else None)
	if not resolved_course:
		resolved_course = frappe.db.get_value("Chapter Reference", {"chapter": chapter}, "parent")
	if not resolved_course:
		frappe.throw(_("Could not determine the Course for Chapter {0}.").format(chapter))
	if not can_modify_course(resolved_course):
		frappe.throw(_("You do not have permission to modify this course."), frappe.PermissionError)
	if chapter_row and chapter_row.is_scorm_package:
		frappe.throw(_("Cannot import PPT slides into a SCORM chapter."))

	return resolved_course, chapter, (chapter_row.title if chapter_row else chapter)


def _create_lesson_record(title: str, chapter: str, course: str, idx: int):
	"""Insert Course Lesson and link it via Lesson Reference so files can attach to it."""
	lesson = frappe.new_doc("Course Lesson")
	lesson.update({"title": title, "chapter": chapter, "course": course})
	lesson.insert()

	lesson_ref = frappe.new_doc("Lesson Reference")
	lesson_ref.update(
		{
			"lesson": lesson.name,
			"idx": idx,
			"parent": chapter,
			"parenttype": "Course Chapter",
			"parentfield": "lessons",
		}
	)
	lesson_ref.insert()
	return lesson


def _normalize_image_bytes(image_bytes: bytes, ext: str) -> tuple[bytes, str]:
	clean_ext = (ext or "png").lower().lstrip(".")
	if clean_ext in SUPPORTED_IMAGE_EXTS:
		return image_bytes, clean_ext
	with Image.open(io.BytesIO(image_bytes)) as img:
		if img.mode not in ("RGB", "RGBA"):
			img = img.convert("RGBA")
		out = io.BytesIO()
		img.save(out, format="PNG")
		return out.getvalue(), "png"


def _save_lesson_image(image_bytes: bytes, filename: str, ext: str, lesson_name: str) -> dict:
	normalized_bytes, normalized_ext = _normalize_image_bytes(image_bytes, ext)
	stem = Path(filename).stem
	safe_name = f"{stem}.{normalized_ext}"

	file_doc = frappe.get_doc(
		{
			"doctype": "File",
			"file_name": safe_name,
			"content": normalized_bytes,
			"is_private": 1,
			"attached_to_doctype": "Course Lesson",
			"attached_to_name": lesson_name,
			"attached_to_field": "content",
		}
	)
	file_doc.save(ignore_permissions=True)
	return {
		"file_url": file_doc.file_url,
		"file_type": normalized_ext.upper(),
	}


def _format_paragraph_html(paragraph) -> str:
	parts = []
	if paragraph.runs:
		for run in paragraph.runs:
			text = html.escape(run.text or "")
			if not text:
				continue
			if run.font.bold:
				text = f"<b>{text}</b>"
			if run.font.italic:
				text = f"<i>{text}</i>"
			parts.append(text)
	else:
		parts.append(html.escape(paragraph.text or ""))
	return "".join(parts).strip()


def _is_bullet_paragraph(paragraph) -> bool:
	if paragraph.level and paragraph.level > 0:
		return True
	p_pr = getattr(paragraph._p, "pPr", None)
	if p_pr is None:
		return False
	for child in p_pr:
		tag = child.tag.split("}")[-1]
		if tag in ("buChar", "buAutoNum", "buBlip"):
			return True
	return False


def _is_ordered_paragraph(paragraph) -> bool:
	p_pr = getattr(paragraph._p, "pPr", None)
	if p_pr is None:
		return False
	for child in p_pr:
		if child.tag.split("}")[-1] == "buAutoNum":
			return True
	return False


def _shape_font_size_pt(shape) -> float:
	"""Return the largest explicit font size (in pt) inside a text shape."""
	sizes: list[float] = []
	for para in shape.text_frame.paragraphs:
		if para.font and para.font.size:
			sizes.append(para.font.size.pt)
		p_pr = getattr(para._p, "pPr", None)
		if p_pr is not None:
			for child in p_pr:
				if child.tag.endswith("defRPr") and child.get("sz"):
					try:
						sizes.append(int(child.get("sz")) / 100.0)
					except ValueError:
						pass
		for run in para.runs:
			if run.font and run.font.size:
				sizes.append(run.font.size.pt)
	return max(sizes) if sizes else 12.0


def _collect_repeated_texts(prs: Presentation) -> set[str]:
	"""Detect recurring header/footer/watermark strings shared across >=40% of slides."""
	slide_count = len(prs.slides)
	if slide_count < 3:
		return set()
	freq: Counter[str] = Counter()
	for slide in prs.slides:
		seen = set()
		for shape in _iter_sorted_shapes(slide.shapes):
			if shape.has_text_frame:
				txt = re.sub(r"\s+", " ", shape.text_frame.text or "").strip()
				if txt:
					seen.add(txt)
		for txt in seen:
			freq[txt] += 1
	threshold = max(3, int(slide_count * 0.4))
	return {txt for txt, count in freq.items() if count >= threshold}


def _extract_slide_title(
	slide, slide_idx: int, repeated_texts: set[str] | None = None
) -> tuple[str, object | None]:
	title_shape = getattr(slide.shapes, "title", None)
	if title_shape is not None and title_shape.has_text_frame:
		raw_title = title_shape.text_frame.text.strip()
		if raw_title:
			return _truncate_title(raw_title, f"Slide {slide_idx}"), title_shape

	repeated = repeated_texts or set()
	candidates = []
	for shape in _iter_sorted_shapes(slide.shapes):
		if not shape.has_text_frame:
			continue
		txt = re.sub(r"\s+", " ", shape.text_frame.text or "").strip()
		if not txt:
			continue
		font_pt = _shape_font_size_pt(shape)
		top = getattr(shape, "top", 0) or 0
		left = getattr(shape, "left", 0) or 0
		is_num_only = bool(re.fullmatch(r"0?\d{1,3}", txt))
		is_repeated = txt in repeated
		candidates.append((0 if is_num_only else 1, 0 if is_repeated else 1, font_pt, -top, -left, txt, shape))

	if candidates:
		candidates.sort(key=lambda item: (item[0], item[1], item[2], item[3], item[4]), reverse=True)
		best = candidates[0]
		return _truncate_title(best[5], f"Slide {slide_idx}"), best[6]

	return f"Slide {slide_idx}", None


def _extract_notes_blocks(slide) -> list[dict]:
	if not getattr(slide, "has_notes_slide", False):
		return []
	notes_tf = slide.notes_slide.notes_text_frame
	if not notes_tf:
		return []
	blocks = []
	for para in notes_tf.paragraphs:
		content = _format_paragraph_html(para)
		if content:
			blocks.append({"type": "paragraph", "data": {"text": content}})
	return blocks


def _iter_sorted_shapes(shapes):
	for shape in sorted(shapes, key=lambda s: (getattr(s, "top", 0) or 0, getattr(s, "left", 0) or 0)):
		if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
			yield from _iter_sorted_shapes(shape.shapes)
		else:
			yield shape


def _text_frame_to_blocks(text_frame, is_title_shape: bool = False) -> list[dict]:
	paragraphs = [
		(para, _format_paragraph_html(para))
		for para in text_frame.paragraphs
		if (para.text or "").strip()
	]
	if not paragraphs:
		return []

	if is_title_shape:
		joined = " ".join(text for _, text in paragraphs)
		return [{"type": "header", "data": {"text": joined, "level": 2}}]

	blocks = []
	list_items = []
	list_style = "unordered"
	has_explicit_bullets = any(_is_bullet_paragraph(p) for p, _ in paragraphs)
	treat_as_list = has_explicit_bullets or len(paragraphs) > 1

	for para, content in paragraphs:
		if treat_as_list and (_is_bullet_paragraph(para) or len(paragraphs) > 1):
			if not list_items and _is_ordered_paragraph(para):
				list_style = "ordered"
			list_items.append({"content": content, "items": []})
		else:
			if list_items:
				blocks.append({"type": "list", "data": {"style": list_style, "items": list_items}})
				list_items = []
			blocks.append({"type": "paragraph", "data": {"text": content}})

	if list_items:
		blocks.append({"type": "list", "data": {"style": list_style, "items": list_items}})

	return blocks


def _table_to_block(table) -> dict | None:
	rows = []
	for row in table.rows:
		rows.append([html.escape((cell.text or "").strip()) for cell in row.cells])
	if not rows or not rows[0]:
		return None
	return {
		"type": "table",
		"data": {
			"withHeadings": len(rows) > 1,
			"content": rows,
		},
	}


def _import_via_libreoffice(
	*,
	soffice_bin: str,
	file_path: str,
	ext: str,
	course: str,
	chapter: str,
	start_idx: int,
) -> list[dict]:
	prs = Presentation(file_path) if ext == ".pptx" else None
	repeated_texts = _collect_repeated_texts(prs) if prs is not None else set()
	created = []

	with tempfile.TemporaryDirectory(prefix="qbit_ppt_") as tmpdir:
		result = subprocess.run(
			[
				soffice_bin,
				"--headless",
				"--norestore",
				"--convert-to",
				"pdf",
				"--outdir",
				tmpdir,
				file_path,
			],
			capture_output=True,
			text=True,
			timeout=180,
		)
		if result.returncode != 0:
			frappe.throw(
				_("LibreOffice failed to convert presentation: {0}").format(
					result.stderr or result.stdout or _("Unknown error")
				)
			)

		pdf_candidates = list(Path(tmpdir).glob("*.pdf"))
		if not pdf_candidates:
			frappe.throw(_("Presentation conversion produced no PDF output."))

		try:
			import fitz
		except ImportError:
			frappe.throw(
				_("PyMuPDF (fitz) is required to render LibreOffice PDF slides. Please install pymupdf.")
			)

		pdf_doc = fitz.open(str(pdf_candidates[0]))
		try:
			total_pages = len(pdf_doc)
			if total_pages == 0:
				frappe.throw(_("The uploaded presentation contains no slides."))

			for page_idx in range(total_pages):
				slide_num = page_idx + 1
				slide = prs.slides[page_idx] if (prs and page_idx < len(prs.slides)) else None
				if slide is not None:
					title, _ = _extract_slide_title(slide, slide_num, repeated_texts)
					notes_blocks = _extract_notes_blocks(slide)
				else:
					title = f"Slide {slide_num}"
					notes_blocks = []

				lesson = _create_lesson_record(title, chapter, course, start_idx + page_idx)
				pix = pdf_doc[page_idx].get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
				img_info = _save_lesson_image(
					pix.tobytes("png"),
					f"slide_{slide_num}.png",
					"png",
					lesson.name,
				)

				blocks = [
					{"type": "header", "data": {"text": html.escape(title), "level": 2}},
					{"type": "upload", "data": img_info},
				]
				lesson.content = json.dumps({"blocks": blocks, "version": EDITORJS_VERSION})
				if notes_blocks:
					lesson.instructor_content = json.dumps(
						{"blocks": notes_blocks, "version": EDITORJS_VERSION}
					)
				lesson.save()
				created.append({"name": lesson.name, "title": lesson.title, "slide_number": slide_num})
		finally:
			pdf_doc.close()

	return created


def _import_via_python_pptx(
	*,
	file_path: str,
	course: str,
	chapter: str,
	start_idx: int,
) -> list[dict]:
	prs = Presentation(file_path)
	if not len(prs.slides):
		frappe.throw(_("The uploaded PowerPoint presentation contains no slides."))

	repeated_texts = _collect_repeated_texts(prs)
	created = []
	for slide_idx, slide in enumerate(prs.slides, start=1):
		title, title_shape = _extract_slide_title(slide, slide_idx, repeated_texts)
		lesson = _create_lesson_record(title, chapter, course, start_idx + slide_idx - 1)

		blocks = []
		image_counter = 0
		has_header = False

		for shape in _iter_sorted_shapes(slide.shapes):
			if shape == title_shape and shape.has_text_frame:
				title_blocks = _text_frame_to_blocks(shape.text_frame, is_title_shape=True)
				if title_blocks:
					blocks.extend(title_blocks)
					has_header = True
				continue

			if shape.shape_type == MSO_SHAPE_TYPE.PICTURE or getattr(shape, "image", None) is not None:
				try:
					image = shape.image
					image_counter += 1
					img_info = _save_lesson_image(
						image.blob,
						f"slide_{slide_idx}_img_{image_counter}.{image.ext}",
						image.ext,
						lesson.name,
					)
					blocks.append({"type": "upload", "data": img_info})
				except Exception:
					frappe.log_error(frappe.get_traceback(), "PPT Slide Image Extraction Error")
				continue

			if shape.has_table:
				table_block = _table_to_block(shape.table)
				if table_block:
					blocks.append(table_block)
				continue

			if shape.has_text_frame:
				blocks.extend(_text_frame_to_blocks(shape.text_frame, is_title_shape=False))

		if not has_header:
			blocks.insert(0, {"type": "header", "data": {"text": html.escape(title), "level": 2}})

		lesson.content = json.dumps({"blocks": blocks, "version": EDITORJS_VERSION})
		notes_blocks = _extract_notes_blocks(slide)
		if notes_blocks:
			lesson.instructor_content = json.dumps({"blocks": notes_blocks, "version": EDITORJS_VERSION})
		lesson.save()
		created.append({"name": lesson.name, "title": lesson.title, "slide_number": slide_idx})

	return created


def import_presentation(
	*,
	ppt_file: str,
	course: str | None = None,
	chapter: str | None = None,
	create_new_chapter: bool = False,
	chapter_title: str | None = None,
) -> dict:
	"""Convert a PPT/PPTX file into per-slide Course Lessons inside a Course Chapter."""
	file_doc, full_path, ext = _resolve_ppt_file(ppt_file)
	soffice_bin = find_soffice()

	if ext == ".ppt" and not soffice_bin:
		frappe.throw(
			_(
				"Legacy .ppt files require LibreOffice (soffice) on the server. "
				"Please save your presentation as .pptx and upload again, or install libreoffice-impress."
			)
		)

	resolved_course, resolved_chapter, resolved_chapter_title = _resolve_target_chapter(
		course=course,
		chapter=chapter,
		create_new_chapter=bool(int(create_new_chapter)) if isinstance(create_new_chapter, (int, str)) else bool(create_new_chapter),
		chapter_title=chapter_title,
		source_filename=file_doc.file_name,
	)

	start_idx = frappe.db.count("Lesson Reference", {"parent": resolved_chapter}) + 1

	if soffice_bin:
		mode = "libreoffice_slides"
		lessons = _import_via_libreoffice(
			soffice_bin=soffice_bin,
			file_path=full_path,
			ext=ext,
			course=resolved_course,
			chapter=resolved_chapter,
			start_idx=start_idx,
		)
	else:
		mode = "python_pptx_blocks"
		lessons = _import_via_python_pptx(
			file_path=full_path,
			course=resolved_course,
			chapter=resolved_chapter,
			start_idx=start_idx,
		)

	from quantbit_lms_customization.progress_fix import refresh_course_counts

	refresh_course_counts(resolved_course)

	return {
		"course": resolved_course,
		"chapter": resolved_chapter,
		"chapter_title": resolved_chapter_title,
		"mode": mode,
		"total_slides": len(lessons),
		"lessons": lessons,
	}

