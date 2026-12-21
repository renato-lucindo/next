import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { AccessRole } from "./provider";
import { CompetitionWorkspace } from "../competition/screen";

async function readSessionRole(response: Response): Promise<AccessRole> {
  try {
    const body = (await response.json()) as { role?: unknown };
    return body?.role === "game_operator" ? "game_operator" : "admin";
  } catch {
    return "admin";
  }
}

type AccessMode = "login" | "request-recovery" | "set-password";

function readPasswordFragment(): { fragment: string; error: string } {
  if (typeof window === "undefined") return { fragment: "", error: "" };
  const raw = window.location.hash;
  if (!raw || !raw.includes("=")) return { fragment: "", error: "" };
  const params = new URLSearchParams(raw.slice(1));
  const type = params.get("type");
  if (type === "recovery" || type === "invite")
    return { fragment: raw, error: "" };
  if (params.get("error") || params.get("error_code"))
    return {
      fragment: "",
      error:
        "Este link expirou ou já foi usado. Solicite um novo link para definir sua senha.",
    };
  return { fragment: "", error: "" };
}

async function readErrorMessage(
  response: Response,
  fallback: string,
): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: unknown } };
    if (typeof body?.error?.message === "string" && body.error.message.trim())
      return body.error.message;
  } catch {
    // Use fallback message.
  }
  return fallback;
}

