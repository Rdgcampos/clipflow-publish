"use strict";
(function () {
  var params = new URLSearchParams(window.location.search);
  // Fixed loopback companion only: a ?backend= parameter must never be able
  // to redirect OAuth codes or session traffic to an attacker server.
  sessionStorage.removeItem("clipflow-backend");
  var BACKEND = "http://127.0.0.1:8790";
  var hashSession = new URLSearchParams(window.location.hash.slice(1)).get("session");
  // Session handoff in the fragment is only accepted on the loopback
  // companion origin itself, never on the public site (session fixation).
  if (hashSession && /^(127\.0\.0\.1|localhost)$/.test(window.location.hostname)) {
    sessionStorage.setItem("clipflow-session", hashSession);
    history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  var sessionId = sessionStorage.getItem("clipflow-session") || "";
  var profile = null, pendingMode = null, durationSec = null;
  function $(id) { return document.getElementById(id); }
  var statusBox = $("companion-status"), panel = $("status-panel");
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
  function showStatus(html, isError) { panel.hidden = false;
    panel.className = "status" + (isError ? " error" : ""); panel.innerHTML = html; }
  function api(path, options) {
    options = options || {}; options.headers = options.headers || {};
    options.headers["bypass-tunnel-reminder"] = "1";
    if (sessionId) options.headers["X-Session"] = sessionId;
    if (/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(BACKEND)) options.targetAddressSpace = "loopback";
    var timeoutMs = options.timeoutMs || 10000; delete options.timeoutMs;
    var controller = ("AbortController" in window) ? new AbortController() : null, timer = null;
    if (controller) { options.signal = controller.signal;
      timer = setTimeout(function () { controller.abort(); }, timeoutMs); }
    return fetch(BACKEND + path, options).then(function (resp) {
      if (timer) clearTimeout(timer);
      return resp.json().catch(function () { return {}; }).then(function (data) {
        if (!resp.ok) throw new Error(data.error || ("Local companion error (" + resp.status + ")"));
        return data; });
    }, function (err) { if (timer) clearTimeout(timer); throw err; });
  }
  function companionDown() { statusBox.className = "notice error";
    statusBox.innerHTML = "The ClipFlow Publish companion on your computer is not responding. Start it on the computer where your finished videos live, allow local network access if your browser asks, then reload this page. Your credentials stay on that computer."; }

  function commercialValid() {
    return !$("commercial-toggle").checked || $("brand-organic").checked || $("brand-content").checked;
  }
  function durationValid() {
    return !(profile && profile.max_video_post_duration_sec && durationSec &&
      durationSec > profile.max_video_post_duration_sec);
  }
  function refreshButtons() {
    var base = Boolean(sessionId && $("video-file").files.length && durationValid());
    var direct = base && Boolean($("privacy").value) && commercialValid() &&
      !($("brand-content").checked && $("privacy").value === "SELF_ONLY");
    $("publish-btn").disabled = !direct;
    $("publish-btn").title = direct ? "" : (!$("privacy").value ?
      "Select who can watch this video first." : (!commercialValid() ?
      "You need to indicate if your content promotes yourself, a third party, or both." : ""));
    $("draft-btn").disabled = !base;
    $("commercial-options").hidden = !$("commercial-toggle").checked;
    $("brand-organic-note").hidden = !$("brand-organic").checked;
    $("brand-content-note").hidden = !$("brand-content").checked;
    $("commercial-error").hidden = commercialValid();
    $("music-declaration").innerHTML = $("brand-content").checked ?
      "By posting, you agree to TikTok's <a href=\"https://www.tiktok.com/legal/page/global/bc-policy/en\" target=\"_blank\" rel=\"noopener\">Branded Content Policy</a> and <a href=\"https://www.tiktok.com/legal/page/global/music-usage-confirmation/en\" target=\"_blank\" rel=\"noopener\">Music Usage Confirmation</a>." :
      "By posting, you agree to TikTok's <a href=\"https://www.tiktok.com/legal/page/global/music-usage-confirmation/en\" target=\"_blank\" rel=\"noopener\">Music Usage Confirmation</a>.";
    var selfOnly = $("privacy").querySelector('option[value="SELF_ONLY"]');
    if (selfOnly) {
      selfOnly.disabled = $("brand-content").checked;
      selfOnly.textContent = $("brand-content").checked ?
        "SELF ONLY — Branded content visibility cannot be set to private" : "SELF ONLY — only me";
    }
    if ($("brand-content").checked && $("privacy").value === "SELF_ONLY") {
      $("privacy-note").textContent = "Branded content visibility cannot be set to private. Select public or friends visibility.";
    } else {
      $("privacy-note").textContent = "You must manually select a privacy level. ClipFlow Publish does not preselect one.";
    }
  }

  function showProfile(p) {
    profile = p; $("account-card").hidden = false;
    if (p.avatar_url && /^https:\/\//.test(p.avatar_url)) $("account-avatar").src = p.avatar_url;
    $("account-name").textContent = p.display_name || "TikTok account";
    $("account-username").textContent = p.username ? "@" + p.username : "";
    var select = $("privacy");
    select.innerHTML = '<option value="" selected disabled>Select who can watch</option>';
    (p.privacy_level_options || []).forEach(function (opt) {
      var el = document.createElement("option"); el.value = opt;
      el.textContent = opt === "SELF_ONLY" ? "SELF ONLY — only me" : opt.replace(/_/g, " ");
      select.appendChild(el);
    });
    select.value = "";
    [["allow-comment", p.comment_disabled], ["allow-duet", p.duet_disabled],
     ["allow-stitch", p.stitch_disabled]].forEach(function (pair) {
      var box = $(pair[0]); box.checked = false; box.disabled = Boolean(pair[1]);
      box.title = pair[1] ? "Disabled in your TikTok account settings" : "";
    });
    $("connect-btn").textContent = "Reconnect with TikTok";
    refreshButtons();
  }

  api("/api/health").then(function () { statusBox.className = "notice ok";
    statusBox.textContent = "Local companion connected. Credentials stay on your computer.";
  }).catch(companionDown);

  var code = params.get("code");
  if (code) {
    showStatus("Finishing TikTok login…");
    api("/api/exchange", {method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({code:code, state:params.get("state") || ""})}).then(function (data) {
      sessionId = data.session_id; sessionStorage.setItem("clipflow-session", sessionId);
      history.replaceState(null, "", window.location.pathname); showProfile(data.profile);
      showStatus("Connected as <strong>" + esc(data.profile.display_name || "your TikTok account") +
        "</strong>. Now choose the finished video in step 2.");
    }).catch(function (err) { showStatus("TikTok login did not finish: " + esc(err.message), true); });
  } else if (sessionId) {
    api("/api/me").then(function (data) { showProfile(data.profile); })
      .catch(function () { sessionId = ""; sessionStorage.removeItem("clipflow-session"); refreshButtons(); });
  }

  $("connect-btn").addEventListener("click", function () {
    showStatus("Opening TikTok authorization…");
    api("/api/auth-url", {timeoutMs: 4000}).then(function (data) {
      window.location.href = data.url;
    }).catch(function () {
      // Chrome can block public-page fetch to loopback (Local Network
      // Access) before it reaches the companion. A top-level navigation
      // to the companion redirect endpoint still works.
      window.location.href = "http://127.0.0.1:8790/api/auth-redirect";
    });
  });
  $("disconnect-btn").addEventListener("click", function () {
    api("/api/disconnect", {method:"POST"}).catch(function () {}).then(function () {
      sessionId = ""; profile = null;
      sessionStorage.removeItem("clipflow-session");
      $("account-card").hidden = true;
      $("connect-btn").textContent = "Connect with TikTok";
      showStatus("Disconnected. The local session was removed from this computer.");
      refreshButtons();
    });
  });
  $("video-file").addEventListener("change", function () {
    var file = this.files[0], preview = $("video-preview"); durationSec = null;
    if (!file) { preview.hidden = true; $("video-meta").textContent = ""; refreshButtons(); return; }
    preview.src = URL.createObjectURL(file); preview.hidden = false;
    $("video-meta").textContent = file.name + " · " + (file.size / 1048576).toFixed(2) + " MB";
    preview.onloadedmetadata = function () {
      durationSec = preview.duration;
      $("video-meta").textContent += " · " + Math.round(durationSec) + " seconds";
      if (!durationValid()) showStatus("This video is longer than your TikTok account allows (" +
        esc(profile.max_video_post_duration_sec) + " seconds). Choose a shorter video.", true);
      refreshButtons();
    };
    refreshButtons();
  });
  ["privacy","allow-comment","allow-duet","allow-stitch","commercial-toggle",
   "brand-organic","brand-content"].forEach(function (id) {
    $(id).addEventListener("change", refreshButtons);
  });

  function askConfirm(mode) {
    pendingMode = mode;
    var file = $("video-file").files[0];
    var who = profile && profile.username ? "@" + profile.username : "your TikTok account";
    var disclosure = !$("commercial-toggle").checked ? "None" :
      [ $("brand-organic").checked ? "Your brand (Promotional content)" : "",
        $("brand-content").checked ? "Branded content (Paid partnership)" : "" ]
        .filter(Boolean).join(" + ");
    $("confirm-text").innerHTML = mode === "direct" ?
      "<p>Publish <strong>" + esc(file.name) + "</strong> to <strong>" + esc(who) + "</strong> now?</p>" +
      "<p><strong>Caption:</strong> " + esc($("caption").value || "(empty)") + "</p>" +
      "<p><strong>Privacy:</strong> " + esc($("privacy").value) + "</p>" +
      "<p><strong>Allow:</strong> comments " + ($("allow-comment").checked ? "on" : "off") +
      ", duet " + ($("allow-duet").checked ? "on" : "off") +
      ", stitch " + ($("allow-stitch").checked ? "on" : "off") + "</p>" +
      "<p><strong>Commercial disclosure:</strong> " + esc(disclosure) + "</p>" +
      "<p>TikTok may take a few minutes to process the video before it becomes visible.</p>" :
      "<p>Send <strong>" + esc(file.name) + "</strong> to the TikTok drafts of <strong>" +
      esc(who) + "</strong>? You will finish and post it in the TikTok app.</p>";
    $("confirm-modal").hidden = false;
  }
  $("publish-btn").addEventListener("click", function () { askConfirm("direct"); });
  $("draft-btn").addEventListener("click", function () { askConfirm("draft"); });
  $("confirm-no").addEventListener("click", function () {
    $("confirm-modal").hidden = true; pendingMode = null; });
  $("confirm-yes").addEventListener("click", function () {
    $("confirm-modal").hidden = true; if (!pendingMode) return;
    var mode = pendingMode; pendingMode = null;
    var qs = new URLSearchParams({
      mode: mode, caption: $("caption").value, privacy: $("privacy").value,
      disable_comment: $("allow-comment").checked ? "0" : "1",
      disable_duet: $("allow-duet").checked ? "0" : "1",
      disable_stitch: $("allow-stitch").checked ? "0" : "1",
      brand_organic_toggle: $("brand-organic").checked ? "1" : "0",
      brand_content_toggle: $("brand-content").checked ? "1" : "0",
      commercial_toggle: $("commercial-toggle").checked ? "1" : "0",
      duration_sec: durationSec ? String(durationSec) : ""
    });
    $("publish-btn").disabled = true; $("draft-btn").disabled = true;
    showStatus(mode === "direct" ?
      "Uploading and publishing to TikTok… TikTok may take a few minutes to process the video before it becomes visible. Keep this page open." :
      "Uploading to your TikTok drafts… keep this page open.");
    api("/api/post?" + qs.toString(), {method:"POST", body:$("video-file").files[0], timeoutMs:300000})
      .then(function (data) {
        var done = data.status === "PUBLISH_COMPLETE" || data.status === "SEND_TO_USER_INBOX";
        showStatus((done ? "<strong>Done.</strong> " : "<strong>Finished with status:</strong> ") +
          esc(data.status || "unknown") +
          (data.mode === "draft" ? " — open TikTok to find the video in your drafts/inbox and post it." : "") +
          "<br>Publish ID: <code>" + esc(data.publish_id) + "</code>" +
          (data.publicaly_available_post_id ? "<br>Post ID: <code>" + esc(data.publicaly_available_post_id) + "</code>" : "") +
          (data.fail_reason ? "<br>Reason: " + esc(data.fail_reason) : ""), !done);
      })
      .catch(function (err) { showStatus("Sending failed: " + esc(err.message), true); })
      .then(refreshButtons);
  });
  refreshButtons();
})();
