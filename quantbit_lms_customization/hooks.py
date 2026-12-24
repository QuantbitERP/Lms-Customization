app_name = "quantbit_lms_customization"
app_title = "Quantbit LMS Customization"
app_publisher = "Quantbit Technologies Pvt Ltd"
app_description = "PPT upload and lesson generation customization for Frappe LMS"
app_email = "contact@erpdata.in"
app_license = "mit"

# Apps
# ------------------

required_apps = ["lms"]

# Each item in the list will be shown as an app in the apps page
# add_to_apps_screen = [
# 	{
# 		"name": "quantbit_lms_customization",
# 		"logo": "/assets/quantbit_lms_customization/logo.png",
# 		"title": "Quantbit LMS Customization",
# 		"route": "/quantbit_lms_customization",
# 		"has_permission": "quantbit_lms_customization.api.permission.has_app_permission"
# 	}
# ]

# Includes in <head>
# ------------------

# include js, css files in header of desk.html
# app_include_css = "/assets/quantbit_lms_customization/css/quantbit_lms_customization.css"
# app_include_js = "/assets/quantbit_lms_customization/js/quantbit_lms_customization.js"

# include js, css files in header of web template
# web_include_css = "/assets/quantbit_lms_customization/css/quantbit_lms_customization.css"
# web_include_js = "/assets/quantbit_lms_customization/js/quantbit_lms_customization.js"

# include custom scss in every website theme (without file extension ".scss")
# website_theme_scss = "quantbit_lms_customization/public/scss/website"

# include js, css files in header of web form
# webform_include_js = {"doctype": "public/js/doctype.js"}
# webform_include_css = {"doctype": "public/css/doctype.css"}

# include js in page
# page_js = {"page" : "public/js/file.js"}

# include js in doctype views
doctype_js = {
	"LMS Course": "public/js/course_ppt_import.js",
	"Course Chapter": "public/js/course_ppt_import.js",
}
# doctype_list_js = {"doctype" : "public/js/doctype_list.js"}
# doctype_tree_js = {"doctype" : "public/js/doctype_tree.js"}
# doctype_calendar_js = {"doctype" : "public/js/doctype_calendar.js"}

# Svg Icons
# ------------------
# include app icons in desk
# app_include_icons = "quantbit_lms_customization/public/icons.svg"

# Home Pages
# ----------

# application home page (will override Website Settings)
# home_page = "login"

# website user home page (by Role)
# role_home_page = {
# 	"Role": "home_page"
# }

# Generators
# ----------

# automatically create page for each record of this doctype
# website_generators = ["Web Page"]

# automatically load and sync documents of this doctype from downstream apps
# importable_doctypes = [doctype_1]

# Jinja
# ----------

# add methods and filters to jinja environment
# jinja = {
# 	"methods": "quantbit_lms_customization.utils.jinja_methods",
# 	"filters": "quantbit_lms_customization.utils.jinja_filters"
# }

# Installation
# ------------

# before_install = "quantbit_lms_customization.install.before_install"
# after_install = "quantbit_lms_customization.install.after_install"

# Uninstallation
# ------------

# before_uninstall = "quantbit_lms_customization.uninstall.before_uninstall"
# after_uninstall = "quantbit_lms_customization.uninstall.after_uninstall"

# Integration Setup
# ------------------
# To set up dependencies/integrations with other apps
# Name of the app being installed is passed as an argument

# before_app_install = "quantbit_lms_customization.utils.before_app_install"
# after_app_install = "quantbit_lms_customization.utils.after_app_install"

# Integration Cleanup
# -------------------
# To clean up dependencies/integrations with other apps
# Name of the app being uninstalled is passed as an argument

# before_app_uninstall = "quantbit_lms_customization.utils.before_app_uninstall"
# after_app_uninstall = "quantbit_lms_customization.utils.after_app_uninstall"

# Build
# ------------------
# To hook into the build process

after_migrate = ["quantbit_lms_customization.progress_fix.sync_all_courses_progress"]

# Desk Notifications
# ------------------
# See frappe.core.notifications.get_notification_config

# notification_config = "quantbit_lms_customization.notifications.get_notification_config"

# Permissions
# -----------
# Permissions evaluated in scripted ways

# permission_query_conditions = {
# 	"Event": "frappe.desk.doctype.event.event.get_permission_query_conditions",
# }
#
# has_permission = {
# 	"Event": "frappe.desk.doctype.event.event.has_permission",
# }

