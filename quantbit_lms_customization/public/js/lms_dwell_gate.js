/* Quantbit LMS Customization — Sequential lesson display/unlocking based on LMS Settings.lesson_dwell_time */
(function () {
	"use strict";

	const BANNER_ID = "qbit-dwell-banner";
	const STYLE_ID = "qbit-dwell-styles";

	let currentRouteKey = null;
	let activeState = null;
	let countdownInterval = null;
	let unlockedSet = new Set(["1-1"]);

	function ensureStyles() {
		if (document.getElementById(STYLE_ID)) return;
		const style = document.createElement("style");
		style.id = STYLE_ID;
		style.textContent = `
			#${BANNER_ID} {
				display: flex;
				align-items: center;
				justify-content: space-between;
				gap: 12px;
				margin-top: 14px;
				padding: 10px 14px;
				border-radius: 8px;
				font-size: 13px;
				font-weight: 500;
				border: 1px solid #e5e7eb;
				background: #f8fafc;
				color: #1e293b;
			}
			#${BANNER_ID}.qbit-dwell-ready {
				border-color: #bbf7d0;
				background: #f0fdf4;
				color: #166534;
			}
			#${BANNER_ID}.qbit-dwell-warn {
				border-color: #fde68a;
				background: #fffbeb;
				color: #92400e;
			}
			.qbit-next-locked {
				opacity: 0.45 !important;
				pointer-events: none !important;
				cursor: not-allowed !important;
			}
			.qbit-lesson-row-locked {
				cursor: not-allowed !important;
			}
			.qbit-lesson-locked {
				opacity: 0.5 !important;
				pointer-events: none !important;
				cursor: not-allowed !important;
			}
			.qbit-lock-badge {
				display: inline-flex;
				align-items: center;
				flex-shrink: 0;
				color: #9ca3af;
			}
		`;
		document.head.appendChild(style);
	}

	function parseRoute() {
		const path = window.location.pathname;
		const search = new URLSearchParams(window.location.search);
		const isStudentView = search.get("studentView") === "1";

		const learnMatch = path.match(/\/lms\/courses\/([^/]+)\/learn\/(\d+)-(\d+)/);
		if (learnMatch) {
			return {
				mode: "learn",
				course: decodeURIComponent(learnMatch[1]),
				chapter: Number(learnMatch[2]),
				lesson: Number(learnMatch[3]),
				lessonNumber: `${Number(learnMatch[2])}-${Number(learnMatch[3])}`,
				isStudentView,
			};
		}

		const courseMatch = path.match(/\/lms\/courses\/([^/?#]+)\/?$/);
		if (courseMatch && window.location.hash !== "#editor") {
			return {
				mode: "overview",
				course: decodeURIComponent(courseMatch[1]),
				isStudentView,
			};
		}

		return null;
	}

	function formatSeconds(sec) {
		const s = Math.max(0, Math.ceil(sec));
		const mins = Math.floor(s / 60);
		const rem = s % 60;
		return mins > 0 ? `${mins}m ${String(rem).padStart(2, "0")}s` : `${rem}s`;
	}

	function getPreviewCompleted(course) {
		try {
			const raw = sessionStorage.getItem(`qbit_sv_completed_${course}`);
			return new Set(raw ? JSON.parse(raw) : []);
		} catch (_) {
			return new Set();
		}
	}

	function markPreviewCompleted(course, lessonNumber) {
		try {
			const set = getPreviewCompleted(course);
			set.add(lessonNumber);
			sessionStorage.setItem(`qbit_sv_completed_${course}`, JSON.stringify([...set]));
		} catch (_) {
			// ignore storage errors
		}
	}

	function computeUnlockedSet(status, isStudentView) {
		const set = new Set();
		const ordered = status.ordered_lessons || [];
		if (!ordered.length) {
			set.add("1-1");
			return set;
		}

		if (!status.gating_enabled || (status.is_instructor && !isStudentView)) {
			ordered.forEach((l) => set.add(l.number));
			return set;
		}

		if (status.is_instructor && isStudentView) {
			const previewDone = getPreviewCompleted(status.course);
			let prevDone = true;
			for (let i = 0; i < ordered.length; i++) {
				const item = ordered[i];
				if (i === 0 || prevDone) {
					set.add(item.number);
				}
				prevDone = prevDone && previewDone.has(item.number);
			}
			return set;
		}

		ordered.forEach((item) => {
			if (item.unlocked) set.add(item.number);
		});
		return set;
	}

	async function fetchDwellStatus(route) {
		const params = new URLSearchParams({ course: route.course });
		if (route.mode === "learn") {
			params.set("chapter", String(route.chapter));
			params.set("lesson", String(route.lesson));
		}
		const resp = await fetch(
			`/api/method/quantbit_lms_customization.api.get_lesson_dwell_status?${params.toString()}`,
			{ credentials: "same-origin" }
		);
		const payload = await resp.json();
		return payload && payload.message ? payload.message : null;
	}

	async function ensureProgressSaved(lessonDocName, courseName) {
		if (!lessonDocName || !courseName) return;
		try {
			await fetch("/api/method/lms.lms.doctype.course_lesson.course_lesson.save_progress", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-Frappe-CSRF-Token": window.csrf_token || "",
				},
				body: JSON.stringify({
					lesson: lessonDocName,
					course: courseName,
				}),
				credentials: "same-origin",
			});
		} catch (_) {
			// ignore network errors
		}
	}

	function shouldGateRoute(status, route) {
		if (!status || !status.gating_enabled) return false;
		if (status.is_instructor && !route.isStudentView) return false;
		return true;
	}

	function createLockSvg() {
		const span = document.createElement("span");
		span.className = "qbit-lock-badge";
		span.setAttribute("data-qbit-lock-icon", "1");
		span.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`;
		return span;
	}

	function createCheckSvg() {
		const span = document.createElement("span");
		span.className = "qbit-check-badge";
		span.setAttribute("data-qbit-check-icon", "1");
		span.style.display = "inline-flex";
		span.style.alignItems = "center";
		span.style.flexShrink = "0";
		span.style.color = "#15803d";
		span.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>`;
		return span;
	}

	function getCompletedLessonSet(status, route) {
		const set = new Set();
		const ordered = (status && status.ordered_lessons) || [];
		if (status && status.is_instructor && route && route.isStudentView) {
			const previewDone = getPreviewCompleted(route.course);
			ordered.forEach((item) => {
				if (previewDone.has(item.number)) set.add(item.number);
			});
			return set;
		}
		ordered.forEach((item) => {
			if (item.is_complete) set.add(item.number);
		});
		return set;
	}

	function updateSidebarProgressUi(route, status) {
		if (!status || !shouldGateRoute(status, route)) return;
		const ordered = status.ordered_lessons || [];
		const total = ordered.length;
		if (!total) return;

		const completedSet = getCompletedLessonSet(status, route);
		const pct = Math.min(100, Math.round((completedSet.size / total) * 100));

		const spans = document.querySelectorAll("aside span, .bottom-sheet span");
		spans.forEach((sp) => {
			const txt = (sp.textContent || "").trim();
			if (/^Completed\s+\d+(?:\.\d+)?%$/.test(txt)) {
				const targetText = `Completed ${pct}%`;
				if (txt !== targetText) {
					sp.textContent = targetText;
				}
				const headerRow = sp.parentElement;
				const barWrap = headerRow ? headerRow.nextElementSibling : null;
				const barFill = barWrap ? barWrap.firstElementChild : null;
				if (barFill && barFill.style) {
					barFill.style.width = `${pct}%`;
				}
			}
		});
	}

	function applySidebarVisibility(route, status) {
		ensureStyles();
		const gating = shouldGateRoute(status, route);
		const completedSet = getCompletedLessonSet(status, route);
		const links = document.querySelectorAll('a[href*="/learn/"]');

		links.forEach((link) => {
			const href = link.getAttribute("href") || "";
			const m = href.match(/\/learn\/(\d+)-(\d+)/);
			if (!m) return;
			const num = `${Number(m[1])}-${Number(m[2])}`;
			const row = link.closest("li") || link.closest(".outline-lesson") || link.parentElement;
			const isUnlocked = !gating || unlockedSet.has(num);
			const isCompleted = gating && completedSet.has(num);

			if (isUnlocked) {
				if (link.getAttribute("data-qbit-dwell-locked") === "1") {
					link.removeAttribute("data-qbit-dwell-locked");
					link.removeAttribute("aria-disabled");
					link.removeAttribute("tabindex");
					link.removeAttribute("title");
					link.classList.remove("qbit-lesson-locked");
					if (row) {
						row.classList.remove("qbit-lesson-row-locked");
						row.removeAttribute("title");
					}
					const lockIcon = link.querySelector("[data-qbit-lock-icon]");
					if (lockIcon) lockIcon.remove();
					const origSvg = link.querySelector("[data-qbit-hidden-circle]");
					if (origSvg) {
						origSvg.style.display = "";
						origSvg.removeAttribute("data-qbit-hidden-circle");
					}
				}

				if (isCompleted) {
					const svgs = link.querySelectorAll(":scope > svg");
					if (svgs.length >= 2) {
						const trailingSvg = svgs[svgs.length - 1];
						if (!trailingSvg.getAttribute("data-qbit-hidden-circle")) {
							trailingSvg.style.display = "none";
							trailingSvg.setAttribute("data-qbit-hidden-circle", "1");
						}
					}
					if (!link.querySelector("[data-qbit-check-icon]")) {
						const flexContainer = link.querySelector(".flex.items-center") || link;
						flexContainer.appendChild(createCheckSvg());
					}
				} else {
					const checkIcon = link.querySelector("[data-qbit-check-icon]");
					if (checkIcon) checkIcon.remove();
				}
			} else {
				const checkIcon = link.querySelector("[data-qbit-check-icon]");
				if (checkIcon) checkIcon.remove();

				if (link.getAttribute("data-qbit-dwell-locked") !== "1") {
					link.setAttribute("data-qbit-dwell-locked", "1");
					link.setAttribute("aria-disabled", "true");
					link.setAttribute("tabindex", "-1");
					link.setAttribute("title", "Complete the previous lesson to unlock");
					link.classList.add("qbit-lesson-locked");
					if (row) {
						row.classList.add("qbit-lesson-row-locked");
						row.setAttribute("title", "Complete the previous lesson to unlock");
					}

					// Replace trailing status circle SVG in StudentLessonSidebar with a lock icon
					const svgs = link.querySelectorAll(":scope > svg");
					if (svgs.length >= 2) {
						const trailingSvg = svgs[svgs.length - 1];
						trailingSvg.style.display = "none";
						trailingSvg.setAttribute("data-qbit-hidden-circle", "1");
					}
					if (!link.querySelector("[data-qbit-lock-icon]")) {
						const flexContainer = link.querySelector(".flex.items-center") || link;
						flexContainer.appendChild(createLockSvg());
					}
				}
			}
		});

		updateSidebarProgressUi(route, status);
	}

	function isLessonNavNextButton(btn) {
		if (!btn) return false;
		// Never lock buttons inside lesson content blocks (e.g., Quiz question "Next" button)
		if (btn.closest("#editor, .ProseMirror, .codex-editor, #instructor-content")) {
			return false;
		}
		const aria = (btn.getAttribute("aria-label") || "").trim();
		if (aria === "Next lesson") return true;

		const text = (btn.textContent || "").trim();
		if (text !== "Next") return false;

		const headerContainer = btn.closest("div.flex");
		if (!headerContainer || !headerContainer.parentElement) return false;
		return Boolean(headerContainer.parentElement.querySelector("h1"));
	}

	function setNextButtonsLocked(locked, remainingSeconds) {
		const buttons = document.querySelectorAll("button");
		buttons.forEach((btn) => {
			if (!isLessonNavNextButton(btn)) return;
			if (locked) {
				btn.classList.add("qbit-next-locked");
				btn.setAttribute("disabled", "disabled");
				btn.setAttribute(
					"title",
					`Next lesson unlocks after ${formatSeconds(remainingSeconds)}`
				);
			} else {
				btn.classList.remove("qbit-next-locked");
				btn.removeAttribute("disabled");
				btn.removeAttribute("title");
			}
		});
	}

	function renderBanner(html, variantClass) {
		ensureStyles();
		const heading = document.querySelector("h1");
		if (!heading || !heading.parentElement || !heading.parentElement.parentElement) return;
		const headerRow = heading.parentElement.parentElement;

		let banner = document.getElementById(BANNER_ID);
		if (!banner) {
			banner = document.createElement("div");
			banner.id = BANNER_ID;
			headerRow.insertAdjacentElement("afterend", banner);
		}
		banner.className = variantClass || "";
		banner.innerHTML = html;
	}

	function removeBanner() {
		const banner = document.getElementById(BANNER_ID);
		if (banner) banner.remove();
	}

	function clearTimer() {
		if (countdownInterval) {
			clearInterval(countdownInterval);
			countdownInterval = null;
		}
	}

	function isCurrentLessonDone(status, route) {
		if (!status) return true;
		if (status.is_instructor && route.isStudentView) {
			return getPreviewCompleted(route.course).has(route.lessonNumber);
		}
		return Boolean(status.current_lesson && status.current_lesson.is_complete);
	}

	function findNextLessonNumber(status, currentNumber) {
		const ordered = status.ordered_lessons || [];
		const idx = ordered.findIndex((l) => l.number === currentNumber);
		if (idx >= 0 && idx + 1 < ordered.length) {
			return ordered[idx + 1].number;
		}
		return null;
	}

	function findFirstUnlockedNumber(status) {
		const ordered = status.ordered_lessons || [];
		let lastUnlocked = ordered[0] ? ordered[0].number : "1-1";
		for (const item of ordered) {
			if (unlockedSet.has(item.number)) {
				lastUnlocked = item.number;
			}
		}
		return lastUnlocked;
	}

	async function startLearnDwellController(route, status) {
		clearTimer();
		unlockedSet = computeUnlockedSet(status, route.isStudentView);
		applySidebarVisibility(route, status);

		if (!shouldGateRoute(status, route)) {
			setNextButtonsLocked(false, 0);
			removeBanner();
			return;
		}

		// Redirect if user manually navigated to a locked lesson URL
		if (!unlockedSet.has(route.lessonNumber)) {
			const fallbackNum = findFirstUnlockedNumber(status);
			const [ch, ls] = fallbackNum.split("-");
			const q = route.isStudentView ? "?studentView=1" : "";
			window.location.replace(`/lms/courses/${encodeURIComponent(route.course)}/learn/${ch}-${ls}${q}`);
			return;
		}

		const nextNum = findNextLessonNumber(status, route.lessonNumber);
		const isLastLesson = !nextNum;

		if (isCurrentLessonDone(status, route)) {
			if (nextNum) unlockedSet.add(nextNum);
			applySidebarVisibility(route, status);
			setNextButtonsLocked(false, 0);
			const completedPct = Math.min(
				100,
				Math.round(
					(getCompletedLessonSet(status, route).size /
						Math.max(1, (status.ordered_lessons || []).length)) *
						100
				)
			);
			renderBanner(
				isLastLesson
					? `<span>✓ Final lesson completed — Course progress: <strong>${completedPct}%</strong></span>`
					: `<span>✓ Lesson completed — next lesson is unlocked (${completedPct}% completed).</span>`,
				"qbit-dwell-ready"
			);
			return;
		}

		// Enrolled check for real students (not preview)
		if (!status.is_instructor && !status.is_enrolled) {
			setNextButtonsLocked(!isLastLesson, status.lesson_dwell_time);
			renderBanner(
				`<span>Enroll in this course to track progress after ${formatSeconds(
					status.lesson_dwell_time
				)}.</span>`,
				"qbit-dwell-warn"
			);
			return;
		}

		let remaining = status.lesson_dwell_time;
		const tickUi = () => {
			setNextButtonsLocked(!isLastLesson, remaining);
			const waitText = isLastLesson
				? `course completes in <strong>${formatSeconds(remaining)}</strong>`
				: `next lesson unlocks in <strong>${formatSeconds(remaining)}</strong>`;
			renderBanner(
				`<span>⏱ Please stay on this lesson — ${waitText}</span><span>Dwell time: ${status.lesson_dwell_time}s</span>`,
				""
			);
		};
		tickUi();

		const routeSignature = currentRouteKey;
		countdownInterval = setInterval(async () => {
			if (currentRouteKey !== routeSignature) {
				clearTimer();
				return;
			}
			remaining -= 1;
			if (remaining > 0) {
				tickUi();
				return;
			}

			clearTimer();

			if (status.is_instructor && route.isStudentView) {
				markPreviewCompleted(route.course, route.lessonNumber);
				if (nextNum) unlockedSet.add(nextNum);
				applySidebarVisibility(route, status);
				setNextButtonsLocked(false, 0);
				const completedPct = Math.min(
					100,
					Math.round(
						(getCompletedLessonSet(status, route).size /
							Math.max(1, (status.ordered_lessons || []).length)) *
							100
					)
				);
				renderBanner(
					isLastLesson
						? `<span>✓ Dwell time complete — Course <strong>${completedPct}%</strong> completed!</span>`
						: `<span>✓ Dwell time complete — next lesson is now unlocked (${completedPct}% completed)!</span>`,
					"qbit-dwell-ready"
				);
				return;
			}

			// Real student: confirm save_progress on backend and refresh dwell status
			const lessonDoc = status.current_lesson && status.current_lesson.name;
			await ensureProgressSaved(lessonDoc, route.course);
			const fresh = await fetchDwellStatus(route);
			if (fresh && fresh.current_lesson && fresh.current_lesson.is_complete) {
				activeState = fresh;
				unlockedSet = computeUnlockedSet(fresh, route.isStudentView);
				applySidebarVisibility(route, fresh);
				setNextButtonsLocked(false, 0);
				renderBanner(
					isLastLesson
						? `<span>✓ Final lesson completed — Course <strong>${fresh.progress_percent}%</strong> completed!</span>`
						: `<span>✓ Lesson completed — next lesson is now unlocked (${fresh.progress_percent}% completed)!</span>`,
					"qbit-dwell-ready"
				);
			} else {
				setNextButtonsLocked(!isLastLesson, 0);
				renderBanner(
					`<span>⏱ Dwell time complete — complete any required quiz or assignment in this lesson to mark it complete.</span>`,
					"qbit-dwell-warn"
				);
			}
		}, 1000);
	}

	async function syncRoute() {
		const route = parseRoute();
		const key = route
			? `${route.mode}:${route.course}:${route.lessonNumber || ""}:${route.isStudentView ? "1" : "0"}`
			: null;

		if (key === currentRouteKey) {
			if (route && activeState) {
				applySidebarVisibility(route, activeState);
				if (route.mode === "learn" && shouldGateRoute(activeState, route)) {
					const nextNum = findNextLessonNumber(activeState, route.lessonNumber);
					if (nextNum && !unlockedSet.has(nextNum)) {
						setNextButtonsLocked(true, activeState.lesson_dwell_time);
					}
				}
			}
			return;
		}

		currentRouteKey = key;
		clearTimer();
		activeState = null;

		if (!route) {
			removeBanner();
			return;
		}

		try {
			const status = await fetchDwellStatus(route);
			if (currentRouteKey !== key || !status) return;
			activeState = status;
			unlockedSet = computeUnlockedSet(status, route.isStudentView);
			applySidebarVisibility(route, status);

			if (route.mode === "learn") {
				await startLearnDwellController(route, status);
			} else {
				removeBanner();
			}
		} catch (err) {
			console.error("[quantbit_lms_customization] dwell status error:", err);
		}
	}

	function hookHistory() {
		const wrap = (fnName) => {
			const orig = history[fnName];
			history[fnName] = function () {
				const res = orig.apply(this, arguments);
				setTimeout(syncRoute, 50);
				return res;
			};
		};
		wrap("pushState");
		wrap("replaceState");
		window.addEventListener("popstate", () => setTimeout(syncRoute, 50));
		window.addEventListener("hashchange", () => setTimeout(syncRoute, 50));
	}

	function init() {
		hookHistory();
		document.addEventListener(
			"click",
			(e) => {
				const lockedLink = e.target && e.target.closest && e.target.closest('[data-qbit-dwell-locked="1"]');
				if (lockedLink) {
					e.preventDefault();
					e.stopPropagation();
				}
			},
			true
		);
		const observer = new MutationObserver(() => {
			const route = parseRoute();
			if (route && activeState) {
				applySidebarVisibility(route, activeState);
			}
		});
		observer.observe(document.body, { childList: true, subtree: true });
		syncRoute();
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", init);
	} else {
		init();
	}
})();

