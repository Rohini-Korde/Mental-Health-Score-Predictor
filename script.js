(() => {
  "use strict";

  // Preserved FastAPI backend base URL (trailing slash stripped safely when building the endpoint URL)
  const API_BASE = "https://mental-health-score-predictor-mlxh.onrender.com";

  const form = document.getElementById("predict-form");
  const submitBtn = document.getElementById("submit-btn");
  const resetBtn = document.getElementById("reset-btn");
  const errorRetryBtn = document.getElementById("error-retry-btn");

  const stateIdle = document.getElementById("state-idle");
  const stateLoading = document.getElementById("state-loading");
  const stateResult = document.getElementById("state-result");
  const stateError = document.getElementById("state-error");

  const scoreNumberEl = document.getElementById("score-number");
  const scoreBandEl = document.getElementById("score-band");
  const scoreContextEl = document.getElementById("score-context");
  const gaugeFill = document.getElementById("gauge-fill");
  const errorLabelEl = document.getElementById("error-label");
  const errorCopyEl = document.getElementById("error-copy");
  const segGroup = document.getElementById("stress_level_group");
  const stressHiddenInput = document.getElementById("stress_level");

  const GAUGE_ARC_LENGTH = 314;

  function drawTicks() {
    document.querySelectorAll(".gauge-ticks").forEach((group) => {
      group.innerHTML = "";
      const cx = 120, cy = 140, outer = 100, inner = 90;
      for (let value = 0; value <= 10; value += 2) {
        const angle = Math.PI - (value / 10) * Math.PI;
        const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
        line.setAttribute("x1", (cx + outer * Math.cos(angle)).toFixed(1));
        line.setAttribute("y1", (cy - outer * Math.sin(angle)).toFixed(1));
        line.setAttribute("x2", (cx + inner * Math.cos(angle)).toFixed(1));
        line.setAttribute("y2", (cy - inner * Math.sin(angle)).toFixed(1));
        group.appendChild(line);
      }
    });
  }
  drawTicks();

  function fieldWrapper(input) {
    return input ? input.closest(".field") : null;
  }

  function setFieldError(input, message) {
    const wrapper = fieldWrapper(input);
    if (!wrapper) return;
    wrapper.classList.add("field-error");
    const messageEl = wrapper.querySelector(".error-msg");
    if (messageEl) messageEl.textContent = message;
  }

  function clearFieldError(input) {
    const wrapper = fieldWrapper(input);
    if (!wrapper) return;
    wrapper.classList.remove("field-error");
    const messageEl = wrapper.querySelector(".error-msg");
    if (messageEl) messageEl.textContent = "";
  }

  function clearAllErrors() {
    form.querySelectorAll(".field").forEach((field) => field.classList.remove("field-error"));
    form.querySelectorAll(".error-msg").forEach((message) => {
      message.textContent = "";
    });
  }

  // Stress level is submitted via the hidden input matching StudentData.stress_level
  segGroup.querySelectorAll(".seg-btn").forEach((button) => {
    button.addEventListener("click", () => {
      segGroup.querySelectorAll(".seg-btn").forEach((item) => {
        item.classList.remove("active");
        item.setAttribute("aria-pressed", "false");
      });
      button.classList.add("active");
      button.setAttribute("aria-pressed", "true");
      stressHiddenInput.value = button.dataset.value;
      clearFieldError(stressHiddenInput);
    });
  });

  function validate(payload) {
    const errors = [];
    const numericChecks = [
      ["age", 6, 100],
      ["avg_daily_usage_hours", 0, 24],
      ["daily_unlocks", 0, Infinity],
      ["study_hours", 0, 24],
      ["physical_activity_hours", 0, 24],
      ["sleep_hours_per_night", 0, 24],
    ];

    numericChecks.forEach(([key, min, max]) => {
      const input = document.getElementById(key);
      const value = payload[key];
      if (!Number.isFinite(value)) {
        errors.push([input, "Please enter a valid number."]);
      } else if ((key === "age" || key === "daily_unlocks") && !Number.isInteger(value)) {
        errors.push([input, "Please enter a whole number."]);
      } else if (value < min || value > max) {
        errors.push([input, `Must be ${max === Infinity ? `${min} or more` : `between ${min} and ${max}`}.`]);
      }
    });

    const literalOptions = {
      gender: ["Male", "Female"],
      academic_level: ["Undergraduate", "Graduate", "High School"],
      most_used_platform: [
        "Facebook", "LinkedIn", "Instagram", "Snapchat",
        "Twitter", "YouTube", "TikTok", "LINE",
        "KakaoTalk", "VKontakte", "WhatsApp", "WeChat"
      ],
      purpose_of_use: ["Networking", "Education", "Entertainment", "News"],
      stress_level: ["Medium", "Low", "Very High", "High"],
    };

    ["gender", "country", "academic_level", "most_used_platform", "purpose_of_use"].forEach((key) => {
      const input = document.getElementById(key);
      if (!payload[key] || String(payload[key]).trim() === "") {
        errors.push([input, "This field is required."]);
      } else if (literalOptions[key] && !literalOptions[key].includes(payload[key])) {
        errors.push([input, "Please select one of the supported options."]);
      }
    });

    if (!payload.stress_level) {
      errors.push([stressHiddenInput, "Please select a stress level."]);
    } else if (!literalOptions.stress_level.includes(payload.stress_level)) {
      errors.push([stressHiddenInput, "Please select a supported stress level."]);
    }
    return errors;
  }

  // Request keys and value types match the StudentData Pydantic model exactly
  function collectPayload() {
    const data = new FormData(form);
    const parseIntStrict = (val) => (val === "" || val === null ? NaN : Number(val));
    const parseFloatStrict = (val) => (val === "" || val === null ? NaN : parseFloat(val));

    return {
      age: parseIntStrict(data.get("age")),
      gender: data.get("gender") || "",
      country: (data.get("country") || "").trim(),
      academic_level: data.get("academic_level") || "",
      most_used_platform: data.get("most_used_platform") || "",
      purpose_of_use: data.get("purpose_of_use") || "",
      avg_daily_usage_hours: parseFloatStrict(data.get("avg_daily_usage_hours")),
      daily_unlocks: parseIntStrict(data.get("daily_unlocks")),
      study_hours: parseFloatStrict(data.get("study_hours")),
      physical_activity_hours: parseFloatStrict(data.get("physical_activity_hours")),
      sleep_hours_per_night: parseFloatStrict(data.get("sleep_hours_per_night")),
      stress_level: data.get("stress_level") || "",
    };
  }

  function showState(name) {
    [stateIdle, stateLoading, stateResult, stateError].forEach((state) => {
      state.hidden = true;
    });
    const states = { idle: stateIdle, loading: stateLoading, result: stateResult, error: stateError };
    if (states[name]) states[name].hidden = false;
  }

  function setSubmitting(isSubmitting) {
    submitBtn.disabled = isSubmitting;
    submitBtn.classList.toggle("loading", isSubmitting);
    submitBtn.setAttribute("aria-busy", String(isSubmitting));
  }

  function renderResult(score) {
    const clamped = Math.max(0, Math.min(10, score));
    scoreNumberEl.textContent = score.toFixed(2);
    scoreBandEl.textContent = "Model-predicted score";
    scoreContextEl.textContent = "This prediction is for informational purposes only and is not a clinical diagnosis.";
    gaugeFill.style.transition = "none";
    gaugeFill.style.strokeDashoffset = String(GAUGE_ARC_LENGTH);
    requestAnimationFrame(() => {
      gaugeFill.style.transition = "";
      gaugeFill.style.strokeDashoffset = String(GAUGE_ARC_LENGTH * (1 - clamped / 10));
    });
    showState("result");
  }

  function renderError(label, copy) {
    errorLabelEl.textContent = label;
    errorCopyEl.textContent = copy;
    showState("error");
  }

  function applyServerValidationErrors(detail) {
    if (!Array.isArray(detail)) return false;
    let matched = false;
    detail.forEach((error) => {
      const field = Array.isArray(error.loc) ? error.loc[error.loc.length - 1] : null;
      const input = field === "stress_level" ? stressHiddenInput : (field ? document.getElementById(field) : null);
      if (input) {
        setFieldError(input, error.msg || "Invalid value.");
        matched = true;
      }
    });
    return matched;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearAllErrors();

    const payload = collectPayload();
    const clientErrors = validate(payload);
    if (clientErrors.length) {
      clientErrors.forEach(([input, message]) => setFieldError(input, message));
      const firstInvalid = clientErrors[0][0];
      if (firstInvalid && firstInvalid.type !== "hidden") firstInvalid.focus();
      else if (firstInvalid === stressHiddenInput) segGroup.querySelector(".seg-btn")?.focus();
      return;
    }

    setSubmitting(true);
    showState("loading");
    try {
      const endpoint = `${API_BASE.replace(/\/+$/, "")}/predict`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (response.status === 422) {
        const body = await response.json().catch(() => null);
        const matched = body && applyServerValidationErrors(body.detail);
        renderError(
          "Check your details",
          matched
            ? "The API marked some fields that need attention. Review the messages in the form and try again."
            : "The API could not accept these details. Please review your inputs and try again."
        );
        return;
      }

      if (!response.ok) {
        let message = `The API responded with status ${response.status}.`;
        const body = await response.json().catch(() => null);
        if (body && typeof body.detail === "string") message = body.detail;
        renderError("Prediction failed", message);
        return;
      }

      const result = await response.json();
      if (typeof result.predicted_mental_health_score !== "number" || !Number.isFinite(result.predicted_mental_health_score)) {
        renderError("Unexpected response", "The API responded, but the predicted score was missing or invalid.");
        return;
      }
      renderResult(result.predicted_mental_health_score);
    } catch (error) {
      renderError(
        "Can't reach the server",
        `Couldn't connect to ${API_BASE}. Check your internet connection and make sure the backend is reachable.`
      );
    } finally {
      setSubmitting(false);
    }
  });

  form.querySelectorAll("input, select").forEach((element) => {
    element.addEventListener("input", () => clearFieldError(element));
    element.addEventListener("change", () => clearFieldError(element));
  });

  function resetPrediction() {
    form.reset();
    clearAllErrors();
    segGroup.querySelectorAll(".seg-btn").forEach((button) => {
      button.classList.remove("active");
      button.setAttribute("aria-pressed", "false");
    });
    stressHiddenInput.value = "";
    gaugeFill.style.strokeDashoffset = String(GAUGE_ARC_LENGTH);
    showState("idle");
    document.getElementById("age").focus();
  }

  resetBtn.addEventListener("click", resetPrediction);
  errorRetryBtn.addEventListener("click", () => {
    clearAllErrors();
    showState("idle");
  });
})();