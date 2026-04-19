(function () {
  "use strict";

  var PREF_KEY = "asamu_blog_pref_v1";
  var RESUME_KEY = "asamu_reader_resume_v1";
  var RESUME_SCHEMA = 1;

  var ANALYTICS_KEY = "asamu_analytics_events_v1";
  var ANALYTICS_SCHEMA = 1;
  var ANALYTICS_RETENTION_DAYS = 30;
  var ANALYTICS_MAX_EVENTS = 4000;

  var VISITOR_KEY = "asamu_visitor_id_v1";
  var SESSION_KEY = "asamu_session_id_v1";

  var PILOT_WINDOW_DAYS = 7;
  var PILOT_MIN_SAMPLE = 10;

  var DAY_MS = 24 * 60 * 60 * 1000;

  var DEFAULT_PREF = {
    theme: "normal",
    motion: "lite"
  };

  var root = document.documentElement;
  var body = document.body;
  var pageType = body ? (body.dataset.page || "home") : "home";

  var loadState = document.getElementById("load-state");
  var sourceToggle = document.getElementById("source-toggle");
  var sourcePanel = document.getElementById("source-panel");

  var runtimeContext = {
    visitorId: getOrCreateVisitorId(),
    sessionId: getOrCreateSessionId()
  };

  function safeParse(raw) {
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw);
    } catch (err) {
      return null;
    }
  }

  function createId(prefix) {
    var rnd = Math.random().toString(36).slice(2, 9);
    var ts = Date.now().toString(36).slice(-6);
    return prefix + "-" + ts + "-" + rnd;
  }

  function readLocalStorage(key) {
    try {
      return localStorage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function writeLocalStorage(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (err) {
      console.warn("Storage write failed:", err);
    }
  }

  function removeLocalStorage(key) {
    try {
      localStorage.removeItem(key);
    } catch (err) {
      console.warn("Storage remove failed:", err);
    }
  }

  function getOrCreateVisitorId() {
    var existing = readLocalStorage(VISITOR_KEY);
    if (existing) {
      return existing;
    }

    var generated = createId("v");
    writeLocalStorage(VISITOR_KEY, generated);
    return generated;
  }

  function getOrCreateSessionId() {
    try {
      var existing = sessionStorage.getItem(SESSION_KEY);
      if (existing) {
        return existing;
      }
      var generated = createId("s");
      sessionStorage.setItem(SESSION_KEY, generated);
      return generated;
    } catch (err) {
      return createId("s");
    }
  }

  function hashString(input) {
    var hash = 2166136261;
    for (var i = 0; i < input.length; i += 1) {
      hash ^= input.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  function buildDailyUserId(visitorId, isoTimestamp) {
    var day = (isoTimestamp || new Date().toISOString()).slice(0, 10);
    return "u-" + hashString(visitorId + "|" + day + "|asamu");
  }

  function readPref() {
    var parsed = safeParse(readLocalStorage(PREF_KEY));
    if (parsed && (parsed.theme === "normal" || parsed.theme === "calm") && (parsed.motion === "lite" || parsed.motion === "static")) {
      return parsed;
    }
    return null;
  }

  function writePref(pref) {
    writeLocalStorage(PREF_KEY, JSON.stringify(pref));
  }

  function readResume() {
    var parsed = safeParse(readLocalStorage(RESUME_KEY));
    if (!parsed || parsed.schema !== RESUME_SCHEMA) {
      return null;
    }

    if (!parsed.article_id || !parsed.chapter_id) {
      return null;
    }

    return parsed;
  }

  function writeResume(resume) {
    writeLocalStorage(RESUME_KEY, JSON.stringify(resume));
  }

  function readAnalyticsStore() {
    var parsed = safeParse(readLocalStorage(ANALYTICS_KEY));
    if (!parsed || parsed.schema !== ANALYTICS_SCHEMA || !Array.isArray(parsed.events)) {
      return {
        schema: ANALYTICS_SCHEMA,
        events: []
      };
    }
    return parsed;
  }

  function writeAnalyticsStore(events) {
    writeLocalStorage(ANALYTICS_KEY, JSON.stringify({
      schema: ANALYTICS_SCHEMA,
      events: events
    }));
  }

  function pruneAnalyticsEvents(events) {
    var cutoff = Date.now() - ANALYTICS_RETENTION_DAYS * DAY_MS;
    return events.filter(function (event) {
      var ts = new Date(event.timestamp).getTime();
      return !Number.isNaN(ts) && ts >= cutoff;
    });
  }

  function listAnalyticsEvents() {
    var store = readAnalyticsStore();
    var pruned = pruneAnalyticsEvents(store.events);

    if (pruned.length !== store.events.length) {
      writeAnalyticsStore(pruned);
    }

    return pruned;
  }

  function appendAnalyticsEvent(event) {
    var events = listAnalyticsEvents();
    events.push(event);

    if (events.length > ANALYTICS_MAX_EVENTS) {
      events = events.slice(events.length - ANALYTICS_MAX_EVENTS);
    }

    writeAnalyticsStore(events);
  }

  function clearAnalyticsEvents() {
    removeLocalStorage(ANALYTICS_KEY);
  }

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function applyPref(pref) {
    root.dataset.theme = pref.theme;
    root.dataset.motion = pref.motion;
    refreshActiveButtons("theme", pref.theme);
    refreshActiveButtons("motion", pref.motion);
  }

  function refreshActiveButtons(toggleType, selectedValue) {
    var selector = '[data-toggle="' + toggleType + '"]';
    var buttons = document.querySelectorAll(selector);
    buttons.forEach(function (button) {
      var isActive = button.getAttribute("data-value") === selectedValue;
      button.classList.toggle("is-active", isActive);
      button.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
  }

  function trackEvent(eventType, payload) {
    var timestamp = new Date().toISOString();
    var event = {
      event_type: eventType,
      timestamp: timestamp,
      page: pageType,
      mode: root.dataset.motion || "lite",
      theme: root.dataset.theme || "normal",
      session_id: runtimeContext.sessionId,
      user_id: buildDailyUserId(runtimeContext.visitorId, timestamp),
      visitor_ref: runtimeContext.visitorId,
      payload: payload || {}
    };

    if (!window.__asamuEvents) {
      window.__asamuEvents = [];
    }
    window.__asamuEvents.push(event);

    appendAnalyticsEvent(event);
  }

  function initToggleHandlers(pref, onMotionChanged) {
    var buttons = document.querySelectorAll(".seg-btn");
    buttons.forEach(function (button) {
      button.addEventListener("click", function () {
        var toggleType = button.getAttribute("data-toggle");
        var value = button.getAttribute("data-value");

        if (toggleType === "theme") {
          pref.theme = value;
          trackEvent("theme_switch", { mode: value });
        }

        if (toggleType === "motion") {
          pref.motion = value;
          trackEvent("motion_mode_switch", { mode: value });
        }

        applyPref(pref);
        writePref(pref);

        if (toggleType === "motion" && typeof onMotionChanged === "function") {
          onMotionChanged(value);
        }
      });
    });
  }

  function buildResumeLink(path) {
    var targetPath = path || "article.html";
    return targetPath + "?resume=1";
  }

  function initHomeResumeBar() {
    var bar = document.getElementById("home-resume");
    var title = document.getElementById("resume-home-title");
    var recap = document.getElementById("resume-home-recap");
    var link = document.getElementById("resume-home-link");
    var resume = readResume();

    if (!bar || !title || !recap || !link || !resume) {
      return;
    }

    title.textContent = "上次阅读：" + (resume.article_title || "未命名文章") + " / " + (resume.chapter_title || "章节");
    recap.textContent = "30 秒回顾：" + (resume.chapter_recap || "你上次停在一个关键转折点，继续即可接上叙事。");
    link.href = buildResumeLink(resume.path);
    bar.hidden = false;

    trackEvent("resume_bar_view", {
      placement: "home",
      article_id: resume.article_id,
      chapter_id: resume.chapter_id
    });

    link.addEventListener("click", function () {
      trackEvent("resume_click", {
        placement: "home",
        article_id: resume.article_id,
        chapter_id: resume.chapter_id
      });
    });
  }

  function initSourcePanel() {
    if (!sourceToggle || !sourcePanel) {
      return;
    }

    sourceToggle.addEventListener("click", function () {
      var nextExpanded = sourceToggle.getAttribute("aria-expanded") !== "true";
      sourceToggle.setAttribute("aria-expanded", nextExpanded ? "true" : "false");
      sourcePanel.hidden = !nextExpanded;
      trackEvent("source_panel_toggle", { expanded: nextExpanded });
    });
  }

  function updateLoadStatus() {
    if (!loadState) {
      return;
    }

    var startedAt = performance.now();

    function markReady() {
      var elapsed = Math.max(0, Math.round(performance.now() - startedAt));
      loadState.classList.add("is-ready");
      var text = loadState.querySelector(".status-text");
      if (text) {
        text.textContent = "页面状态稳定 | 检测延时 " + elapsed + "ms";
      }
      trackEvent("load_state_ready", { duration_ms: elapsed });
    }

    if (document.readyState === "complete") {
      markReady();
      return;
    }

    window.addEventListener("load", markReady, { once: true });
  }

  function ensureDegradeNotice() {
    if (!body) {
      return null;
    }

    var existing = document.getElementById("degrade-guard-notice");
    if (existing) {
      return existing;
    }

    var notice = document.createElement("aside");
    notice.id = "degrade-guard-notice";
    notice.className = "degrade-notice is-warning";
    notice.hidden = true;
    notice.setAttribute("role", "status");
    notice.setAttribute("aria-live", "polite");
    notice.innerHTML = '<p class="degrade-title">性能护栏</p><p class="degrade-message">监测中...</p>';

    body.prepend(notice);
    return notice;
  }

  function initPerformanceGuard(pref) {
    if (!window.requestAnimationFrame) {
      return null;
    }

    var notice = ensureDegradeNotice();
    if (!notice) {
      return null;
    }

    var messageNode = notice.querySelector(".degrade-message");

    var LOW_FPS_THRESHOLD = 42;
    var LOW_FPS_STREAK_LIMIT = 6;
    var FPS_SAMPLE_MS = 1000;
    var LONG_TASK_WINDOW_MS = 30000;
    var LONG_TASK_LIMIT = 6;
    var RETRY_DELAY_MS = 300000;

    var state = {
      autoDegraded: false,
      userForcedStatic: pref.motion === "static",
      lowFpsStreak: 0,
      longTaskHits: [],
      retryTimer: 0,
      previousMotion: pref.motion === "static" ? "lite" : pref.motion,
      frameCount: 0,
      sampleStart: 0
    };

    function pruneLongTasks(now) {
      state.longTaskHits = state.longTaskHits.filter(function (time) {
        return now - time <= LONG_TASK_WINDOW_MS;
      });
    }

    function showNotice(message, tone) {
      notice.hidden = false;
      notice.classList.toggle("is-ok", tone === "ok");
      notice.classList.toggle("is-warning", tone !== "ok");
      if (messageNode) {
        messageNode.textContent = message;
      }
    }

    function hideNoticeAfter(delay) {
      window.setTimeout(function () {
        if (!state.autoDegraded && !state.userForcedStatic) {
          notice.hidden = true;
        }
      }, delay);
    }

    function shouldHoldStatic() {
      pruneLongTasks(Date.now());
      return state.lowFpsStreak >= 3 || state.longTaskHits.length >= 3;
    }

    function scheduleRetry(reason) {
      clearTimeout(state.retryTimer);
      state.retryTimer = window.setTimeout(function () {
        if (state.userForcedStatic) {
          trackEvent("degrade_auto_retry", {
            result: "user_static",
            reason: reason
          });
          return;
        }

        if (shouldHoldStatic()) {
          trackEvent("degrade_auto_retry", {
            result: "hold_static",
            reason: reason,
            low_fps_streak: state.lowFpsStreak,
            longtask_count_30s: state.longTaskHits.length
          });

          showNotice("系统检测到负载仍偏高，继续保持全静态模式并稍后重试。", "warning");
          scheduleRetry(reason);
          return;
        }

        state.autoDegraded = false;
        pref.motion = state.previousMotion === "static" ? "lite" : state.previousMotion;
        applyPref(pref);
        writePref(pref);
        state.lowFpsStreak = 0;
        state.longTaskHits = [];

        trackEvent("degrade_auto_retry", {
          result: "restored",
          reason: reason,
          mode: pref.motion
        });

        showNotice("性能恢复检测通过，已自动尝试恢复轻动效。", "ok");
        hideNoticeAfter(4200);
      }, RETRY_DELAY_MS);
    }

    function triggerAutoDegrade(reason, detail) {
      if (state.autoDegraded || state.userForcedStatic || pref.motion === "static") {
        return;
      }

      state.autoDegraded = true;
      state.previousMotion = pref.motion || "lite";
      pref.motion = "static";
      applyPref(pref);
      writePref(pref);

      showNotice("检测到性能压力，已自动切换到全静态模式。5 分钟后将自动尝试恢复。", "warning");

      trackEvent("degrade_auto_on", {
        reason: reason,
        page: pageType,
        detail: detail || {}
      });

      scheduleRetry(reason);
    }

    function onAnimationFrame(ts) {
      if (!state.sampleStart) {
        state.sampleStart = ts;
      }

      state.frameCount += 1;
      var elapsed = ts - state.sampleStart;

      if (elapsed >= FPS_SAMPLE_MS) {
        var fps = Math.round((state.frameCount * 1000) / elapsed);

        if (fps < LOW_FPS_THRESHOLD) {
          state.lowFpsStreak += 1;
        } else {
          state.lowFpsStreak = Math.max(0, state.lowFpsStreak - 1);
        }

        if (!state.autoDegraded && state.lowFpsStreak >= LOW_FPS_STREAK_LIMIT) {
          triggerAutoDegrade("fps", {
            fps: fps,
            streak_seconds: state.lowFpsStreak
          });
        }

        state.frameCount = 0;
        state.sampleStart = ts;
      }

      window.requestAnimationFrame(onAnimationFrame);
    }

    window.requestAnimationFrame(onAnimationFrame);

    if ("PerformanceObserver" in window) {
      try {
        var observer = new PerformanceObserver(function (list) {
          var now = Date.now();

          list.getEntries().forEach(function (entry) {
            if (entry.duration >= 50) {
              state.longTaskHits.push(now);
            }
          });

          pruneLongTasks(now);

          if (!state.autoDegraded && state.longTaskHits.length >= LONG_TASK_LIMIT) {
            triggerAutoDegrade("longtask", {
              count_30s: state.longTaskHits.length
            });
          }
        });

        observer.observe({ type: "longtask", buffered: true });
      } catch (err) {
        console.warn("Long task observer unavailable:", err);
      }
    }

    trackEvent("degrade_monitor_active", {
      page: pageType
    });

    return {
      onManualMotionChange: function (mode) {
        if (mode === "static") {
          state.userForcedStatic = true;
          state.autoDegraded = false;
          clearTimeout(state.retryTimer);
          showNotice("你已手动切换为全静态模式，自动恢复已暂停。", "warning");
          return;
        }

        if (state.userForcedStatic) {
          state.userForcedStatic = false;
          notice.hidden = true;
        }
      }
    };
  }

  function initReminderCta(articleId) {
    var reminderBtn = document.getElementById("reminder-btn");
    var reminderStatus = document.getElementById("reminder-status");

    if (!reminderBtn) {
      return;
    }

    reminderBtn.addEventListener("click", function () {
      trackEvent("reminder_click", {
        article_id: articleId,
        source: "chapter-5"
      });

      if (reminderStatus) {
        reminderStatus.textContent = "已记录预约，下期发布时将进入提醒名单（原型事件）。";
      }
    });
  }

  function initArticleReader() {
    if (!body) {
      return;
    }

    var articleId = body.dataset.articleId;
    if (!articleId) {
      return;
    }

    var articleTitle = body.dataset.articleTitle || "未命名文章";
    var chapters = Array.prototype.slice.call(document.querySelectorAll(".chapter[data-chapter-id]"));
    var tocLinks = Array.prototype.slice.call(document.querySelectorAll(".toc-link[data-toc-link]"));
    var progressFill = document.getElementById("read-progress-fill");
    var progressLabel = document.getElementById("read-progress-label");

    var topBar = document.getElementById("article-resume-top");
    var topTitle = document.getElementById("resume-article-title");
    var topRecap = document.getElementById("resume-article-recap");
    var topButton = document.getElementById("resume-article-btn");

    var inlineBar = document.getElementById("article-resume-inline");
    var inlineTitle = document.getElementById("resume-inline-title");
    var inlineRecap = document.getElementById("resume-inline-recap");
    var saveHint = document.getElementById("save-hint");

    if (!chapters.length) {
      return;
    }

    initReminderCta(articleId);

    var activeChapterId = chapters[0].dataset.chapterId;
    var visibleRatios = {};
    var scrollSaveTimer = 0;
    var isRestoring = false;
    var sessionStart = Date.now();

    function getScrollPercent() {
      var doc = document.documentElement;
      var maxScrollable = doc.scrollHeight - window.innerHeight;
      if (maxScrollable <= 0) {
        return 0;
      }
      return Math.max(0, Math.min(100, Math.round((window.scrollY / maxScrollable) * 100)));
    }

    function findChapterById(chapterId) {
      for (var i = 0; i < chapters.length; i += 1) {
        if (chapters[i].dataset.chapterId === chapterId) {
          return chapters[i];
        }
      }
      return null;
    }

    function getChapterMeta(chapterId) {
      var chapter = findChapterById(chapterId) || chapters[0];
      var heading = chapter.querySelector("h2");
      return {
        id: chapter.dataset.chapterId,
        title: heading ? heading.textContent : "章节",
        recap: chapter.dataset.recap || "回到这个章节即可快速续上阅读线索。"
      };
    }

    function updateProgressView(scrollPercent) {
      if (progressFill) {
        progressFill.style.width = scrollPercent + "%";
      }
      if (progressLabel) {
        progressLabel.textContent = scrollPercent + "%";
      }
    }

    function setActiveChapter(chapterId, shouldTrack) {
      if (!chapterId) {
        return;
      }

      if (activeChapterId !== chapterId && shouldTrack) {
        trackEvent("chapter_change", {
          article_id: articleId,
          from: activeChapterId,
          to: chapterId
        });
      }

      activeChapterId = chapterId;
      var meta = getChapterMeta(chapterId);

      chapters.forEach(function (chapter) {
        chapter.classList.toggle("is-active", chapter.dataset.chapterId === chapterId);
      });

      tocLinks.forEach(function (link) {
        var isActive = link.dataset.tocLink === chapterId;
        link.classList.toggle("is-active", isActive);
        link.setAttribute("aria-current", isActive ? "true" : "false");
      });

      if (topTitle) {
        topTitle.textContent = "你上次停在：" + meta.title;
      }
      if (topRecap) {
        topRecap.textContent = "30 秒回顾：" + meta.recap;
      }
      if (inlineTitle) {
        inlineTitle.textContent = "当前章节：" + meta.title;
      }
      if (inlineRecap) {
        inlineRecap.textContent = "30 秒回顾：" + meta.recap;
      }
    }

    function persistResume(reason) {
      var meta = getChapterMeta(activeChapterId);
      var scrollPercent = getScrollPercent();
      var resume = {
        schema: RESUME_SCHEMA,
        article_id: articleId,
        article_title: articleTitle,
        chapter_id: meta.id,
        chapter_title: meta.title,
        chapter_recap: meta.recap,
        scroll_pct: scrollPercent,
        saved_at: new Date().toISOString(),
        path: "article.html"
      };

      writeResume(resume);

      if (inlineBar && scrollPercent >= 18) {
        inlineBar.hidden = false;
      }

      if (saveHint) {
        saveHint.textContent = "已自动保存到 " + meta.title + " / " + scrollPercent + "%";
      }

      if (reason === "hidden") {
        trackEvent("read_interrupt", {
          article_id: articleId,
          chapter_id: meta.id,
          scroll_pct: scrollPercent,
          duration_ms: Date.now() - sessionStart
        });
      }
    }

    function schedulePersist() {
      clearTimeout(scrollSaveTimer);
      scrollSaveTimer = window.setTimeout(function () {
        persistResume("scroll");
      }, 220);
    }

    function scrollToSavedPosition(resume, trackClick) {
      var target = document.getElementById(resume.chapter_id);
      var behavior = root.dataset.motion === "static" ? "auto" : "smooth";

      if (target) {
        target.scrollIntoView({ behavior: behavior, block: "start" });
      }

      setActiveChapter(resume.chapter_id, false);
      updateProgressView(typeof resume.scroll_pct === "number" ? resume.scroll_pct : getScrollPercent());

      if (trackClick) {
        trackEvent("resume_click", {
          placement: "article",
          article_id: resume.article_id,
          chapter_id: resume.chapter_id
        });
      }
    }

    function restoreResumeEntry() {
      var resume = readResume();
      if (!resume || resume.article_id !== articleId) {
        return;
      }

      if (topBar) {
        topBar.hidden = false;
      }

      setActiveChapter(resume.chapter_id, false);

      trackEvent("resume_bar_view", {
        placement: "article",
        article_id: resume.article_id,
        chapter_id: resume.chapter_id
      });

      if (topButton) {
        topButton.addEventListener("click", function () {
          scrollToSavedPosition(resume, true);
        });
      }

      var params = new URLSearchParams(window.location.search);
      if (params.get("resume") === "1") {
        isRestoring = true;
        window.requestAnimationFrame(function () {
          window.setTimeout(function () {
            scrollToSavedPosition(resume, false);
            isRestoring = false;
          }, 60);
        });
      }
    }

    function initChapterObserver() {
      var observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          var chapterId = entry.target.dataset.chapterId;
          if (entry.isIntersecting) {
            visibleRatios[chapterId] = entry.intersectionRatio;
          } else {
            delete visibleRatios[chapterId];
          }
        });

        var bestChapter = activeChapterId;
        var bestRatio = 0;
        Object.keys(visibleRatios).forEach(function (chapterId) {
          if (visibleRatios[chapterId] > bestRatio) {
            bestRatio = visibleRatios[chapterId];
            bestChapter = chapterId;
          }
        });

        setActiveChapter(bestChapter, true);
      }, {
        root: null,
        rootMargin: "-20% 0px -55% 0px",
        threshold: [0.15, 0.35, 0.6, 0.9]
      });

      chapters.forEach(function (chapter) {
        observer.observe(chapter);
      });
    }

    tocLinks.forEach(function (link) {
      link.addEventListener("click", function () {
        var chapterId = link.dataset.tocLink;
        setActiveChapter(chapterId, true);
        schedulePersist();
      });
    });

    window.addEventListener("scroll", function () {
      var scrollPercent = getScrollPercent();
      updateProgressView(scrollPercent);
      if (!isRestoring) {
        schedulePersist();
      }
    }, { passive: true });

    window.addEventListener("beforeunload", function () {
      persistResume("hidden");
    });

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        persistResume("hidden");
      }
    });

    updateProgressView(getScrollPercent());
    setActiveChapter(activeChapterId, false);
    restoreResumeEntry();
    initChapterObserver();
    persistResume("start");

    trackEvent("read_start", {
      article_id: articleId,
      chapter_id: activeChapterId
    });
  }

  function toPercent(numerator, denominator) {
    if (!denominator || denominator <= 0) {
      return 0;
    }
    return Math.round((numerator / denominator) * 100);
  }

  function distinctSessionCount(events, predicate) {
    var map = {};
    events.forEach(function (event) {
      if (!event.session_id) {
        return;
      }
      if (predicate(event)) {
        map[event.session_id] = true;
      }
    });
    return Object.keys(map).length;
  }

  function recentEvents(days) {
    var cutoff = Date.now() - days * DAY_MS;
    return listAnalyticsEvents().filter(function (event) {
      var ts = new Date(event.timestamp).getTime();
      return !Number.isNaN(ts) && ts >= cutoff;
    });
  }

  function computePilotSummary() {
    var events = recentEvents(PILOT_WINDOW_DAYS);

    var landingSessions = distinctSessionCount(events, function (event) {
      return event.event_type === "landing_view";
    });

    var resumeSessions = distinctSessionCount(events, function (event) {
      return event.event_type === "resume_click";
    });

    var reminderSessions = distinctSessionCount(events, function (event) {
      return event.event_type === "reminder_click";
    });

    var resumeBarSessions = distinctSessionCount(events, function (event) {
      return event.event_type === "resume_bar_view";
    });

    var degradeCount = events.filter(function (event) {
      return event.event_type === "degrade_auto_on";
    }).length;

    var interruptCount = events.filter(function (event) {
      return event.event_type === "read_interrupt";
    }).length;

    var retryEvents = events.filter(function (event) {
      return event.event_type === "degrade_auto_retry";
    });

    var restoreSuccess = retryEvents.filter(function (event) {
      return event.payload && event.payload.result === "restored";
    }).length;

    var restoreRate = retryEvents.length > 0 ? restoreSuccess / retryEvents.length : 1;

    var visitorDays = {};
    events.forEach(function (event) {
      if (event.event_type !== "landing_view") {
        return;
      }

      var visitorRef = event.visitor_ref || event.user_id || "unknown";
      var day = (event.timestamp || "").slice(0, 10);
      if (!visitorDays[visitorRef]) {
        visitorDays[visitorRef] = {};
      }
      visitorDays[visitorRef][day] = true;
    });

    var visitors = Object.keys(visitorDays);
    var revisitVisitors = visitors.filter(function (visitorRef) {
      return Object.keys(visitorDays[visitorRef]).length > 1;
    }).length;

    var revisitRate = visitors.length > 0 ? revisitVisitors / visitors.length : 0;
    var resumeRate = landingSessions > 0 ? resumeSessions / landingSessions : 0;
    var reminderRate = landingSessions > 0 ? reminderSessions / landingSessions : 0;
    var resumeSuccessRate = resumeBarSessions > 0 ? resumeSessions / resumeBarSessions : 0;

    var passMap = {
      revisit: revisitRate >= 0.4,
      reminder: reminderRate >= 0.25,
      resume: resumeSuccessRate >= 0.85,
      stability: degradeCount <= 3 && restoreRate >= 0.6
    };

    var passCount = 0;
    Object.keys(passMap).forEach(function (key) {
      if (passMap[key]) {
        passCount += 1;
      }
    });

    var riskLevel = "Low";
    if (degradeCount >= 3 || restoreRate < 0.4) {
      riskLevel = "High";
    } else if (degradeCount >= 1 || interruptCount >= 3) {
      riskLevel = "Medium";
    }

    var decision = "KILL";
    var decisionNote = "飞轮指标达标不足，建议停止当前路径。";

    if (landingSessions < PILOT_MIN_SAMPLE) {
      decision = "PIVOT";
      decisionNote = "样本会话不足，暂按 PIVOT 处理并继续补齐试点数据。";
    } else if (passCount >= 3) {
      decision = "GO";
      decisionNote = "至少 3 项核心指标达标，可进入下一阶段扩展。";
    } else if (passCount === 2) {
      decision = "PIVOT";
      decisionNote = "当前仅 2 项达标，建议重构回访触发机制后复测。";
    }

    return {
      eventsCount: events.length,
      landingSessions: landingSessions,
      resumeSessions: resumeSessions,
      reminderSessions: reminderSessions,
      resumeRate: resumeRate,
      reminderRate: reminderRate,
      resumeSuccessRate: resumeSuccessRate,
      degradeCount: degradeCount,
      restoreRate: restoreRate,
      interruptCount: interruptCount,
      revisitRate: revisitRate,
      riskLevel: riskLevel,
      decision: decision,
      decisionNote: decisionNote,
      passCount: passCount
    };
  }

  function setText(id, value) {
    var node = document.getElementById(id);
    if (node) {
      node.textContent = value;
    }
  }

  function applyDecisionBadgeState(decision) {
    var badge = document.getElementById("pilot-decision");
    if (!badge) {
      return;
    }

    badge.classList.remove("is-go", "is-pivot", "is-kill");

    if (decision === "GO") {
      badge.classList.add("is-go");
      return;
    }

    if (decision === "PIVOT") {
      badge.classList.add("is-pivot");
      return;
    }

    badge.classList.add("is-kill");
  }

  function seedPilotData() {
    var seeded = [];
    var now = Date.now();

    function addSeedEvent(dayOffset, hourOffset, eventType, visitorRef, sessionId, payload) {
      var timestamp = new Date(now - dayOffset * DAY_MS + hourOffset * 60 * 60 * 1000).toISOString();
      seeded.push({
        event_type: eventType,
        timestamp: timestamp,
        page: eventType === "landing_view" ? "home" : "article",
        mode: "lite",
        theme: "normal",
        session_id: sessionId,
        user_id: buildDailyUserId(visitorRef, timestamp),
        visitor_ref: visitorRef,
        payload: payload || {}
      });
    }

    for (var day = 6; day >= 0; day -= 1) {
      for (var s = 0; s < 12; s += 1) {
        var visitorRef = "seed-v-" + (s % 5);
        var sessionId = "seed-session-" + day + "-" + s;
        var hour = 9 + (s % 6);

        addSeedEvent(day, hour, "landing_view", visitorRef, sessionId, { source: "seed" });

        if (s < 10) {
          addSeedEvent(day, hour + 0.1, "resume_bar_view", visitorRef, sessionId, { placement: "home" });
        }

        if (s < 8) {
          addSeedEvent(day, hour + 0.2, "resume_click", visitorRef, sessionId, { placement: "home" });
        }

        if (s < 4) {
          addSeedEvent(day, hour + 0.35, "reminder_click", visitorRef, sessionId, { article_id: "pulse-reader-001" });
        }

        if (s % 4 === 0) {
          addSeedEvent(day, hour + 0.4, "read_interrupt", visitorRef, sessionId, { article_id: "pulse-reader-001" });
        }
      }

      if (day === 4 || day === 2) {
        addSeedEvent(day, 19, "degrade_auto_on", "seed-v-0", "seed-guard-" + day, { reason: "fps" });
        addSeedEvent(day, 19.2, "degrade_auto_retry", "seed-v-0", "seed-guard-" + day, { result: "restored" });
      }
    }

    writeAnalyticsStore(seeded);
  }

  function initDashboardActions(renderFn) {
    var seedBtn = document.getElementById("seed-pilot-data");
    var resetBtn = document.getElementById("reset-pilot-data");

    if (seedBtn && !seedBtn.dataset.bound) {
      seedBtn.dataset.bound = "1";
      seedBtn.addEventListener("click", function () {
        seedPilotData();
        renderFn();
      });
    }

    if (resetBtn && !resetBtn.dataset.bound) {
      resetBtn.dataset.bound = "1";
      resetBtn.addEventListener("click", function () {
        clearAnalyticsEvents();
        renderFn();
      });
    }
  }

  function renderPilotDashboard() {
    var board = document.getElementById("analytics-dashboard");
    if (!board) {
      return;
    }

    var summary = computePilotSummary();

    setText("risk-degrade-count", String(summary.degradeCount));
    setText("risk-restore-rate", String(toPercent(summary.restoreRate, 1)) + "%");
    setText("risk-interrupt-count", String(summary.interruptCount));
    setText("risk-level", summary.riskLevel);

    setText("funnel-landing", String(summary.landingSessions));
    setText("funnel-resume", String(summary.resumeSessions));
    setText("funnel-reminder", String(summary.reminderSessions));
    setText("funnel-resume-rate", String(toPercent(summary.resumeRate, 1)) + "%");
    setText("funnel-reminder-rate", String(toPercent(summary.reminderRate, 1)) + "%");

    setText("pilot-decision", summary.decision);
    setText("pilot-decision-note", summary.decisionNote);
    setText("pilot-window", "统计窗口：最近 " + PILOT_WINDOW_DAYS + " 天 | 事件样本 " + summary.eventsCount + " 条 | 达标项 " + summary.passCount + "/4");
    applyDecisionBadgeState(summary.decision);

    initDashboardActions(renderPilotDashboard);
  }

  function initArticleAnalyticsHooks() {
    var reminderBtn = document.getElementById("reminder-btn");
    if (reminderBtn) {
      reminderBtn.addEventListener("click", function () {
        renderPilotDashboard();
      });
    }
  }

  function initArticleReaderAndAnalytics() {
    initArticleReader();
    initArticleAnalyticsHooks();
  }

  function bootstrap() {
    var savedPref = readPref();
    var pref = savedPref || {
      theme: DEFAULT_PREF.theme,
      motion: DEFAULT_PREF.motion
    };

    if (!savedPref && prefersReducedMotion()) {
      pref.motion = "static";
    }

    applyPref(pref);
    writePref(pref);

    var guardApi = initPerformanceGuard(pref);

    initToggleHandlers(pref, guardApi ? guardApi.onManualMotionChange : null);
    initSourcePanel();
    updateLoadStatus();

    if (pageType === "home") {
      initHomeResumeBar();
      renderPilotDashboard();
    }

    if (pageType === "article") {
      initArticleReaderAndAnalytics();
    }

    trackEvent("landing_view", {
      page: pageType,
      theme: pref.theme,
      motion: pref.motion
    });

    if (pageType === "home") {
      renderPilotDashboard();
    }
  }

  bootstrap();
})();
