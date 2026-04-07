const TEMP_MAIL_TTL_MS = 10 * 60 * 1000;
const INBOX_POLL_MS = 10000;
const CREATE_COOLDOWN_MS = 3000;
const API_BASE = "https://www.1secmail.com/api/v1/";
const DEFAULT_DOMAINS = ["1secmail.com", "1secmail.net", "1secmail.org"];

function generateMailboxLogin(length = 10) {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => chars[byte % chars.length]).join("");
}

function parseMailbox(email) {
  const normalized = typeof email === "string" ? email.trim().toLowerCase() : "";
  const parts = normalized.split("@");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  return { login: parts[0], domain: parts[1] };
}

function formatRemaining(ms) {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const minutes = String(Math.floor(safe / 60)).padStart(2, "0");
  const seconds = String(safe % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function isExpired(expiresAt, now = Date.now()) {
  return Number.isFinite(expiresAt) && now >= expiresAt;
}

function buildApiUrl(params) {
  const query = new URLSearchParams(params);
  return `${API_BASE}?${query.toString()}`;
}

async function fetchJson(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`http_${response.status}`);
  }
  return response.json();
}

async function loadDomains() {
  const url = buildApiUrl({ action: "getDomainList" });
  const list = await fetchJson(url);
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error("invalid_domain_list");
  }
  return list;
}

async function fetchMessages(email) {
  const parsed = parseMailbox(email);
  if (!parsed) throw new Error("invalid_mailbox");
  const url = buildApiUrl({
    action: "getMessages",
    login: parsed.login,
    domain: parsed.domain,
  });
  const list = await fetchJson(url);
  return Array.isArray(list) ? list : [];
}

async function fetchMessageDetail(email, messageId) {
  const parsed = parseMailbox(email);
  if (!parsed) throw new Error("invalid_mailbox");
  const url = buildApiUrl({
    action: "readMessage",
    login: parsed.login,
    domain: parsed.domain,
    id: String(messageId),
  });
  return fetchJson(url);
}

function buildMailbox(domains = DEFAULT_DOMAINS) {
  const domain = domains[Math.floor(Math.random() * domains.length)] || DEFAULT_DOMAINS[0];
  return `${generateMailboxLogin(10)}@${domain}`;
}