export function AccessScreen() {
  const [initialRecovery] = useState(readPasswordFragment);
  const [authenticated, setAuthenticated] = useState(false);
  const [role, setRole] = useState<AccessRole>("admin");
  const [compact, setCompact] = useState(false);
  const [loading, setLoading] = useState(!initialRecovery.fragment);
  const [saving, setSaving] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [mode, setMode] = useState<AccessMode>(
    initialRecovery.fragment ? "set-password" : "login",
  );
  const [recoveryFragment, setRecoveryFragment] = useState(
    initialRecovery.fragment,
  );
  const [error, setError] = useState(initialRecovery.error);
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const passwordRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const workspaceGuard = useRef(() => true);
  const [workspaceKey, setWorkspaceKey] = useState(0);
  const sessionLost = useCallback(() => {
    setAuthenticated(false);
    setRole("admin");
    setError("Sua sessão terminou. Entre novamente para continuar a edição.");
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await send("GET");
      if (response.ok) {
        setRole(await readSessionRole(response));
        setAuthenticated(true);
        setUnavailable(false);
      } else if (response.status === 401 || response.status === 403) {
        setAuthenticated(false);
        setRole("admin");
        setUnavailable(false);
        if (response.status === 403)
          setError("Esta conta não tem acesso administrativo.");
      } else throw new Error();
    } catch {
      setUnavailable(true);
      setError("Não foi possível verificar o acesso. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (initialRecovery.fragment || initialRecovery.error)
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    if (initialRecovery.fragment) return;
    if (initialRecovery.error) {
      const initialError = initialRecovery.error;
      void load().then(() => setError(initialError));
      return;
    }
    void load();
  }, [initialRecovery, load]);
  useEffect(() => {
    if (authenticated) headingRef.current?.focus();
  }, [authenticated]);

  async function login(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await send("POST", { email: email.trim(), password });
      if (response.ok) {
        setRole(await readSessionRole(response));
        setAuthenticated(true);
        setPassword("");
      } else {
        setError(
          response.status === 403
            ? "Esta conta não tem acesso administrativo."
            : response.status === 401
              ? "E-mail ou senha inválidos. Confira e tente novamente."
              : response.status === 429
                ? "Muitas tentativas. Aguarde um minuto e tente novamente."
                : "Não foi possível entrar. Tente novamente.",
        );
        setPassword("");
        passwordRef.current?.focus();
      }
    } catch {
      setError(
        "Não foi possível entrar. Verifique a conexão e tente novamente.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function requestRecovery(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await sendTo("/api/password/request", "POST", {
        email: email.trim(),
      });
      if (response.ok) {
        setNotice(
          "Se esta conta tiver acesso, enviaremos um link para o e-mail informado. Confira também a caixa de spam.",
        );
      } else {
        setError(
          await readErrorMessage(
            response,
            "Não foi possível enviar o link. Tente novamente.",
          ),
        );
      }
    } catch {
      setError(
        "Não foi possível enviar o link. Verifique a conexão e tente novamente.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function completePassword(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (newPassword.length < 8) {
      setError("A senha precisa ter pelo menos 8 caracteres.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("As senhas não coincidem. Confira e tente novamente.");
      return;
    }
    setSaving(true);
    try {
      const response = await sendTo("/api/password", "POST", {
        fragment: recoveryFragment,
        password: newPassword,
      });
      if (response.ok) {
        setRecoveryFragment("");
        setNewPassword("");
        setConfirmPassword("");
        setMode("login");
        setNotice(
          "Senha definida com sucesso. Entre com seu e-mail e a nova senha.",
        );
      } else {
        setError(
          await readErrorMessage(
            response,
            "Não foi possível definir a senha. Tente novamente.",
          ),
        );
        setNewPassword("");
        setConfirmPassword("");
      }
    } catch {
      setError(
        "Não foi possível definir a senha. Verifique a conexão e tente novamente.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function logout() {
    if (!workspaceGuard.current()) return;
    setSaving(true);
    setError("");
    try {
      const response = await send("DELETE", {});
      if (!response.ok) throw new Error();
      setAuthenticated(false);
      setRole("admin");
      setWorkspaceKey((n) => n + 1);
      setPassword("");
    } catch {
      setError("Não foi possível confirmar a saída. Tente novamente.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <a className="access-skip" href="#conteudo">
        Pular para o conteúdo
      </a>
      <header
        className={`access-header${authenticated && compact ? " compact-header" : ""}`}
      >
        <span>Base do Basquete</span>
        <span className="access-preview">Ambiente de avaliação</span>
        {authenticated && compact && (
          <button
            className="secondary"
            disabled={saving}
            onClick={() => void logout()}
          >
            Sair
          </button>
        )}
      </header>
      <main
        id="conteudo"
        className={`access-main${authenticated && compact ? " compact-main" : ""}`}
      >
        {loading ? (
          <p role="status">Verificando acesso…</p>
        ) : unavailable ? (
          <section className="access-card">
            <h1>Verificar acesso</h1>
            <p role="alert">{error}</p>
            <button onClick={() => void load()}>Tentar novamente</button>
          </section>
        ) : authenticated ? (
          <section className="access-home">
            <div className="access-title">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className={compact ? "admin-visually-hidden" : undefined}
              >
                Área administrativa
              </h1>
              {!compact && (
                <button disabled={saving} onClick={() => void logout()}>
                  Sair
                </button>
              )}
            </div>
            {error && (
              <p className="access-error" role="alert">
                {error}
              </p>
            )}
            {!compact && <p>Você está conectado.</p>}
          </section>
        ) : mode === "set-password" ? (
          <section className="access-card">
            <h1>Definir nova senha</h1>
            <p>
              Escolha uma senha com pelo menos 8 caracteres para acessar o
              painel.
            </p>
            <form
              onSubmit={(event) => void completePassword(event)}
              aria-busy={saving}
            >
              <label htmlFor="new-password">Nova senha</label>
              <input
                id="new-password"
                type="password"
                required
                minLength={8}
                maxLength={256}
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoFocus
              />
              <label htmlFor="confirm-password">Confirmar nova senha</label>
              <input
                id="confirm-password"
                type="password"
                required
                minLength={8}
                maxLength={256}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                aria-describedby={error ? "access-error" : undefined}
              />
              {error && (
                <p id="access-error" className="access-error" role="alert">
                  {error}
                </p>
              )}
              <button type="submit" disabled={saving}>
                {saving ? "Salvando…" : "Salvar senha"}
              </button>
              <button
                type="button"
                className="access-secondary"
                disabled={saving}
                onClick={() => {
                  setRecoveryFragment("");
                  setNewPassword("");
                  setConfirmPassword("");
                  setError("");
                  setNotice("");
                  setMode("login");
                }}
              >
                Voltar ao login
              </button>
            </form>
          </section>
        ) : mode === "request-recovery" ? (
          <section className="access-card">
            <h1>Definir ou redefinir senha</h1>
            <p>
              Informe seu e-mail cadastrado para receber o link de definição de
              senha.
            </p>
            <form
              onSubmit={(event) => void requestRecovery(event)}
              aria-busy={saving}
            >
              <label htmlFor="recovery-email">E-mail</label>
              <input
                id="recovery-email"
                type="email"
                required
                autoComplete="username"
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoFocus
                aria-describedby={error ? "access-error" : undefined}
              />
              {error && (
                <p id="access-error" className="access-error" role="alert">
                  {error}
                </p>
              )}
              {notice && (
                <p className="access-notice" role="status">
                  {notice}
                </p>
              )}
              <button type="submit" disabled={saving}>
                {saving ? "Enviando…" : "Enviar link por e-mail"}
              </button>
              <button
                type="button"
                className="access-secondary"
                disabled={saving}
                onClick={() => {
                  setError("");
                  setNotice("");
                  setMode("login");
                }}
              >
                Voltar ao login
              </button>
            </form>
          </section>
        ) : (
          <section className="access-card">
            <h1>Acesso administrativo</h1>
            <p>Entre com sua conta para continuar.</p>
            <form onSubmit={(event) => void login(event)} aria-busy={saving}>
              <label htmlFor="email">E-mail</label>
              <input
                id="email"
                type="email"
                required
                autoComplete="username"
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoFocus
              />
              <label htmlFor="password">Senha</label>
              <input
                id="password"
                ref={passwordRef}
                type="password"
                required
                autoComplete="current-password"
                maxLength={256}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                aria-describedby={error ? "access-error" : undefined}
              />
              {error && (
                <p id="access-error" className="access-error" role="alert">
                  {error}
                </p>
              )}
              {notice && (
                <p className="access-notice" role="status">
                  {notice}
                </p>
              )}
              <button type="submit" disabled={saving}>
                {saving ? "Entrando…" : "Entrar"}
              </button>
              <button
                type="button"
                className="access-secondary"
                disabled={saving}
                onClick={() => {
                  setError("");
                  setNotice("");
                  setPassword("");
                  setMode("request-recovery");
                }}
              >
                Definir ou redefinir senha
              </button>
            </form>
          </section>
        )}
        <div hidden={!authenticated}>
          <CompetitionWorkspace
            key={workspaceKey}
            enabled={authenticated}
            role={role}
            guard={workspaceGuard}
            onSessionLost={sessionLost}
            onCompactChange={setCompact}
          />
        </div>
      </main>
    </>
  );
}

function send(method: string, body?: object) {
  return sendTo("/api/session", method, body);
}

function sendTo(path: string, method: string, body?: object) {
  return fetch(path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.timeout(45000),
    ...(body
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
}