# Document Events
# ---------------
# Hook on document methods and events

doc_events = {
	"LMS Course Progress": {
		"after_insert": "quantbit_lms_customization.progress_fix.on_course_progress_change",
		"on_update": "quantbit_lms_customization.progress_fix.on_course_progress_change",
		"after_delete": "quantbit_lms_customization.progress_fix.on_course_progress_change",
	},
	"Course Lesson": {
		"after_insert": "quantbit_lms_customization.progress_fix.on_course_structure_change",
		"after_delete": "quantbit_lms_customization.progress_fix.on_course_structure_change",
	},
	"Course Chapter": {
		"on_update": "quantbit_lms_customization.progress_fix.on_course_structure_change",
		"after_delete": "quantbit_lms_customization.progress_fix.on_course_structure_change",
	},
	"LMS Enrollment": {
		"after_insert": "quantbit_lms_customization.progress_fix.on_enrollment_change",
		"after_delete": "quantbit_lms_customization.progress_fix.on_enrollment_change",
	},
}

# Scheduled Tasks
# ---------------

# scheduler_events = {
# 	"all": [
# 		"quantbit_lms_customization.tasks.all"
# 	],
# 	"daily": [
# 		"quantbit_lms_customization.tasks.daily"
# 	],
# 	"hourly": [
# 		"quantbit_lms_customization.tasks.hourly"
# 	],
# 	"weekly": [
# 		"quantbit_lms_customization.tasks.weekly"
# 	],
# 	"monthly": [
# 		"quantbit_lms_customization.tasks.monthly"
# 	],
# }

# Testing
# -------

# before_tests = "quantbit_lms_customization.install.before_tests"

# Extend DocType Class
# ------------------------------
#
# Specify custom mixins to extend the standard doctype controller.
# extend_doctype_class = {
# 	"Task": "quantbit_lms_customization.custom.task.CustomTaskMixin"
# }

# Overriding Methods
# ------------------------------
#
override_whitelisted_methods = {
	"lms.lms.utils.get_lesson": "quantbit_lms_customization.dwell_gate.get_lesson_with_dwell_gate",
	"lms.lms.utils.get_course_details": "quantbit_lms_customization.progress_fix.get_course_details_fixed",
	"lms.lms.api.get_course_progress_distribution": "quantbit_lms_customization.progress_fix.get_course_progress_distribution_fixed",
	"lms.lms.api.get_lesson_completion_stats": "quantbit_lms_customization.progress_fix.get_lesson_completion_stats_fixed",
}
#
# each overriding function accepts a `data` argument;
# generated from the base implementation of the doctype dashboard,
# along with any modifications made in other Frappe apps
# override_doctype_dashboards = {
# 	"Task": "quantbit_lms_customization.task.get_dashboard_data"
# }

# exempt linked doctypes from being automatically cancelled
#
# auto_cancel_exempted_doctypes = ["Auto Repeat"]

# Ignore links to specified DocTypes when deleting documents
# -----------------------------------------------------------

# ignore_links_on_delete = ["Communication", "ToDo"]

# Request Events
# ----------------
# before_request = ["quantbit_lms_customization.utils.before_request"]
# after_request = ["quantbit_lms_customization.utils.after_request"]

# Job Events
# ----------
# before_job = ["quantbit_lms_customization.utils.before_job"]
# after_job = ["quantbit_lms_customization.utils.after_job"]

# User Data Protection
# --------------------

# user_data_fields = [
# 	{
# 		"doctype": "{doctype_1}",
# 		"filter_by": "{filter_by}",
# 		"redact_fields": ["{field_1}", "{field_2}"],
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_2}",
# 		"filter_by": "{filter_by}",
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_3}",
# 		"strict": False,
# 	},
# 	{
# 		"doctype": "{doctype_4}"
# 	}
# ]

# Authentication and authorization
# --------------------------------

# auth_hooks = [
# 	"quantbit_lms_customization.auth.validate"
# ]

# Automatically update python controller files with type annotations for this app.
# export_python_type_annotations = True

# default_log_clearing_doctypes = {
# 	"Logging DocType Name": 30  # days to retain logs
# }

# Translation
# ------------
# List of apps whose translatable strings should be excluded from this app's translations.
# ignore_translatable_strings_from = []

