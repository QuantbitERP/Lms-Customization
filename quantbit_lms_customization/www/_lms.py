from __future__ import annotations

import re

import frappe
from lms.www import _lms as base_lms

no_cache = 1


def get_context(context):
	base_ctx = base_lms.get_context()
	context.update(base_ctx)

	lms_html_path = frappe.get_app_path("lms", "www", "_lms.html")
	with open(lms_html_path, encoding="utf-8") as f:
		template_src = f.read()

	rendered = frappe.render_template(template_src, context)
	context.rendered_lms_body_prefix = re.sub(
		r"</body>\s*</html>\s*$",
		"",
		rendered,
		count=1,
		flags=re.IGNORECASE,
	)
	return context

