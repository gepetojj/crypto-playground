// This script runs in the browser. We will call server endpoints that run Node-only crypto.

const $ = (id: string) =>
	document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;

const el = {
	decrypted: $("decrypted") as HTMLTextAreaElement,
	encrypted: $("encrypted") as HTMLTextAreaElement,
	encoding: $("encoding") as HTMLSelectElement,
	key: $("key") as HTMLInputElement,
	salt: $("salt") as HTMLInputElement,
	context: $("context") as HTMLInputElement,
	noSecrets: $("noSecrets") as HTMLInputElement,
};

const help = {
	key: document.getElementById("keyHelp"),
	salt: document.getElementById("saltHelp"),
};

// Debounce helper
const debounce = <T extends (...args: any[]) => void>(fn: T, ms = 250) => {
	let t: ReturnType<typeof setTimeout> | undefined;
	return (...args: Parameters<T>) => {
		if (t) clearTimeout(t);
		t = setTimeout(() => fn(...args), ms);
	};
};

// Build CryptoConfig from inputs
const buildConfig = (forcedEncoding?: "hex" | "base64") => {
	const ctx = (el.context?.value || "")
		.split(",")
		.map(s => s.trim())
		.filter(Boolean);
	const selected = el.encoding?.value as "auto" | "hex" | "base64" | undefined;
	const encoding = forcedEncoding ?? (selected && selected !== "auto" ? selected : undefined);
	const cfg: any = {
		privacyKey: el.key?.value || "",
		privacySalt: el.salt?.value || "",
		context: ctx.length ? ctx : undefined,
	};
	if (encoding) cfg.encoding = encoding;
	return cfg;
};

// Detect encoding from payload JSON (field 'enc')
const detectEncodingFromPayload = (payload: string): undefined | "hex" | "base64" => {
	try {
		const obj = JSON.parse(payload);
		if (obj && typeof obj === "object" && (obj.enc === "hex" || obj.enc === "base64")) {
			return obj.enc;
		}
	} catch {}
	return undefined;
};

let updating: null | "enc" | "dec" = null;

// --- Persistence (localStorage) ---
const STORAGE_KEY = "crypto-playground-state";
type State = {
  decrypted?: string;
  encrypted?: string;
  encoding?: string;
  key?: string; // only when noSecrets=false
  salt?: string; // only when noSecrets=false
  context?: string;
  noSecrets?: boolean;
};

const safeParse = (s: string | null) => {
  if (!s) return {} as State;
  try { return JSON.parse(s) as State; } catch { return {} as State; }
};

const loadState = (): State => {
  const st = safeParse(localStorage.getItem(STORAGE_KEY));
  // UI fields
  if (st.encoding && el.encoding) el.encoding.value = st.encoding as any;
  if (typeof st.context === "string" && el.context) el.context.value = st.context;
  if (typeof st.decrypted === "string" && el.decrypted) el.decrypted.value = st.decrypted;
  if (typeof st.encrypted === "string" && el.encrypted) el.encrypted.value = st.encrypted;
  // Checkbox
  const noSecrets = !!st.noSecrets;
  if (el.noSecrets) el.noSecrets.checked = noSecrets;
  // Secrets: load from sessionStorage if noSecrets, else from localStorage state
  if (noSecrets) {
    const k = sessionStorage.getItem("crypto-playground-key") || "";
    const s = sessionStorage.getItem("crypto-playground-salt") || "";
    if (el.key) el.key.value = k;
    if (el.salt) el.salt.value = s;
  } else {
    if (typeof st.key === "string" && el.key) el.key.value = st.key;
    if (typeof st.salt === "string" && el.salt) el.salt.value = st.salt;
  }
  return { ...st, noSecrets };
};

const collectState = (): State => ({
  encoding: el.encoding?.value || "",
  // key/salt will be conditionally saved based on noSecrets
  key: el.key?.value || "",
  salt: el.salt?.value || "",
  context: el.context?.value || "",
  decrypted: el.decrypted?.value || "",
  encrypted: el.encrypted?.value || "",
  noSecrets: !!el.noSecrets?.checked,
});

