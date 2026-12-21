// Copyright (c) 2026, Quantbit Technologies Pvt Ltd and contributors
// Desk form integration for uploading a PPT/PPTX and creating per-slide lessons.

(function () {
	function openPptUploadDialog({ course, chapter, allowChapterChoice, onSuccess }) {
		const fields = [
			{
				fieldname: "ppt_file",
				fieldtype: "Attach",
				label: __("PPT / PPTX File"),
				reqd: 1,
				description: __("Each slide in the presentation will create one Course Lesson."),
			},
		];

		if (allowChapterChoice) {
			fields.push(
				{
					fieldname: "create_new_chapter",
					fieldtype: "Check",
					label: __("Create New Chapter"),
					default: 0,
				},
				{
					fieldname: "chapter",
					fieldtype: "Link",
					label: __("Target Chapter"),
					options: "Course Chapter",
					depends_on: "eval:!doc.create_new_chapter",
					mandatory_depends_on: "eval:!doc.create_new_chapter",
					get_query: () => ({
						filters: {
							course: course,
							is_scorm_package: 0,
						},
					}),
				},
				{
					fieldname: "chapter_title",
					fieldtype: "Data",
					label: __("New Chapter Title"),
					depends_on: "eval:doc.create_new_chapter",
					description: __("Optional. Defaults to the PPT filename."),
				}
			);
		}

		const dialog = new frappe.ui.Dialog({
			title: __("Upload PPT to Create Lessons"),
			fields,
			primary_action_label: __("Create Lessons"),
			primary_action(values) {
				if (!values.ppt_file) {
					frappe.msgprint(__("Please attach a .pptx or .ppt file."));
					return;
				}
				const targetChapter = allowChapterChoice ? values.chapter : chapter;
				const createNew = allowChapterChoice ? Boolean(values.create_new_chapter) : false;

				dialog.hide();
				frappe.call({
					method: "quantbit_lms_customization.api.import_ppt_to_lessons",
					args: {
						ppt_file: values.ppt_file,
						course: course,
						chapter: targetChapter,
						create_new_chapter: createNew ? 1 : 0,
						chapter_title: values.chapter_title || "",
					},
					freeze: true,
					freeze_message: __("Converting PPT slides into lessons..."),
					callback(r) {
						if (r.message) {
							const res = r.message;
							frappe.show_alert({
								message: __("Created {0} lessons in chapter {1}", [
									res.total_slides,
									res.chapter_title,
								]),
								indicator: "green",
							});
							if (onSuccess) onSuccess(res);
						}
					},
				});
			},
		});

		dialog.show();
	}

	frappe.ui.form.on("LMS Course", {
		refresh(frm) {
			if (!frm.is_new()) {
				frm.add_custom_button(__("Upload PPT (Create Lessons)"), () => {
					openPptUploadDialog({
						course: frm.doc.name,
						allowChapterChoice: true,
						onSuccess() {
							frm.reload_doc();
						},
					});
				});
			}
		},
	});

	frappe.ui.form.on("Course Chapter", {
		refresh(frm) {
			if (!frm.is_new() && !frm.doc.is_scorm_package) {
				frm.add_custom_button(__("Upload PPT (Create Lessons)"), () => {
					openPptUploadDialog({
						course: frm.doc.course,
						chapter: frm.doc.name,
						allowChapterChoice: false,
						onSuccess() {
							frm.reload_doc();
						},
					});
				});
			}
		},
	});
})();

