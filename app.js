"use strict";
(function () {
  var params = new URLSearchParams(window.location.search);
  var backendParam = params.get("backend");
  if (backendParam) sessionStorage.setItem("clipflow-backend", backendParam);
  var BACKEND = sessionStorage.getItem("clipflow-backend") || "http://127.0.0.1:8790";
  var sessionId = sessionStorage.getItem("clipflow-session") || "";
  var profile = null;
  var pendingMode = null;

  function $(id) { return document.getElementById(id); }
  var statusBox = $("companion-status");
  var panel = $("status-panel");

  function showStatus(html, isError) {
    panel.hidden = false;
    panel.className = "status" + (isError ? " error" : "");
    panel.innerHTML = html;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function api(path, options) {
    options = options || {};
    options.headers = options.headers || {};
    options.headers["bypass-tunnel-reminder"] = "true";
    if (sessionId) options.headers["X-Session"] = sessionId;
    // Tell Chrome this request targets the loopback companion so the
    // local-network-access check can prompt/allow instead of hanging.
    if (/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(BACKEND)) {
      options.targetAddressSpace = "loopback";
    }
    var timeoutMs = options.timeoutMs || 10000;
    delete options.timeoutMs;
    var controller = ("AbortController" in window) ? new AbortController() : null;
    var timer = null;
    if (controller) {
      options.signal = controller.signal;
      timer = setTimeout(function () { controller.abort(); }, timeoutMs);
    }
    return fetch(BACKEND + path, options).then(function (resp) {
      if (timer) clearTimeout(timer);
      return resp.json().catch(function () { return {}; }).then(function (data) {
        if (!resp.ok) throw new Error(data.error || ("Local companion error (" + resp.status + ")"));
        return data;
      });
    }, function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }
  function companionDown() {
    statusBox.className = "notice error";
    statusBox.innerHTML = "The ClipFlow Publish companion on your computer is not responding. " +
      "Start it on the computer where your finished videos live, allow local network access if your browser asks, then reload this page. " +
      "Your credentials stay on that computer.";
  }

  function refreshButtons() {
    var ready = Boolean(sessionId && $("video-file").files.length);
    $("publish-btn").disabled = !ready;
    $("draft-btn").disabled = !ready;
  }

  function showProfile(p) {
    profile = p;
    $("account-card").hidden = false;
    if (p.avatar_url) $("account-avatar").src = p.avatar_url;
    $("account-name").textContent = p.display_name || "TikTok account";
    $("account-username").textContent = p.username ? "@" + p.username : "";
    var select = $("privacy");
    var options = p.privacy_level_options && p.privacy_level_options.length
      ? p.privacy_level_options : ["SELF_ONLY"];
    select.innerHTML = "";
    options.forEach(function (opt) {
      var el = document.createElement("option");
      el.value = opt;
      el.textContent = opt.replace(/_/g, " ");
      select.appendChild(el);
    });
    select.value = options.indexOf("SELF_ONLY") >= 0 ? "SELF_ONLY" : options[0];
    if (p.comment_disabled) { $("disable-comment").checked = true; $("disable-comment").disabled = true; }
    if (p.duet_disabled) { $("disable-duet").checked = true; $("disable-duet").disabled = true; }
    if (p.stitch_disabled) { $("disable-stitch").checked = true; $("disable-stitch").disabled = true; }
    $("connect-btn").textContent = "Reconnect with TikTok";
    refreshButtons();
  }

  // Companion health
  api("/api/health").then(function () {
    statusBox.className = "notice ok";
    statusBox.textContent = "Local companion connected. Credentials stay on your computer.";
  }).catch(companionDown);

  // Returning from TikTok Login Kit: exchange the code via the companion.
  var code = params.get("code");
  if (code) {
    showStatus("Finishing TikTok login…");
    api("/api/exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: code })
    }).then(function (data) {
      sessionId = data.session_id;
      sessionStorage.setItem("clipflow-session", sessionId);
      history.replaceState(null, "", window.location.pathname);
      showProfile(data.profile);
      showStatus("Connected as <strong>" + esc(data.profile.display_name || "your TikTok account") +
        "</strong>. Now choose the finished video in step 2.");
    }).catch(function (err) {
      showStatus("TikTok login did not finish: " + esc(err.message), true);
    });
  } else if (sessionId) {
    api("/api/me").then(function (data) { showProfile(data.profile); })
      .catch(function () { sessionId = ""; sessionStorage.removeItem("clipflow-session"); });
  }

  $("connect-btn").addEventListener("click", function () {
    api("/api/auth-url").then(function (data) {
      window.location.href = data.url;
    }).catch(function () { companionDown(); });
  });

  $("video-file").addEventListener("change", function () {
    var file = this.files[0];
    var preview = $("video-preview");
    if (!file) { preview.hidden = true; $("video-meta").textContent = ""; refreshButtons(); return; }
    preview.src = URL.createObjectURL(file);
    preview.hidden = false;
    $("video-meta").textContent = file.name + " · " + (file.size / 1048576).toFixed(2) + " MB";
    refreshButtons();
  });

  function askConfirm(mode) {
    pendingMode = mode;
    var file = $("video-file").files[0];
    var who = profile && profile.username ? "@" + profile.username : "your TikTok account";
    $("confirm-text").innerHTML = mode === "direct"
      ? "Publish <strong>" + esc(file.name) + "</strong> to <strong>" + esc(who) + "</strong> now, " +
        "with privacy <strong>" + esc($("privacy").value) + "</strong> and the caption shown in step 2?"
      : "Send <strong>" + esc(file.name) + "</strong> to the TikTok drafts of <strong>" + esc(who) +
        "</strong>? You will finish and post it in the TikTok app.";
    $("confirm-modal").hidden = false;
  }
  $("publish-btn").addEventListener("click", function () { askConfirm("direct"); });
  $("draft-btn").addEventListener("click", function () { askConfirm("draft"); });
  $("confirm-no").addEventListener("click", function () {
    $("confirm-modal").hidden = true; pendingMode = null;
  });
  $("confirm-yes").addEventListener("click", function () {
    $("confirm-modal").hidden = true;
    if (!pendingMode) return;
    var mode = pendingMode; pendingMode = null;
    var file = $("video-file").files[0];
    var qs = new URLSearchParams({
      mode: mode,
      caption: $("caption").value,
      privacy: $("privacy").value,
      disable_comment: $("disable-comment").checked ? "1" : "0",
      disable_duet: $("disable-duet").checked ? "1" : "0",
      disable_stitch: $("disable-stitch").checked ? "1" : "0"
    });
    $("publish-btn").disabled = true;
    $("draft-btn").disabled = true;
    showStatus(mode === "direct"
      ? "Uploading and publishing to TikTok… keep this page open."
      : "Uploading to your TikTok drafts… keep this page open.");
    api("/api/post?" + qs.toString(), { method: "POST", body: file, timeoutMs: 240000 })
      .then(function (data) {
        var done = data.status === "PUBLISH_COMPLETE" || data.status === "SEND_TO_USER_INBOX";
        showStatus(
          (done ? "<strong>Done.</strong> " : "<strong>Finished with status:</strong> ") +
          esc(data.status || "unknown") +
          (data.mode === "draft" ? " — open TikTok to find the video in your drafts/inbox and post it." : "") +
          "<br>Publish ID: <code>" + esc(data.publish_id) + "</code>" +
          (data.fail_reason ? "<br>Reason: " + esc(data.fail_reason) : ""),
          !done);
      })
      .catch(function (err) { showStatus("Sending failed: " + esc(err.message), true); })
      .then(refreshButtons);
  });
})();
