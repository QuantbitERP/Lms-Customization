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

	function applySidebarVisibility(route, status) {
		const gating = shouldGateRoute(status, route);
		const links = document.querySelectorAll('a[href*="/learn/"]');

		links.forEach((link) => {
			const href = link.getAttribute("href") || "";
			const m = href.match(/\/learn\/(\d+)-(\d+)/);
			if (!m) return;
			const num = `${Number(m[1])}-${Number(m[2])}`;
			const row = link.closest("li") || link.closest(".outline-lesson") || link;

			if (!gating || unlockedSet.has(num)) {
				if (row.getAttribute("data-qbit-dwell-hidden") === "1") {
					row.style.display = "";
					row.removeAttribute("data-qbit-dwell-hidden");
				}
			} else {
				row.style.display = "none";
				row.setAttribute("data-qbit-dwell-hidden", "1");
			}
		});

		// Hide chapter list items in StudentLessonSidebar when every lesson inside is hidden
		const chapterLis = document.querySelectorAll("aside ul > li");
		chapterLis.forEach((chLi) => {
			const lessonLinks = chLi.querySelectorAll('a[href*="/learn/"]');
			if (!lessonLinks.length) return;
			if (!gating) {
				if (chLi.getAttribute("data-qbit-dwell-ch-hidden") === "1") {
					chLi.style.display = "";
					chLi.removeAttribute("data-qbit-dwell-ch-hidden");
				}
				return;
			}
			const anyVisible = Array.from(lessonLinks).some((a) => {
				const m = (a.getAttribute("href") || "").match(/\/learn\/(\d+)-(\d+)/);
				return m && unlockedSet.has(`${Number(m[1])}-${Number(m[2])}`);
			});
			if (!anyVisible) {
				chLi.style.display = "none";
				chLi.setAttribute("data-qbit-dwell-ch-hidden", "1");
			} else if (chLi.getAttribute("data-qbit-dwell-ch-hidden") === "1") {
				chLi.style.display = "";
				chLi.removeAttribute("data-qbit-dwell-ch-hidden");
			}
		});
	}

	function setNextButtonsLocked(locked, remainingSeconds) {
		const buttons = document.querySelectorAll("button");
		buttons.forEach((btn) => {
			const text = (btn.textContent || "").trim();
			const aria = (btn.getAttribute("aria-label") || "").trim();
			if (text === "Next" || aria === "Next lesson") {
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
		if (!nextNum) {
			setNextButtonsLocked(false, 0);
			removeBanner();
			return;
		}

		if (isCurrentLessonDone(status, route)) {
			unlockedSet.add(nextNum);
			applySidebarVisibility(route, status);
			setNextButtonsLocked(false, 0);
			renderBanner(
				`<span>✓ Lesson completed — next lesson is unlocked.</span>`,
				"qbit-dwell-ready"
			);
			return;
		}

		// Enrolled check for real students (not preview)
		if (!status.is_instructor && !status.is_enrolled) {
			setNextButtonsLocked(true, status.lesson_dwell_time);
			renderBanner(
				`<span>Enroll in this course to unlock the next lesson after ${formatSeconds(
					status.lesson_dwell_time
				)}.</span>`,
				"qbit-dwell-warn"
			);
			return;
		}

		let remaining = status.lesson_dwell_time;
		const tickUi = () => {
			setNextButtonsLocked(true, remaining);
			renderBanner(
				`<span>⏱ Please stay on this lesson — next lesson unlocks in <strong>${formatSeconds(
					remaining
				)}</strong></span><span>Dwell time: ${status.lesson_dwell_time}s</span>`,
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
				unlockedSet.add(nextNum);
				applySidebarVisibility(route, status);
				setNextButtonsLocked(false, 0);
				renderBanner(
					`<span>✓ Dwell time complete — next lesson is now unlocked!</span>`,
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
					`<span>✓ Lesson completed — next lesson is now unlocked!</span>`,
					"qbit-dwell-ready"
				);
			} else {
				setNextButtonsLocked(true, 0);
				renderBanner(
					`<span>⏱ Dwell time complete — complete any required quiz or assignment in this lesson to unlock the next lesson.</span>`,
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

