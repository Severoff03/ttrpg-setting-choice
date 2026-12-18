(() => {
  "use strict";

  const apiUrl = "https://urban-fantasy-setting-results.shadymaze3.chatgpt.site";
  const draftKey = "urban-fantasy-survey-draft-v1";
  const tokenKey = "urban-fantasy-survey-token-v1";
  const questions = [
    { id: "state", label: "В каком штате будем играть?", multiple: true, options: ["Калифорния (GTA V)", "Флорида (GTA VI)", "Вашингтон (это сложно объяснить)", "Мичиган (Watch Dogs)"] },
    { id: "period", label: "В какой временной период?", multiple: true, options: ["1950-е", "1990-е", "2010-е", "Наше время (прямо сейчас)"] },
    { id: "origin", label: "Фэнтези было в мире всегда?", options: ["Было изначально", "Появилось давно (50 лет назад)", "Появилось недавно (5 лет назад)"] },
    { id: "fantasy", label: "Количество фэнтези в мире", scale: true, min: "1 — минимум фэнтези", max: "10 — мир насыщен фэнтези" },
    { id: "racism", label: "Количество фэнтезийного расизма", scale: true, min: "1 — почти отсутствует", max: "10 — выражен очень сильно" },
  ];

  const byId = id => document.getElementById(id);
  const form = byId("feedback-form");
  const status = byId("form-status");
  const nameInput = byId("player-name");
  let validationAttempted = false;
  let sending = false;
  let resetTimer;
  let token = "";

  function renderQuestion(question) {
    const options = question.scale ? Array.from({ length: 10 }, (_, index) => String(index + 1)) : question.options;
    const optionClass = question.scale ? "score-options" : question.id === "origin" ? "history-options" : "";
    const hint = question.multiple ? '<p class="question-hint">Можно выбрать несколько вариантов.</p>' : "";
    const endpoints = question.scale ? `<div class="scale-endpoints" id="ends-${question.id}"><span>${question.min}</span><span>${question.max}</span></div>` : "";
    const choices = options.map(option => `
      <label class="choice-label"><input type="${question.multiple ? "checkbox" : "radio"}" name="${question.id}" value="${option}" ${question.scale ? `aria-describedby="ends-${question.id}"` : ""}><span>${option}</span></label>`).join("");
    return `<fieldset class="choice-group" id="question-${question.id}"><legend>${question.label}</legend>${hint}<div class="choice-options ${optionClass}">${choices}</div>${endpoints}<p class="field-error" id="error-${question.id}" hidden></p></fieldset>`;
  }

  byId("questions").innerHTML = questions.map(renderQuestion).join("");
  nameInput.closest(".field").insertAdjacentHTML("beforeend", '<p class="field-error" id="error-name" hidden></p>');

  function readAnswer() {
    const data = new FormData(form);
    const payload = { name: nameInput.value.trim() };
    for (const question of questions) {
      const value = data.get(question.id);
      payload[question.id] = question.multiple ? data.getAll(question.id) : question.scale ? Number(value) || null : value || "";
    }
    return payload;
  }

  function showValidation(group, controls, errorId, valid, message) {
    const invalid = validationAttempted && !valid;
    group.classList.toggle("validation-invalid", invalid);
    const error = byId(errorId);
    error.hidden = !invalid;
    error.textContent = message;
    controls.forEach((control, index) => {
      control.setCustomValidity(index === 0 && !valid ? message : "");
      if (invalid) control.setAttribute("aria-invalid", "true");
      else control.removeAttribute("aria-invalid");
      const descriptions = new Set((control.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean));
      if (invalid) descriptions.add(errorId);
      else descriptions.delete(errorId);
      if (descriptions.size) control.setAttribute("aria-describedby", [...descriptions].join(" "));
      else control.removeAttribute("aria-describedby");
    });
  }

  function validate(report = false) {
    if (report) validationAttempted = true;
    const answer = readAnswer();
    showValidation(nameInput.closest(".field"), [nameInput], "error-name", Boolean(answer.name), "Укажите имя или ник.");
    for (const question of questions) {
      const group = byId(`question-${question.id}`);
      const controls = [...group.querySelectorAll("input")];
      const value = answer[question.id];
      const valid = question.multiple ? value.length > 0 : question.scale ? Number.isInteger(value) && value >= 1 && value <= 10 : Boolean(value);
      const message = question.scale ? "Выберите оценку от 1 до 10." : "Выберите вариант ответа.";
      showValidation(group, controls, `error-${question.id}`, valid, message);
    }
    if (!report) return;
    const valid = form.reportValidity();
    if (!valid) status.textContent = "Заполните все обязательные поля.";
    return valid;
  }

  function saveDraft() {
    try {
      localStorage.setItem(draftKey, JSON.stringify(readAnswer()));
      byId("draft-status").textContent = "Черновик сохранён на устройстве";
    } catch {
      byId("draft-status").textContent = "Автосохранение недоступно";
    }
  }

  function restoreDraft() {
    try {
      token = localStorage.getItem(tokenKey) || "";
      const saved = JSON.parse(localStorage.getItem(draftKey));
      if (!saved || typeof saved !== "object") return;
      if (typeof saved.name === "string") nameInput.value = saved.name.slice(0, 60);
      for (const question of questions) {
        const values = question.multiple && Array.isArray(saved[question.id]) ? saved[question.id] : [saved[question.id]];
        byId(`question-${question.id}`).querySelectorAll("input").forEach(control => {
          control.checked = values.some(value => String(value) === control.value);
        });
      }
    } catch { /* The form works with browser storage disabled. */ }
  }

  async function post(path, body) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(new URL(path, apiUrl), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        credentials: "omit",
        signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok) {
        const error = new Error(data.error || "Не удалось отправить ответ.");
        error.status = response.status;
        throw error;
      }
      return data;
    } finally { clearTimeout(timeout); }
  }

  async function newSession() {
    token = (await post("/api/session", {})).token;
    if (!token) throw new Error("Не удалось создать сессию игрока.");
    try { localStorage.setItem(tokenKey, token); } catch { /* Keep the token in memory. */ }
  }

  form.addEventListener("input", () => {
    validate();
    saveDraft();
    if (!sending) status.textContent = "";
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (sending || !validate(true)) return;
    const payload = readAnswer();
    const button = form.querySelector('button[type="submit"]');
    saveDraft();
    sending = true;
    button.disabled = true;
    button.textContent = "Отправка…";
    status.textContent = "Сохраняем ответ…";
    try {
      if (!token) await newSession();
      try { await post("/api/answers", { token, payload }); }
      catch (error) {
        if (error.status !== 401) throw error;
        await newSession();
        await post("/api/answers", { token, payload });
      }
      status.textContent = JSON.stringify(payload) === JSON.stringify(readAnswer()) ? "Ответ отправлен ведущему. Повторная отправка обновит его." : "Ответ сохранён. Отправьте ещё раз, чтобы учесть последние изменения.";
    } catch (error) {
      status.textContent = error.name === "AbortError" || error instanceof TypeError || error instanceof SyntaxError ? "Не удалось связаться с сервисом. Попробуйте ещё раз или скачайте .txt." : error.message;
    } finally {
      sending = false;
      button.disabled = false;
      button.textContent = "Отправить ответ";
    }
  });

  byId("download-answer").addEventListener("click", () => {
    if (!validate(true)) return;
    const answer = readAnswer();
    const lines = ["Городское фэнтези — опрос игроков", `Игрок: ${answer.name}`, ""];
    for (const question of questions) {
      const value = answer[question.id];
      lines.push(question.label, question.scale ? `${value} / 10` : question.multiple ? value.join("; ") : value, "");
    }
    const url = URL.createObjectURL(new Blob(["\uFEFF", lines.join("\n")], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `Городское-фэнтези-${answer.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 40)}.txt`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    status.textContent = "Файл с ответом подготовлен. Пришлите его ведущему.";
  });

  byId("clear-draft").addEventListener("click", () => {
    const button = byId("clear-draft");
    if (!resetTimer) {
      button.textContent = "Нажмите ещё раз, чтобы очистить";
      resetTimer = setTimeout(() => { resetTimer = null; button.textContent = "Очистить черновик"; }, 5000);
      return;
    }
    clearTimeout(resetTimer);
    resetTimer = null;
    form.reset();
    validationAttempted = false;
    validate();
    saveDraft();
    button.textContent = "Очистить черновик";
    status.textContent = "Черновик очищен.";
  });

  restoreDraft();
  validate();
})();
