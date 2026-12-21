/* Quantbit LMS Customization — Upload PPT in LMS Course Editor & create per-slide lessons */
(function () {
	"use strict";

	const MODAL_ID = "qbit-ppt-upload-modal";
	const STYLE_ID = "qbit-ppt-upload-styles";

	function getCourseNameFromUrl() {
		const match = window.location.pathname.match(/\/lms\/courses\/([^/?#]+)/);
		return match ? decodeURIComponent(match[1]) : null;
	}

	function isCourseEditorRoute() {
		return Boolean(getCourseNameFromUrl()) && window.location.hash === "#editor";
	}

	function ensureStyles() {
		if (document.getElementById(STYLE_ID)) return;
		const style = document.createElement("style");
		style.id = STYLE_ID;
		style.textContent = `
			.qbit-ppt-btn {
				display: inline-flex;
				align-items: center;
				gap: 6px;
				height: 28px;
				padding: 0 10px;
				border-radius: 6px;
				font-size: 13px;
				font-weight: 500;
				border: 1px solid #d1d5db;
				background: #ffffff;
				color: #1f2937;
				cursor: pointer;
				transition: background 0.15s ease, border-color 0.15s ease;
				white-space: nowrap;
			}
			.qbit-ppt-btn:hover {
				background: #f3f4f6;
				border-color: #9ca3af;
			}
			.qbit-ppt-btn-sm {
				height: 28px;
				padding: 0 8px;
				font-size: 12px;
			}
			#${MODAL_ID} {
				position: fixed;
				inset: 0;
				z-index: 9999;
				display: flex;
				align-items: center;
				justify-content: center;
				background: rgba(15, 23, 42, 0.45);
				padding: 16px;
			}
			#${MODAL_ID} .qbit-modal-card {
				width: 100%;
				max-width: 480px;
				background: #ffffff;
				border-radius: 12px;
				box-shadow: 0 20px 40px rgba(0, 0, 0, 0.2);
				overflow: hidden;
				font-family: inherit;
				color: #111827;
			}
			#${MODAL_ID} .qbit-modal-header {
				display: flex;
				align-items: center;
				justify-content: space-between;
				padding: 16px 20px;
				border-bottom: 1px solid #e5e7eb;
				font-weight: 600;
				font-size: 15px;
			}
			#${MODAL_ID} .qbit-modal-body {
				padding: 18px 20px;
				display: flex;
				flex-direction: column;
				gap: 14px;
				font-size: 13px;
			}
			#${MODAL_ID} .qbit-field label {
				display: block;
				font-weight: 500;
				margin-bottom: 6px;
				color: #374151;
			}
			#${MODAL_ID} .qbit-input {
				width: 100%;
				border: 1px solid #d1d5db;
				border-radius: 8px;
				padding: 8px 10px;
				font-size: 13px;
				box-sizing: border-box;
			}
			#${MODAL_ID} .qbit-hint {
				font-size: 12px;
				color: #6b7280;
				margin-top: 4px;
			}
			#${MODAL_ID} .qbit-error {
				background: #fef2f2;
				color: #b91c1c;
				border: 1px solid #fecaca;
				border-radius: 8px;
				padding: 10px 12px;
				font-size: 12.5px;
			}
			#${MODAL_ID} .qbit-success {
				background: #f0fdf4;
				color: #166534;
				border: 1px solid #bbf7d0;
				border-radius: 8px;
				padding: 10px 12px;
				font-size: 12.5px;
			}
			#${MODAL_ID} .qbit-modal-footer {
				display: flex;
				justify-content: flex-end;
				gap: 8px;
				padding: 12px 20px;
				border-top: 1px solid #e5e7eb;
				background: #f9fafb;
			}
			#${MODAL_ID} .qbit-btn-primary {
				background: #171717;
				color: #ffffff;
				border: 1px solid #171717;
				border-radius: 8px;
				padding: 8px 14px;
				font-size: 13px;
				font-weight: 500;
				cursor: pointer;
			}
			#${MODAL_ID} .qbit-btn-primary:disabled {
				opacity: 0.55;
				cursor: not-allowed;
			}
			#${MODAL_ID} .qbit-btn-secondary {
				background: #ffffff;
				color: #374151;
				border: 1px solid #d1d5db;
				border-radius: 8px;
				padding: 8px 14px;
				font-size: 13px;
				font-weight: 500;
				cursor: pointer;
			}
		`;
		document.head.appendChild(style);
	}

	function createUploadIconSvg() {
		return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`;
	}

	function extractFrappeError(payload, fallback) {
		if (!payload) return fallback;
		if (payload._server_messages) {
			try {
				const arr = JSON.parse(payload._server_messages);
				const first = JSON.parse(arr[0]);
				if (first && first.message) return first.message.replace(/<[^>]+>/g, "");
			} catch (_) {
				// ignore parse error
			}
		}
		if (payload.exception) return String(payload.exception).split("\n").pop() || fallback;
		if (payload.message && typeof payload.message === "string") return payload.message;
		return fallback;
	}

	async function uploadPptFile(file) {
		const formData = new FormData();
		formData.append("file", file, file.name);
		formData.append("is_private", "1");

		const resp = await fetch("/api/method/upload_file", {
			method: "POST",
			headers: {
				"X-Frappe-CSRF-Token": window.csrf_token || "",
			},
			body: formData,
			credentials: "same-origin",
		});
		const data = await resp.json();
		if (!resp.ok || !data.message || !data.message.file_url) {
			throw new Error(extractFrappeError(data, "Failed to upload PPT file."));
		}
		return data.message;
	}

	async function callImportApi(args) {
		const resp = await fetch(
			"/api/method/quantbit_lms_customization.api.import_ppt_to_lessons",
			{
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-Frappe-CSRF-Token": window.csrf_token || "",
				},
				body: JSON.stringify(args),
				credentials: "same-origin",
			}
		);
		const data = await resp.json();
		if (!resp.ok || !data.message) {
			throw new Error(extractFrappeError(data, "Failed to create lessons from PPT."));
		}
		return data.message;
	}

	async function fetchCapabilities() {
		try {
			const resp = await fetch(
				"/api/method/quantbit_lms_customization.api.get_ppt_import_capabilities",
				{ credentials: "same-origin" }
			);
			const data = await resp.json();
			return data.message || { libreoffice_available: false, supported_extensions: [".pptx"] };
		} catch (_) {
			return { libreoffice_available: false, supported_extensions: [".pptx"] };
		}
	}

	async function openPptModal({ course, chapter, createNewChapter, chapterLabel }) {
		ensureStyles();
		const existing = document.getElementById(MODAL_ID);
		if (existing) existing.remove();

		const caps = await fetchCapabilities();
		const acceptAttr = caps.libreoffice_available ? ".pptx,.ppt" : ".pptx";
		const modeHint = caps.libreoffice_available
			? "Each slide will be converted into a slide image lesson inside this course."
			: "Each .pptx slide (title, bullets, tables, images, speaker notes) will create one Course Lesson.";

		const overlay = document.createElement("div");
		overlay.id = MODAL_ID;
		overlay.innerHTML = `
			<div class="qbit-modal-card" role="dialog" aria-modal="true">
				<div class="qbit-modal-header">
					<span>${createNewChapter ? "Create Chapter from PPT" : "Upload PPT to Chapter"}</span>
					<button type="button" class="qbit-btn-secondary" data-action="close" style="padding: 2px 8px;">✕</button>
				</div>
				<div class="qbit-modal-body">
					${
						createNewChapter
							? `<div class="qbit-field">
									<label for="qbit-chapter-title">New Chapter Title (optional)</label>
									<input id="qbit-chapter-title" class="qbit-input" type="text" placeholder="Defaults to PPT filename" />
								</div>`
							: `<div class="qbit-hint" style="margin-top:0;">Target Chapter: <strong>${escapeHtml(
									chapterLabel || chapter
							  )}</strong></div>`
					}
					<div class="qbit-field">
						<label for="qbit-ppt-file">Select PowerPoint File (${acceptAttr})</label>
						<input id="qbit-ppt-file" class="qbit-input" type="file" accept="${acceptAttr}" />
						<div class="qbit-hint">${modeHint}</div>
					</div>
					<div id="qbit-ppt-feedback"></div>
				</div>
				<div class="qbit-modal-footer">
					<button type="button" class="qbit-btn-secondary" data-action="close">Cancel</button>
					<button type="button" class="qbit-btn-primary" data-action="submit">Upload &amp; Create Lessons</button>
				</div>
			</div>
		`;

		document.body.appendChild(overlay);

		const fileInput = overlay.querySelector("#qbit-ppt-file");
		const titleInput = overlay.querySelector("#qbit-chapter-title");
		const feedback = overlay.querySelector("#qbit-ppt-feedback");
		const submitBtn = overlay.querySelector('[data-action="submit"]');
		const closeBtns = overlay.querySelectorAll('[data-action="close"]');

		const close = () => overlay.remove();
		closeBtns.forEach((btn) => btn.addEventListener("click", close));
		overlay.addEventListener("click", (e) => {
			if (e.target === overlay) close();
		});

		submitBtn.addEventListener("click", async () => {
			const file = fileInput.files && fileInput.files[0];
			if (!file) {
				feedback.innerHTML = `<div class="qbit-error">Please select a PowerPoint file (${acceptAttr}).</div>`;
				return;
			}
			const ext = "." + (file.name.split(".").pop() || "").toLowerCase();
			if (ext !== ".pptx" && ext !== ".ppt") {
				feedback.innerHTML = `<div class="qbit-error">Only .pptx or .ppt files are supported.</div>`;
				return;
			}

			submitBtn.disabled = true;
			submitBtn.textContent = "Uploading & Creating Lessons...";
			feedback.innerHTML = `<div class="qbit-hint">Uploading presentation and generating lessons for each slide...</div>`;

			try {
				const uploaded = await uploadPptFile(file);
				const result = await callImportApi({
					ppt_file: uploaded.file_url,
					course: course,
					chapter: chapter || null,
					create_new_chapter: createNewChapter ? 1 : 0,
					chapter_title: titleInput ? titleInput.value.trim() : "",
				});
				feedback.innerHTML = `<div class="qbit-success">Created <strong>${result.total_slides}</strong> lessons in chapter <strong>${escapeHtml(
					result.chapter_title
				)}</strong>. Reloading editor...</div>`;
				setTimeout(() => {
					window.location.reload();
				}, 700);
			} catch (err) {
				feedback.innerHTML = `<div class="qbit-error">${escapeHtml(
					err && err.message ? err.message : String(err)
				)}</div>`;
				submitBtn.disabled = false;
				submitBtn.textContent = "Upload & Create Lessons";
			}
		});
	}

	function escapeHtml(str) {
		return String(str || "")
			.replace(/&/g, "&amp;")
			.replace(/</g, "&lt;")
			.replace(/>/g, "&gt;")
			.replace(/"/g, "&quot;");
	}

	function injectChapterButtons(courseName) {
		const draggableEls = document.querySelectorAll("[data-chapter]");
		draggableEls.forEach((draggableEl) => {
			const chapterName = draggableEl.getAttribute("data-chapter");
			if (!chapterName) return;

			const btnRow = draggableEl.nextElementSibling;
			if (!btnRow || btnRow.querySelector("[data-qbit-ppt-chapter-btn]")) return;

			const addLessonBtn = btnRow.querySelector("button");
			if (!addLessonBtn) return;

			btnRow.style.gap = "8px";
			btnRow.style.flexWrap = "wrap";

			const chapterItem = draggableEl.closest(".chapter-item");
			const titleEl = chapterItem ? chapterItem.querySelector("[title]") : null;
			const chapterLabel = titleEl ? titleEl.getAttribute("title") : chapterName;

			const pptBtn = document.createElement("button");
			pptBtn.type = "button";
			pptBtn.className = "qbit-ppt-btn";
			pptBtn.setAttribute("data-qbit-ppt-chapter-btn", chapterName);
			pptBtn.innerHTML = `${createUploadIconSvg()}<span>Upload PPT</span>`;
			pptBtn.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				openPptModal({
					course: courseName,
					chapter: chapterName,
					createNewChapter: false,
					chapterLabel,
				});
			});

			btnRow.appendChild(pptBtn);
		});
	}

	function injectChaptersHeaderButton(courseName) {
		const buttons = document.querySelectorAll("button");
		buttons.forEach((btn) => {
			const text = (btn.textContent || "").trim();
			if (text !== "Add") return;
			const headerContainer = btn.parentElement;
			if (!headerContainer) return;
			if (!headerContainer.textContent.includes("Chapters")) return;
			if (headerContainer.querySelector("[data-qbit-ppt-header-btn]")) return;

			const pptBtn = document.createElement("button");
			pptBtn.type = "button";
			pptBtn.className = "qbit-ppt-btn qbit-ppt-btn-sm";
			pptBtn.setAttribute("data-qbit-ppt-header-btn", "1");
			pptBtn.style.marginLeft = "auto";
			pptBtn.innerHTML = `${createUploadIconSvg()}<span>Upload PPT</span>`;
			pptBtn.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				openPptModal({
					course: courseName,
					chapter: null,
					createNewChapter: true,
				});
			});

			// Insert beside Vue's Add button without reparenting Vue-owned nodes.
			headerContainer.insertBefore(pptBtn, btn);
		});
	}

	function injectEmptyStateButton(courseName) {
		const buttons = document.querySelectorAll("button");
		buttons.forEach((btn) => {
			const text = (btn.textContent || "").trim();
			if (text !== "Create chapter") return;
			const container = btn.parentElement;
			if (!container || container.querySelector("[data-qbit-ppt-empty-btn]")) return;

			const pptBtn = document.createElement("button");
			pptBtn.type = "button";
			pptBtn.className = "qbit-ppt-btn";
			pptBtn.setAttribute("data-qbit-ppt-empty-btn", "1");
			pptBtn.innerHTML = `${createUploadIconSvg()}<span>Create Chapter from PPT</span>`;
			pptBtn.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				openPptModal({
					course: courseName,
					chapter: null,
					createNewChapter: true,
				});
			});
			container.insertBefore(pptBtn, btn.nextSibling);
		});
	}

	function scanAndInject() {
		if (!isCourseEditorRoute()) return;
		const courseName = getCourseNameFromUrl();
		if (!courseName) return;
		ensureStyles();
		injectChaptersHeaderButton(courseName);
		injectEmptyStateButton(courseName);
		injectChapterButtons(courseName);
	}

	function initObserver() {
		const observer = new MutationObserver(() => {
			scanAndInject();
		});
		observer.observe(document.body, { childList: true, subtree: true });
		window.addEventListener("hashchange", scanAndInject);
		window.addEventListener("popstate", scanAndInject);
		scanAndInject();
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", initObserver);
	} else {
		initObserver();
	}
})();