const saveState = (partial?: Partial<State>) => {
  const prev = safeParse(localStorage.getItem(STORAGE_KEY));
  const snapshot = { ...collectState(), ...(partial || {}) };
  const noSecrets = !!snapshot.noSecrets;
  // Manage secrets storage
  if (noSecrets) {
    // move to sessionStorage and remove from local state
    sessionStorage.setItem("crypto-playground-key", snapshot.key || "");
    sessionStorage.setItem("crypto-playground-salt", snapshot.salt || "");
  } else {
    // store in local state and clear session storage
    sessionStorage.removeItem("crypto-playground-key");
    sessionStorage.removeItem("crypto-playground-salt");
  }
  const next: State = {
    ...prev,
    ...snapshot,
    key: noSecrets ? undefined : snapshot.key,
    salt: noSecrets ? undefined : snapshot.salt,
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
};

const validate = () => {
	const keyOk = (el.key?.value || "").length >= 32;
	const saltOk = (el.salt?.value || "").length >= 16;
	el.key?.classList.toggle("border-red-500", !keyOk);
	el.salt?.classList.toggle("border-red-500", !saltOk);
	help.key?.classList.toggle("hidden", keyOk);
	help.salt?.classList.toggle("hidden", saltOk);
	return keyOk && saltOk;
};

const doEncrypt = debounce(async () => {
	if (updating) return;
	const plain = el.decrypted?.value || "";
	if (!plain) {
		updating = "enc";
		if (el.encrypted) el.encrypted.value = "";
		updating = null;
		return;
	}
	if (!validate()) return;
	const selected = el.encoding?.value as "auto" | "hex" | "base64" | undefined;
	const cfg = buildConfig(selected === "auto" ? "base64" : undefined);
	try {
		const res = await fetch("/api/encrypt", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ config: cfg, data: plain }),
		});
		const text = await res.text();
		let json: any = null;
		try {
			json = text ? JSON.parse(text) : null;
		} catch {}
		if (!res.ok) throw new Error((json && json.error) || text || "Encrypt failed");
		const result = json?.result ?? text;
		updating = "enc";
		if (el.encrypted) el.encrypted.value = typeof result === "string" ? result : JSON.stringify(result);
		// persist after programmatic update
		saveState({ encrypted: el.encrypted?.value || "" });
	} catch (err) {
		console.error("Encrypt error:", err);
	} finally {
		updating = null;
	}
}, 200);

const doDecrypt = debounce(async () => {
	if (updating) return;
	const cipher = el.encrypted?.value || "";
	if (!cipher) {
		updating = "dec";
		if (el.decrypted) el.decrypted.value = "";
		updating = null;
		return;
	}
	const forced = el.encoding?.value === "auto" ? detectEncodingFromPayload(cipher) : undefined;
	if (!validate()) return;
	const cfg = buildConfig(forced);
	try {
		const res = await fetch("/api/decrypt", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ config: cfg, data: cipher }),
		});
		const text = await res.text();
		let json: any = null;
		try {
			json = text ? JSON.parse(text) : null;
		} catch {}
		if (!res.ok) throw new Error((json && json.error) || text || "Decrypt failed");
		const result = json?.result ?? text;
		updating = "dec";
		if (el.decrypted) el.decrypted.value = typeof result === "string" ? result : JSON.stringify(result);
		// persist after programmatic update
		saveState({ decrypted: el.decrypted?.value || "" });
	} catch (err) {
		console.error("Decrypt error:", err);
	} finally {
		updating = null;
	}
}, 200);

// Attach listeners only when DOM is ready (Astro loads this after HTML)
function init() {
  // Load any previously saved state
  try { loadState(); } catch {}
  if (el.decrypted && el.encrypted && el.encoding && el.key && el.salt) {
		el.decrypted.addEventListener("input", () => {
			validate();
			doEncrypt();
			saveState();
		});
		el.encrypted.addEventListener("input", () => {
			validate();
			doDecrypt();
			saveState();
		});
		[el.encoding, el.key, el.salt, el.context].forEach(e => {
			e?.addEventListener("change", () => {
				validate();
				if (el.decrypted && el.decrypted.value) doEncrypt();
				else if (el.encrypted && el.encrypted.value) doDecrypt();
				saveState();
			});
		});
    // checkbox toggle: migrate storage and persist
    el.noSecrets?.addEventListener("change", () => {
      const checked = !!el.noSecrets?.checked;
      if (checked) {
        // move current secrets into sessionStorage
        sessionStorage.setItem("crypto-playground-key", el.key?.value || "");
        sessionStorage.setItem("crypto-playground-salt", el.salt?.value || "");
      } else {
        // move from sessionStorage back to local state
        const k = sessionStorage.getItem("crypto-playground-key") || "";
        const s = sessionStorage.getItem("crypto-playground-salt") || "";
        if (el.key) el.key.value = k;
        if (el.salt) el.salt.value = s;
      }
      saveState({ noSecrets: checked });
    });
    validate();
    // Trigger initial compute based on restored state
    if (el.decrypted && el.decrypted.value) doEncrypt();
    else if (el.encrypted && el.encrypted.value) doDecrypt();
  }
}

init();
