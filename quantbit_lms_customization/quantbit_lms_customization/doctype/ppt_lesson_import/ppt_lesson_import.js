// Copyright (c) 2026, Quantbit Technologies Pvt Ltd and contributors
// For license information, please see license.txt

frappe.ui.form.on("PPT Lesson Import", {
	setup(frm) {
		frm.set_query("chapter", () => {
			if (!frm.doc.course) {
				return { filters: { is_scorm_package: 0 } };
			}
			return {
				filters: {
					course: frm.doc.course,
					is_scorm_package: 0,
				},
			};
		});
	},

	course(frm) {
		if (frm.doc.chapter) {
			frm.set_value("chapter", "");
		}
	},

	refresh(frm) {
		if (frm.is_new() || (frm.doc.ppt_file && frm.doc.status !== "Completed")) {
			frm.add_custom_button(__("Generate Lessons from PPT"), async () => {
				if (!frm.doc.ppt_file) {
					frappe.msgprint(__("Please upload a .pptx or .ppt file first."));
					return;
				}
				if (frm.is_dirty()) {
					await frm.save();
				}
				frappe.call({
					method: "generate_lessons",
					doc: frm.doc,
					freeze: true,
					freeze_message: __("Converting PPT slides into lessons..."),
					callback(r) {
						if (r.message) {
							frappe.show_alert({
								message: __("Created {0} lessons in chapter {1}", [
									r.message.total_slides,
									r.message.chapter_title,
								]),
								indicator: "green",
							});
							frm.reload_doc();
						}
					},
				});
			}).addClass("btn-primary");
		}
	},
});