function initTempMail() {
  const mailboxOutputEl = document.getElementById("mailbox-output");
  const ttlOutputEl = document.getElementById("ttl-output");
  const messageCountEl = document.getElementById("message-count");
  const statusEl = document.getElementById("status-message");
  const inboxListEl = document.getElementById("inbox-list");
  const messageDetailEl = document.getElementById("message-detail-output");
  const createBtn = document.getElementById("create-btn");
  const refreshBtn = document.getElementById("refresh-btn");
  const copyBtn = document.getElementById("copy-btn");
  const resetBtn = document.getElementById("reset-btn");

  let activeMailbox = "";
  let expiresAt = 0;
  let timerId = null;
  let pollId = null;
  let createCooldownUntil = 0;
  let domainsCache = [...DEFAULT_DOMAINS];

  function setStatus(message, isError = false) {
    statusEl.textContent = message;
    statusEl.classList.toggle("error", isError);
  }

  function clearIntervals() {
    if (timerId) clearInterval(timerId);
    if (pollId) clearInterval(pollId);
    timerId = null;
    pollId = null;
  }

  function disableInbox(reason) {
    clearIntervals();
    refreshBtn.disabled = true;
    messageCountEl.textContent = "0";
    inboxListEl.innerHTML = "";
    messageDetailEl.textContent = reason || "Selecciona un mensaje para verlo aquí.";
  }

  function updateTtl() {
    if (!activeMailbox || !expiresAt) {
      ttlOutputEl.textContent = "10:00";
      return;
    }
    const remaining = Math.max(0, expiresAt - Date.now());
    ttlOutputEl.textContent = formatRemaining(remaining);
    if (remaining === 0) {
      setStatus("El buzón expiró. Crea uno nuevo.", true);
      mailboxOutputEl.value = "Buzón expirado";
      activeMailbox = "";
      expiresAt = 0;
      disableInbox("Este buzón ya expiró.");
    }
  }

  function renderInbox(messages) {
    messageCountEl.textContent = String(messages.length);
    inboxListEl.innerHTML = "";
    if (messages.length === 0) {
      const empty = document.createElement("li");
      empty.textContent = "Sin mensajes todavía.";
      inboxListEl.appendChild(empty);
      return;
    }

    messages.forEach((message) => {
      const item = document.createElement("li");
      item.className = "inbox-item";
      const button = document.createElement("button");
      button.type = "button";
      const from = message.from || "Remitente desconocido";
      const subject = message.subject || "(sin asunto)";
      const date = message.date || "";
      button.textContent = `${subject} — ${from} ${date ? `(${date})` : ""}`;
      button.addEventListener("click", () => {
        if (!activeMailbox || isExpired(expiresAt)) {
          setStatus("El buzón ya expiró.", true);
          return;
        }
        fetchMessageDetail(activeMailbox, message.id)
          .then((detail) => {
            const lines = [
              `Asunto: ${detail.subject || "(sin asunto)"}`,
              `De: ${detail.from || "-"}`,
              `Fecha: ${detail.date || "-"}`,
              "",
              detail.textBody || "(sin cuerpo de texto)",
            ];
            messageDetailEl.textContent = lines.join("\n");
          })
          .catch((error) => {
            console.error("Error al cargar detalle:", error);
            setStatus("No se pudo cargar el mensaje.", true);
          });
      });
      item.appendChild(button);
      inboxListEl.appendChild(item);
    });
  }

  async function refreshInbox() {
    if (!activeMailbox || isExpired(expiresAt)) {
      setStatus("No hay buzón activo o ya expiró.", true);
      disableInbox("Este buzón no está disponible.");
      return;
    }

    try {
      const messages = await fetchMessages(activeMailbox);
      renderInbox(messages);
      setStatus("Inbox actualizado.");
    } catch (error) {
      console.error("Error actualizando inbox:", error);
      setStatus("No se pudo leer el inbox. Revisa conexión/CORS.", true);
    }
  }

  async function createMailbox() {
    const now = Date.now();
    if (now < createCooldownUntil) {
      setStatus("Espera unos segundos antes de crear otro buzón.", true);
      return;
    }
    createCooldownUntil = now + CREATE_COOLDOWN_MS;

    try {
      domainsCache = await loadDomains();
    } catch (error) {
      console.error("No se pudieron cargar dominios remotos:", error);
      domainsCache = [...DEFAULT_DOMAINS];
      setStatus("Usando dominios por defecto (fallback).");
    }

    activeMailbox = buildMailbox(domainsCache);
    expiresAt = Date.now() + TEMP_MAIL_TTL_MS;
    mailboxOutputEl.value = activeMailbox;
    refreshBtn.disabled = false;
    messageDetailEl.textContent = "Selecciona un mensaje para verlo aquí.";
    clearIntervals();
    updateTtl();
    timerId = setInterval(updateTtl, 1000);
    pollId = setInterval(refreshInbox, INBOX_POLL_MS);
    await refreshInbox();
  }

  function resetAll() {
    activeMailbox = "";
    expiresAt = 0;
    mailboxOutputEl.value = "";
    ttlOutputEl.textContent = "10:00";
    setStatus("");
    disableInbox("Selecciona un mensaje para verlo aquí.");
  }

  async function copyMailbox() {
    if (!activeMailbox) {
      setStatus("No hay correo activo para copiar.", true);
      return;
    }
    const originalText = copyBtn.textContent;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(activeMailbox);
      } else {
        mailboxOutputEl.focus();
        mailboxOutputEl.select();
        document.execCommand("copy");
      }
      copyBtn.textContent = '✓ Copiado';
      copyBtn.classList.add('copied');
      setStatus("Correo copiado al portapapeles.");
      setTimeout(() => {
        copyBtn.textContent = originalText;
        copyBtn.classList.remove('copied');
      }, 1500);
    } catch (err) {
      console.error('Error copiando correo:', err);
      setStatus('No se pudo copiar.', true);
    }
  }

  createBtn.addEventListener("click", () => {
    createMailbox().catch((error) => {
      console.error("Error creando buzón:", error);
      setStatus("No se pudo crear el buzón temporal.", true);
    });
  });

  refreshBtn.addEventListener("click", () => {
    refreshInbox().catch((error) => {
      console.error("Error manual al refrescar:", error);
      setStatus("No se pudo actualizar el inbox.", true);
    });
  });

  copyBtn.addEventListener("click", () => {
    copyMailbox().catch((error) => {
      console.error("Error copiando correo:", error);
      setStatus("No se pudo copiar el correo.", true);
    });
  });

  resetBtn.addEventListener("click", resetAll);
  resetAll();
}

if (typeof document !== "undefined") {
  initTempMail();
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    TEMP_MAIL_TTL_MS,
    INBOX_POLL_MS,
    CREATE_COOLDOWN_MS,
    API_BASE,
    DEFAULT_DOMAINS,
    generateMailboxLogin,
    parseMailbox,
    formatRemaining,
    isExpired,
    buildApiUrl,
    buildMailbox,
  };
}

